import { isTauri } from "@tauri-apps/api/core";

const SERVER_URL_KEY = "ntbk:server-url:v1";
// shortcut: desktop bearer token stored in localStorage instead of OS keyring, upgrade to native secure storage if shared-device threat model requires it.
const AUTH_TOKEN_KEY = "ntbk:auth-token:v1";

function safeStorage(): Storage | undefined {
  return typeof localStorage === "undefined" ? undefined : localStorage;
}

export function normalizeServerURL(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("La URL del servidor no es válida. Usa un origen HTTP(S), por ejemplo https://ntbk.ejemplo.com.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password || url.search || url.hash || url.pathname !== "/") {
    throw new Error("La URL del servidor debe ser un origen HTTP(S) sin ruta ni credenciales.");
  }
  return url.origin;
}

export function getServerURL(): string {
  if (!isTauri()) return "";
  const stored = safeStorage()?.getItem(SERVER_URL_KEY);
  if (stored !== null && stored !== undefined) return stored;
  const fallback = (import.meta.env.VITE_API_URL as string | undefined)?.trim() ?? "";
  return fallback ? normalizeServerURL(fallback) : import.meta.env.PROD ? "http://127.0.0.1:3000" : "";
}

export function setServerURL(raw: string): string {
  const normalized = normalizeServerURL(raw);
  const previous = getServerURL();
  if (normalized) safeStorage()?.setItem(SERVER_URL_KEY, normalized);
  else safeStorage()?.removeItem(SERVER_URL_KEY);
  if (getServerURL() !== previous) clearAuthToken();
  return normalized;
}

export function clearAuthToken(): void {
  safeStorage()?.removeItem(AUTH_TOKEN_KEY);
}

export function apiURL(path: string): string {
  const base = getServerURL();
  return base ? `${base}${path}` : path;
}

export async function apiFetch(path: string, init?: RequestInit): Promise<Response> {
  if (import.meta.env.MODE === 'demo') {
    const { demoFetch } = await import('./demo');
    return demoFetch(path, init);
  }
  if (!isTauri()) return fetch(path, { ...init, credentials: "include" });
  const token = safeStorage()?.getItem(AUTH_TOKEN_KEY);
  let headers = init?.headers;
  if (token) {
    const merged = new Headers(headers);
    if (!merged.has("Authorization")) merged.set("Authorization", `Bearer ${token}`);
    headers = merged;
  }
  const response = await fetch(apiURL(path), { ...init, headers, credentials: "include" });
  const nextToken = response.headers.get("set-auth-token")?.trim();
  if (nextToken) safeStorage()?.setItem(AUTH_TOKEN_KEY, nextToken);
  return response;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  const response = await apiFetch(path, init);
  if (response.status === 401) throw new Error("unauthorized");
  if (!response.ok) throw new Error("No se pudo comunicar con el servidor.");
  return response;
}

export async function currentUser(): Promise<{ id: string; name: string; email: string }> {
  const response = await request("/api/me");
  return (await response.json()).user;
}

export async function requestPasswordReset(email: string): Promise<void> {
  const response = await apiFetch('/api/auth/request-password-reset', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }),
  });
  if (response.ok) return;
  if (response.status === 429) throw new Error('Demasiados intentos. Espera un minuto y reintenta.');
  const data = await response.json().catch(() => null);
  if (data?.code === 'RESET_PASSWORD_DISABLED') throw new Error('El servidor no tiene configurado el correo de recuperación.');
  throw new Error('No se pudo solicitar la recuperación. Comprueba la conexión y reintenta.');
}

export async function resetPassword(token: string, newPassword: string): Promise<void> {
  const response = await apiFetch('/api/auth/reset-password', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, newPassword }),
  });
  if (response.ok) return;
  if (response.status === 429) throw new Error('Demasiados intentos. Espera un minuto y reintenta.');
  const data = await response.json().catch(() => null);
  if (data?.code === 'INVALID_TOKEN') throw new Error('El enlace no es válido o ha caducado. Solicita otro.');
  throw new Error('No se pudo cambiar la contraseña. Comprueba la conexión y reintenta.');
}

export async function signIn(email: string, password: string): Promise<void> {
  await request("/api/auth/sign-in/email", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
}

export async function signUp(name: string, email: string, password: string): Promise<void> {
  await request("/api/auth/sign-up/email", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, email, password }),
  });
}

export async function signOut(): Promise<void> {
  try {
    await request("/api/auth/sign-out", { method: "POST" });
  } finally {
    if (isTauri()) clearAuthToken();
  }
}
