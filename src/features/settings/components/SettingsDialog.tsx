import { useEffect, useState } from "react";
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { version as webVersion } from "../../../../package.json";
import { getServerURL } from "../../../infrastructure/api/cloud";
import { importBackup } from "../../workspace/export/backup";
import { THEMES, type Theme } from "../../../shared/theme/theme";
import type { Workspace } from "../../workspace/model/workspace";
import { EDITOR_SPACINGS, type EditorSpacing } from "../../editor/formatting/editor-spacing";
import { LANGUAGES, useI18n } from "../../../shared/i18n";
import ChatGPTSettings from "./ChatGPTSettings";
import DesktopDownload from "../../desktop/DesktopDownload";
import Dialog from "../../../shared/ui/Dialog";
import { Download, Globe, HalfMoon, SunLight } from "../../../shared/ui/icons";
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
  const { language, setLanguage, t } = useI18n();
  const [pending, setPending] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [offlineReady, setOfflineReady] = useState(false);
  const desktop = isTauri();
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    if (desktop)
      void getVersion()
        .then((value) => {
          if (active) setVersion(value);
        })
        .catch(() => {
          if (active) setVersion(t("settings.unavailable"));
        });
    if ("serviceWorker" in navigator && import.meta.env.PROD) {
      void navigator.serviceWorker.ready.then(() => {
        if (active) setOfflineReady(true);
      });
    }
    return () => {
      active = false;
    };
  }, [desktop, t]);

  const themeLabels: Record<Theme, string> = {
    dark: t("theme.dark"),
    light: t("theme.light"),
  };
  const spacingLabels: Record<EditorSpacing, string> = {
    compact: t("spacing.compact"),
    normal: t("spacing.normal"),
    wide: t("spacing.wide"),
  };

  return (
    <Dialog title={t("settings.title")} onClose={onClose}>
      <p className="text-xs text-muted">
        {t("settings.version")}{" "}
        <span className="font-medium text-secondary">
          {desktop ? version ?? "…" : webVersion}
        </span>
      </p>
      <fieldset className="mt-5">
        <legend className="mb-3 flex items-center gap-1.5 text-xs font-medium text-secondary">
          <Globe size={14} />
          {t("settings.language")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {LANGUAGES.map(({ id, label }) => (
            <label
              key={id}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-sm text-secondary has-checked:border-strong has-checked:bg-selection has-checked:text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong"
            >
              <input
                type="radio"
                name="language"
                value={id}
                checked={language === id}
                onChange={() => setLanguage(id)}
                className="size-3.5 accent-primary"
              />
              <span>{label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-6">
        <legend className="mb-3 text-xs font-medium text-secondary">
          {t("settings.appearance")}
        </legend>
        <div className="grid grid-cols-2 gap-3">
          {THEMES.map(({ id }) => {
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
                <span>{themeLabels[id]}</span>
              </label>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="mt-6">
        <legend className="mb-2 text-xs font-medium text-secondary">
          {t("settings.editorSpacing")}
        </legend>
        <div className="flex flex-wrap gap-2">
          {EDITOR_SPACINGS.map(({ id }) => (
            <label
              key={id}
              className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-subtle px-3 py-2 text-sm text-secondary has-checked:border-strong has-checked:bg-selection focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong"
            >
              <input
                type="radio"
                name="editor-spacing"
                value={id}
                checked={editorSpacing === id}
                onChange={() => onEditorSpacingChange(id)}
                className="size-3.5 accent-primary"
              />
              {spacingLabels[id]}
            </label>
          ))}
        </div>
      </fieldset>
      {userId && (
        <ChatGPTSettings
          key={userId}
          userId={userId}
          desktop={desktop}
          result={chatGPTResult}
          onChange={onChatGPTChange}
        />
      )}
      {import.meta.env.MODE === "demo" ? (
        <p className="mt-6 text-xs text-muted">{t("settings.demoNotice")}</p>
      ) : (
        <section
          className="mt-6 text-xs text-muted"
          aria-label={t("settings.offlineTitle")}
        >
          <h2 className="mb-2 font-medium text-secondary">
            {t("settings.offlineTitle")}
          </h2>
          <p>
            {desktop
              ? `${t("settings.offlineDesktop")}${getServerURL() ? ` ${t("settings.offlineServer", { url: getServerURL() })}` : ""}`
              : !import.meta.env.PROD
                ? t("settings.offlineDev")
                : offlineReady
                  ? t("settings.offlineReady")
                  : t("settings.offlineDownloading")}
          </p>
          <p className="mt-2">{t("settings.offlineSyncHint")}</p>
          {!desktop && <p className="mt-2">{t("settings.offlineBrowserHint")}</p>}
        </section>
      )}
      <DesktopDownload />
      <fieldset className="mt-6">
        <legend className="mb-3 text-xs font-medium text-secondary">
          {t("settings.backupTitle")}
        </legend>
        <p className="mb-3 text-xs text-muted">
          {t("settings.backupDescription")}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            onClick={() => {
              setError("");
              void Promise.resolve(onExport()).catch((cause: unknown) =>
                setError(
                  cause instanceof Error
                    ? cause.message
                    : t("settings.exportError"),
                ),
              );
            }}
          >
            <Download size={15} />
            {t("settings.exportNotebook")}
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded bg-soft px-3.5 py-2.5 text-xs text-secondary hover:bg-selection">
            {t("settings.importNotebook")}
            <input
              type="file"
              accept="application/json,.json"
              className="sr-only"
              aria-label={t("settings.importNotebook")}
              onChange={async (event) => {
                const file = event.target.files?.[0];
                event.target.value = "";
                if (!file) return;
                try {
                  if (file.size > 150 * 1024 * 1024)
                    throw new Error(t("settings.importTooLarge"));
                  setPending(await importBackup(await file.text()));
                  setError("");
                } catch (caught) {
                  setPending(null);
                  setError(
                    caught instanceof Error
                      ? caught.message
                      : t("settings.importReadError"),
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
              {t("settings.importConfirm", { count: pending.notes.length })}
            </p>
            <div className="mt-3 flex justify-end gap-2">
              <Button onClick={() => setPending(null)}>
                {t("common.cancel")}
              </Button>
              <Button
                variant="primary"
                onClick={() => {
                  onImport(pending);
                  setPending(null);
                }}
              >
                {t("settings.importReplace")}
              </Button>
            </div>
          </div>
        )}
      </fieldset>
      <div className="mt-6 flex justify-end">
        <Button onClick={onClose}>{t("common.close")}</Button>
      </div>
    </Dialog>
  );
}
