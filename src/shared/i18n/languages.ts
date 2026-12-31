export const LANGUAGES = [
  { id: "es", label: "Español", locale: "es-ES" },
  { id: "en", label: "English", locale: "en-US" },
  { id: "fr", label: "Français", locale: "fr-FR" },
  { id: "de", label: "Deutsch", locale: "de-DE" },
  { id: "pt", label: "Português", locale: "pt-BR" },
] as const;

export type Language = (typeof LANGUAGES)[number]["id"];
export const DEFAULT_LANGUAGE: Language = "es";
export const LANGUAGE_CACHE_KEY = "ntbk:language";

export function isLanguage(value: unknown): value is Language {
  return LANGUAGES.some(({ id }) => id === value);
}

export function localeFor(language: Language): string {
  return LANGUAGES.find(({ id }) => id === language)?.locale ?? "es-ES";
}

export function detectBrowserLanguage(): Language {
  if (typeof navigator === "undefined") return DEFAULT_LANGUAGE;
  const candidates = navigator.languages?.length
    ? navigator.languages
    : navigator.language
      ? [navigator.language]
      : [];
  for (const tag of candidates) {
    const base = tag.toLowerCase().split("-")[0];
    if (isLanguage(base)) return base;
  }
  return DEFAULT_LANGUAGE;
}

export function getInitialLanguage(): Language {
  try {
    const cached = localStorage.getItem(LANGUAGE_CACHE_KEY);
    if (isLanguage(cached)) return cached;
  } catch {
    /* Storage may be unavailable; fall back to browser language. */
  }
  return detectBrowserLanguage();
}

export function applyLanguage(language: Language): void {
  if (typeof document !== "undefined") {
    document.documentElement.lang = language;
  }
  try {
    localStorage.setItem(LANGUAGE_CACHE_KEY, language);
  } catch {
    /* Storage may be unavailable; the workspace remains the source of truth. */
  }
}
