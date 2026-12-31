// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import SettingsDialog from "../../../../../src/features/settings/components/SettingsDialog";
import { I18nProvider, type Language } from "../../../../../src/shared/i18n";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

function renderSettings(overrides: Partial<Parameters<typeof SettingsDialog>[0]> & { language?: Language; onLanguageChange?: (lang: Language) => void } = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const props = {
    theme: "dark" as const,
    editorSpacing: "normal" as const,
    onThemeChange: vi.fn(),
    onEditorSpacingChange: vi.fn(),
    onExport: vi.fn(),
    onImport: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  const onLanguageChange = overrides.onLanguageChange ?? vi.fn();

  return {
    props,
    onLanguageChange,
    async mount() {
      await act(async () => {
        root.render(
          createElement(
            I18nProvider,
            { language: overrides.language ?? "es", onLanguageChange },
            createElement(SettingsDialog, props),
          ),
        );
      });
    },
    async unmount() {
      await act(async () => {
        root.unmount();
      });
      host.remove();
    },
  };
}

describe("SettingsDialog", () => {
  it("renders split-pane tabs, updates theme, spacing, and language, and closes on Escape", async () => {
    const view = renderSettings();
    await view.mount();
    try {
      const dialog = document.body.querySelector('[role="dialog"]');
      expect(dialog).not.toBeNull();

      const tabs = [...document.body.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
      expect(tabs.map((tab) => tab.textContent?.trim())).toEqual([
        "General",
        "Datos y respaldo",
        "Escritorio",
      ]);

      // Theme radio
      const lightRadio = document.body.querySelector<HTMLInputElement>('input[name="theme"][value="light"]');
      expect(lightRadio).not.toBeNull();
      await act(async () => {
        lightRadio!.click();
      });
      expect(view.props.onThemeChange).toHaveBeenCalledWith("light");

      // Editor spacing radio
      const wideRadio = document.body.querySelector<HTMLInputElement>('input[name="editor-spacing"][value="wide"]');
      expect(wideRadio).not.toBeNull();
      await act(async () => {
        wideRadio!.click();
      });
      expect(view.props.onEditorSpacingChange).toHaveBeenCalledWith("wide");

      // Language radio
      const enRadio = document.body.querySelector<HTMLInputElement>('input[name="language"][value="en"]');
      expect(enRadio).not.toBeNull();
      await act(async () => {
        enRadio!.click();
      });
      expect(view.onLanguageChange).toHaveBeenCalledWith("en");

      // Escape closes dialog
      await act(async () => {
        dialog!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      });
      expect(view.props.onClose).toHaveBeenCalledTimes(1);
    } finally {
      await view.unmount();
    }
  });

  it("switches to Data & backup and Desktop tabs and triggers export", async () => {
    const view = renderSettings();
    await view.mount();
    try {
      const dataTab = document.getElementById("settings-tab-data") as HTMLButtonElement;
      const generalPanel = document.getElementById("settings-panel-general") as HTMLElement;
      const dataPanel = document.getElementById("settings-panel-data") as HTMLElement;

      expect(generalPanel.hidden).toBe(false);
      expect(dataPanel.hidden).toBe(true);

      await act(async () => {
        dataTab.click();
      });

      expect(generalPanel.hidden).toBe(true);
      expect(dataPanel.hidden).toBe(false);

      const exportButton = [...dataPanel.querySelectorAll("button")].find((btn) =>
        btn.textContent?.includes("Exportar cuaderno"),
      );
      expect(exportButton).toBeDefined();
      await act(async () => {
        exportButton!.click();
      });
      expect(view.props.onExport).toHaveBeenCalledTimes(1);

      const desktopTab = document.getElementById("settings-tab-desktop") as HTMLButtonElement;
      const desktopPanel = document.getElementById("settings-panel-desktop") as HTMLElement;
      await act(async () => {
        desktopTab.click();
      });
      expect(desktopPanel.hidden).toBe(false);
      expect(desktopPanel.querySelectorAll("a").length).toBeGreaterThan(0);
    } finally {
      await view.unmount();
    }
  });
});
