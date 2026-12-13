use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ReadingProgress {
    pub block_id: String,
    pub scroll_ratio: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct Annotation {
    pub id: String,
    pub doc_hash: String,
    pub block_id: String,
    pub start_offset: i64,
    pub end_offset: i64,
    pub quote: String,
    pub color: String,
    pub note: Option<String>,
    pub created_at: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnnotationInput {
    pub id: Option<String>,
    pub doc_hash: String,
    pub block_id: String,
    pub start_offset: i64,
    pub end_offset: i64,
    pub quote: String,
    pub color: String,
    pub note: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct ReaderPreferences {
    pub theme: String,
    pub font_size_px: u32,
    pub line_height: f64,
    pub desktop_reading_mode: String,
}

impl Default for ReaderPreferences {
    fn default() -> Self {
        Self {
            theme: "sepia".to_string(),
            font_size_px: 19,
            line_height: 1.7,
            desktop_reading_mode: "spread".to_string(),
        }
    }
}

pub struct Database {
    conn: Mutex<Connection>,
}

pub fn compute_doc_hash(bytes: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(bytes);
    let result = hasher.finalize();
    result.iter().map(|b| format!("{b:02x}")).collect()
}

fn now_unix_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("Failed to create database directory: {e}"))?;
        }
        let conn =
            Connection::open(path).map_err(|e| format!("Failed to open SQLite database: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory()
            .map_err(|e| format!("Failed to open in-memory SQLite database: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS documents (
                doc_hash TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                last_path TEXT,
                last_opened_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS progress (
                doc_hash TEXT PRIMARY KEY,
                block_id TEXT NOT NULL,
                scroll_ratio REAL NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS annotations (
                id TEXT PRIMARY KEY,
                doc_hash TEXT NOT NULL,
                block_id TEXT NOT NULL,
                start_offset INTEGER NOT NULL,
                end_offset INTEGER NOT NULL,
                quote TEXT NOT NULL,
                color TEXT NOT NULL,
                note TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_annotations_doc_hash
                ON annotations (doc_hash);

            CREATE TABLE IF NOT EXISTS preferences (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ",
        )
        .map_err(|e| format!("Failed to initialize SQLite schema: {e}"))?;

        Ok(())
    }

    pub fn upsert_document(
        &self,
        doc_hash: &str,
        title: &str,
        last_path: Option<&str>,
    ) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;
        let now = now_unix_secs();

        conn.execute(
            "
            INSERT INTO documents (doc_hash, title, last_path, last_opened_at)
            VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT(doc_hash) DO UPDATE SET
                title = excluded.title,
                last_path = COALESCE(excluded.last_path, documents.last_path),
                last_opened_at = excluded.last_opened_at
            ",
            params![doc_hash, title, last_path, now],
        )
        .map_err(|e| format!("Failed to upsert document: {e}"))?;

        Ok(())
    }

    pub fn get_last_document_path(&self) -> Result<Option<String>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        conn.query_row(
            "
            SELECT last_path FROM documents
            WHERE last_path IS NOT NULL AND last_path != ''
            ORDER BY last_opened_at DESC
            LIMIT 1
            ",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| format!("Failed to query last document: {e}"))
    }

    pub fn get_progress(&self, doc_hash: &str) -> Result<Option<ReadingProgress>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        conn.query_row(
            "SELECT block_id, scroll_ratio FROM progress WHERE doc_hash = ?1",
            params![doc_hash],
            |row| {
                Ok(ReadingProgress {
                    block_id: row.get(0)?,
                    scroll_ratio: row.get(1)?,
                })
            },
        )
        .optional()
        .map_err(|e| format!("Failed to query progress: {e}"))
    }

    pub fn save_progress(
        &self,
        doc_hash: &str,
        block_id: &str,
        scroll_ratio: f64,
    ) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;
        let now = now_unix_secs();

        conn.execute(
            "
            INSERT INTO progress (doc_hash, block_id, scroll_ratio, updated_at)
            VALUES (?1, ?2, ?3, ?4)
            ON CONFLICT(doc_hash) DO UPDATE SET
                block_id = excluded.block_id,
                scroll_ratio = excluded.scroll_ratio,
                updated_at = excluded.updated_at
            ",
            params![doc_hash, block_id, scroll_ratio, now],
        )
        .map_err(|e| format!("Failed to save progress: {e}"))?;

        Ok(())
    }

    pub fn get_annotations(&self, doc_hash: &str) -> Result<Vec<Annotation>, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        let mut stmt = conn
            .prepare(
                "
                SELECT id, doc_hash, block_id, start_offset, end_offset, quote, color, note, created_at, updated_at
                FROM annotations
                WHERE doc_hash = ?1
                ORDER BY created_at ASC
                ",
            )
            .map_err(|e| format!("Failed to prepare annotations query: {e}"))?;

        let rows = stmt
            .query_map(params![doc_hash], |row| {
                Ok(Annotation {
                    id: row.get(0)?,
                    doc_hash: row.get(1)?,
                    block_id: row.get(2)?,
                    start_offset: row.get(3)?,
                    end_offset: row.get(4)?,
                    quote: row.get(5)?,
                    color: row.get(6)?,
                    note: row.get(7)?,
                    created_at: row.get(8)?,
                    updated_at: row.get(9)?,
                })
            })
            .map_err(|e| format!("Failed to query annotations: {e}"))?;

        let mut list = Vec::new();
        for item in rows {
            list.push(item.map_err(|e| format!("Failed to read annotation row: {e}"))?);
        }
        Ok(list)
    }

    pub fn save_annotation(&self, input: AnnotationInput) -> Result<Annotation, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;
        let now = now_unix_secs();

        let id = input
            .id
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| Uuid::new_v4().to_string());

        let existing_created_at: Option<i64> = conn
            .query_row(
                "SELECT created_at FROM annotations WHERE id = ?1",
                params![&id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("Failed to check existing annotation: {e}"))?;

        let created_at = existing_created_at.unwrap_or(now);

        conn.execute(
            "
            INSERT INTO annotations (
                id, doc_hash, block_id, start_offset, end_offset, quote, color, note, created_at, updated_at
            )
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
            ON CONFLICT(id) DO UPDATE SET
                block_id = excluded.block_id,
                start_offset = excluded.start_offset,
                end_offset = excluded.end_offset,
                quote = excluded.quote,
                color = excluded.color,
                note = excluded.note,
                updated_at = excluded.updated_at
            ",
            params![
                id,
                input.doc_hash,
                input.block_id,
                input.start_offset,
                input.end_offset,
                input.quote,
                input.color,
                input.note,
                created_at,
                now
            ],
        )
        .map_err(|e| format!("Failed to save annotation: {e}"))?;

        Ok(Annotation {
            id,
            doc_hash: input.doc_hash,
            block_id: input.block_id,
            start_offset: input.start_offset,
            end_offset: input.end_offset,
            quote: input.quote,
            color: input.color,
            note: input.note,
            created_at,
            updated_at: now,
        })
    }

    pub fn delete_annotation(&self, id: &str) -> Result<(), String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        conn.execute("DELETE FROM annotations WHERE id = ?1", params![id])
            .map_err(|e| format!("Failed to delete annotation: {e}"))?;

        Ok(())
    }

    pub fn get_preferences(&self) -> Result<ReaderPreferences, String> {
        let conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        let mut prefs = ReaderPreferences::default();

        let mut stmt = conn
            .prepare("SELECT key, value FROM preferences")
            .map_err(|e| format!("Failed to prepare preferences query: {e}"))?;

        let rows = stmt
            .query_map([], |row| {
                let k: String = row.get(0)?;
                let v: String = row.get(1)?;
                Ok((k, v))
            })
            .map_err(|e| format!("Failed to query preferences: {e}"))?;

        for row in rows {
            let (k, v) = row.map_err(|e| format!("Failed to read preference row: {e}"))?;
            match k.as_str() {
                "theme" => prefs.theme = v,
                "font_size_px" => {
                    if let Ok(parsed) = v.parse::<u32>() {
                        prefs.font_size_px = parsed;
                    }
                }
                "line_height" => {
                    if let Ok(parsed) = v.parse::<f64>() {
                        prefs.line_height = parsed;
                    }
                }
                "desktop_reading_mode" => prefs.desktop_reading_mode = v,
                _ => {}
            }
        }

        Ok(prefs)
    }

    pub fn save_preferences(&self, prefs: &ReaderPreferences) -> Result<(), String> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|e| format!("Database lock poisoned: {e}"))?;

        let tx = conn
            .transaction()
            .map_err(|e| format!("Failed to begin preferences transaction: {e}"))?;

        let pairs = [
            ("theme", prefs.theme.clone()),
            ("font_size_px", prefs.font_size_px.to_string()),
            ("line_height", prefs.line_height.to_string()),
            ("desktop_reading_mode", prefs.desktop_reading_mode.clone()),
        ];

        for (k, v) in pairs {
            tx.execute(
                "
                INSERT INTO preferences (key, value) VALUES (?1, ?2)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value
                ",
                params![k, v],
            )
            .map_err(|e| format!("Failed to save preference {k}: {e}"))?;
        }

        tx.commit()
            .map_err(|e| format!("Failed to commit preferences: {e}"))?;

        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_deterministic_sha256_doc_hash() {
        let h1 = compute_doc_hash(b"hello markbooks");
        let h2 = compute_doc_hash(b"hello markbooks");
        let h3 = compute_doc_hash(b"different content");
        assert_eq!(h1.len(), 64);
        assert_eq!(h1, h2);
        assert_ne!(h1, h3);
    }

    #[test]
    fn upserts_document_and_progress_and_returns_last_path() {
        let db = Database::open_in_memory().unwrap();
        assert_eq!(db.get_last_document_path().unwrap(), None);

        let hash = compute_doc_hash(b"# Book 1");
        db.upsert_document(&hash, "Book 1", Some("/books/book1.pmd"))
            .unwrap();
        assert_eq!(
            db.get_last_document_path().unwrap().as_deref(),
            Some("/books/book1.pmd")
        );

        db.save_progress(&hash, "b-12", 0.42).unwrap();
        let prog = db.get_progress(&hash).unwrap().unwrap();
        assert_eq!(prog.block_id, "b-12");
        assert!((prog.scroll_ratio - 0.42).abs() < 1e-9);

        db.save_progress(&hash, "b-20", 0.75).unwrap();
        let prog2 = db.get_progress(&hash).unwrap().unwrap();
        assert_eq!(prog2.block_id, "b-20");
        assert!((prog2.scroll_ratio - 0.75).abs() < 1e-9);
    }

    #[test]
    fn annotation_crud_lifecycle() {
        let db = Database::open_in_memory().unwrap();
        let hash = compute_doc_hash(b"content");

        let created = db
            .save_annotation(AnnotationInput {
                id: None,
                doc_hash: hash.clone(),
                block_id: "b-3".to_string(),
                start_offset: 5,
                end_offset: 18,
                quote: "paper notebook".to_string(),
                color: "amber".to_string(),
                note: Some("Great phrase".to_string()),
            })
            .unwrap();

        let list = db.get_annotations(&hash).unwrap();
        assert_eq!(list.len(), 1);
        assert_eq!(list[0].quote, "paper notebook");
        assert_eq!(list[0].note.as_deref(), Some("Great phrase"));

        let updated = db
            .save_annotation(AnnotationInput {
                id: Some(created.id.clone()),
                doc_hash: hash.clone(),
                block_id: "b-3".to_string(),
                start_offset: 5,
                end_offset: 18,
                quote: "paper notebook".to_string(),
                color: "sage".to_string(),
                note: Some("Updated note".to_string()),
            })
            .unwrap();
        assert_eq!(updated.id, created.id);
        assert_eq!(updated.color, "sage");
        assert_eq!(updated.created_at, created.created_at);

        db.delete_annotation(&created.id).unwrap();
        assert!(db.get_annotations(&hash).unwrap().is_empty());
    }

    #[test]
    fn preferences_defaults_and_round_trip() {
        let db = Database::open_in_memory().unwrap();
        let defaults = db.get_preferences().unwrap();
        assert_eq!(defaults, ReaderPreferences::default());

        let custom = ReaderPreferences {
            theme: "no-blue".to_string(),
            font_size_px: 22,
            line_height: 1.85,
            desktop_reading_mode: "scroll".to_string(),
        };
        db.save_preferences(&custom).unwrap();
        let loaded = db.get_preferences().unwrap();
        assert_eq!(loaded, custom);
    }
}
