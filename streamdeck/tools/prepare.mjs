/**
 * Complète le dossier du plugin avant un essai, une validation ou un paquet :
 * le mod commun aux trois outils (`../mod`), l'icône et la licence, qui n'ont
 * qu'un original dans le dépôt.
 */

import { copyFileSync, cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PLUGIN = join(ROOT, "streamdeck", "city.vena.akhet.sdPlugin");

const mod = join(PLUGIN, "claude-mod");
rmSync(mod, { recursive: true, force: true });
cpSync(join(ROOT, "mod"), mod, { recursive: true, filter: (path) => !path.endsWith(".test.ts") });

copyFileSync(join(ROOT, "LICENSE"), join(PLUGIN, "LICENSE.txt"));

const icons = join(PLUGIN, "imgs", "plugin");
mkdirSync(icons, { recursive: true });
copyFileSync(join(ROOT, "assets", "logo", "akhet-256.png"), join(icons, "icon.png"));
copyFileSync(join(ROOT, "assets", "logo", "akhet-512.png"), join(icons, "icon@2x.png"));
