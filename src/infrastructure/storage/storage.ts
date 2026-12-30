import { isTauri } from "@tauri-apps/api/core";
import { get, set } from "idb-keyval";
import { dbGet, sqliteDB } from "./offline-db";
import { cachedPlainText } from "./search-index";
import { cachedMarkdown } from "../../features/workspace/export/note-markdown";
import { migrateWorkspace, type Notebook, type Workspace } from "../../features/workspace/model/workspace";
import type { Note } from "../../features/workspace/model/notes";

const KEY = "ntbk:workspace:v1";
export const CLOUD_IMPORT_KEY = "ntbk:cloud-imported:v1";
export const storageLabel = isTauri() ? "SQLite" : "IndexedDB";

let lastSavedSnapshot: Workspace | undefined;

async function persistNormalizedSqlite(workspace: Workspace) {
  const db = await sqliteDB();
  const prev = lastSavedSnapshot;

  const prevBooks = new Map((prev?.notebooks ?? []).map(b => [b.id, b]));
  const nextBookIds = new Set(workspace.notebooks.map(b => b.id));
  const changedBooks = workspace.notebooks.filter(book => {
    const old = prevBooks.get(book.id);
    return !old || old.name !== book.name || old.description !== book.description || old.icon !== book.icon || old.deletedAt !== book.deletedAt;
  });
  const removedBookIds = prev ? prev.notebooks.filter(old => !nextBookIds.has(old.id)).map(old => old.id) : [];

  const prevNotes = new Map((prev?.notes ?? []).map(n => [n.id, n]));
  const nextNoteIds = new Set(workspace.notes.map(n => n.id));
  const changedNotes = workspace.notes.filter(note => {
    const old = prevNotes.get(note.id);
    return !old || old.notebookId !== note.notebookId || old.title !== note.title || old.content !== note.content
      || old.favorite !== note.favorite || old.icon !== note.icon || old.updatedAt !== note.updatedAt || old.deletedAt !== note.deletedAt;
  });
  const removedNoteIds = prev ? prev.notes.filter(old => !nextNoteIds.has(old.id)).map(old => old.id) : [];

  // Wrap all changed entity writes in a single SQLite transaction so bulk saves perform one fsync.
  await db.execute('BEGIN IMMEDIATE');
  try {
    for (const book of changedBooks) {
      await db.execute(
        `INSERT INTO notebooks (id, name, description, icon, deleted_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description, icon = excluded.icon, deleted_at = excluded.deleted_at`,
        [book.id, book.name, book.description, book.icon ?? null, book.deletedAt ?? null],
      );
    }
    for (const id of removedBookIds) {
      await db.execute('DELETE FROM notebooks WHERE id = $1', [id]);
    }

    for (const note of changedNotes) {
      const text = cachedPlainText(note);
      const md = cachedMarkdown(note);
      await db.execute(
        `INSERT INTO notes (id, notebook_id, title, content, plain_text, content_md, favorite, icon, created_at, updated_at, deleted_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT(id) DO UPDATE SET
           notebook_id = excluded.notebook_id, title = excluded.title, content = excluded.content,
           plain_text = excluded.plain_text, content_md = excluded.content_md, favorite = excluded.favorite,
           icon = excluded.icon, updated_at = excluded.updated_at, deleted_at = excluded.deleted_at`,
        [note.id, note.notebookId, note.title, note.content, text, md, note.favorite ? 1 : 0, note.icon ?? null, note.createdAt, note.updatedAt, note.deletedAt ?? null],
      );
      await db.execute('DELETE FROM notes_fts WHERE note_id = $1', [note.id]);
      if (!note.deletedAt) {
        await db.execute('INSERT INTO notes_fts (note_id, title, plain_text) VALUES ($1, $2, $3)', [note.id, note.title, text]);
      }
    }
    for (const id of removedNoteIds) {
      await db.execute('DELETE FROM notes WHERE id = $1', [id]);
      await db.execute('DELETE FROM notes_fts WHERE note_id = $1', [id]);
    }

    const meta = JSON.stringify({
      version: workspace.version,
      theme: workspace.theme,
      editorSpacing: workspace.editorSpacing,
      toolbarPosition: workspace.toolbarPosition,
    });
    await db.execute(
      "INSERT INTO workspace_meta (key, value) VALUES ('settings', $1) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      [meta],
    );
    await db.execute('COMMIT');
    lastSavedSnapshot = workspace;
  } catch (error) {
    await db.execute('ROLLBACK').catch(() => {});
    throw error;
  }
}

async function loadNormalizedSqlite(): Promise<unknown> {
  const db = await sqliteDB();
  const metaRows = await db.select<{ value: string }[]>(
    "SELECT value FROM workspace_meta WHERE key = 'settings'",
  );
  if (metaRows.length) {
    const meta = JSON.parse(metaRows[0].value) as Partial<Workspace>;
    const bookRows = await db.select<{ id: string; name: string; description: string; icon: string | null; deleted_at: string | null }[]>(
      'SELECT id, name, description, icon, deleted_at FROM notebooks',
    );
    const noteRows = await db.select<{
      id: string; notebook_id: string; title: string; content: string; favorite: number
      icon: string | null; created_at: string; updated_at: string; deleted_at: string | null
    }[]>(
      'SELECT id, notebook_id, title, content, favorite, icon, created_at, updated_at, deleted_at FROM notes',
    );
    const notebooks: Notebook[] = bookRows.map(row => ({
      id: row.id,
      name: row.name,
      description: row.description,
      ...(row.icon ? { icon: row.icon as Notebook['icon'] } : {}),
      ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}),
    }));
    const notes: Note[] = noteRows.map(row => ({
      id: row.id,
      notebookId: row.notebook_id,
      title: row.title,
      content: row.content,
      favorite: Boolean(row.favorite),
      ...(row.icon ? { icon: row.icon as Note['icon'] } : {}),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      ...(row.deleted_at ? { deletedAt: row.deleted_at } : {}),
    }));
    const workspace: Workspace = {
      version: 4,
      notebooks,
      notes,
      ...(meta.theme ? { theme: meta.theme } : {}),
      ...(meta.editorSpacing ? { editorSpacing: meta.editorSpacing } : {}),
      ...(meta.toolbarPosition ? { toolbarPosition: meta.toolbarPosition } : {}),
    };
    lastSavedSnapshot = workspace;
    return workspace;
  }

  // Transparently migrate from legacy monolithic JSON row if present.
  const rows = await db.select<{ payload: string }[]>(
    "SELECT payload FROM workspace WHERE id = 1",
  );
  if (!rows.length) return undefined;
  const parsed = migrateWorkspace(JSON.parse(rows[0].payload) as unknown);
  if (parsed) await persistNormalizedSqlite(parsed);
  return parsed;
}

// One atomic snapshot keeps creation, deletion and edits consistent in both backends.
async function backend() {
  if (!isTauri()) {
    return {
      load: async (): Promise<unknown> => get(KEY),
      save: async (workspace: Workspace) => set(KEY, workspace),
    };
  }
  return {
    load: loadNormalizedSqlite,
    save: persistNormalizedSqlite,
  };
}

let connection: ReturnType<typeof backend> | undefined;
const connect = () =>
  (connection ??= backend().catch((error: unknown) => {
    connection = undefined;
    throw error;
  }));
let writes = Promise.resolve();

export async function hasImportedWorkspaceToCloud(): Promise<boolean> {
  return Boolean(await dbGet<boolean>('state', CLOUD_IMPORT_KEY) || (!isTauri() && await get(CLOUD_IMPORT_KEY)));
}

export async function loadWorkspace(): Promise<Workspace | undefined> {
  return migrateWorkspace(await (await connect()).load());
}

export function saveWorkspace(workspace: Workspace): Promise<void> {
  // Serialize writes so an older snapshot never overwrites a newer one.
  writes = writes
    .catch(() => {})
    .then(async () => {
      await (await connect()).save(workspace);
    });
  return writes;
}
