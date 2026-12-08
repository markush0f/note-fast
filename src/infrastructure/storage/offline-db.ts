import { isTauri } from '@tauri-apps/api/core';

// Separate from the legacy notebook: all new records are scoped to an account.
const DB = import.meta.env.MODE === 'demo' ? 'ntbk-demo-offline' : 'ntbk-offline';

interface StoredFileRecord { blob: Blob; uploaded: boolean; }

let sqliteConnection: Promise<import('@tauri-apps/plugin-sql').default> | undefined;
function sqliteDB() {
  return (sqliteConnection ??= import('@tauri-apps/plugin-sql')
    .then(({ default: Database }) => Database.load('sqlite:ntbk.db'))
    .catch((error: unknown) => { sqliteConnection = undefined; throw error; }));
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)));
  }
  return btoa(chunks.join(''));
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
      const data = await blobToBase64(record.blob);
      await db.execute(
        'INSERT INTO kv_files (key, mime, uploaded, data) VALUES ($1, $2, $3, $4) ON CONFLICT(key) DO UPDATE SET mime = excluded.mime, uploaded = excluded.uploaded, data = excluded.data',
        [key, record.blob.type || 'application/octet-stream', record.uploaded ? 1 : 0, data],
      );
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
    await db.execute(store === 'files' ? 'DELETE FROM kv_files WHERE key = $1' : 'DELETE FROM kv_state WHERE key = $1', [key]);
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
