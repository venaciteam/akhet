# Akhet pour Windows

Une icône à côté de l'horloge montre le pourcentage utilisé de l'abonnement Claude. Windows 10 (version 2004) ou plus récent, 64 bits.

## Ce qu'on voit

- **L'icône** : le pourcentage de la fenêtre choisie (5 heures ou 7 jours).
  - gris : aucune réponse de Claude Code depuis plus d'une heure ;
  - orange : 70 % ou plus ;
  - rouge : 90 % ou plus ;
  - point rouge en haut à droite : à ce rythme, la limite tombe avant la remise à zéro ;
  - `–` : aucun chiffre encore, ou fenêtre remise à zéro depuis la dernière réponse.
- **Au survol** : les deux fenêtres, leur remise à zéro et leur prévision en forme courte.
- **Au clic** : le menu. Le détail des fenêtres (cliquer l'une d'elles l'affiche dans l'icône), l'apparence, l'âge du chiffre, le mod de Claude Code, l'ouverture au démarrage et les mises à jour.

À la première ouverture, Windows range l'icône derrière la flèche **^** : la faire glisser sur la barre des tâches pour qu'elle reste visible.

## L'apparence

Dans le menu, « Apparence » :

- **Style** : chiffre seul, carré, carré-jauge (il se remplit par le bas), chiffre et barre, anneau.
- **Couleur** : neutre, prune, bleu, vert, jusqu'à 70 %.

Les choix sont les mêmes que sur Mac, à deux limites près. Windows n'accepte ici qu'un petit carré : la pastille du Mac y devient un chiffre au-dessus d'une barre, et le temps restant se lit au survol. Sur un écran à 100 %, l'icône ne fait que 16 pixels : le chiffre de l'anneau y est très petit.

## La prévision

Sur 7 jours : le rythme des 8 dernières heures, prolongé jusqu'à la remise à zéro ; en dessous, la moyenne de la semaine. Sur 5 heures : la moyenne depuis le début de la fenêtre. Le point rouge ne s'allume qu'à partir de 102 % prévus et ne s'éteint que sous 98 %, les pourcentages reçus étant entiers.

## Fichiers

Les données sont dans `%APPDATA%\Akhet` : `releves.jsonl` (journal des chiffres et des mises à jour ; les lignes de plus de 30 jours sont retirées à l'ouverture), `reglages.json`, `mise-a-jour.json`, `akhet.png` (image des notifications).

Le programme installé est dans `%LOCALAPPDATA%\AkhetApp`. « Ouvrir au démarrage » écrit la valeur `Akhet` dans `HKCU\Software\Microsoft\Windows\CurrentVersion\Run`.

## Fabriquer

```powershell
.\essai.ps1
```

Tests, fabrication dans `%VENACITY_BUILD%\akhet`, puis ouverture d'une copie d'essai, sans installation (`-SansOuvrir` pour s'arrêter avant). Une version se publie avec `..\scripts\publier.ps1`.

## Options

| Option | Effet |
| --- | --- |
| `--etat` | Ce que dit le fichier du mod, la prévision et l'état du mod |
| `--mod poser`, `--mod retirer` | La même chose que le menu |
| `--notification` | Envoie une notification d'essai |
| `--apercu <dossier>` | Dessine tous les styles de l'icône, à trois tailles |

La console d'une appli Windows ne s'affiche pas d'elle-même : ajouter `| Out-String`.

## Structure

| Fichier | Rôle |
| --- | --- |
| `appli.rs` | icône, info-bulle, menu, cycle de lecture |
| `source.rs` | lecture du fichier du mod |
| `mod_claude.rs` | pose et retrait du mod dans Claude Code |
| `prevision.rs`, `historique.rs` | prévisions et relevés des 8 dernières heures |
| `usage.rs` | modèle de données et formatage |
| `maj.rs` | mises à jour (Velopack) |
| `notification.rs` | notifications au nom d'Akhet |
| `journal.rs`, `reglages.rs`, `demarrage.rs` | journal, réglages, ouverture au démarrage |
| `icone.rs` | styles, couleurs et dessin de l'icône |
