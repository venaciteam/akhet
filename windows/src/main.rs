//! Akhet : la part utilisée de l'abonnement Claude, à côté de l'horloge de
//! Windows. Les chiffres viennent d'un mod de Claude Code (`mod/`), par un
//! fichier local.
//!
//! Options, pour le diagnostic :
//! - `--etat` : ce que dit le fichier du mod, la prévision, et l'état du mod ;
//! - `--mod poser` et `--mod retirer` : la même chose que le menu ;
//! - `--notification` : envoie une notification d'essai ;
//! - `--apercu <dossier>` : écrit une planche de toutes les icônes, à
//!   plusieurs tailles.

#![windows_subsystem = "windows"]

mod appli;
mod demarrage;
mod historique;
mod icone;
mod journal;
mod maj;
mod mod_claude;
mod notification;
mod prevision;
mod reglages;
mod source;
mod usage;

use chrono::{Local, Utc};
use windows_sys::Win32::Foundation::{GetLastError, ERROR_ALREADY_EXISTS};
use windows_sys::Win32::System::Console::{AttachConsole, GetStdHandle, ATTACH_PARENT_PROCESS, STD_OUTPUT_HANDLE};
use windows_sys::Win32::System::Threading::CreateMutexW;
use windows_sys::Win32::UI::HiDpi::{SetProcessDpiAwarenessContext, DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2};

/// Chaîne terminée par un zéro, pour les fonctions Windows.
pub fn wide(texte: &str) -> Vec<u16> {
    texte.encode_utf16().chain(std::iter::once(0)).collect()
}

fn main() {
    let args: Vec<String> = std::env::args().skip(1).collect();
    let apres = |option: &str| args.iter().position(|a| a == option).map(|i| args.get(i + 1).map(String::as_str).unwrap_or(""));

    // Installation, désinstallation et mises à jour : passe en premier, et peut
    // terminer le programme.
    let mut relance_par_maj = false;
    velopack::VelopackApp::build()
        .on_after_install_fast_callback(|_| demarrage::regler(true))
        .on_before_uninstall_fast_callback(|_| {
            demarrage::regler(false);
            notification::desinscrire();
        })
        .on_restarted(|_| relance_par_maj = true)
        .run();

    unsafe { SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) };
    if apres("--etat").is_some() {
        console();
        etat();
        return;
    }
    if let Some(action) = apres("--mod") {
        console();
        let resultat = match action {
            "poser" => mod_claude::poser(),
            "retirer" => mod_claude::retirer(),
            _ => Err("à préciser : poser ou retirer".into()),
        };
        println!("{}", resultat.map_or_else(|e| format!("échec : {e}"), |()| format!("mod : {:?}", mod_claude::statut())));
        return;
    }
    if apres("--notification").is_some() {
        notification::inscrire();
        let _ = notification::envoyer("Notification d'essai", "Elle porte le nom et l'icône d'Akhet.", || ());
        std::thread::sleep(std::time::Duration::from_secs(2));
        return;
    }
    if let Some(dossier) = apres("--apercu") {
        console();
        apercu(std::path::Path::new(if dossier.is_empty() { "." } else { dossier }));
        return;
    }

    // Une seule instance : une seconde copie quitte aussitôt.
    let nom = wide("Local\\Akhet");
    let _verrou = unsafe { CreateMutexW(std::ptr::null(), 1, nom.as_ptr()) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        return;
    }
    appli::lancer(relance_par_maj || apres(maj::ARGUMENT).is_some());
}

/// Rattache la sortie au terminal qui a lancé l'appli, si elle n'est pas
/// déjà redirigée (appli « fenêtrée », sans console à elle).
fn console() {
    unsafe {
        if GetStdHandle(STD_OUTPUT_HANDLE).is_null() {
            AttachConsole(ATTACH_PARENT_PROCESS);
        }
    }
}

fn etat() {
    println!("Akhet {}", env!("CARGO_PKG_VERSION"));
    match mod_claude::trouver_claude() {
        Some(c) => println!("Claude Code : {}", c.display()),
        None => println!("Claude Code : introuvable"),
    }
    println!("Mod : {:?}", mod_claude::statut());
    println!("Données : {}", journal::dossier().unwrap_or_default().display());

    let Some(r) = source::Source::default().nouveau() else {
        println!("Aucun relevé lisible.");
        return;
    };
    let maintenant = Utc::now();
    println!("Relevé {}", usage::anciennete(r.capture, maintenant));
    let mut historique = journal::historique(maintenant);
    historique.noter(&r, maintenant);
    for cle in usage::Cle::TOUTES {
        let Some(f) = r.fenetre(cle) else {
            println!("  {} : non donnée par Claude", cle.court());
            continue;
        };
        if f.expiree(maintenant) {
            println!("  {} : remise à zéro depuis", cle.court());
            continue;
        }
        let reset = usage::compte_a_rebours(f.reset, maintenant).unwrap_or_else(|| "inconnu".into());
        println!("  {} : {} % (précis : {:.1}) · reset dans {reset}", cle.court(), f.affiche, f.precis);
        match prevision::Prevision::principale(&r, cle, &historique, maintenant, false) {
            Some(p) => println!("       {}", p.texte(Local::now())),
            None => println!("       pas de prévision (trop tôt dans la fenêtre, ou moins de 1 %)"),
        }
        if cle == usage::Cle::SeptJours {
            if let Some(m) = prevision::Prevision::moyenne_semaine(&r, maintenant) {
                println!("       {}", m.texte(Local::now()));
            }
        }
    }
}

fn apercu(dossier: &std::path::Path) {
    use icone::{Apparence, Style, Teinte};
    let _ = std::fs::create_dir_all(dossier);
    let mut lignes = Vec::new();
    for barre_claire in [false, true] {
        for style in Style::TOUS {
            let icone = |teinte, part, perime, alerte| Apparence { style, teinte, part, perime, alerte, barre_claire };
            let mut ligne = Vec::new();
            for teinte in [Teinte::Neutre, Teinte::Prune] {
                ligne.extend([7, 46, 72, 92, 100].map(|p| icone(teinte, Some(p), false, false)));
                ligne.extend([46, 72, 92].map(|p| icone(teinte, Some(p), false, true)));
            }
            ligne.extend([Teinte::Bleu, Teinte::Vert].map(|t| icone(t, Some(46), false, false)));
            ligne.extend([Some(46), None].map(|p| icone(Teinte::Prune, p, true, false)));
            ligne.push(icone(Teinte::Prune, Some(72), true, true));
            lignes.push(ligne);
        }
    }
    for n in [16, 20, 32] {
        let chemin = dossier.join(format!("icones-{n}.bmp"));
        match icone::ecrire_planche(&chemin, &lignes, n, if n < 32 { 4 } else { 2 }) {
            Ok(()) => println!("{}", chemin.display()),
            Err(e) => println!("{n} px : {e}"),
        }
    }
    println!("taille de l'icône à cet affichage : {} px", icone::taille());
}
