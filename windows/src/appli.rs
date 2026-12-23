//! L'icône de la zone de notification, son info-bulle, son menu, et le cycle
//! qui les tient à jour (comme `UsageProvider.swift` et
//! `StatusBarController.swift` sur Mac).

use std::cell::RefCell;
use std::time::Duration;

use chrono::{Local, Utc};
use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, POINT, WPARAM};
use windows_sys::Win32::System::LibraryLoader::{GetModuleHandleW, GetProcAddress, LoadLibraryW};
use windows_sys::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD};
use windows_sys::Win32::UI::Shell::{
    Shell_NotifyIconW, NIF_ICON, NIF_INFO, NIF_MESSAGE, NIF_SHOWTIP, NIF_TIP, NIIF_INFO, NIM_ADD, NIM_DELETE,
    NIM_MODIFY, NIM_SETVERSION, NIN_SELECT, NOTIFYICONDATAW, NOTIFYICON_VERSION_4,
};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    AppendMenuW, CreatePopupMenu, CreateWindowExW, DefWindowProcW, DestroyIcon, DestroyMenu, DispatchMessageW,
    GetCursorPos, GetMessageW, KillTimer, PostMessageW, PostQuitMessage, RegisterClassW, RegisterWindowMessageW,
    SetForegroundWindow, MessageBoxW, SetTimer, TrackPopupMenu, TranslateMessage, HICON, HMENU, IDYES, MB_ICONQUESTION, MB_SETFOREGROUND,
    MB_TOPMOST, MB_YESNO, MF_CHECKED, MF_GRAYED, MF_POPUP, MF_SEPARATOR,
    MF_STRING, MSG, TPM_BOTTOMALIGN, TPM_NONOTIFY, TPM_RETURNCMD, TPM_RIGHTBUTTON, WM_APP, WM_CONTEXTMENU,
    WM_DESTROY, WM_LBUTTONUP, WM_NULL, WM_SETTINGCHANGE, WM_TIMER, WNDCLASSW,
};

use crate::demarrage;
use crate::historique::Historique;
use crate::icone::{self, Apparence, Style, Teinte};
use crate::journal;
use crate::maj::{self, Resultat};
use crate::mod_claude::{self, Statut};
use crate::notification;
use crate::prevision::Prevision;
use crate::reglages::Reglages;
use crate::source::Source;
use crate::usage::{anciennete, compte_a_rebours, Cle, Releve};
use crate::wide;

/// Lecture du fichier, rafraîchissement de l'icône et du compte à rebours.
const CYCLE: Duration = Duration::from_secs(5);
/// Au-delà, le chiffre est présenté comme ancien (icône grise). Il n'arrive
/// qu'avec une réponse de Claude Code : 90 % du temps, il a moins de 20 minutes.
const PERIME_APRES: i64 = 3600;
/// À valeurs égales, le journal ne note pas chaque réponse.
const JOURNAL_ESPACE: i64 = 120;
const PREMIERE_MAJ: Duration = Duration::from_secs(90);
const RYTHME_MAJ: Duration = Duration::from_secs(12 * 3600);

const MSG_ICONE: u32 = WM_APP + 1;
const MSG_MAJ: u32 = WM_APP + 2;
const MSG_MOD: u32 = WM_APP + 3;
const MSG_MESSAGE_PERDU: u32 = WM_APP + 4;
const ID_ICONE: u32 = 1;
/// `NIN_SELECT | NINF_KEY` : icône choisie au clavier (absent de windows-sys).
const NIN_KEYSELECT: u32 = NIN_SELECT | 1;

const MIN_CYCLE: usize = 1;
const MIN_MAJ: usize = 2;

const CMD_5H: usize = 10;
const CMD_7J: usize = 11;
const CMD_POSER_MOD: usize = 20;
const CMD_RETIRER_MOD: usize = 21;
const CMD_DEMARRAGE: usize = 30;
const CMD_MAJ_AUTO: usize = 31;
const CMD_MAJ: usize = 32;
const CMD_QUITTER: usize = 40;
/// Suivis du rang dans `Style::TOUS` et `Teinte::TOUTES`.
const CMD_STYLE: usize = 50;
const CMD_TEINTE: usize = 60;

const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Ce que le fil du mod rapporte.
enum NouvelleMod {
    Statut(Statut),
    /// Réponse à la question posée au premier lancement.
    Propose(bool),
    Pose { demande: bool, resultat: Result<(), String> },
    Retire(Result<(), String>),
}

struct Etat {
    fenetre: HWND,
    reglages: Reglages,
    source: Source,
    releve: Option<Releve>,
    /// Relevés des 8 dernières heures, pour la prévision.
    historique: Historique,
    dernier_note: Option<Releve>,
    /// Signal d'alerte allumé, par fenêtre (voir `prevision::MARGE`).
    en_alerte: [bool; 2],
    /// `None` : vérification ou opération en cours.
    statut_mod: Option<Statut>,
    maj_possible: bool,
    recherche_en_cours: bool,
    recherche_demandee: bool,
    maj: Option<Box<velopack::UpdateInfo>>,
    dernier_message: Option<(String, String)>,
    icone: HICON,
    apparence: Option<Apparence>,
    bulle: String,
    message_barre: u32,
}

thread_local! {
    static ETAT: RefCell<Option<Etat>> = const { RefCell::new(None) };
}

fn avec_etat<R>(f: impl FnOnce(&mut Etat) -> R) -> Option<R> {
    ETAT.with(|e| e.borrow_mut().as_mut().map(f))
}

pub fn lancer(apres_maj: bool) {
    menus_sombres();
    unsafe {
        let instance = GetModuleHandleW(std::ptr::null());
        let classe = wide("Akhet");
        let wc = WNDCLASSW {
            lpfnWndProc: Some(procedure),
            hInstance: instance,
            lpszClassName: classe.as_ptr(),
            ..std::mem::zeroed()
        };
        RegisterClassW(&wc);
        // Fenêtre jamais affichée : elle reçoit les clics de l'icône et sert
        // de propriétaire au menu.
        let fenetre = CreateWindowExW(
            0,
            classe.as_ptr(),
            classe.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            instance,
            std::ptr::null(),
        );
        if fenetre.is_null() {
            return;
        }

        journal::elaguer(Utc::now());
        notification::inscrire();
        let message_barre = RegisterWindowMessageW(wide("TaskbarCreated").as_ptr());

        ETAT.with(|e| {
            *e.borrow_mut() = Some(Etat {
                fenetre,
                reglages: Reglages::charger(),
                source: Source::default(),
                releve: None,
                historique: journal::historique(Utc::now()),
                dernier_note: None,
                en_alerte: [false; 2],
                statut_mod: None,
                maj_possible: maj::possible(),
                recherche_en_cours: false,
                recherche_demandee: false,
                maj: None,
                dernier_message: None,
                icone: std::ptr::null_mut(),
                apparence: None,
                bulle: String::new(),
                message_barre,
            })
        });

        avec_etat(|e| {
            ajouter_icone(e);
            cycle(e);
            if apres_maj {
                notifier(e, "Akhet a été mis à jour", &format!("Version {VERSION} installée."));
            }
        });
        SetTimer(fenetre, MIN_CYCLE, CYCLE.as_millis() as u32, None);
        SetTimer(fenetre, MIN_MAJ, PREMIERE_MAJ.as_millis() as u32, None);
        sur_un_fil(fenetre, || NouvelleMod::Statut(mod_claude::statut()));

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    }
}

unsafe extern "system" fn procedure(fenetre: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_TIMER => {
            avec_etat(|e| if wparam == MIN_MAJ { chercher_maj(e) } else { cycle(e) });
            0
        }
        MSG_MAJ => {
            let resultat = Box::from_raw(lparam as *mut Resultat);
            avec_etat(|e| reponse_maj(e, *resultat));
            0
        }
        MSG_MOD => {
            let nouvelle = Box::from_raw(lparam as *mut NouvelleMod);
            avec_etat(|e| reponse_mod(e, *nouvelle));
            0
        }
        MSG_MESSAGE_PERDU => {
            avec_etat(secourir_message);
            0
        }
        MSG_ICONE => {
            let evenement = (lparam & 0xFFFF) as u32;
            if matches!(evenement, NIN_SELECT | NIN_KEYSELECT | WM_CONTEXTMENU | WM_LBUTTONUP) {
                ouvrir_menu(fenetre);
            }
            0
        }
        WM_SETTINGCHANGE => {
            // Thème clair / sombre changé : l'icône se redessine au cycle.
            avec_etat(|e| {
                e.apparence = None;
                cycle(e);
            });
            DefWindowProcW(fenetre, msg, wparam, lparam)
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => {
            // Explorateur relancé : l'icône est à remettre.
            if avec_etat(|e| msg == e.message_barre && msg != 0) == Some(true) {
                avec_etat(|e| {
                    e.apparence = None;
                    ajouter_icone(e);
                    cycle(e);
                });
                return 0;
            }
            DefWindowProcW(fenetre, msg, wparam, lparam)
        }
    }
}

// ---------------------------------------------------------------------------
// Relevés
// ---------------------------------------------------------------------------

fn cycle(e: &mut Etat) {
    if let Some(releve) = e.source.nouveau() {
        let deja_note = e.historique.contient(releve.capture);
        e.historique.noter(&releve, Utc::now());
        if deja_note {
            e.dernier_note = Some(releve.clone());
        } else {
            noter_au_journal(e, &releve);
        }
        e.releve = Some(releve);
    }
    for cle in Cle::TOUTES {
        e.en_alerte[cle as usize] = prevision(e, cle).is_some_and(|p| p.atteint_la_limite());
    }
    rafraichir(e);
}

fn noter_au_journal(e: &mut Etat, releve: &Releve) {
    // Fenêtres toutes remises à zéro depuis (fichier du mod resté d'une autre
    // semaine) : la ligne arriverait après des relevés plus récents.
    let maintenant = Utc::now();
    if !Cle::TOUTES.iter().filter_map(|c| releve.fenetre(*c)).any(|f| !f.expiree(maintenant)) {
        return;
    }
    let deja = e.dernier_note.as_ref().is_some_and(|n| {
        n.cinq_heures == releve.cinq_heures
            && n.sept_jours == releve.sept_jours
            && (releve.capture - n.capture).num_seconds() < JOURNAL_ESPACE
    });
    if !deja {
        journal::noter_releve(releve);
        e.dernier_note = Some(releve.clone());
    }
}

fn age(e: &Etat) -> Option<i64> {
    e.releve.as_ref().map(|r| (Utc::now() - r.capture).num_seconds())
}

/// La prévision au moment présent, pas à celui du relevé.
fn prevision(e: &Etat, cle: Cle) -> Option<Prevision> {
    Prevision::principale(e.releve.as_ref()?, cle, &e.historique, Utc::now(), e.en_alerte[cle as usize])
}

// ---------------------------------------------------------------------------
// Mod de Claude Code
// ---------------------------------------------------------------------------

/// Les commandes de Claude Code prennent quelques secondes : jamais sur le fil
/// de l'icône.
fn sur_un_fil(fenetre: HWND, travail: impl FnOnce() -> NouvelleMod + Send + 'static) {
    let adresse = fenetre as isize;
    std::thread::spawn(move || {
        let nouvelle = Box::into_raw(Box::new(travail()));
        if unsafe { PostMessageW(adresse as HWND, MSG_MOD, 0, nouvelle as LPARAM) } == 0 {
            drop(unsafe { Box::from_raw(nouvelle) });
        }
    });
}

fn verifier_mod(e: &mut Etat) {
    e.statut_mod = None;
    sur_un_fil(e.fenetre, || NouvelleMod::Statut(mod_claude::statut()));
}

fn poser_mod(e: &mut Etat, demande: bool) {
    e.statut_mod = None;
    sur_un_fil(e.fenetre, move || NouvelleMod::Pose { demande, resultat: mod_claude::poser() });
}

fn reponse_mod(e: &mut Etat, nouvelle: NouvelleMod) {
    match nouvelle {
        NouvelleMod::Statut(statut) => {
            e.statut_mod = Some(statut);
            match statut {
                Statut::Absent if !e.reglages.mod_propose => {
                    e.reglages.mod_propose = true;
                    e.reglages.enregistrer();
                    sur_un_fil(e.fenetre, || NouvelleMod::Propose(proposer_mod()));
                }
                // Livré avec une nouvelle version d'Akhet : même règle qu'elle.
                Statut::AncienneVersion if e.reglages.mises_a_jour => poser_mod(e, false),
                _ => {}
            }
        }
        NouvelleMod::Propose(true) => poser_mod(e, true),
        NouvelleMod::Propose(false) => {}
        NouvelleMod::Pose { demande, resultat } => {
            match &resultat {
                Ok(()) if demande => notifier(
                    e,
                    "Mod ajouté à Claude Code",
                    "Le chiffre arrive avec la première réponse d'une nouvelle session.",
                ),
                Err(raison) if demande => notifier(e, "Le mod n'a pas pu être ajouté", raison),
                _ => {}
            }
            // Un échec silencieux n'est pas retenté en boucle.
            match resultat {
                Ok(()) => verifier_mod(e),
                Err(_) => e.statut_mod = Some(Statut::Illisible),
            }
        }
        NouvelleMod::Retire(resultat) => {
            match resultat {
                Ok(()) => notifier(e, "Mod retiré de Claude Code", "Akhet ne reçoit plus de nouveau chiffre."),
                Err(raison) => notifier(e, "Le mod n'a pas pu être retiré", &raison),
            }
            verifier_mod(e);
        }
    }
}

/// La question du premier lancement. Vrai si la personne accepte.
fn proposer_mod() -> bool {
    let texte = wide(
        "Akhet reçoit ses chiffres d'un petit mod ajouté à Claude Code. À chaque réponse, il note la part utilisée \
         de l'abonnement et l'heure de remise à zéro, rien d'autre.\n\nAjouter ce mod à Claude Code ?\n\n\
         Il se retire à tout moment depuis le menu d'Akhet.",
    );
    let titre = wide("Akhet");
    let style = MB_YESNO | MB_ICONQUESTION | MB_SETFOREGROUND | MB_TOPMOST;
    unsafe { MessageBoxW(std::ptr::null_mut(), texte.as_ptr(), titre.as_ptr(), style) == IDYES }
}

// ---------------------------------------------------------------------------
// Mise à jour
// ---------------------------------------------------------------------------

fn chercher_maj(e: &mut Etat) {
    unsafe { SetTimer(e.fenetre, MIN_MAJ, RYTHME_MAJ.as_millis() as u32, None) };
    if e.recherche_en_cours || !e.maj_possible {
        return;
    }
    e.recherche_en_cours = true;
    let adresse = e.fenetre as isize;
    maj::chercher(e.reglages.mises_a_jour || e.recherche_demandee, move |r| {
        let r = Box::into_raw(Box::new(r));
        if unsafe { PostMessageW(adresse as HWND, MSG_MAJ, 0, r as LPARAM) } == 0 {
            drop(unsafe { Box::from_raw(r) });
        }
    });
}

fn reponse_maj(e: &mut Etat, resultat: Resultat) {
    e.recherche_en_cours = false;
    let demandee = std::mem::take(&mut e.recherche_demandee);
    if let Resultat::Echec(raison) = &resultat {
        journal::noter_maj(&format!("échec : {raison}"));
    }
    match resultat {
        Resultat::AJour if demandee => notifier(e, "Akhet est à jour", &format!("Version {VERSION}.")),
        Resultat::Echec(_) if demandee => {
            notifier(e, "Mise à jour impossible", "Vérifier la connexion à Internet, puis réessayer depuis le menu.");
        }
        Resultat::AJour | Resultat::Echec(_) => {}
        Resultat::Disponible(info) => {
            let version = maj::version(&info);
            if e.maj.as_ref().is_none_or(|m| maj::version(m) != version) {
                notifier(e, "Mise à jour disponible", &format!("La version {version} peut être installée depuis le menu."));
            }
            e.maj = Some(info);
        }
        Resultat::Prete(info) => {
            let version = maj::version(&info);
            // Le compteur avance dans les deux cas, d'où l'ordre.
            if !maj::essai_permis(&version) && !demandee {
                e.maj = Some(info);
                return;
            }
            // Akhet se ferme, Velopack le remplace et le relance.
            match maj::installer(&info) {
                Ok(()) => {
                    journal::noter_maj(&format!("vers {version}"));
                    quitter(e);
                }
                Err(raison) => {
                    journal::noter_maj(&format!("échec : {raison}"));
                    e.maj = Some(info);
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Icône et info-bulle
// ---------------------------------------------------------------------------

/// Fenêtre montrée dans l'icône : celle choisie, ou l'autre si Claude ne la
/// donne pas (certains comptes n'ont pas de fenêtre 5 heures).
fn fenetre_affichee(e: &Etat) -> Option<Cle> {
    let r = e.releve.as_ref()?;
    let choisie = e.reglages.fenetre;
    let autre = if choisie == Cle::CinqHeures { Cle::SeptJours } else { Cle::CinqHeures };
    [choisie, autre].into_iter().find(|c| r.fenetre(*c).is_some())
}

fn barre_claire() -> bool {
    let mut valeur: u32 = 0;
    let mut taille = 4u32;
    let cle = wide(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");
    let nom = wide("SystemUsesLightTheme");
    let r = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            cle.as_ptr(),
            nom.as_ptr(),
            RRF_RT_REG_DWORD,
            std::ptr::null_mut(),
            &mut valeur as *mut u32 as *mut _,
            &mut taille,
        )
    };
    r == 0 && valeur == 1
}

fn apparence(e: &Etat) -> Apparence {
    let valable = fenetre_affichee(e).and_then(|cle| {
        let f = e.releve.as_ref()?.fenetre(cle)?;
        (!f.expiree(Utc::now())).then_some((f.affiche, e.en_alerte[cle as usize]))
    });
    Apparence {
        style: e.reglages.style,
        teinte: e.reglages.teinte,
        part: valable.map(|(part, _)| part),
        perime: valable.is_none() || age(e).is_none_or(|a| a > PERIME_APRES),
        alerte: valable.is_some_and(|(_, alerte)| alerte),
        barre_claire: barre_claire(),
    }
}

/// Info-bulle (127 caractères au plus, limite de Windows).
fn bulle(e: &Etat) -> String {
    let maintenant = Utc::now();
    let mut lignes: Vec<(Ligne, String)> = Vec::new();
    match &e.releve {
        None => lignes.push((Ligne::Normale, attente(e).into())),
        Some(r) => {
            for cle in Cle::TOUTES {
                let Some(f) = r.fenetre(cle) else { continue };
                let nom = if cle == Cle::CinqHeures { "5 h" } else { "7 j" };
                if f.expiree(maintenant) {
                    lignes.push((Ligne::Normale, format!("{nom} : remise à zéro")));
                    continue;
                }
                let mut l = format!("{nom} : {} %", f.affiche);
                if let Some(c) = compte_a_rebours(f.reset, maintenant) {
                    l.push_str(&format!(" · reset dans {c}"));
                }
                lignes.push((Ligne::Normale, l));
                if let Some(p) = prevision(e, cle) {
                    lignes.push((Ligne::Prevision, p.texte_court(Local::now())));
                }
                if cle == Cle::SeptJours {
                    if let Some(m) = Prevision::moyenne_semaine(r, maintenant) {
                        lignes.push((Ligne::Semaine, m.texte_court(Local::now())));
                    }
                }
            }
            if (maintenant - r.capture).num_seconds() > PERIME_APRES {
                lignes.push((Ligne::Normale, format!("relevé {}", anciennete(r.capture, maintenant))));
            }
        }
    }
    assembler_bulle(&lignes)
}

/// Pourquoi aucun chiffre n'est encore arrivé.
fn attente(e: &Etat) -> &'static str {
    match e.statut_mod {
        Some(Statut::Absent) => "mod à ajouter à Claude Code",
        Some(Statut::SansClaude) => "Claude Code introuvable",
        _ => "en attente d'une réponse de Claude Code",
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Ligne {
    Normale,
    Prevision,
    /// Moyenne de la semaine : la première sacrifiée si la place manque (elle
    /// reste dans le menu).
    Semaine,
}

/// Windows coupe l'info-bulle à 127 caractères. Du plus complet au plus
/// court : avec le titre ; sans le titre ; sans « atteinte » ; sans la
/// moyenne de la semaine ; et en dernier recours, texte coupé.
fn assembler_bulle(lignes: &[(Ligne, String)]) -> String {
    const MAX: usize = 127;
    let rendu = |titre: bool, condense: bool, semaine: bool| {
        let mut sortie: Vec<String> = Vec::new();
        if titre {
            sortie.push("Claude".into());
        }
        for (genre, texte) in lignes {
            let texte = if condense { texte.replace("limite atteinte", "limite") } else { texte.clone() };
            match genre {
                Ligne::Normale => sortie.push(texte),
                Ligne::Prevision => sortie.push(format!("   {texte}")),
                Ligne::Semaine if semaine => sortie.push(format!("   {texte}")),
                Ligne::Semaine => {}
            }
        }
        sortie.join("\n")
    };
    for (titre, condense, semaine) in
        [(true, false, true), (false, false, true), (false, true, true), (false, true, false)]
    {
        let t = rendu(titre, condense, semaine);
        if t.chars().count() <= MAX {
            return t;
        }
    }
    rendu(false, true, false).chars().take(MAX).collect()
}

fn donnees_icone(e: &Etat) -> NOTIFYICONDATAW {
    let mut d: NOTIFYICONDATAW = unsafe { std::mem::zeroed() };
    d.cbSize = std::mem::size_of::<NOTIFYICONDATAW>() as u32;
    d.hWnd = e.fenetre;
    d.uID = ID_ICONE;
    d
}

fn copier(destination: &mut [u16], texte: &str) {
    let w: Vec<u16> = texte.encode_utf16().take(destination.len() - 1).collect();
    destination[..w.len()].copy_from_slice(&w);
    destination[w.len()] = 0;
}

fn ajouter_icone(e: &mut Etat) {
    let a = apparence(e);
    let nouvelle = icone::creer(&a);
    let mut d = donnees_icone(e);
    d.uFlags = NIF_ICON | NIF_TIP | NIF_MESSAGE | NIF_SHOWTIP;
    d.uCallbackMessage = MSG_ICONE;
    d.hIcon = nouvelle;
    let b = bulle(e);
    copier(&mut d.szTip, &b);
    unsafe {
        Shell_NotifyIconW(NIM_DELETE, &d);
        Shell_NotifyIconW(NIM_ADD, &d);
        d.Anonymous.uVersion = NOTIFYICON_VERSION_4;
        Shell_NotifyIconW(NIM_SETVERSION, &d);
        if !e.icone.is_null() {
            DestroyIcon(e.icone);
        }
    }
    e.icone = nouvelle;
    e.apparence = Some(a);
    e.bulle = b;
}

/// Redessine l'icône et l'info-bulle seulement si elles ont changé.
fn rafraichir(e: &mut Etat) {
    let a = apparence(e);
    let b = bulle(e);
    if e.apparence.as_ref() == Some(&a) && e.bulle == b {
        return;
    }
    let mut d = donnees_icone(e);
    d.uFlags = NIF_TIP | NIF_SHOWTIP;
    copier(&mut d.szTip, &b);
    let mut nouvelle = std::ptr::null_mut();
    if e.apparence.as_ref() != Some(&a) {
        nouvelle = icone::creer(&a);
        d.uFlags |= NIF_ICON;
        d.hIcon = nouvelle;
    }
    unsafe { Shell_NotifyIconW(NIM_MODIFY, &d) };
    if !nouvelle.is_null() {
        if !e.icone.is_null() {
            unsafe { DestroyIcon(e.icone) };
        }
        e.icone = nouvelle;
    }
    e.apparence = Some(a);
    e.bulle = b;
}

fn notifier(e: &mut Etat, titre: &str, texte: &str) {
    let adresse = e.fenetre as isize;
    let envoi = notification::envoyer(titre, texte, move || unsafe {
        PostMessageW(adresse as HWND, MSG_MESSAGE_PERDU, 0, 0);
    });
    e.dernier_message = Some((titre.to_string(), texte.to_string()));
    if envoi.is_err() {
        secourir_message(e);
    }
}

/// Windows a refusé la notification : le message passe par la bulle de l'icône.
fn secourir_message(e: &mut Etat) {
    let Some((titre, texte)) = e.dernier_message.take() else { return };
    let mut d = donnees_icone(e);
    d.uFlags = NIF_INFO;
    d.dwInfoFlags = NIIF_INFO;
    copier(&mut d.szInfoTitle, &titre);
    copier(&mut d.szInfo, &texte);
    unsafe { Shell_NotifyIconW(NIM_MODIFY, &d) };
}

// ---------------------------------------------------------------------------
// Menu
// ---------------------------------------------------------------------------

fn ligne_etat(e: &Etat) -> String {
    match &e.releve {
        Some(r) => format!("Dernière réponse de Claude Code · {}", anciennete(r.capture, Utc::now())),
        None => {
            let a = attente(e);
            a[..1].to_uppercase() + &a[1..]
        }
    }
}

unsafe fn ouvrir_menu(fenetre: HWND) {
    let Some(menu) = avec_etat(|e| construire_menu(e)) else { return };
    let mut point = POINT { x: 0, y: 0 };
    GetCursorPos(&mut point);
    // Sans cela, le menu ne se ferme pas quand on clique ailleurs.
    SetForegroundWindow(fenetre);
    let choix = TrackPopupMenu(
        menu,
        TPM_RIGHTBUTTON | TPM_BOTTOMALIGN | TPM_RETURNCMD | TPM_NONOTIFY,
        point.x,
        point.y,
        0,
        fenetre,
        std::ptr::null(),
    ) as usize;
    PostMessageW(fenetre, WM_NULL, 0, 0);
    DestroyMenu(menu);
    executer(choix);
}

unsafe fn ajouter_a(menu: HMENU, drapeaux: u32, id: usize, texte: &str) {
    let w = wide(texte);
    AppendMenuW(menu, drapeaux, id, w.as_ptr());
}

/// Sous-menu « Apparence » : les mêmes choix que sur Mac, sauf le temps
/// restant, qui ne tient pas dans une icône (il est dans l'info-bulle).
unsafe fn menu_apparence(reglages: &Reglages) -> HMENU {
    let menu = CreatePopupMenu();
    let coche = |oui: bool| MF_STRING | if oui { MF_CHECKED } else { 0 };
    ajouter_a(menu, MF_STRING | MF_GRAYED, 0, "Style");
    for (rang, style) in Style::TOUS.into_iter().enumerate() {
        ajouter_a(menu, coche(reglages.style == style), CMD_STYLE + rang, style.nom());
    }
    ajouter_a(menu, MF_SEPARATOR, 0, "");
    ajouter_a(menu, MF_STRING | MF_GRAYED, 0, "Couleur");
    for (rang, teinte) in Teinte::TOUTES.into_iter().enumerate() {
        ajouter_a(menu, coche(reglages.teinte == teinte), CMD_TEINTE + rang, teinte.nom());
    }
    menu
}

/// Applique un choix de ce sous-menu. Faux si la commande n'en vient pas.
fn choisir_apparence(choix: usize, reglages: &mut Reglages) -> bool {
    if let Some(style) = choix.checked_sub(CMD_STYLE).and_then(|rang| Style::TOUS.get(rang)) {
        reglages.style = *style;
    } else if let Some(teinte) = choix.checked_sub(CMD_TEINTE).and_then(|rang| Teinte::TOUTES.get(rang)) {
        reglages.teinte = *teinte;
    } else {
        return false;
    }
    true
}

unsafe fn construire_menu(e: &Etat) -> HMENU {
    let menu = CreatePopupMenu();
    let ajouter = |drapeaux: u32, id: usize, texte: &str| ajouter_a(menu, drapeaux, id, texte);
    let maintenant = Utc::now();

    for (cle, id) in [(Cle::CinqHeures, CMD_5H), (Cle::SeptJours, CMD_7J)] {
        let coche = if e.reglages.fenetre == cle { MF_CHECKED } else { 0 };
        let fenetre = e.releve.as_ref().and_then(|r| r.fenetre(cle));
        match fenetre {
            None => ajouter(MF_STRING | coche, id, &format!("{} : en attente", cle.long())),
            Some(f) if f.expiree(maintenant) => {
                ajouter(MF_STRING | coche, id, &format!("{} : remise à zéro, en attente d'une réponse", cle.long()));
            }
            Some(f) => {
                let mut t = format!("{} : {} % utilisé", cle.long(), f.affiche);
                if let Some(c) = compte_a_rebours(f.reset, maintenant) {
                    t.push_str(&format!(" · reset dans {c}"));
                }
                ajouter(MF_STRING | coche, id, &t);
                let moyenne = e
                    .releve
                    .as_ref()
                    .filter(|_| cle == Cle::SeptJours)
                    .and_then(|r| Prevision::moyenne_semaine(r, maintenant));
                for p in [prevision(e, cle), moyenne].into_iter().flatten() {
                    ajouter(MF_STRING | MF_GRAYED, 0, &format!("      {}", p.texte(Local::now())));
                }
            }
        }
    }
    ajouter(MF_STRING | MF_GRAYED, 0, "      Cliquer une fenêtre pour l'afficher dans l'icône");
    // Détruit avec le menu qui le contient.
    ajouter(MF_POPUP, menu_apparence(&e.reglages) as usize, "Apparence");
    ajouter(MF_SEPARATOR, 0, "");
    ajouter(MF_STRING | MF_GRAYED, 0, &ligne_etat(e));
    match e.statut_mod {
        None => ajouter(MF_STRING | MF_GRAYED, 0, "Mod de Claude Code : un instant…"),
        Some(Statut::SansClaude) => ajouter(MF_STRING | MF_GRAYED, 0, "Claude Code est introuvable sur cet ordinateur"),
        Some(Statut::Absent) => ajouter(MF_STRING, CMD_POSER_MOD, "Ajouter le mod à Claude Code"),
        Some(Statut::AncienneVersion) => ajouter(MF_STRING, CMD_POSER_MOD, "Mettre à jour le mod de Claude Code"),
        Some(Statut::Illisible) => ajouter(MF_STRING, CMD_POSER_MOD, "Réparer le mod de Claude Code"),
        Some(Statut::Pose) => ajouter(MF_STRING, CMD_RETIRER_MOD, "Retirer le mod de Claude Code"),
    }
    ajouter(MF_SEPARATOR, 0, "");
    let coche = |oui: bool| MF_STRING | if oui { MF_CHECKED } else { 0 };
    ajouter(coche(demarrage::actif()), CMD_DEMARRAGE, "Ouvrir au démarrage");
    if e.maj_possible {
        ajouter(coche(e.reglages.mises_a_jour), CMD_MAJ_AUTO, "Mises à jour automatiques");
        match &e.maj {
            _ if e.recherche_en_cours => ajouter(MF_STRING | MF_GRAYED, 0, "Recherche d'une mise à jour…"),
            Some(info) => ajouter(MF_STRING, CMD_MAJ, &format!("Installer la version {}", maj::version(info))),
            None => ajouter(MF_STRING, CMD_MAJ, "Rechercher une mise à jour"),
        }
    }
    ajouter(MF_SEPARATOR, 0, "");
    ajouter(MF_STRING | MF_GRAYED, 0, &format!("Akhet {VERSION}"));
    ajouter(MF_STRING, CMD_QUITTER, "Quitter");
    menu
}

fn executer(choix: usize) {
    match choix {
        CMD_5H | CMD_7J => {
            avec_etat(|e| {
                e.reglages.fenetre = if choix == CMD_5H { Cle::CinqHeures } else { Cle::SeptJours };
                e.reglages.enregistrer();
                rafraichir(e);
            });
        }
        CMD_POSER_MOD => {
            avec_etat(|e| poser_mod(e, true));
        }
        CMD_RETIRER_MOD => {
            avec_etat(|e| {
                e.statut_mod = None;
                sur_un_fil(e.fenetre, || NouvelleMod::Retire(mod_claude::retirer()));
            });
        }
        CMD_DEMARRAGE => demarrage::regler(!demarrage::actif()),
        CMD_MAJ_AUTO => {
            avec_etat(|e| {
                e.reglages.mises_a_jour = !e.reglages.mises_a_jour;
                e.reglages.enregistrer();
                if e.reglages.mises_a_jour {
                    chercher_maj(e);
                }
            });
        }
        CMD_MAJ => {
            avec_etat(|e| {
                e.recherche_demandee = true;
                chercher_maj(e);
            });
        }
        CMD_QUITTER => {
            avec_etat(quitter);
        }
        _ => {
            avec_etat(|e| {
                if choisir_apparence(choix, &mut e.reglages) {
                    e.reglages.enregistrer();
                    rafraichir(e);
                }
            });
        }
    }
}

fn quitter(e: &mut Etat) {
    unsafe {
        KillTimer(e.fenetre, MIN_CYCLE);
        KillTimer(e.fenetre, MIN_MAJ);
        Shell_NotifyIconW(NIM_DELETE, &donnees_icone(e));
        PostQuitMessage(0);
    }
}

/// Menus sombres quand Windows est en mode sombre. Fonctions non documentées
/// d'uxtheme (numéros 135 et 136), employées par de nombreux logiciels ; si
/// elles manquent, le menu reste simplement clair.
fn menus_sombres() {
    unsafe {
        let module = LoadLibraryW(wide("uxtheme.dll").as_ptr());
        if module.is_null() {
            return;
        }
        type SetPreferredAppMode = unsafe extern "system" fn(i32) -> i32;
        type FlushMenuThemes = unsafe extern "system" fn();
        if let Some(f) = GetProcAddress(module, 135 as *const u8) {
            let f: SetPreferredAppMode = std::mem::transmute(f);
            f(1); // AllowDark : suit le thème de Windows.
        }
        if let Some(f) = GetProcAddress(module, 136 as *const u8) {
            let f: FlushMenuThemes = std::mem::transmute(f);
            f();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMenuItemCount, GetMenuItemID, GetMenuState, MF_BYPOSITION};

    /// Chaque ligne du sous-menu « Apparence » règle ce qu'elle annonce, et
    /// elle seule est cochée ensuite.
    #[test]
    fn le_menu_apparence_regle_ce_qu_il_annonce() {
        let coches = |r: &Reglages| unsafe {
            let menu = menu_apparence(r);
            let lignes: Vec<(usize, bool)> = (0..GetMenuItemCount(menu))
                .map(|i| (GetMenuItemID(menu, i) as usize, GetMenuState(menu, i as u32, MF_BYPOSITION) & MF_CHECKED != 0))
                .collect();
            DestroyMenu(menu);
            lignes
        };
        let mut r = Reglages::default();
        let choix: Vec<usize> = coches(&r).into_iter().map(|(id, _)| id).filter(|id| *id != 0).collect();
        assert_eq!(choix.len(), Style::TOUS.len() + Teinte::TOUTES.len());
        for id in choix {
            assert!(choisir_apparence(id, &mut r));
            let actives: Vec<usize> = coches(&r).into_iter().filter(|(_, c)| *c).map(|(id, _)| id).collect();
            assert_eq!(actives.len(), 2);
            assert!(actives.contains(&id));
        }
        for autre in [0, CMD_5H, CMD_QUITTER, CMD_STYLE + Style::TOUS.len(), CMD_TEINTE + Teinte::TOUTES.len()] {
            assert!(!choisir_apparence(autre, &mut r));
        }
    }

    #[test]
    fn bulle_tient_dans_127_caracteres() {
        let courant = vec![
            (Ligne::Normale, "7 j : 94 % · reset dans 3h15".to_string()),
            (Ligne::Prevision, "→ 95 % au reset".to_string()),
        ];
        assert_eq!(assembler_bulle(&courant), "Claude\n7 j : 94 % · reset dans 3h15\n   → 95 % au reset");

        let charge = vec![
            (Ligne::Normale, "5 h : 46 % · reset dans 3h56".to_string()),
            (Ligne::Prevision, "→ limite atteinte à 20 h 05".to_string()),
            (Ligne::Normale, "7 j : 72 % · reset dans 2j3h".to_string()),
            (Ligne::Prevision, "→ limite atteinte aujourd'hui à 20 h 30".to_string()),
            (Ligne::Normale, "relevé il y a 12 min".to_string()),
        ];
        let t = assembler_bulle(&charge);
        assert!(t.chars().count() <= 127, "{t}");
        assert!(t.contains("→ limite aujourd'hui à 20 h 30"), "{t}");

        // 7 j seule, 8 h et semaine.
        let semaine = vec![
            (Ligne::Normale, "7 j : 61 % · reset dans 3j10h".to_string()),
            (Ligne::Prevision, "→ limite atteinte mercredi à 3 h 30".to_string()),
            (Ligne::Semaine, "semaine : limite atteinte mardi à 23 h".to_string()),
        ];
        assert_eq!(
            assembler_bulle(&semaine),
            "Claude\n7 j : 61 % · reset dans 3j10h\n   → limite atteinte mercredi à 3 h 30\n   semaine : limite atteinte mardi à 23 h"
        );

        // 5 h et 7 j avec les mots les plus longs : la semaine saute en dernier.
        let plein = vec![
            (Ligne::Normale, "5 h : 46 % · reset dans 3h56".to_string()),
            (Ligne::Prevision, "→ limite atteinte à 20 h 05".to_string()),
            (Ligne::Normale, "7 j : 72 % · reset dans 2j3h".to_string()),
            (Ligne::Prevision, "→ limite atteinte aujourd'hui à 20 h 30".to_string()),
            (Ligne::Semaine, "semaine : limite atteinte aujourd'hui à 18 h 30".to_string()),
        ];
        let t = assembler_bulle(&plein);
        assert!(t.chars().count() <= 127, "{t}");
        assert!(t.contains("→ limite aujourd'hui à 20 h 30"), "{t}");
    }
}
