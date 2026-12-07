import { useEffect, useState } from 'react';
import type { OfflineNotebook } from '../../../infrastructure/sync/offline-sync';
import type { NoteVersion } from '../../../infrastructure/storage/note-history';
import Dialog from '../../../shared/ui/Dialog';
import { Button } from '../../../shared/ui/ui';
import { plainText, type Note } from '../model/notes';

export default function NoteHistoryDialog({ note, notebook, onClose }: { note: Note; notebook: OfflineNotebook; onClose: () => void }) {
  const [versions, setVersions] = useState<NoteVersion[] | null>(null);
  const [versionId, setVersionId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void notebook.history(note.id).then(result => {
      if (!active) return;
      setVersions(result.versions);
      setVersionId(result.versions[0]?.id ?? '');
      if (result.incomplete) setError('No se pudieron guardar algunas versiones en este dispositivo.');
    }).catch(() => { if (active) { setVersions([]); setError('No se pudo leer el historial.'); } });
    return () => { active = false; };
  }, [note.id, notebook]);
  const version = versions?.find(item => item.id === versionId);
  return <Dialog wide title="Historial de la nota" description="Compara versiones guardadas en este dispositivo. Restaurar una versión guarda antes la actual." onClose={() => { if (!busy) onClose(); }}>
    {!versions ? <p role="status" className="mt-4 text-sm">Cargando historial…</p> : !versions.length && !error ? <p className="mt-4 text-sm">Todavía no hay versiones anteriores.</p> : null}
    {version && <>
      <label className="my-4 flex flex-wrap items-center gap-2 text-sm">Versión guardada
        <select value={versionId} disabled={busy} onChange={event => setVersionId(event.target.value)} className="rounded border border-line bg-surface px-2 py-1">
          {versions!.map(item => <option key={item.id} value={item.id}>{new Date(item.updatedAt).toLocaleString('es')} · {item.title || 'Sin título'}</option>)}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        {[['Actual', note], ['Versión guardada', version]].map(([label, item]) => {
          const page = item as Pick<Note, 'title' | 'content'>;
          return <section key={String(label)} className="min-w-0 rounded border border-line p-3">
            <h3 className="text-xs font-semibold text-muted">{String(label)}</h3>
            <p className="my-2 break-words font-semibold">{page.title || 'Sin título'}</p>
            <p className="max-h-64 overflow-auto whitespace-pre-wrap break-words text-sm" tabIndex={0}>{plainText(page.content) || 'Nota vacía'}</p>
          </section>;
        })}
      </div>
    </>}
    {error && <p role="alert" className="mt-3 text-sm text-danger">{error}</p>}
    <div className="mt-4 flex flex-wrap justify-end gap-2">
      <Button disabled={busy} onClick={onClose}>Cerrar</Button>
      {version && <Button variant="primary" disabled={busy} onClick={() => {
        setBusy(true); setError('');
        void notebook.restoreVersion(version).then(onClose).catch(reason => {
          setError(reason instanceof Error ? reason.message : 'No se pudo restaurar la versión.');
          setBusy(false);
        });
      }}>{busy ? 'Restaurando…' : 'Restaurar esta versión'}</Button>}
    </div>
  </Dialog>;
}
