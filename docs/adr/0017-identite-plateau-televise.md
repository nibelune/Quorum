# 0017 : l'identité visuelle, un plateau de jeu télévisé

- Statut : acceptée
- Date : 2026-12-26

## Contexte

Les écrans avaient un style neutre, proche de n'importe quel outil en ligne. L'écran public est pourtant un spectacle, vu de loin par toute une salle.

## Décision

- **Deux ambiances, un seul jeu de variables CSS.** Les écrans de jeu sont « à l'antenne » (classe `on-air`), sur le velours sombre du plateau. La connexion et l'espace animateur sont « en coulisses », sur fond clair, pour lire et saisir longtemps.
- **Une rampe d'ampoules** entoure l'écran public et s'éteint avec le temps pendant une question. C'est le seul effet spectaculaire, avec la montée du podium. Le nombre de secondes reste affiché.
- **Les réponses sont des pupitres**, allumés à leur couleur, éteints à la révélation quand elles sont fausses. Les formes et la palette Okabe-Ito ne changent pas : aucune réponse n'est identifiée par sa seule couleur.
- **Deux polices libres (OFL)** : Anybody, très large, pour les titres et les chiffres ; Familjen Grotesk pour le texte. Elles viennent de Fontsource et sont servies par l'application : aucune requête vers un tiers.

## Conséquences

- Deux dépendances de développement, sans code : des feuilles de style et des fichiers de police, intégrés à la compilation.
- Un nouvel écran de jeu porte la classe `on-air` sur son `<main>` ; ses couleurs suivent.
- Après un rechargement en pleine question, la rampe repart pleine : le client connaît l'échéance, pas la durée.
