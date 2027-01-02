const CLOUD_PROVIDERS = [
  ['openai', 'OPENAI_API_KEY', 'OPENAI_MODELS'],
  ['anthropic', 'ANTHROPIC_API_KEY', 'ANTHROPIC_MODELS'],
  ['google', 'GOOGLE_GENERATIVE_AI_API_KEY', 'GEMINI_MODELS'],
] as const

export type CloudProvider = {
  id: typeof CLOUD_PROVIDERS[number][0]
  apiKey: string
  models: string[]
}

export const MODEL_ID_PATTERN = /^[\w./:-]{1,200}$/

export interface Config {
  port: number
  host: string
  databaseUrl: string
  authSecret: string
  authUrl: string
  origins: string[]
  production: boolean
  trustProxy: boolean
  allowSignup: boolean
  ollamaBaseUrl: string
  cloudProviders: CloudProvider[]
  fileStorageDir?: string
  smtp?: { url: string; from: string; resetOrigin: string }
}

function required(env: Record<string, string | undefined>, name: string): string {
  const value = env[name]?.trim()
  if (!value) throw new Error(`Falta la variable ${name}`)
  return value
}

const TAURI_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'])

function origin(value: string, name: string, production: boolean, allowTauri = false): string {
  if (allowTauri && TAURI_ORIGINS.has(value)) return value
  const url = new URL(value)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password
    || url.search || url.hash || url.pathname !== '/') {
    throw new Error(`${name} debe ser un origen HTTP(S), sin ruta ni credenciales`)
  }
  if (production && url.protocol !== 'https:') throw new Error(`${name} requiere HTTPS en producción`)
  return url.origin
}

export function loadConfig(env: Record<string, string | undefined>): Config {
  const production = env.NODE_ENV === 'production'
  const port = Number(env.PORT ?? '3000')
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT no válido')
  const databaseUrl = required(env, 'DATABASE_URL')
  if (!['postgres:', 'postgresql:'].includes(new URL(databaseUrl).protocol)) {
    throw new Error('DATABASE_URL debe apuntar a PostgreSQL')
  }
  const authSecret = required(env, 'BETTER_AUTH_SECRET')
  if (authSecret.length < 32 || /change.?me|replace|cambiar|example/i.test(authSecret)) {
    throw new Error('BETTER_AUTH_SECRET debe ser aleatorio y tener al menos 32 caracteres')
  }
  const authUrl = origin(required(env, 'BETTER_AUTH_URL'), 'BETTER_AUTH_URL', production)
  const origins = required(env, 'APP_ORIGINS').split(',').map((value) => origin(value.trim(), 'APP_ORIGINS', production, true))
  const ollamaBaseUrl = origin(env.OLLAMA_BASE_URL?.trim() || 'http://127.0.0.1:11434', 'OLLAMA_BASE_URL', false)
  const cloudProviders = CLOUD_PROVIDERS.flatMap(([id, keyName, modelsName]) => {
    const apiKey = env[keyName]?.trim()
    const modelList = env[modelsName]?.trim()
    if (!apiKey && !modelList) return []
    if (!apiKey || !modelList) throw new Error(`Configura ${keyName} y ${modelsName}`)
    const models = [...new Set(modelList.split(',').map(model => model.trim()))]
    if (!models.every(model => MODEL_ID_PATTERN.test(model))) throw new Error(`${modelsName} contiene un identificador de modelo no válido`)
    return [{ id, apiKey, models }]
  })
  const smtpUrl = env.SMTP_URL?.trim()
  const smtpFrom = env.SMTP_FROM?.trim()
  if (smtpUrl || smtpFrom) {
    if (!smtpUrl || !smtpFrom || /[\r\n]/.test(smtpFrom)) throw new Error('Configura SMTP_URL y SMTP_FROM')
    let url: URL
    try { url = new URL(smtpUrl) } catch { throw new Error('SMTP_URL no válida') }
    if (!['smtp:', 'smtps:'].includes(url.protocol) || !url.hostname || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new Error('SMTP_URL debe usar smtp: o smtps:')
  }
  const trustProxy = ['true', '1'].includes(env.TRUST_PROXY?.trim().toLowerCase() ?? '')
  const allowSignup = !['false', '0'].includes(env.ALLOW_SIGNUP?.trim().toLowerCase() ?? '')
  const fileStorageDir = env.FILE_STORAGE_DIR?.trim() || undefined
  return { port, host: env.HOST?.trim() || '127.0.0.1', databaseUrl, authSecret, authUrl, origins: [...new Set(origins)], production, trustProxy, allowSignup, ollamaBaseUrl, cloudProviders, ...(fileStorageDir ? { fileStorageDir } : {}), ...(smtpUrl && smtpFrom ? { smtp: { url: smtpUrl, from: smtpFrom, resetOrigin: origin(env.PASSWORD_RESET_URL?.trim() || origins.find(value => !TAURI_ORIGINS.has(value)) || authUrl, 'PASSWORD_RESET_URL', production) } } : {}) }
}
