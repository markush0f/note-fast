// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import {
  I18nProvider,
  LANGUAGES,
  LANGUAGE_CACHE_KEY,
  applyLanguage,
  detectBrowserLanguage,
  getInitialLanguage,
  isLanguage,
  translate,
  useI18n,
  type TranslationKey,
} from "../../../../src/shared/i18n";
import es from "../../../../src/shared/i18n/locales/es";
import en from "../../../../src/shared/i18n/locales/en";
import fr from "../../../../src/shared/i18n/locales/fr";
import de from "../../../../src/shared/i18n/locales/de";
import pt from "../../../../src/shared/i18n/locales/pt";
import { filterSlashCommands } from "../../../../src/features/editor/slash/slash-commands";
import { migrateWorkspace } from "../../../../src/features/workspace/model/workspace";
import { formatRelativeDate } from "../../../../src/features/workspace/model/note-insights";

const ALL_DICTS = { es, en, fr, de, pt };

describe("i18n", () => {
  it("provides complete non-empty translations with matching placeholders for all 5 languages", () => {
    const keys = Object.keys(es) as TranslationKey[];
    const placeholders = (text: string) =>
      [...text.matchAll(/\{(\w+)\}/gu)].map((match) => match[1]).sort();

    for (const { id } of LANGUAGES) {
      const dict = ALL_DICTS[id];
      for (const key of keys) {
        expect(dict[key], `${id}.${key} should be non-empty`).toBeTruthy();
        expect(
          placeholders(dict[key]),
          `${id}.${key} placeholders should match es`,
        ).toEqual(placeholders(es[key]));
      }
    }
  });

  it("interpolates variables and localizes slash commands and relative dates", () => {
    expect(translate("en", "settings.importConfirm", { count: 4 })).toBe(
      "Replace this notebook with the backup (4 pages)?",
    );
    expect(translate("fr", "trash.dayMany", { days: 12 })).toBe("12 jours");
    expect(filterSlashCommands("table", "en")[0]?.id).toBe("table");
    expect(filterSlashCommands("tableau", "fr")[0]?.id).toBe("table");
    expect(filterSlashCommands("tabelle", "de")[0]?.id).toBe("table");
    expect(filterSlashCommands("tabela", "pt")[0]?.id).toBe("table");

    const now = Date.parse("2026-06-10T12:00:00Z");
    expect(formatRelativeDate("2026-06-10T12:00:00Z", now, "en")).toBe("Just now");
    expect(formatRelativeDate("2026-06-10T12:00:00Z", now, "de")).toBe("Gerade eben");
    expect(formatRelativeDate("2026-06-09T12:00:00Z", now, "pt")).toBe("Ontem");
  });

  it("detects browser language, persists selection, and updates document lang", () => {
    localStorage.clear();
    expect(isLanguage("en")).toBe(true);
    expect(isLanguage("ja")).toBe(false);

    const originalLanguages = navigator.languages;
    Object.defineProperty(navigator, "languages", {
      configurable: true,
      value: ["fr-CA", "en-US"],
    });
    expect(detectBrowserLanguage()).toBe("fr");
    expect(getInitialLanguage()).toBe("fr");

    applyLanguage("de");
    expect(document.documentElement.lang).toBe("de");
    expect(localStorage.getItem(LANGUAGE_CACHE_KEY)).toBe("de");
    expect(getInitialLanguage()).toBe("de");

    Object.defineProperty(navigator, "languages", {
      configurable: true,
      value: originalLanguages,
    });
    localStorage.clear();
  });

  it("preserves workspace language during migration and updates React consumers via I18nProvider", async () => {
    const migrated = migrateWorkspace({
      version: 4,
      notes: [],
      notebooks: [{ id: "b1", name: "General", description: "" }],
      language: "en",
    });
    expect(migrated?.language).toBe("en");

    (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);

    function Probe() {
      const { language, t } = useI18n();
      return createElement("p", {}, `${language}:${t("settings.title")}`);
    }

    try {
      await act(async () =>
        root.render(
          createElement(
            I18nProvider,
            { language: "de", onLanguageChange: () => {} },
            createElement(Probe),
          ),
        ),
      );
      expect(host.textContent).toBe("de:Einstellungen");
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
