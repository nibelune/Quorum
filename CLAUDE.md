# Quorum

Quorum est une plateforme SaaS de quiz en temps réel (type Kahoot) : un animateur projette un quiz, des centaines de joueurs répondent depuis leur téléphone, le classement se met à jour en direct.

Projet portfolio d'un dev fullstack senior. Il doit démontrer la maîtrise du temps réel distribué (WebSocket sur plusieurs serveurs), un front soigné et un code TypeScript strict, simple et testé, qu'un recruteur comprend en le parcourant.

## Documentation

- `docs/architecture.md` : fonctionnement du jeu, protocole, multi-serveurs, clés Redis, sécurité. **À lire avant de toucher à `game-engine`, `protocol` ou `realtime`.**
- `docs/roadmap.md` : phases et tâches. La phase en cours y est indiquée ; cocher les tâches terminées.
- `docs/adr/` : le pourquoi des décisions. Les ADR font foi : une décision nouvelle ou modifiée implique un ADR, et `architecture.md` est mis à jour en conséquence.
- `docs/diagrammes/` : schémas Mermaid (services, messages, multi-nœuds, états, données). Un changement de comportement qu'ils montrent les met à jour dans le même commit ; leur palette est expliquée dans leur `README.md`.

## Versions

Des versions éprouvées plutôt que les dernières (ADR 0006).

| Outil      | Version                         |
|------------|---------------------------------|
| Node.js    | 24 LTS, au minimum 24.12        |
| TypeScript | 6.0 (pas 7)                     |
| PostgreSQL | 17                              |
| Redis      | 7.4                             |
| Caddy      | 2 (ADR 0008)                    |
| pnpm       | figée via `packageManager`      |

Pour les autres dépendances : la dernière version stable d'une version majeure sortie depuis au moins 6 mois. Jamais de beta, RC ou canary. Versions exactes dans le lockfile, images Docker épinglées sur leur version majeure (`node:24-slim`, `postgres:17`, `redis:7.4`, `caddy:2`, `adobe/s3mock:5`) ; l'image Playwright, sur la version exacte de la dépendance. Seule exception : le SDK et la CLI Railway, récents, mais seule façon de décrire l'infrastructure en code (ADR 0012).

## Stack

- Monorepo : pnpm workspaces + Turborepo
- Node.js, ESM. Le TypeScript est exécuté directement par Node (type stripping) : aucun build pour les apps Node ni pour les packages (ADR 0004).
- Front : SvelteKit + Svelte 5 (runes), `adapter-node`, rendu côté client uniquement (`ssr = false`, ADR 0011). CSS scopé de Svelte, sans framework CSS. Identité visuelle : ADR 0017, variables dans `apps/web/src/app.css`.
- API HTTP : Fastify + `fastify-type-provider-zod` (ADR 0005)
- Temps réel : `ws`, pas de Socket.IO (ADR 0001)
- Données : Postgres + Drizzle, Redis (`ioredis`)
- Images des questions : bucket compatible S3, requêtes signées avec `aws4fetch` (ADR 0013)
- Auth : Better Auth pour les animateurs. Les joueurs n'ont pas de compte : jeton de session signé.
- Jobs : BullMQ, exécutés par `worker` : résultats d'une partie terminée copiés dans Postgres (ADR 0014), nettoyage nocturne des images orphelines
- Logs : pino
- Tests : Vitest, Playwright ; k6 en phase 4
- Hébergement : Railway, infrastructure décrite en code (ADR 0012)

## Structure

```
apps/
  web/        SvelteKit : /login, /dashboard (animateur : quiz, parties, statistiques), /host/[gameId] (écran public, projeté), /remote (télécommande de l'animateur, mobile first), /play (joueur, mobile first)
  api/        Fastify : auth, quiz, images, création des parties, jetons animateur, résultats
  realtime/   serveur WebSocket en plusieurs instances : coordination des parties et diffusion ; chaos/ (make chaos)
  worker/     tâches BullMQ
packages/
  game-engine/  logique de jeu pure, aucune I/O
  protocol/     schémas zod : messages WebSocket, requêtes/réponses HTTP, tâches BullMQ ; jetons signés
  db/           schéma Drizzle et migrations
  config/       tsconfig et ESLint partagés
docker/         Caddyfile (dev et prod), caddy.Dockerfile
docs/           architecture.md, roadmap.md, adr/, diagrammes/
.github/        workflows/ci.yml
.railway/       railway.ts : infrastructure de production
compose.yaml  Makefile  .env.example  .nvmrc
```

Chaque app a son `Dockerfile` de production à sa racine.

Une app ou un package n'est créé que dans la phase où il sert.

## Environnement de dev : mode hybride (ADR 0006)

- **Ce qui tourne est dans Docker** : web, api, realtime (3 répliques), worker, Postgres, Redis, un serveur S3 local (`adobe/s3mock`) et Caddy. Les apps tournent dans l'image `node:24-slim`, sans Dockerfile de dev, avec rechargement à chaud via bind mount (`node --watch` pour les apps Node, `vite dev` pour le web). Un service `migrate` s'exécute une fois avant `api` et `worker`.
- **L'outillage tourne sur l'hôte** : Node et pnpm installés localement (versions du tableau). C'est sur l'hôte qu'on lance `pnpm install`, le typecheck, le lint, les tests et les commandes Drizzle.
- **Un seul `node_modules`, partagé** : installé sur l'hôte et lu par les conteneurs via le bind mount. Les binaires natifs sont installés pour les deux plateformes grâce à `pnpm-workspace.yaml` :
  ```yaml
  supportedArchitectures:
    os: [current, linux]
    cpu: [current, arm64]
    libc: [current, glibc]
  ```
  `pnpm install` ne se lance jamais dans un conteneur. Les images sont basées sur Debian (`-slim`, glibc), jamais Alpine (musl).
- **Ports exposés** : Postgres (5432), Redis (6379) et S3 (9090) sur `127.0.0.1` pour l'outillage et les tests ; Caddy (8080) sur toutes les interfaces, pour tester depuis un vrai téléphone du réseau local.
- **`PUBLIC_ORIGIN`** est configurable dans `.env` : c'est l'URL encodée dans le QR code. Pour jouer depuis un téléphone, y mettre l'IP locale du Mac (`http://192.168.x.x:8080`).
- **OrbStack (optionnel)** : les domaines `*.quorum.orb.local` en HTTPS sont pratiques pour tester `wss://`, mais rien ne doit en dépendre. Le projet tourne aussi avec Docker Desktop ou sous Linux.

## Commandes

```bash
# Sur l'hôte
pnpm install
pnpm typecheck      # tsc + svelte-check
pnpm lint
pnpm test           # Vitest (les tests d'intégration utilisent Postgres, Redis et le S3 du Compose, dans des bases dédiées)
pnpm db:generate    # générer une migration Drizzle

# Docker (Makefile = simples alias de docker compose)
make up | down | logs
make e2e            # Playwright, profil e2e (image officielle, même version que la dépendance)
make chaos          # tue le coordinateur d'une partie en pleine question (pile lancée par make up)

# Production, appliquée à la main
railway config plan     # puis railway config apply
```

## Svelte : plugin officiel

Le plugin Svelte pour Claude Code (marketplace `sveltejs/ai-tools`, plugin `svelte`) est activé dans les réglages utilisateur de Claude Code : `.claude/` est ignoré par git.

- Avant d'écrire un composant ou une route Svelte, consulter la documentation via le serveur MCP Svelte plutôt que de s'appuyer sur sa mémoire : Svelte 5 a beaucoup changé.
- Après toute création ou modification d'un fichier `.svelte`, `.svelte.ts` ou d'une route SvelteKit, le passer à l'autofixer Svelte et corriger ce qu'il signale.

## Simplicité : priorité absolue

En cas de doute, choisir la version qui a le moins de code.

- Pas d'abstraction anticipée : pas d'interface, de classe, de factory ou de couche générique sans au moins deux usages réels.
- Pas de code spéculatif : pas d'option, de paramètre ou de cas géré "au cas où".
- Pas de vérification défensive pour un cas que les types rendent impossible.
- Fonctions simples et objets littéraux plutôt que classes, sauf état encapsulé qui le justifie vraiment.
- Une fonction de quelques lignes utilisée une seule fois reste à côté de son appelant.
- Pas de fichiers barrel, sauf le point d'entrée public d'un package.
- Des noms explicites plutôt que des commentaires. Un commentaire n'explique que le *pourquoi* d'un choix non évident. Pas de JSDoc quand le nom et les types suffisent.
- Logs uniquement aux endroits utiles : connexion, erreur, transition de partie.
- Tests : un test par comportement, `test.each` pour les variantes, pas de mock quand une fonction pure ou le Redis de test suffit.
- Diffs minimaux : pas de refactoring ni de reformatage hors de la tâche. Le code mort est supprimé, pas commenté.
- Pas de fichier de documentation sans demande explicite (les ADR sont l'exception prévue).
- Réponses dans le terminal : courtes, ce qui a changé et ce qui reste, en quelques lignes.

## TypeScript strict

### tsconfig

`packages/config/tsconfig.base.json` :

```jsonc
{
  "compilerOptions": {
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noImplicitReturns": true,
    "noFallthroughCasesInSwitch": true,
    "noPropertyAccessFromIndexSignature": true,
    "verbatimModuleSyntax": true,
    "erasableSyntaxOnly": true,
    "allowImportingTsExtensions": true,
    "noEmit": true,
    "skipLibCheck": true
  }
}
```

- Apps Node et packages : étendent `@quorum/config/tsconfig.node.json`, qui ajoute à la base `"module": "nodenext"`, `"target": "es2024"`, `"lib": ["es2024"]` et `"types": ["node"]`. Avec TypeScript 6, `types` est vide par défaut : chaque tsconfig déclare explicitement les types globaux dont il a besoin.
- `apps/web` : `"extends": ["./.svelte-kit/tsconfig.json", "@quorum/config/tsconfig.base.json"]`. La résolution `bundler` de SvelteKit est conservée.
- Tous les packages du monorepo utilisent le scope `@quorum/` et exposent leurs sources directement : `"exports": { ".": "./src/index.ts" }`. Le code propre à Node a son propre point d'entrée, que le web n'importe pas (`@quorum/protocol/token`, qui utilise `node:crypto`).

### ESLint

`typescript-eslint` presets `strict-type-checked` et `stylistic-type-checked`, plus `eslint-plugin-svelte`. En erreur : `no-explicit-any`, toutes les règles `no-unsafe-*`, `no-non-null-assertion`, `switch-exhaustiveness-check`, `ban-ts-comment` (`@ts-expect-error` seulement avec description), `consistent-type-assertions` avec `assertionStyle: "never"` (seul `as const` reste permis).

### Conventions

- Jamais de `any`. Donnée inconnue : `unknown`, puis validation zod.
- Toute donnée externe est validée par zod à la frontière : messages WebSocket, requêtes HTTP, variables d'environnement, données relues depuis Redis. Types dérivés avec `z.infer`, jamais dupliqués.
- Identifiants branded créés par zod (`.brand()`) : `GameId`, `PlayerId`, `QuizId`, `QuestionId`, `TeamId`. Jamais de `string` brut à leur place.
- Unions discriminées pour les états et les messages, `switch` exhaustif.
- Erreur attendue (réponse hors délai, PIN invalide...) : retournée dans une union `{ ok: true, ... } | { ok: false, error }`. Les exceptions sont réservées aux bugs et pannes d'infrastructure.
- Le temps n'est jamais lu dans la logique métier : chaque commande porte son horodatage `at`.
- `satisfies` plutôt qu'une annotation quand on veut garder le type inféré.
- Syntaxe effaçable uniquement (imposée par `erasableSyntaxOnly`) : pas d'`enum`, de `namespace` ni de parameter properties. À la place : unions de chaînes ou objets `as const`.
- Imports relatifs avec l'extension `.ts`, imports de types avec `import type`.

### Svelte

Svelte 5 avec runes uniquement. Props typées ainsi : `let { quiz }: Props = $props()`. `svelte-check --fail-on-warnings` doit passer.

## Prod et CI

- **Prod** : Railway (ADR 0012), sur https://quorum-live.up.railway.app. L'infrastructure est décrite dans `.railway/railway.ts` et appliquée à la main (`railway config plan`, puis `railway config apply`). Chaque app est redéployée à chaque push sur `main`, une fois la CI verte, si ses sources ont changé. Caddy est le seul service public ; la migration est la commande de pré-déploiement de `api`. Aucun secret dans le dépôt : `preserve()` garde la valeur posée dans Railway.
- **Images** : un Dockerfile multi-stage par app, construit depuis la racine du dépôt. `turbo prune --docker`, `pnpm install --prod --frozen-lockfile` dans l'image (plateforme Linux uniquement), puis `CMD ["node", "src/main.ts"]`, Node lancé directement pour recevoir `SIGTERM`. Image `node:24-slim`, utilisateur non root, `HEALTHCHECK` (sauf le worker, qui n'expose rien). Le web fait exception : il est compilé par Vite et lancé par `node build`. Ne pas utiliser `pnpm deploy` : il copie les packages internes dans `node_modules`, où Node refuse d'exécuter du TypeScript.
- **CI** : GitHub Actions. Node et pnpm installés depuis `.nvmrc` et `packageManager`. Un job lance lint, typecheck et tests, avec Postgres, Redis et le S3 local en services de job, aux mêmes versions. Un autre lance `make up`, `make e2e` puis `make chaos`.

## Règles de travail

- Avant de déclarer une tâche terminée : `pnpm typecheck`, `pnpm lint` et `pnpm test` passent sans erreur ni warning.
- Toute logique de jeu va dans `game-engine`, jamais dans `realtime` ni dans le front.
- Pas de nouvelle dépendance sans justification ; préférer la librairie standard de Node. Toute dépendance respecte la politique de versions.
- Avant chaque commit qui touche du code : lancer le skill `/simplify` de Claude Code.
- Commits au format Conventional Commits, description en français (`feat(game-engine): ...`). Pas de portée quand le changement touche plusieurs apps ou packages.
- Petites étapes : une fonctionnalité testée à la fois.
- En cas de doute sur un choix produit ou d'architecture, demander plutôt que supposer.
