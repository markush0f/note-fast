import { isTauri } from '@tauri-apps/api/core';
import { apiFetch, currentUser } from '../api/cloud';
import { dbGet, dbPut, dbDelete, saveImportedWorkspace } from '../storage/offline-db';
import { CLOUD_IMPORT_KEY, hasImportedWorkspaceToCloud, loadWorkspace } from '../storage/storage';
import { pruneNoteHistory, readNoteHistory, saveNoteVersion, type NoteVersion } from '../storage/note-history';
import { syncAttachments } from '../storage/attachments';
import { syncNoteFts } from '../storage/search-index';
import { cachedMarkdown } from '../../features/workspace/export/note-markdown';
import { migrateWorkspace, type Notebook, type Workspace } from '../../features/workspace/model/workspace';
import { mergeWorkspaces, same } from '../../features/workspace/model/workspace-merge';
import type { Note } from '../../features/workspace/model/notes';
import {
  extractAttachmentIdsFromBlocks,
  type NoteBlock,
  type StoredChart,
  type StoredSpreadsheet,
} from '../../features/workspace/model/blocks';

export type DeltaSyncNote = Note & { contentMd: string };

export interface WorkspaceDelta {
  notes?: DeltaSyncNote[];
  notebooks?: Notebook[];
  blocks?: NoteBlock[];
  spreadsheets?: StoredSpreadsheet[];
  charts?: StoredChart[];
  deletedNoteIds?: string[];
  deletedNotebookIds?: string[];
  deletedBlockIds?: string[];
  deletedSpreadsheetIds?: string[];
  deletedChartIds?: string[];
  settings?: {
    theme?: Workspace['theme'];
    editorSpacing?: Workspace['editorSpacing'];
    toolbarPosition?: Workspace['toolbarPosition'];
    language?: Workspace['language'];
  };
}

export function computeWorkspaceDelta(previous: Workspace | undefined, next: Workspace): WorkspaceDelta {
  const prevNotes = new Map((previous?.notes ?? []).map(n => [n.id, n]));
  const nextNoteIds = new Set(next.notes.map(n => n.id));
  const nextBlockNoteIds = new Set((next.blocks ?? []).map(b => b.noteId));

  const changedNotes: DeltaSyncNote[] = next.notes
    .filter(note => {
      const old = prevNotes.get(note.id);
      return !old || !same(old, note);
    })
    .map(note => ({
      ...note,
      // When blocks are sent for this note, skip duplicating heavy HTML/MD in user_note.
      ...(nextBlockNoteIds.has(note.id) ? { content: '', contentMd: '' } : { contentMd: cachedMarkdown(note) }),
    }));
  const deletedNoteIds = (previous?.notes ?? []).filter(n => !nextNoteIds.has(n.id)).map(n => n.id);

  const prevBooks = new Map((previous?.notebooks ?? []).map(b => [b.id, b]));
  const nextBookIds = new Set(next.notebooks.map(b => b.id));
  const changedBooks = next.notebooks.filter(book => {
    const old = prevBooks.get(book.id);
    return !old || !same(old, book);
  });
  const deletedNotebookIds = (previous?.notebooks ?? []).filter(b => !nextBookIds.has(b.id)).map(b => b.id);

  const prevBlocks = new Map((previous?.blocks ?? []).map(b => [b.id, b]));
  const nextBlocks = next.blocks ?? [];
  const nextBlockIds = new Set(nextBlocks.map(b => b.id));
  const changedBlocks = nextBlocks.filter(block => {
    const old = prevBlocks.get(block.id);
    return !old || !same(old, block);
  });
  const deletedBlockIds = (previous?.blocks ?? []).filter(b => !nextBlockIds.has(b.id) && nextNoteIds.has(b.noteId)).map(b => b.id);

  const prevSheets = new Map((previous?.spreadsheets ?? []).map(s => [s.id, s]));
  const nextSheets = next.spreadsheets ?? [];
  const nextSheetIds = new Set(nextSheets.map(s => s.id));
  const changedSheets = nextSheets.filter(sheet => {
    const old = prevSheets.get(sheet.id);
    return !old || !same(old, sheet);
  });
  const deletedSpreadsheetIds = (previous?.spreadsheets ?? []).filter(s => !nextSheetIds.has(s.id) && nextNoteIds.has(s.noteId)).map(s => s.id);

  const prevCharts = new Map((previous?.charts ?? []).map(c => [c.id, c]));
  const nextCharts = next.charts ?? [];
  const nextChartIds = new Set(nextCharts.map(c => c.id));
  const changedCharts = nextCharts.filter(chart => {
    const old = prevCharts.get(chart.id);
    return !old || !same(old, chart);
  });
  const deletedChartIds = (previous?.charts ?? []).filter(c => !nextChartIds.has(c.id) && nextNoteIds.has(c.noteId)).map(c => c.id);

  const settingsChanged = !previous
    || previous.theme !== next.theme
    || previous.editorSpacing !== next.editorSpacing
    || previous.language !== next.language
    || !same(previous.toolbarPosition, next.toolbarPosition);

  return {
    ...(changedNotes.length ? { notes: changedNotes } : {}),
    ...(changedBooks.length ? { notebooks: changedBooks } : {}),
    ...(changedBlocks.length ? { blocks: changedBlocks } : {}),
    ...(changedSheets.length ? { spreadsheets: changedSheets } : {}),
    ...(changedCharts.length ? { charts: changedCharts } : {}),
    ...(deletedNoteIds.length ? { deletedNoteIds } : {}),
    ...(deletedNotebookIds.length ? { deletedNotebookIds } : {}),
    ...(deletedBlockIds.length ? { deletedBlockIds } : {}),
    ...(deletedSpreadsheetIds.length ? { deletedSpreadsheetIds } : {}),
    ...(deletedChartIds.length ? { deletedChartIds } : {}),
    ...(settingsChanged ? {
      settings: {
        ...(next.theme ? { theme: next.theme } : {}),
        ...(next.editorSpacing ? { editorSpacing: next.editorSpacing } : {}),
        ...(next.toolbarPosition ? { toolbarPosition: next.toolbarPosition } : {}),
        ...(next.language ? { language: next.language } : {}),
      },
    } : {}),
  };
}

export interface OfflineUser { id: string; name: string; email: string; }
interface RecordState { workspace: Workspace; base: Workspace; revision: number; }
export type SyncStatus = 'saving' | 'saved' | 'offline' | 'syncing' | 'attachments' | 'error';
const EMPTY: Workspace = { version: 5, notes: [], notebooks: [], blocks: [], spreadsheets: [], charts: [] };
export async function rememberUser(user: OfflineUser) { await dbPut('state', 'active-user', user); await dbDelete('state', 'pending-signout'); }
export async function forgetUser(offline = false) { if (offline) await dbPut('state', 'pending-signout', true); await dbDelete('state', 'active-user'); }
export async function hasPendingSignout() { return dbGet<boolean>('state', 'pending-signout'); }
export async function finishSignout() { await dbDelete('state', 'pending-signout'); }
export async function cachedUser() { return dbGet<OfflineUser>('state', 'active-user'); }

async function remoteState(owner: string): Promise<{ workspace: Workspace | undefined; revision: number; delta: boolean }> {
  const response = await apiFetch('/api/sync', { cache: 'no-store', headers: { 'X-Notebook-User': owner } });
  if (!response.ok) throw new Error(response.status === 401 ? 'unauthorized' : 'No se pudo descargar el cuaderno.');
  const value = await response.json();
  if (!Number.isInteger(value.revision) || value.revision < 0) throw new Error('Revisión del servidor no válida.');
  return { workspace: value.workspace === null ? undefined : migrateWorkspace(value.workspace), revision: value.revision, delta: Boolean(value.delta) };
}

export class OfflineNotebook {
  private state: RecordState;
  private writes = Promise.resolve();
  private writing = false;
  private syncing = false;
  private historyWrites = Promise.resolve();
  private historyError = false;
  private lastCheckpoint = new Map<string, number>();
  private stopped = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private release: (() => void) | undefined;
  private lastError = '';
  private generation = 0;
  private persisted = 0;
  private constructor(
    readonly user: OfflineUser,
    state: RecordState,
    private readonly changed: (workspace: Workspace) => void,
    private readonly status: (status: SyncStatus, message?: string) => void,
  ) { this.state = state; }

  static async open(
    user: OfflineUser,
    fallback: () => Promise<Workspace>,
    changed: (workspace: Workspace) => void,
    status: (status: SyncStatus, message?: string) => void,
  ): Promise<OfflineNotebook> {
    let release = () => {};
    if (navigator.locks) {
      await new Promise<void>(resolve => {
        void navigator.locks.request(`ntbk-account-${user.id}`, { mode: 'exclusive' }, () => new Promise<void>(done => { release = done; resolve(); }));
      });
    }
    try {
      let stored = await dbGet<RecordState>('state', `workspace:${user.id}`);
      if (stored) {
        const workspace = migrateWorkspace(stored.workspace);
        const base = migrateWorkspace(stored.base);
        if (!workspace || !base) throw new Error('Los datos locales están dañados o son de una versión incompatible. Usa otro navegador o borra los datos del sitio tras comprobar que tu cuenta está sincronizada.');
        stored = { ...stored, workspace, base };
      } else {
        const remote = await remoteState(user.id);
        const initialize = async () => {
          const legacy = !remote.workspace && !(await hasImportedWorkspaceToCloud()) ? await loadWorkspace() : undefined;
          const record = { workspace: remote.workspace ?? legacy ?? await fallback(), base: remote.workspace ?? EMPTY, revision: remote.revision };
          if (legacy) await saveImportedWorkspace(`workspace:${user.id}`, record, CLOUD_IMPORT_KEY);
          else await dbPut('state', `workspace:${user.id}`, record);
          return record;
        };
        stored = !remote.workspace && navigator.locks
          ? await navigator.locks.request('ntbk-legacy-import', { mode: 'exclusive' }, initialize)
          : await initialize();
      }
      const notebook = new OfflineNotebook(user, stored, changed, status);
      notebook.release = release;
      if (isTauri()) {
        for (const note of stored.workspace.notes) void syncNoteFts(note).catch(() => {});
      }
      return notebook;
    } catch (error) { release(); throw error; }
  }

  get workspace() { return this.state.workspace; }
  get localWritesPending() { return this.generation !== this.persisted; }
  get pending() { return this.localWritesPending || !same(this.state.workspace, this.state.base); }
  get error() { return this.lastError; }
  private persist(): Promise<void> {
    this.generation++;
    if (!this.writing) {
      this.writing = true;
      this.writes = this.writeLatest();
    }
    return this.writes;
  }
  private async writeLatest() {
    try {
      while (this.localWritesPending) {
        const generation = this.generation;
        await dbPut('state', `workspace:${this.user.id}`, structuredClone(this.state));
        this.persisted = generation;
      }
    } finally { this.writing = false; }
  }
  private queueHistory(write: () => Promise<void>) {
    const result = this.historyWrites.then(write);
    this.historyWrites = result.catch(() => { this.historyError = true; });
    return result;
  }
  async history(noteId: string) {
    await this.historyWrites;
    return { versions: (await readNoteHistory(this.user.id)).filter(version => version.noteId === noteId), incomplete: this.historyError };
  }
  async restoreVersion(version: NoteVersion) {
    const before = this.state.workspace.notes.find(note => note.id === version.noteId && !note.deletedAt);
    if (!before || this.stopped) throw new Error('La nota ya no está disponible.');
    await this.queueHistory(() => saveNoteVersion(this.user.id, before, new Set(this.state.workspace.notes.map(note => note.id))));
    if (this.stopped || !this.state.workspace.notes.includes(before)) throw new Error('La nota cambió. Vuelve a abrir el historial.');
    this.lastCheckpoint.set(before.id, Date.now());
    this.update(workspace => ({
      ...workspace,
      notes: workspace.notes.map(note => note === before
        ? { ...note, title: version.title, content: version.content, updatedAt: new Date().toISOString() } : note),
      // Remove stale normalized blocks for the restored note so server/editor regenerates them from the restored content.
      ...(workspace.blocks ? { blocks: workspace.blocks.filter(b => b.noteId !== before.id) } : {}),
    }));
    await this.flush();
  }
  update(action: Workspace | ((previous: Workspace) => Workspace)) {
    if (this.stopped) return;
    const before = this.state.workspace;
    const next = typeof action === 'function' ? action(before) : action;
    if (before.notes !== next.notes) {
      const notes = new Map(next.notes.map(note => [note.id, note]));
      const now = Date.now();
      let removed = false;
      for (const previous of before.notes) {
        const note = notes.get(previous.id);
        if (!note) { removed = true; this.lastCheckpoint.delete(previous.id); continue; }
        if (previous.title === note.title && previous.content === note.content) continue;
        void syncNoteFts(note).catch(() => {});
        if (now - (this.lastCheckpoint.get(note.id) ?? -Infinity) < 60_000) continue;
        this.lastCheckpoint.set(note.id, now);
        void this.queueHistory(() => saveNoteVersion(this.user.id, previous, new Set(notes.keys()))).catch(() => {
          this.lastCheckpoint.delete(note.id);
        });
      }
      if (removed) void this.queueHistory(() => pruneNoteHistory(this.user.id, new Set(notes.keys()))).catch(() => {});
    }
    this.state.workspace = next;
    this.changed(this.state.workspace);
    this.status('saving');
    const write = this.persist();
    const generation = this.generation;
    void write.then(() => {
      if (this.stopped || generation !== this.generation) return;
      this.status(navigator.onLine ? 'syncing' : 'offline');
      clearTimeout(this.timer);
      this.timer = setTimeout(() => { void this.sync(); }, 500);
    }).catch(() => {
      if (!this.stopped && generation === this.generation) this.status('error', 'No se pudo guardar en este dispositivo. No cierres la pestaña; libera espacio y reintenta.');
    });
  }

  async sync() {
    if (this.stopped || this.syncing) return;
    if (!navigator.onLine) { this.status(this.generation === this.persisted ? 'offline' : 'error', this.generation === this.persisted ? undefined : 'El guardado local aún no ha terminado. Reintenta antes de cerrar la pestaña.'); return; }
    this.syncing = true;
    this.status('syncing');
    try {
      await this.writes;
      // A cookie changed in another tab must never upload this account's notebook to another user.
      const user = await currentUser();
      if (user.id !== this.user.id) throw new Error('La cuenta del servidor ha cambiado. Cierra sesión antes de continuar.');
      for (let attempt = 0; attempt < 4; attempt++) {
        if (this.stopped) return;
        const snapshot = this.state.workspace;
        const base = this.state.base;
        const remote = await remoteState(this.user.id);
        const merged = mergeWorkspaces(base, snapshot, remote.workspace ?? EMPTY);
        let revision = remote.revision;
        if (!same(merged, remote.workspace)) {
          let response: Response;
          if (remote.delta) {
            const delta = computeWorkspaceDelta(remote.workspace, merged);
            response = await apiFetch('/api/sync/delta', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', 'If-Match': String(revision), 'X-Notebook-User': this.user.id },
              body: JSON.stringify(delta),
            });
          } else {
            response = await apiFetch('/api/sync', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json', 'If-Match': String(revision), 'X-Notebook-User': this.user.id },
              body: JSON.stringify(merged),
            });
          }
          if (response.status === 409) continue;
          if (!response.ok) throw new Error(response.status === 401 ? 'unauthorized' : response.status === 413 ? 'El cuaderno supera el límite de 5 MiB. Reduce su contenido.' : 'No se pudo sincronizar el cuaderno.');
          revision = (await response.json()).revision;
        }
        if (this.stopped) return;
        this.state = { workspace: mergeWorkspaces(snapshot, this.state.workspace, merged), base: merged, revision };
        await this.persist();
        this.changed(this.state.workspace);
        let attachmentError = '';
        try {
          const blockAttachmentMarkup = extractAttachmentIdsFromBlocks(merged.blocks ?? [])
            .map(id => `<div data-attachment-id="${id}"></div>`)
            .join('');
          await syncAttachments(merged.notes.map(note => note.content).join('') + blockAttachmentMarkup, this.user.id);
        } catch (error) {
          attachmentError = error instanceof Error ? error.message : 'No se pudieron sincronizar los adjuntos.';
        }
        if (this.stopped) return;
        if (this.pending) continue;
        this.lastError = '';
        this.status(attachmentError ? 'attachments' : 'saved', attachmentError || undefined);
        return;
      }
      throw new Error('Hay cambios simultáneos. Tus cambios están guardados localmente; reintenta la sincronización.');
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : 'No se pudo sincronizar.';
      if (this.lastError === 'unauthorized') this.lastError = 'La sesión ha caducado. Tus cambios siguen en este dispositivo. Inicia sesión de nuevo para sincronizarlos.';
      if (!this.stopped) this.status(navigator.onLine ? 'error' : 'offline', this.lastError);
    } finally { this.syncing = false; }
  }
  async flush() {
    let writes: Promise<void>;
    do { writes = this.writes; await Promise.all([writes, this.historyWrites]); } while (writes !== this.writes);
  }
  retry() {
    void this.persist().then(() => this.sync()).catch(() => this.status('error', 'No se pudo guardar localmente. Libera espacio y reintenta.'));
  }
  stop() { this.stopped = true; clearTimeout(this.timer); void Promise.allSettled([this.writes, this.historyWrites]).then(() => this.release?.()); }
}
