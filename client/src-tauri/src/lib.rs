//! Nautilus per gli altri PC dell'ufficio.
//!
//! Una finestra sua (niente browser) che si collega al server Nautilus della rete locale:
//! - all'avvio una pagina locale (ui/) cerca i server in rete o accetta l'indirizzo scritto a mano;
//! - poi la finestra apre Nautilus dal server, con la sua interfaccia, sempre aggiornata col server;
//! - PDF, CSV, XML e backup finiscono nella cartella Download e si aprono col programma predefinito;
//! - i link verso altri siti si aprono nel browser di sistema, non dentro Nautilus.
//! Sicurezza: le pagine del server non hanno accesso ai comandi Rust (capabilities/default.json vale solo per
//! la pagina locale); il programma non salva password, solo l'ultimo server usato.

mod rete;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::webview::DownloadEvent;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

/// Server aperto in questo momento (origine), letto dai gestori di navigazione e download.
#[derive(Default)]
struct Corrente(Arc<Mutex<Option<url::Url>>>);

#[derive(Default, Serialize, Deserialize)]
struct Config {
    ultimo: Option<rete::Server>,
}

fn file_config(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("server.json"))
}

/// Seconda difesa oltre alle capabilities: i comandi rispondono solo alla pagina locale, mai a quelle del server.
fn solo_locale(w: &WebviewWindow) -> Result<(), String> {
    let u = w.url().map_err(|e| e.to_string())?;
    if u.scheme() == "tauri" || u.host_str() == Some("tauri.localhost") {
        Ok(())
    } else {
        Err("Comando non disponibile da questa pagina".into())
    }
}

#[tauri::command]
fn leggi_config(app: AppHandle, finestra: WebviewWindow) -> Result<Config, String> {
    solo_locale(&finestra)?;
    Ok(file_config(&app).and_then(|f| std::fs::read(f).ok()).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default())
}

fn salva_config(app: &AppHandle, c: &Config) {
    if let Some(f) = file_config(app) {
        if let Some(d) = f.parent() {
            let _ = std::fs::create_dir_all(d);
        }
        let _ = std::fs::write(f, serde_json::to_vec_pretty(c).unwrap_or_default());
    }
}

#[tauri::command]
async fn cerca_server(finestra: WebviewWindow) -> Result<Vec<rete::Server>, String> {
    solo_locale(&finestra)?;
    Ok(tauri::async_runtime::spawn_blocking(|| rete::cerca(Duration::from_millis(1800))).await.unwrap_or_default())
}

#[tauri::command]
async fn verifica_server(finestra: WebviewWindow, indirizzo: String) -> Result<rete::Server, String> {
    solo_locale(&finestra)?;
    tauri::async_runtime::spawn_blocking(move || rete::verifica(&indirizzo)).await.map_err(|e| e.to_string())?
}

/// Apre Nautilus dal server (già verificato dalla pagina locale) e lo ricorda per il prossimo avvio.
#[tauri::command]
fn apri_server(app: AppHandle, finestra: WebviewWindow, corrente: State<Corrente>, server: rete::Server) -> Result<(), String> {
    solo_locale(&finestra)?;
    let u = url::Url::parse(&rete::normalizza(&server.url)?).map_err(|e| e.to_string())?;
    *corrente.0.lock().unwrap() = Some(u.clone());
    salva_config(&app, &Config { ultimo: Some(server.clone()) });
    let titolo = if server.azienda.is_empty() { "Nautilus".to_string() } else { format!("Nautilus — {}", server.azienda) };
    let _ = finestra.set_title(&titolo);
    finestra.navigate(u).map_err(|e| e.to_string())
}

/// Torna alla pagina locale di scelta del server.
fn torna_alla_scelta(app: &AppHandle) {
    if let Some(f) = app.get_webview_window("principale") {
        *app.state::<Corrente>().0.lock().unwrap() = None;
        let _ = f.set_title("Nautilus");
        let base = app.state::<PaginaLocale>().0.clone();
        if let Ok(u) = base.join("index.html?scegli=1") {
            let _ = f.navigate(u);
        }
    }
}

/// Indirizzo della pagina locale (tauri://localhost su macOS e Linux, http://tauri.localhost su Windows).
struct PaginaLocale(url::Url);

fn stessa_origine(a: &url::Url, b: &url::Url) -> bool {
    a.scheme() == b.scheme() && a.host_str() == b.host_str() && a.port_or_known_default() == b.port_or_known_default()
}

/// Nome libero in Download: «fattura.pdf», poi «fattura (1).pdf»…
fn libero(cartella: PathBuf, nome: &str) -> PathBuf {
    let p = cartella.join(nome);
    if !p.exists() {
        return p;
    }
    let (base, est) = match nome.rsplit_once('.') {
        Some((b, e)) => (b.to_string(), format!(".{e}")),
        None => (nome.to_string(), String::new()),
    };
    (1..1000).map(|i| cartella.join(format!("{base} ({i}){est}"))).find(|p| !p.exists()).unwrap_or(p)
}

fn menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let cambia = MenuItem::with_id(app, "cambia", "Cambia server…", true, Some("CmdOrCtrl+Shift+S"))?;
    let ricarica = MenuItem::with_id(app, "ricarica", "Ricarica", true, Some("CmdOrCtrl+R"))?;
    let zoom_piu = MenuItem::with_id(app, "zoom_piu", "Ingrandisci", true, Some("CmdOrCtrl+="))?;
    let zoom_meno = MenuItem::with_id(app, "zoom_meno", "Riduci", true, Some("CmdOrCtrl+-"))?;
    let zoom_zero = MenuItem::with_id(app, "zoom_zero", "Dimensione normale", true, Some("CmdOrCtrl+0"))?;
    let esci = PredefinedMenuItem::quit(app, Some("Esci da Nautilus"))?;
    let nautilus = Submenu::with_items(app, "Nautilus", true, &[&cambia, &ricarica, &PredefinedMenuItem::separator(app)?, &esci])?;
    // Su macOS copia e incolla funzionano solo se c'è il menu Modifica.
    let modifica = Submenu::with_items(app, "Modifica", true, &[
        &PredefinedMenuItem::undo(app, Some("Annulla"))?,
        &PredefinedMenuItem::redo(app, Some("Ripeti"))?,
        &PredefinedMenuItem::separator(app)?,
        &PredefinedMenuItem::cut(app, Some("Taglia"))?,
        &PredefinedMenuItem::copy(app, Some("Copia"))?,
        &PredefinedMenuItem::paste(app, Some("Incolla"))?,
        &PredefinedMenuItem::select_all(app, Some("Seleziona tutto"))?,
    ])?;
    let vista = Submenu::with_items(app, "Vista", true, &[&zoom_piu, &zoom_meno, &zoom_zero, &PredefinedMenuItem::separator(app)?, &PredefinedMenuItem::fullscreen(app, Some("Schermo intero"))?])?;
    Menu::with_items(app, &[&nautilus, &modifica, &vista])
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let zoom = Arc::new(Mutex::new(1.0f64));
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .manage(Corrente::default())
        .invoke_handler(tauri::generate_handler![leggi_config, cerca_server, verifica_server, apri_server])
        .setup(|app| {
            let h = app.handle().clone();
            app.set_menu(menu(&h)?)?;
            let corrente = app.state::<Corrente>().0.clone();
            let per_download = h.clone();
            let finestra = WebviewWindowBuilder::new(app, "principale", WebviewUrl::App("index.html".into()))
                .title("Nautilus")
                .inner_size(1280.0, 820.0)
                .min_inner_size(900.0, 600.0)
                .on_navigation(move |dest| {
                    // Pagina locale e pagine del server restano qui; tutto il resto va nel browser di sistema.
                    let locale = matches!(dest.scheme(), "tauri") || dest.host_str() == Some("tauri.localhost");
                    let server = corrente.lock().unwrap().as_ref().is_some_and(|s| stessa_origine(s, dest));
                    if locale || server || dest.scheme() == "about" || dest.scheme() == "blob" || dest.scheme() == "data" {
                        return true;
                    }
                    if matches!(dest.scheme(), "http" | "https" | "mailto" | "tel") {
                        let _ = tauri_plugin_opener::open_url(dest.as_str(), None::<&str>);
                    }
                    false
                })
                .on_download(move |_webview, evento| {
                    match evento {
                        DownloadEvent::Requested { destination, .. } => {
                            let nome = destination.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "documento".into());
                            if let Ok(cartella) = per_download.path().download_dir() {
                                *destination = libero(cartella, &nome);
                            }
                        }
                        DownloadEvent::Finished { path: Some(p), success: true, .. } => {
                            let _ = tauri_plugin_opener::open_path(p.to_string_lossy().to_string(), None::<&str>);
                        }
                        _ => {}
                    }
                    true
                })
                .build()?;
            let locale = finestra.url()?;
            app.manage(PaginaLocale(locale));
            Ok(())
        })
        .on_menu_event(move |app, evento| {
            let Some(f) = app.get_webview_window("principale") else { return };
            match evento.id().as_ref() {
                "cambia" => torna_alla_scelta(app),
                "ricarica" => {
                    let _ = f.eval("location.reload()");
                }
                id @ ("zoom_piu" | "zoom_meno" | "zoom_zero") => {
                    let mut z = zoom.lock().unwrap();
                    *z = match id {
                        "zoom_piu" => (*z + 0.1).min(2.0),
                        "zoom_meno" => (*z - 0.1).max(0.6),
                        _ => 1.0,
                    };
                    let _ = f.set_zoom(*z);
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("Nautilus non è riuscito ad avviarsi");
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn origini() {
        let s = url::Url::parse("http://192.168.1.20:4780").unwrap();
        assert!(stessa_origine(&s, &url::Url::parse("http://192.168.1.20:4780/api/documenti/3/pdf").unwrap()));
        assert!(!stessa_origine(&s, &url::Url::parse("http://192.168.1.20:5001/").unwrap()));
        assert!(!stessa_origine(&s, &url::Url::parse("https://www.nyxa.it/admin").unwrap()));
    }

    #[test]
    fn nomi_dei_download() {
        let d = std::env::temp_dir().join(format!("nautilus-dl-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(libero(d.clone(), "fattura.pdf"), d.join("fattura.pdf"));
        std::fs::write(d.join("fattura.pdf"), b"x").unwrap();
        assert_eq!(libero(d.clone(), "fattura.pdf"), d.join("fattura (1).pdf"));
        let _ = std::fs::remove_dir_all(d);
    }
}
