//! Les messages d'Akhet, envoyés comme de vraies notifications Windows : ils
//! portent son nom et son icône, et restent dans le centre de notifications.
//!
//! Windows n'accepte que les applis qu'il connaît : Akhet s'inscrit avec son nom
//! et son image, dans la partie du registre propre à l'utilisateur. Sans cela,
//! elles s'affichent au nom de Velopack et sans image.

use windows::core::{Result, HSTRING};
use windows::Data::Xml::Dom::XmlDocument;
use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};
use windows_sys::Win32::System::Registry::{RegDeleteTreeW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_SZ};

use crate::{journal, wide};

const IDENTITE: &str = "Venacity.Akhet";
const GROUPE: &str = "akhet";
const IMAGE: &[u8] = include_bytes!("../../assets/logo/akhet-256.png");

fn cle() -> String {
    format!(r"Software\Classes\AppUserModelId\{IDENTITE}")
}

pub fn inscrire() {
    let Some(dossier) = journal::dossier() else { return };
    let image = dossier.join("akhet.png");
    if std::fs::metadata(&image).map(|m| m.len()).ok() != Some(IMAGE.len() as u64) {
        let _ = std::fs::create_dir_all(&dossier).and_then(|()| std::fs::write(&image, IMAGE));
    }
    let cle = wide(&cle());
    for (nom, valeur) in [("DisplayName", "Akhet".to_string()), ("IconUri", image.display().to_string())] {
        let (nom, valeur) = (wide(nom), wide(&valeur));
        let octets = (valeur.len() * 2) as u32;
        unsafe { RegSetKeyValueW(HKEY_CURRENT_USER, cle.as_ptr(), nom.as_ptr(), REG_SZ, valeur.as_ptr().cast(), octets) };
    }
}

pub fn desinscrire() {
    unsafe { RegDeleteTreeW(HKEY_CURRENT_USER, wide(&cle()).as_ptr()) };
}

fn echapper(texte: &str) -> String {
    texte
        .chars()
        // Interdits dans du XML, même échappés.
        .filter(|c| !c.is_control() || *c == '\n')
        .map(|c| match c {
            '&' => "&amp;".into(),
            '<' => "&lt;".into(),
            '>' => "&gt;".into(),
            '"' => "&quot;".into(),
            c => c.to_string(),
        })
        .collect()
}

fn contenu(titre: &str, texte: &str) -> String {
    format!(
        "<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual><audio silent=\"true\"/></toast>",
        echapper(titre),
        echapper(texte)
    )
}

/// Envoie un message. `perdu` est appelée, sur un autre fil, si Windows le
/// refuse après coup.
pub fn envoyer(titre: &str, texte: &str, perdu: impl Fn() + Send + 'static) -> Result<()> {
    let document = XmlDocument::new()?;
    document.LoadXml(&HSTRING::from(contenu(titre, texte)))?;
    let toast = ToastNotification::CreateToastNotification(&document)?;
    // Un message remplace le précédent : l'historique ne se remplit pas.
    toast.SetTag(&HSTRING::from("message"))?;
    toast.SetGroup(&HSTRING::from(GROUPE))?;
    toast.Failed(&TypedEventHandler::new(move |_, _| {
        perdu();
        Ok(())
    }))?;
    ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(IDENTITE))?.Show(&toast)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn une_erreur_de_claude_ne_casse_pas_le_message() {
        let xml = contenu("Le mod n'a pas pu être ajouté", "claude plugin <add> : \"R&D\"\u{1b}[31m");
        assert!(xml.contains("claude plugin &lt;add&gt; : &quot;R&amp;D&quot;[31m"), "{xml}");
        XmlDocument::new().unwrap().LoadXml(&HSTRING::from(xml)).unwrap();
    }
}
