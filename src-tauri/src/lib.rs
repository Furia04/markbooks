pub mod commands;
pub mod pmd;
pub mod storage;

use commands::{
    delete_annotation, get_last_document, get_preferences, open_document, open_document_content,
    save_annotation, save_preferences, save_progress, AppState,
};
use storage::db::Database;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let app_data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Failed to resolve app data directory: {e}"))?;
            let db_path = app_data_dir.join("markbooks.db");
            let db = Database::open(&db_path)?;
            app.manage(AppState { db });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            open_document,
            open_document_content,
            get_last_document,
            save_progress,
            save_annotation,
            delete_annotation,
            get_preferences,
            save_preferences
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
