import { useEffect, useRef, useState, type ReactNode } from 'react';
import { invoke, isTauri } from '@tauri-apps/api/core';
import { Button } from '../shared/ui/ui';
import { Download } from '../shared/ui/icons';
import { DESKTOP_RELEASES_URL } from '../features/desktop/downloads';
import { activateWebUpdate, watchWebUpdate } from './pwa/update';

type Update = { version?: string; manual?: boolean; apply: () => Promise<void> };

export default function UpdateLayout({ children, beforeApply }: { children: ReactNode; beforeApply: () => Promise<void> }) {
  const [update, setUpdate] = useState<Update | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const actionRef = useRef<HTMLButtonElement>(null);
  const layoutRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const resize = () => {
      const layout = layoutRef.current;
      if (!layout) return;
      // Safari can leave the layout viewport taller than the on-screen keyboard area.
      layout.style.height = window.innerWidth <= 650 && viewport.scale === 1 && viewport.height < window.innerHeight
        ? `${viewport.height}px` : '';
    };
    resize();
    viewport.addEventListener('resize', resize);
    window.addEventListener('resize', resize);
    return () => { viewport.removeEventListener('resize', resize); window.removeEventListener('resize', resize); };
  }, []);

  useEffect(() => {
    if (!import.meta.env.PROD || import.meta.env.MODE === 'demo') return;
    if (!isTauri()) {
      if (!('serviceWorker' in navigator)) return;
      return watchWebUpdate(worker => setUpdate(worker ? { apply: () => activateWebUpdate(worker) } : null));
    }
    if (import.meta.env.VITE_DESKTOP_UPDATER !== 'true') return;

    let stopped = false;
    let checking = false;
    let found: import('@tauri-apps/plugin-updater').Update | null = null;
    const check = async () => {
      if (checking || found || stopped) return;
      checking = true;
      try {
        const manual = await invoke<boolean>('desktop_update_is_manual');
        const updater = await import('@tauri-apps/plugin-updater');
        const candidate = await updater.check({ timeout: 15_000 });
        if (!candidate) return;
        if (stopped) { await candidate.close(); return; }
        found = candidate;
        let installed = false;
        setUpdate({ version: candidate.version, manual, apply: async () => {
          if (manual) {
            const { openUrl } = await import('@tauri-apps/plugin-opener');
            await openUrl(DESKTOP_RELEASES_URL);
            return;
          }
          if (!installed) { await candidate.downloadAndInstall(); installed = true; }
          const { relaunch } = await import('@tauri-apps/plugin-process');
          await relaunch();
        } });
      } catch (reason) {
        console.warn('No se pudo buscar una actualización:', reason);
      } finally { checking = false; }
    };
    void check();
    const timer = setInterval(check, 60 * 60_000);
    window.addEventListener('online', check);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('online', check);
      void found?.close().catch(() => {});
    };
  }, []);

  const apply = async () => {
    if (!update || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!update.manual) {
        try { await beforeApply(); }
        catch { throw new Error('No se pudo guardar el cuaderno en este dispositivo. Reintenta el guardado antes de actualizar.'); }
      }
      await update.apply();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'No se pudo actualizar la app. Reintenta.');
      setDismissed(false);
    } finally { setBusy(false); }
  };

  return (
    <div ref={layoutRef} className="flex h-dvh flex-col overflow-hidden">
      {update && (
        <section aria-label="Actualización de la app" className={`shrink-0 border-b border-line px-3 py-2 sm:px-5 ${dismissed ? 'bg-surface' : 'border-b-2 border-b-primary bg-update'}`}>
          <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-2">
            {!dismissed && (
              <div role="status" className="mr-auto text-sm text-ink">
                <strong>Nueva versión disponible{update.version && ` · ${update.version}`}</strong>
                {update.manual && <span className="block text-xs">Descarga el nuevo instalador para Debian.</span>}
              </div>
            )}
            <Button ref={actionRef} variant="primary" disabled={busy} onClick={() => void apply()}>
              <Download size={16} aria-hidden="true" /> {busy ? 'Actualizando…' : 'Actualizar app'}
            </Button>
            {!dismissed && !busy && (
              <Button variant="text" onClick={() => { setDismissed(true); actionRef.current?.focus(); }}>Ahora no</Button>
            )}
          </div>
          {error && !dismissed && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          {busy && <span role="status" className="sr-only">Actualizando la app…</span>}
        </section>
      )}
      <div className="min-h-0 flex-1 overflow-auto" data-app-content inert={busy}>{children}</div>
    </div>
  );
}
