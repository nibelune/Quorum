# Données

Postgres garde ce qui dure (comptes, quiz, parties terminées), Redis ce qui vit le temps d'une partie, et le bucket S3 les images.

## Schéma Postgres

Les tables `users`, `sessions`, `accounts` et `verifications` sont générées par Better Auth. Les questions d'un quiz tiennent dans une colonne `jsonb` (ADR 0009) ; une partie en garde une copie, choix mélangés, à laquelle ses réponses se réfèrent par position. Les liens en pointillés n'ont pas de clé étrangère.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
erDiagram
    users ||--o{ sessions : "se connecte"
    users ||--o{ accounts : "s'authentifie"
    users ||--o{ quizzes : "possède"
    users ||--o{ games : "anime"
    quizzes |o..o{ games : "lancé en (quiz_id mis à null s'il est supprimé)"
    games ||--o{ game_teams : "classe"
    games ||--o{ game_players : "réunit"
    games ||--o{ game_answers : "enregistre"
    game_teams ||..o{ game_players : "team_id"
    game_teams ||..o{ game_answers : "team_id"
    images }o..o{ quizzes : "imageUrl dans questions"

    users {
        uuid id PK
        text name
        text email UK
        boolean email_verified
        timestamp created_at
    }
    sessions {
        uuid id PK
        uuid user_id FK
        text token UK
        timestamp expires_at
    }
    accounts {
        uuid id PK
        uuid user_id FK
        text provider_id
        text password "haché"
    }
    verifications {
        uuid id PK
        text identifier
        text value
        timestamp expires_at
    }
    quizzes {
        uuid id PK
        uuid owner_id FK
        text title
        jsonb questions "Question[]"
        timestamptz created_at
        timestamptz updated_at
    }
    games {
        uuid id PK
        uuid owner_id FK
        uuid quiz_id FK "null si le quiz est supprimé"
        text title
        text mode "solo ou teams"
        jsonb questions "telles que jouées"
        timestamptz created_at
        timestamptz ended_at "posé par le worker"
    }
    game_teams {
        uuid game_id PK, FK
        uuid team_id PK
        text name
        int score
        int position "départage les égalités"
    }
    game_players {
        uuid game_id PK, FK
        uuid player_id PK
        text nickname
        uuid team_id
    }
    game_answers {
        uuid game_id PK, FK
        uuid question_id PK
        uuid team_id PK
        int choice_index "null : ordre ou nuage de mots"
        text text "mot normalisé"
        int response_ms
        int points
    }
    images {
        text key PK "uuid et extension"
        timestamptz created_at
    }
```

## Vie des clés Redis d'une partie

L'API crée la partie dans Redis ; `realtime` la fait vivre ; le worker en copie les résultats à la fin. Toutes les clés d'une partie expirent 2 h après le dernier `commit`, qui renouvelle leur TTL à chaque lot de commandes.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    creation["POST /api/games<br/>l'api écrit pin, state, owner"]
    premier["premier client servi<br/>un nœud acquiert le lease<br/>(lease, fence)"]
    jeu["partie en cours<br/>commands, puis commit :<br/>state, events, rounds"]
    fin["game_ended<br/>tâche persist-game<br/>dans bull:jobs"]
    copie["le worker lit state et rounds<br/>et écrit dans Postgres"]
    expire["toutes les clés de la partie<br/>expirent"]

    creation --> premier --> jeu --> fin --> copie
    jeu -. "2 h sans commit<br/>(partie abandonnée)" .-> expire
    copie -. "2 h après le dernier commit" .-> expire
```

## Clés Redis et qui les utilise

| Clé | `api` | Tous les nœuds `realtime` | Coordinateur | `worker` |
|---|---|---|---|---|
| `pin:{pin}` | `SET NX` à la création | `GET` au `lookup` | TTL renouvelé par `commit` | — |
| `game:{id}:owner` | `SET` à la création, `GET` pour le jeton animateur | — | TTL renouvelé par `commit` | — |
| `game:{id}:state` | `SET` à la création | `GET` pour un snapshot | `SET` par `commit` | `GET` en fin de partie |
| `game:{id}:commands` | — | `XADD` | `XREAD`, `XTRIM MINID` par `commit` | — |
| `game:{id}:events` | — | `XREAD`, `XRANGE` | `XADD` par `commit` | — |
| `game:{id}:rounds` | — | — | `RPUSH` par `commit` | `LRANGE` en fin de partie |
| `game:{id}:lease` | — | `ACQUIRE` | `RENEW`, `RELEASE`, vérifié par `commit` | — |
| `game:{id}:fence` | — | `INCR` dans `ACQUIRE` | — | — |
| `node:{nodeId}:replies` | — | `SUBSCRIBE` à son propre canal | `PUBLISH` | — |
| `ratelimit:lookup:{ip}` | — | `INCR` pour un PIN inconnu | — | — |
| `bull:jobs:*` | — | — | ajoute `persist-game` | exécute les tâches, planifie le nettoyage des images |

## État d'une partie

L'état que `reduce` fait évoluer, écrit en JSON dans `game:{id}:state` et validé par zod à chaque lecture (`packages/game-engine/src/state.ts`). En solo, chaque joueur forme une équipe d'un membre, à son nom : scores et classements portent toujours sur les équipes.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
classDiagram
    direction LR
    class GameState {
        pin : 6 chiffres
        mode : solo ou teams
        seq : dernier événement émis
        questions : Question[]
        players : Player[]
        teams : Team[]
        current : Phase
    }
    class Player {
        playerId
        nickname
        teamId
    }
    class Team {
        teamId
        name
        score
    }
    class Question {
        id
        kind : choice, poll, order, wordcloud
        text
        durationSec
        imageUrl
        choices
        correctIndex ou correctOrder
    }
    class Phase {
        phase
    }
    class Lobby
    class QuestionPhase {
        index
        startedAt
        answers : Answer[]
        lastAnswerCount
    }
    class Reveal {
        index
        startedAt
        answers : Answer[]
    }
    class Leaderboard {
        index
    }
    class Ended
    class Answer {
        playerId
        teamId
        choiceIndex, order ou text
        at
    }

    GameState *-- Question
    GameState *-- Player
    GameState *-- Team
    GameState *-- Phase
    Player --> Team : teamId
    Phase <|-- Lobby
    Phase <|-- QuestionPhase
    Phase <|-- Reveal
    Phase <|-- Leaderboard
    Phase <|-- Ended
    QuestionPhase *-- Answer
    Reveal *-- Answer
```

Les joueurs sont rangés par ordre d'arrivée : le capitaine d'une équipe est son premier membre dans `players`. Les équipes sont rangées par ordre de création, ce qui départage les égalités.

## Persistance des résultats en fin de partie (ADR 0014)

`realtime` ne touche jamais Postgres : à la fin d'une partie, il confie la copie des résultats au worker.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant C as Coordinateur
    participant R as Redis
    participant W as worker
    participant PG as Postgres
    participant API as api
    participant An as Animateur

    rect rgb(246, 248, 250)
        Note over C,R: Pendant la partie, chaque question_ended est<br/>archivé dans game:{id}:rounds par commit.lua
        C->>C: reduce : game_ended
        C->>R: EVAL commit.lua
        C->>R: ajoute persist-game { gameId }<br/>jobId = gameId, 5 essais, backoff exponentiel
        Note over C,R: Un coordinateur qui reprend une partie terminée<br/>ajoute à nouveau la tâche : BullMQ ignore le doublon
        R-->>W: tâche persist-game
        W->>R: GET game:{id}:state, LRANGE game:{id}:rounds
        alt partie expirée (plus de 2 h)
            W->>W: avertissement : résultats perdus
        else état présent
            W->>PG: BEGIN
            W->>PG: UPDATE games SET ended_at
            W->>PG: DELETE puis INSERT game_teams, game_players
            W->>PG: DELETE puis INSERT game_answers, par lots de 1000
            W->>PG: COMMIT
        end
        An->>API: GET /api/games/{id}/results
        API->>PG: classement et statistiques par question, en SQL
        API-->>An: 200, ou 404 tant que ended_at est vide
    end
```

La tâche peut être rejouée sans dupliquer les résultats : elle remplace ceux qu'elle a déjà écrits.

## Cycle de vie d'une image (ADR 0013)

Le bucket est privé : l'API est seule à y lire et écrire. Une image est inscrite en base avant d'être envoyée au bucket, pour que le worker connaisse toujours les orphelines.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant An as Animateur
    participant API as api
    participant PG as Postgres
    participant S3 as Bucket S3
    participant E as Écran projeté
    participant W as worker

    rect rgb(246, 248, 250)
        An->>API: POST /api/images, le corps est le fichier (JPEG, PNG ou WebP, 2 Mo max)
        API->>PG: INSERT images (key = uuid.extension)
        API->>S3: PUT {bucket}/{key}, requête signée
        API-->>An: 201 { url: /api/images/{key} }
        An->>API: PUT /api/quizzes/{id}, imageUrl dans la question
        E->>API: GET /api/images/{key}, public, sans session
        API->>S3: GET {key}
        API-->>E: image, Cache-Control immutable, 1 an
        Note over W: Chaque nuit à 4 h UTC (planification BullMQ)
        W->>PG: SELECT images de plus de 24 h,<br/>absentes des questions des quiz et des parties
        loop pour chaque image orpheline
            W->>S3: DELETE {key}
            W->>PG: DELETE images
        end
    end
```
