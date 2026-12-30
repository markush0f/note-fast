import { describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import { deltaSyncRoutes, isValidDeltaPayload } from '../src/sync-delta'

function createDeltaHarness() {
  let revision = 0
  const notes = new Map<string, Record<string, unknown>>()
  const notebooks = new Map<string, Record<string, unknown>>()

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT revision, payload FROM user_workspace')) {
        return { rows: revision > 0 ? [{ revision, payload: null }] : [] }
      }
      if (sql.includes('SELECT revision FROM user_workspace')) {
        return { rows: revision > 0 ? [{ revision }] : [] }
      }
      if (sql.includes('SELECT id, name, description')) {
        const since = Number(params[1])
        return { rows: [...notebooks.values()].filter(b => Number(b.revision) > since) }
      }
      if (sql.includes('SELECT id, notebook_id, title')) {
        const since = Number(params[1])
        return { rows: [...notes.values()].filter(n => Number(n.revision) > since) }
      }
      if (sql.includes('SELECT theme, editor_spacing')) {
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_notebook')) {
        notebooks.set(String(params[1]), {
          id: params[1], name: params[2], description: params[3], icon: params[4], deleted_at: params[5], revision: params[6],
        })
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_note')) {
        notes.set(String(params[1]), {
          id: params[1], notebook_id: params[2], title: params[3], content: params[4], content_md: params[5],
          favorite: params[6], icon: params[7], created_at: params[8], updated_at: params[9], deleted_at: params[10], revision: params[11],
        })
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_note')) {
        for (const id of params[1] as string[]) notes.delete(id)
        return { rows: [] }
      }
      if (sql.includes('UPDATE user_workspace SET revision')) {
        revision = Number(params[1])
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_workspace')) {
        revision = Number(params[1])
        return { rows: [] }
      }
      return { rows: [] }
    }),
    release: vi.fn(),
  }

  const database = { query: client.query, connect: vi.fn(async () => client) }
  const app = new Hono<{ Bindings: { clientIp?: string } }>()
  deltaSyncRoutes(app, database as unknown as import('pg').Pool, async () => ({ id: 'user-1' }))
  return { app, client, notes, notebooks }
}

describe('delta sync routes', () => {
  it('validates delta payloads strictly', () => {
    expect(isValidDeltaPayload({ notes: [], notebooks: [] })).toBe(true)
    expect(isValidDeltaPayload({ deletedNoteIds: ['n1'] })).toBe(true)
    expect(isValidDeltaPayload({ notes: [{ id: 123 }] })).toBe(false)
    expect(isValidDeltaPayload(null)).toBe(false)
  })

  it('pushes only changed notes/notebooks and returns incremental deltas by revision', async () => {
    const { app } = createDeltaHarness()
    const push1 = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
      body: JSON.stringify({
        notebooks: [{ id: 'b1', name: 'Trabajo', description: '' }],
        notes: [{
          id: 'n1', notebookId: 'b1', title: 'Primera', content: '<p>Hola</p>',
          favorite: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
        }],
      }),
    })
    expect(push1.status).toBe(200)
    expect(await push1.json()).toEqual({ revision: 1 })

    const push2 = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
      body: JSON.stringify({
        notes: [{
          id: 'n2', notebookId: 'b1', title: 'Segunda', content: '<p>Mundo</p>', contentMd: 'Mundo',
          favorite: true, createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
        }],
      }),
    })
    expect(push2.status).toBe(200)
    expect(await push2.json()).toEqual({ revision: 2 })

    // Fetching since=1 only returns n2, not n1 or b1
    const delta = await app.request('/api/sync/delta?since=1')
    expect(delta.status).toBe(200)
    const body = await delta.json()
    expect(body.revision).toBe(2)
    expect(body.full).toBe(false)
    expect(body.notebooks).toEqual([])
    expect(body.notes).toHaveLength(1)
    expect(body.notes[0].id).toBe('n2')
  })

  it('rejects stale If-Match revisions with 409 conflict', async () => {
    const { app } = createDeltaHarness()
    await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
      body: JSON.stringify({ notebooks: [{ id: 'b1', name: 'A', description: '' }] }),
    })
    const stale = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
      body: JSON.stringify({ notebooks: [{ id: 'b2', name: 'B', description: '' }] }),
    })
    expect(stale.status).toBe(409)
    expect(await stale.json()).toEqual({ error: 'sync_conflict', revision: 1 })
  })
})
