import { invoke, isTauri } from '@tauri-apps/api/core';

// Separate from the legacy notebook: all new records are scoped to an account.
const DB = import.meta.env.MODE === 'demo' ? 'ntbk-demo-offline' : 'ntbk-offline';

interface StoredFileRecord { blob: Blob; uploaded: boolean; }

let sqliteConnection: Promise<import('@tauri-apps/plugin-sql').default> | undefined;
export function sqliteDB() {
  return (sqliteConnection ??= import('@tauri-apps/plugin-sql')
    .then(async ({ default: Database }) => {
      const db = await Database.load('sqlite:ntbk.db');
      await db.execute('PRAGMA journal_mode = WAL');
      await db.execute('PRAGMA synchronous = NORMAL');
      await db.execute('PRAGMA busy_timeout = 5000');
      return db;
    })
    .catch((error: unknown) => { sqliteConnection = undefined; throw error; }));
}

function base64ToBlob(data: string, mime: string): Blob {
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

export async function offlineDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('state');
      request.result.createObjectStore('files');
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
export async function dbGet<T>(store: string, key: string): Promise<T | undefined> {
  if (isTauri()) {
    const db = await sqliteDB();
    if (store === 'files') {
      // Prefer native filesystem attachment storage (no base64 bloat in SQLite).
      const meta = await db.select<{ mime: string; uploaded: number }[]>(
        'SELECT mime, uploaded FROM kv_file_meta WHERE key = $1', [key],
      );
      if (meta.length) {
        const bytes = await invoke<number[] | null>('read_attachment_file', { key });
        if (bytes) {
          return { blob: new Blob([new Uint8Array(bytes)], { type: meta[0].mime }), uploaded: Boolean(meta[0].uploaded) } as T;
        }
      }
      // Fallback to legacy base64 rows for seamless migration.
      const rows = await db.select<{ mime: string; uploaded: number; data: string }[]>(
        'SELECT mime, uploaded, data FROM kv_files WHERE key = $1', [key],
      );
      if (!rows.length) return undefined;
      return { blob: base64ToBlob(rows[0].data, rows[0].mime), uploaded: Boolean(rows[0].uploaded) } as T;
    }
    const rows = await db.select<{ value: string }[]>('SELECT value FROM kv_state WHERE key = $1', [key]);
    return rows.length ? (JSON.parse(rows[0].value) as T) : undefined;
  }
  const db = await offlineDB();
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(store);
      const request = tx.objectStore(store).get(key);
      tx.oncomplete = () => resolve(request.result as T | undefined);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function dbPut(store: string, key: string, value: unknown): Promise<void> {
  if (isTauri()) {
    const db = await sqliteDB();
    if (store === 'files') {
      const record = value as StoredFileRecord;
      const bytes = Array.from(new Uint8Array(await record.blob.arrayBuffer()));
      await invoke('write_attachment_file', { key, bytes });
      await db.execute(
        'INSERT INTO kv_file_meta (key, mime, uploaded) VALUES ($1, $2, $3) ON CONFLICT(key) DO UPDATE SET mime = excluded.mime, uploaded = excluded.uploaded',
        [key, record.blob.type || 'application/octet-stream', record.uploaded ? 1 : 0],
      );
      // Clean up legacy base64 copy if it existed.
      await db.execute('DELETE FROM kv_files WHERE key = $1', [key]);
      return;
    }
    await db.execute(
      'INSERT INTO kv_state (key, value) VALUES ($1, $2) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, JSON.stringify(value)],
    );
    return;
  }
  const db = await offlineDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
export async function saveImportedWorkspace(workspaceKey: string, record: unknown, markerKey: string): Promise<void> {
  if (isTauri()) {
    const db = await sqliteDB();
    await db.execute(
      'INSERT INTO kv_state (key, value) VALUES ($1, $2), ($3, $4) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [workspaceKey, JSON.stringify(record), markerKey, 'true'],
    );
    return;
  }
  const db = await offlineDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction('state', 'readwrite');
      const state = tx.objectStore('state');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
      try { state.put(record, workspaceKey); state.put(true, markerKey); }
      catch (error) { tx.abort(); reject(error); }
    });
  } finally { db.close(); }
}
export async function dbDelete(store: string, key: string): Promise<void> {
  if (isTauri()) {
    const db = await sqliteDB();
    if (store === 'files') {
      await db.execute('DELETE FROM kv_file_meta WHERE key = $1', [key]);
      await db.execute('DELETE FROM kv_files WHERE key = $1', [key]);
      await invoke('delete_attachment_file', { key });
      return;
    }
    await db.execute('DELETE FROM kv_state WHERE key = $1', [key]);
    return;
  }
  const db = await offlineDB();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
