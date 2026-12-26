# Architecture

## Services et échanges

Caddy est le seul point d'entrée. Il route selon le chemin, sur une même origine (le cookie de session de l'API en dépend). `realtime` ne parle qu'à Redis ; `api` et `worker` sont les seuls à toucher Postgres et le bucket.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TB
    subgraph navigateurs["Navigateurs (SPA SvelteKit, ADR 0011)"]
        direction LR
        joueur["Téléphone du joueur<br/>/play"]
        ecran["Écran public<br/>/host/:gameId"]
        remote["Télécommande de l'animateur<br/>/remote"]
        dash["Dashboard animateur<br/>/dashboard"]
    end

    caddy{{"Caddy<br/>point d'entrée unique,<br/>pas de sticky sessions"}}

    subgraph apps["Services"]
        direction LR
        web["web<br/>fichiers de la SPA"]
        api["api<br/>Fastify + Better Auth"]
        rt["realtime × 3<br/>ws, sans état local durable"]
        worker["worker<br/>tâches BullMQ"]
    end

    subgraph stockage["Stockage"]
        direction LR
        pg[("Postgres<br/>comptes, quiz,<br/>parties terminées")]
        redis[("Redis<br/>parties en cours,<br/>streams, file BullMQ")]
        s3[("Bucket S3<br/>images des questions")]
    end

    navigateurs -- "HTTPS + WebSocket" --> caddy
    caddy -- "/api/*" --> api
    caddy -- "/ws, least_conn" --> rt
    caddy -- "tout le reste" --> web
    api --> pg
    api --> redis
    api --> s3
    rt --> redis
    worker --> redis
    worker --> pg
    worker --> s3
```

| Service | Postgres | Redis | Bucket S3 |
|---|---|---|---|
| `web` | — | — | — |
| `api` | comptes, quiz, création des parties, lecture des résultats | crée la partie (`pin:*`, `state`, `owner`), lit `owner` pour le jeton animateur | écrit et sert les images |
| `realtime` | jamais | tout le cycle de vie d'une partie | — |
| `worker` | écrit les résultats, oublie les images orphelines | lit `state` et `rounds`, exécute la file `jobs` | supprime les images orphelines |

## Production sur Railway (ADR 0012)

Le point d'entrée de Railway termine le HTTPS et pose `X-Real-IP`. Tout le reste circule sur le réseau privé. Caddy relit chaque seconde les adresses des répliques de `realtime` dans le DNS : un nœud redémarré reçoit à nouveau du trafic.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    internet(["Internet"]) -- HTTPS --> edge["Point d'entrée Railway<br/>TLS, X-Real-IP"]
    edge -- HTTP --> caddy

    subgraph prive["Réseau privé Railway"]
        caddy["caddy<br/>seul service public"]
        web["web"]
        api["api<br/>preDeploy : migrations"]
        subgraph realtime["realtime : 3 répliques, drainingSeconds 10"]
            rt1["nœud 1"]
            rt2["nœud 2"]
            rt3["nœud 3"]
        end
        worker["worker<br/>sans port ni domaine"]
        redis[("redis 7.4<br/>volume redis-data")]
        pg[("postgres 17<br/>volume postgres-data")]
    end
    bucket[("bucket images<br/>privé")]

    caddy --> web
    caddy --> api
    caddy -- "DNS dynamique, refresh 1 s" --> realtime
    api --> pg
    api --> redis
    api --> bucket
    realtime --> redis
    worker --> redis
    worker --> pg
    worker --> bucket
```

## Développement local (Compose)

Le même Caddyfile sert en dev et en prod. `adobe/s3mock` remplace le bucket, et `migrate` s'exécute une fois avant l'API et le worker. Le profil `e2e` lance Playwright sur le réseau de Caddy.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    postgres[("postgres")] -- healthy --> migrate["migrate<br/>(une fois)"]
    migrate -- "terminé avec succès" --> api
    migrate -- "terminé avec succès" --> worker
    redis[("redis")] -- healthy --> api
    redis -- healthy --> realtime["realtime × 3"]
    redis -- healthy --> worker
    s3[("s3<br/>adobe/s3mock")] -- "démarré" --> api
    s3 -- "démarré" --> worker
    api -- "démarré" --> caddy["caddy<br/>:8080"]
    realtime -- "démarré" --> caddy
    web -- "démarré" --> caddy
    caddy -. "network_mode" .- e2e["e2e<br/>profil Playwright"]
```

## Dépendances du monorepo

Les flèches vont du paquet qui importe vers le paquet importé. Tous dépendent aussi de `@quorum/config` (tsconfig, ESLint), omis ici. `web` n'importe que l'entrée principale de `@quorum/protocol` : `@quorum/protocol/token` utilise `node:crypto` et reste réservé aux serveurs.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart BT
    web["apps/web"]
    api["apps/api"]
    rt["apps/realtime"]
    worker["apps/worker"]
    engine["@quorum/game-engine<br/>reduce, project, snapshot,<br/>sans I/O ni horloge"]
    db["@quorum/db<br/>schéma Drizzle, migrations"]
    protocol["@quorum/protocol<br/>messages zod, schémas HTTP,<br/>jetons HMAC"]

    web -- "messages, schémas HTTP" --> protocol
    api -- "createGame" --> engine
    api --> db
    api -- "signToken" --> protocol
    rt -- "reduce, project, snapshot" --> engine
    rt -- "signToken, verifyToken" --> protocol
    worker -- "GameState, GameEvent" --> engine
    worker --> db
    worker --> protocol
    engine --> protocol
    db -- "types Question, GameMode" --> protocol
```

## Intégration et déploiement continus

Railway ne redéploie une app que si la CI est verte sur `main` et que ses sources, ou celles des packages partagés, ont changé (`watchPatterns`).

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart LR
    pr["pull request"] --> ci
    push["push sur main"] --> ci
    subgraph ci["GitHub Actions"]
        direction TB
        check["check<br/>lint, typecheck, test<br/>Postgres, Redis et S3 en services"]
        e2e["e2e<br/>make up, make e2e, make chaos"]
    end
    ci -- "verte, sur main" --> watch{"sources de l'app<br/>ou de packages/<br/>modifiées ?"}
    watch -- non --> skip["pas de déploiement"]
    watch -- oui --> build["build du Dockerfile<br/>de l'app"]
    build --> pre["api seulement :<br/>preDeploy migrations"]
    pre --> deploy["déploiement<br/>healthcheck, puis bascule"]
```
