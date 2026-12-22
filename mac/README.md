# Akhet pour Mac

Affiche la consommation de l'abonnement Claude dans la barre de menu. macOS 14 ou plus récent, puce Apple.

Dans la barre : le pourcentage utilisé, et à côté le temps restant avant la remise à zéro.

- **gris** : aucune réponse de Claude Code depuis plus d'une heure ;
- **orange** : à ce rythme, la limite tombe avant la remise à zéro (coin orange sur un carré neutre ou gris, ⚠︎ en style texte) ;
- **rouge** : 100 % (sauf en neutre) ;
- **–** : aucun chiffre encore, ou fenêtre remise à zéro depuis la dernière réponse.

## L'apparence

Dans le menu, « Apparence » :

- **Style** : texte (`3h56 | 46%`), carré, carré-jauge (il se remplit par le bas), pastille (de gauche à droite), anneau.
- **Couleur** : neutre, prune, bleu, vert. Texte et neutre ensemble se fondent dans les autres éléments de la barre.
- **Temps restant à côté** : oui ou non.

## Le menu

- Les deux fenêtres (5 heures et 7 jours), chacune suivie de sa prévision.
- Ce qui s'affiche dans la barre : 5 h, 7 jours, ou les deux ; et l'apparence.
- L'âge du chiffre, et le mod de Claude Code : l'ajouter, le mettre à jour, le retirer.
- Ouvrir au démarrage, mises à jour automatiques, recherche d'une mise à jour.

## La prévision

```
Fenêtre 7 jours — 60% utilisé · reset dans 3j10h
    À ce rythme : limite atteinte mercredi vers 12 h, 12 h avant le reset
    Moyenne de la semaine : limite atteinte mardi vers 23 h 30
```

**« À ce rythme »** prolonge jusqu'à la remise à zéro le rythme des 8 dernières heures. C'est elle qui décide du signal orange : allumé à partir de 102 % prévus, éteint sous 98 %, les pourcentages reçus étant entiers. **« Moyenne de la semaine »** prolonge le rythme moyen depuis la remise à zéro : elle bouge lentement et sert de garde-fou après une nuit calme.

- Le calcul se fait à l'heure qu'il est, pas à celle du dernier chiffre : sans nouvelle réponse, le rythme retombe.
- « À ce rythme » apparaît 8 h après la remise à zéro, la moyenne après 24 h. Rien sous 1 %, ni à 100 %.
- La fenêtre 5 heures n'a qu'une ligne : la moyenne depuis son début, après 30 minutes.

Pourquoi 8 heures : en rejouant de vrais relevés après une journée très chargée suivie d'un calme, 8 h voient le calme en 5 h, avec deux fois moins de changements d'avis que 6 h et la même justesse que 24 h.

## Fichiers

- `~/Library/Application Support/Akhet/releves.jsonl` : journal des chiffres et des mises à jour, même format que sur Windows. Les lignes de plus de 30 jours sont retirées à l'ouverture. Il sert à la prévision dès l'ouverture.
- Réglages : `defaults read city.vena.akhet`.

## Fabriquer

Aucune dépendance. Les Command Line Tools suffisent ; les essais demandent Xcode et sont sautés sans lui.

```bash
./build.sh
```

Teste, fabrique dans `~/Library/Caches/venacity-build/akhet`, remplace l'app de `/Applications` et l'ouvre. `--sans-installer` s'arrête après la fabrication. Une version se publie avec `../scripts/publier.sh`, après le PC.

## Diagnostiquer

```bash
/Applications/Akhet.app/Contents/MacOS/Akhet --etat
```

Dit quel Claude Code est trouvé, l'état du mod, ce que dit son fichier et la prévision. `--mod poser` et `--mod retirer` font la même chose que le menu. `--apercu <image.png>` dessine tous les styles, sur barre sombre et claire.

## Structure

| Fichier | Rôle |
| --- | --- |
| `UsageSource.swift` | lecture du fichier du mod |
| `UsageProvider.swift` | cycle de lecture, âge du chiffre, signal d'alerte |
| `Usage.swift` | modèle de données et formatage |
| `Forecast.swift`, `UsageHistory.swift` | prévisions et relevés des 8 dernières heures |
| `UsageLog.swift` | journal |
| `ClaudeMod.swift` | pose et retrait du mod dans Claude Code |
| `Updater.swift` | mises à jour depuis GitHub |
| `Shell.swift` | lancement de commandes, comparaison de versions |
| `BarIcon.swift` | styles, couleurs et dessin de l'icône |
| `BarContent.swift` | contenu de la barre : icône ou texte, temps restant |
| `StatusBarController.swift` | l'élément de barre et son menu |
| `Notifier.swift`, `Preferences.swift`, `main.swift` | notifications, réglages, démarrage |
