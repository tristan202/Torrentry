// Det, som brugerfladen ikke selv kan: HTTP uden browserens begrænsninger
// (cookies, ugyldige certifikater), filer i %APPDATA% og adgangskoder i
// Windows' legitimationsadministrator. Resten af appen ligger i renderer/.
// På telefonen (mobile) findes kun kommandoerne; adgangskoder ligger i en fil.

use base64::{engine::general_purpose::STANDARD as B64, Engine};
use std::path::{Path, PathBuf};
use std::{collections::HashMap, fs, sync::Mutex, sync::OnceLock, time::Duration};
use tauri::{AppHandle, Manager};
#[cfg(desktop)]
use {
    std::sync::atomic::{AtomicBool, Ordering},
    tauri::menu::{Menu, MenuItem},
    tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    tauri::{Emitter, WindowEvent},
    tauri_plugin_window_state::StateFlags,
};

#[derive(serde::Serialize)]
struct HttpResp {
    status: u16,
    headers: HashMap<String, Vec<String>>,
    body: String, // base64
}

// To klienter, så forbindelser genbruges: [almindelig, ignorer certifikatfejl]
fn client(insecure: bool) -> &'static reqwest::Client {
    static C: OnceLock<[reqwest::Client; 2]> = OnceLock::new();
    let make = |bad| {
        reqwest::Client::builder()
            .danger_accept_invalid_certs(bad)
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(20))
            .build()
            .expect("HTTP-klient")
    };
    &C.get_or_init(|| [make(false), make(true)])[insecure as usize]
}

// Den inderste årsag er den nyttige, fx "Connection refused"
fn err_text(e: &dyn std::error::Error) -> String {
    let mut e = e;
    while let Some(s) = e.source() {
        e = s;
    }
    e.to_string()
}

#[tauri::command]
async fn http(
    url: String,
    method: String,
    headers: HashMap<String, String>,
    body: Option<String>,
    insecure: bool,
) -> Result<HttpResp, String> {
    let m = method.parse::<reqwest::Method>().map_err(|e| e.to_string())?;
    let mut req = client(insecure).request(m, &url);
    for (k, v) in headers {
        req = req.header(k, v);
    }
    if let Some(b) = body {
        req = req.body(B64.decode(b).map_err(|e| e.to_string())?);
    }
    let res = req.send().await.map_err(|e| err_text(&e))?;
    let status = res.status().as_u16();
    let mut h: HashMap<String, Vec<String>> = HashMap::new();
    for (k, v) in res.headers() {
        h.entry(k.as_str().to_owned()).or_default().push(String::from_utf8_lossy(v.as_bytes()).into_owned());
    }
    let bytes = res.bytes().await.map_err(|e| err_text(&e))?;
    Ok(HttpResp { status, headers: h, body: B64.encode(bytes) })
}

// Stier er relative til %APPDATA%, fx "Torrentry/servers.v3.json"
fn data_path(app: &AppHandle, rel: &str) -> Result<PathBuf, String> {
    if rel.split(['/', '\\']).any(|p| p == "..") || std::path::Path::new(rel).is_absolute() {
        return Err(format!("ugyldig sti: {rel}"));
    }
    // TORRENTRY_DATA flytter data et andet sted hen (bruges til test)
    let base = match std::env::var_os("TORRENTRY_DATA") {
        Some(d) => PathBuf::from(d),
        None => app.path().config_dir().map_err(|e| e.to_string())?,
    };
    Ok(base.join(rel))
}

#[tauri::command]
fn read_data(app: AppHandle, rel: String) -> Result<Option<String>, String> {
    Ok(fs::read_to_string(data_path(&app, &rel)?).ok())
}

#[tauri::command]
fn write_data(app: AppHandle, rel: String, text: String) -> Result<(), String> {
    write_file(&data_path(&app, &rel)?, &text)
}

fn write_file(p: &Path, text: &str) -> Result<(), String> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d).map_err(|e| e.to_string())?;
    }
    let tmp = p.with_extension("tmp");
    fs::write(&tmp, text).map_err(|e| e.to_string())?;
    fs::rename(&tmp, p).map_err(|e| e.to_string())
}

#[cfg(desktop)]
fn entry(id: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new("Torrentry", id).map_err(|e| e.to_string())
}

#[cfg(desktop)]
#[tauri::command]
fn secret_get(id: String) -> Option<String> {
    entry(&id).ok()?.get_password().ok()
}

// En tom adgangskode sletter den gemte
#[cfg(desktop)]
#[tauri::command]
fn secret_set(id: String, pass: String) -> Result<(), String> {
    let e = entry(&id)?;
    if pass.is_empty() {
        let _ = e.delete_credential();
        Ok(())
    } else {
        e.set_password(&pass).map_err(|e| e.to_string())
    }
}

// Telefonen har ingen legitimationsadministrator: adgangskoderne ligger i
// appens private mappe, som ikke må komme med i Android-backup
#[cfg(mobile)]
const SECRETS: &str = "Torrentry/secrets.json";

#[cfg(mobile)]
#[tauri::command]
fn secret_get(app: AppHandle, id: String) -> Option<String> {
    file_secret_get(&data_path(&app, SECRETS).ok()?, &id)
}

#[cfg(mobile)]
#[tauri::command]
fn secret_set(app: AppHandle, id: String, pass: String) -> Result<(), String> {
    file_secret_set(&data_path(&app, SECRETS)?, &id, &pass)
}

// {id: adgangskode}; en manglende fil er tom
#[cfg_attr(desktop, allow(dead_code))]
fn file_secret_get(path: &Path, id: &str) -> Option<String> {
    let m: HashMap<String, String> = serde_json::from_str(&fs::read_to_string(path).ok()?).ok()?;
    m.get(id).cloned()
}

// En tom adgangskode sletter nøglen. En ulæselig fil overskrives ikke, så de andre koder ikke går tabt.
#[cfg_attr(desktop, allow(dead_code))]
fn file_secret_set(path: &Path, id: &str, pass: &str) -> Result<(), String> {
    let mut m: HashMap<String, String> = match fs::read_to_string(path) {
        Ok(t) => serde_json::from_str(&t).map_err(|e| e.to_string())?,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => HashMap::new(),
        Err(e) => return Err(e.to_string()),
    };
    if pass.is_empty() {
        m.remove(id);
    } else {
        m.insert(id.to_owned(), pass.to_owned());
    }
    write_file(path, &serde_json::to_string(&m).map_err(|e| e.to_string())?)
}

// Adgangskoder fra Electron-versionen (2.x): safeStorage krypterer med
// AES-256-GCM ("v10" + nonce + data), og nøglen ligger DPAPI-beskyttet i
// "Local State" i samme mappe. Giver null for dem, der ikke kan læses.
#[cfg(desktop)]
#[tauri::command]
fn electron_decrypt(app: AppHandle, blobs: Vec<String>) -> Result<Vec<Option<String>>, String> {
    let dir = data_path(&app, "Torrentry")?;
    let key = electron_key(&dir);
    Ok(blobs.iter().map(|b| decrypt_blob(key.as_deref(), b)).collect())
}

#[cfg(desktop)]
fn electron_key(dir: &std::path::Path) -> Option<Vec<u8>> {
    let ls: serde_json::Value = serde_json::from_str(&fs::read_to_string(dir.join("Local State")).ok()?).ok()?;
    let enc = B64.decode(ls["os_crypt"]["encrypted_key"].as_str()?).ok()?;
    dpapi_unprotect(enc.strip_prefix(b"DPAPI")?)
}

#[cfg(desktop)]
fn decrypt_blob(key: Option<&[u8]>, b64: &str) -> Option<String> {
    use aes_gcm::{aead::Aead, Aes256Gcm, KeyInit, Nonce};
    let raw = B64.decode(b64).ok()?;
    let Some(rest) = raw.strip_prefix(b"v10") else {
        // ældre format: ren DPAPI
        return String::from_utf8(dpapi_unprotect(&raw)?).ok();
    };
    if rest.len() < 12 + 16 {
        return None;
    }
    let (nonce, ct) = rest.split_at(12);
    let c = Aes256Gcm::new_from_slice(key?).ok()?;
    String::from_utf8(c.decrypt(Nonce::from_slice(nonce), ct).ok()?).ok()
}

#[cfg(windows)]
fn dpapi_unprotect(data: &[u8]) -> Option<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{CryptUnprotectData, CRYPT_INTEGER_BLOB};
    unsafe {
        let inp = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB { cbData: 0, pbData: std::ptr::null_mut() };
        if CryptUnprotectData(&inp, std::ptr::null_mut(), std::ptr::null(), std::ptr::null(), std::ptr::null(), 0, &mut out) == 0 {
            return None;
        }
        let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        LocalFree(out.pbData as _);
        Some(v)
    }
}

#[cfg(all(desktop, not(windows)))]
fn dpapi_unprotect(_: &[u8]) -> Option<Vec<u8>> {
    None
}

// Magnet-links og .torrent-filer, som Windows starter Torrentry med (browseren
// eller Stifinder). De samles her, indtil brugerfladen henter dem.
#[derive(Default, serde::Serialize)]
struct Opened {
    magnets: Vec<String>,
    files: Vec<OpenedFile>,
}
#[derive(serde::Serialize)]
struct OpenedFile {
    name: String,
    data: String, // base64
}
struct Pending(Mutex<Opened>);

#[cfg(desktop)]
fn collect(app: &AppHandle, args: &[String]) {
    let pending = app.state::<Pending>();
    let mut o = pending.0.lock().unwrap();
    for a in args.iter().skip(1) {
        let lower = a.to_lowercase();
        if lower.starts_with("magnet:") {
            o.magnets.push(a.clone());
        } else if lower.ends_with(".torrent") {
            if let Ok(b) = fs::read(a) {
                let name = std::path::Path::new(a).file_name().map_or(a.clone(), |n| n.to_string_lossy().into_owned());
                o.files.push(OpenedFile { name, data: B64.encode(b) });
            }
        }
    }
}

#[cfg(desktop)]
#[tauri::command]
fn take_opened(state: tauri::State<Pending>) -> Opened {
    std::mem::take(&mut *state.0.lock().unwrap())
}

// På telefonen lægger MainActivity delte links/filer i <cache>/opened
#[cfg(mobile)]
#[tauri::command]
fn take_opened(app: AppHandle, state: tauri::State<Pending>) -> Opened {
    let mut o = std::mem::take(&mut *state.0.lock().unwrap());
    if let Ok(d) = app.path().app_cache_dir() {
        let more = drain_opened(&d.join("opened"));
        o.magnets.extend(more.magnets);
        o.files.extend(more.files);
    }
    o
}

// .torrent bliver til filer, .magnet til links (filens tekst); de læste slettes
#[cfg_attr(desktop, allow(dead_code))]
fn drain_opened(dir: &Path) -> Opened {
    let mut o = Opened::default();
    let Ok(rd) = fs::read_dir(dir) else { return o };
    for p in rd.flatten().map(|e| e.path()) {
        match p.extension().and_then(|x| x.to_str()) {
            Some("torrent") => match fs::read(&p) {
                Ok(b) => {
                    let name = p.file_name().unwrap_or_default().to_string_lossy().into_owned();
                    o.files.push(OpenedFile { name, data: B64.encode(b) })
                }
                Err(_) => continue,
            },
            Some("magnet") => match fs::read_to_string(&p) {
                Ok(t) => o.magnets.push(t.trim().to_owned()),
                Err(_) => continue,
            },
            _ => continue,
        }
        let _ = fs::remove_file(&p);
    }
    o
}

// Opdatering af Android-udgaven: APK'en hentes til <cache>/update/update.apk, som
// MainActivity giver videre til Androids installer. Kun udgivelser fra Torrentrys GitHub.
#[cfg(mobile)]
const UPDATE_PREFIX: &str = "https://github.com/tristan202/Torrentry/releases/download/android-v";

#[cfg(mobile)]
#[derive(Clone, serde::Serialize)]
struct Progress {
    done: u64,
    total: u64,
}

#[cfg(mobile)]
#[tauri::command]
async fn download_update(app: AppHandle, url: String) -> Result<(), String> {
    use std::io::Write;
    use tauri::Emitter;
    if !url.starts_with(UPDATE_PREFIX) || url.contains("..") {
        return Err(format!("ugyldig adresse: {url}"));
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("update");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let part = dir.join("update.apk.part");
    // GitHub sender videre til sin fil-server; derfor en klient, der følger omdirigeringer
    let mut res = reqwest::Client::builder()
        .timeout(Duration::from_secs(600))
        .build()
        .map_err(|e| e.to_string())?
        .get(&url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| err_text(&e))?;
    let total = res.content_length().unwrap_or(0);
    let mut f = fs::File::create(&part).map_err(|e| e.to_string())?;
    let mut done = 0u64;
    while let Some(c) = res.chunk().await.map_err(|e| err_text(&e))? {
        f.write_all(&c).map_err(|e| e.to_string())?;
        done += c.len() as u64;
        let _ = app.emit("update-progress", Progress { done, total });
    }
    drop(f);
    if total > 0 && done != total {
        return Err("hentningen blev afbrudt".into());
    }
    fs::rename(&part, dir.join("update.apk")).map_err(|e| e.to_string())
}

#[cfg(desktop)]
fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

// Systembakken: ikonet vises kun, når "minimér" eller "luk" til bakken er slået til
#[cfg(desktop)]
struct Tray {
    minimize: AtomicBool,
    close: AtomicBool,
    show: MenuItem<tauri::Wry>,
    quit: MenuItem<tauri::Wry>,
}

#[cfg(desktop)]
#[tauri::command]
fn set_tray(app: AppHandle, minimize: bool, close: bool, show_label: String, quit_label: String) -> Result<(), String> {
    let t = app.state::<Tray>();
    t.minimize.store(minimize, Ordering::Relaxed);
    t.close.store(close, Ordering::Relaxed);
    let _ = t.show.set_text(show_label);
    let _ = t.quit.set_text(quit_label);
    if let Some(icon) = app.tray_by_id("main") {
        icon.set_visible(minimize || close).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let b = tauri::Builder::default()
        .manage(Pending(Mutex::new(Opened::default())))
        .plugin(tauri_plugin_notification::init());
    #[cfg(mobile)]
    let b = b.invoke_handler(tauri::generate_handler![http, read_data, write_data, secret_get, secret_set, take_opened, download_update]);
    #[cfg(desktop)]
    let b = b
        // Kun én instans – en ny start henter det kørende vindue frem og
        // giver dens magnet-links/filer videre
        .plugin(tauri_plugin_single_instance::init(|app, argv, _| {
            collect(app, &argv);
            let _ = app.emit("opened", ());
            show_main(app);
        }))
        // Synligheden gemmes ikke – ellers starter appen skjult, hvis den blev lukket fra bakken
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() & !StateFlags::VISIBLE).build())
        .setup(|app| {
            collect(app.handle(), &std::env::args().collect::<Vec<_>>());
            if let Some(w) = app.get_webview_window("main") {
                w.set_title(&format!("Torrentry {}", app.package_info().version))?;
                // Vinduet starter skjult og vises af theme.js; vises det ikke, gør vi det selv
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_secs(3));
                    if !w.is_visible().unwrap_or(true) && !w.is_minimized().unwrap_or(false) {
                        let _ = w.show();
                    }
                });
            }
            let show = MenuItem::with_id(app, "show", "Torrentry", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let icon = TrayIconBuilder::with_id("main")
                .icon(app.default_window_icon().cloned().ok_or("intet ikon")?)
                .tooltip("Torrentry")
                .menu(&Menu::with_items(app, &[&show, &quit])?)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "show" => show_main(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|t, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        show_main(t.app_handle());
                    }
                })
                .build(app)?;
            icon.set_visible(false)?;
            app.manage(Tray { minimize: AtomicBool::new(false), close: AtomicBool::new(false), show, quit });
            Ok(())
        })
        .on_window_event(|w, e| {
            let t = w.state::<Tray>();
            match e {
                WindowEvent::CloseRequested { api, .. } if t.close.load(Ordering::Relaxed) => {
                    api.prevent_close();
                    let _ = w.hide();
                }
                WindowEvent::Resized(_) if t.minimize.load(Ordering::Relaxed) && w.is_minimized().unwrap_or(false) => {
                    let _ = w.hide();
                }
                _ => {}
            }
        })
        .invoke_handler(tauri::generate_handler![http, read_data, write_data, secret_get, secret_set, electron_decrypt, take_opened, set_tray]);
    b.run(tauri::generate_context!()).expect("Torrentry kunne ikke starte");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("torrentry-test-{name}-{}", std::process::id()));
        let _ = fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn drain_reads_and_deletes() {
        let d = tmp("drain");
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("a.torrent"), [1u8, 2, 3]).unwrap();
        fs::write(d.join("x.magnet"), "magnet:?xt=urn:btih:abc").unwrap();
        fs::write(d.join("skip.txt"), "x").unwrap();
        let o = drain_opened(&d);
        assert_eq!(o.files[0].name, "a.torrent");
        assert_eq!(B64.decode(&o.files[0].data).unwrap(), [1, 2, 3]);
        assert_eq!(o.magnets, ["magnet:?xt=urn:btih:abc"]);
        assert!(!d.join("a.torrent").exists());
        assert!(!d.join("x.magnet").exists());
        assert!(d.join("skip.txt").exists());
        let _ = fs::remove_dir_all(&d);
    }

    #[test]
    fn drain_missing_dir_is_empty() {
        let o = drain_opened(&tmp("missing"));
        assert!(o.files.is_empty() && o.magnets.is_empty());
    }

    #[test]
    fn file_secret_roundtrip() {
        let d = tmp("secret");
        let p = d.join("secrets.json");
        assert_eq!(file_secret_get(&p, "s1"), None);
        file_secret_set(&p, "s1", "p").unwrap();
        assert_eq!(file_secret_get(&p, "s1").as_deref(), Some("p"));
        file_secret_set(&p, "s1", "").unwrap();
        assert_eq!(file_secret_get(&p, "s1"), None);
        let _ = fs::remove_dir_all(&d);
    }
}
