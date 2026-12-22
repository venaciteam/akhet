//! Réglages gardés entre deux lancements (`reglages.json`, à côté du journal).

use serde_json::{json, Value};

use crate::icone::{Style, Teinte};
use crate::usage::Cle;

#[derive(Clone, Debug, PartialEq)]
pub struct Reglages {
    /// Fenêtre affichée dans l'icône.
    pub fenetre: Cle,
    pub style: Style,
    pub teinte: Teinte,
    /// Les nouvelles versions s'installent sans rien demander.
    pub mises_a_jour: bool,
    /// Le mod a déjà été proposé : ne plus ouvrir la question au lancement.
    pub mod_propose: bool,
}

impl Default for Reglages {
    fn default() -> Self {
        Reglages {
            fenetre: Cle::CinqHeures,
            style: Style::Jauge,
            teinte: Teinte::Prune,
            mises_a_jour: true,
            mod_propose: false,
        }
    }
}

fn fichier() -> Option<std::path::PathBuf> {
    crate::journal::dossier().map(|d| d.join("reglages.json"))
}

impl Reglages {
    pub fn charger() -> Reglages {
        fichier().and_then(|f| std::fs::read_to_string(f).ok()).map(|t| Reglages::lire(&t)).unwrap_or_default()
    }

    fn lire(texte: &str) -> Reglages {
        let v: Value = serde_json::from_str(texte).unwrap_or_default();
        let defaut = Reglages::default();
        let mot = |nom: &str| v.get(nom).and_then(Value::as_str);
        let oui = |nom: &str, defaut: bool| v.get(nom).and_then(Value::as_bool).unwrap_or(defaut);
        Reglages {
            fenetre: if mot("fenetre") == Some("7j") { Cle::SeptJours } else { Cle::CinqHeures },
            style: Style::TOUS.into_iter().find(|s| mot("style") == Some(s.cle())).unwrap_or(defaut.style),
            teinte: Teinte::TOUTES.into_iter().find(|t| mot("couleur") == Some(t.cle())).unwrap_or(defaut.teinte),
            mises_a_jour: oui("mises_a_jour", true),
            mod_propose: oui("mod_propose", false),
        }
    }

    fn ecrire(&self) -> String {
        let v = json!({
            "fenetre": self.fenetre.court(),
            "style": self.style.cle(),
            "couleur": self.teinte.cle(),
            "mises_a_jour": self.mises_a_jour,
            "mod_propose": self.mod_propose,
        });
        serde_json::to_string_pretty(&v).unwrap_or_default()
    }

    pub fn enregistrer(&self) {
        let Some(f) = fichier() else { return };
        if let Some(p) = f.parent() {
            let _ = std::fs::create_dir_all(p);
        }
        let _ = std::fs::write(f, self.ecrire());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aller_retour_et_fichier_abime() {
        for style in Style::TOUS {
            for teinte in Teinte::TOUTES {
                let r = Reglages { fenetre: Cle::SeptJours, style, teinte, mises_a_jour: false, mod_propose: true };
                assert_eq!(Reglages::lire(&r.ecrire()), r);
            }
        }
        assert_eq!(Reglages::lire("{abîmé"), Reglages::default());
        // Réglages d'une version sans mises à jour : elles sont actives.
        assert!(Reglages::lire(r#"{"fenetre":"7j"}"#).mises_a_jour);
    }
}
