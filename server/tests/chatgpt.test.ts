import { createHash } from 'node:crypto'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import type { Pool } from 'pg'
import { afterEach, expect, it, vi } from 'vitest'
import { createApp } from '../src/app'
import type { Auth } from '../src/auth'

const origin = 'http://127.0.0.1:1420'
const desktopOrigin = 'tauri://localhost'
const desktopBackend = 'http://127.0.0.1:3000'
const authOrigin = 'https://auth.openai.com'
const endpoint = (path: string) => `${origin}${path}`
const credentials = (userId = 'ana') => ({ Cookie: `session=${userId}`, 'X-Notebook-User': userId, Origin: origin })

function setup() {
  const saved = new Map<string, string>()
  const query = vi.fn(async (sql: string, values: string[] = []) => {
    if (sql.startsWith('SELECT credential')) return { rows: saved.has(values[0]) ? [{ credential: saved.get(values[0]) }] : [] }
    if (sql.startsWith('INSERT INTO user_chatgpt')) saved.set(values[0], values[1])
    return { rows: [] }
  })
  const database = { query, connect: async () => ({ query, release() {} }) } as unknown as Pool
  const getSession = async ({ headers }: { headers: Headers }) => {
    const id = headers.get('Cookie')?.match(/^session=(ana|luis)$/)?.[1]
      ?? headers.get('Authorization')?.match(/^Bearer (ana|luis)$/)?.[1]
    return id ? { user: { id } } : null
  }
  const auth = { api: { getSession }, handler: vi.fn() } as unknown as Pick<Auth, 'api' | 'handler'>
  const config = { origins: [origin, 'http://localhost:1420', desktopOrigin], authUrl: origin, authSecret: 's'.repeat(48), production: false }
  return { app: createApp({ auth, checkDatabase: async () => {}, config, database }), saved }
}

afterEach(() => vi.unstubAllGlobals())

it('vincula el plan por cuenta, renueva la sesión, procesa el stream y desconecta', async () => {
  const { app, saved } = setup()
  const upstream = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', upstream)
  expect((await app.request(endpoint('/api/chatgpt/status'))).status).toBe(401)
  const start = () => app.request(endpoint('/api/chatgpt/connect'), { method: 'POST', headers: credentials() })
  const url = new URL((await (await start()).json()).url)
  expect(url.origin).toBe(authOrigin)
  expect(url.searchParams.get('client_id')).toBe('dynamic_agent_client')
  expect(url.searchParams.get('scope')).toContain('chatgpt.tokens.use.direct')
  const callback = new URL(url.searchParams.get('redirect_uri')!)
  callback.search = new URLSearchParams({ state: url.searchParams.get('state')!, code: 'code', client_id: 'oaiapp_mock' }).toString()
  expect((await app.request(callback, { headers: credentials('luis') })).headers.get('Location')).toBe('/?chatgpt=error')
  expect(upstream).not.toHaveBeenCalled()

  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const jwk = { ...await exportJWK(publicKey), kid: 'mock', alg: 'RS256' }
  const idToken = await new SignJWT({ nonce: url.searchParams.get('nonce'), email: 'ana@example.test' })
    .setProtectedHeader({ alg: 'RS256', kid: 'mock' }).setIssuer(authOrigin).setAudience('oaiapp_mock').setSubject('subject')
    .setExpirationTime('5m').sign(privateKey)
  upstream.mockImplementation(async (input, options) => {
    const target = String(input)
    if (target.endsWith('/oauth/token')) {
      const body = new URLSearchParams(String(options?.body))
      expect(body.get('client_id')).toBe('oaiapp_mock')
      if (body.get('grant_type') === 'refresh_token') {
        expect(body.get('refresh_token')).toBe('refresh-first')
        return Response.json({ access_token: 'access-renewed', refresh_token: 'refresh-renewed', expires_in: 3600, token_type: 'Bearer' })
      }
      expect(body.get('redirect_uri')).toBe(endpoint('/api/chatgpt/callback'))
      expect(createHash('sha256').update(body.get('code_verifier')!).digest('base64url')).toBe(url.searchParams.get('code_challenge'))
      return Response.json({ id_token: idToken, access_token: 'access-first', refresh_token: 'refresh-first', expires_in: 30, token_type: 'Bearer', scope: 'resource.invoke chatgpt.tokens.use.direct' })
    }
    if (target.endsWith('/jwks.json')) return Response.json({ keys: [jwk] })
    if (target.endsWith('/api/tags')) return Response.json({ models: [{ name: 'llama3.2' }] })
    if (target.endsWith('/models')) {
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer access-renewed')
      return Response.json({ models: [
        { slug: 'gpt-6.2-sol', visibility: 'list' },
        { slug: 'gpt-6.2-astra', visibility: 'list' },
        { slug: 'gpt-6-luna', visibility: 'list' },
      ] })
    }
    if (target.endsWith('/responses')) {
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer access-renewed')
      const body = JSON.parse(String(options?.body))
      expect(body).toMatchObject({ model: 'gpt-6-luna', store: false, stream: true, input: [{ role: 'user', content: 'Hola' }] })
      expect(body.max_output_tokens).toBeUndefined()
      const delta = JSON.stringify({ reply: 'Hola Ana', proposal: { action: 'none', content: '', reason: '' } })
      return new Response(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta })}\n\ndata: {"type":"response.completed"}\n\n`, { headers: { 'Content-Type': 'text/event-stream' } })
    }
    if (target.endsWith('/openid-configuration')) return Response.json({ revocation_endpoint: `${authOrigin}/revoke` })
    if (target.endsWith('/revoke')) {
      expect(String(options?.body)).toContain('token=refresh-renewed')
      return new Response()
    }
    throw new Error('unexpected upstream')
  })

  expect((await app.request(callback, { headers: credentials() })).headers.get('Location')).toBe('/?chatgpt=connected')
  expect(saved.get('ana')).not.toContain('refresh-first')
  expect(saved.get('luis')).toBeUndefined()
  expect((await app.request(callback, { headers: credentials() })).headers.get('Location')).toBe('/?chatgpt=error')
  expect(await (await app.request(endpoint('/api/chatgpt/status'), { headers: credentials() })).json())
    .toEqual({ connected: true, email: 'ana@example.test', planEnabled: true })
  expect(await (await app.request(endpoint('/api/ai/models'), { headers: credentials('luis') })).json())
    .toEqual({ models: ['llama3.2'] })
  expect(await (await app.request(endpoint('/api/ai/models'), { headers: credentials() })).json())
    .toEqual({
      models: ['llama3.2', 'chatgpt|gpt-6-luna', 'chatgpt|gpt-6.2-sol'],
      labels: { 'chatgpt|gpt-6-luna': 'GPT-6 Luna', 'chatgpt|gpt-6.2-sol': 'GPT-6.2 Sol' },
    })
  expect(await (await app.request(endpoint('/api/ai/chat'), {
    method: 'POST', headers: credentials(), body: JSON.stringify({ model: 'chatgpt|gpt-6-luna', messages: [{ role: 'user', content: 'Hola' }] }),
  })).json()).toEqual({ message: { role: 'assistant', content: 'Hola Ana' }, proposal: null })
  expect(await (await app.request(endpoint('/api/chatgpt/disconnect'), { method: 'POST', headers: credentials() })).json()).toEqual({ revoked: true })
  expect(await (await app.request(endpoint('/api/chatgpt/status'), { headers: credentials() })).json())
    .toEqual({ connected: false, email: 'ana@example.test', planEnabled: false })
  expect(new URL((await (await start()).json()).url).searchParams.get('client_id')).toBe('oaiapp_mock')
})

it('solo inicia OAuth desde el origen HTTP de loopback autorizado', async () => {
  const { app } = setup()
  expect((await app.request('http://localhost:1420/api/chatgpt/status', { headers: credentials() })).status).toBe(403)
  expect((await app.request(endpoint('/api/chatgpt/connect'), {
    method: 'POST', headers: { ...credentials(), Origin: 'http://localhost:1420' },
  })).status).toBe(403)
})

it('completa la autorización de escritorio en el navegador y la vincula desde la sesión del ejecutable', async () => {
  const { app, saved } = setup()
  const upstream = vi.fn<typeof fetch>()
  vi.stubGlobal('fetch', upstream)
  const headers = { Authorization: 'Bearer ana', 'X-Notebook-User': 'ana', Origin: desktopOrigin, 'Content-Type': 'application/json' }
  const post = (path: string, body: unknown, requestHeaders = headers) =>
    app.request(`${desktopBackend}${path}`, { method: 'POST', headers: requestHeaders, body: JSON.stringify(body) })
  const start = await post('/api/chatgpt/connect', { desktop: true })
  expect(start.status).toBe(200)
  const { url, ticket } = await start.json()
  const authorize = new URL(url)
  const callback = new URL(authorize.searchParams.get('redirect_uri')!)
  expect(callback.href).toBe(`${desktopBackend}/api/chatgpt/callback`)
  expect(authorize.searchParams.get('state')).not.toBe(ticket)
  expect(authorize.href).not.toContain(ticket)
  expect(await (await post('/api/chatgpt/finish', { ticket })).json()).toEqual({ status: 'pending' })

  const { publicKey, privateKey } = await generateKeyPair('RS256')
  const idToken = await new SignJWT({ nonce: authorize.searchParams.get('nonce'), email: 'ana@example.test' })
    .setProtectedHeader({ alg: 'RS256', kid: 'mock-desktop' }).setIssuer(authOrigin).setAudience('oaiapp_desktop').setSubject('subject')
    .setExpirationTime('5m').sign(privateKey)
  upstream.mockImplementation(async (input) => {
    const target = String(input)
    if (target.endsWith('/oauth/token')) return Response.json({
      id_token: idToken, access_token: 'desktop-access', refresh_token: 'desktop-refresh',
      expires_in: 3600, token_type: 'Bearer', scope: 'resource.invoke chatgpt.tokens.use.direct',
    })
    if (target.endsWith('/jwks.json')) return Response.json({ keys: [{ ...await exportJWK(publicKey), kid: 'mock-desktop', alg: 'RS256' }] })
    throw new Error('unexpected upstream')
  })
  callback.search = new URLSearchParams({ state: authorize.searchParams.get('state')!, code: 'code', client_id: 'oaiapp_desktop' }).toString()
  const browser = await app.request(callback)
  expect(await browser.text()).toContain('Autorización completada')
  expect(saved.has('ana')).toBe(false)
  expect((await post('/api/chatgpt/finish', { ticket }, { ...headers, Authorization: 'Bearer luis', 'X-Notebook-User': 'luis' })).status).toBe(404)
  expect(await (await post('/api/chatgpt/finish', { ticket })).json()).toEqual({ status: 'connected' })
  expect((await post('/api/chatgpt/finish', { ticket })).status).toBe(404)
  expect(await (await app.request(`${desktopBackend}/api/chatgpt/status`, { headers })).json())
    .toEqual({ connected: true, email: 'ana@example.test', planEnabled: true })
})
