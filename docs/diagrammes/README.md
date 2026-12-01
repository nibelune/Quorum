# Schémas de Quorum

Ces schémas illustrent `docs/architecture.md` : ils montrent le *comment* en images. Le *pourquoi* des choix reste dans `docs/adr/`.
Ils sont écrits en Mermaid, que GitHub et la plupart des éditeurs affichent directement.

| Fichier | Ce qu'il montre |
|---|---|
| [architecture.md](architecture.md) | Les services et leurs échanges, la production sur Railway, le Compose de dev, les dépendances du monorepo, la CI |
| [messages.md](messages.md) | L'envoi et la réception des messages : chemin d'une commande, traitement côté serveur et côté client, rejoindre une partie, répondre, le chrono, la création d'une partie, la projection par destinataire, la synchronisation d'horloge |
| [multi-noeuds.md](multi-noeuds.md) | Les rôles des nœuds, le coordinateur et son lease, la bascule après une panne, la reconnexion par `lastSeq`, l'ordre de livraison, l'arrêt progressif, le jeton animateur expiré |
| [etats.md](etats.md) | Les machines à états : phases d'une partie, connexion côté serveur et côté client, rôle d'un nœud ; les règles de validation d'une réponse et de départ d'un joueur |
| [donnees.md](donnees.md) | Le schéma Postgres, la vie des clés Redis et qui les utilise, l'état d'une partie, la persistance des résultats, le cycle de vie des images |

Un schéma décrit le code tel qu'il est : en cas de doute, le code fait foi, et le schéma est à corriger dans la même PR.

## Couleurs : lisibles sur fond clair comme sur fond sombre

Les schémas imposent leur propre palette au lieu de suivre le thème de l'afficheur : formes claires, texte foncé, traits gris moyen. Le fond de la page reste transparent : aucun texte ne doit donc y être posé directement, sinon il disparaîtrait sur l'un des deux fonds. Pour un nouveau schéma :

- **Copier la première ligne d'un schéma existant** (`%%{init: ...}%%`) : c'est la palette, identique partout.
- **Diagramme de séquence** : poser tout le contenu, après les `participant`, dans un fond clair (`rect rgb(246, 248, 250)` ... `end`), et utiliser `participant` plutôt que `actor`, dont le nom s'affiche directement sur le fond de la page.
- **Message d'un participant vers lui-même**, quand ce participant est le premier ou le dernier : couper un texte long avec `<br/>`, sans quoi il déborde du fond clair.
- **Pas de cardinalités** (`"1..*"`) dans un diagramme de classes : elles s'affichent sur le fond de la page.
