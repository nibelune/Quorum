# Plusieurs nœuds : coordination, pannes et reprises

N'importe quel nœud `realtime` peut servir n'importe quel client (ADR 0003). Pour chaque partie, un seul nœud, le **coordinateur**, applique les commandes et écrit l'état (ADR 0002). Les autres se contentent de transmettre les commandes et de diffuser les événements.

## Rôles des nœuds pour une partie

Ici, le nœud 2 coordonne la partie : il lit le stream des commandes, que les trois nœuds alimentent. Chaque nœud lit le stream des événements pour ses propres clients.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TB
    subgraph clients["Clients d'une même partie"]
        direction LR
        e["Écran public"]
        j1["Joueur 1"]
        j2["Joueur 2"]
        j3["Joueur 3"]
    end

    subgraph noeuds["realtime"]
        direction LR
        n1["nœud 1<br/>diffuseur"]
        n2["nœud 2<br/>coordinateur + diffuseur"]
        n3["nœud 3<br/>diffuseur"]
    end

    subgraph redis["Redis"]
        direction LR
        lease["game:{id}:lease<br/>nœud-2:7"]
        cmds[["game:{id}:commands"]]
        evts[["game:{id}:events"]]
    end

    e <--> n1
    j1 <--> n1
    j2 <--> n2
    j3 <--> n3

    n1 -- XADD --> cmds
    n2 -- XADD --> cmds
    n3 -- XADD --> cmds
    cmds -- "XREAD (coordinateur seul)" --> n2
    n2 -- "commit.lua" --> evts
    n2 -- "renouvelle toutes les 1,5 s" --> lease
    evts -- XREAD --> n1
    evts -- XREAD --> n2
    evts -- XREAD --> n3
```

## Acquérir et garder le lease

Tout nœud qui sert un client d'une partie tente, toutes les 1,5 s (30 % de la durée du lease), d'en devenir le coordinateur. Le token vient d'un compteur Redis (`INCR game:{id}:fence`) : il augmente à chaque acquisition, ce qui permet à `commit.lua` de rejeter un ancien coordinateur.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant N as Nœud qui sert la partie
    participant R as Redis

    rect rgb(246, 248, 250)
        loop toutes les 1,5 s
            alt pas encore coordinateur
                N->>R: EVAL ACQUIRE (game:{id}:lease, game:{id}:fence)
                alt lease déjà détenu
                    R-->>N: false
                else lease libre
                    R->>R: token = INCR fence<br/>SET lease "nodeId:token" PX 5000
                    R-->>N: token
                    N->>R: GET game:{id}:state
                    opt partie déjà terminée
                        N->>R: ajoute la tâche persist-game (BullMQ ignore un doublon)
                    end
                    N->>N: état en mémoire, tick relancé<br/>si une question est en cours
                end
            else déjà coordinateur
                N->>R: EVAL RENEW : PEXPIRE 5000 si le lease vaut toujours "nodeId:token"
                opt le lease a changé de main
                    R-->>N: 0
                    N->>N: abandonne la coordination<br/>(lease perdu)
                end
            end
        end
    end
```

## Bascule après la perte du coordinateur

Une pause GC ou une coupure réseau peut faire expirer le lease d'un coordinateur encore vivant. Le fencing token l'empêche d'écrire quoi que ce soit ensuite. Les commandes ne sont supprimées du stream qu'au `commit` : le nouveau coordinateur retrouve celles que l'ancien n'a pas écrites.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant B as Nœud B<br/>(coordinateur, lease B:7)
    participant R as Redis
    participant C as Nœud C<br/>(sert aussi la partie)

    rect rgb(246, 248, 250)
        Note over B: pause GC ou coupure réseau
        Note over R: le lease expire 5 s après le dernier renouvellement
        C->>R: EVAL ACQUIRE
        R-->>C: token 8, lease = "C:8"
        C->>R: GET game:{id}:state (dernier état écrit)
        C->>R: XREAD game:{id}:commands depuis 0
        Note over C: applique les commandes<br/>restées en attente,<br/>puis relance les tick
        C->>R: EVAL commit.lua avec "C:8"
        R-->>C: OK
        Note over B: B se réveille et termine son lot
        B->>R: EVAL commit.lua avec "B:7"
        R-->>B: erreur LEASE_LOST, rien n'est écrit
        B->>B: abandonne la coordination,<br/>reste diffuseur
    end
```

Un lot en échec pour une autre raison (Redis injoignable, par exemple) laisse un doute sur l'état en mémoire : le coordinateur rend son lease, et le suivant repart de l'état écrit dans Redis.

## Reconnexion d'un client

Après une coupure, le client se reconnecte à n'importe quel nœud et reprend là où il en était grâce à `lastSeq`. Une réponse sans accusé de réception est renvoyée juste après `hello`.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant J as Joueur
    participant A as Nœud A
    participant Cd as Caddy
    participant B as Nœud B
    participant R as Redis

    rect rgb(246, 248, 250)
        A--xJ: socket fermée (1012, crash du nœud, réseau)
        Note over J: statut reconnecting, boutons désactivés<br/>délai = min(5 s, 250 ms × 2^n) × (0,5 à 1)
        J->>Cd: nouvelle connexion /ws
        Cd->>B: least_conn, parmi les nœuds en vie
        J->>B: hello { protocolVersion, token, lastSeq: 42 }
        opt réponse envoyée sans accusé de réception
            J->>B: answer renvoyée
        end
        B->>B: vérifie le jeton
        B->>R: GET game:{id}:state
        B->>B: snapshot(state, joueur) : toujours dans la partie ?
        B->>B: position du client = 42
        Note over B: la boucle de diffusion rattrape le client
        B->>R: XRANGE game:{id}:events 43-0 jusqu'au curseur
        alt le stream contient encore l'événement 43
            B-->>J: événements 43, 44... dans l'ordre
        else purgés (MAXLEN ~1000) ou illisibles
            B-->>J: snapshot { seq, view }
        end
        opt la réponse renvoyée était déjà enregistrée
            B-->>J: error already_answered, traité comme une réponse enregistrée
        end
    end
```

## Ordre de livraison

Chaque client a une position : le `seq` du dernier événement qu'il a reçu. Seule la boucle de diffusion lui envoie des événements, et toujours le suivant : il ne peut ni en manquer un, ni les recevoir dans le désordre.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TD
    ev(["Événement n lu par<br/>la boucle de diffusion"]) --> suivant{"n = position du client + 1 ?"}
    suivant -- oui --> envoi["project puis envoi<br/>position = n"]
    suivant -- non --> attente["pas envoyé maintenant"]
    attente --> rattrapage["en fin de tour, rattrapage :<br/>XRANGE depuis position + 1"]
    rattrapage --> present{"le stream contient<br/>position + 1 ?"}
    present -- oui --> envoi2["envoi des événements<br/>manqués, dans l'ordre"]
    present -- non --> snap["snapshot<br/>position = seq de l'état"]
```

Côté client, un événement dont le `seq` est inférieur ou égal au dernier reçu est ignoré : juste après un `snapshot`, la socket peut recevoir des événements qu'il contient déjà.

## Arrêt progressif

Sur `SIGTERM` (déploiement, mise à l'échelle), le nœud rend ses leases avant de fermer ses sockets : un autre nœud reprend ses parties aussitôt, sans attendre les 5 s d'expiration.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant O as Railway ou Compose
    participant A as Nœud A
    participant R as Redis
    participant Cl as Clients de A
    participant B as Nœud B

    rect rgb(246, 248, 250)
        O->>A: SIGTERM
        A->>A: server.close() : plus de nouvelle connexion
        A->>A: arrête le coordinateur :<br/>plus d'acquisition<br/>ni de renouvellement
        A->>R: EVAL RELEASE : DEL lease, seulement s'il vaut le sien
        A->>Cl: close 1012 (Service Restart)
        Note over A: attend les fermetures, 2 s au plus, puis s'arrête
        Cl->>B: reconnexion, hello { token, lastSeq }
        B->>R: EVAL ACQUIRE : le lease est libre
        Note over B: B coordonne désormais la partie
    end
```

## Jeton animateur expiré

Le jeton animateur vit 15 minutes. À une reconnexion, l'écran public en redemande un à l'API, authentifié par la session de l'animateur. La télécommande n'a pas de session : son jeton vit 12 h et n'est pas renouvelé (ADR 0016).

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
sequenceDiagram
    autonumber
    participant E as Écran public
    participant N as Nœud realtime
    participant API as api

    rect rgb(246, 248, 250)
        E->>N: hello { token expiré, lastSeq }
        N-->>E: error invalid_token
        E->>API: POST /api/games/{id}/host-token (cookie de session)
        API-->>E: { token } neuf, 15 min
        E->>N: ferme la socket
        Note over E: reconnexion après le délai habituel
        E->>N: hello { token neuf, lastSeq }
        N-->>E: événements manqués, ou snapshot
    end
```
