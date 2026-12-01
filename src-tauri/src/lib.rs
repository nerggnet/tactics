// Desktop shell for the game. The web build runs unchanged inside the window. Updates come
// from the latest GitHub release (tauri-plugin-updater, signed with the key whose public half
// is in tauri.conf.json); the game offers them on the title screen. The only other
// native code is save-file storage: one JSON file per save key in the app data folder
// (on macOS: ~/Library/Application Support/io.github.nerggnet.tactics/saves/), and writing
// a save backup to the Downloads folder.

use std::{fs, io::ErrorKind, path::PathBuf};
use tauri::{AppHandle, Manager};

fn saves_dir(app: &AppHandle) -> Result<PathBuf, String> {
  let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("saves");
  fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
  Ok(dir)
}

/// Only simple keys (slot1, suspend, ...) are accepted, so a key can never escape the folder.
fn save_path(app: &AppHandle, key: &str) -> Result<PathBuf, String> {
  let valid = !key.is_empty() && key.len() <= 32 && key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
  if !valid {
    return Err(format!("invalid save key '{key}'"));
  }
  Ok(saves_dir(app)?.join(format!("{key}.json")))
}

/// The saved JSON text, or None if there is no such save.
#[tauri::command]
fn load_save(app: AppHandle, key: String) -> Result<Option<String>, String> {
  match fs::read_to_string(save_path(&app, &key)?) {
    Ok(text) => Ok(Some(text)),
    Err(e) if e.kind() == ErrorKind::NotFound => Ok(None),
    Err(e) => Err(e.to_string()),
  }
}

/// Writes to a temporary file first and then renames it, so a crash never leaves a half-written save.
#[tauri::command]
fn write_save(app: AppHandle, key: String, json: String) -> Result<(), String> {
  let path = save_path(&app, &key)?;
  let tmp = path.with_extension("json.tmp");
  fs::write(&tmp, json).map_err(|e| e.to_string())?;
  fs::rename(&tmp, &path).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_save(app: AppHandle, key: String) -> Result<(), String> {
  match fs::remove_file(save_path(&app, &key)?) {
    Ok(()) => Ok(()),
    Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
    Err(e) => Err(e.to_string()),
  }
}

/// Writes a save backup into the user's Downloads folder (or the home folder) and returns
/// its path. Only plain file names are accepted.
#[tauri::command]
fn export_backup(app: AppHandle, name: String, json: String) -> Result<String, String> {
  let valid = !name.is_empty() && name.len() <= 64 && name.ends_with(".json")
    && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.');
  if !valid {
    return Err(format!("invalid file name '{name}'"));
  }
  let dir = app.path().download_dir().or_else(|_| app.path().home_dir()).map_err(|e| e.to_string())?;
  let path = dir.join(&name);
  fs::write(&path, json).map_err(|e| e.to_string())?;
  Ok(path.display().to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  // Linux desktops (Cinnamon, GNOME…) ask every GTK app to load extra modules through
  // GTK_MODULES (xapp-gtk3-module, canberra-gtk-module). The AppImage's own GTK can't load
  // the system's copies and only prints warnings, and the game needs neither.
  //
  // WebKitGTK's DMA-BUF renderer draws parts of the canvas wrong on some Linux graphics
  // drivers (black tiles, text that suddenly shrinks); the older path is reliable. A player
  // can still choose for themselves by setting WEBKIT_DISABLE_DMABUF_RENDERER.
  #[cfg(target_os = "linux")]
  // SAFETY: at startup, before any other thread exists.
  unsafe {
    std::env::remove_var("GTK_MODULES");
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
      std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
  }
  tauri::Builder::default()
    .plugin(tauri_plugin_process::init())
    .invoke_handler(tauri::generate_handler![load_save, write_save, delete_save, export_backup])
    .setup(|app| {
      #[cfg(desktop)]
      app.handle().plugin(tauri_plugin_updater::Builder::new().build())?;
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
