import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Pool, PoolClient } from 'pg'

export interface DeltaNote {
  id: string
  notebookId: string
  title: string
  content: string
  contentMd?: string
  favorite: boolean
  icon?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export interface DeltaNotebook {
  id: string
  name: string
  description: string
  icon?: string
  deletedAt?: string
}

export type DeltaToolbarPosition = string | { x: number; y: number }

export interface DeltaSettings {
  theme?: string
  editorSpacing?: string
  toolbarPosition?: DeltaToolbarPosition
}

function isValidToolbarPosition(value: unknown): value is DeltaToolbarPosition {
  if (typeof value === 'string') return value.length <= 64
  if (!isRecord(value)) return false
  return typeof value.x === 'number' && Number.isFinite(value.x) && value.x >= 0 && value.x <= 1
    && typeof value.y === 'number' && Number.isFinite(value.y) && value.y >= 0 && value.y <= 1
}

function serializeToolbarPosition(value: unknown): string | null {
  if (typeof value === 'string') return value
  if (isValidToolbarPosition(value) && typeof value !== 'string') return JSON.stringify({ x: value.x, y: value.y })
  return null
}

function deserializeToolbarPosition(raw: string | null): DeltaToolbarPosition | undefined {
  if (!raw) return undefined
  if (raw.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(raw)
      if (isValidToolbarPosition(parsed)) return parsed
    } catch { return undefined }
  }
  return raw
}

export interface DeltaPushPayload {
  notes?: DeltaNote[]
  notebooks?: DeltaNotebook[]
  deletedNoteIds?: string[]
  deletedNotebookIds?: string[]
  settings?: DeltaSettings
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isValidNote(value: unknown): value is DeltaNote {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 128
    && typeof value.notebookId === 'string' && value.notebookId.length > 0 && value.notebookId.length <= 128
    && typeof value.title === 'string'
    && typeof value.content === 'string'
    && (value.contentMd === undefined || typeof value.contentMd === 'string')
    && typeof value.favorite === 'boolean'
    && typeof value.createdAt === 'string'
    && typeof value.updatedAt === 'string'
    && (value.icon === undefined || typeof value.icon === 'string')
    && (value.deletedAt === undefined || typeof value.deletedAt === 'string')
}

function isValidNotebook(value: unknown): value is DeltaNotebook {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 128
    && typeof value.name === 'string'
    && typeof value.description === 'string'
    && (value.icon === undefined || typeof value.icon === 'string')
    && (value.deletedAt === undefined || typeof value.deletedAt === 'string')
}

function isStringIdArray(value: unknown, max: number): value is string[] {
  return Array.isArray(value) && value.length <= max
    && value.every(item => typeof item === 'string' && item.length > 0 && item.length <= 128)
}

export function isValidDeltaPayload(value: unknown): value is DeltaPushPayload {
  if (!isRecord(value)) return false
  if (value.notes !== undefined && (!Array.isArray(value.notes) || value.notes.length > 5_000 || !value.notes.every(isValidNote))) return false
  if (value.notebooks !== undefined && (!Array.isArray(value.notebooks) || value.notebooks.length > 1_000 || !value.notebooks.every(isValidNotebook))) return false
  if (value.deletedNoteIds !== undefined && !isStringIdArray(value.deletedNoteIds, 5_000)) return false
  if (value.deletedNotebookIds !== undefined && !isStringIdArray(value.deletedNotebookIds, 1_000)) return false
  if (value.settings !== undefined) {
    if (!isRecord(value.settings)) return false
    const { theme, editorSpacing, toolbarPosition } = value.settings
    if ((theme !== undefined && typeof theme !== 'string')
      || (editorSpacing !== undefined && typeof editorSpacing !== 'string')
      || (toolbarPosition !== undefined && !isValidToolbarPosition(toolbarPosition))) {
      return false
    }
  }
  return true
}

async function batchUpsertNotebooks(
  client: PoolClient,
  userId: string,
  notebooks: DeltaNotebook[],
  revision: number,
  updateOnConflict: boolean,
) {
  if (!notebooks.length) return
  const ids = notebooks.map(b => b.id)
  const names = notebooks.map(b => b.name)
  const descriptions = notebooks.map(b => b.description)
  const icons = notebooks.map(b => b.icon ?? null)
  const deletedAts = notebooks.map(b => b.deletedAt ?? null)
  const conflictClause = updateOnConflict
    ? `DO UPDATE SET
         name = EXCLUDED.name,
         description = EXCLUDED.description,
         icon = EXCLUDED.icon,
         deleted_at = EXCLUDED.deleted_at,
         revision = EXCLUDED.revision,
         updated_at = NOW()`
    : 'DO NOTHING'
  await client.query(
    `INSERT INTO user_notebook (user_id, id, name, description, icon, deleted_at, revision, updated_at)
     SELECT $1, id, name, description, icon, deleted_at, $7, NOW()
     FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::timestamptz[])
       AS t(id, name, description, icon, deleted_at)
     ON CONFLICT (user_id, id) ${conflictClause}`,
    [userId, ids, names, descriptions, icons, deletedAts, revision],
  )
}

async function batchUpsertNotes(
  client: PoolClient,
  userId: string,
  notes: DeltaNote[],
  revision: number,
  updateOnConflict: boolean,
) {
  if (!notes.length) return
  const ids = notes.map(n => n.id)
  const notebookIds = notes.map(n => n.notebookId)
  const titles = notes.map(n => n.title)
  const contents = notes.map(n => n.content)
  const contentMds = notes.map(n => n.contentMd ?? '')
  const favorites = notes.map(n => n.favorite)
  const icons = notes.map(n => n.icon ?? null)
  const createdAts = notes.map(n => n.createdAt)
  const updatedAts = notes.map(n => n.updatedAt)
  const deletedAts = notes.map(n => n.deletedAt ?? null)
  const conflictClause = updateOnConflict
    ? `DO UPDATE SET
         notebook_id = EXCLUDED.notebook_id,
         title = EXCLUDED.title,
         content = EXCLUDED.content,
         content_md = EXCLUDED.content_md,
         favorite = EXCLUDED.favorite,
         icon = EXCLUDED.icon,
         updated_at = EXCLUDED.updated_at,
         deleted_at = EXCLUDED.deleted_at,
         revision = EXCLUDED.revision`
    : 'DO NOTHING'
  await client.query(
    `INSERT INTO user_note (user_id, id, notebook_id, title, content, content_md, favorite, icon, created_at, updated_at, deleted_at, revision)
     SELECT $1, id, notebook_id, title, content, content_md, favorite, icon, created_at, updated_at, deleted_at, $12
     FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::boolean[], $8::text[], $9::timestamptz[], $10::timestamptz[], $11::timestamptz[])
       AS t(id, notebook_id, title, content, content_md, favorite, icon, created_at, updated_at, deleted_at)
     ON CONFLICT (user_id, id) ${conflictClause}`,
    [userId, ids, notebookIds, titles, contents, contentMds, favorites, icons, createdAts, updatedAts, deletedAts, revision],
  )
}

async function hydrateFromLegacyWorkspace(client: PoolClient, userId: string, revision: number, payload: unknown) {
  if (!isRecord(payload) || Number(payload.version) !== 4) return
  const notebooks = Array.isArray(payload.notebooks) ? payload.notebooks.filter(isValidNotebook) : []
  const notes = Array.isArray(payload.notes) ? payload.notes.filter(isValidNote) : []
  await batchUpsertNotebooks(client, userId, notebooks, revision || 1, false)
  await batchUpsertNotes(client, userId, notes, revision || 1, false)
  await client.query(
    `INSERT INTO user_settings (user_id, theme, editor_spacing, toolbar_position, revision, updated_at)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (user_id) DO NOTHING`,
    [
      userId,
      typeof payload.theme === 'string' ? payload.theme : null,
      typeof payload.editorSpacing === 'string' ? payload.editorSpacing : null,
      serializeToolbarPosition(payload.toolbarPosition),
      revision || 1,
    ],
  )
}

async function ensureHydratedFromLegacy(client: PoolClient, userId: string, revision: number, payload: unknown) {
  if (!payload) return
  const count = await client.query<{ total: string }>(
    'SELECT ((SELECT COUNT(*) FROM user_note WHERE user_id = $1) + (SELECT COUNT(*) FROM user_notebook WHERE user_id = $1))::text AS total',
    [userId],
  )
  if (Number(count.rows[0]?.total ?? '0') === 0) {
    await hydrateFromLegacyWorkspace(client, userId, revision, payload)
  }
}

export async function loadNormalizedWorkspace(
  database: Pick<Pool, 'query' | 'connect'>,
  userId: string,
): Promise<{ workspace: unknown; revision: number }> {
  const ws = await database.query<{ payload: unknown; revision: number }>(
    'SELECT payload, revision FROM user_workspace WHERE user_id = $1',
    [userId],
  )
  const revision = ws.rows[0]?.revision ?? 0
  const legacyPayload = ws.rows[0]?.payload ?? null

  const [notebooksRes, notesRes, settingsRes] = await Promise.all([
    database.query<{
      id: string; name: string; description: string; icon: string | null; deleted_at: Date | string | null
    }>(
      'SELECT id, name, description, icon, deleted_at FROM user_notebook WHERE user_id = $1',
      [userId],
    ),
    database.query<{
      id: string; notebook_id: string; title: string; content: string; favorite: boolean
      icon: string | null; created_at: Date | string; updated_at: Date | string; deleted_at: Date | string | null
    }>(
      'SELECT id, notebook_id, title, content, favorite, icon, created_at, updated_at, deleted_at FROM user_note WHERE user_id = $1',
      [userId],
    ),
    database.query<{
      theme: string | null; editor_spacing: string | null; toolbar_position: string | null
    }>(
      'SELECT theme, editor_spacing, toolbar_position FROM user_settings WHERE user_id = $1',
      [userId],
    ),
  ])

  if (!notebooksRes.rows.length && !notesRes.rows.length && !settingsRes.rows.length) {
    return { workspace: legacyPayload, revision }
  }

  const toIso = (value: Date | string | null) => value == null ? undefined : (value instanceof Date ? value.toISOString() : value)
  const notebooks: DeltaNotebook[] = notebooksRes.rows.map(row => ({
    id: row.id,
    name: row.name,
    description: row.description,
    ...(row.icon ? { icon: row.icon } : {}),
    ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
  }))
  const notes: DeltaNote[] = notesRes.rows.map(row => ({
    id: row.id,
    notebookId: row.notebook_id,
    title: row.title,
    content: row.content,
    favorite: row.favorite,
    ...(row.icon ? { icon: row.icon } : {}),
    createdAt: toIso(row.created_at)!,
    updatedAt: toIso(row.updated_at)!,
    ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
  }))
  const settingsRow = settingsRes.rows[0]
  const toolbarPosition = deserializeToolbarPosition(settingsRow?.toolbar_position ?? null)
  return {
    revision,
    workspace: {
      version: 4,
      notebooks,
      notes,
      ...(settingsRow?.theme ? { theme: settingsRow.theme } : {}),
      ...(settingsRow?.editor_spacing ? { editorSpacing: settingsRow.editor_spacing } : {}),
      ...(toolbarPosition !== undefined ? { toolbarPosition } : {}),
    },
  }
}

export function deltaSyncRoutes(
  app: Hono<{ Bindings: { clientIp?: string } }>,
  database: Pick<Pool, 'query' | 'connect'>,
  userFor: (request: Request) => Promise<{ id: string } | undefined>,
) {
  app.use('/api/sync/delta', bodyLimit({
    maxSize: 5 * 1024 * 1024,
    onError: (c) => c.json({ error: 'request_too_large' }, 413),
  }))

  app.get('/api/sync/delta', async (c) => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const sinceParam = c.req.query('since') ?? '0'
    if (!/^\d{1,9}$/.test(sinceParam)) return c.json({ error: 'invalid_since' }, 400)
    const since = Number(sinceParam)

    const client = await database.connect()
    try {
      await client.query('BEGIN')
      const ws = await client.query<{ revision: number; payload: unknown }>(
        'SELECT revision, payload FROM user_workspace WHERE user_id = $1',
        [user.id],
      )
      const revision = ws.rows[0]?.revision ?? 0

      // If this user only has a legacy monolithic workspace, lazily backfill normalized tables once.
      if (since === 0 && ws.rows[0]?.payload) {
        await ensureHydratedFromLegacy(client, user.id, revision, ws.rows[0].payload)
      }

      const [notebooksRes, notesRes, settingsRes] = await Promise.all([
        client.query<{
          id: string; name: string; description: string; icon: string | null; deleted_at: Date | string | null
        }>(
          'SELECT id, name, description, icon, deleted_at FROM user_notebook WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
        client.query<{
          id: string; notebook_id: string; title: string; content: string; favorite: boolean
          icon: string | null; created_at: Date | string; updated_at: Date | string; deleted_at: Date | string | null
        }>(
          'SELECT id, notebook_id, title, content, favorite, icon, created_at, updated_at, deleted_at FROM user_note WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
        client.query<{
          theme: string | null; editor_spacing: string | null; toolbar_position: string | null
        }>(
          'SELECT theme, editor_spacing, toolbar_position FROM user_settings WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
      ])
      await client.query('COMMIT')

      const toIso = (value: Date | string | null) => value == null ? undefined : (value instanceof Date ? value.toISOString() : value)
      const notebooks: DeltaNotebook[] = notebooksRes.rows.map(row => ({
        id: row.id,
        name: row.name,
        description: row.description,
        ...(row.icon ? { icon: row.icon } : {}),
        ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
      }))
      const notes: DeltaNote[] = notesRes.rows.map(row => ({
        id: row.id,
        notebookId: row.notebook_id,
        title: row.title,
        content: row.content,
        favorite: row.favorite,
        ...(row.icon ? { icon: row.icon } : {}),
        createdAt: toIso(row.created_at)!,
        updatedAt: toIso(row.updated_at)!,
        ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
      }))
      const settingsRow = settingsRes.rows[0]
      const toolbarPosition = deserializeToolbarPosition(settingsRow?.toolbar_position ?? null)
      const settings: DeltaSettings | undefined = settingsRow ? {
        ...(settingsRow.theme ? { theme: settingsRow.theme } : {}),
        ...(settingsRow.editor_spacing ? { editorSpacing: settingsRow.editor_spacing } : {}),
        ...(toolbarPosition !== undefined ? { toolbarPosition } : {}),
      } : undefined

      return c.json({ revision, full: since === 0, notebooks, notes, ...(settings ? { settings } : {}) })
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })

  app.post('/api/sync/delta', async (c) => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const expected = c.req.header('If-Match') ?? ''
    if (!/^\d{1,9}$/.test(expected)) return c.json({ error: 'revision_required' }, 428)
    let body: unknown
    try { body = await c.req.json() } catch { return c.json({ error: 'invalid_delta' }, 400) }
    if (!isValidDeltaPayload(body)) return c.json({ error: 'invalid_delta' }, 400)

    const expectedRev = Number(expected)
    const client = await database.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id])

      const current = await client.query<{ revision: number; payload: unknown }>(
        'SELECT revision, payload FROM user_workspace WHERE user_id = $1 FOR UPDATE',
        [user.id],
      )
      const currentRev = current.rows[0]?.revision ?? 0
      if (currentRev !== expectedRev) {
        await client.query('ROLLBACK')
        return c.json({ error: 'sync_conflict', revision: currentRev }, 409)
      }
      // Ensure pre-existing legacy workspace rows are backfilled before applying an incremental delta.
      if (current.rows[0]?.payload) {
        await ensureHydratedFromLegacy(client, user.id, currentRev, current.rows[0].payload)
      }
      const nextRev = currentRev + 1

      await batchUpsertNotebooks(client, user.id, body.notebooks ?? [], nextRev, true)
      await batchUpsertNotes(client, user.id, body.notes ?? [], nextRev, true)

      if (body.deletedNoteIds?.length) {
        await client.query(
          'DELETE FROM user_note WHERE user_id = $1 AND id = ANY($2::text[])',
          [user.id, body.deletedNoteIds],
        )
      }
      if (body.deletedNotebookIds?.length) {
        await client.query(
          'DELETE FROM user_notebook WHERE user_id = $1 AND id = ANY($2::text[])',
          [user.id, body.deletedNotebookIds],
        )
      }

      if (body.settings) {
        await client.query(
          `INSERT INTO user_settings (user_id, theme, editor_spacing, toolbar_position, revision, updated_at)
           VALUES ($1, $2, $3, $4, $5, NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             theme = EXCLUDED.theme,
             editor_spacing = EXCLUDED.editor_spacing,
             toolbar_position = EXCLUDED.toolbar_position,
             revision = EXCLUDED.revision,
             updated_at = NOW()`,
          [user.id, body.settings.theme ?? null, body.settings.editorSpacing ?? null, serializeToolbarPosition(body.settings.toolbarPosition), nextRev],
        )
      }

      // Bump workspace revision so optimistic locking stays consistent across delta & legacy endpoints.
      if (current.rows.length) {
        await client.query(
          'UPDATE user_workspace SET revision = $2, updated_at = NOW() WHERE user_id = $1',
          [user.id, nextRev],
        )
      } else {
        await client.query(
          `INSERT INTO user_workspace (user_id, payload, revision, updated_at)
           VALUES ($1, '{"version":4,"notes":[],"notebooks":[]}'::jsonb, $2, NOW())`,
          [user.id, nextRev],
        )
      }

      await client.query('COMMIT')
      return c.json({ revision: nextRev })
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  })
}
