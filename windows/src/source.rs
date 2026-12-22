//! Lecture de `~/.claude/usage-snapshot.json`, écrit par le mod d'Akhet dans
//! Claude Code. Un simple fichier local : aucune requête, aucun jeton.

use std::path::PathBuf;
use std::time::SystemTime;

use chrono::{DateTime, Duration, TimeZone, Utc};
use serde_json::Value;

use crate::usage::{Cle, Fenetre, Releve};

/// Toujours sous le dossier personnel, comme dans le mod : une appli lancée par
/// Windows ne connaît pas forcément le `CLAUDE_CONFIG_DIR` d'un terminal.
pub fn dossier_claude() -> Option<PathBuf> {
    std::env::var_os("USERPROFILE").map(|h| PathBuf::from(h).join(".claude"))
}

#[derive(Default)]
pub struct Source {
    modifie: Option<SystemTime>,
    dernier: Option<Releve>,
}

impl Source {
    /// Le relevé, seulement s'il est nouveau depuis le dernier appel.
    pub fn nouveau(&mut self) -> Option<Releve> {
        let chemin = dossier_claude()?.join("usage-snapshot.json");
        let modifie = std::fs::metadata(&chemin).ok()?.modified().ok()?;
        if self.modifie == Some(modifie) {
            return None;
        }
        // Lu pendant une écriture : illisible cette fois, repris au cycle suivant.
        let lu = lire(&std::fs::read_to_string(&chemin).ok()?, Utc::now())?;
        self.modifie = Some(modifie);
        self.retenir(lu)
    }

    fn retenir(&mut self, lu: Lu) -> Option<Releve> {
        if let Some(d) = &self.dernier {
            // Une ligne d'état de terminal réécrit les mêmes valeurs sans cesse :
            // sa date ne prouve pas qu'une réponse est arrivée. Celle du mod, si.
            let memes = d.cinq_heures == lu.releve.cinq_heures && d.sept_jours == lu.releve.sept_jours;
            if lu.releve.capture <= d.capture || (memes && !lu.du_mod) {
                return None;
            }
        }
        self.dernier = Some(lu.releve.clone());
        Some(lu.releve)
    }
}

struct Lu {
    releve: Releve,
    du_mod: bool,
}

fn lire(texte: &str, maintenant: DateTime<Utc>) -> Option<Lu> {
    let racine: Value = serde_json::from_str(texte).ok()?;
    let capture = Utc.timestamp_millis_opt(racine.get("capturedAt")?.as_i64()?).single()?;
    // Une horloge remise à l'heure ne doit pas figer l'affichage dans le futur.
    let capture = if capture > maintenant + Duration::minutes(1) { maintenant } else { capture };
    let fenetre = |cle: Cle| racine.get(cle.champ()).and_then(lire_fenetre);
    let releve = Releve { capture, cinq_heures: fenetre(Cle::CinqHeures), sept_jours: fenetre(Cle::SeptJours) };
    (releve.cinq_heures.is_some() || releve.sept_jours.is_some())
        .then(|| Lu { releve, du_mod: racine.get("source").and_then(Value::as_str) == Some("mod") })
}

fn lire_fenetre(v: &Value) -> Option<Fenetre> {
    let nombre = |nom: &str| v.get(nom).and_then(Value::as_f64).filter(|n| n.is_finite()).map(|n| n.clamp(0.0, 100.0));
    let affiche = nombre("usedPercent")?;
    Some(Fenetre {
        affiche: affiche.round() as i64,
        precis: nombre("precisePercent").unwrap_or(affiche),
        reset: v.get("resetAt").and_then(Value::as_i64).filter(|ms| *ms > 0).and_then(|ms| Utc.timestamp_millis_opt(ms).single()),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const BASE: i64 = 1_795_548_066_007;

    fn texte(capture: i64, source: &str, pourcentage: f64) -> String {
        format!(
            r#"{{"capturedAt":{capture},"source":"{source}","five_hour":null,"seven_day":{{"usedPercent":{},"precisePercent":{pourcentage},"resetAt":1795647600000}}}}"#,
            pourcentage.round()
        )
    }

    fn maintenant() -> DateTime<Utc> {
        Utc.timestamp_millis_opt(BASE + 60_000).unwrap()
    }

    #[test]
    fn lit_le_fichier_du_mod() {
        let lu = lire(&texte(BASE, "mod", 5.4), maintenant()).unwrap();
        assert!(lu.du_mod);
        assert!(lu.releve.cinq_heures.is_none());
        let f = lu.releve.sept_jours.unwrap();
        assert_eq!((f.affiche, f.precis), (5, 5.4));
        assert_eq!(f.reset.unwrap().to_rfc3339(), "2026-11-25T23:00:00+00:00");
    }

    #[test]
    fn refuse_ce_qui_ne_vaut_rien() {
        assert!(lire("{\"capturedAt\":17979", maintenant()).is_none());
        assert!(lire(r#"{"capturedAt":1795548066007,"five_hour":null,"seven_day":null}"#, maintenant()).is_none());
        // Sans décimale fournie, l'entier sert aussi à la prévision.
        let ancien = r#"{"capturedAt":1795548066007,"seven_day":{"usedPercent":34,"resetAt":1795647600000}}"#;
        assert_eq!(lire(ancien, maintenant()).unwrap().releve.sept_jours.unwrap().precis, 34.0);
        // Date dans le futur : ramenée à maintenant.
        assert_eq!(lire(&texte(BASE + 86_400_000, "mod", 5.0), maintenant()).unwrap().releve.capture, maintenant());
    }

    #[test]
    fn seul_le_mod_prouve_une_reponse_a_valeurs_egales() {
        let mut s = Source::default();
        let mut lire_a = |decalage: i64, source: &str, p: f64| {
            let n = Utc.timestamp_millis_opt(BASE + decalage).unwrap();
            s.retenir(lire(&texte(BASE + decalage, source, p), n).unwrap()).is_some()
        };
        assert!(lire_a(0, "statusline", 34.0));
        assert!(!lire_a(1_000, "statusline", 34.0));
        assert!(lire_a(2_000, "mod", 34.0));
        assert!(lire_a(3_000, "statusline", 35.0));
        assert!(!lire_a(3_000, "mod", 35.0));
    }
}
