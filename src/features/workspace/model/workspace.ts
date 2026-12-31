import type { Note } from './notes';
import {
  extractLegacyPayloadsFromHtml,
  isValidNoteBlock,
  isValidStoredChart,
  isValidStoredSpreadsheet,
  type NoteBlock,
  type StoredChart,
  type StoredSpreadsheet,
} from './blocks';
import { isEditorSpacing, type EditorSpacing } from '../../editor/formatting/editor-spacing';
import { isTheme, type Theme } from '../../../shared/theme/theme';
import { isLanguage, type Language } from '../../../shared/i18n/languages';
import { isToolbarPlacement, type ToolbarPlacement } from '../../editor/toolbar/editor-layout';
import { isItemIconId, normalizeItemIcon, type ItemIconId, type ItemTarget } from '../icons/item-icons';

export interface Notebook {
  id: string;
  name: string;
  description: string;
  icon?: ItemIconId;
  deletedAt?: string;
}
export const DEFAULT_NOTEBOOK_ID = '00000000-0000-4000-8000-000000000001';
export const DEFAULT_NOTEBOOK_NAME = 'General';
export const TRASH_DAYS = 30;
const TRASH_MS = TRASH_DAYS * 24 * 60 * 60 * 1000;
export interface Workspace {
  version: 4 | 5;
  notes: Note[];
  notebooks: Notebook[];
  blocks?: NoteBlock[];
  spreadsheets?: StoredSpreadsheet[];
  charts?: StoredChart[];
  toolbarPosition?: ToolbarPlacement;
  theme?: Theme;
  editorSpacing?: EditorSpacing;
  language?: Language;
}

export function createNotebook(name: string, description = ''): Notebook {
  return { id: crypto.randomUUID(), name: name.trim(), description: description.trim() };
}

function pruneOrphanedEntities(workspace: Workspace): Workspace {
  const liveNoteIds = new Set(workspace.notes.map(note => note.id));
  const blocks = workspace.blocks ? workspace.blocks.filter(b => liveNoteIds.has(b.noteId)) : undefined;
  const spreadsheets = workspace.spreadsheets ? workspace.spreadsheets.filter(s => liveNoteIds.has(s.noteId)) : undefined;
  const charts = workspace.charts ? workspace.charts.filter(c => liveNoteIds.has(c.noteId)) : undefined;
  return {
    ...workspace,
    ...(blocks !== undefined ? { blocks } : {}),
    ...(spreadsheets !== undefined ? { spreadsheets } : {}),
    ...(charts !== undefined ? { charts } : {}),
  };
}

/** Migrate legacy folders and embedded block payloads to normalized notebooks/blocks/spreadsheets/charts. */
export function migrateWorkspace(value: unknown): Workspace | undefined {
  if (value === undefined) return undefined;
  const legacyArray = Array.isArray(value);
  const source = value as (Record<string, unknown> & { version?: number }) | null;
  if (!legacyArray && (!source || ![2, 3, 4, 5].includes(source.version ?? 0) || !Array.isArray(source.notes))) {
    throw new Error('Formato de cuaderno no compatible');
  }
  const rawNotes = (legacyArray ? value : source!.notes) as Record<string, unknown>[];
  const notesValid = rawNotes.every(note => note && typeof note.id === 'string' && typeof note.title === 'string' && typeof note.content === 'string' && typeof note.favorite === 'boolean' && typeof note.createdAt === 'string' && typeof note.updatedAt === 'string' && (note.deletedAt === undefined || typeof note.deletedAt === 'string'));
  if (!notesValid) throw new Error('Datos del cuaderno no válidos');
  if (new Set(rawNotes.map(note => note.id)).size !== rawNotes.length) throw new Error('Identificadores duplicados');

  let notebooks: Notebook[];
  if (!legacyArray && (source!.version === 4 || source!.version === 5)) {
    if (!Array.isArray(source!.notebooks)) throw new Error('Datos de cuadernos no válidos');
    notebooks = source!.notebooks as Notebook[];
    if (notebooks.some(book => !book || typeof book.id !== 'string' || typeof book.name !== 'string' || typeof book.description !== 'string' || (book.deletedAt !== undefined && typeof book.deletedAt !== 'string'))) throw new Error('Datos de cuadernos no válidos');
    if (new Set(notebooks.map(book => book.id)).size !== notebooks.length) throw new Error('Identificadores duplicados');
  } else {
    const oldFolders = legacyArray ? [] : Array.isArray(source!.folders) ? source!.folders as Record<string, unknown>[] : [];
    if (oldFolders.some(folder => !folder || typeof folder.id !== 'string' || typeof folder.name !== 'string' || (folder.parentId !== null && typeof folder.parentId !== 'string') || (folder.deletedAt !== undefined && typeof folder.deletedAt !== 'string'))) throw new Error('Datos de carpetas no válidos');
    if (new Set(oldFolders.map(folder => folder.id)).size !== oldFolders.length) throw new Error('Identificadores duplicados');
    notebooks = oldFolders.map(folder => ({
      id: String(folder.id), name: String(folder.name).slice(0, 120), description: '',
      ...normalizeItemIcon({ icon: folder.icon }) as { icon?: ItemIconId },
      ...(typeof folder.deletedAt === 'string' ? { deletedAt: folder.deletedAt } : {}),
    }));
    const hasRoot = rawNotes.some(note => note.folderId == null);
    if (hasRoot || notebooks.length === 0) notebooks.unshift({
      id: DEFAULT_NOTEBOOK_ID,
      name: DEFAULT_NOTEBOOK_NAME,
      description: '',
    });
  }
  if (notebooks.length === 0 && rawNotes.length > 0) notebooks.push({ id: DEFAULT_NOTEBOOK_ID, name: DEFAULT_NOTEBOOK_NAME, description: '' });
  const notebookIds = new Set(notebooks.map(book => book.id));
  const oldFolderIds = new Set((!legacyArray && Array.isArray(source!.folders) ? source!.folders as Record<string, unknown>[] : []).map(folder => folder.id));

  const extractedSpreadsheets: StoredSpreadsheet[] = [];
  const extractedCharts: StoredChart[] = [];

  const notes: Note[] = rawNotes.map(raw => {
    const oldId = typeof raw.notebookId === 'string' ? raw.notebookId : typeof raw.folderId === 'string' ? raw.folderId : null;
    const notebookId = oldId && notebookIds.has(oldId) ? oldId : oldId && oldFolderIds.has(oldId) ? oldId : notebooks[0]!.id;
    const { folderId: _folderId, ...rest } = raw;
    const noteId = String(raw.id);
    const updatedAt = String(raw.updatedAt);
    const { cleanHtml, spreadsheets, charts } = extractLegacyPayloadsFromHtml(noteId, String(raw.content), updatedAt);
    extractedSpreadsheets.push(...spreadsheets);
    extractedCharts.push(...charts);
    return {
      ...normalizeItemIcon(rest as unknown as Note),
      content: cleanHtml,
      notebookId,
      ...(typeof raw.deletedAt === 'string' ? { deletedAt: raw.deletedAt } : {}),
    };
  });

  const blocks = !legacyArray && Array.isArray(source!.blocks)
    ? source!.blocks.filter(isValidNoteBlock)
    : undefined;

  const incomingSpreadsheets = !legacyArray && Array.isArray(source!.spreadsheets)
    ? source!.spreadsheets.filter(isValidStoredSpreadsheet)
    : [];
  const sheetMap = new Map<string, StoredSpreadsheet>();
  for (const s of [...extractedSpreadsheets, ...incomingSpreadsheets]) sheetMap.set(s.id, s);

  const incomingCharts = !legacyArray && Array.isArray(source!.charts)
    ? source!.charts.filter(isValidStoredChart)
    : [];
  const chartMap = new Map<string, StoredChart>();
  for (const c of [...extractedCharts, ...incomingCharts]) chartMap.set(c.id, c);

  const hasNormalized = source?.version === 5
    || blocks !== undefined
    || sheetMap.size > 0
    || chartMap.size > 0
    || (!legacyArray && (Array.isArray(source!.spreadsheets) || Array.isArray(source!.charts)));

  return {
    version: hasNormalized ? 5 : 4,
    notes,
    notebooks: notebooks.map(book => normalizeItemIcon(book)),
    ...(blocks !== undefined ? { blocks } : {}),
    ...(hasNormalized || sheetMap.size > 0 ? { spreadsheets: [...sheetMap.values()] } : {}),
    ...(hasNormalized || chartMap.size > 0 ? { charts: [...chartMap.values()] } : {}),
    ...(isTheme(source?.theme) ? { theme: source.theme } : {}),
    ...(isEditorSpacing(source?.editorSpacing) ? { editorSpacing: source.editorSpacing } : {}),
    ...(isToolbarPlacement(source?.toolbarPosition) ? { toolbarPosition: source.toolbarPosition } : {}),
    ...(isLanguage(source?.language) ? { language: source.language } : {}),
  };
}

export function setItemIcon(workspace: Workspace, target: ItemTarget, icon: ItemIconId | null): Workspace {
  if (icon !== null && !isItemIconId(icon)) return workspace;
  if (target.kind === 'note') return { ...workspace, notes: workspace.notes.map(item => {
    if (item.id !== target.id) return item;
    const next = { ...item }; if (icon === null) delete next.icon; else next.icon = icon; return next;
  }) };
  return { ...workspace, notebooks: workspace.notebooks.map(item => {
    if (item.id !== target.id) return item;
    const next = { ...item }; if (icon === null) delete next.icon; else next.icon = icon; return next;
  }) };
}

export function moveNote(workspace: Workspace, noteId: string, notebookId: string): Workspace {
  if (!workspace.notebooks.some(book => book.id === notebookId && !book.deletedAt)) return workspace;
  const note = workspace.notes.find(item => item.id === noteId);
  if (!note || note.notebookId === notebookId) return workspace;
  return { ...workspace, notes: workspace.notes.map(item => item.id === noteId ? { ...item, notebookId, updatedAt: new Date().toISOString() } : item) };
}
export function trashNote(workspace: Workspace, id: string, deletedAt = new Date().toISOString()): Workspace {
  if (!workspace.notes.some(item => item.id === id && !item.deletedAt)) return workspace;
  return { ...workspace, notes: workspace.notes.map(item => item.id === id ? { ...item, deletedAt } : item) };
}
export function trashNotebook(workspace: Workspace, id: string, deletedAt = new Date().toISOString()): Workspace {
  if (!workspace.notebooks.some(item => item.id === id && !item.deletedAt)) return workspace;
  return {
    ...workspace,
    notebooks: workspace.notebooks.map(item => item.id === id ? { ...item, deletedAt } : item),
    notes: workspace.notes.map(item => item.notebookId === id && !item.deletedAt ? { ...item, deletedAt } : item),
  };
}
function withoutDeletedAt<T extends { deletedAt?: string }>(item: T): T { const next = { ...item }; delete next.deletedAt; return next; }
export function restoreNote(workspace: Workspace, id: string): Workspace {
  if (!workspace.notes.some(item => item.id === id && item.deletedAt)) return workspace;
  return { ...workspace, notes: workspace.notes.map(item => {
    if (item.id !== id) return item;
    const next = withoutDeletedAt(item);
    if (!workspace.notebooks.some(book => book.id === item.notebookId && !book.deletedAt)) next.notebookId = workspace.notebooks.find(book => !book.deletedAt)?.id ?? DEFAULT_NOTEBOOK_ID;
    return next;
  }) };
}
export function restoreNotebook(workspace: Workspace, id: string): Workspace {
  const book = workspace.notebooks.find(item => item.id === id && item.deletedAt);
  if (!book?.deletedAt) return workspace;
  const deletedAt = book.deletedAt;
  return {
    ...workspace,
    notebooks: workspace.notebooks.map(item => item.id === id ? withoutDeletedAt(item) : item),
    notes: workspace.notes.map(item => item.notebookId === id && item.deletedAt === deletedAt ? withoutDeletedAt(item) : item),
  };
}
export function deleteForever(workspace: Workspace, target: { kind: 'note' | 'notebook'; id: string }): Workspace {
  if (target.kind === 'note') {
    if (!workspace.notes.some(note => note.id === target.id && note.deletedAt)) return workspace;
    return pruneOrphanedEntities({ ...workspace, notes: workspace.notes.filter(note => note.id !== target.id) });
  }
  if (!workspace.notebooks.some(book => book.id === target.id && book.deletedAt)) return workspace;
  return pruneOrphanedEntities({
    ...workspace,
    notebooks: workspace.notebooks.filter(book => book.id !== target.id),
    notes: workspace.notes.filter(note => !(note.notebookId === target.id && note.deletedAt)),
  });
}
export function emptyTrash(workspace: Workspace): Workspace {
  const removed = new Set(workspace.notebooks.filter(book => book.deletedAt).map(book => book.id));
  const notebooks = workspace.notebooks.filter(book => !book.deletedAt);
  const notes = workspace.notes.filter(note => !note.deletedAt).map(note => removed.has(note.notebookId) ? { ...note, notebookId: notebooks[0]?.id ?? DEFAULT_NOTEBOOK_ID } : note);
  if (notebooks.length === workspace.notebooks.length && notes.length === workspace.notes.length) return workspace;
  return pruneOrphanedEntities({ ...workspace, notebooks, notes });
}
export function purgeTrash(workspace: Workspace, now = Date.now()): Workspace {
  const expired = (date?: string) => { if (!date) return false; const time = Date.parse(date); return Number.isFinite(time) && now - time >= TRASH_MS; };
  const removed = new Set(workspace.notebooks.filter(book => expired(book.deletedAt)).map(book => book.id));
  const notebooks = workspace.notebooks.filter(book => !removed.has(book.id));
  const notes = workspace.notes.filter(note => !expired(note.deletedAt) && !(note.deletedAt && removed.has(note.notebookId)));
  if (notebooks.length === workspace.notebooks.length && notes.length === workspace.notes.length) return workspace;
  return pruneOrphanedEntities({ ...workspace, notebooks, notes });
}
