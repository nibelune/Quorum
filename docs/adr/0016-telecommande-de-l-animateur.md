# 0016 : une télécommande pour l'animateur, séparée de l'écran public

- Statut : acceptée
- Date : 2026-12-26

## Contexte

L'écran projeté servait aussi à animer : boutons, liste des joueurs et exclusions s'affichaient devant la salle, et l'animateur devait rester près de l'ordinateur.

## Décision

- **Deux écrans.** `/host/[gameId]` n'affiche que le jeu : code pour rejoindre, question, choix, chrono, révélation, classement, podium. `/remote`, pensé pour un téléphone, porte toutes les commandes, la liste des joueurs et le nombre de réponses.
- **Un QR code privé** ouvre la télécommande sans connexion. Il s'affiche sur la page de lancement du tableau de bord, jamais sur l'écran public.
- **Ce code contient un jeton `role: "host"`**, délivré au seul propriétaire de la partie (`POST /api/games/:id/remote-token`) et valable 12 h : sans session, le téléphone ne peut pas en redemander un. Il est placé dans le fragment de l'URL, que le navigateur n'envoie pas au serveur.
- **Masquer un mot d'un nuage devient une commande** (`hide_word`), puisque le mot est touché sur un écran et disparaît d'un autre. Le masquage est dans l'état de la partie : il survit à un rechargement. Les statistiques gardent tous les mots.

## Option écartée

**Se connecter à son compte sur le téléphone** : aucun jeton à partager, mais un mot de passe à saisir avant chaque première partie.

## Conséquences

- Quiconque scanne le code contrôle la partie, et le jeton ne peut pas être révoqué. Il ne vaut que pour cette partie, dont les clés Redis expirent 2 h après la dernière action.
- L'écran public et la télécommande ont le même rôle pour `realtime` : ni nouveau rôle, ni nouvelle vue.
- Sans téléphone, la télécommande s'ouvre dans un autre onglet de l'ordinateur.
