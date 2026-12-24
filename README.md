<p align="center">
  <img src="assets/logo/akhet-512.png" alt="Logo d'Akhet" width="112">
</p>

<h1 align="center">Akhet</h1>

<p align="center">
  <strong>Votre quota Claude, d'un coup d'œil.</strong><br>
  Mac, Windows et Stream Deck
</p>

<p align="center">
  <a href="https://akhet.vena.city"><strong>akhet.vena.city</strong></a>
</p>

Où en est l'abonnement Claude, et quand le compteur repart-il à zéro ? Akhet l'affiche là où le regard passe déjà : dans la barre de menu du Mac, à côté de l'horloge de Windows ou sur une touche de Stream Deck. Sur Mac et Windows, il prolonge aussi le rythme des dernières heures, et prévient quand la limite risque de tomber trop tôt.

*Akhet* : en égyptien ancien, la saison de la crue du Nil, qui revenait à chaque cycle remettre les terres à niveau.

> Projet indépendant, sans lien avec Anthropic, OpenAI ni Elgato. Claude est une marque d'Anthropic, ChatGPT et Codex sont des marques d'OpenAI.

![Barre de menu du Mac : une jauge à 46 % et le temps restant à côté, avec le menu ouvert sur le détail des deux fenêtres et la prévision](docs/captures/mac.png)

<!-- Liens permanents vers la dernière version : chaque publication doit joindre ces fichiers, avec ces noms exacts (Akhet-Setup.exe, Akhet-macOS.dmg, Akhet.streamDeckPlugin). -->

## Télécharger

**Windows 10** (version 2004 ou plus récente) **et 11**, 64 bits :

- **[Télécharger l'installateur pour Windows](https://github.com/venaciteam/akhet/releases/latest/download/Akhet-Setup.exe)** : il s'installe sans droits administrateur.

**Mac avec puce Apple** (M1 et plus récent, macOS 14 ou plus récent) :

- **[Télécharger Akhet pour Mac](https://github.com/venaciteam/akhet/releases/latest/download/Akhet-macOS.dmg)** : ouvrir le `.dmg` et glisser Akhet dans **Applications**.

**Stream Deck** (logiciel 6.6 ou plus récent, Windows et Mac) :

- **[Télécharger le plugin](https://github.com/venaciteam/akhet/releases/latest/download/Akhet.streamDeckPlugin)** : ouvrir le fichier, Stream Deck l'ajoute. Il marche avec l'appli ou sans elle.

Il faut aussi [Claude Code](https://code.claude.com/docs) sur l'ordinateur et un abonnement Claude Pro, Max ou Ultra (voir [Ce qu'il faut](#ce-quil-faut)). Akhet n'est pas signé : le message du système au premier lancement et les étapes sont dans [Installation](#installation). Toutes les versions : [publications](../../releases).

| Windows | Styles et couleurs | Stream Deck |
| --- | --- | --- |
| ![Barre des tâches de Windows : une icône en forme de jauge à côté de l'horloge, et son info-bulle](docs/captures/windows.png) | ![Les cinq styles d'icône en neutre, prune, bleu et vert, en orange à 72 %, et avec le point rouge d'alerte](docs/captures/styles.png) | ![Huit touches de Stream Deck : les cinq styles, dont un avec le point rouge d'alerte, une touche réduite au chiffre, une jaune à 74 % et une rouge à 94 %](docs/captures/stream-deck.png) |

Affichages du Mac et de Windows reconstitués, valeurs d'exemple.

## Ce que fait Akhet

- **Le chiffre, toujours visible** : la part utilisée de l'abonnement, pour la fenêtre de 5 heures, celle de 7 jours, ou les deux sur Mac. Le temps avant la remise à zéro est à côté sur Mac, au survol sur Windows, au centre de la touche sur Stream Deck.
- **La prévision** (Mac et Windows) : pour la semaine, le rythme des 8 dernières heures, prolongé jusqu'à la remise à zéro. Akhet donne le jour et l'heure où la limite tombera, ou la part utilisée à la fin. La moyenne de la semaine reste à côté, pour comparer. Pour la fenêtre de 5 heures, le calcul part de la moyenne depuis son début.
- **L'alerte** : un point rouge apparaît en haut à droite de l'icône, ou de la touche sur Stream Deck, quand la limite est prévue avant la remise à zéro. Il ne dépend pas du pourcentage : 90 % une heure avant la fin de la semaine n'a rien d'inquiétant, 20 % dès le premier jour peut l'être.
- **La couleur**, elle, suit le pourcentage : celle du menu, puis orange dès 70 % et rouge dès 90 %. Sur Stream Deck, le jaune remplace l'orange.
- **L'apparence au choix**, dans le menu : cinq styles (texte, carré, carré-jauge, pastille, anneau) et quatre couleurs. Sur Windows, la pastille, trop large, devient un chiffre au-dessus d'une barre.
- **Stream Deck** : une touche pour Claude, une pour Codex et ChatGPT Work. Un appui passe d'une fenêtre à l'autre. Style, couleur et cadre d'alerte se choisissent pour chaque touche, et chaque élément s'affiche ou se masque, jusqu'à ne garder que le chiffre.
- **Un chiffre qui date se voit** : il passe en gris après une heure sans réponse de Claude Code, et laisse la place à un tiret après une remise à zéro.

Le détail de chaque outil : [Mac](mac/README.md), [Windows](windows/README.md), [Stream Deck](streamdeck/README.md). Les applis Mac et Windows sont en français, le plugin en huit langues (réglages de la touche Codex : français et anglais).

## Ce qu'il faut

- **Claude Code**, à jour, dans un terminal ou dans l'application Claude.
- Un **abonnement Claude Pro, Max ou Ultra**. Une facturation à l'usage, par clé API, n'a pas de quota à afficher.
- Pour la touche Codex seulement : le programme Codex, connecté avec un compte ChatGPT.

## D'où viennent les chiffres

**Claude** : un petit mod ([`mod/`](mod)) ajouté à Claude Code. Après chaque réponse, il note dans `~/.claude/usage-snapshot.json` la part utilisée de l'abonnement et l'heure de remise à zéro, avec le moment de la mesure. Akhet lit ce fichier. Il n'envoie aucune requête à Anthropic et ne lit aucun jeton de connexion.

- Le chiffre arrive donc avec une réponse de Claude Code. Il compte tout l'abonnement, mais une consommation faite sur mobile ou sur claude.ai n'apparaît qu'à la réponse suivante.
- Akhet propose d'ajouter le mod, le met à jour et sait le retirer, par les commandes officielles `claude plugin`.
- Les mods de Claude Code sont encore en accès anticipé : si Anthropic les change, une mise à jour d'Akhet peut être nécessaire.

**Codex** (plugin Stream Deck seulement) : le programme Codex installé sur l'ordinateur, par son protocole officiel, une fois par minute au plus.

## Installation

### Windows

1. Télécharger [`Akhet-Setup.exe`](https://github.com/venaciteam/akhet/releases/latest/download/Akhet-Setup.exe) et le lancer : il s'installe pour l'utilisateur courant, sans droits administrateur, et s'ouvrira avec Windows (réglable dans son menu).
2. Accepter l'ajout du mod à Claude Code, puis ouvrir une nouvelle session : le chiffre arrive avec la première réponse.
3. Windows range l'icône derrière la flèche **^** : la faire glisser sur la barre des tâches pour qu'elle reste visible.

> [!NOTE]
> Akhet n'est pas signé numériquement. Windows peut afficher « Windows a protégé votre ordinateur » : cliquer sur « Informations complémentaires », puis « Exécuter quand même ».

### Mac

1. Télécharger [`Akhet-macOS.dmg`](https://github.com/venaciteam/akhet/releases/latest/download/Akhet-macOS.dmg), l'ouvrir et glisser Akhet dans **Applications**.
2. Au premier lancement, macOS bloque Akhet, qui n'a pas d'identité de développeur Apple :
   - **macOS 15 (Sequoia) et suivants** : ouvrir Akhet une fois (macOS refuse, cliquer sur **Terminé**), puis **Réglages Système** › **Confidentialité et sécurité** › tout en bas, **Ouvrir quand même**, et confirmer.
   - **macOS 14 (Sonoma)** : clic droit sur Akhet › **Ouvrir**, puis **Ouvrir** dans l'avertissement.
   - Dans tous les cas, le Terminal fait la même chose : `xattr -dr com.apple.quarantine /Applications/Akhet.app`

   Ensuite Akhet s'ouvre normalement.
3. Accepter l'ajout du mod à Claude Code, puis ouvrir une nouvelle session : le chiffre arrive avec la première réponse. « Ouvrir au démarrage » se coche dans le menu.

### Stream Deck

1. Ouvrir [`Akhet.streamDeckPlugin`](https://github.com/venaciteam/akhet/releases/latest/download/Akhet.streamDeckPlugin), puis glisser une touche de la catégorie **Akhet**.
2. Dans les réglages de la touche Claude, cliquer sur **Installer** pour ajouter le mod, sauf si l'appli l'a déjà fait.

## Mises à jour

Sur Mac et Windows, Akhet cherche une nouvelle version sur GitHub peu après son ouverture, puis toutes les 12 heures. Elle s'installe toute seule et Akhet se relance ; les réglages sont conservés. « Mises à jour automatiques », dans le menu, coupe cette installation : une nouvelle version est alors seulement signalée. « Rechercher une mise à jour » vérifie tout de suite, et installe la version trouvée.

Le plugin Stream Deck ne se met pas à jour tout seul. Dans les réglages d'une touche, « Rechercher une mise à jour » indique s'il existe une version plus récente ; « Télécharger » la récupère avec le navigateur. Il reste à ouvrir le fichier : Stream Deck installe la nouvelle version.

## Désinstallation

Retirer d'abord le mod : menu d'Akhet, « Retirer le mod de Claude Code », ou réglages de la touche Claude. Ensuite :

- **Windows** : Paramètres › Applications › Akhet › Désinstaller. Les réglages et le journal restent dans `%APPDATA%\Akhet`.
- **Mac** : quitter Akhet, puis le glisser depuis **Applications** dans la Corbeille. Le journal reste dans `~/Library/Application Support/Akhet`, les réglages sous le nom `city.vena.akhet`.
- **Stream Deck** : Préférences › Plugins › Akhet › Désinstaller. Les relevés récents restent dans le même dossier que ceux des applis, sous les noms `stream-deck-claude.json` et `stream-deck-codex.json`.
- **Partout** : le dernier chiffre noté reste dans `~/.claude/usage-snapshot.json`.

Ces fichiers peuvent être supprimés sans risque.

## Confidentialité

Akhet ne collecte rien et n'envoie rien. Il ne lit ni les conversations, ni la connexion au compte Claude. Les pourcentages et les heures de remise à zéro restent sur l'ordinateur, dans un journal tenu par les applis Mac et Windows, dont les lignes de plus de 30 jours sont retirées à chaque ouverture. Le plugin garde de son côté les relevés des 8 dernières heures, pour la prévision. Les applis ne se connectent à Internet que pour chercher leurs mises à jour sur GitHub. Le plugin ne le fait qu'à la demande, par le bouton « Rechercher une mise à jour » ; pour la touche Codex, c'est le programme Codex qui interroge OpenAI, avec sa propre connexion.

## Signaler un problème

Les bugs et les idées sont les bienvenus dans les [issues](../../issues) du dépôt (un compte GitHub est nécessaire, et une issue est publique). Indiquer l'outil concerné, sa version (dans le menu) et celle du système. La commande `--etat`, décrite dans le README de chaque appli, donne un résumé à joindre ; relire les chemins affichés, qui contiennent le nom de la session de l'ordinateur.

Sans compte GitHub, ou pour un message privé : contact@vena.city.

## Pour développer

| Dossier | Contenu |
| --- | --- |
| [`mac/`](mac/README.md) | l'appli Mac, en Swift, sans dépendance : `mac/build.sh` |
| [`windows/`](windows/README.md) | l'appli Windows, en Rust : `windows\essai.ps1` |
| [`streamdeck/`](streamdeck/README.md) | le plugin, en JavaScript : commandes dans son README |
| `mod/` | le mod commun, livré dans les trois outils : `claude plugin test mod` |
| `assets/logo/` | l'icône et le script qui la dessine |
| `outils/` | `version.mjs` change la version partout, `licences.mjs` réunit les licences des bibliothèques |
| `scripts/` | `publier.ps1` (PC) et `publier.sh` (Mac) fabriquent et publient une version |

Les règles (lecture du fichier, prévision, alerte) sont les mêmes dans les trois outils, l'apparence dans les deux applis, et les essais portent les mêmes cas : une évolution se fait partout.

### Publier une version

Chaque machine fabrique pour son système, à partir du même commit, `origin/main`, dans une copie propre hors du dépôt (`%VENACITY_BUILD%\akhet` ou `%LOCALAPPDATA%\venacity-build\akhet` sur le PC, `~/Library/Caches/venacity-build/akhet` sur le Mac ; `AKHET_BUILD_DIR` remplace ce dossier). Il faut [GitHub CLI](https://cli.github.com) connecté.

1. `node outils/version.mjs X.Y.Z`, écrire `notes/vX.Y.Z.md`, commit et push sur `main`.
2. Essai, sans rien envoyer : `.\scripts\publier.ps1 -Essai` sur le PC, `scripts/publier.sh --essai` sur le Mac.
3. Publication : le PC d'abord (`.\scripts\publier.ps1`), qui crée la version en **brouillon** avec l'installateur et le plugin ; le Mac ensuite (`scripts/publier.sh`), qui ajoute ses fichiers et publie quand tout est là.

## Licence

Akhet est un logiciel libre et gratuit, sous licence [GPL v3 ou ultérieure](LICENSE). © 2026 Venacity

Il s'appuie sur [Velopack](https://velopack.io) pour l'installation et les mises à jour de Windows, [windows-rs](https://github.com/microsoft/windows-rs), [chrono](https://github.com/chronotope/chrono) et [serde](https://serde.rs), et, pour le plugin, sur le [SDK Stream Deck](https://docs.elgato.com/streamdeck/sdk/) d'Elgato et [sdpi-components](https://sdpi-components.dev), chacun sous sa propre licence libre. Leurs textes sont livrés avec le programme.
