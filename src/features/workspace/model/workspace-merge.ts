import { type Workspace, type Notebook } from './workspace';
import type { Note } from './notes';
import type { NoteBlock, StoredChart, StoredSpreadsheet } from './blocks';

function canonical(value: unknown): string | undefined {
  return JSON.stringify(value, (_key, item: unknown) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);
}
export function same(a: unknown, b: unknown): boolean { return canonical(a) === canonical(b); }
function conflictId(note: Note): string {
  const text = canonical(note)!;
  const hex = [2166136261, 3339675911, 2246822519, 3266489917].map(seed => {
    let hash = seed;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
}

function mergeEntitiesById<T extends { id: string }>(
  baseList: T[] | undefined,
  localList: T[] | undefined,
  remoteList: T[] | undefined,
): T[] | undefined {
  if (baseList === undefined && localList === undefined && remoteList === undefined) return undefined;
  const beforeMap = new Map((baseList ?? []).map(item => [item.id, item]));
  const localMap = new Map((localList ?? []).map(item => [item.id, item]));
  const remoteMap = new Map((remoteList ?? []).map(item => [item.id, item]));
  const merged: T[] = [];
  for (const id of new Set([...localMap.keys(), ...remoteMap.keys(), ...beforeMap.keys()])) {
    const before = beforeMap.get(id), ours = localMap.get(id), theirs = remoteMap.get(id);
    if (same(ours, theirs) || same(theirs, before)) { if (ours) merged.push(ours); }
    else if (same(ours, before)) { if (theirs) merged.push(theirs); }
    else { if (ours) merged.push(ours); else if (theirs) merged.push(theirs); }
  }
  return merged;
}

export function mergeWorkspaces(base: Workspace, local: Workspace, remote: Workspace): Workspace {
  const notes: Note[] = [];
  const conflictNoteMap = new Map<string, string>(); // original noteId -> conflict copy noteId
  const beforeNotes = new Map(base.notes.map(note => [note.id, note]));
  const localNotes = new Map(local.notes.map(note => [note.id, note]));
  const remoteNotes = new Map(remote.notes.map(note => [note.id, note]));
  for (const id of new Set([...localNotes.keys(), ...remoteNotes.keys(), ...beforeNotes.keys()])) {
    const before = beforeNotes.get(id), ours = localNotes.get(id), theirs = remoteNotes.get(id);
    if (same(ours, theirs) || same(theirs, before)) { if (ours) notes.push(ours); }
    else if (same(ours, before)) { if (theirs) notes.push(theirs); }
    else {
      if (theirs) notes.push(theirs);
      if (ours) {
        const { deletedAt: _deletedAt, ...copy } = ours;
        const cid = conflictId(ours);
        if (!remoteNotes.has(cid)) {
          notes.push({ ...copy, id: cid, title: `${ours.title || 'Sin título'} (conflicto)` });
          conflictNoteMap.set(ours.id, cid);
        }
      }
    }
  }
  const notebooks: Notebook[] = [];
  const beforeBooks = new Map(base.notebooks.map(book => [book.id, book]));
  const localBooks = new Map(local.notebooks.map(book => [book.id, book]));
  const remoteBooks = new Map(remote.notebooks.map(book => [book.id, book]));
  for (const id of new Set([...localBooks.keys(), ...remoteBooks.keys(), ...beforeBooks.keys()])) {
    const before = beforeBooks.get(id), ours = localBooks.get(id), theirs = remoteBooks.get(id);
    if (!ours && !theirs) continue;
    if (!ours) { if (same(theirs, before)) continue; notebooks.push(theirs!); continue; }
    if (!theirs || same(ours, theirs) || same(theirs, before)) { notebooks.push(ours); continue; }
    if (same(ours, before)) { notebooks.push(theirs); continue; }
    const merged = { ...theirs } as Notebook;
    for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(ours), ...Object.keys(theirs)])) {
      const oldValue = before?.[key as keyof Notebook];
      const ourValue = ours[key as keyof Notebook];
      const theirValue = theirs[key as keyof Notebook];
      const value = same(ourValue, theirValue) || same(theirValue, oldValue) ? ourValue : same(ourValue, oldValue) ? theirValue : ourValue;
      if (value === undefined) delete (merged as unknown as Record<string, unknown>)[key];
      else (merged as unknown as Record<string, unknown>)[key] = value;
    }
    notebooks.push(merged);
  }
  const validIds = new Set(notebooks.filter(book => !book.deletedAt).map(book => book.id));
  const defaultId = notebooks.find(book => !book.deletedAt)?.id;
  const normalized = notes.map(note => validIds.has(note.notebookId) || !defaultId ? note : { ...note, notebookId: defaultId });
  const liveNoteIds = new Set(normalized.map(note => note.id));

  // Merge normalized blocks, spreadsheets, and charts independently
  let blocks: NoteBlock[] | undefined = mergeEntitiesById(base.blocks, local.blocks, remote.blocks);
  if (blocks) {
    if (conflictNoteMap.size && local.blocks?.length) {
      for (const [origId, copyId] of conflictNoteMap) {
        const origBlocks = local.blocks.filter(b => b.noteId === origId);
        for (const b of origBlocks) {
          blocks.push({ ...b, id: `${copyId}:${b.position}`, noteId: copyId });
        }
      }
    }
    blocks = blocks.filter(b => liveNoteIds.has(b.noteId));
  }

  let spreadsheets: StoredSpreadsheet[] | undefined = mergeEntitiesById(base.spreadsheets, local.spreadsheets, remote.spreadsheets);
  if (spreadsheets) spreadsheets = spreadsheets.filter(s => liveNoteIds.has(s.noteId));

  let charts: StoredChart[] | undefined = mergeEntitiesById(base.charts, local.charts, remote.charts);
  if (charts) charts = charts.filter(c => liveNoteIds.has(c.noteId));

  const version: 4 | 5 = (base.version === 5 || local.version === 5 || remote.version === 5 || blocks !== undefined || spreadsheets !== undefined || charts !== undefined) ? 5 : 4;
  const language = local.language === base.language ? remote.language : local.language;
  return {
    version,
    notes: normalized,
    notebooks,
    ...(blocks !== undefined ? { blocks } : {}),
    ...(spreadsheets !== undefined ? { spreadsheets } : {}),
    ...(charts !== undefined ? { charts } : {}),
    theme: same(local.theme, base.theme) ? remote.theme : local.theme,
    editorSpacing: local.editorSpacing === base.editorSpacing ? remote.editorSpacing : local.editorSpacing,
    toolbarPosition: same(local.toolbarPosition, base.toolbarPosition) ? remote.toolbarPosition : local.toolbarPosition,
    ...(language !== undefined ? { language } : {}),
  };
}
