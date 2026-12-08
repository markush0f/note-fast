import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { version as webVersion } from "../../../../package.json";
import { getServerURL } from "../../../infrastructure/api/cloud";
import { importBackup } from "../../workspace/export/backup";
import { THEMES, type Theme } from "../../../shared/theme/theme";
import type { Workspace } from "../../workspace/model/workspace";
import { EDITOR_SPACINGS, type EditorSpacing } from '../../editor/formatting/editor-spacing';
import ChatGPTSettings from './ChatGPTSettings';
import DesktopDownload from "../../desktop/DesktopDownload";
import Dialog from "../../../shared/ui/Dialog";
import { Download, HalfMoon, SunLight } from "../../../shared/ui/icons";
import { Button } from "../../../shared/ui/ui";

interface Props {
  userId?: string;
  chatGPTResult?: string | null;
  onChatGPTChange?: () => void;
  theme: Theme;
  editorSpacing: EditorSpacing;
  onEditorSpacingChange: (spacing: EditorSpacing) => void;
  onThemeChange: (theme: Theme) => void;
  onExport: () => void | Promise<void>;
  onImport: (workspace: Workspace) => void;
  onClose: () => void;
}

export default function SettingsDialog({
  userId,
  chatGPTResult,
  onChatGPTChange,
  theme,
  editorSpacing,
  onEditorSpacingChange,
  onThemeChange,
  onExport,
  onImport,
  onClose,
}: Props) {
  const [pending, setPending] = useState<Workspace | null>(null);
  const [error, setError] = useState('');
  const [offlineReady, setOfflineReady] = useState(false);
  const desktop = isTauri();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (desktop) void getVersion().then(value => { if (active) setVersion(value); }).catch(() => {
      if (active) setVersion('No disponible');
    });
    if ('serviceWorker' in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.ready.then(() => { if (active) setOfflineReady(true); });
    }
    return () => { active = false; };
  }, [desktop]);
  return (
    <Dialog title="Ajustes" onClose={onClose}>
      <p className="text-xs text-muted">Versión de IraNotes: <span className="font-medium text-secondary">{desktop ? version ?? '…' : webVersion}</span></p>
      <fieldset className="mt-5">
        <legend className="mb-3 text-xs font-medium text-secondary">
          Apariencia
        </legend>
        <div className="grid grid-cols-2 gap-3">
          {THEMES.map(({ id, label }) => {
            const Icon = id === "light" ? SunLight : HalfMoon;
            return (
              <label
                key={id}
                className="flex cursor-pointer items-center gap-3 rounded-md border border-line bg-subtle p-3 text-sm text-secondary has-checked:border-strong has-checked:bg-selection focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong"
              >
                <input
                  type="radio"
                  name="theme"
                  value={id}
                  checked={theme === id}
                  onChange={() => onThemeChange(id)}
                  className="size-3.5 accent-primary"
                />
                <Icon size={19} />
                <span>{label}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="mt-6">
        <legend className="mb-2 text-xs font-medium text-secondary">Espaciado del editor</legend>
        <div className="flex flex-wrap gap-2">
          {EDITOR_SPACINGS.map(({ id, label }) => (
            <label key={id} className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-sm text-secondary has-checked:border-strong has-checked:bg-selection focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong">
              <input type="radio" name="editor-spacing" value={id} checked={editorSpacing === id} onChange={() => onEditorSpacingChange(id)} className="size-3.5 accent-primary" />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      {userId && <ChatGPTSettings key={userId} userId={userId} desktop={desktop} result={chatGPTResult} onChange={onChatGPTChange} />}
      {import.meta.env.MODE === 'demo' ? <p className="mt-6 text-xs text-muted">Los cambios de la demo se guardan en este navegador.</p> : (
      <section className="mt-6 text-xs text-muted" aria-label="Acceso sin conexión">
        <h2 className="mb-2 font-medium text-secondary">Acceso sin conexión</h2>
        <p>{desktop ? `El cuaderno y los adjuntos se guardan en SQLite en este equipo y se sincronizan con tu cuenta al conectar.${getServerURL() ? ` Servidor: ${getServerURL()}` : ''}` : !import.meta.env.PROD ? 'La instalación y apertura sin internet requieren la versión de producción; en desarrollo puedes seguir editando con la pestaña abierta.' : offlineReady ? 'Aplicación preparada para abrirse sin internet. Puedes instalarla desde el menú del navegador (Instalar aplicación / Añadir a inicio).' : 'Descargando la aplicación para abrirla sin internet. Mantén esta pestaña abierta hasta que termine.'}</p>
        <p className="mt-2">Espera al estado «Sincronizado» para disponer también de los adjuntos descargados. Los cambios sin conexión se guardan localmente y se sincronizan al reconectar; las ediciones incompatibles conservan ambas páginas.</p>
        {!desktop && <p className="mt-2">No borres los datos del navegador si tienes cambios pendientes. En dispositivos compartidos, cierra sesión; las copias locales no están cifradas.</p>}
      </section>)}
      <DesktopDownload />
      <fieldset className="mt-6">
        <legend className="mb-3 text-xs font-medium text-secondary">
          Copia de seguridad
        </legend>
        <p className="mb-3 text-xs text-muted">
          Un archivo JSON con tus cuadernos, páginas, imágenes, adjuntos, papelera y apariencia.
          Importarlo sustituye el cuaderno de la cuenta y se sincroniza al conectar.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => { setError(''); void Promise.resolve(onExport()).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : 'No se pudo exportar el cuaderno.')); }}>
            <Download size={15} />
            Exportar cuaderno
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded bg-soft px-3.5 py-2.5 text-xs text-secondary hover:bg-selection">
            Importar cuaderno
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label="Importar cuaderno"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                try {
                  if (file.size > 150 * 1024 * 1024) throw new Error('La copia supera 150 MiB.');
                  setPending(await importBackup(await file.text()));
                  setError("");
                } catch (caught) {
                  setPending(null);
                  setError(
                    caught instanceof Error
                      ? caught.message
                      : "No se pudo leer el archivo.",
                  );
                }
              }}
            />
          </label>
        </div>
        {error && (
          <p className="mt-2 text-xs text-danger" role="alert">
            {error}
          </p>
        )}
        {pending && (
          <div className="mt-3 rounded-md border border-line bg-subtle p-3">
            <p className="text-xs text-secondary">
              ¿Sustituir este cuaderno por la copia ({pending.notes.length}{" "}
              páginas)?
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button onClick={() => setPending(null)}>Cancelar</Button>
              <Button
                variant="primary"
                onClick={() => {
                  onImport(pending);
                  setPending(null);
                }}
              >
                Sustituir cuaderno
              </Button>
            </div>
          </div>
        )}
      </fieldset>
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>Cerrar</Button>
      </div>
    </Dialog>
  );
}
