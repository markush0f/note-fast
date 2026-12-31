import type { Pool } from 'pg'
import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { FileBlobStore } from './file-storage'

export function validFile(type: string, data: Uint8Array): boolean {
  const starts = (...bytes: number[]) => bytes.every((byte, index) => data[index] === byte)
  if (type === 'image/png') return starts(137, 80, 78, 71, 13, 10, 26, 10)
  if (type === 'image/jpeg') return starts(255, 216, 255)
  if (type === 'image/gif') return /^GIF8[79]a/.test(new TextDecoder().decode(data.slice(0, 6)))
  if (type === 'image/webp') return new TextDecoder().decode(data.slice(0, 4)) === 'RIFF' && new TextDecoder().decode(data.slice(8, 12)) === 'WEBP'
  return type === 'application/pdf' && starts(37, 80, 68, 70, 45)
}

export function fileRoutes(
  app: Hono<{ Bindings: { clientIp?: string } }>,
  database: Pick<Pool, 'query' | 'connect'>,
  userFor: (request: Request) => Promise<{ id: string } | undefined>,
  blobStore?: FileBlobStore,
) {
  app.use('/api/files/*', bodyLimit({ maxSize: 10 * 1024 * 1024, onError: c => c.json({ error: 'file_too_large' }, 413) }))
  app.post('/api/files/reconcile', async c => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const client = await database.connect()
    const keysToDelete: string[] = []
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id])
      // Lock the saved workspace so cleanup cannot race a note update. Trash is part of the payload.
      const workspace = await client.query<{ payload: string }>('SELECT payload::text AS payload FROM user_workspace WHERE user_id = $1 FOR UPDATE', [user.id])
      const normalizedNotes = await client.query<{ content: string }>(
        "SELECT content FROM user_note WHERE user_id = $1 AND content LIKE '%data-attachment-id%'",
        [user.id],
      )
      const normalizedBlocks = await client.query<{ attachment_id: string | null }>(
        "SELECT COALESCE(props->>'attachmentId', props->>'id') AS attachment_id FROM user_note_block WHERE user_id = $1 AND block_type = 'attachment'",
        [user.id],
      )
      const combined = [
        workspace.rows[0]?.payload ?? '',
        ...normalizedNotes.rows.map(row => row.content),
        ...normalizedBlocks.rows.map(row => row.attachment_id ?? ''),
      ].join('\n')
      let available: string[] = []
      if (combined.trim()) {
        // Treat any mention of a UUID as a reference. A false positive retains a file rather than deleting it.
        const ids = [...new Set(combined.toLowerCase().match(/[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}/g) ?? [])]
        await client.query(`UPDATE user_file SET unreferenced_since = CASE WHEN lower(id) = ANY($2::text[]) THEN NULL ELSE NOW() END
          WHERE user_id = $1 AND (unreferenced_since IS NULL) <> (lower(id) = ANY($2::text[]))`, [user.id, ids])
        const deleted = await client.query<{ storage_key: string | null }>(`DELETE FROM user_file WHERE user_id = $1 AND unreferenced_since <= NOW() - INTERVAL '30 days'
          AND NOT (lower(id) = ANY($2::text[])) RETURNING storage_key`, [user.id, ids])
        for (const row of deleted.rows) {
          if (row.storage_key) keysToDelete.push(row.storage_key)
        }
        const files = await client.query<{ id: string }>('SELECT id FROM user_file WHERE user_id = $1 AND lower(id) = ANY($2::text[])', [user.id, ids])
        available = files.rows.map(file => file.id)
      }
      await client.query('COMMIT')
      if (blobStore && keysToDelete.length) {
        await Promise.allSettled(keysToDelete.map(key => blobStore.delete(key)))
      }
      return c.json({ available })
    } catch (error) { await client.query('ROLLBACK'); throw error }
    finally { client.release() }
  })
  app.get('/api/files/:id', async c => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const id = c.req.param('id').toLowerCase()
    const result = await database.query<{ content: Buffer | null; media_type: string; storage_key: string | null }>(
      'SELECT content, media_type, storage_key FROM user_file WHERE user_id = $1 AND lower(id) = $2',
      [user.id, id],
    )
    const file = result.rows[0]
    if (!file) return c.json({ error: 'not_found' }, 404)
    let bytes: Uint8Array | null = null
    if (file.storage_key && blobStore) {
      bytes = await blobStore.get(file.storage_key)
    } else if (file.content) {
      bytes = new Uint8Array(file.content)
    }
    if (!bytes) return c.json({ error: 'not_found' }, 404)
    c.header('Content-Type', file.media_type)
    c.header('Content-Disposition', 'attachment')
    c.header('X-Content-Type-Options', 'nosniff')
    return c.body(new Uint8Array(bytes))
  })
  app.put('/api/files/:id', async c => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const id = c.req.param('id').toLowerCase()
    if (!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/.test(id)) return c.json({ error: 'invalid_id' }, 400)
    const type = c.req.header('Content-Type') ?? ''
    const data = new Uint8Array(await c.req.arrayBuffer())
    if (!data.length || !validFile(type, data)) return c.json({ error: 'invalid_file' }, 400)
    const client = await database.connect()
    let writtenKey: string | null = null
    try {
      await client.query('BEGIN')
      // Serialize uploads for each account; quota is checked after acquiring the lock.
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user.id])
      const existing = await client.query('SELECT id FROM user_file WHERE user_id = $1 AND lower(id) = $2', [user.id, id])
      if (existing.rows.length) {
        await client.query('UPDATE user_file SET unreferenced_since = NULL WHERE user_id = $1 AND lower(id) = $2 AND unreferenced_since IS NOT NULL', [user.id, id])
        await client.query('COMMIT'); return c.json({ ok: true })
      }
      const usage = await client.query<{ bytes: string }>(
        'SELECT COALESCE(SUM(CASE WHEN size_bytes > 0 THEN size_bytes ELSE COALESCE(octet_length(content), 0) END), 0) AS bytes FROM user_file WHERE user_id = $1',
        [user.id],
      )
      if (Number(usage.rows[0].bytes) + data.length > 100 * 1024 * 1024) {
        await client.query('ROLLBACK')
        return c.json({ error: 'quota_exceeded' }, 413)
      }
      if (blobStore) {
        writtenKey = await blobStore.put(user.id, id, data)
        await client.query(
          'INSERT INTO user_file (user_id, id, media_type, content, size_bytes, storage_key) VALUES ($1, $2, $3, NULL, $4, $5)',
          [user.id, id, type, data.length, writtenKey],
        )
      } else {
        await client.query(
          'INSERT INTO user_file (user_id, id, media_type, content, size_bytes) VALUES ($1, $2, $3, $4, $5)',
          [user.id, id, type, Buffer.from(data), data.length],
        )
      }
      await client.query('COMMIT')
      return c.json({ ok: true })
    } catch (error) {
      await client.query('ROLLBACK')
      if (blobStore && writtenKey) await blobStore.delete(writtenKey).catch(() => {})
      throw error
    } finally { client.release() }
  })
}
