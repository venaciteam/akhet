# Akhet pour Stream Deck

Deux touches, dans la catégorie **Akhet** : **Claude** et **Codex / ChatGPT Work**. Stream Deck 6.6 ou plus récent, Windows 10 ou macOS 13 au minimum.

![Les touches, avec des valeurs d'exemple](preview/touches.png)

Un appui bascule entre les fenêtres disponibles (5 heures, 7 jours). Textes en huit langues ; une partie des réglages de la touche Codex n'est qu'en français et en anglais.

Chaque touche a ses réglages d'apparence :

- **Au centre** : le temps restant ou le pourcentage, l'autre en plus petit. **Libellé** y ajoute le nom de la fenêtre.
- **Style** : arc, anneau, carré-jauge qui se remplit, chiffre et barre, ou chiffre seul.
- **Couleur** : un dégradé du vert au rouge, ou une couleur unie (neutre, prune, bleu, vert), remplacée par du jaune à partir de 70 % et du rouge à partir de 90 %.
- **Cadre d'alerte** : dès 70, 80 ou 90 %, ou jamais. Il prend la couleur de la jauge : jaune puis rouge, avec un orange à 80 % pour le dégradé.
- **Afficher** : le nom, le signe % et la deuxième valeur, chacun avec sa case. Moins il en reste, plus le chiffre est grand et centré.

Un point rouge en haut à droite annonce que la limite de la fenêtre affichée tombera avant la remise à zéro, au rythme actuel. Il ne dépend ni du pourcentage, ni du cadre d'alerte. Le calcul est celui des applis Mac et Windows : sur 7 jours, le rythme des 8 dernières heures ; sur les autres fenêtres, la moyenne depuis leur début. Rien n'est annoncé pendant les 8 premières heures d'une semaine, ni pendant la première demi-heure d'une fenêtre de 5 heures.

Pour mesurer ce rythme après un redémarrage, le plugin garde les relevés des 8 dernières heures, des pourcentages et des dates, dans `stream-deck-claude.json` et `stream-deck-codex.json` (`%APPDATA%\Akhet` sur Windows, `~/Library/Application Support/Akhet` sur Mac). À l'ouverture, il reprend aussi ceux du journal de l'appli, si elle est installée. Sans relevé assez ancien, le rythme part du début de la fenêtre.

Tout en bas des réglages : la version installée et « Rechercher une mise à jour ». Le plugin demande alors à GitHub le numéro de la dernière version, jamais de lui-même. S'il y en a une plus récente, « Télécharger » l'ouvre dans le navigateur ; le fichier s'installe en l'ouvrant.

## La touche Claude

Ses chiffres viennent du mod d'Akhet, ajouté à Claude Code depuis les réglages de la touche (bouton **Installer**), ou déjà posé par l'appli Windows ou Mac. Ils arrivent avec chaque réponse de Claude Code, pour les sessions ouvertes après l'installation.

- Gris : aucune réponse depuis plus d'une heure.
- `—` : aucun chiffre encore, ou fenêtre remise à zéro depuis la dernière réponse.

Le mod est copié dans `~/.claude/akhet-mod`, hors du plugin : désinstaller le plugin ne le retire pas. Le retirer d'abord depuis les réglages de la touche.

## La touche Codex

La jauge indique le pourcentage consommé que donne le programme Codex, avec les fenêtres et l'heure de remise à zéro fournies par OpenAI. Ce n'est ni un compteur de tous les plafonds de ChatGPT, ni un suivi de facturation de l'API.

Le plugin lance brièvement le programme Codex de l'ordinateur et lit `account/rateLimits/read`, avec la connexion gérée par Codex. Il ne lit ni ne garde aucun jeton et ne lance aucune conversation. Une lecture par minute au plus, partagée entre les touches, et aucune quand aucune touche Codex n'est visible. Une erreur grise la dernière mesure ; une déconnexion la retire.

Codex doit être installé et connecté avec un compte ChatGPT. Il est trouvé aux emplacements habituels ; sinon, indiquer son chemin complet dans **Connexion et réglages avancés**. Une connexion par clé API ne donne pas ces quotas.

## Fabriquer

Avec Node.js, depuis ce dossier :

```powershell
npm ci
npm ci --omit=dev --prefix city.vena.akhet.sdPlugin
npm test
npm run validate
npm run pack
```

Le paquet est `dist/city.vena.akhet.streamDeckPlugin`. `tools/prepare.mjs`, lancé tout seul avant ces commandes, copie dans le plugin le mod, l'icône et la licence, dont l'original est ailleurs dans le dépôt.

| Commande | Rôle |
| --- | --- |
| `npm run check:codex` | lit une fois les quotas Codex, sans afficher d'identifiant |
| `npm run icons` | refait les icônes des actions et de la catégorie |
| `npm run preview` | refait `preview/touches.png` |
| `node tools/preview-i18n.mjs` | planche des durées dans les huit langues |
| `node tools/install.mjs` | copie le plugin dans Stream Deck, pour le développement |

## Références

- [OpenAI : quotas de Codex et de ChatGPT](https://learn.chatgpt.com/docs/pricing)
- [OpenAI : protocole app-server et lecture des limites](https://learn.chatgpt.com/docs/app-server)
- [Elgato : création de l'installateur](https://docs.elgato.com/streamdeck/cli/commands/pack/)
