import { isTauri } from '@tauri-apps/api/core';
import { plainText, type Note } from '../../features/workspace/model/notes';
import { sqliteDB } from './offline-db';

// Cache extracted plain text per note id + content reference so HTML parsing never repeats on keystrokes.
const plainTextCache = new Map<string, { content: string; text: string }>();

export function cachedPlainText(note: Pick<Note, 'id' | 'content'>): string {
  const cached = plainTextCache.get(note.id);
  if (cached && cached.content === note.content) return cached.text;
  const text = plainText(note.content);
  plainTextCache.set(note.id, { content: note.content, text });
  if (plainTextCache.size > 5_000) {
    const firstKey = plainTextCache.keys().next().value;
    if (firstKey !== undefined) plainTextCache.delete(firstKey);
  }
  return text;
}

export function buildFtsQuery(raw: string): string {
  const tokens = raw
    .trim()
    .split(/\s+/u)
    .map(token => token.replace(/["'*^():-]/gu, '').trim())
    .filter(Boolean);
  if (!tokens.length) return '';
  return tokens.map(token => `"${token}"*`).join(' AND ');
}

/**
 * Runs an instant SQLite FTS5 search in Tauri desktop mode.
 * Returns matching note IDs ranked by BM25, or null when running in web/PWA mode.
 */
export async function searchNotesFts(query: string): Promise<string[] | null> {
  if (!isTauri()) return null;
  const fts = buildFtsQuery(query);
  if (!fts) return null;
  try {
    const db = await sqliteDB();
    const rows = await db.select<{ note_id: string }[]>(
      'SELECT note_id FROM notes_fts WHERE notes_fts MATCH $1 ORDER BY bm25(notes_fts) LIMIT 200',
      [fts],
    );
    return rows.map(row => row.note_id);
  } catch {
    return null;
  }
}

export async function syncNoteFts(note: Note): Promise<void> {
  if (!isTauri()) return;
  const db = await sqliteDB();
  await db.execute('DELETE FROM notes_fts WHERE note_id = $1', [note.id]);
  if (!note.deletedAt) {
    await db.execute(
      'INSERT INTO notes_fts (note_id, title, plain_text) VALUES ($1, $2, $3)',
      [note.id, note.title, cachedPlainText(note)],
    );
  }
}
