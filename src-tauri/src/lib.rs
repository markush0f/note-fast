use std::fs;
use std::path::PathBuf;
use tauri::Manager;
use tauri_plugin_sql::{Migration, MigrationKind};

#[tauri::command]
fn desktop_update_is_manual() -> bool {
    matches!(
        tauri::utils::platform::bundle_type(),
        Some(tauri::utils::config::BundleType::Deb)
    )
}

fn attachment_path(app: &tauri::AppHandle, key: &str) -> Result<PathBuf, String> {
    if key.is_empty() || key.len() > 256 {
        return Err("Invalid attachment key".into());
    }
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Cannot resolve app data dir: {e}"))?
        .join("attachments");
    fs::create_dir_all(&dir).map_err(|e| format!("Cannot create attachments dir: {e}"))?;
    // Encode key bytes as hex so filenames are deterministic and cannot traverse paths on any OS.
    let encoded: String = key.as_bytes().iter().map(|b| format!("{b:02x}")).collect();
    Ok(dir.join(format!("{encoded}.bin")))
}

#[tauri::command]
fn write_attachment_file(
    app: tauri::AppHandle,
    key: String,
    bytes: Vec<u8>,
) -> Result<(), String> {
    let target = attachment_path(&app, &key)?;
    let tmp = target.with_extension("tmp");
    fs::write(&tmp, &bytes).map_err(|e| format!("Failed to write attachment: {e}"))?;
    fs::rename(&tmp, &target).map_err(|e| format!("Failed to finalize attachment: {e}"))?;
    Ok(())
}

#[tauri::command]
fn read_attachment_file(app: tauri::AppHandle, key: String) -> Result<Option<Vec<u8>>, String> {
    let target = attachment_path(&app, &key)?;
    match fs::read(&target) {
        Ok(data) => Ok(Some(data)),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(err) => Err(format!("Failed to read attachment: {err}")),
    }
}

#[tauri::command]
fn delete_attachment_file(app: tauri::AppHandle, key: String) -> Result<(), String> {
    let target = attachment_path(&app, &key)?;
    match fs::remove_file(&target) {
        Ok(()) => Ok(()),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(err) => Err(format!("Failed to delete attachment: {err}")),
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let migrations = vec![
        Migration {
            version: 1,
            description: "create_local_workspace",
            sql: "CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id = 1), payload TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 2,
            description: "create_offline_kv_tables",
            sql: "CREATE TABLE IF NOT EXISTS kv_state (key TEXT PRIMARY KEY, value TEXT NOT NULL);
                  CREATE TABLE IF NOT EXISTS kv_files (key TEXT PRIMARY KEY, mime TEXT NOT NULL, uploaded INTEGER NOT NULL, data TEXT NOT NULL);",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 3,
            description: "normalize_workspace_fts5_and_file_meta",
            sql: "CREATE TABLE IF NOT EXISTS notebooks (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    description TEXT NOT NULL DEFAULT '',
                    icon TEXT,
                    deleted_at TEXT
                  );
                  CREATE TABLE IF NOT EXISTS notes (
                    id TEXT PRIMARY KEY,
                    notebook_id TEXT NOT NULL,
                    title TEXT NOT NULL DEFAULT '',
                    content TEXT NOT NULL DEFAULT '',
                    plain_text TEXT NOT NULL DEFAULT '',
                    favorite INTEGER NOT NULL DEFAULT 0,
                    icon TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    deleted_at TEXT
                  );
                  CREATE INDEX IF NOT EXISTS idx_notes_notebook ON notes (notebook_id);
                  CREATE TABLE IF NOT EXISTS workspace_meta (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                  );
                  CREATE VIRTUAL TABLE IF NOT EXISTS notes_fts USING fts5(
                    note_id UNINDEXED,
                    title,
                    plain_text,
                    tokenize='unicode61 remove_diacritics 2'
                  );
                  CREATE TABLE IF NOT EXISTS kv_file_meta (
                    key TEXT PRIMARY KEY,
                    mime TEXT NOT NULL,
                    uploaded INTEGER NOT NULL
                  );",
            kind: MigrationKind::Up,
        },
        Migration {
            version: 4,
            description: "add_note_content_md",
            sql: "ALTER TABLE notes ADD COLUMN content_md TEXT NOT NULL DEFAULT '';",
            kind: MigrationKind::Up,
        },
    ];

    let context = tauri::generate_context!();
    let mut builder = tauri::Builder::default();
    if context.config().plugins.0.contains_key("updater") {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    builder
        .invoke_handler(tauri::generate_handler![
            desktop_update_is_manual,
            write_attachment_file,
            read_attachment_file,
            delete_attachment_file
        ])
        .plugin(tauri_plugin_process::init())
        .plugin(
            tauri_plugin_opener::Builder::new()
                .open_js_links_on_click(false)
                .build(),
        )
        .plugin(
            tauri_plugin_sql::Builder::default()
                .add_migrations("sqlite:ntbk.db", migrations)
                .build(),
        )
        .run(context)
        .expect("No se pudo iniciar ntbk");
}
