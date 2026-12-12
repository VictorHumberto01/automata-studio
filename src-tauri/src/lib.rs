// The native side of the app on Tauri. It offers what electron/main.js does, so the interface is the same:
// src/lib/tauri.ts turns these commands into the API the pages already use.
// On Android there is one window, no menu bar and no file dialogs: what only a desktop has is marked `desktop`.
#![cfg_attr(mobile, allow(unused_imports, dead_code))]

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::{
    collections::BTreeMap,
    path::{Path, PathBuf},
    sync::{Mutex, MutexGuard},
};
use tauri::{
    async_runtime, AppHandle, Emitter, Manager, RunEvent, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
    WindowEvent,
};

const NAME: &str = "Automata Studio";

/// What a window shows
#[derive(Default)]
struct Session {
    jflap: bool,
    docs: Vec<Value>,
    menus: Vec<Value>,
}

#[derive(Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct Settings {
    mode: String,
    accent: String,
    light_only: bool,
    jflap: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Settings { mode: "system".into(), accent: "violet".into(), light_only: false, jflap: false }
    }
}

impl Settings {
    /// Some themes only exist in light
    fn theme(&self) -> Option<Theme> {
        match (self.light_only, self.mode.as_str()) {
            (true, _) | (_, "light") => Some(Theme::Light),
            (_, "dark") => Some(Theme::Dark),
            _ => None,
        }
    }
}

#[derive(Default)]
struct Inner {
    /// By window label
    sessions: BTreeMap<String, Session>,
    settings: Settings,
    windows: u32,
    untitled: u32,
    /// Windows are being replaced: closing them has no side effects
    switching: bool,
}

#[derive(Default)]
struct State(Mutex<Inner>);

fn state(app: &AppHandle) -> MutexGuard<'_, Inner> {
    app.state::<State>().inner().0.lock().unwrap_or_else(|e| e.into_inner())
}

fn text(e: impl ToString) -> String {
    e.to_string()
}

// ── Settings ─────────────────────────────────────────────────────

fn settings_file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("settings.json"))
}

fn load_settings(app: &AppHandle) -> Settings {
    let mut s: Settings = settings_file(app)
        .and_then(|f| std::fs::read(f).ok())
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default();
    s.jflap &= s.accent == "jflap";
    s
}

fn save_settings(app: &AppHandle) {
    let Some(file) = settings_file(app) else { return };
    let Ok(data) = serde_json::to_vec(&state(app).settings) else { return };
    if let Some(dir) = file.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(file, data);
}

// ── Windows ──────────────────────────────────────────────────────

fn focused(app: &AppHandle) -> Option<WebviewWindow> {
    app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false))
}

fn create_window(app: &AppHandle, jflap: bool, docs: Vec<Value>) -> tauri::Result<()> {
    let start = docs.is_empty();
    // Cascade document windows, as a desktop would
    #[cfg(desktop)]
    let from = focused(app)
        .filter(|w| jflap && !start && state(app).sessions.get(w.label()).is_some_and(|s| !s.docs.is_empty()))
        .and_then(|w| Some(w.outer_position().ok()?.to_logical::<f64>(w.scale_factor().ok()?)));
    #[cfg(mobile)]
    let from: Option<()> = None;
    let label = {
        let mut s = state(app);
        s.windows += 1;
        let label = format!("w{}", s.windows);
        s.sessions.insert(label.clone(), Session { jflap, docs, menus: vec![] });
        label
    };
    let b = WebviewWindowBuilder::new(app, &label, WebviewUrl::default());
    let b = if smoke::on() { b.initialization_script(smoke::SCRIPT) } else { b };
    // The Android test of mouse and keyboard (see .github/android-smoke.sh)
    let b = if std::env::var("AUTOMATA_TEST").as_deref() == Ok("input") { b.initialization_script(smoke::INPUT) } else { b };
    #[cfg(desktop)]
    let b = shape(b, jflap, start, from);
    #[cfg(mobile)]
    let _ = (start, from);
    if let Err(e) = b.build() {
        state(app).sessions.remove(&label);
        return Err(e);
    }
    Ok(())
}


/// Size and frame of a desktop window: square ones for JFLAP mode
#[cfg(desktop)]
fn shape<'a>(
    b: WebviewWindowBuilder<'a, tauri::Wry, AppHandle>,
    jflap: bool,
    start: bool,
    from: Option<tauri::LogicalPosition<f64>>,
) -> WebviewWindowBuilder<'a, tauri::Wry, AppHandle> {
    let b = b.title(NAME).on_document_title_changed(|w, title| {
        let _ = w.set_title(&title);
    });
    let b = match from {
        Some(p) => b.position(p.x + 24.0, p.y + 24.0),
        None => b.center(),
    };
    if !jflap {
        let b = b.inner_size(1440.0, 900.0).min_inner_size(960.0, 600.0);
        // On macOS the system's buttons sit over the app's bar; elsewhere the app draws them
        #[cfg(target_os = "macos")]
        let b = b
            .title_bar_style(tauri::TitleBarStyle::Overlay)
            .hidden_title(true)
            .traffic_light_position(tauri::LogicalPosition::new(14.0, 22.0));
        #[cfg(not(target_os = "macos"))]
        let b = b.decorations(false);
        b
    } else {
        // Square windows whose frame the page draws; a small one to start, one per document
        let b = b.decorations(false);
        if start {
            b.inner_size(273.0, 353.0).resizable(false).maximizable(false)
        } else {
            b.inner_size(800.0, 600.0).min_inner_size(420.0, 300.0)
        }
    }
}

fn open_first(app: &AppHandle) {
    let jflap = state(app).settings.jflap;
    if let Err(e) = create_window(app, jflap, vec![]) {
        eprintln!("could not open a window: {e}");
    }
}

fn on_window_event(window: &tauri::Window, event: &WindowEvent) {
    let app = window.app_handle();
    match event {
        WindowEvent::Focused(true) => refresh_menu(app),
        WindowEvent::Destroyed => {
            let (closed, last) = {
                let mut s = state(app);
                let closed = s.sessions.remove(window.label());
                (closed, s.sessions.is_empty() && !s.switching)
            };
            let Some(closed) = closed.filter(|c| c.jflap && last) else { return };
            // Closing the last document brings JFLAP's start window back; closing that one quits
            let app = app.clone();
            if closed.docs.is_empty() {
                app.exit(0);
            } else {
                async_runtime::spawn(async move { open_first(&app) });
            }
        }
        _ => {}
    }
}

#[tauri::command]
fn session_take(app: AppHandle, window: WebviewWindow) -> Value {
    match state(&app).sessions.get(window.label()) {
        Some(s) => json!({ "jflap": s.jflap, "docs": s.docs }),
        None => json!({ "jflap": false, "docs": [] }),
    }
}

#[tauri::command]
fn session_put(app: AppHandle, window: WebviewWindow, docs: Vec<Value>) {
    if let Some(s) = state(&app).sessions.get_mut(window.label()) {
        s.docs = docs;
    }
}

#[tauri::command]
fn session_others(app: AppHandle, window: WebviewWindow) -> Vec<Value> {
    let s = state(&app);
    s.sessions.iter().filter(|(l, _)| *l != window.label()).flat_map(|(_, s)| s.docs.clone()).collect()
}

/// Turns JFLAP mode on or off, replacing every window. (async: opening windows would block the main thread)
#[tauri::command]
async fn jflap_set(app: AppHandle, window: WebviewWindow, on: bool, docs: Vec<Value>) -> Result<(), String> {
    let (all, old) = {
        let mut s = state(&app);
        if let Some(own) = s.sessions.get_mut(window.label()) {
            own.docs = docs;
        }
        s.settings.jflap = on;
        s.switching = true;
        let all: Vec<Value> = s.sessions.values().flat_map(|s| s.docs.clone()).collect();
        (all, s.sessions.keys().cloned().collect::<Vec<_>>())
    };
    save_settings(&app);
    let made = if on && !all.is_empty() {
        all.into_iter().try_for_each(|d| create_window(&app, true, vec![d]))
    } else {
        create_window(&app, on, all)
    };
    // Keep the old windows, and what is in them, if the new ones failed
    if made.is_ok() {
        for w in old.iter().filter_map(|l| app.get_webview_window(l)) {
            let _ = w.destroy();
        }
        let mut s = state(&app);
        for l in &old {
            s.sessions.remove(l);
        }
    }
    state(&app).switching = false;
    made.map_err(text)
}

/// Opens a JFLAP window for a document, or the start window
#[tauri::command]
async fn jflap_open(app: AppHandle, doc: Option<Value>) -> Result<(), String> {
    let starts: Vec<WebviewWindow> = {
        let s = state(&app);
        let empty: Vec<&String> = s.sessions.iter().filter(|(_, s)| s.docs.is_empty()).map(|(l, _)| l).collect();
        empty.into_iter().filter_map(|l| app.get_webview_window(l)).collect()
    };
    let Some(mut doc) = doc else {
        return match starts.first() {
            Some(w) => w.set_focus(),
            None => create_window(&app, true, vec![]),
        }
        .map_err(text);
    };
    if doc["title"].as_str().unwrap_or("").is_empty() {
        let mut s = state(&app);
        s.untitled += 1;
        doc["title"] = json!(format!("untitled{}", s.untitled));
    }
    create_window(&app, true, vec![doc]).map_err(text)?;
    for w in starts {
        let _ = w.destroy();
    }
    Ok(())
}

#[tauri::command]
fn window_control(app: AppHandle, window: WebviewWindow, action: &str) -> Result<(), String> {
    match action {
        #[cfg(desktop)]
        "minimize" => window.minimize(),
        #[cfg(desktop)]
        "maximize" if window.is_maximized().unwrap_or(false) => window.unmaximize(),
        #[cfg(desktop)]
        "maximize" => window.maximize(),
        "close" => window.destroy(),
        #[cfg(desktop)]
        "print" => window.print(),
        "quit" => {
            app.exit(0);
            Ok(())
        }
        _ => Ok(()),
    }
    .map_err(text)
}

// ── Appearance ───────────────────────────────────────────────────

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Appearance {
    mode: String,
    accent: String,
    light_only: bool,
}

/// Returns whether the native theme is now dark
#[tauri::command]
async fn theme_set(app: AppHandle, window: WebviewWindow, opts: Appearance) -> bool {
    let theme = {
        let mut s = state(&app);
        s.settings.mode = opts.mode;
        s.settings.accent = opts.accent;
        s.settings.light_only = opts.light_only;
        s.settings.theme()
    };
    #[cfg(desktop)]
    app.set_theme(theme);
    save_settings(&app);
    match theme {
        Some(t) => t == Theme::Dark,
        None => {
            // Give the system a moment to report its own theme again
            std::thread::sleep(std::time::Duration::from_millis(60));
            matches!(window.theme(), Ok(Theme::Dark))
        }
    }
}

// ── Files ────────────────────────────────────────────────────────

#[derive(Deserialize)]
struct Filter {
    name: String,
    extensions: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Save {
    file_path: Option<PathBuf>,
    default_name: Option<String>,
    content: String,
    encoding: Option<String>,
    #[serde(default)]
    filters: Vec<Filter>,
}

/// Shows a file dialog (they must start in the main thread) and waits for the answer
#[cfg(desktop)]
async fn ask(app: &AppHandle, filters: Vec<Filter>, save_as: Option<String>) -> Option<PathBuf> {
    let (tx, mut rx) = async_runtime::channel(1);
    app.run_on_main_thread(move || {
        let mut d = rfd::AsyncFileDialog::new();
        for f in &filters {
            d = d.add_filter(&f.name, &f.extensions);
        }
        use std::{future::Future, pin::Pin};
        let file: Pin<Box<dyn Future<Output = Option<rfd::FileHandle>> + Send>> = match save_as {
            Some(name) => Box::pin(d.set_file_name(name).save_file()),
            None => Box::pin(d.pick_file()),
        };
        async_runtime::spawn(async move {
            let _ = tx.send(file.await.map(|f| f.path().to_path_buf())).await;
        });
    })
    .ok()?;
    rx.recv().await.flatten()
}

fn file_name(p: &Path) -> String {
    p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default()
}

#[tauri::command]
async fn file_open(app: AppHandle) -> Result<Option<Value>, String> {
    let filter = |name: &str, ext: &[&str]| Filter { name: name.into(), extensions: ext.iter().map(|e| e.to_string()).collect() };
    let filters = vec![filter("Autômatos", &["automata", "jff", "json"]), filter("Todos os arquivos", &["*"])];
    let Some(path) = ask(&app, filters, None).await else { return Ok(None) };
    let content = std::fs::read_to_string(&path).map_err(text)?;
    Ok(Some(json!({ "filePath": path, "name": file_name(&path), "content": content })))
}

#[tauri::command]
async fn file_save(app: AppHandle, opts: Save) -> Result<Option<Value>, String> {
    let path = match opts.file_path {
        Some(p) => p,
        None => match ask(&app, opts.filters, Some(opts.default_name.unwrap_or_default())).await {
            Some(p) => p,
            None => return Ok(None),
        },
    };
    let bytes = match opts.encoding.as_deref() {
        Some("base64") => base64::engine::general_purpose::STANDARD.decode(&opts.content).map_err(text)?,
        _ => opts.content.into_bytes(),
    };
    std::fs::write(&path, bytes).map_err(text)?;
    Ok(Some(json!({ "filePath": path, "name": file_name(&path) })))
}

#[tauri::command]
fn url_open(url: &str) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("only https links can be opened".into());
    }
    #[cfg(desktop)]
    return open::that_detached(url).map_err(text);
    #[cfg(mobile)]
    Err("links can't be opened here yet".into())
}

/// Android has no file dialogs: the documents are kept by the page instead
#[cfg(mobile)]
async fn ask(_app: &AppHandle, _filters: Vec<Filter>, _save_as: Option<String>) -> Option<PathBuf> {
    None
}

// ── macOS menu bar: the menus of the focused window (the page sends them, see src/lib/menu.ts) ──

#[tauri::command]
fn menus_set(app: AppHandle, window: WebviewWindow, menus: Vec<Value>) {
    if let Some(s) = state(&app).sessions.get_mut(window.label()) {
        s.menus = menus;
    }
    if window.is_focused().unwrap_or(false) || focused(&app).is_none() {
        refresh_menu(&app);
    }
}

#[cfg(not(target_os = "macos"))]
fn refresh_menu(_app: &AppHandle) {}

#[cfg(target_os = "macos")]
fn refresh_menu(app: &AppHandle) {
    let app2 = app.clone();
    let _ = app.run_on_main_thread(move || {
        if let Err(e) = mac::build(&app2) {
            eprintln!("could not build the menu: {e}");
        }
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use tauri::{
        menu::{AboutMetadataBuilder, CheckMenuItem, Menu, MenuItem, PredefinedMenuItem as Native, Submenu},
        Wry,
    };

    const CREDITS: &str = "Editor e simulador de autômatos finitos, autômatos de pilha e máquinas de Turing, para estudar Teoria da Computação.\n\n\
        O tema e o modo JFLAP são um tributo ao JFLAP 7.1, de Susan H. Rodger e alunos da Duke University, sem vínculo com os autores.\n\n\
        github.com/VictorHumberto01/automata-studio";

    pub fn build(app: &AppHandle) -> tauri::Result<()> {
        let window = focused(app).or_else(|| app.webview_windows().into_values().next());
        let (menus, jflap) = {
            let s = state(app);
            match window.and_then(|w| s.sessions.get(w.label())) {
                Some(s) => (s.menus.clone(), s.jflap),
                None => (vec![], false),
            }
        };
        let about = AboutMetadataBuilder::new()
            .name(Some(NAME))
            .version(Some(app.package_info().version.to_string()))
            .credits(Some(CREDITS))
            .copyright(Some("Feito por VictorHumberto01 · Software livre (GPL-2.0)"))
            .build();
        let line = || Native::separator(app);
        let menu = Menu::with_items(
            app,
            &[&Submenu::with_items(
                app,
                NAME,
                true,
                &[
                    &Native::about(app, Some(&format!("Sobre o {NAME}")), Some(about))?,
                    &line()?,
                    &Native::services(app, Some("Serviços"))?,
                    &line()?,
                    &Native::hide(app, Some(&format!("Ocultar {NAME}")))?,
                    &Native::hide_others(app, Some("Ocultar Outros"))?,
                    &Native::show_all(app, Some("Mostrar Tudo"))?,
                    &line()?,
                    &Native::quit(app, Some(&format!("Encerrar {NAME}")))?,
                ],
            )?],
        )?;
        for m in &menus {
            let sub = Submenu::new(app, m["label"].as_str().unwrap_or(""), true)?;
            fill(app, &sub, m["submenu"].as_array().unwrap_or(&vec![]))?;
            menu.append(&sub)?;
        }
        // JFLAP's own shortcuts clash with the ones in this menu
        if !jflap {
            menu.append(&Submenu::with_items(
                app,
                "Janela",
                true,
                &[&Native::minimize(app, Some("Minimizar"))?, &Native::maximize(app, Some("Zoom"))?],
            )?)?;
        }
        app.set_menu(menu)?;
        Ok(())
    }

    fn fill(app: &AppHandle, to: &Submenu<Wry>, items: &[Value]) -> tauri::Result<()> {
        for it in items {
            let label = it["label"].as_str().unwrap_or("");
            let enabled = it["enabled"].as_bool().unwrap_or(true);
            let accel = it["accelerator"].as_str();
            let id = it["id"].as_str().unwrap_or("");
            if it["type"] == "separator" {
                to.append(&Native::separator(app)?)?;
            } else if let Some(role) = it["role"].as_str() {
                let item = match role {
                    "cut" => Native::cut(app, Some(label))?,
                    "copy" => Native::copy(app, Some(label))?,
                    "paste" => Native::paste(app, Some(label))?,
                    "selectAll" => Native::select_all(app, Some(label))?,
                    "togglefullscreen" => Native::fullscreen(app, Some(label))?,
                    _ => continue,
                };
                to.append(&item)?;
            } else if let Some(children) = it["submenu"].as_array() {
                let sub = Submenu::new(app, label, enabled)?;
                fill(app, &sub, children)?;
                to.append(&sub)?;
            } else if let Some(checked) = it["checked"].as_bool() {
                to.append(&CheckMenuItem::with_id(app, id, label, enabled, checked, accel)?)?;
            } else {
                to.append(&MenuItem::with_id(app, id, label, enabled, accel)?)?;
            }
        }
        Ok(())
    }
}

/// New versions, from the releases on GitHub (see release.yml for what they publish). Android gets them from a store.
#[cfg(desktop)]
mod update {
    use super::*;
    use std::sync::atomic::{AtomicBool, Ordering};
    use tauri_plugin_updater::{Update, UpdaterExt};

    static ASKED: AtomicBool = AtomicBool::new(false);

    #[derive(Default)]
    pub struct Pending(Mutex<Option<Update>>);

    /// The version there is to update to. Unless `again`, only the first call of the run asks.
    #[tauri::command]
    pub async fn update_check(app: AppHandle, again: bool) -> Result<Option<String>, String> {
        let test = std::env::var("AUTOMATA_UPDATE_URL").ok();
        if smoke::on() || (cfg!(debug_assertions) && test.is_none()) || (!again && ASKED.swap(true, Ordering::SeqCst)) {
            return Ok(None);
        }
        let mut b = app.updater_builder();
        if let Some(url) = test {
            b = b.endpoints(vec![url.parse().map_err(text)?]).map_err(text)?;
        }
        let found = b.build().map_err(text)?.check().await.map_err(text)?;
        let version = found.as_ref().map(|u| u.version.clone());
        *app.state::<Pending>().0.lock().unwrap_or_else(|e| e.into_inner()) = found;
        Ok(version)
    }

    #[tauri::command]
    pub async fn update_install(app: AppHandle) -> Result<(), String> {
        let found = app.state::<Pending>().0.lock().unwrap_or_else(|e| e.into_inner()).take();
        let update = found.ok_or("no update was found first")?;
        update.download_and_install(|_, _| {}, || {}).await.map_err(text)?;
        app.restart()
    }
}

/// The packaged app testing itself, see smoke.js
mod smoke {
    use super::*;

    pub const SCRIPT: &str = include_str!("smoke.js");
    pub const INPUT: &str = include_str!("input-test.js");

    pub fn on() -> bool {
        std::env::var_os("AUTOMATA_SMOKE").is_some()
    }

    fn file() -> PathBuf {
        std::env::temp_dir().join(format!("automata-smoke-{}", std::process::id()))
    }

    /// Ends the test: with an error, or well
    fn end(error: Option<String>) -> ! {
        let _ = std::fs::remove_file(file());
        match error {
            Some(e) => {
                eprintln!("SMOKE FAILED: {e}");
                std::process::exit(1)
            }
            None => {
                println!("SMOKE OK");
                std::process::exit(0)
            }
        }
    }

    pub fn watch() {
        std::thread::spawn(|| {
            std::thread::sleep(std::time::Duration::from_secs(90));
            end(Some("it took too long".into()))
        });
    }

    #[tauri::command]
    pub fn smoke_file() -> PathBuf {
        file()
    }

    #[tauri::command]
    pub fn smoke_size() -> Option<u64> {
        std::fs::metadata(file()).ok().map(|m| m.len())
    }

    #[tauri::command]
    pub fn smoke_done(error: Option<String>) {
        if on() {
            end(error)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn settings(json: &str) -> Settings {
        serde_json::from_str(json).unwrap()
    }

    #[test]
    fn themes_that_are_only_light_ignore_the_mode() {
        for mode in ["system", "light", "dark"] {
            let s = settings(&format!(r#"{{"mode":"{mode}","accent":"jflap","lightOnly":true}}"#));
            assert_eq!(s.theme(), Some(Theme::Light));
        }
        assert_eq!(settings(r#"{"mode":"dark"}"#).theme(), Some(Theme::Dark));
        assert_eq!(settings(r#"{"mode":"system"}"#).theme(), None);
    }

    #[test]
    fn missing_or_unknown_settings_have_defaults() {
        let s = settings(r#"{"nonsense":1}"#);
        assert_eq!((s.mode.as_str(), s.accent.as_str(), s.jflap), ("system", "violet", false));
        assert_eq!(settings(r#"{"mode":"nonsense"}"#).theme(), None);
    }

    #[test]
    fn only_web_links_are_opened() {
        for url in ["file:///etc/passwd", "http://example.com", "/bin/sh", "javascript:1", ""] {
            assert!(url_open(url).is_err(), "{url}");
        }
    }

    #[test]
    fn what_the_page_sends_to_save_is_understood() {
        let s: Save = serde_json::from_str(r#"{"defaultName":"a.jff","content":"x","filters":[{"name":"JFLAP","extensions":["jff"]}]}"#).unwrap();
        assert_eq!((s.default_name.as_deref(), s.file_path.is_none(), s.filters[0].extensions.len()), (Some("a.jff"), true, 1));
        let s: Save = serde_json::from_str(r#"{"filePath":"/tmp/á.jff","content":"x"}"#).unwrap();
        assert_eq!(file_name(s.file_path.as_deref().unwrap()), "á.jff");
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(desktop)]
    let builder = builder.manage(update::Pending::default()).plugin(tauri_plugin_updater::Builder::new().build());
    let builder = builder
        .manage(State::default())
        .invoke_handler(tauri::generate_handler![
            session_take,
            session_put,
            session_others,
            jflap_set,
            jflap_open,
            window_control,
            theme_set,
            file_open,
            file_save,
            url_open,
            menus_set,
            smoke::smoke_file,
            smoke::smoke_size,
            smoke::smoke_done,
            #[cfg(desktop)]
            update::update_check,
            #[cfg(desktop)]
            update::update_install
        ])
        .on_window_event(on_window_event);
    #[cfg(desktop)]
    let builder = builder.on_menu_event(|app, event| {
        if let Some(w) = focused(app) {
            let _ = app.emit_to(w.label(), "menu", format!("item:{}", event.id().as_ref()));
        }
        // The system flips check marks by itself; show what the page last said instead
        refresh_menu(app);
    });
    let app = builder
        .setup(|app| {
            let app = app.handle();
            let settings = load_settings(app);
            #[cfg(desktop)]
            app.set_theme(settings.theme());
            state(app).settings = settings;
            if smoke::on() {
                smoke::watch();
                // Whatever this machine was left with
                state(app).settings = Settings::default();
            }
            open_first(app);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("could not start the app");

    app.run(|app, event| match event {
        // Without a code, it is because the last window closed
        RunEvent::ExitRequested { code: None, api, .. } if cfg!(target_os = "macos") || state(app).settings.jflap => {
            api.prevent_exit();
        }
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } if app.webview_windows().is_empty() => open_first(app),
        _ => {}
    });
}
