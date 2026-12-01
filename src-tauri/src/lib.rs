// Desktop shell for the game. The web build runs unchanged inside the window; the only
// native code is save-file storage: one JSON file per save key in the app data folder
// (on macOS: ~/Library/Application Support/io.github.nerggnet.tactics/saves/).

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

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![load_save, write_save, delete_save])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(tauri_plugin_log::Builder::default().level(log::LevelFilter::Info).build())?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
