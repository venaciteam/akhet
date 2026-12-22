//! Le mod d'Akhet dans Claude Code : le poser, le mettre à jour, le retirer.
//!
//! Tout passe par les commandes officielles `claude plugin` : Akhet ne modifie
//! jamais lui-même les réglages de Claude Code. Le mod est copié dans
//! `~/.claude/akhet-mod` avant d'être déclaré, car Claude Code le lit à cet
//! endroit. Mêmes règles dans `streamdeck/…/lib/claude-mod.js` et
//! `mac/…/ClaudeMod.swift`.

use std::io::Read;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::mpsc::channel;
use std::time::Duration;

use serde_json::Value;

use crate::source::dossier_claude;

const ID: &str = "akhet@akhet";
const MAGASIN: &str = "akhet";

const FICHIERS: [(&str, &str); 4] = [
    (".claude-plugin/plugin.json", include_str!("../../mod/.claude-plugin/plugin.json")),
    (".claude-plugin/marketplace.json", include_str!("../../mod/.claude-plugin/marketplace.json")),
    ("hooks/hooks.json", include_str!("../../mod/hooks/hooks.json")),
    ("hooks/register.ts", include_str!("../../mod/hooks/register.ts")),
];

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const DELAI: Duration = Duration::from_secs(60);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Statut {
    /// Claude Code n'est pas sur cet ordinateur.
    SansClaude,
    Absent,
    /// Posé dans une version plus ancienne que celle d'Akhet, ou mal placé.
    AncienneVersion,
    Pose,
    /// La commande `claude` n'a pas répondu.
    Illisible,
}

fn version_fournie() -> String {
    serde_json::from_str::<Value>(FICHIERS[0].1)
        .ok()
        .and_then(|v| v.get("version")?.as_str().map(String::from))
        .unwrap_or_default()
}

fn dossier() -> Result<PathBuf, String> {
    dossier_claude().map(|d| d.join("akhet-mod")).ok_or_else(|| "dossier personnel introuvable".into())
}

// ---------------------------------------------------------------------------
// Commande `claude`
// ---------------------------------------------------------------------------

/// Le CLI installé, celui du PATH, sinon celui que l'appli Claude embarque.
pub fn trouver_claude() -> Option<PathBuf> {
    let var = |nom: &str| std::env::var_os(nom).filter(|v| !v.is_empty()).map(PathBuf::from);
    let mut candidats: Vec<PathBuf> = Vec::new();
    candidats.extend(var("USERPROFILE").map(|h| h.join(".local").join("bin").join("claude.exe")));
    if let Some(chemins) = std::env::var_os("PATH") {
        candidats.extend(std::env::split_paths(&chemins).map(|d| d.join("claude.exe")));
    }
    if let Some(c) = candidats.into_iter().find(|c| c.is_file()) {
        return Some(c);
    }

    let mut racines: Vec<PathBuf> = var("APPDATA").into_iter().collect();
    // Appli Claude venue du Microsoft Store : ses données sont dans son paquet.
    if let Some(paquets) = var("LOCALAPPDATA").map(|d| d.join("Packages")) {
        racines.extend(
            sous_dossiers(&paquets)
                .into_iter()
                .filter(|p| p.file_name().is_some_and(|n| n.to_string_lossy().starts_with("Claude_")))
                .map(|p| p.join("LocalCache").join("Roaming")),
        );
    }
    let mut embarques: Vec<PathBuf> = Vec::new();
    for racine in racines {
        for version in sous_dossiers(&racine.join("Claude").join("claude-code")) {
            embarques.extend(sous_dossiers(&version).into_iter().map(|d| d.join("claude.exe")));
            embarques.push(version.join("claude.exe"));
        }
    }
    embarques.into_iter().filter(|c| c.is_file()).max_by_key(|c| std::fs::metadata(c).and_then(|m| m.modified()).ok())
}

fn sous_dossiers(dossier: &Path) -> Vec<PathBuf> {
    std::fs::read_dir(dossier)
        .map(|entrees| entrees.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect())
        .unwrap_or_default()
}

fn claude(executable: &Path, arguments: &[&str]) -> Result<String, String> {
    let echec = |raison: &str| format!("claude {} : {raison}", arguments[..arguments.len().min(3)].join(" "));
    let mut commande = Command::new(executable);
    commande
        .args(arguments)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);
    if let Some(h) = std::env::var_os("USERPROFILE") {
        commande.current_dir(h);
    }
    let mut enfant = commande.spawn().map_err(|e| echec(&e.to_string()))?;

    // Sorties vidées à part : un tube plein bloquerait la commande.
    let (tx, rx) = channel();
    let vider = |mut flux: Box<dyn Read + Send>, erreurs: bool| {
        let tx = tx.clone();
        std::thread::spawn(move || {
            let mut octets = Vec::new();
            let _ = flux.read_to_end(&mut octets);
            let _ = tx.send((erreurs, String::from_utf8_lossy(&octets).into_owned()));
        });
    };
    vider(Box::new(enfant.stdout.take().expect("sortie demandée")), false);
    vider(Box::new(enfant.stderr.take().expect("erreurs demandées")), true);

    let (mut sortie, mut erreurs) = (String::new(), String::new());
    for _ in 0..2 {
        match rx.recv_timeout(DELAI) {
            Ok((true, t)) => erreurs = t,
            Ok((false, t)) => sortie = t,
            Err(_) => {
                let _ = enfant.kill();
                let _ = enfant.wait();
                return Err(echec("pas de réponse"));
            }
        }
    }
    match enfant.wait() {
        Ok(s) if s.success() => Ok(sortie),
        _ => Err(echec(erreurs.trim().lines().next().unwrap_or("échec"))),
    }
}

fn liste(executable: &Path, arguments: &[&str]) -> Result<Vec<Value>, String> {
    let texte = claude(executable, arguments)?;
    serde_json::from_str(texte.trim()).map_err(|_| "réponse de claude illisible".into())
}

fn entree(executable: &Path, id: &str) -> Result<Option<Value>, String> {
    let posees = liste(executable, &["plugin", "list", "--json"])?;
    Ok(posees.into_iter().find(|e| e.get("id").and_then(Value::as_str) == Some(id)))
}

// ---------------------------------------------------------------------------
// Décision
// ---------------------------------------------------------------------------

fn numeros(version: &str) -> Vec<u64> {
    version.split(['.', '-', '+']).take(3).map(|n| n.parse().unwrap_or(0)).collect()
}

fn memes_dossiers(a: &str, b: &Path) -> bool {
    let normal = |s: String| s.replace('/', "\\").trim_end_matches('\\').to_lowercase();
    normal(a.to_string()) == normal(b.to_string_lossy().into_owned())
}

/// Un autre outil Akhet, plus récent, a pu poser un mod plus récent : on n'y
/// touche pas.
fn juger(entree: Option<&Value>, fournie: &str, dossier: &Path) -> Statut {
    let Some(e) = entree else { return Statut::Absent };
    if e.get("enabled").and_then(Value::as_bool) == Some(false) {
        return Statut::Absent;
    }
    let texte = |nom: &str| e.get(nom).and_then(Value::as_str).unwrap_or("");
    if numeros(texte("version")) < numeros(fournie) || !memes_dossiers(texte("readFromFolder"), dossier) {
        return Statut::AncienneVersion;
    }
    Statut::Pose
}

pub fn statut() -> Statut {
    let Some(executable) = trouver_claude() else { return Statut::SansClaude };
    match (entree(&executable, ID), dossier()) {
        (Ok(e), Ok(d)) => juger(e.as_ref(), &version_fournie(), &d),
        _ => Statut::Illisible,
    }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

/// Pose, répare ou met à jour : la même suite vaut pour les trois.
pub fn poser() -> Result<(), String> {
    let executable = trouver_claude().ok_or("Claude Code est introuvable")?;
    let cible = dossier()?;
    let avant = entree(&executable, ID)?;
    if juger(avant.as_ref(), &version_fournie(), &cible) == Statut::Pose {
        return Ok(());
    }

    // Réactiver un mod plus récent que celui d'Akhet ne doit pas l'écraser.
    let sur_place = std::fs::read_to_string(cible.join(FICHIERS[0].0))
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("version")?.as_str().map(numeros));
    if sur_place.is_none_or(|v| v <= numeros(&version_fournie())) {
        for (nom, contenu) in FICHIERS {
            let fichier = cible.join(nom);
            let parent = fichier.parent().ok_or("dossier du mod introuvable")?;
            std::fs::create_dir_all(parent).and_then(|()| std::fs::write(&fichier, contenu)).map_err(|e| e.to_string())?;
        }
    }

    let chemin = cible.to_string_lossy();
    claude(&executable, &["plugin", "marketplace", "add", &chemin])?;
    match entree(&executable, ID)? {
        None => {
            claude(&executable, &["plugin", "install", ID, "--scope", "user"])?;
        }
        Some(e) => {
            if e.get("version").and_then(Value::as_str).map(numeros) < Some(numeros(&version_fournie())) {
                claude(&executable, &["plugin", "update", ID])?;
            }
            if e.get("enabled").and_then(Value::as_bool) == Some(false) {
                claude(&executable, &["plugin", "enable", ID])?;
            }
        }
    }
    Ok(())
}

/// Chaque commande échoue quand sa cible n'est plus là : on regarde avant.
pub fn retirer() -> Result<(), String> {
    let executable = trouver_claude().ok_or("Claude Code est introuvable")?;
    if entree(&executable, ID)?.is_some() {
        claude(&executable, &["plugin", "uninstall", ID, "--scope", "user"])?;
    }
    let magasins = liste(&executable, &["plugin", "marketplace", "list", "--json"])?;
    if magasins.iter().any(|m| m.get("name").and_then(Value::as_str) == Some(MAGASIN)) {
        claude(&executable, &["plugin", "marketplace", "remove", MAGASIN])?;
    }
    let cible = dossier()?;
    if cible.is_dir() {
        std::fs::remove_dir_all(cible).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn juge_l_etat_du_mod() {
        let dossier = Path::new(r"C:\Users\x\.claude\akhet-mod");
        let e = |version: &str, active: bool, ou: &str| json!({"id": ID, "version": version, "enabled": active, "readFromFolder": ou});
        let ici = "C:/Users/X/.claude/akhet-mod/";
        let avis = |v: Option<Value>| juger(v.as_ref(), "0.2.0", dossier);
        assert_eq!(avis(None), Statut::Absent);
        assert_eq!(avis(Some(e("0.2.0", false, ici))), Statut::Absent);
        assert_eq!(avis(Some(e("0.2.0", true, ici))), Statut::Pose);
        assert_eq!(avis(Some(e("0.1.9", true, ici))), Statut::AncienneVersion);
        assert_eq!(avis(Some(e("0.10.0", true, ici))), Statut::Pose);
        assert_eq!(avis(Some(e("0.2.0", true, r"C:\ailleurs"))), Statut::AncienneVersion);
    }

    #[test]
    fn le_mod_fourni_est_complet() {
        assert_eq!(numeros(&version_fournie()).len(), 3);
        let magasin: Value = serde_json::from_str(FICHIERS[1].1).unwrap();
        assert_eq!(magasin["name"], MAGASIN);
        assert_eq!(magasin["plugins"][0]["name"], "akhet");
        assert!(FICHIERS[3].1.contains("session.measure"));
    }
}
