import { createContext, useContext, useMemo, type ReactNode } from "react";
import {
  DEFAULT_LANGUAGE,
  localeFor,
  type Language,
} from "./languages";
import es, { type TranslationKey, type Translations } from "./locales/es";
import en from "./locales/en";
import fr from "./locales/fr";
import de from "./locales/de";
import pt from "./locales/pt";

const CATALOG: Record<Language, Translations> = { es, en, fr, de, pt };

export type TranslateVars = Record<string, string | number>;
export type TranslateFn = (key: TranslationKey, vars?: TranslateVars) => string;

export function translate(
  language: Language,
  key: TranslationKey,
  vars?: TranslateVars,
): string {
  const template = CATALOG[language]?.[key] ?? CATALOG[DEFAULT_LANGUAGE][key];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/gu, (_, name: string) =>
    vars[name] !== undefined ? String(vars[name]) : `{${name}}`,
  );
}

export function createTranslator(language: Language): TranslateFn {
  return (key, vars) => translate(language, key, vars);
}

interface I18nValue {
  language: Language;
  locale: string;
  setLanguage: (language: Language) => void;
  t: TranslateFn;
}

const defaultValue: I18nValue = {
  language: DEFAULT_LANGUAGE,
  locale: localeFor(DEFAULT_LANGUAGE),
  setLanguage: () => undefined,
  t: createTranslator(DEFAULT_LANGUAGE),
};

const I18nContext = createContext<I18nValue>(defaultValue);

export function I18nProvider({
  language,
  onLanguageChange,
  children,
}: {
  language: Language;
  onLanguageChange: (language: Language) => void;
  children?: ReactNode;
}) {
  const value = useMemo<I18nValue>(
    () => ({
      language,
      locale: localeFor(language),
      setLanguage: onLanguageChange,
      t: createTranslator(language),
    }),
    [language, onLanguageChange],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  return useContext(I18nContext);
}

export {
  LANGUAGES,
  DEFAULT_LANGUAGE,
  LANGUAGE_CACHE_KEY,
  applyLanguage,
  detectBrowserLanguage,
  getInitialLanguage,
  isLanguage,
  localeFor,
  type Language,
} from "./languages";
export type { TranslationKey, Translations };
