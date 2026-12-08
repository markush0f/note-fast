import { apiFetch } from '../../../infrastructure/api/cloud';

export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
}
export interface PageProposal { action: 'append' | 'replace'; content: string; reason: string }
export interface PageContext { id: string; title: string; content: string; sourceContent: string }
export interface ChatReply { message: ChatMessage; proposal: PageProposal | null }

const errors: Record<string, string> = {
  unauthorized: 'Inicia sesión para usar el asistente.',
  account_changed: 'La cuenta ha cambiado. Vuelve a abrir la aplicación.',
  ollama_unavailable: 'No se puede conectar con Ollama. Comprueba que está iniciado y revisa OLLAMA_BASE_URL en el backend.',
  ollama_model_missing: 'El modelo no está instalado. Descárgalo con ollama pull y actualiza la lista.',
  ollama_busy: 'Ollama está ocupado. Espera unos instantes y vuelve a intentarlo.',
  ollama_timeout: 'Ollama ha tardado demasiado. Prueba con un modelo más pequeño o reinténtalo cuando termine de cargar.',
  ollama_invalid_response: 'El modelo no ha devuelto una respuesta de texto válida. Prueba con otro modelo.',
  ai_model_unavailable: 'Este modelo ya no está disponible. Actualiza la lista o elige otro.',
  ai_access_denied: 'El proveedor rechazó el acceso. Revisa la clave y los permisos del modelo en el backend.',
  ai_busy: 'Se alcanzó un límite de uso. Espera unos instantes y vuelve a intentarlo.',
  ai_timeout: 'El proveedor ha tardado demasiado. Vuelve a intentarlo.',
  ai_invalid_response: 'El modelo no ha devuelto una respuesta válida. Prueba con otro modelo.',
  ai_unavailable: 'No se pudo obtener una respuesta del proveedor. Vuelve a intentarlo.',
  chatgpt_reconnect: 'Vuelve a conectar tu cuenta de ChatGPT en Ajustes y comprueba que hayas autorizado el uso de tu plan.',
  chatgpt_local_only: 'La conexión con ChatGPT está disponible en la instalación web local.',
  invalid_chatgpt_attempt: 'La autorización caducó. Vuelve a conectar con ChatGPT.',
  invalid_chat: 'La conversación es demasiado larga o no es válida. Inicia una conversación nueva.',
  request_too_large: 'La conversación es demasiado larga. Inicia una conversación nueva.',
};

async function request(path: string, userId: string, signal: AbortSignal, body?: unknown) {
  const response = await apiFetch(path, {
    method: body ? 'POST' : 'GET', signal,
    headers: { 'X-Notebook-User': userId, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(errors[data.error] ?? 'No se pudo comunicar con el servidor. Vuelve a intentarlo.');
  }
  return response.json();
}

export type ModelDetails = { labels: Record<string, string>; chatgptUnavailable: boolean };

export async function listModels(userId: string, signal: AbortSignal, details?: (value: ModelDetails) => void): Promise<string[]> {
  const data = await request('/api/ai/models', userId, signal);
  if (!Array.isArray(data.models) || !data.models.every((model: unknown) => typeof model === 'string')) throw new Error('Lista de modelos no válida.');
  details?.({
    labels: Object.fromEntries(data.models.flatMap((id: string) => typeof data.labels?.[id] === 'string' ? [[id, data.labels[id]]] : [])),
    chatgptUnavailable: data.chatgptUnavailable === true,
  });
  return data.models;
}

export async function sendChat(userId: string, model: string, messages: ChatMessage[], signal: AbortSignal, page?: PageContext): Promise<ChatReply> {
  const data = await request('/api/ai/chat', userId, signal, { model, messages, ...(page ? { page: { title: page.title, content: page.content } } : {}) });
  if (data.message?.role !== 'assistant' || typeof data.message.content !== 'string' || (data.proposal !== null && (!data.proposal || !['append', 'replace'].includes(data.proposal.action) || typeof data.proposal.content !== 'string' || typeof data.proposal.reason !== 'string'))) throw new Error('El asistente no ha devuelto una respuesta válida.');
  return { message: { role: 'assistant', content: data.message.content }, proposal: data.proposal };
}

export interface ChatGPTStatus {
  connected: boolean;
  email?: string;
  planEnabled: boolean;
}

export async function chatgptStatus(userId: string, signal: AbortSignal): Promise<ChatGPTStatus | null> {
  const response = await apiFetch('/api/chatgpt/status', {
    signal, headers: { 'X-Notebook-User': userId },
  });
  if (response.status === 404 || response.status === 403) return null;
  if (!response.ok) throw new Error('No se pudo consultar la conexión con ChatGPT.');
  return response.json();
}

export async function startChatGPT(userId: string, desktop: boolean, signal: AbortSignal) {
  const data = await request('/api/chatgpt/connect', userId, signal, { desktop });
  const url = new URL(data.url);
  if (url.origin !== 'https://auth.openai.com' || url.pathname !== '/api/accounts/authorize') {
    throw new Error('La dirección de autorización de ChatGPT no es válida.');
  }
  signal.throwIfAborted();
  if (!desktop) {
    window.location.assign(url.href);
    return;
  }
  if (typeof data.ticket !== 'string') throw new Error('No se pudo preparar la autorización de escritorio.');
  const { openUrl } = await import('@tauri-apps/plugin-opener');
  signal.throwIfAborted();
  await openUrl(url.href);
  while (!signal.aborted) {
    const result = await request('/api/chatgpt/finish', userId, signal, { ticket: data.ticket });
    if (result.status === 'connected') return;
    if (result.status === 'cancelled') throw new Error('Se canceló la autorización de ChatGPT.');
    if (result.status !== 'pending') throw new Error('No se pudo completar la conexión con ChatGPT.');
    await new Promise(resolve => setTimeout(resolve, 1500));
  }
}

export async function disconnectChatGPT(userId: string, signal: AbortSignal): Promise<boolean> {
  const data = await request('/api/chatgpt/disconnect', userId, signal, {});
  return data.revoked === true;
}
