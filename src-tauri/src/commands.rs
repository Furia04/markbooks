use crate::pmd::parser::{parse_document, TocEntry};
use crate::storage::db::{
    compute_doc_hash, Annotation, AnnotationInput, Database, ReaderPreferences, ReadingProgress,
};
use serde::Serialize;
use std::path::Path;
use tauri::State;

pub struct AppState {
    pub db: Database,
}

#[derive(Debug, Clone, Serialize)]
pub struct DocumentPayload {
    pub doc_hash: String,
    pub title: String,
    pub author: Option<String>,
    pub language: Option<String>,
    pub html: String,
    pub custom_css: Option<String>,
    pub toc: Vec<TocEntry>,
    pub progress: Option<ReadingProgress>,
    pub annotations: Vec<Annotation>,
}

fn build_document_payload(
    db: &Database,
    raw_bytes: &[u8],
    raw_text: &str,
    fallback_name: &str,
    last_path: Option<&str>,
) -> Result<DocumentPayload, String> {
    let doc_hash = compute_doc_hash(raw_bytes);
    let parsed = parse_document(raw_text, fallback_name);

    db.upsert_document(&doc_hash, &parsed.title, last_path)?;
    let progress = db.get_progress(&doc_hash)?;
    let annotations = db.get_annotations(&doc_hash)?;

    Ok(DocumentPayload {
        doc_hash,
        title: parsed.title,
        author: parsed.author,
        language: parsed.language,
        html: parsed.html,
        custom_css: parsed.custom_css,
        toc: parsed.toc,
        progress,
        annotations,
    })
}

#[tauri::command]
pub fn open_document(path: String, state: State<'_, AppState>) -> Result<DocumentPayload, String> {
    let raw_bytes =
        std::fs::read(&path).map_err(|e| format!("Failed to read file '{path}': {e}"))?;
    let raw_text = String::from_utf8(raw_bytes.clone())
        .map_err(|e| format!("File '{path}' is not valid UTF-8: {e}"))?;

    let fallback_name = Path::new(&path)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("Untitled");

    build_document_payload(&state.db, &raw_bytes, &raw_text, fallback_name, Some(&path))
}

#[tauri::command]
pub fn open_document_content(
    content: String,
    name: String,
    state: State<'_, AppState>,
) -> Result<DocumentPayload, String> {
    let raw_bytes = content.as_bytes();
    build_document_payload(&state.db, raw_bytes, &content, &name, None)
}

#[tauri::command]
pub fn get_last_document(state: State<'_, AppState>) -> Result<Option<String>, String> {
    state.db.get_last_document_path()
}

#[tauri::command]
pub fn save_progress(
    doc_hash: String,
    block_id: String,
    scroll_ratio: f64,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.db.save_progress(&doc_hash, &block_id, scroll_ratio)
}

#[tauri::command]
pub fn save_annotation(
    input: AnnotationInput,
    state: State<'_, AppState>,
) -> Result<Annotation, String> {
    state.db.save_annotation(input)
}

#[tauri::command]
pub fn delete_annotation(id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.db.delete_annotation(&id)
}

#[tauri::command]
pub fn get_preferences(state: State<'_, AppState>) -> Result<ReaderPreferences, String> {
    state.db.get_preferences()
}

#[tauri::command]
pub fn save_preferences(
    prefs: ReaderPreferences,
    state: State<'_, AppState>,
) -> Result<(), String> {
    state.db.save_preferences(&prefs)
}
