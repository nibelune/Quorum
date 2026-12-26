# Machines à états et règles

## Phases d'une partie

Les transitions sont notées `commande / événement émis`. Une commande `next` porte l'étape qu'elle fait avancer (`from`) : un `next` en retard, après un double-clic ou une question déjà close par le chrono, ne fait pas sauter l'étape suivante.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
stateDiagram-v2
    [*] --> lobby: POST /api/games
    lobby --> question: start, au moins un joueur / question_started
    question --> reveal: next, échéance + 250 ms dépassée,<br/>ou toutes les équipes ont répondu / question_ended
    reveal --> leaderboard: next / leaderboard
    leaderboard --> question: next, s'il reste une question / question_started
    leaderboard --> ended: next après la dernière question / game_ended
    lobby --> ended: commande end / game_ended
    question --> ended: commande end / game_ended
    reveal --> ended: commande end / game_ended
    leaderboard --> ended: commande end / game_ended
    ended --> [*]: résultats copiés dans Postgres,<br/>clés Redis expirées après 2 h
```

On peut rejoindre la partie dans toutes les phases sauf `ended` ; en mode équipes, on ne peut plus créer d'équipe après le `lobby`, seulement en rejoindre une. L'animateur peut exclure un joueur, et un joueur peut quitter la partie, dans toutes les phases sauf `ended`.

## Connexion côté serveur

L'identité d'une connexion (`Client.identity` dans `apps/realtime`) détermine les messages qu'elle a le droit d'envoyer et ceux qu'elle reçoit.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
stateDiagram-v2
    state "Ouverte" as ouverte
    state "Anonyme" as anonyme
    state "Visiteur" as visiteur
    state "join en attente" as attente
    state "Joueur" as joueur
    state "Animateur" as animateur

    [*] --> ouverte: upgrade accepté, Origin = PUBLIC_ORIGIN
    ouverte --> [*]: version du protocole différente / reload
    ouverte --> anonyme: hello sans jeton
    ouverte --> joueur: hello avec jeton joueur / snapshot ou rattrapage
    ouverte --> animateur: hello avec jeton animateur / snapshot ou rattrapage
    anonyme --> visiteur: lookup du PIN / snapshot visiteur
    visiteur --> attente: join
    attente --> joueur: accepté / welcome puis snapshot joueur
    attente --> visiteur: refusé / error puis snapshot visiteur
    joueur --> [*]: exclu ou parti / error kicked puis fermeture
    joueur --> [*]: fermeture
    animateur --> [*]: fermeture
    visiteur --> [*]: fermeture
```

## Connexion côté client

Le statut de `GameConnection` (`apps/web/src/lib/game.svelte.ts`), partagé par l'écran public, la télécommande et l'app joueur.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
stateDiagram-v2
    [*] --> connecting
    connecting --> open: socket ouverte / hello, 5 ping
    connecting --> reconnecting: échec, avec un jeton
    connecting --> closed: échec, sans jeton
    open --> reconnecting: fermeture, avec un jeton
    open --> closed: fermeture, sans jeton
    reconnecting --> open: reconnexion après backoff / hello avec lastSeq
    open --> kicked: error kicked
    kicked --> [*]
    closed --> [*]
```

Sans jeton, le joueur n'a pas encore été accepté : il n'y a rien à reprendre. Une connexion restée ouverte plus de 5 s remet le délai de reconnexion à son minimum ; une connexion refusée aussitôt (protocole d'une autre version, jeton expiré) l'allonge, pour que les clients ne bouclent pas pendant un déploiement.

## Rôle d'un nœud pour une partie

Un nœud ne garde une partie en mémoire (`LocalGame`) que tant qu'il en sert au moins un client.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
stateDiagram-v2
    state "Non servie" as nonservie
    state "Diffuseur" as diffuseur
    state "Coordinateur" as coordinateur

    [*] --> nonservie
    nonservie --> diffuseur: un client s'y attache / lecture de l'état
    diffuseur --> coordinateur: ACQUIRE réussi / état chargé, tick relancé
    coordinateur --> diffuseur: RENEW refusé, LEASE_LOST au commit,<br/>ou lot de commandes en échec
    diffuseur --> nonservie: dernier client parti
    coordinateur --> nonservie: dernier client parti / lease relâché
    coordinateur --> [*]: SIGTERM / lease relâché
```

## Validation d'une réponse

Ce que vérifie `reduce` pour une commande `answer`, `order` ou `word`, dans cet ordre (`packages/game-engine/src/reduce.ts`).

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TD
    cmd(["answer, order ou word"]) --> present{"joueur encore<br/>dans la partie ?"}
    present -- non --> r1["refus : kicked"]
    present -- oui --> renvoi{"phase reveal, et réponse<br/>déjà enregistrée pour<br/>cette question ?"}
    renvoi -- oui --> r2["refus : already_answered<br/>(renvoi après une coupure)"]
    renvoi -- non --> phase{"phase question ?"}
    phase -- non --> r3["refus : too_late"]
    phase -- oui --> temps{"bonne question, et<br/>at ≤ échéance + 250 ms ?"}
    temps -- non --> r4["refus : too_late"]
    temps -- oui --> forme{"réponse adaptée au type ?<br/>choix existant, ordre complet,<br/>mot valide une fois normalisé"}
    forme -- non --> r5["refus : invalid_message"]
    forme -- oui --> capitaine{"capitaine de<br/>son équipe ?"}
    capitaine -- non --> r6["refus : not_captain"]
    capitaine -- oui --> doublon{"l'équipe a<br/>déjà répondu ?"}
    doublon -- oui --> r7["refus : already_answered"]
    doublon -- non --> ok["réponse enregistrée, avec at"]
    ok --> toutes{"toutes les équipes<br/>ont répondu ?"}
    toutes -- oui --> fin["question_ended"]
    toutes -- non --> membres{"l'équipe a<br/>d'autres membres ?"}
    membres -- oui --> locked["team_answer_locked"]
    membres -- non --> rien["aucun événement"]
```

Un refus revient au seul émetteur, par Pub/Sub (voir [messages.md](messages.md)). Le client traite `already_answered` comme une réponse enregistrée.

## Exclusion ou départ d'un joueur

`kick` (envoyé par l'animateur) et `leave` (envoyé par le joueur, que `realtime` transforme en `kick` de lui-même) suivent la même règle.

```mermaid
%%{init: {"theme": "base", "themeVariables": {"background": "#ffffff", "primaryColor": "#ddf4ff", "primaryTextColor": "#1f2328", "primaryBorderColor": "#0550ae", "secondaryColor": "#f6f8fa", "tertiaryColor": "#ffffff", "lineColor": "#6e7781", "textColor": "#6e7781", "classText": "#1f2328", "nodeTextColor": "#1f2328", "edgeLabelBackground": "#f6f8fa", "clusterBkg": "#f6f8fa", "clusterBorder": "#8c959f", "titleColor": "#1f2328", "actorLineColor": "#6e7781", "signalColor": "#6e7781", "signalTextColor": "#1f2328", "labelBoxBkgColor": "#ddf4ff", "labelBoxBorderColor": "#6e7781", "labelTextColor": "#1f2328", "loopTextColor": "#1f2328", "noteBkgColor": "#fff8c5", "noteBorderColor": "#d4a72c", "noteTextColor": "#1f2328", "sequenceNumberColor": "#ffffff", "transitionColor": "#6e7781", "transitionLabelColor": "#1f2328", "specialStateColor": "#6e7781", "attributeBackgroundColorOdd": "#ffffff", "attributeBackgroundColorEven": "#f6f8fa"}}}%%
flowchart TD
    cmd(["kick ou leave"]) --> terminee{"partie terminée ?"}
    terminee -- oui --> refus["refus : wrong_phase"]
    terminee -- non --> present{"joueur présent ?"}
    present -- non --> rien["aucun événement<br/>(déjà parti)"]
    present -- oui --> retire["retiré de la partie,<br/>sa réponse en cours aussi"]
    retire --> reste{"reste-t-il un membre<br/>dans son équipe ?"}
    reste -- non --> vide["l'équipe disparaît"]
    vide --> left["player_left"]
    reste -- oui --> capitaine{"il était capitaine ?"}
    capitaine -- non --> left
    capitaine -- oui --> succ["player_left + captain_changed<br/>le membre arrivé le plus tôt<br/>devient capitaine et peut répondre"]
    left --> question{"question en cours, et toutes<br/>les équipes restantes<br/>ont répondu ?"}
    succ --> question
    question -- oui --> fin["question_ended"]
    question -- non --> stop(["rien de plus"])
```

`player_left` devient `error kicked` pour le joueur concerné, dont le nœud ferme ensuite la socket. Le client ne se reconnecte pas et oublie son jeton.
