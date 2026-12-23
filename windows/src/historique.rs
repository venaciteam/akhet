//! Les relevés récents de la fenêtre 7 jours, pour mesurer le rythme des
//! 8 dernières heures (comme `UsageHistory.swift`). Gardés en mémoire,
//! rechargés du journal au lancement (`journal::historique`).

use chrono::{DateTime, Duration, Utc};

use crate::usage::Releve;

/// Recul du rythme récent. Mesuré en rejouant plusieurs jours de relevés : en
/// dessous de 8 h, la prévision change d'avis deux fois plus souvent ; à 24 h,
/// elle met 21 h à voir un ralentissement, au lieu de 5.
pub const RECUL_S: i64 = 8 * 3600;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Point {
    pub date: DateTime<Utc>,
    pub pourcentage: f64,
    pub reset: DateTime<Utc>,
}

/// Du plus ancien au plus récent, tous de la même fenêtre.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Historique {
    points: Vec<Point>,
}

/// L'heure de reset donnée par Claude oscille d'une seconde autour de l'heure
/// ronde : deux relevés sont de la même fenêtre à une heure près.
pub fn meme_fenetre(a: DateTime<Utc>, b: DateTime<Utc>) -> bool {
    (a - b).num_seconds().abs() < 3600
}

impl Historique {
    pub fn ajouter(&mut self, point: Point) {
        if let Some(dernier) = self.points.last() {
            if !meme_fenetre(dernier.reset, point.reset) {
                self.points.clear();
            } else if point.date <= dernier.date {
                return;
            }
        }
        self.points.push(point);

        // Ne sert plus : tout ce qui précède le dernier relevé vieux de 8 h.
        let bord = point.date - Duration::seconds(RECUL_S);
        if let Some(i) = self.points.iter().rposition(|p| p.date <= bord) {
            self.points.drain(..i);
        }
    }

    /// Un relevé d'une fenêtre déjà remise à zéro n'apprend rien, et viderait les
    /// points repris du journal.
    pub fn noter(&mut self, releve: &Releve, maintenant: DateTime<Utc>) {
        let Some(f) = releve.sept_jours.as_ref().filter(|f| !f.expiree(maintenant)) else { return };
        let Some(reset) = f.reset else { return };
        self.ajouter(Point { date: releve.capture, pourcentage: f.precis, reset });
    }

    /// Relevé déjà noté : à l'ouverture, le fichier du mod redonne souvent le
    /// dernier du journal, qui ne garde que les secondes.
    pub fn contient(&self, date: DateTime<Utc>) -> bool {
        self.points.last().is_some_and(|p| (p.date - date).num_milliseconds().abs() < 1000)
    }

    /// Le point d'où mesurer le rythme récent : le dernier relevé vieux d'au
    /// moins 8 h. Après une coupure (PC éteint), il peut être plus ancien : le
    /// rythme porte alors sur toute la coupure. Sans relevé assez vieux dans
    /// cette fenêtre, rien : on repart de son début, où l'on était à 0 %.
    pub fn reference(&self, date: DateTime<Utc>, reset: DateTime<Utc>) -> Option<Point> {
        let bord = date - Duration::seconds(RECUL_S);
        self.points.iter().rev().find(|p| p.date <= bord && meme_fenetre(p.reset, reset)).copied()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    fn h(heures: f64) -> DateTime<Utc> {
        Utc.timestamp_opt(1_797_548_400 + (heures * 3600.0) as i64, 0).unwrap()
    }

    fn p(heures: f64, pourcentage: f64) -> Point {
        Point { date: h(heures), pourcentage, reset: h(168.0) }
    }

    #[test]
    fn garde_huit_heures_et_un_point_avant() {
        let mut g = Historique::default();
        for i in 0..20 {
            g.ajouter(p(i as f64, i as f64));
        }
        assert_eq!(g.points.first(), Some(&p(11.0, 11.0)));
        assert_eq!(g.reference(h(19.0), h(168.0)), Some(p(11.0, 11.0)));
    }

    #[test]
    fn un_releve_deja_note_ne_se_note_pas_deux_fois() {
        let mut g = Historique::default();
        assert!(!g.contient(h(8.0)));
        g.ajouter(p(8.0, 6.0));
        assert!(g.contient(h(8.0) + Duration::milliseconds(400)));
        assert!(!g.contient(h(8.0) + Duration::seconds(2)));
    }

    #[test]
    fn coupure_longue_et_debut_de_fenetre() {
        let mut g = Historique::default();
        g.ajouter(p(40.0, 30.0));
        assert_eq!(g.reference(h(44.0), h(168.0)), None);
        g.ajouter(p(64.0, 34.0));
        assert_eq!(g.reference(h(64.0), h(168.0)), Some(p(40.0, 30.0)));
    }

    #[test]
    fn nouvelle_fenetre_et_reset_qui_oscille() {
        let mut g = Historique::default();
        g.ajouter(Point { reset: h(168.0) - Duration::seconds(1), ..p(60.0, 50.0) });
        g.ajouter(p(69.0, 58.0));
        assert_eq!(g.points.len(), 2);
        g.ajouter(Point { date: h(176.5), pourcentage: 9.0, reset: h(336.0) });
        assert_eq!(g.points.len(), 1);
    }
}
