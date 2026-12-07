import type { Note } from '../../features/workspace/model/notes';
import { dbGet, dbPut } from './offline-db';

export type NoteVersion = Pick<Note, 'title' | 'content' | 'updatedAt'> & { id: string; noteId: string };
const MAX_BYTES = 8 * 1024 * 1024;
const key = (owner: string) => `history:${owner}`;

export async function readNoteHistory(owner: string): Promise<NoteVersion[]> {
  return await dbGet<NoteVersion[]>('state', key(owner)) ?? [];
}

export async function saveNoteVersion(owner: string, note: Note, liveIds: ReadonlySet<string>) {
  const history = (await readNoteHistory(owner)).filter(version => liveIds.has(version.noteId));
  const latest = history.find(version => version.noteId === note.id);
  if (latest?.content === note.content && latest.title === note.title) return;
  const snapshot = { id: crypto.randomUUID(), noteId: note.id, title: note.title, content: note.content, updatedAt: note.updatedAt };
  const counts = new Map<string, number>();
  let bytes = 2;
  const retained = [snapshot, ...history].filter(version => {
    const count = counts.get(version.noteId) ?? 0;
    if (count >= 12) return false;
    const size = new Blob([JSON.stringify(version)]).size + 1;
    if (version === snapshot && bytes + size > MAX_BYTES) throw new Error('Esta versión supera el espacio reservado al historial.');
    if (bytes + size > MAX_BYTES) return false;
    bytes += size;
    counts.set(version.noteId, count + 1);
    return true;
  });
  await dbPut('state', key(owner), retained);
}

export async function pruneNoteHistory(owner: string, liveIds: ReadonlySet<string>) {
  const history = await readNoteHistory(owner);
  const retained = history.filter(version => liveIds.has(version.noteId));
  if (retained.length !== history.length) await dbPut('state', key(owner), retained);
}
