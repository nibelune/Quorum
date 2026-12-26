# Envoi et réception des messages

Deux familles de messages partent du serveur :

- **les événements diffusés**, avec un `seq` : ils sortent du stream `game:{id}:events`, et chaque nœud les filtre pour ses propres sockets (`project`) ;
- **les réponses locales**, sans `seq` : le nœud qui tient la socket répond lui-même (`welcome`, `snapshot`, `answer_received`, `pong`, `error`, `reload`).

Une commande n'est jamais appliquée par le nœud qui la reçoit : elle passe par le coordinateur de la partie (ADR 0002).

## Le chemin d'une commande

Les numéros suivent l'ordre des étapes. Les flèches en pointillés ne servent qu'aux refus et aux `join` acceptés (ADR 0010).

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    emetteur(["Client émetteur"])

    subgraph recepteur["Nœud qui reçoit (n'importe lequel)"]
        valide["Valide : zod, rôle,<br/>rate limit<br/>horodate at"]
        repond["Répond à sa socket :<br/>error, ou welcome<br/>puis snapshot"]
    end

    subgraph redis["Redis"]
        cmds[["game:{id}:commands<br/>stream"]]
        state[("game:{id}:state")]
        evts[["game:{id}:events<br/>stream, ID = {seq}-0"]]
        replies(["node:{nodeId}:replies<br/>Pub/Sub"])
    end

    subgraph coord["Coordinateur (détient le lease)"]
        reduce["reduce(state, commande)<br/>par lots de 100"]
        commit["commit.lua<br/>atomique, sans logique de jeu"]
    end

    subgraph diffuseurs["Chaque nœud qui sert la partie"]
        boucle["Boucle de diffusion<br/>XREAD BLOCK 200 ms"]
        project["project(événement,<br/>destinataire)"]
    end

    dest(["Clients de la partie :<br/>animateur, joueurs, visiteurs"])

    emetteur -- "1 message JSON" --> valide
    valide -- "2 XADD + replyTo" --> cmds
    cmds -- "3 XREAD depuis 0" --> reduce
    reduce --> commit
    commit -- "4 SET" --> state
    commit -- "4 XADD" --> evts
    commit -- "4 XTRIM MINID" --> cmds
    commit -. "5 PUBLISH" .-> replies
    replies -. "5" .-> repond
    repond -. "5" .-> emetteur
    evts -- "6" --> boucle
    boucle --> project
    project -- "7 message filtré" --> dest
```

`commit.lua` vérifie d'abord que le lease porte toujours le token du coordinateur. Il ajoute ensuite les événements, écrit l'état, archive les `question_ended` dans `game:{id}:rounds`, supprime les commandes appliquées et renouvelle le TTL de toutes les clés de la partie, le tout en une seule opération.

## Réception côté serveur

Ce que fait un nœud de chaque trame reçue (`apps/realtime/src/connection.ts`). Les messages d'une connexion sont traités un par un, dans l'ordre d'arrivée.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TD
    trame(["Trame WebSocket reçue"]) --> taille{"plus de 4 Kio ?"}
    taille -- oui --> c1009["ws ferme la connexion<br/>code 1009"]
    taille -- non --> debit{"plus de 20 messages<br/>dans la seconde ?"}
    debit -- oui --> c1008["fermeture, code 1008"]
    debit -- non --> file["file de la connexion"]
    file --> zod{"JSON valide pour zod,<br/>et hello en premier ?"}
    zod -- non --> invalide["error invalid_message"]
    zod -- oui --> type{"type du message"}

    type -- hello --> version{"protocolVersion<br/>identique ?"}
    version -- non --> reload["reload, puis fermeture"]
    version -- oui --> jeton{"jeton ?"}
    jeton -- absent --> anonyme["connexion anonyme,<br/>en attente d'un lookup"]
    jeton -- "signature ou exp invalide" --> invtok["error invalid_token"]
    jeton -- valide --> attach["attach : snapshot, ou<br/>rattrapage depuis lastSeq"]

    type -- ping --> pong["pong avec serverTime"]
    type -- lookup --> lookup["script Lua : limite par IP,<br/>PIN, puis snapshot visiteur"]
    type -- "join, si visiteur" --> xadd["XADD dans<br/>game:{id}:commands"]
    type -- "answer, order, word,<br/>si joueur" --> xaddack["XADD, puis<br/>answer_received"]
    type -- "leave, si joueur" --> xaddkick["XADD d'un kick<br/>de soi-même"]
    type -- "start, next, kick, hide_word,<br/>end, si animateur" --> xadd
    type -- "rôle incorrect" --> forbidden["error forbidden"]
```

## Réception côté client

Ce que fait `GameConnection` (`apps/web/src/lib/game.svelte.ts`) de chaque message, avant que `reduceView` ne mette la vue à jour.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TD
    msg(["Message du serveur"]) --> zod{"valide pour zod ?"}
    zod -- non --> ignore1["ignoré"]
    zod -- oui --> type{"type"}

    type -- reload --> reload["recharge la page,<br/>au plus une fois par minute"]
    type -- welcome --> welcome["garde le jeton (sessionStorage)<br/>et vide la vue de visiteur"]
    type -- pong --> pong["échantillon d'écart d'horloge"]
    type -- snapshot --> snap["remplace toute la vue<br/>seq = celui du snapshot"]
    type -- answer_received --> ack["oublie la réponse en attente<br/>bouton désactivé"]
    type -- error --> code{"code"}
    code -- already_answered --> deja["traité comme une<br/>réponse enregistrée"]
    code -- "invalid_token,<br/>écran public" --> refresh["redemande un jeton à l'API,<br/>puis ferme pour se reconnecter"]
    code -- kicked --> kicked["statut kicked,<br/>plus de reconnexion"]
    code -- autre --> affiche["message d'erreur à l'écran"]
    type -- "événement avec seq" --> seq{"seq ≤ dernier reçu ?"}
    seq -- oui --> ignore2["ignoré : déjà couvert<br/>par le dernier snapshot"]
    seq -- non --> vue["reduceView : met à jour<br/>la vue de l'étape"]
```

## Rejoindre une partie

Le joueur saisit le PIN : `lookup` est une simple lecture, sans passer par le coordinateur. La connexion devient visiteur et reçoit les `team_created`, puis son `join` passe par le coordinateur. Le nœud apprend le résultat par Pub/Sub. En solo, le client envoie `join` dès qu'il reçoit la vue de visiteur.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant J as Joueur
    participant A as Nœud A<br/>(socket du joueur)
    participant R as Redis
    participant C as Coordinateur
    participant H as Nœud de l'écran
    participant E as Écran public

    rect rgb(246, 248, 250)
        J->>A: ouverture de /ws, via Caddy
        J->>A: hello { protocolVersion }
        J->>A: lookup { pin }
        A->>R: EVAL script lookup (ratelimit:lookup:{ip}, pin:{pin})
        alt PIN inconnu, ou au-delà de 10 PIN inconnus en une minute
            R-->>A: game_not_found ou rate_limited
            A-->>J: error { code }
        else PIN trouvé
            R-->>A: gameId
            A->>R: GET game:{id}:state
            A-->>J: snapshot { view: visitor, mode, teams, canCreateTeam }
        end

        Note over J,A: Visiteur : la liste des équipes se tient à jour (team_created)
        J->>A: join { nickname, team: { create } ou { join } }
        A->>A: tire playerId et newTeamId, retient joining
        A->>R: XADD game:{id}:commands { join, replyTo: A, connId }
        C->>R: XREAD
        C->>C: reduce
        alt join accepté
            C->>R: EVAL commit.lua : player_joined (et team_created)
            C->>R: PUBLISH node:A:replies { connId, ok: true }
            R-->>A: réponse
            A->>A: signe le jeton joueur { gameId, playerId, teamId }
            A-->>J: welcome { token }
            Note over J: jeton gardé en sessionStorage
            A->>R: GET game:{id}:state
            A-->>J: snapshot { view: player }
            R-->>H: XREAD : player_joined
            H-->>E: player_joined (animateur seulement)
        else join refusé (nickname_taken, team_name_taken...)
            C->>R: EVAL commit.lua (commande purgée)
            C->>R: PUBLISH node:A:replies { connId, error }
            R-->>A: réponse
            A-->>J: error { code }
            A-->>J: snapshot { view: visitor } à jour, il peut réessayer
        end
    end
```

## Répondre à une question

Le capitaine répond pour son équipe (en solo, chaque joueur est le capitaine de son équipe d'un membre). `answer_received` confirme la réception, pas la validité : sans cet accusé, le client renvoie sa réponse après s'être reconnecté. `order` (remise dans l'ordre) et `word` (nuage de mots) suivent exactement le même chemin.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant Cap as Capitaine
    participant A as Nœud A
    participant R as Redis
    participant C as Coordinateur
    participant B as Nœud B
    participant Eq as Coéquipier
    participant E as Écran public

    rect rgb(246, 248, 250)
        Cap->>A: answer { questionId, choiceIndex }
        A->>A: at = Date.now()
        A->>R: XADD game:{id}:commands { answer, at, playerId, replyTo }
        A-->>Cap: answer_received
        C->>R: XREAD COUNT 100 BLOCK 200, depuis 0
        R-->>C: commandes en attente
        C->>C: reduce(state, answer)
        alt refusée : too_late, not_captain, already_answered...
            C->>R: EVAL commit.lua (état inchangé, commande purgée)
            C->>R: PUBLISH node:A:replies { connId, error }
            R-->>A: réponse
            A-->>Cap: error { code }
        else acceptée, l'équipe a plusieurs membres
            C->>R: EVAL commit.lua : XADD team_answer_locked, SET state, XTRIM
            par chaque nœud diffuse à ses sockets
                R-->>A: XREAD game:{id}:events
                A-->>Cap: team_answer_locked
            and
                R-->>B: XREAD game:{id}:events
                B-->>Eq: team_answer_locked { choiceIndex }
            end
        end
        Note over C,E: Au tick suivant (250 ms au plus), le nombre de réponses a changé
        C->>R: XADD tick, reduce, commit : answer_count
        R-->>B: XREAD
        B-->>E: answer_count { count } (animateur seulement)
    end
```

Si c'était la dernière équipe à répondre, `reduce` émet directement `question_ended` au lieu de `team_answer_locked`. Une équipe d'un membre n'a personne à prévenir : sa réponse n'émet aucun événement.

## Le chrono et la fin d'une question

Le chrono ne tourne que chez le coordinateur, et seulement pendant une question. Il passe par le même chemin que les autres commandes : une commande `tick` toutes les 250 ms.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant E as Écran public
    participant N as Nœuds diffuseurs
    participant R as Redis
    participant C as Coordinateur
    participant J as Joueurs

    rect rgb(246, 248, 250)
        E->>N: start
        N->>R: XADD start
        C->>R: XREAD
        C->>C: reduce : question_started { deadline = at + durée }
        C->>R: EVAL commit.lua
        C->>C: scheduleTicks : setInterval 250 ms
        R-->>N: XREAD : question_started
        N-->>E: question_started
        N-->>J: question_started (sans la bonne réponse)

        loop toutes les 250 ms, tant que la phase est question
            C->>R: XADD tick { at }
            C->>R: XREAD, reduce(tick), commit
            opt le nombre de réponses a changé
                R-->>N: answer_count
                N-->>E: answer_count { count }
            end
        end

        Note over C: Fin de la question : at dépasse deadline + 250 ms,<br/>toutes les équipes ont répondu, ou next { from: question }
        C->>C: reduce : question_ended, scores calculés
        C->>R: EVAL commit.lua (et RPUSH game:{id}:rounds)
        C->>C: clearInterval : plus de tick
        R-->>N: XREAD : question_ended
        N-->>E: question_ended { correctIndex, distribution }
        N-->>J: question_ended { correctIndex, distribution, you }
    end
```

Score d'une bonne réponse : `round(1000 × (1 − tempsDeRéponse / durée / 2))`, entre 500 et 1000. Le temps de réponse est `at − startedAt`, mesuré à la réception par le nœud.

## Créer une partie et ouvrir l'écran public

L'API crée la partie dans Postgres et dans Redis, puis délivre deux jetons animateur : 12 h pour la télécommande, 15 minutes pour l'écran public (ADR 0016). `realtime` vérifie seulement sa signature, sans accès à la base.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant An as Animateur
    participant D as Navigateur (web)
    participant API as api
    participant PG as Postgres
    participant R as Redis
    participant N as Nœud realtime

    rect rgb(246, 248, 250)
        An->>D: lance un quiz (solo ou équipes)
        D->>API: POST /api/games { quizId, mode } + cookie de session
        API->>API: session Better Auth : userId
        API->>PG: SELECT quiz du propriétaire
        loop jusqu'à trouver un PIN libre
            API->>R: SET pin:{pin} gameId NX EX 7200
        end
        API->>API: createGame : choix mélangés, phase lobby
        API->>PG: INSERT games (questions telles qu'elles seront jouées)
        API->>R: MULTI : SET game:{id}:state et game:{id}:owner, EX 7200
        API-->>D: 201 { gameId, pin }
        D->>D: navigation vers /dashboard/live/{gameId}
        D->>API: POST /api/games/{id}/remote-token
        API-->>D: { token } (role host, exp dans 12 h)
        Note over D: Affiche le QR code privé vers /remote#token,<br/>que l'animateur scanne avec son téléphone
        An->>D: ouvre l'écran public, /host/{gameId}
        D->>API: POST /api/games/{id}/host-token
        API->>R: GET game:{id}:owner = userId ?
        API-->>D: { token } (role host, exp dans 15 min)
        D->>N: /ws, puis hello { protocolVersion, token }
        N->>N: vérifie la signature<br/>HMAC et exp
        N->>R: GET game:{id}:state
        N-->>D: snapshot { view: host, pin, players, stage: lobby }
        Note over D: Affiche le PIN et le QR code vers /play?pin=...
    end
```

## Un événement, une vue par destinataire

`project` décide de ce que chaque destinataire a le droit de voir. Le coordinateur n'écrit qu'un seul événement, avec les résultats de toutes les équipes ; chaque nœud le découpe pour ses sockets.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    ev["question_ended<br/>correctIndex, distribution,<br/>results de toutes les équipes"]
    ev -- "project(host)" --> host["Animateur<br/>sans results"]
    ev -- "project(player, équipe X)" --> player["Joueur<br/>sans results,<br/>you = results[X]"]
    ev -- "project(visitor)" --> visitor["Visiteur<br/>rien"]
```

| Événement | Animateur | Joueur | Visiteur |
|---|---|---|---|
| `player_joined` | oui | — | — |
| `team_created` | — | — | oui |
| `player_left` | oui | `error kicked` s'il s'agit de lui, puis fermeture | — |
| `captain_changed`, `team_answer_locked` | — | son équipe seulement | — |
| `question_started` | oui | oui | — |
| `answer_count` | oui | — | — |
| `question_ended` | sans `results` | sans `results`, avec `you` (son équipe) | — |
| `word_hidden` | oui | — | — |
| `leaderboard` | sans `ranks` | sans `ranks`, avec `you` (rang de son équipe) | — |
| `game_ended` | oui | oui | — |

La bonne réponse n'existe que dans `question_ended` : elle n'est jamais envoyée avant la phase `reveal`.

## Synchronisation d'horloge

Le serveur envoie une échéance absolue (`deadline`). Pour afficher un compte à rebours juste, le client estime l'écart entre son horloge et celle du serveur.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    participant Cl as Client
    participant N as Nœud realtime

    rect rgb(246, 248, 250)
        Note over Cl,N: À chaque connexion, après hello
        loop 5 fois
            Cl->>N: ping { t: t0 }
            N-->>Cl: pong { t: t0, serverTime }
            Cl->>Cl: t1 = Date.now()<br/>écart = serverTime − (t0 + t1) / 2
        end
        Cl->>Cl: clockOffset = médiane des 5 écarts
        Note over Cl,N: secondes restantes = ⌈(deadline −<br/>Date.now() − clockOffset) / 1000⌉
    end
```
