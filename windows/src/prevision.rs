//! Prévision, comme dans `Forecast.swift` : un rythme mesuré, prolongé
//! jusqu'au reset.
//!
//! Sur 7 jours, deux rythmes :
//! - les 8 dernières heures (`Base::Recente`), la prévision principale : elle
//!   suit l'usage du moment, dans un sens comme dans l'autre. C'est elle qui
//!   décide du point d'alerte de l'icône, et paraît dans l'info-bulle ;
//! - la moyenne depuis le début de la semaine (`Base::Moyenne`), en deuxième
//!   ligne du menu : après une nuit calme, les 8 dernières heures annoncent que
//!   tout va bien même quand la semaine est chargée.
//!
//! Sur 5 heures, seulement la moyenne depuis le début de la fenêtre.
//!
//! Deux règles viennent de la lecture par le mod : le calcul se fait à l'heure
//! qu'il est, et non à celle du dernier relevé, qui peut dater ; et le signal
//! d'alerte ne bascule qu'à 2 points au-delà de 100 %, les pourcentages étant
//! entiers.

use chrono::{DateTime, Local, TimeZone, Utc};

use crate::historique::{Historique, Point, RECUL_S};
use crate::usage::{borner_pourcentage, ecart_jours, horloge, nom_jour, Cle, Fenetre, Releve};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Base {
    Recente,
    Moyenne,
}

#[derive(Clone, Debug, PartialEq)]
pub enum Issue {
    /// 100 % atteint avant le reset, à cet instant.
    LimiteAtteinte(DateTime<Utc>),
    /// Pourcentage attendu au moment du reset.
    PourcentageAuReset(f64),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Prevision {
    pub cle: Cle,
    pub base: Base,
    pub issue: Issue,
    pub reset: DateTime<Utc>,
}

/// De combien le pourcentage prévu au reset doit dépasser 100 % pour allumer le
/// signal, ou passer dessous pour l'éteindre.
pub const MARGE: f64 = 2.0;

/// Temps écoulé depuis le début de la fenêtre avant de prévoir, en secondes.
/// Sur 7 jours : 8 h pour le rythme récent, le temps de le mesurer ; une journée
/// entière pour la moyenne, que l'alternance jour / nuit fausserait avant.
fn recul_minimal(cle: Cle, base: Base) -> i64 {
    match (cle, base) {
        (Cle::CinqHeures, _) => 30 * 60,
        (Cle::SeptJours, Base::Recente) => RECUL_S,
        (Cle::SeptJours, Base::Moyenne) => 24 * 3600,
    }
}

/// Arrondi des heures annoncées : la demi-heure sur 7 jours, 5 min sur 5 h.
fn arrondi(cle: Cle) -> i64 {
    match cle {
        Cle::CinqHeures => 5 * 60,
        Cle::SeptJours => 30 * 60,
    }
}

impl Prevision {
    /// La prévision principale d'une fenêtre : celle de l'icône, de
    /// l'info-bulle et de la première ligne du menu. `en_alerte` : le signal est
    /// déjà allumé.
    pub fn principale(
        releve: &Releve,
        cle: Cle,
        historique: &Historique,
        maintenant: DateTime<Utc>,
        en_alerte: bool,
    ) -> Option<Prevision> {
        let seuil = if en_alerte { 100.0 - MARGE } else { 100.0 + MARGE };
        let fenetre = releve.fenetre(cle)?;
        if cle == Cle::CinqHeures {
            return Self::calculer(fenetre, cle, maintenant, Base::Moyenne, None, seuil);
        }
        let reference = historique.reference(maintenant, fenetre.reset?);
        Self::calculer(fenetre, cle, maintenant, Base::Recente, reference, seuil)
    }

    /// La moyenne de la semaine, en deuxième ligne du menu.
    pub fn moyenne_semaine(releve: &Releve, maintenant: DateTime<Utc>) -> Option<Prevision> {
        Self::calculer(releve.sept_jours.as_ref()?, Cle::SeptJours, maintenant, Base::Moyenne, None, 100.0)
    }

    /// `reference` : d'où mesurer le rythme ; à défaut, le début de la fenêtre,
    /// à 0 %. `seuil` : pourcentage au reset à partir duquel la limite est
    /// annoncée.
    fn calculer(
        fenetre: &Fenetre,
        cle: Cle,
        maintenant: DateTime<Utc>,
        base: Base,
        reference: Option<Point>,
        seuil: f64,
    ) -> Option<Prevision> {
        let reset = fenetre.reset?;
        if maintenant >= reset {
            return None;
        }
        let debut = reset.timestamp() as f64 - cle.duree() as f64;
        let instant = maintenant.timestamp_millis() as f64 / 1000.0;
        if instant - debut < recul_minimal(cle, base) as f64 {
            return None;
        }
        // Rien à prolonger sous 1 %, plus rien à prévoir une fois la limite atteinte.
        let utilise = fenetre.precis;
        if !(1.0..100.0).contains(&utilise) {
            return None;
        }

        let (depuis, deja) = match reference {
            Some(p) => (p.date.timestamp() as f64, p.pourcentage),
            None => (debut, 0.0),
        };
        if instant <= depuis {
            return None;
        }
        // Jamais négatif : si Anthropic remettait le compteur à zéro en cours de
        // semaine, le pourcentage baisserait sans que le rythme s'inverse.
        let rythme = (utilise - deja).max(0.0) / (instant - depuis);
        let au_reset = utilise + rythme * (reset.timestamp() as f64 - instant);
        // Dans la marge, le texte suit le signal : la limite au reset même, ou 100 %.
        let issue = if au_reset > seuil && rythme > 0.0 {
            let limite = (instant + (100.0 - utilise) / rythme).min(reset.timestamp() as f64);
            Issue::LimiteAtteinte(Utc.timestamp_opt(limite as i64, 0).single()?)
        } else {
            Issue::PourcentageAuReset(au_reset.min(100.0))
        };
        Some(Prevision { cle, base, issue, reset })
    }

    pub fn atteint_la_limite(&self) -> bool {
        matches!(self.issue, Issue::LimiteAtteinte(_))
    }

    /// `mercredi vers 20 h`, `vers 14 h 05` : quand la limite tombe.
    fn quand(&self, date: DateTime<Utc>, maintenant: DateTime<Local>) -> String {
        let (jour, heure) = self.jour_et_heure(date, maintenant);
        match jour {
            Some(j) => format!("{j} vers {heure}"),
            None => format!("vers {heure}"),
        }
    }

    fn jour_et_heure(&self, date: DateTime<Utc>, maintenant: DateTime<Local>) -> (Option<&'static str>, String) {
        let arrondie = arrondir(date, arrondi(self.cle)).with_timezone(&Local);
        // Sur 5 heures, « aujourd'hui » va de soi ; sur 7 jours, il lève
        // l'ambiguïté avec le même jour de la semaine suivante.
        let jour = match ecart_jours(maintenant, arrondie) {
            0 if self.cle == Cle::SeptJours => Some("aujourd'hui"),
            0 => None,
            1 => Some("demain"),
            _ => Some(nom_jour(arrondie)),
        };
        (jour, horloge(arrondie))
    }

    /// Forme courte pour l'info-bulle : `→ 95 % au reset`, `→ limite atteinte mercredi à 20 h`,
    /// `→ limite atteinte à 20 h 05`. La moyenne de la semaine commence par
    /// `semaine :` au lieu de la flèche.
    pub fn texte_court(&self, maintenant: DateTime<Local>) -> String {
        let debut = if self.cle == Cle::SeptJours && self.base == Base::Moyenne { "semaine :" } else { "→" };
        match self.issue {
            Issue::LimiteAtteinte(date) => match self.jour_et_heure(date, maintenant) {
                (Some(j), h) => format!("{debut} limite atteinte {j} à {h}"),
                (None, h) => format!("{debut} limite atteinte à {h}"),
            },
            Issue::PourcentageAuReset(valeur) => format!("{debut} {} % au reset", borner_pourcentage(valeur)),
        }
    }

    /// `À ce rythme : limite atteinte mercredi vers 20 h, 4 h avant le reset`
    /// ou `À ce rythme : environ 85 % au reset`. La moyenne de la semaine dit la
    /// même chose sans l'écart avant le reset, déjà donné au-dessus.
    pub fn texte(&self, maintenant: DateTime<Local>) -> String {
        let pas = arrondi(self.cle);
        let moyenne = self.cle == Cle::SeptJours && self.base == Base::Moyenne;
        let debut = if moyenne { "Moyenne de la semaine" } else { "À ce rythme" };
        match self.issue {
            Issue::LimiteAtteinte(date) => {
                let quand = self.quand(date, maintenant);
                if moyenne {
                    return format!("{debut} : limite atteinte {quand}");
                }
                let marge = (self.reset - date).num_seconds();
                let marge_texte = if marge < pas {
                    "juste avant le reset".to_string()
                } else {
                    format!("{} avant le reset", duree(marge, pas))
                };
                format!("{debut} : limite atteinte {quand}, {marge_texte}")
            }
            Issue::PourcentageAuReset(valeur) => {
                format!("{debut} : environ {} % au reset", borner_pourcentage(valeur))
            }
        }
    }
}

fn arrondir(date: DateTime<Utc>, pas: i64) -> DateTime<Utc> {
    let s = date.timestamp() as f64;
    let arrondi = (s / pas as f64).round() as i64 * pas;
    Utc.timestamp_opt(arrondi, 0).single().unwrap_or(date)
}

/// Écart lisible, arrondi comme les heures : `1 j 4 h`, `4 h 30`, `35 min`.
fn duree(secondes: i64, pas: i64) -> String {
    let minutes = ((secondes as f64 / pas as f64).round() as i64 * pas) / 60;
    if minutes < 60 {
        return format!("{minutes} min");
    }
    let heures = minutes / 60;
    let reste_min = minutes % 60;
    if heures < 24 {
        return if reste_min == 0 { format!("{heures} h") } else { format!("{heures} h {reste_min:02}") };
    }
    let jours = heures / 24;
    let reste_h = heures % 24;
    if reste_h == 0 { format!("{jours} j") } else { format!("{jours} j {reste_h} h") }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    fn fenetre(precis: f64, reset: &str) -> Fenetre {
        Fenetre { affiche: precis.ceil() as i64, precis, reset: Some(t(reset)) }
    }

    fn releve(precis: f64, reset: &str, capture: &str) -> Releve {
        Releve { capture: t(capture), cinq_heures: None, sept_jours: Some(fenetre(precis, reset)) }
    }

    fn historique(points: &[(&str, f64)], reset: &str) -> Historique {
        let mut h = Historique::default();
        for (date, pourcentage) in points {
            h.ajouter(Point { date: t(date), pourcentage: *pourcentage, reset: t(reset) });
        }
        h
    }

    #[test]
    fn huit_heures_et_semaine_divergent() {
        // Le calme revenu depuis le matin se voit sur 8 h, pas encore sur la
        // semaine.
        let reset = "2026-11-25T23:00:00Z";
        let r = releve(31.9, reset, "2026-11-20T14:00:22Z");
        let h = historique(&[("2026-11-20T05:59:28Z", 29.4), ("2026-11-20T14:00:22Z", 31.9)], reset);
        let p = Prevision::principale(&r, Cle::SeptJours, &h, r.capture, false).unwrap();
        assert!(!p.atteint_la_limite());
        assert_eq!(p.texte(Local::now()), "À ce rythme : environ 72 % au reset");
        let m = Prevision::moyenne_semaine(&r, r.capture).unwrap();
        assert!(m.atteint_la_limite());
        assert!(m.texte(Local::now()).starts_with("Moyenne de la semaine : limite atteinte "));
    }

    #[test]
    fn rythme_recent_sans_conso_ou_compteur_remis_a_zero() {
        let reset = "2026-11-25T23:00:00Z";
        let h = historique(&[("2026-11-21T11:00:00Z", 50.0)], reset);
        let calme = Prevision::principale(&releve(50.0, reset, "2026-11-21T20:00:00Z"), Cle::SeptJours, &h, t("2026-11-21T20:00:00Z"), false).unwrap();
        assert_eq!(calme.issue, Issue::PourcentageAuReset(50.0));
        let remis = Prevision::principale(&releve(10.0, reset, "2026-11-21T20:00:00Z"), Cle::SeptJours, &h, t("2026-11-21T20:00:00Z"), false).unwrap();
        assert_eq!(remis.issue, Issue::PourcentageAuReset(10.0));
    }

    #[test]
    fn debut_de_semaine() {
        // Rien avant 8 h ; ensuite le rythme depuis le reset, même sans journal ;
        // la moyenne attend une journée entière.
        let reset = "2026-11-25T23:00:00Z";
        let vide = Historique::default();
        let tot = releve(6.0, reset, "2026-11-19T06:00:00Z");
        assert!(Prevision::principale(&tot, Cle::SeptJours, &vide, tot.capture, false).is_none());
        let r = releve(6.0, reset, "2026-11-19T08:00:00Z");
        assert!(Prevision::principale(&r, Cle::SeptJours, &vide, r.capture, false).unwrap().atteint_la_limite());
        assert!(Prevision::moyenne_semaine(&r, r.capture).is_none());
    }

    #[test]
    fn limite_avant_le_reset() {
        // Semaine d'un jeudi à l'autre (0 h, heure de Paris). Lundi à 22 h :
        // 4 j 23 h écoulés, 71,1 % : limite mercredi soir.
        let f = fenetre(71.1, "2026-11-18T23:00:00Z");
        let p = Prevision::calculer(&f, Cle::SeptJours, t("2026-11-16T21:00:00Z"), Base::Moyenne, None, 100.0).unwrap();
        assert!(p.atteint_la_limite());
        let Issue::LimiteAtteinte(date) = p.issue else { unreachable!() };
        assert!(date > t("2026-11-18T15:00:00Z") && date < t("2026-11-18T23:00:00Z"));
    }

    #[test]
    fn pourcentage_au_reset() {
        // Mi-fenêtre à 40 % : environ 80 % au reset.
        let f = fenetre(40.0, "2026-11-19T23:00:00Z");
        let p = Prevision::calculer(&f, Cle::SeptJours, t("2026-11-16T11:00:00Z"), Base::Moyenne, None, 100.0).unwrap();
        assert_eq!(p.issue, Issue::PourcentageAuReset(80.0));
        assert_eq!(p.texte(Local::now()), "Moyenne de la semaine : environ 80 % au reset");
    }

    #[test]
    fn pas_de_prevision() {
        // Trop tôt dans la fenêtre, sous 1 %, à 100 %, après le reset.
        let reset = "2026-11-19T23:00:00Z";
        let rien = |f: Fenetre, cle: Cle, capture: &str| {
            Prevision::calculer(&f, cle, t(capture), Base::Moyenne, None, 100.0).is_none()
        };
        assert!(rien(fenetre(5.0, reset), Cle::SeptJours, "2026-11-13T10:00:00Z"));
        assert!(rien(fenetre(0.5, reset), Cle::SeptJours, "2026-11-17T10:00:00Z"));
        assert!(rien(fenetre(100.0, reset), Cle::SeptJours, "2026-11-17T10:00:00Z"));
        assert!(rien(fenetre(50.0, reset), Cle::SeptJours, "2026-11-20T10:00:00Z"));
        assert!(rien(fenetre(50.0, "2026-11-18T15:00:00Z"), Cle::CinqHeures, "2026-11-18T10:20:00Z"));
    }

    #[test]
    fn le_signal_ne_bascule_pas_pour_un_point() {
        // 50 % à mi-semaine : 100 % au reset, pile à la limite.
        let reset = "2026-11-19T23:00:00Z";
        let juger = |precis: f64, en_alerte: bool| {
            let seuil = if en_alerte { 100.0 - MARGE } else { 100.0 + MARGE };
            Prevision::calculer(&fenetre(precis, reset), Cle::SeptJours, t("2026-11-16T11:00:00Z"), Base::Moyenne, None, seuil).unwrap()
        };
        assert_eq!(juger(50.5, false).issue, Issue::PourcentageAuReset(100.0));
        assert!(juger(51.5, false).atteint_la_limite());
        // Allumé, il tient jusqu'à 98 %, et l'heure annoncée ne dépasse pas le reset.
        assert_eq!(juger(49.5, true).issue, Issue::LimiteAtteinte(t(reset)));
        assert!(!juger(48.5, true).atteint_la_limite());
    }

    #[test]
    fn sans_reponse_le_rythme_retombe() {
        // Même relevé, vu sur le moment puis dix heures plus tard.
        let reset = "2026-11-25T23:00:00Z";
        let r = releve(60.0, reset, "2026-11-22T13:00:00Z");
        let h = historique(&[("2026-11-22T05:00:00Z", 50.0), ("2026-11-22T13:00:00Z", 60.0)], reset);
        let a = |quand: &str| Prevision::principale(&r, Cle::SeptJours, &h, t(quand), false).unwrap();
        assert!(a("2026-11-22T13:00:00Z").atteint_la_limite());
        assert_eq!(a("2026-11-22T23:00:00Z").issue, Issue::PourcentageAuReset(60.0));
    }

    #[test]
    fn durees() {
        assert_eq!(duree(4 * 3600, 1800), "4 h");
        assert_eq!(duree(4 * 3600 + 1700, 1800), "4 h 30");
        assert_eq!(duree(28 * 3600, 1800), "1 j 4 h");
        assert_eq!(duree(35 * 60, 300), "35 min");
    }
}
