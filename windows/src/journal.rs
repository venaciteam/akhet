//! Journal des relevés, même format que l'appli Mac (`releves.jsonl`, une ligne
//! JSON par événement, 30 jours gardés) :
//! `{"7j":{"aff":72,"pct":71.1,"reset":…},"t":…}` (et `5h`).
//!
//! Une mise à jour y laisse aussi une ligne : `{"maj":"vers 0.2.0","t":…}`.
//!
//! Que des pourcentages et des dates. Les 8 dernières heures servent à la
//! prévision dès le lancement (`historique`).

use std::io::Write;
use std::path::PathBuf;

use chrono::{DateTime, SecondsFormat, Utc};
use serde_json::{json, Map, Value};

use crate::historique::{meme_fenetre, Historique, Point, RECUL_S};
use crate::usage::{Cle, Releve};

const CONSERVATION_JOURS: i64 = 30;

/// Dossier des données : `%APPDATA%\Akhet`.
pub fn dossier() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|h| PathBuf::from(h).join("Akhet"))
}

fn fichier() -> Option<PathBuf> {
    dossier().map(|d| d.join("releves.jsonl"))
}

fn iso(date: DateTime<Utc>) -> String {
    date.to_rfc3339_opts(SecondsFormat::Secs, true)
}

fn ajouter(mut ligne: Map<String, Value>, date: DateTime<Utc>) {
    ligne.insert("t".into(), Value::String(iso(date)));
    let Some(chemin) = fichier() else { return };
    if let Some(parent) = chemin.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    // serde_json range les clés dans l'ordre alphabétique : comme `.sortedKeys` sur Mac.
    let Ok(texte) = serde_json::to_string(&Value::Object(ligne)) else { return };
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&chemin) {
        let _ = writeln!(f, "{texte}");
    }
}

pub fn noter_releve(releve: &Releve) {
    let mut l = Map::new();
    for cle in Cle::TOUTES {
        let Some(f) = releve.fenetre(cle) else { continue };
        let mut e = Map::new();
        e.insert("aff".into(), json!(f.affiche));
        // Arrondi au dixième, sans résidu flottant (71.1 et non 71.09999…).
        let pct: f64 = format!("{:.1}", f.precis).parse().unwrap_or(f.precis);
        e.insert("pct".into(), json!(pct));
        if let Some(r) = f.reset {
            e.insert("reset".into(), json!(iso(r)));
        }
        l.insert(cle.court().into(), Value::Object(e));
    }
    ajouter(l, releve.capture);
}

pub fn noter_maj(quoi: &str) {
    let mut l = Map::new();
    l.insert("maj".into(), json!(quoi));
    ajouter(l, Utc::now());
}

fn date(v: &Value) -> Option<DateTime<Utc>> {
    DateTime::parse_from_rfc3339(v.as_str()?).ok().map(|d| d.with_timezone(&Utc))
}

/// Les relevés de la fenêtre 7 jours en cours, de quoi mesurer le rythme des
/// 8 dernières heures dès le lancement.
pub fn historique(maintenant: DateTime<Utc>) -> Historique {
    fichier()
        .and_then(|f| std::fs::read_to_string(f).ok())
        .map(|texte| historique_dans(&texte, maintenant))
        .unwrap_or_default()
}

/// Lecture depuis la fin, arrêtée au premier relevé assez ancien ou à la
/// semaine précédente.
pub fn historique_dans(texte: &str, maintenant: DateTime<Utc>) -> Historique {
    let mut points: Vec<Point> = Vec::new();
    for ligne in texte.lines().rev().filter(|l| !l.trim().is_empty()) {
        let Ok(objet) = serde_json::from_str::<Value>(ligne) else { continue };
        let Some(v) = objet.get("7j") else { continue };
        let (Some(pourcentage), Some(reset), Some(instant)) =
            (v.get("pct").and_then(Value::as_f64), v.get("reset").and_then(date), objet.get("t").and_then(date))
        else {
            continue;
        };
        // Fenêtre déjà remise à zéro : ligne sautée, sans arrêter la lecture. Un
        // relevé d'une semaine passée peut suivre des plus récents (fichier du mod
        // resté d'avant, journal repris d'une autre appli).
        if reset <= maintenant {
            continue;
        }
        let recent = points.first().copied();
        if recent.is_some_and(|r| !meme_fenetre(r.reset, reset)) {
            break;
        }
        points.push(Point { date: instant, pourcentage, reset });
        if recent.is_some_and(|r| (r.date - instant).num_seconds() >= RECUL_S) {
            break;
        }
    }
    let mut h = Historique::default();
    points.into_iter().rev().for_each(|p| h.ajouter(p));
    h
}

/// Retire les lignes plus vieilles que la durée de conservation.
pub fn elaguer(maintenant: DateTime<Utc>) {
    let Some(chemin) = fichier() else { return };
    let Ok(texte) = std::fs::read_to_string(&chemin) else { return };
    let limite = maintenant - chrono::Duration::days(CONSERVATION_JOURS);
    let lignes: Vec<&str> = texte.lines().filter(|l| !l.trim().is_empty()).collect();
    let gardees: Vec<&str> = lignes
        .iter()
        .copied()
        .filter(|l| {
            serde_json::from_str::<Value>(l)
                .ok()
                .and_then(|o| o.get("t").and_then(date))
                .is_some_and(|d| d >= limite)
        })
        .collect();
    if gardees.len() != lignes.len() {
        let mut nouveau = gardees.join("\n");
        nouveau.push('\n');
        let _ = std::fs::write(&chemin, nouveau);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn historique_de_la_semaine_en_cours() {
        let ligne = |t: &str, pct: f64, reset: &str| format!("{{\"7j\":{{\"aff\":1,\"pct\":{pct},\"reset\":\"{reset}\"}},\"t\":\"{t}\"}}\n");
        let semaine = "2026-11-25T23:00:00Z";
        let texte = [
            ligne("2026-11-18T22:55:00Z", 94.4, "2026-11-18T23:00:00Z"),
            ligne("2026-11-20T04:00:00Z", 28.0, semaine),
            ligne("2026-11-20T05:58:00Z", 29.5, semaine),
            "{\"maj\":\"vers 0.1.1\",\"t\":\"2026-11-20T08:00:00Z\"}\n".to_string(),
            ligne("2026-11-20T10:00:00Z", 31.0, "2026-11-25T22:59:59Z"),
            ligne("2026-11-20T14:00:00Z", 31.9, semaine),
            ligne("2026-10-19T21:41:38Z", 57.0, "2026-10-21T23:00:00Z"),
        ]
        .concat();
        let d = |s: &str| DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc);
        let h = historique_dans(&texte, d("2026-11-20T14:01:00Z"));
        let r = h.reference(d("2026-11-20T14:00:00Z"), d(semaine)).unwrap();
        assert_eq!((r.date, r.pourcentage), (d("2026-11-20T05:58:00Z"), 29.5));

        // Semaine terminée depuis : rien n'est repris.
        assert_eq!(historique_dans(&texte, d("2026-11-26T10:00:00Z")), Historique::default());
    }
}
