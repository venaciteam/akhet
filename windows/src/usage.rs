//! Modèle de données et formatage. Mêmes règles que `Usage.swift` (appli Mac).

use chrono::{DateTime, Datelike, Local, Timelike, Utc};

/// Les deux fenêtres de limitation d'un abonnement Claude.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cle {
    CinqHeures,
    SeptJours,
}

impl Cle {
    pub const TOUTES: [Cle; 2] = [Cle::CinqHeures, Cle::SeptJours];

    /// Nom du champ dans le fichier du mod.
    pub fn champ(self) -> &'static str {
        match self {
            Cle::CinqHeures => "five_hour",
            Cle::SeptJours => "seven_day",
        }
    }

    /// Libellé court, aussi clé du journal (`5h`, `7j`, comme sur Mac).
    pub fn court(self) -> &'static str {
        match self {
            Cle::CinqHeures => "5h",
            Cle::SeptJours => "7j",
        }
    }

    pub fn long(self) -> &'static str {
        match self {
            Cle::CinqHeures => "Fenêtre 5 heures",
            Cle::SeptJours => "Fenêtre 7 jours",
        }
    }

    /// Durée de la fenêtre, en secondes : son début se déduit du reset.
    pub fn duree(self) -> i64 {
        match self {
            Cle::CinqHeures => 5 * 3600,
            Cle::SeptJours => 7 * 86400,
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Fenetre {
    /// Pourcentage affiché, en entier.
    pub affiche: i64,
    /// Pourcentage pour la prévision : au dixième si Claude Code le donne,
    /// sinon le même.
    pub precis: f64,
    pub reset: Option<DateTime<Utc>>,
}

impl Fenetre {
    /// Remise à zéro depuis le relevé : son pourcentage ne vaut plus rien.
    pub fn expiree(&self, maintenant: DateTime<Utc>) -> bool {
        self.reset.is_some_and(|r| r <= maintenant)
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Releve {
    pub capture: DateTime<Utc>,
    pub cinq_heures: Option<Fenetre>,
    pub sept_jours: Option<Fenetre>,
}

impl Releve {
    pub fn fenetre(&self, cle: Cle) -> Option<&Fenetre> {
        match cle {
            Cle::CinqHeures => self.cinq_heures.as_ref(),
            Cle::SeptJours => self.sept_jours.as_ref(),
        }
    }
}

pub fn borner_pourcentage(valeur: f64) -> i64 {
    valeur.round().clamp(0.0, 100.0) as i64
}

// ---------------------------------------------------------------------------
// Formatage
// ---------------------------------------------------------------------------

/// Temps restant avant réinitialisation : `<1m`, `47m`, `3h56`, `2j4h`, `6j`.
/// `None` si la fenêtre est déjà réinitialisée.
pub fn compte_a_rebours(reset: Option<DateTime<Utc>>, maintenant: DateTime<Utc>) -> Option<String> {
    let secondes = (reset? - maintenant).num_seconds();
    if secondes <= 0 {
        return None;
    }
    let minutes = secondes / 60;
    if minutes < 1 {
        return Some("<1m".into());
    }
    if minutes < 60 {
        return Some(format!("{minutes}m"));
    }
    let heures = minutes / 60;
    if heures < 24 {
        return Some(format!("{heures}h{:02}", minutes % 60));
    }
    let jours = heures / 24;
    let reste = heures % 24;
    Some(if reste == 0 { format!("{jours}j") } else { format!("{jours}j{reste}h") })
}

/// Ancienneté d'un relevé, pour la ligne d'information du menu.
pub fn anciennete(depuis: DateTime<Utc>, maintenant: DateTime<Utc>) -> String {
    let secondes = (maintenant - depuis).num_seconds().max(0);
    if secondes < 10 {
        return "à l'instant".into();
    }
    if secondes < 60 {
        return format!("il y a {secondes} s");
    }
    let minutes = secondes / 60;
    if minutes < 60 {
        return format!("il y a {minutes} min");
    }
    let heures = minutes / 60;
    if heures < 24 {
        return format!("il y a {heures} h");
    }
    format!("il y a {} j", heures / 24)
}

/// `20 h`, `20 h 30`, `0 h 05`, à l'heure locale.
pub fn horloge(date: DateTime<Local>) -> String {
    let (h, m) = (date.hour(), date.minute());
    if m == 0 { format!("{h} h") } else { format!("{h} h {m:02}") }
}

pub const JOURS: [&str; 7] = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/// Nombre de jours civils entre deux dates locales.
pub fn ecart_jours(de: DateTime<Local>, a: DateTime<Local>) -> i64 {
    (a.date_naive() - de.date_naive()).num_days()
}

pub fn nom_jour(date: DateTime<Local>) -> &'static str {
    JOURS[date.weekday().num_days_from_monday() as usize]
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    #[test]
    fn comptes_a_rebours() {
        let m = t("2026-12-16T10:00:00Z");
        assert_eq!(compte_a_rebours(Some(t("2026-12-16T10:00:30Z")), m).as_deref(), Some("<1m"));
        assert_eq!(compte_a_rebours(Some(t("2026-12-16T10:47:00Z")), m).as_deref(), Some("47m"));
        assert_eq!(compte_a_rebours(Some(t("2026-12-16T13:56:00Z")), m).as_deref(), Some("3h56"));
        assert_eq!(compte_a_rebours(Some(t("2026-12-18T14:00:00Z")), m).as_deref(), Some("2j4h"));
        assert_eq!(compte_a_rebours(Some(t("2026-12-22T10:00:00Z")), m).as_deref(), Some("6j"));
        assert_eq!(compte_a_rebours(Some(t("2026-12-16T09:00:00Z")), m), None);
    }
}
