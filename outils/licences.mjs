// Les licences des bibliothèques contenues dans Akhet pour Windows, à livrer avec le programme.
//
//   node outils/licences.mjs <fichier>
//
// La liste vient de Cargo, les textes des bibliothèques elles-mêmes. Le Mac n'en utilise aucune ; celles du plugin
// Stream Deck gardent leur licence dans leur propre dossier.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const racine = fileURLToPath(new URL("../", import.meta.url));
const sortie = process.argv[2];
if (!sortie) {
	console.error("usage : node outils/licences.mjs <fichier>");
	process.exit(2);
}

const donnees = JSON.parse(
	execFileSync("cargo", ["metadata", "--format-version", "1", "--locked", "--filter-platform", "x86_64-pc-windows-msvc"], {
		cwd: join(racine, "windows"),
		maxBuffer: 1 << 28,
	}),
);
const paquets = new Map(donnees.packages.map((p) => [p.id, p]));
const noeuds = new Map(donnees.resolve.nodes.map((n) => [n.id, n]));

// Tout ce qui finit dans le programme : pas les outils de fabrication ni d'essai.
const retenus = new Set();
const pile = [donnees.resolve.root];
while (pile.length) {
	const id = pile.pop();
	if (retenus.has(id)) continue;
	retenus.add(id);
	for (const d of noeuds.get(id).deps) if (d.dep_kinds.some((k) => k.kind === null)) pile.push(d.pkg);
}
retenus.delete(donnees.resolve.root);

const textes = new Map(); // texte sans mise en forme → { texte, noms }
const ajouter = (nom, texte) => {
	const cle = texte.replace(/\s+/g, " ").trim();
	if (!textes.has(cle)) textes.set(cle, { texte: texte.replace(/\r\n/g, "\n").trim(), noms: [] });
	if (!textes.get(cle).noms.includes(nom)) textes.get(cle).noms.push(nom);
};

const liste = [];
for (const p of [...retenus].map((id) => paquets.get(id)).sort((a, b) => a.name.localeCompare(b.name))) {
	const nom = `${p.name} ${p.version}`;
	liste.push(`${nom} — ${p.license ?? "voir le texte"} — ${p.repository ?? "https://crates.io/crates/" + p.name}`);
	const dossier = dirname(p.manifest_path);
	const fichiers = readdirSync(dossier, { withFileTypes: true })
		.filter((f) => f.isFile() && /^(licen[cs]e|copying|notice|unlicense|copyright)/i.test(f.name))
		.map((f) => join(dossier, f.name));
	// Paquet publié sans son texte : recopié de son dépôt.
	const secours = join(racine, "assets", "licences", `${p.name}.txt`);
	if (!fichiers.length && existsSync(secours)) fichiers.push(secours);
	if (!fichiers.length) throw new Error(`${nom} : aucun texte de licence. Le recopier de son dépôt dans ${secours}`);
	for (const f of fichiers) ajouter(nom, readFileSync(f, "utf8"));
}

const trait = "=".repeat(100);
const blocs = [...textes.values()].map((t) => `${trait}\n${t.noms.join(", ")}\n${trait}\n\n${t.texte}\n`);
writeFileSync(
	sortie,
	`Akhet pour Windows contient les bibliothèques libres ci-dessous, chacune sous sa propre licence, et la bibliothèque
standard de Rust (MIT ou Apache-2.0, https://github.com/rust-lang/rust). Les textes suivent la liste.

${liste.join("\n")}

${blocs.join("\n")}`,
);
console.log(`${sortie} : ${liste.length} bibliothèques, ${textes.size} textes`);
