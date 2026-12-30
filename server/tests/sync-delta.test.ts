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
        const ids = params[1] as string[]
        const names = params[2] as string[]
        const descriptions = params[3] as string[]
        const icons = params[4] as (string | null)[]
        const deletedAts = params[5] as (string | null)[]
        const rev = params[6]
        for (let i = 0; i < ids.length; i++) {
          notebooks.set(ids[i], {
            id: ids[i], name: names[i], description: descriptions[i], icon: icons[i], deleted_at: deletedAts[i], revision: rev,
          })
        }
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_note')) {
        const ids = params[1] as string[]
        const notebookIds = params[2] as string[]
        const titles = params[3] as string[]
        const contents = params[4] as string[]
        const contentMds = params[5] as string[]
        const favorites = params[6] as boolean[]
        const icons = params[7] as (string | null)[]
        const createdAts = params[8] as string[]
        const updatedAts = params[9] as string[]
        const deletedAts = params[10] as (string | null)[]
        const rev = params[11]
        for (let i = 0; i < ids.length; i++) {
          notes.set(ids[i], {
            id: ids[i], notebook_id: notebookIds[i], title: titles[i], content: contents[i], content_md: contentMds[i],
            favorite: favorites[i], icon: icons[i], created_at: createdAts[i], updated_at: updatedAts[i], deleted_at: deletedAts[i], revision: rev,
          })
        }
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
  it('validates delta payloads strictly including free toolbar coordinates', () => {
    expect(isValidDeltaPayload({ notes: [], notebooks: [] })).toBe(true)
    expect(isValidDeltaPayload({ deletedNoteIds: ['n1'] })).toBe(true)
    expect(isValidDeltaPayload({ settings: { theme: 'dark', toolbarPosition: { x: 0.96, y: 0.1 } } })).toBe(true)
    expect(isValidDeltaPayload({ settings: { toolbarPosition: { x: 2, y: 0.1 } } })).toBe(false)
    expect(isValidDeltaPayload({ notes: [{ id: 123 }] })).toBe(false)
    expect(isValidDeltaPayload(null)).toBe(false)
  })

  it('pushes only changed notes/notebooks in a single UNNEST batch and returns incremental deltas by revision', async () => {
    const { app, client } = createDeltaHarness()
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

    const noteInsertCallsBefore = client.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO user_note')).length
    const push2 = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
      body: JSON.stringify({
        notes: [
          {
            id: 'n2', notebookId: 'b1', title: 'Segunda', content: '<p>Mundo</p>', contentMd: 'Mundo',
            favorite: true, createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
          },
          {
            id: 'n3', notebookId: 'b1', title: 'Tercera', content: '<p>Batch</p>', contentMd: 'Batch',
            favorite: false, createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z',
          },
        ],
      }),
    })
    expect(push2.status).toBe(200)
    expect(await push2.json()).toEqual({ revision: 2 })
    // 2 notes upserted in 1 single UNNEST statement instead of N round-trips
    const noteInsertCallsAfter = client.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO user_note')).length
    expect(noteInsertCallsAfter - noteInsertCallsBefore).toBe(1)

    // Fetching since=1 only returns n2 and n3, not n1 or b1
    const delta = await app.request('/api/sync/delta?since=1')
    expect(delta.status).toBe(200)
    const body = await delta.json()
    expect(body.revision).toBe(2)
    expect(body.full).toBe(false)
    expect(body.notebooks).toEqual([])
    expect(body.notes.map((n: { id: string }) => n.id)).toEqual(['n2', 'n3'])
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
