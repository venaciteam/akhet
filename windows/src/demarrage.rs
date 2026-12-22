//! « Ouvrir au démarrage » : clé `Run` de l'utilisateur.

use windows_sys::Win32::System::Registry::{
    RegDeleteKeyValueW, RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ, RRF_RT_REG_BINARY, RRF_RT_REG_SZ,
};

use crate::wide;

const CLE_RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
/// Désactivation faite depuis le Gestionnaire des tâches ou les Paramètres.
const CLE_APPROBATION: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run";
const VALEUR: &str = "Akhet";

fn commande() -> Option<String> {
    Some(format!("\"{}\"", std::env::current_exe().ok()?.display()))
}

/// Octets de la valeur `Akhet` d'une clé, s'il y en a une.
fn lire(cle: &str, genre: u32) -> Option<Vec<u8>> {
    let (cle, nom) = (wide(cle), wide(VALEUR));
    let mut tampon = [0u8; 2048];
    let mut taille = tampon.len() as u32;
    let r = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            cle.as_ptr(),
            nom.as_ptr(),
            genre,
            std::ptr::null_mut(),
            tampon.as_mut_ptr().cast(),
            &mut taille,
        )
    };
    (r == 0).then(|| tampon[..taille as usize].to_vec())
}

fn inscrit() -> Option<String> {
    let octets = lire(CLE_RUN, RRF_RT_REG_SZ)?;
    let mots: Vec<u16> = octets.as_chunks::<2>().0.iter().map(|o| u16::from_le_bytes(*o)).collect();
    Some(String::from_utf16_lossy(&mots).trim_end_matches('\0').to_string())
}

pub fn actif() -> bool {
    let desactive = lire(CLE_APPROBATION, RRF_RT_REG_BINARY).is_some_and(|o| o.first().is_some_and(|p| p & 1 == 1));
    inscrit().zip(commande()).is_some_and(|(i, c)| i.eq_ignore_ascii_case(&c)) && !desactive
}

pub fn regler(actif: bool) {
    let (cle, nom, approbation) = (wide(CLE_RUN), wide(VALEUR), wide(CLE_APPROBATION));
    unsafe {
        if actif {
            let Some(c) = commande() else { return };
            let c = wide(&c);
            RegSetKeyValueW(HKEY_CURRENT_USER, cle.as_ptr(), nom.as_ptr(), REG_SZ, c.as_ptr().cast(), (c.len() * 2) as u32);
            RegDeleteKeyValueW(HKEY_CURRENT_USER, approbation.as_ptr(), nom.as_ptr());
        } else {
            RegDeleteKeyValueW(HKEY_CURRENT_USER, cle.as_ptr(), nom.as_ptr());
        }
    }
}
