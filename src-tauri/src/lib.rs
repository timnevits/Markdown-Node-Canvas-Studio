pub mod backend_io;

use backend_io::{
    canonicalize_projection, ensure_mncanvas_extension, has_supported_mnc_extension, parse_and_canonicalize, read_mnc_file,
    write_backup_copy, write_mnc_file, ProjectionDocument,
};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs::{create_dir_all, OpenOptions};
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;
use tauri::menu::{MenuItemBuilder, PredefinedMenuItem};
use tauri::menu::{MenuBuilder, SubmenuBuilder};
use tauri::{Emitter, Manager};

#[derive(Serialize)]
struct ParseResponse {
    canonical: String,
    document: mnc_core::Document,
    graph: mnc_core::Graph,
}

#[derive(Serialize)]
struct FileOpenResponse {
    path: String,
    content: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct BootstrapStylePayload {
    name: String,
    props: BTreeMap<String, String>,
}

#[derive(Clone, Serialize, Deserialize)]
struct BootstrapRulePayload {
    tag: String,
    style: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct BodyEditorBootstrapPayload {
    node_id: String,
    title: String,
    body: String,
    node_bg: String,
    text_font: String,
    title_font: String,
    tags: Vec<String>,
    all_tags: Vec<String>,
    all_nodes: Vec<BootstrapNodePayload>,
    styles: Vec<BootstrapStylePayload>,
    rules: Vec<BootstrapRulePayload>,
    style_tag_previews: bool,
    show_multiple_emoji: bool,
}

#[derive(Clone, Serialize, Deserialize)]
struct BootstrapNodePayload {
    id: String,
    title: String,
}

fn body_editor_bootstrap_store() -> &'static Mutex<HashMap<String, BodyEditorBootstrapPayload>> {
    static STORE: OnceLock<Mutex<HashMap<String, BodyEditorBootstrapPayload>>> = OnceLock::new();
    STORE.get_or_init(|| Mutex::new(HashMap::new()))
}

#[tauri::command]
fn parse_mnc(input: String) -> Result<ParseResponse, String> {
    let (document, graph, canonical) = parse_and_canonicalize(&input)?;
    Ok(ParseResponse {
        canonical,
        document,
        graph,
    })
}

#[tauri::command]
fn canonicalize_projection_mnc(input: ProjectionDocument) -> Result<String, String> {
    canonicalize_projection(input)
}

#[tauri::command]
fn open_mnc_file() -> Result<Option<FileOpenResponse>, String> {
    let picked = rfd::FileDialog::new()
        .set_title("Open MNC File")
        .pick_file();

    let Some(path) = picked else {
        return Ok(None);
    };
    if !has_supported_mnc_extension(&path) {
        return Err("Only .mncanvas files can be opened".to_string());
    }

    write_backup_copy(&path)?;
    let content = read_mnc_file(&path)?;
    Ok(Some(FileOpenResponse {
        path: path.to_string_lossy().to_string(),
        content,
    }))
}

#[tauri::command]
fn save_mnc_file(
    default_name: String,
    content: String,
    current_path: Option<String>,
) -> Result<Option<String>, String> {
    let path = if let Some(existing) = current_path {
        ensure_mncanvas_extension(&PathBuf::from(existing))
    } else {
        let Some(chosen) = rfd::FileDialog::new()
            .add_filter("Markdown Node Canvas", &["mncanvas"])
            .set_title("Save MNC File")
            .set_file_name(&default_name)
            .save_file()
        else {
            return Ok(None);
        };
        ensure_mncanvas_extension(&chosen)
    };

    write_mnc_file(&path, &content)?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn choose_save_mnc_file(default_name: String) -> Result<Option<String>, String> {
    let Some(chosen) = rfd::FileDialog::new()
        .add_filter("Markdown Node Canvas", &["mncanvas"])
        .set_title("Choose MNC File Location")
        .set_file_name(&default_name)
        .save_file()
    else {
        return Ok(None);
    };
    let path = ensure_mncanvas_extension(&chosen);
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn save_as_mnc_file(default_name: String, content: String) -> Result<Option<String>, String> {
    let Some(chosen) = rfd::FileDialog::new()
        .add_filter("Markdown Node Canvas", &["mncanvas"])
        .set_title("Save MNC File As")
        .set_file_name(&default_name)
        .save_file()
    else {
        return Ok(None);
    };
    let path = ensure_mncanvas_extension(&chosen);
    write_mnc_file(&path, &content)?;
    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
fn open_body_editor_window(
    app: tauri::AppHandle,
    node_id: String,
    title: String,
    body: String,
    node_bg: String,
    text_font: String,
    title_font: String,
    tags: Vec<String>,
    all_tags: Vec<String>,
    all_nodes: Vec<BootstrapNodePayload>,
    styles: Vec<BootstrapStylePayload>,
    rules: Vec<BootstrapRulePayload>,
    style_tag_previews: bool,
    show_multiple_emoji: bool,
    main_label: Option<String>,
) -> Result<String, String> {
    use tauri::{WebviewUrl, WebviewWindowBuilder};

    let timestamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|error| error.to_string())?
        .as_millis();
    let label = format!("body-editor-{}-{}", node_id, timestamp);
    let parent = main_label.unwrap_or_else(|| "main".to_string());
    let url = format!("/?tearoff=body&nodeId={}&mainLabel={}&selfLabel={}", node_id, parent, label);
    body_editor_bootstrap_store()
        .lock()
        .map_err(|error| error.to_string())?
        .insert(
            label.clone(),
            BodyEditorBootstrapPayload {
                node_id: node_id.clone(),
                title: title.clone(),
                body,
                node_bg,
                text_font,
                title_font,
                tags,
                all_tags,
                all_nodes,
                styles,
                rules,
                style_tag_previews,
                show_multiple_emoji,
            },
        );

    let window = WebviewWindowBuilder::new(&app, label.clone(), WebviewUrl::App(url.into()))
        .title(format!("Text: {}", title))
        .inner_size(620.0, 760.0)
        .min_inner_size(360.0, 420.0)
        .resizable(true)
        .build()
        .map_err(|error| error.to_string())?;

    let _ = window.set_focus();
    Ok(label)
}

#[tauri::command]
fn take_body_editor_bootstrap(label: String) -> Result<Option<BodyEditorBootstrapPayload>, String> {
    let payload = body_editor_bootstrap_store()
        .lock()
        .map_err(|error| error.to_string())?
        .remove(&label);
    Ok(payload)
}

#[tauri::command]
fn move_body_editor_window(app: tauri::AppHandle, label: String, x: i32, y: i32) -> Result<(), String> {
    use tauri::{PhysicalPosition, Position};
    if let Some(window) = app.get_webview_window(&label) {
        window
            .set_position(Position::Physical(PhysicalPosition { x, y }))
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn append_debug_log(message: String) -> Result<String, String> {
    let preferred = PathBuf::from("/private/tmp/mnc-studio");
    let dir = if create_dir_all(&preferred).is_ok() {
        preferred
    } else {
        let fallback = std::env::temp_dir().join("mnc-studio");
        create_dir_all(&fallback).map_err(|error| error.to_string())?;
        fallback
    };
    let path = dir.join("body-editor-debug.log");
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&path)
        .map_err(|error| error.to_string())?;
    writeln!(file, "{}", message).map_err(|error| error.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
fn get_debug_log_path() -> String {
    "/private/tmp/mnc-studio/body-editor-debug.log".to_string()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let open_accel = if cfg!(target_os = "macos") {
                "Cmd+O"
            } else {
                "Ctrl+O"
            };
            let save_accel = if cfg!(target_os = "macos") {
                "Cmd+S"
            } else {
                "Ctrl+S"
            };
            let save_as_accel = if cfg!(target_os = "macos") {
                "Cmd+Shift+S"
            } else {
                "Ctrl+Shift+S"
            };
            let toggle_inspector_accel = if cfg!(target_os = "macos") {
                "Cmd+Alt+I"
            } else {
                "Ctrl+Shift+I"
            };

            #[cfg(target_os = "macos")]
            let app_submenu = SubmenuBuilder::new(app, app.package_info().name.clone())
                .item(&PredefinedMenuItem::about(app, None, None).map_err(|error| error.to_string())?)
                .separator()
                .services()
                .separator()
                .hide()
                .hide_others()
                .show_all()
                .separator()
                .quit()
                .build()
                .map_err(|error| error.to_string())?;

            let file_submenu = SubmenuBuilder::new(app, "File")
                .item(
                    &MenuItemBuilder::with_id("file_open", "Open...")
                        .accelerator(open_accel)
                        .build(app)
                        .map_err(|error| error.to_string())?,
                )
                .item(
                    &MenuItemBuilder::with_id("file_save", "Save")
                        .accelerator(save_accel)
                        .build(app)
                        .map_err(|error| error.to_string())?,
                )
                .item(
                    &MenuItemBuilder::with_id("file_save_as", "Save As...")
                        .accelerator(save_as_accel)
                        .build(app)
                        .map_err(|error| error.to_string())?,
                )
                .build()
                .map_err(|error| error.to_string())?;
            let edit_submenu = SubmenuBuilder::new(app, "Edit")
                .undo()
                .redo()
                .separator()
                .cut()
                .copy()
                .paste()
                .select_all()
                .build()
                .map_err(|error| error.to_string())?;
            let view_submenu = SubmenuBuilder::new(app, "View")
                .item(
                    &MenuItemBuilder::with_id("view_toggle_inspector", "Show/Hide Inspector")
                        .accelerator(toggle_inspector_accel)
                        .build(app)
                        .map_err(|error| error.to_string())?,
                )
                .build()
                .map_err(|error| error.to_string())?;

            #[cfg(target_os = "macos")]
            let menu = MenuBuilder::new(app)
                .item(&app_submenu)
                .item(&file_submenu)
                .item(&edit_submenu)
                .item(&view_submenu)
                .build()
                .map_err(|error| error.to_string())?;
            #[cfg(not(target_os = "macos"))]
            let menu = MenuBuilder::new(app)
                .item(&file_submenu)
                .item(&edit_submenu)
                .item(&view_submenu)
                .build()
                .map_err(|error| error.to_string())?;
            app.set_menu(menu).map_err(|error| error.to_string())?;

            if std::env::var("MNC_HEADLESS_SMOKE").ok().as_deref() == Some("1") {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.hide();
                }

                let handle = app.handle().clone();
                let exit_after_ms = std::env::var("MNC_HEADLESS_SMOKE_EXIT_MS")
                    .ok()
                    .and_then(|s| s.parse::<u64>().ok())
                    .unwrap_or(1200);

                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(exit_after_ms));
                    handle.exit(0);
                });
            }
            Ok(())
        })
        .on_menu_event(|app, event| match event.id().as_ref() {
            "file_open" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit("mnc://menu/open", ());
                }
            }
            "file_save" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit("mnc://menu/save", ());
                }
            }
            "file_save_as" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit("mnc://menu/save-as", ());
                }
            }
            "view_toggle_inspector" => {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.emit("mnc://menu/toggle-inspector", ());
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            parse_mnc,
            canonicalize_projection_mnc,
            open_mnc_file,
            choose_save_mnc_file,
            save_mnc_file,
            save_as_mnc_file,
            open_body_editor_window,
            take_body_editor_bootstrap,
            move_body_editor_window,
            append_debug_log,
            get_debug_log_path
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
