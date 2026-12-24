//! Dessin de l'icône : le pourcentage, dans l'un des styles du menu
//! « Apparence » (les mêmes que sur Mac, à ce que permet un carré de 16 à
//! 20 pixels près).
//!
//! - gris quand le relevé date ;
//! - la couleur suit le pourcentage : celle du menu, puis orange dès 70 % et
//!   rouge dès 90 %, comme les touches de Stream Deck ;
//! - un point rouge en haut à droite quand, à ce rythme, la limite tombe avant
//!   le reset. Lui seul le dit : la couleur n'en dépend pas.
//!
//! Le texte est tracé par GDI (Segoe UI) sur fond noir, et sa luminance sert
//! de masque : GDI n'écrit pas de canal alpha.

use windows_sys::Win32::Foundation::RECT;
use windows_sys::Win32::Graphics::Gdi::{
    CreateBitmap, CreateCompatibleDC, CreateDIBSection, CreateFontW, DeleteDC, DeleteObject, DrawTextW, GdiFlush,
    SelectObject, SetBkMode, SetTextColor, ANTIALIASED_QUALITY, BITMAPINFO, BITMAPINFOHEADER, BI_RGB,
    CLIP_DEFAULT_PRECIS, DEFAULT_CHARSET, DIB_RGB_COLORS, DT_CENTER, DT_NOCLIP, DT_NOPREFIX, DT_SINGLELINE, DT_VCENTER,
    OUT_DEFAULT_PRECIS, TRANSPARENT,
};
use windows_sys::Win32::UI::HiDpi::{GetDpiForSystem, GetSystemMetricsForDpi};
use windows_sys::Win32::UI::WindowsAndMessaging::{CreateIconIndirect, HICON, ICONINFO, SM_CXSMICON};

use crate::wide;

/// Forme de l'icône.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Style {
    /// Le chiffre seul, sans fond.
    Texte,
    /// Carré plein.
    Carre,
    /// Carré qui se remplit par le bas.
    Jauge,
    /// Chiffre au-dessus d'une barre : la pastille du Mac, trop large ici.
    Barre,
    /// Anneau qui se ferme autour du chiffre.
    Anneau,
}

impl Style {
    pub const TOUS: [Style; 5] = [Style::Texte, Style::Carre, Style::Jauge, Style::Barre, Style::Anneau];

    /// Nom dans `reglages.json`.
    pub fn cle(self) -> &'static str {
        match self {
            Style::Texte => "texte",
            Style::Carre => "carre",
            Style::Jauge => "jauge",
            Style::Barre => "barre",
            Style::Anneau => "anneau",
        }
    }

    pub fn nom(self) -> &'static str {
        match self {
            Style::Texte => "Chiffre seul",
            Style::Carre => "Carré",
            Style::Jauge => "Carré-jauge",
            Style::Barre => "Chiffre et barre",
            Style::Anneau => "Anneau",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Teinte {
    Neutre,
    Prune,
    Bleu,
    Vert,
}

impl Teinte {
    pub const TOUTES: [Teinte; 4] = [Teinte::Neutre, Teinte::Prune, Teinte::Bleu, Teinte::Vert];

    pub fn cle(self) -> &'static str {
        match self {
            Teinte::Neutre => "neutre",
            Teinte::Prune => "prune",
            Teinte::Bleu => "bleu",
            Teinte::Vert => "vert",
        }
    }

    pub fn nom(self) -> &'static str {
        match self {
            Teinte::Neutre => "Neutre",
            Teinte::Prune => "Prune",
            Teinte::Bleu => "Bleu",
            Teinte::Vert => "Vert",
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct Apparence {
    pub style: Style,
    pub teinte: Teinte,
    /// Part utilisée, en points. `None` sans chiffre valable : « – ».
    pub part: Option<i64>,
    pub perime: bool,
    pub alerte: bool,
    pub barre_claire: bool,
}

type Rvb = [u8; 3];

const fn rvb(c: u32) -> Rvb {
    [(c >> 16) as u8, (c >> 8) as u8, c as u8]
}

/// Le point d'alerte : plus vif que l'icône rouge, dont un filet vide le sépare.
const POINT: Rvb = rvb(0xFF3B30);

/// Parts utilisées à partir desquelles la couleur du menu cède la place.
const SEUIL_ORANGE: i64 = 70;
const SEUIL_ROUGE: i64 = 90;

/// Couleurs d'une icône. Mêmes valeurs que `BarIcon.swift` sur Mac.
struct Palette {
    /// Partie vide et partie remplie de la jauge.
    piste: Rvb,
    plein: Rvb,
    encre: Rvb,
}

/// Une couleur du menu, ou celle d'un seuil.
struct Ton {
    /// Carré-jauge : assez foncés tous les deux pour un chiffre blanc.
    fonce: u32,
    plein: u32,
    /// Chiffre seul, sur barre sombre et sur barre claire.
    sur_sombre: u32,
    sur_claire: u32,
    /// Partie vide d'une barre ou d'un anneau, sur barre claire.
    pale: u32,
}

const PRUNE: Ton = Ton { fonce: 0x45205A, plein: 0x9A45B5, sur_sombre: 0xD686E8, sur_claire: 0x7A3096, pale: 0xE2CBEB };
const BLEU: Ton = Ton { fonce: 0x173A66, plein: 0x2B6CB8, sur_sombre: 0x86B8F2, sur_claire: 0x1F5AA0, pale: 0xC3D7EE };
const VERT: Ton = Ton { fonce: 0x1B4630, plein: 0x2A8150, sur_sombre: 0x74CF98, sur_claire: 0x1F6B40, pale: 0xBFE0CC };
const ORANGE: Ton = Ton { fonce: 0x5C2F08, plein: 0xB85A08, sur_sombre: 0xF5A04A, sur_claire: 0xA84E00, pale: 0xF1D3B3 };
const ROUGE: Ton = Ton { fonce: 0x5E1A1A, plein: 0xC23434, sur_sombre: 0xF58A8A, sur_claire: 0xB02A2A, pale: 0xF0C6C6 };

impl Apparence {
    /// `None` : noir, blanc et gris.
    fn ton(&self) -> Option<&'static Ton> {
        if self.perime {
            return None;
        }
        match (self.part.unwrap_or(0), self.teinte) {
            (SEUIL_ROUGE.., _) => Some(&ROUGE),
            (SEUIL_ORANGE.., _) => Some(&ORANGE),
            (_, Teinte::Neutre) => None,
            (_, Teinte::Prune) => Some(&PRUNE),
            (_, Teinte::Bleu) => Some(&BLEU),
            (_, Teinte::Vert) => Some(&VERT),
        }
    }

    fn palette(&self) -> Palette {
        let claire = self.barre_claire;
        // Le chiffre à même la barre des tâches, comme le reste de celle-ci.
        let chiffre = match (self.perime, claire) {
            (true, _) => 0x8A8A8A,
            (false, false) => 0xFFFFFF,
            (false, true) => 0x1F1F1F,
        };
        let (piste, plein, encre) = match (self.style, self.ton()) {
            (Style::Texte, None) => (0, 0, chiffre),
            (Style::Texte, Some(t)) => (0, 0, if claire { t.sur_claire } else { t.sur_sombre }),
            (Style::Carre, None) => match (claire, self.perime) {
                (false, false) => (0, 0xFFFFFF, 0x1C1C1C),
                (false, true) => (0, 0x8A8A8A, 0x1C1C1C),
                (true, false) => (0, 0x1F1F1F, 0xFFFFFF),
                (true, true) => (0, 0x9A9A9A, 0xFFFFFF),
            },
            // Deux gris proches : le chiffre se lit d'une seule couleur, même
            // quand le niveau passe au milieu.
            (Style::Jauge, None) => match (claire, self.perime) {
                (false, false) => (0x3C3C40, 0x76767C, 0xFFFFFF),
                (false, true) => (0x383838, 0x565656, 0xA0A0A0),
                (true, false) => (0xD2D2D6, 0x9E9EA4, 0x1F1F1F),
                (true, true) => (0xDEDEDE, 0xC6C6C6, 0x7E7E7E),
            },
            (Style::Carre | Style::Jauge, Some(t)) => (t.fonce, t.plein, 0xFFFFFF),
            (Style::Barre | Style::Anneau, None) => match (claire, self.perime) {
                (false, false) => (0x55555A, 0xFFFFFF, chiffre),
                (false, true) => (0x4A4A4A, 0x8A8A8A, chiffre),
                (true, false) => (0xB4B4B8, 0x1F1F1F, chiffre),
                (true, true) => (0xCFCFCF, 0x9A9A9A, chiffre),
            },
            (Style::Barre | Style::Anneau, Some(t)) => (if claire { t.pale } else { t.fonce }, t.plein, chiffre),
        };
        Palette { piste: rvb(piste), plein: rvb(plein), encre: rvb(encre) }
    }
}

/// Taille des petites icônes à l'échelle de l'affichage (16 px à 100 %, 20 à 125 %…).
pub fn taille() -> i32 {
    unsafe { GetSystemMetricsForDpi(SM_CXSMICON, GetDpiForSystem()) }.max(16)
}

/// Pixels BGRA (alpha non prémultiplié), ligne par ligne depuis le haut.
pub fn pixels(apparence: &Apparence, n: i32) -> Vec<u8> {
    let palette = apparence.palette();
    let texte = apparence.part.map_or_else(|| "–".to_string(), |p| p.to_string());
    let trois = texte.chars().count() >= 3;
    // Hauteur des chiffres, haut et bas de leur cadre, en parts de l'icône : deux
    // chiffres prennent la plus grande hauteur qui tient en largeur. Sous le
    // point d'alerte, ils se tassent un peu vers le bas pour rester entiers.
    let (hauteur, haut, bas) = match (apparence.style, apparence.alerte) {
        (Style::Texte, false) => (if trois { 0.58 } else { 0.86 }, 0.0, 1.0),
        (Style::Texte, true) => (if trois { 0.58 } else { 0.76 }, 0.32, 1.0),
        (Style::Carre | Style::Jauge, false) => (if trois { 0.54 } else { 0.72 }, 0.0, 1.0),
        (Style::Carre | Style::Jauge, true) => (if trois { 0.54 } else { 0.66 }, 0.16, 1.0),
        (Style::Barre, false) => (if trois { 0.58 } else { 0.76 }, 0.0, 0.74),
        (Style::Barre, true) => (if trois { 0.5 } else { 0.57 }, 0.3, 0.72),
        (Style::Anneau, alerte) => (if trois { 0.36 } else { 0.52 }, if alerte { 0.06 } else { 0.0 }, 1.0),
    };
    let masque = masque_texte(&texte, n, hauteur, haut, bas);
    let part = apparence.part.unwrap_or(0).clamp(0, 100) as f32 / 100.0;

    let nf = n as f32;
    let mut sortie = vec![0u8; (n * n * 4) as usize];
    for y in 0..n {
        for x in 0..n {
            let (px, py) = (x as f32 + 0.5, y as f32 + 0.5);
            let t = masque[(y * n + x) as usize] as f32 / 255.0;
            let mut point = match apparence.style {
                Style::Texte => Point { couleur: palette.encre, alpha: t },
                Style::Carre => carre(&palette, px, py, nf, 1.0, t),
                Style::Jauge => carre(&palette, px, py, nf, part, t),
                Style::Barre => barre(&palette, px, py, nf, part).sous(palette.encre, t),
                Style::Anneau => anneau(&palette, px, py, nf, part).sous(palette.encre, t),
            };
            if apparence.alerte {
                point = avec_point(point, px, py, nf);
            }
            let i = ((y * n + x) * 4) as usize;
            let [r, v, b] = point.couleur;
            sortie[i..i + 4].copy_from_slice(&[b, v, r, (point.alpha * 255.0).round() as u8]);
        }
    }
    sortie
}

#[derive(Clone, Copy)]
struct Point {
    couleur: Rvb,
    alpha: f32,
}

impl Point {
    /// Le même point, une couche de `couleur` par-dessus.
    fn sous(self, couleur: Rvb, couverture: f32) -> Point {
        let alpha = couverture + self.alpha * (1.0 - couverture);
        let k = if alpha > 0.0 { couverture / alpha } else { 0.0 };
        Point { couleur: melange(self.couleur, couleur, k), alpha }
    }
}

fn melange(a: Rvb, b: Rvb, k: f32) -> Rvb {
    std::array::from_fn(|c| (a[c] as f32 * (1.0 - k) + b[c] as f32 * k).round() as u8)
}

/// Carré arrondi rempli par le bas jusqu'à `part`, chiffre compris.
fn carre(p: &Palette, x: f32, y: f32, n: f32, part: f32, texte: f32) -> Point {
    let k = (y - n * (1.0 - part) + 0.5).clamp(0.0, 1.0);
    let rempli = if part >= 1.0 { 1.0 } else if part <= 0.0 { 0.0 } else { k };
    Point {
        couleur: melange(melange(p.piste, p.plein, rempli), p.encre, texte),
        alpha: (0.5 - distance_arrondi(x, y, n, n, (n * 0.22).max(2.0))).clamp(0.0, 1.0),
    }
}

/// Barre horizontale, en bas de l'icône.
fn barre(p: &Palette, x: f32, y: f32, n: f32, part: f32) -> Point {
    let h = (n * 0.2).round().max(3.0);
    let k = (n * part - x + 0.5).clamp(0.0, 1.0);
    Point {
        couleur: melange(p.piste, p.plein, if part <= 0.0 { 0.0 } else { k }),
        alpha: (0.5 - distance_arrondi(x, y - (n - h), n, h, h / 2.0)).clamp(0.0, 1.0),
    }
}

/// Anneau qui se ferme dans le sens des aiguilles d'une montre, depuis midi.
fn anneau(p: &Palette, x: f32, y: f32, n: f32, part: f32) -> Point {
    let trait_ = (n * 0.13).max(2.0);
    let (dx, dy) = (x - n / 2.0, y - n / 2.0);
    let r = (dx * dx + dy * dy).sqrt();
    let milieu = n / 2.0 - trait_ / 2.0;
    let tour = (dx.atan2(-dy) / std::f32::consts::TAU).rem_euclid(1.0);
    // Écart au bout de l'arc, en pixels, pour l'adoucir.
    let k = if part >= 1.0 { 1.0 } else { ((part - tour) * std::f32::consts::TAU * r + 0.5).clamp(0.0, 1.0) };
    Point {
        couleur: melange(p.piste, p.plein, if part <= 0.0 { 0.0 } else { k }),
        alpha: (trait_ / 2.0 - (r - milieu).abs() + 0.5).clamp(0.0, 1.0),
    }
}

/// Point d'alerte du coin haut droit, détaché de l'icône par un filet vide :
/// il se voit aussi sur une icône rouge.
fn avec_point(fond: Point, x: f32, y: f32, n: f32) -> Point {
    let rayon = n * 0.15;
    let filet = (n * 0.05).max(1.0);
    let d = ((x - (n - rayon)).powi(2) + (y - rayon).powi(2)).sqrt();
    let vide = (rayon + filet - d + 0.5).clamp(0.0, 1.0);
    Point { alpha: fond.alpha * (1.0 - vide), ..fond }.sous(POINT, (rayon - d + 0.5).clamp(0.0, 1.0))
}

/// Distance signée au bord d'un rectangle l×h aux coins arrondis (négative
/// dedans).
fn distance_arrondi(x: f32, y: f32, l: f32, h: f32, r: f32) -> f32 {
    let qx = (x - l / 2.0).abs() - (l / 2.0 - r);
    let qy = (y - h / 2.0).abs() - (h / 2.0 - r);
    let dehors = (qx.max(0.0).powi(2) + qy.max(0.0).powi(2)).sqrt();
    dehors + qx.max(qy).min(0.0) - r
}

/// Suréchantillonnage du texte : tracé à 4 fois la taille, puis réduit par
/// moyenne. Tracé directement en 16 à 20 pixels, GDI cale chaque bord sur la
/// grille des pixels et les chiffres paraissent crénelés.
const SURECHANTILLON: i32 = 4;

/// Couverture du texte (0 à 255) par pixel, tracé en blanc sur noir. `hauteur`,
/// `haut` et `bas` (cadre où il est centré) sont en parts de l'icône.
fn masque_texte(texte: &str, n: i32, hauteur: f32, haut: f32, bas: f32) -> Vec<u8> {
    let mut masque = vec![0u8; (n * n) as usize];
    let f = SURECHANTILLON;
    let grand = n * f;
    unsafe {
        let dc = CreateCompatibleDC(std::ptr::null_mut());
        if dc.is_null() {
            return masque;
        }
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: grand,
            biHeight: -grand,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..std::mem::zeroed()
        };
        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let bitmap = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
        if bitmap.is_null() || bits.is_null() {
            DeleteDC(dc);
            return masque;
        }
        let ancien_bitmap = SelectObject(dc, bitmap);

        let police_nom = wide("Segoe UI");
        let police = CreateFontW(
            -((grand as f32 * hauteur).round() as i32),
            0,
            0,
            0,
            700,
            0,
            0,
            0,
            DEFAULT_CHARSET as u32,
            OUT_DEFAULT_PRECIS as u32,
            CLIP_DEFAULT_PRECIS as u32,
            ANTIALIASED_QUALITY as u32,
            0,
            police_nom.as_ptr(),
        );
        let ancienne_police = SelectObject(dc, police);
        SetBkMode(dc, TRANSPARENT as i32);
        SetTextColor(dc, 0x00FF_FFFF);
        let bord = |part: f32| (grand as f32 * part).round() as i32;
        let mut cadre = RECT { left: 0, top: bord(haut), right: grand, bottom: bord(bas) };
        let mut texte_w = wide(texte);
        DrawTextW(dc, texte_w.as_mut_ptr(), -1, &mut cadre, DT_CENTER | DT_VCENTER | DT_SINGLELINE | DT_NOPREFIX | DT_NOCLIP);
        GdiFlush();

        let source = std::slice::from_raw_parts(bits as *const u8, (grand * grand * 4) as usize);
        for y in 0..n {
            for x in 0..n {
                let mut somme = 0u32;
                for dy in 0..f {
                    for dx in 0..f {
                        let i = (((y * f + dy) * grand + x * f + dx) * 4) as usize;
                        somme += source[i].max(source[i + 1]).max(source[i + 2]) as u32;
                    }
                }
                masque[(y * n + x) as usize] = (somme / (f * f) as u32) as u8;
            }
        }

        SelectObject(dc, ancienne_police);
        SelectObject(dc, ancien_bitmap);
        DeleteObject(police);
        DeleteObject(bitmap);
        DeleteDC(dc);
    }
    masque
}

/// Icône Windows prête pour la zone de notification. À détruire par
/// `DestroyIcon` quand elle est remplacée.
pub fn creer(apparence: &Apparence) -> HICON {
    let n = taille();
    let donnees = pixels(apparence, n);
    unsafe {
        let dc = CreateCompatibleDC(std::ptr::null_mut());
        let mut info: BITMAPINFO = std::mem::zeroed();
        info.bmiHeader = BITMAPINFOHEADER {
            biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
            biWidth: n,
            biHeight: -n,
            biPlanes: 1,
            biBitCount: 32,
            biCompression: BI_RGB,
            ..std::mem::zeroed()
        };
        let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
        let couleur = CreateDIBSection(dc, &info, DIB_RGB_COLORS, &mut bits, std::ptr::null_mut(), 0);
        if !bits.is_null() {
            std::ptr::copy_nonoverlapping(donnees.as_ptr(), bits as *mut u8, donnees.len());
        }
        // Masque monochrome à zéro : c'est l'alpha de l'image couleur qui compte.
        let ligne = ((n + 15) / 16 * 2) as usize;
        let zeros = vec![0u8; ligne * n as usize];
        let masque = CreateBitmap(n, n, 1, 1, zeros.as_ptr() as *const _);

        let icone_info = ICONINFO { fIcon: 1, xHotspot: 0, yHotspot: 0, hbmMask: masque, hbmColor: couleur };
        let icone = CreateIconIndirect(&icone_info);
        DeleteObject(masque);
        DeleteObject(couleur);
        DeleteDC(dc);
        icone
    }
}

/// Écrit une planche de toutes les icônes en BMP 32 bits (`--apercu`), pour
/// les regarder hors de la barre des tâches. Une ligne par liste, sur la
/// couleur de sa barre.
pub fn ecrire_planche(chemin: &std::path::Path, lignes: &[Vec<Apparence>], n: i32, zoom: i32) -> std::io::Result<()> {
    let marge = 6;
    let case = n + 2 * marge;
    let colonnes = lignes.iter().map(Vec::len).max().unwrap_or(0) as i32;
    let (l, h) = (colonnes * case, lignes.len() as i32 * case);
    let mut image = vec![0u8; (l * h * 4) as usize];
    for (j, ligne) in lignes.iter().enumerate() {
        for i in 0..colonnes {
            let icone = ligne.get(i as usize);
            let p = icone.map(|a| pixels(a, n));
            let fond = if icone.or(ligne.first()).is_some_and(|a| a.barre_claire) { 0xEE } else { 0x20 };
            for y in 0..case {
                for x in 0..case {
                    let o = (((j as i32 * case + y) * l + i * case + x) * 4) as usize;
                    image[o..o + 4].copy_from_slice(&[fond, fond, fond, 0xFF]);
                    let (ix, iy) = (x - marge, y - marge);
                    if let Some(p) = p.as_ref().filter(|_| (0..n).contains(&ix) && (0..n).contains(&iy)) {
                        let s = ((iy * n + ix) * 4) as usize;
                        let a = p[s + 3] as f32 / 255.0;
                        for c in 0..3 {
                            image[o + c] = (p[s + c] as f32 * a + fond as f32 * (1.0 - a)).round() as u8;
                        }
                    }
                }
            }
        }
    }
    let (gl, gh) = (l * zoom, h * zoom);
    let mut f = Vec::with_capacity(54 + (gl * gh * 4) as usize);
    f.extend_from_slice(b"BM");
    f.extend_from_slice(&(54 + (gl * gh * 4) as u32).to_le_bytes());
    f.extend_from_slice(&[0, 0, 0, 0]);
    f.extend_from_slice(&54u32.to_le_bytes());
    f.extend_from_slice(&40u32.to_le_bytes());
    f.extend_from_slice(&gl.to_le_bytes());
    // Hauteur négative : lignes depuis le haut.
    f.extend_from_slice(&(-gh).to_le_bytes());
    f.extend_from_slice(&1u16.to_le_bytes());
    f.extend_from_slice(&32u16.to_le_bytes());
    f.extend_from_slice(&[0u8; 24]);
    for y in 0..gh {
        for x in 0..gl {
            let o = (((y / zoom) * l + x / zoom) * 4) as usize;
            f.extend_from_slice(&image[o..o + 4]);
        }
    }
    std::fs::write(chemin, f)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn icone(style: Style, teinte: Teinte, part: i64, perime: bool, alerte: bool) -> Apparence {
        Apparence { style, teinte, part: Some(part), perime, alerte, barre_claire: false }
    }

    fn plein(a: &Apparence) -> Option<u32> {
        a.ton().map(|t| t.plein)
    }

    #[test]
    fn la_couleur_suit_le_pourcentage_et_pas_la_prevision() {
        for alerte in [false, true] {
            assert_eq!(plein(&icone(Style::Jauge, Teinte::Prune, 69, false, alerte)), Some(PRUNE.plein));
            assert_eq!(plein(&icone(Style::Jauge, Teinte::Neutre, 69, false, alerte)), None);
            for teinte in Teinte::TOUTES {
                assert_eq!(plein(&icone(Style::Jauge, teinte, 70, false, alerte)), Some(ORANGE.plein));
                assert_eq!(plein(&icone(Style::Jauge, teinte, 89, false, alerte)), Some(ORANGE.plein));
                assert_eq!(plein(&icone(Style::Jauge, teinte, 90, false, alerte)), Some(ROUGE.plein));
                assert_eq!(plein(&icone(Style::Jauge, teinte, 100, false, alerte)), Some(ROUGE.plein));
                assert_eq!(plein(&icone(Style::Jauge, teinte, 95, true, alerte)), None);
            }
        }
    }

    /// Le point, et lui seul, dit que la limite tombe avant le reset : dans tous
    /// les styles, même gris ou rouge, et sans toucher aux chiffres.
    #[test]
    fn le_point_signale_la_prevision() {
        let [r, v, b] = POINT;
        for n in [16, 20, 24, 32] {
            let rouges = |a: &Apparence| pixels(a, n).chunks(4).filter(|p| **p == [b, v, r, 255]).count();
            for style in Style::TOUS {
                for (part, perime) in [(46, false), (95, false), (46, true)] {
                    assert_eq!(rouges(&icone(style, Teinte::Prune, part, perime, false)), 0, "{style:?} {n}");
                    assert!(rouges(&icone(style, Teinte::Prune, part, perime, true)) >= 9, "{style:?} {n}");
                }
            }
        }
    }

    /// Le fond se remplit avec la part, et 0 comme 100 % sont francs.
    #[test]
    fn la_jauge_se_remplit() {
        let n = 20;
        let remplis = |style, part| {
            let a = icone(style, Teinte::Prune, part, false, false);
            let [r, v, b] = rvb(PRUNE.plein);
            pixels(&a, n).chunks(4).filter(|p| p[..3] == [b, v, r]).count()
        };
        for style in [Style::Jauge, Style::Barre, Style::Anneau] {
            assert_eq!(remplis(style, 0), 0, "{style:?}");
            assert!(remplis(style, 30) < remplis(style, 50), "{style:?}");
            assert!(remplis(style, 50) < remplis(style, 69), "{style:?}");
        }
    }
}
