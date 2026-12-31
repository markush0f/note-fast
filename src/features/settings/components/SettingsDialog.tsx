import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { version as webVersion } from "../../../../package.json";
import { getServerURL } from "../../../infrastructure/api/cloud";
import { importBackup } from "../../workspace/export/backup";
import { THEMES, type Theme } from "../../../shared/theme/theme";
import type { Workspace } from "../../workspace/model/workspace";
import {
  EDITOR_SPACINGS,
  type EditorSpacing,
} from "../../editor/formatting/editor-spacing";
import { LANGUAGES, useI18n } from "../../../shared/i18n";
import ChatGPTSettings from "./ChatGPTSettings";
import DesktopDownload from "../../desktop/DesktopDownload";
import {
  Check,
  CloudCheck,
  Download,
  Globe,
  HalfMoon,
  HardDrive,
  Laptop,
  Palette,
  Settings,
  Sparks,
  SunLight,
  Upload,
  Xmark,
} from "../../../shared/ui/icons";
import { Button } from "../../../shared/ui/ui";

type SettingsTab = "general" | "data" | "assistant" | "desktop";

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

function ThemePreview({ mode }: { mode: Theme }) {
  const dark = mode === "dark";
  const sidebarBg = dark ? "#050505" : "#f5f5f5";
  const surfaceBg = dark ? "#0a0a0a" : "#ffffff";
  const lineColor = dark ? "#232323" : "#e2e2e2";
  const activeBg = dark ? "#262626" : "#e4e4e4";
  const titleColor = dark ? "#f5f5f5" : "#111111";
  const mutedBar = dark ? "#2c2c2c" : "#dcdcdc";
  const subtleBar = dark ? "#1c1c1c" : "#ececec";

  return (
    <div
      aria-hidden="true"
      className="flex h-36 w-full overflow-hidden border sm:h-48 lg:h-56"
      style={{ backgroundColor: surfaceBg, borderColor: lineColor }}
    >
      {/* Miniature sidebar */}
      <div
        className="flex w-[30%] shrink-0 flex-col gap-2.5 border-r p-3.5 sm:p-4"
        style={{ backgroundColor: sidebarBg, borderColor: lineColor }}
      >
        <div
          className="h-3 w-16"
          style={{ backgroundColor: titleColor, opacity: 0.85 }}
        />
        <div
          className="mt-2 h-3.5 w-full"
          style={{ backgroundColor: activeBg }}
        />
        <div className="h-2.5 w-4/5" style={{ backgroundColor: subtleBar }} />
        <div className="h-2.5 w-3/5" style={{ backgroundColor: subtleBar }} />
        <div className="h-2.5 w-2/3" style={{ backgroundColor: subtleBar }} />
        <div
          className="mt-auto h-2 w-2/3"
          style={{ backgroundColor: subtleBar }}
        />
      </div>
      {/* Miniature editor */}
      <div className="flex min-w-0 flex-1 flex-col justify-between p-4 sm:p-5">
        <div className="space-y-2.5">
          <div
            className="h-4 w-2/5"
            style={{ backgroundColor: titleColor, opacity: 0.9 }}
          />
          <div
            className="mt-4 h-2 w-full"
            style={{ backgroundColor: mutedBar }}
          />
          <div className="h-2 w-5/6" style={{ backgroundColor: mutedBar }} />
          <div className="h-2 w-3/4" style={{ backgroundColor: subtleBar }} />
          <div className="h-2 w-4/5" style={{ backgroundColor: subtleBar }} />
        </div>
        <div className="flex items-center gap-2">
          <div className="h-2 w-12" style={{ backgroundColor: subtleBar }} />
          <div className="h-2 w-8" style={{ backgroundColor: subtleBar }} />
        </div>
      </div>
    </div>
  );
}

function SpacingPreview({ spacing }: { spacing: EditorSpacing }) {
  const gapClass =
    spacing === "compact"
      ? "gap-1.5"
      : spacing === "wide"
        ? "gap-4"
        : "gap-2.5";
  return (
    <div
      aria-hidden="true"
      className={`flex h-20 w-full flex-col justify-center border border-line bg-surface px-4 py-3 sm:h-24 sm:px-5 ${gapClass}`}
    >
      <span className="block h-1.5 w-full bg-strong/60" />
      <span className="block h-1.5 w-4/5 bg-muted/45" />
      <span className="block h-1.5 w-3/5 bg-muted/35" />
    </div>
  );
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
  const dialogRef = useRef<HTMLElement>(null);
  const headingId = useId();
  const desktop = isTauri();
  const isLoopback =
    !desktop &&
    typeof location !== "undefined" &&
    location.protocol === "http:" &&
    (location.hostname === "127.0.0.1" || location.hostname === "localhost");
  const canCheckChatGPT = Boolean(userId) && (desktop || isLoopback);

  const [chatGPTUnavailable, setChatGPTUnavailable] = useState(false);
  const showChatGPT = canCheckChatGPT && !chatGPTUnavailable;

  const [activeTab, setActiveTab] = useState<SettingsTab>(() =>
    chatGPTResult && canCheckChatGPT ? "assistant" : "general",
  );
  const [pending, setPending] = useState<Workspace | null>(null);
  const [error, setError] = useState("");
  const [offlineReady, setOfflineReady] = useState(false);
  const [version, setVersion] = useState<string | null>(null);

  const effectiveTab: SettingsTab =
    activeTab === "assistant" && !showChatGPT
      ? "general"
      : activeTab === "desktop" && desktop
        ? "general"
        : activeTab;

  useEffect(() => {
    const previous = document.activeElement;
    const trigger =
      previous instanceof HTMLElement
        ? (previous.closest("details")?.querySelector("summary") ?? previous)
        : null;
    (
      dialogRef.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ??
      dialogRef.current?.querySelector<HTMLElement>("button, input, select")
    )?.focus();
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus();
    };
  }, []);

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

  const tabs = useMemo(() => {
    const items: {
      id: SettingsTab;
      label: string;
      subtitle: string;
      icon: typeof Palette;
    }[] = [
      {
        id: "general",
        label: t("settings.tabGeneral"),
        subtitle: t("settings.generalSubtitle"),
        icon: Palette,
      },
      {
        id: "data",
        label: t("settings.tabData"),
        subtitle: t("settings.dataSubtitle"),
        icon: HardDrive,
      },
    ];
    if (showChatGPT) {
      items.push({
        id: "assistant",
        label: t("settings.tabAssistant"),
        subtitle: t("settings.assistantSubtitle"),
        icon: Sparks,
      });
    }
    if (!desktop) {
      items.push({
        id: "desktop",
        label: t("settings.tabDesktop"),
        subtitle: t("settings.desktopSubtitle"),
        icon: Laptop,
      });
    }
    return items;
  }, [desktop, showChatGPT, t]);

  const currentTabMeta =
    tabs.find((item) => item.id === effectiveTab) ?? tabs[0];

  const themeLabels: Record<Theme, string> = {
    dark: t("theme.dark"),
    light: t("theme.light"),
  };
  const spacingLabels: Record<EditorSpacing, string> = {
    compact: t("spacing.compact"),
    normal: t("spacing.normal"),
    wide: t("spacing.wide"),
  };

  const versionText = desktop ? (version ?? "…") : webVersion;

  const offlineStatusLabel = desktop
    ? t("settings.offlineStatusDesktop")
    : !import.meta.env.PROD
      ? t("settings.offlineStatusDev")
      : offlineReady
        ? t("settings.offlineStatusReady")
        : t("settings.offlineStatusDownloading");

  const offlineHealthy = desktop || (import.meta.env.PROD && offlineReady);

  return createPortal(
    <div
      className="motion-backdrop fixed inset-0 z-50 grid place-items-center bg-overlay p-0 sm:p-4"
      onClick={onClose}
    >
      <section
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        className="motion-dialog flex h-dvh w-full flex-col overflow-hidden border-line bg-surface text-ink shadow-2xl sm:h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-none sm:flex-row sm:border sm:border-strong"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.defaultPrevented) {
            event.stopPropagation();
            onClose();
          }
          if (event.key === "Tab") {
            const controls = dialogRef.current?.querySelectorAll<HTMLElement>(
              'input:not([type=radio]):not(:disabled), input[type=radio]:checked, select:not(:disabled), textarea:not(:disabled), button:not(:disabled), a[href], [tabindex="0"]',
            );
            const visible = controls
              ? [...controls].filter(
                  (el) =>
                    !el.closest("[hidden]") &&
                    (el.offsetParent !== null ||
                      el.classList.contains("sr-only")),
                )
              : [];
            if (!visible.length) return;
            const first = visible[0];
            const last = visible[visible.length - 1];
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault();
              last.focus();
            }
            if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault();
              first.focus();
            }
          }
        }}
      >
        {/* Left Navigation Rail */}
        <aside className="flex shrink-0 flex-col border-b border-line bg-sidebar sm:w-72 sm:border-r sm:border-b-0 lg:w-80">
          <div className="flex h-15 shrink-0 items-center justify-between border-b border-line px-5 sm:h-17 sm:px-6">
            <h2
              id={headingId}
              className="flex items-center gap-2.5 text-sm font-semibold tracking-[-0.01em] text-ink sm:text-[15px]"
            >
              <Settings size={17} className="text-muted" />
              {t("settings.title")}
            </h2>
            <Button
              variant="icon"
              className="sm:hidden"
              aria-label={t("common.close")}
              onClick={onClose}
            >
              <Xmark size={18} />
            </Button>
          </div>

          <nav
            role="tablist"
            aria-label={t("settings.title")}
            className="flex shrink-0 gap-1 overflow-x-auto px-2.5 py-2 sm:flex-1 sm:flex-col sm:gap-1 sm:overflow-y-auto sm:p-3.5"
            onKeyDown={(event) => {
              const idx = tabs.findIndex((item) => item.id === effectiveTab);
              if (idx < 0) return;
              let next = -1;
              if (event.key === "ArrowDown" || event.key === "ArrowRight")
                next = (idx + 1) % tabs.length;
              else if (event.key === "ArrowUp" || event.key === "ArrowLeft")
                next = (idx - 1 + tabs.length) % tabs.length;
              else if (event.key === "Home") next = 0;
              else if (event.key === "End") next = tabs.length - 1;
              if (next < 0) return;
              event.preventDefault();
              const target = tabs[next];
              setActiveTab(target.id);
              dialogRef.current
                ?.querySelector<HTMLElement>(`#settings-tab-${target.id}`)
                ?.focus();
            }}
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const selected = tab.id === effectiveTab;
              return (
                <button
                  key={tab.id}
                  id={`settings-tab-${tab.id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`settings-panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 cursor-pointer items-center gap-3 border-b-2 px-3.5 py-2.5 text-left text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-strong sm:w-full sm:border-b-0 sm:border-l-2 sm:px-3.5 sm:py-3 sm:text-sm ${
                    selected
                      ? "border-primary bg-selection text-ink"
                      : "border-transparent text-muted hover:bg-hover hover:text-ink"
                  }`}
                >
                  <Icon
                    size={17}
                    className={selected ? "text-ink" : "text-muted"}
                  />
                  <span className="truncate">{tab.label}</span>
                </button>
              );
            })}
          </nav>

          <footer className="hidden items-center justify-between gap-2 border-t border-line px-6 py-4 text-xs text-muted sm:flex">
            <span className="flex items-center gap-2.5 font-medium text-secondary">
              <img
                src={`${import.meta.env.BASE_URL}icon-192.png`}
                alt=""
                width={20}
                height={20}
                className="size-5 shrink-0"
              />
              IraNotes
            </span>
            <span
              className="tabular-nums text-faint"
              title={`${t("settings.version")} ${versionText}`}
            >
              v{versionText}
            </span>
          </footer>
        </aside>

        {/* Right Content Pane */}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          <header className="flex shrink-0 items-start justify-between gap-4 border-b border-line px-6 py-5 sm:px-10 sm:py-6 lg:px-12">
            <div className="min-w-0">
              <h3 className="text-xl font-semibold tracking-[-0.02em] text-ink sm:text-2xl">
                {currentTabMeta.label}
              </h3>
              <p className="mt-1 text-[13px] text-muted sm:text-sm">
                {currentTabMeta.subtitle}
              </p>
            </div>
            <div className="hidden shrink-0 items-center gap-2.5 sm:flex">
              <kbd className="border border-line bg-subtle px-2 py-1 text-xs text-muted">
                Esc
              </kbd>
              <Button
                variant="icon"
                className="size-9!"
                aria-label={t("common.close")}
                onClick={onClose}
              >
                <Xmark size={20} />
              </Button>
            </div>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6 [scrollbar-width:thin] sm:px-10 sm:py-8 lg:px-12 lg:py-10">
            <div className="w-full">
            {/* General Tab */}
            <div
              id="settings-panel-general"
              role="tabpanel"
              aria-labelledby="settings-tab-general"
              hidden={effectiveTab !== "general"}
              className="space-y-9"
            >
              {/* Appearance */}
              <fieldset>
                <legend className="text-sm font-semibold text-ink sm:text-[15px]">
                  {t("settings.appearance")}
                </legend>
                <p className="mt-1 mb-4 text-[13px] text-muted sm:text-sm">
                  {t("settings.appearanceHint")}
                </p>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 sm:gap-5">
                  {THEMES.map(({ id }) => {
                    const Icon = id === "light" ? SunLight : HalfMoon;
                    const active = theme === id;
                    return (
                      <label
                        key={id}
                        className={`group flex cursor-pointer flex-col border p-3.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong sm:p-4 ${
                          active
                            ? "border-primary bg-subtle"
                            : "border-line bg-surface hover:border-strong hover:bg-subtle/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="theme"
                          value={id}
                          checked={active}
                          onChange={() => onThemeChange(id)}
                          className="sr-only"
                        />
                        <ThemePreview mode={id} />
                        <span className="mt-3.5 flex items-center justify-between gap-2 px-0.5">
                          <span
                            className={`flex items-center gap-2 text-[13px] font-medium sm:text-sm ${
                              active ? "text-ink" : "text-secondary"
                            }`}
                          >
                            <Icon size={17} />
                            {themeLabels[id]}
                          </span>
                          <span
                            aria-hidden="true"
                            className={`inline-flex size-5 items-center justify-center border transition-colors ${
                              active
                                ? "border-primary bg-primary text-on-primary"
                                : "border-line bg-surface group-hover:border-strong"
                            }`}
                          >
                            {active && <Check size={13} />}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {/* Editor spacing */}
              <fieldset className="border-t border-line pt-9">
                <legend className="text-sm font-semibold text-ink sm:text-[15px]">
                  {t("settings.editorSpacing")}
                </legend>
                <p className="mt-1 mb-4 text-[13px] text-muted sm:text-sm">
                  {t("settings.editorSpacingHint")}
                </p>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 sm:gap-4">
                  {EDITOR_SPACINGS.map(({ id }) => {
                    const active = editorSpacing === id;
                    return (
                      <label
                        key={id}
                        className={`group flex cursor-pointer flex-col border p-3.5 transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong sm:p-4 ${
                          active
                            ? "border-primary bg-subtle"
                            : "border-line bg-surface hover:border-strong hover:bg-subtle/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name="editor-spacing"
                          value={id}
                          checked={active}
                          onChange={() => onEditorSpacingChange(id)}
                          className="sr-only"
                        />
                        <SpacingPreview spacing={id} />
                        <span className="mt-3.5 flex items-center justify-between gap-1 px-0.5">
                          <span
                            className={`text-[13px] font-medium sm:text-sm ${
                              active ? "text-ink" : "text-secondary"
                            }`}
                          >
                            {spacingLabels[id]}
                          </span>
                          {active && (
                            <Check
                              size={16}
                              className="shrink-0 text-primary"
                            />
                          )}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {/* Language */}
              <fieldset className="border-t border-line pt-9">
                <legend className="flex items-center gap-2 text-sm font-semibold text-ink sm:text-[15px]">
                  <Globe size={16} className="text-muted" />
                  {t("settings.language")}
                </legend>
                <p className="mt-1 mb-4 text-[13px] text-muted sm:text-sm">
                  {t("settings.languageHint")}
                </p>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 sm:gap-3.5">
                  {LANGUAGES.map(({ id, label }) => {
                    const active = language === id;
                    return (
                      <label
                        key={id}
                        className={`flex cursor-pointer items-center justify-between gap-2 border px-4 py-3 text-[13px] transition-colors focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong sm:px-4 sm:py-3.5 sm:text-sm ${
                          active
                            ? "border-primary bg-selection text-ink"
                            : "border-line bg-surface text-secondary hover:border-strong hover:bg-subtle"
                        }`}
                      >
                        <input
                          type="radio"
                          name="language"
                          value={id}
                          checked={active}
                          onChange={() => setLanguage(id)}
                          className="sr-only"
                        />
                        <span className="flex min-w-0 items-center gap-2.5">
                          <span className="font-mono text-xs uppercase text-muted">
                            {id}
                          </span>
                          <span className="truncate font-medium">{label}</span>
                        </span>
                        {active && (
                          <Check size={16} className="shrink-0 text-ink" />
                        )}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            </div>

            {/* Data & Backup Tab */}
            <div
              id="settings-panel-data"
              role="tabpanel"
              aria-labelledby="settings-tab-data"
              hidden={effectiveTab !== "data"}
              className="space-y-9"
            >
              {/* Backup */}
              <fieldset>
                <legend className="text-sm font-semibold text-ink sm:text-[15px]">
                  {t("settings.backupTitle")}
                </legend>
                <p className="mt-1.5 max-w-[70ch] text-[13px] leading-6 text-muted sm:text-sm">
                  {t("settings.backupDescription")}
                </p>
                <div className="mt-5 flex flex-wrap items-center gap-3">
                  <Button
                    variant="primary"
                    className="px-4! py-2.5! text-[13px]! sm:px-5! sm:py-3! sm:text-sm!"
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
                    <Download size={16} />
                    {t("settings.exportNotebook")}
                  </Button>
                  <label className="inline-flex cursor-pointer items-center justify-center gap-2 border border-line bg-soft px-4 py-2.5 text-[13px] font-medium text-secondary transition-colors hover:border-strong hover:bg-selection hover:text-ink focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-strong sm:px-5 sm:py-3 sm:text-sm">
                    <Upload size={16} />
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
                  <p
                    className="mt-4 border-l-2 border-danger bg-danger-soft px-4 py-3 text-[13px] text-danger sm:text-sm"
                    role="alert"
                  >
                    {error}
                  </p>
                )}
                {pending && (
                  <div className="mt-5 border border-strong bg-subtle p-5">
                    <p className="text-[13px] leading-6 text-ink sm:text-sm">
                      {t("settings.importConfirm", {
                        count: pending.notes.length,
                      })}
                    </p>
                    <div className="mt-4 flex justify-end gap-2.5">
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

              {/* Offline access */}
              <div className="border-t border-line pt-9">
                {import.meta.env.MODE === "demo" ? (
                  <div className="border border-line bg-subtle px-5 py-4 text-[13px] leading-6 text-secondary sm:text-sm">
                    {t("settings.demoNotice")}
                  </div>
                ) : (
                  <section aria-label={t("settings.offlineTitle")}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4 className="flex items-center gap-2 text-sm font-semibold text-ink sm:text-[15px]">
                        <CloudCheck size={17} className="text-muted" />
                        {t("settings.offlineTitle")}
                      </h4>
                      <span className="inline-flex items-center gap-2 border border-line bg-subtle px-3 py-1 text-xs text-secondary">
                        <span
                          aria-hidden="true"
                          className={`size-2 ${
                            offlineHealthy ? "bg-primary" : "bg-faint"
                          }`}
                        />
                        {offlineStatusLabel}
                      </span>
                    </div>
                    <div className="mt-4 divide-y divide-line border border-line bg-subtle text-[13px] leading-6 text-secondary sm:text-sm">
                      <div className="px-5 py-4 sm:px-6">
                        <p>
                          {desktop
                            ? t("settings.offlineDesktop")
                            : !import.meta.env.PROD
                              ? t("settings.offlineDev")
                              : offlineReady
                                ? t("settings.offlineReady")
                                : t("settings.offlineDownloading")}
                        </p>
                        {desktop && getServerURL() && (
                          <p className="mt-2 font-mono text-xs text-muted">
                            {t("settings.offlineServer", {
                              url: getServerURL(),
                            })}
                          </p>
                        )}
                      </div>
                      <p className="px-5 py-4 text-muted sm:px-6">
                        {t("settings.offlineSyncHint")}
                      </p>
                      {!desktop && (
                        <p className="px-5 py-4 text-muted sm:px-6">
                          {t("settings.offlineBrowserHint")}
                        </p>
                      )}
                    </div>
                  </section>
                )}
              </div>
            </div>

            {/* Assistant (ChatGPT) Tab */}
            {canCheckChatGPT && userId && (
              <div
                id="settings-panel-assistant"
                role="tabpanel"
                aria-labelledby="settings-tab-assistant"
                hidden={effectiveTab !== "assistant"}
              >
                <ChatGPTSettings
                  key={userId}
                  userId={userId}
                  desktop={desktop}
                  result={chatGPTResult}
                  onChange={onChatGPTChange}
                  onUnavailable={() => setChatGPTUnavailable(true)}
                />
              </div>
            )}

            {/* Desktop App Tab */}
            {!desktop && (
              <div
                id="settings-panel-desktop"
                role="tabpanel"
                aria-labelledby="settings-tab-desktop"
                hidden={effectiveTab !== "desktop"}
              >
                <DesktopDownload variant="settings" />
              </div>
            )}

            {/* Mobile version footer */}
            <div className="mt-8 flex items-center justify-between border-t border-line pt-4 text-xs text-muted sm:hidden">
              <span>{t("settings.version")}</span>
              <span className="tabular-nums text-secondary">
                v{versionText}
              </span>
            </div>
            </div>
          </div>
        </div>
      </section>
    </div>,
    document.body,
  );
}
