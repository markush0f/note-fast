import { jsonSchema, parseJsonEventStream } from 'ai'
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { CompactEncrypt, compactDecrypt, createRemoteJWKSet, jwtVerify } from 'jose'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Pool } from 'pg'

const ISSUER = 'https://auth.openai.com'
const RESOURCE = 'https://api.openai.com/v1'
const TOKEN_URL = `${ISSUER}/api/accounts/oauth/token`
const DESKTOP_ORIGINS = new Set(['tauri://localhost', 'http://tauri.localhost', 'https://tauri.localhost'])
const CALLBACK = '/api/chatgpt/callback'
const PLAN_SCOPE = 'chatgpt.tokens.use.direct'
const PLAN_MODELS = [
  { slug: 'gpt-6-luna', name: 'GPT-6 Luna' },
  { slug: 'gpt-6.2-sol', name: 'GPT-6.2 Sol' },
]
const ATTEMPT_TTL = 10 * 60_000
const encoder = new TextEncoder()
const decoder = new TextDecoder()

interface Tokens {
  accessToken: string
  refreshToken?: string
  scopes: string[]
  expiresAt: number
}

interface Profile {
  clientId: string
  subject: string
  email?: string
  tokens?: Tokens
}

interface Attempt {
  userId: string
  callback: string
  verifier: string
  nonce: string
  expiresAt: number
  profile?: Profile
  ticket?: string
  callbackReceived?: boolean
  result?: Profile | 'error' | 'cancelled'
}

async function tokenRequest(params: Record<string, string>) {
  const response = await fetch(TOKEN_URL, {
    method: 'POST',
    body: new URLSearchParams({ ...params, resource: RESOURCE }),
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  })
  const data = await response.json() as Record<string, unknown>
  if (!response.ok && data.error === 'invalid_grant') return null
  if (!response.ok) throw new Error('chatgpt_token_exchange')
  return data
}

function readTokens(data: Record<string, unknown>, previous?: Tokens): Tokens {
  if (typeof data.access_token !== 'string' || !data.access_token || typeof data.expires_in !== 'number'
    || !Number.isFinite(data.expires_in) || data.expires_in <= 0
    || typeof data.token_type !== 'string' || data.token_type.toLowerCase() !== 'bearer') {
    throw new Error('chatgpt_invalid_tokens')
  }
  return {
    accessToken: data.access_token,
    refreshToken: typeof data.refresh_token === 'string' ? data.refresh_token : previous?.refreshToken,
    expiresAt: Date.now() + data.expires_in * 1000,
    scopes: typeof data.scope === 'string' ? data.scope.split(/\s+/) : previous?.scopes ?? [],
  }
}

export function chatgptConnection(secret: string, origins: string[], database: Pick<Pool, 'query' | 'connect'>) {
  const attempts = new Map<string, Attempt>()
  const refreshing = new Map<string, Promise<string | undefined>>()
  const keys = createRemoteJWKSet(new URL('/.well-known/jwks.json', ISSUER), { timeoutDuration: 10_000 })
  const hostBytes = createHmac('sha256', secret).update('ntbk/chatgpt/host').digest().subarray(0, 16)
  hostBytes[6] = (hostBytes[6] & 15) | 64
  hostBytes[8] = (hostBytes[8] & 63) | 128
  const hostId = `urn:uuid:${hostBytes.toString('hex').replace(/^(........)(....)(....)(....)(............)$/, '$1-$2-$3-$4-$5')}`
  const keyFor = (userId: string) => createHmac('sha256', secret).update('ntbk/chatgpt/credentials:').update(userId).digest()
  function loopbackOrigin(request: Request) {
    const host = request.headers.get('Host') ?? new URL(request.url).host
    if (!/^127\.0\.0\.1(?::[0-9]{1,5})?$/.test(host)) return undefined
    return `http://${host}`
  }
  function isDesktopOrigin(request: Request) {
    const origin = request.headers.get('Origin')
    return Boolean(origin && DESKTOP_ORIGINS.has(origin) && origins.includes(origin))
  }
  function allowRequest(request: Request) {
    const origin = loopbackOrigin(request)
    return Boolean(origin && (isDesktopOrigin(request) || origins.includes(origin)))
  }
  async function complete(attempt: Attempt, profile: Profile) {
    await withProfile(attempt.userId, async (current, db) => {
      if (current?.clientId !== attempt.profile?.clientId || current?.tokens?.accessToken !== attempt.profile?.tokens?.accessToken) {
        throw new Error('chatgpt_connection_changed')
      }
      await saveProfile(attempt.userId, profile, db)
    })
  }

  async function loadProfile(userId: string, db: Pick<Pool, 'query'> = database) {
    const { rows } = await db.query<{ credential: string }>('SELECT credential FROM user_chatgpt WHERE user_id = $1', [userId])
    if (!rows[0]) return undefined
    const { plaintext } = await compactDecrypt(rows[0].credential, keyFor(userId))
    return JSON.parse(decoder.decode(plaintext)) as Profile
  }

  async function saveProfile(userId: string, profile: Profile, db: Pick<Pool, 'query'>) {
    const credential = await new CompactEncrypt(encoder.encode(JSON.stringify(profile)))
      .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' }).encrypt(keyFor(userId))
    await db.query(
      'INSERT INTO user_chatgpt (user_id, credential) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET credential = EXCLUDED.credential',
      [userId, credential],
    )
  }

  async function withProfile<T>(userId: string, change: (profile: Profile | undefined, db: Pick<Pool, 'query'>) => Promise<T>) {
    const db = await database.connect()
    try {
      await db.query('BEGIN')
      await db.query('SELECT pg_advisory_xact_lock(7813, hashtext($1))', [userId])
      const result = await change(await loadProfile(userId, db), db)
      await db.query('COMMIT')
      return result
    } catch (cause) {
      await db.query('ROLLBACK').catch(() => { })
      throw cause
    } finally { db.release() }
  }

  async function accessToken(userId: string) {
    const current = await loadProfile(userId)
    if (!current?.tokens?.scopes.includes(PLAN_SCOPE)) return undefined
    if (current.tokens.expiresAt > Date.now() + 60_000) return current.tokens.accessToken
    if (!current.tokens.refreshToken) return current.tokens.expiresAt > Date.now() ? current.tokens.accessToken : undefined

    const existing = refreshing.get(userId)
    if (existing) return existing

    const task = (async () => {
      // Perform the external OAuth HTTP call outside any Postgres transaction so pool connections are never held idle.
      const snapshotRefresh = current.tokens!.refreshToken!
      const result = await tokenRequest({ grant_type: 'refresh_token', client_id: current.clientId, refresh_token: snapshotRefresh })
      const renewed = result ? readTokens(result, current.tokens) : undefined

      return withProfile(userId, async (profile, db) => {
        const tokens = profile?.tokens
        if (!profile || !tokens?.scopes.includes(PLAN_SCOPE)) return undefined
        if (tokens.expiresAt > Date.now() + 60_000) return tokens.accessToken
        if (profile.clientId !== current.clientId || tokens.refreshToken !== snapshotRefresh) {
          return tokens.expiresAt > Date.now() ? tokens.accessToken : undefined
        }
        await saveProfile(userId, { ...profile, tokens: renewed }, db)
        return renewed?.scopes.includes(PLAN_SCOPE) ? renewed.accessToken : undefined
      })
    })().finally(() => {
      if (refreshing.get(userId) === task) refreshing.delete(userId)
    })

    refreshing.set(userId, task)
    return task
  }

  async function models(userId: string, signal: AbortSignal) {
    const token = await accessToken(userId)
    if (!token) return []
    const response = await fetch(`${RESOURCE}/models`, {
      headers: { Authorization: `Bearer ${token}` },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
    })
    if (!response.ok) throw new Error('chatgpt_models')
    const data = await response.json() as { models?: { slug?: string; visibility?: string }[] }
    if (!Array.isArray(data.models)) throw new Error('chatgpt_invalid_models')
    const available = new Set(data.models.filter(model => model?.visibility === 'list').map(model => model.slug))
    return PLAN_MODELS.filter(model => available.has(model.slug))
      .map(({ slug, name }) => ({ id: `chatgpt|${slug}`, name }))
  }

  function register(app: Hono<{ Bindings: { clientIp?: string } }>, userFor: (request: Request) => Promise<{ id: string } | undefined>) {
    app.use('/api/chatgpt/*', async (c, next) => {
      c.header('Referrer-Policy', 'no-referrer')
      const origin = loopbackOrigin(c.req.raw)
      if (!origin || (c.req.path !== CALLBACK && (!allowRequest(c.req.raw)
        || (c.req.method === 'POST' && c.req.header('Origin') !== origin && !isDesktopOrigin(c.req.raw))))) {
        return c.json({ error: 'chatgpt_local_only' }, 403)
      }
      if (c.req.path === CALLBACK) return next()
      const user = await userFor(c.req.raw)
      if (!user) return c.json({ error: 'unauthorized' }, 401)
      if (c.req.header('X-Notebook-User') !== user.id) return c.json({ error: 'account_changed' }, 409)
      return next()
    })

    app.use('/api/chatgpt/connect', bodyLimit({ maxSize: 4096 }))
    app.use('/api/chatgpt/finish', bodyLimit({ maxSize: 4096 }))

    app.get('/api/chatgpt/status', async c => {
      const profile = await loadProfile(c.req.header('X-Notebook-User')!)
      const tokens = profile?.tokens
      const connected = Boolean(tokens && (tokens.refreshToken || tokens.expiresAt > Date.now()))
      return c.json({ connected, email: profile?.email, planEnabled: connected && Boolean(tokens?.scopes.includes(PLAN_SCOPE)) })
    })

    app.post('/api/chatgpt/connect', async c => {
      const userId = c.req.header('X-Notebook-User')!
      const callback = `${loopbackOrigin(c.req.raw)}${CALLBACK}`
      const body = await c.req.json<{ desktop?: boolean }>().catch(() => undefined)
      const ticket = body?.desktop === true || isDesktopOrigin(c.req.raw) ? randomBytes(32).toString('base64url') : undefined
      const profile = await loadProfile(userId)
      for (const [state, attempt] of attempts) {
        if (attempt.userId === userId || attempt.expiresAt <= Date.now()) attempts.delete(state)
      }
      if (attempts.size >= 100) return c.json({ error: 'ai_busy' }, 429)
      const state = randomBytes(32).toString('base64url')
      const nonce = randomBytes(32).toString('base64url')
      const verifier = randomBytes(32).toString('base64url')
      attempts.set(state, { userId, verifier, nonce, callback, profile, ticket, expiresAt: Date.now() + ATTEMPT_TTL })
      const authorize = new URL('/api/accounts/authorize', ISSUER)
      authorize.search = new URLSearchParams({
        client_id: profile?.clientId ?? 'dynamic_agent_client',
        ...(profile ? (profile.email ? { login_hint: profile.email } : {}) : { agent_name_hint: 'IraNotes' }),
        ext_agent_host_id: hostId,
        response_type: 'code',
        redirect_uri: callback,
        scope: `openid profile email offline_access resource.invoke ${PLAN_SCOPE}`,
        resource: RESOURCE,
        state,
        nonce,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      }).toString()
      return c.json({ url: authorize.href, ...(ticket ? { ticket } : {}) })
    })

    app.get(CALLBACK, async c => {
      const state = c.req.query('state') ?? ''
      const attempt = attempts.get(state)
      if (!attempt || attempt.expiresAt <= Date.now() || attempt.callbackReceived
        || `${loopbackOrigin(c.req.raw)}${CALLBACK}` !== attempt.callback) return c.redirect('/?chatgpt=error')
      if (!attempt.ticket && (await userFor(c.req.raw))?.id !== attempt.userId) return c.redirect('/?chatgpt=error')
      if (attempts.get(state) !== attempt || attempt.callbackReceived) return c.redirect('/?chatgpt=error')
      attempt.callbackReceived = true

      const finish = (result: 'connected' | 'error' | 'cancelled') => {
        if (!attempt.ticket) {
          attempts.delete(state)
          return c.redirect(`/?chatgpt=${result}`)
        }
        if (result !== 'connected') attempt.result = result
        const message = result === 'connected'
          ? 'Autorización completada. Vuelve a Ajustes en IraNotes para finalizar la conexión.'
          : 'No se completó la autorización. Vuelve a Ajustes en IraNotes para reintentar.'
        return c.text(message)
      }

      if (c.req.query('error')) return finish('cancelled')
      const returnedId = c.req.query('client_id')
      const clientId = returnedId || attempt.profile?.clientId
      const code = c.req.query('code')
      if (!code || !clientId || !/^[\w.-]{1,250}$/.test(clientId) || clientId === 'dynamic_agent_client'
        || (attempt.profile && clientId !== attempt.profile.clientId)) return finish('error')
      try {
        const result = await tokenRequest({ grant_type: 'authorization_code', client_id: clientId, code, code_verifier: attempt.verifier, redirect_uri: attempt.callback })
        if (!result || typeof result.id_token !== 'string') return finish('error')
        const { payload } = await jwtVerify(result.id_token, keys, { issuer: ISSUER, audience: clientId, requiredClaims: ['sub', 'exp', 'nonce'] })
        if (payload.nonce !== attempt.nonce || !payload.sub || (attempt.profile && payload.sub !== attempt.profile.subject)) {
          return finish('error')
        }
        const profile: Profile = { clientId, subject: payload.sub, email: typeof payload.email === 'string' ? payload.email : undefined, tokens: readTokens(result) }
        if (attempts.get(state) !== attempt || attempt.expiresAt <= Date.now()) return finish('error')
        if (attempt.ticket) attempt.result = profile
        else await complete(attempt, profile)
        return finish('connected')
      } catch {
        return finish('error')
      }
    })

    app.post('/api/chatgpt/finish', async c => {
      const body = await c.req.json<{ ticket?: string }>().catch(() => undefined)
      const ticket = body?.ticket
      if (typeof ticket !== 'string' || !/^[\w-]{43}$/.test(ticket)) return c.json({ error: 'invalid_chatgpt_attempt' }, 400)
      const userId = c.req.header('X-Notebook-User')
      const pending = [...attempts].find(([, attempt]) => attempt.userId === userId && attempt.ticket === ticket)
      if (!pending || pending[1].expiresAt <= Date.now()) return c.json({ error: 'invalid_chatgpt_attempt' }, 404)
      const [state, attempt] = pending
      if (!attempt.result) return c.json({ status: 'pending' })
      attempts.delete(state)
      if (typeof attempt.result === 'string') return c.json({ status: attempt.result })
      await complete(attempt, attempt.result)
      return c.json({ status: 'connected' })
    })

    app.post('/api/chatgpt/disconnect', async c => {
      const userId = c.req.header('X-Notebook-User')!
      for (const [state, attempt] of attempts) if (attempt.userId === userId) attempts.delete(state)
      const revoked = await withProfile(userId, async (profile, db) => {
        if (!profile?.tokens) return true
        const { refreshToken, accessToken } = profile.tokens
        let revoked = false
        try {
          const metadata = await fetch(`${ISSUER}/.well-known/openid-configuration`, { redirect: 'error', signal: AbortSignal.timeout(5_000) })
          const { revocation_endpoint } = await metadata.json() as { revocation_endpoint: string }
          if (metadata.ok && new URL(revocation_endpoint).origin === ISSUER) {
            revoked = (await fetch(revocation_endpoint, {
              method: 'POST',
              body: new URLSearchParams({ token: refreshToken ?? accessToken, token_type_hint: refreshToken ? 'refresh_token' : 'access_token', client_id: profile.clientId }),
              signal: AbortSignal.timeout(5_000),
              redirect: 'error',
            })).ok
          }
        } catch { /* Local sign-out also works if OpenAI is unavailable. */ }
        await saveProfile(userId, { ...profile, tokens: undefined }, db)
        return revoked
      })
      return c.json({ revoked })
    })
  }

  return { register, allowRequest, models, accessToken }
}

export type ChatGPTConnection = ReturnType<typeof chatgptConnection>

export class ChatGPTRequestError extends Error {
  constructor(readonly code: string, readonly status: 401 | 429 | 502 | 503) {
    super(code)
  }
}

export async function chatgptReply(
  token: string,
  model: string,
  instructions: string,
  messages: { role: 'user' | 'assistant'; content: string }[],
  signal: AbortSignal,
) {
  const response = await fetch(`${RESOURCE}/responses`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, instructions, input: messages, store: false, stream: true }),
    redirect: 'error',
    signal,
  })
  if (!response.ok || !response.body) {
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) throw new ChatGPTRequestError('chatgpt_reconnect', 401)
    if (response.status === 429) throw new ChatGPTRequestError('ai_busy', 429)
    throw new ChatGPTRequestError('ai_unavailable', 503)
  }
  type StreamEvent = {
    type?: string
    delta?: string
    code?: string
    response?: { error?: { code?: string } }
  }
  let bytes = 0
  const bounded = response.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength
      if (bytes > 2 * 1024 * 1024) throw new ChatGPTRequestError('ai_invalid_response', 502)
      controller.enqueue(chunk)
    },
  }))
  const events = parseJsonEventStream({ stream: bounded, schema: jsonSchema<StreamEvent>({ type: 'object' }) }).getReader()
  let text = ''
  try {
    while (true) {
      const { done, value } = await events.read()
      if (done || !value.success) break
      const event = value.value
      if (event.type === 'response.completed') {
        try { return JSON.parse(text) as unknown } catch { break }
      }
      if (event.type === 'response.output_text.delta' && typeof event.delta === 'string') {
        text += event.delta
        if (text.length > 24000) break
      }
      if (event.type === 'response.failed' || event.type === 'error') {
        const code = event.response?.error?.code ?? event.code
        if (code === 'subscription_sharing_usage_limit_exceeded') throw new ChatGPTRequestError('ai_busy', 429)
        throw new ChatGPTRequestError('ai_unavailable', 503)
      }
      if (event.type === 'response.incomplete') break
    }
    throw new ChatGPTRequestError('ai_invalid_response', 502)
  } finally { await events.cancel().catch(() => { }); events.releaseLock() }
}
