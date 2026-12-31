import { describe, expect, it, vi } from 'vitest'
import { Hono } from 'hono'
import { deltaSyncRoutes, isValidDeltaPayload } from '../src/sync-delta'

function createDeltaHarness() {
  let revision = 0
  const notes = new Map<string, Record<string, unknown>>()
  const notebooks = new Map<string, Record<string, unknown>>()
  const blocks = new Map<string, Record<string, unknown>>()
  const spreadsheets = new Map<string, Record<string, unknown>>()
  const charts = new Map<string, Record<string, unknown>>()
  const tasks = new Map<string, Record<string, unknown>>()
  const links = new Map<string, Record<string, unknown>>()

  const client = {
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      if (sql.includes('SELECT revision, payload FROM user_workspace')) {
        return { rows: revision > 0 ? [{ revision, payload: null }] : [] }
      }
      if (sql.includes('SELECT revision FROM user_workspace')) {
        return { rows: revision > 0 ? [{ revision }] : [] }
      }
      if (sql.includes('FROM user_notebook WHERE user_id = $1 AND revision > $2')) {
        const since = Number(params[1])
        return { rows: [...notebooks.values()].filter(b => Number(b.revision) > since) }
      }
      if (sql.includes('FROM user_note WHERE user_id = $1 AND revision > $2')) {
        const since = Number(params[1])
        return { rows: [...notes.values()].filter(n => Number(n.revision) > since) }
      }
      if (sql.includes('FROM user_note_block') && sql.includes('revision > $2')) {
        const since = Number(params[1])
        return { rows: [...blocks.values()].filter(b => Number(b.revision) > since) }
      }
      if (sql.includes('FROM user_note_block') && sql.includes('note_id = ANY')) {
        const targetIds = new Set(params[1] as string[])
        return { rows: [...blocks.values()].filter(b => targetIds.has(String(b.note_id))) }
      }
      if (sql.includes('FROM user_spreadsheet WHERE user_id = $1 AND revision > $2')) {
        const since = Number(params[1])
        return { rows: [...spreadsheets.values()].filter(s => Number(s.revision) > since) }
      }
      if (sql.includes('FROM user_chart WHERE user_id = $1 AND revision > $2')) {
        const since = Number(params[1])
        return { rows: [...charts.values()].filter(c => Number(c.revision) > since) }
      }
      if (sql.includes('SELECT theme, editor_spacing')) {
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_notebook ')) {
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
      if (sql.includes('INSERT INTO user_note ')) {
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
      if (sql.includes('INSERT INTO user_note_block ')) {
        const ids = params[1] as string[]
        const noteIds = params[2] as string[]
        const parentIds = params[3] as (string | null)[]
        const positions = params[4] as number[]
        const blockTypes = params[5] as string[]
        const propsList = params[6] as string[]
        const contents = params[7] as (string | null)[]
        const plainTexts = params[8] as string[]
        const rev = params[9]
        for (let i = 0; i < ids.length; i++) {
          blocks.set(ids[i], {
            id: ids[i], note_id: noteIds[i], parent_id: parentIds[i], position: positions[i],
            block_type: blockTypes[i], props: JSON.parse(propsList[i]),
            content: contents[i] === null ? null : JSON.parse(contents[i]!),
            plain_text: plainTexts[i], revision: rev,
          })
        }
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_spreadsheet ')) {
        const ids = params[1] as string[]
        const noteIds = params[2] as string[]
        const titles = params[3] as string[]
        const engines = params[4] as string[]
        const engineVersions = params[5] as string[]
        const workbooks = params[6] as string[]
        const previews = params[7] as string[]
        const rev = params[8]
        for (let i = 0; i < ids.length; i++) {
          spreadsheets.set(ids[i], {
            id: ids[i], note_id: noteIds[i], title: titles[i], engine: engines[i],
            engine_version: engineVersions[i], workbook: JSON.parse(workbooks[i]),
            preview: JSON.parse(previews[i]), revision: rev,
            created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
          })
        }
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_chart ')) {
        const ids = params[1] as string[]
        const noteIds = params[2] as string[]
        const titles = params[3] as string[]
        const chartTypes = params[4] as string[]
        const seriesList = params[5] as string[]
        const rowsList = params[6] as string[]
        const rev = params[7]
        for (let i = 0; i < ids.length; i++) {
          charts.set(ids[i], {
            id: ids[i], note_id: noteIds[i], title: titles[i], chart_type: chartTypes[i],
            series: JSON.parse(seriesList[i]), rows: JSON.parse(rowsList[i]), revision: rev,
            created_at: '2026-01-01T00:00:00.000Z', updated_at: '2026-01-01T00:00:00.000Z',
          })
        }
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_task ')) {
        const ids = params[1] as string[]
        const noteIds = params[2] as string[]
        const blockIds = params[3] as string[]
        const positions = params[4] as number[]
        const texts = params[5] as string[]
        const checked = params[6] as boolean[]
        const rev = params[7]
        for (let i = 0; i < ids.length; i++) {
          tasks.set(ids[i], {
            id: ids[i], note_id: noteIds[i], block_id: blockIds[i], position: positions[i],
            text: texts[i], checked: checked[i], revision: rev, updated_at: '2026-01-01T00:00:00.000Z',
          })
        }
        return { rows: [] }
      }
      if (sql.includes('INSERT INTO user_note_link ')) {
        const sources = params[1] as string[]
        const targets = params[2] as string[]
        const blockIds = params[3] as string[]
        const labels = params[4] as string[]
        for (let i = 0; i < sources.length; i++) {
          links.set(`${sources[i]}:${targets[i]}`, {
            source_note_id: sources[i], target_note_id: targets[i], block_id: blockIds[i], label: labels[i],
          })
        }
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_note_block WHERE user_id = $1 AND note_id = ANY')) {
        const ids = new Set(params[1] as string[])
        for (const [k, v] of blocks) if (ids.has(String(v.note_id))) blocks.delete(k)
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_note_block WHERE user_id = $1 AND id = ANY')) {
        const deleted: { note_id: string }[] = []
        for (const id of params[1] as string[]) {
          const prev = blocks.get(id)
          if (prev) deleted.push({ note_id: String(prev.note_id) })
          blocks.delete(id)
        }
        return { rows: deleted }
      }
      if (sql.includes('DELETE FROM user_task WHERE user_id = $1 AND note_id = ANY')) {
        const ids = new Set(params[1] as string[])
        for (const [k, v] of tasks) if (ids.has(String(v.note_id))) tasks.delete(k)
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_note_link WHERE user_id = $1 AND source_note_id = ANY')) {
        const ids = new Set(params[1] as string[])
        for (const [k, v] of links) if (ids.has(String(v.source_note_id))) links.delete(k)
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_spreadsheet ')) {
        for (const id of params[1] as string[]) spreadsheets.delete(id)
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_chart ')) {
        for (const id of params[1] as string[]) charts.delete(id)
        return { rows: [] }
      }
      if (sql.includes('DELETE FROM user_note ')) {
        for (const id of params[1] as string[]) notes.delete(id)
        return { rows: [] }
      }
      if (sql.includes('FROM user_task t')) {
        const openOnly = sql.includes('t.checked = FALSE')
        return {
          rows: [...tasks.values()]
            .filter(t => !openOnly || t.checked === false)
            .map(t => ({
              ...t,
              note_title: notes.get(String(t.note_id))?.title ?? '',
              notebook_id: notes.get(String(t.note_id))?.notebook_id ?? '',
            })),
        }
      }
      if (sql.includes('FROM user_note_link l')) {
        const targetId = String(params[1])
        return {
          rows: [...links.values()]
            .filter(l => l.target_note_id === targetId)
            .map(l => ({
              ...l,
              title: notes.get(String(l.source_note_id))?.title ?? '',
              notebook_id: notes.get(String(l.source_note_id))?.notebook_id ?? '',
            })),
        }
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
  return { app, client, notes, notebooks, blocks, spreadsheets, charts, tasks, links }
}

describe('delta sync routes', () => {
  it('validates delta payloads strictly including blocks, spreadsheets, charts, and language', () => {
    expect(isValidDeltaPayload({ notes: [], notebooks: [], blocks: [], spreadsheets: [], charts: [] })).toBe(true)
    expect(isValidDeltaPayload({ deletedNoteIds: ['n1'], deletedBlockIds: ['b1'], deletedSpreadsheetIds: ['s1'], deletedChartIds: ['c1'] })).toBe(true)
    expect(isValidDeltaPayload({ settings: { theme: 'dark', language: 'es', toolbarPosition: { x: 0.96, y: 0.1 } } })).toBe(true)
    expect(isValidDeltaPayload({ settings: { toolbarPosition: { x: 2, y: 0.1 } } })).toBe(false)
    expect(isValidDeltaPayload({ blocks: [{ id: 'b1', noteId: 'n1', position: 0, blockType: 'invalid', props: {}, content: null, plainText: '' }] })).toBe(false)
    expect(isValidDeltaPayload({ charts: [{ id: 'c1', noteId: 'n1', title: 'X', chartType: 'scatter', series: [], rows: [] }] })).toBe(false)
    expect(isValidDeltaPayload({ notes: [{ id: 123 }] })).toBe(false)
    expect(isValidDeltaPayload(null)).toBe(false)
  })

  it('pushes changed notes, blocks, spreadsheets, and charts in UNNEST batches and derives tasks & links atomically', async () => {
    const { app, client, notes, blocks, spreadsheets, charts, tasks, links } = createDeltaHarness()
    const push1 = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '0' },
      body: JSON.stringify({
        notebooks: [{ id: 'b1', name: 'Trabajo', description: '' }],
        notes: [
          {
            id: 'n1', notebookId: 'b1', title: 'Primera',
            content: '<p>Ver <a class="note-link" href="#" data-note-id="n2">Segunda</a></p><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><div><p>Revisar presupuesto</p></div></li><li data-type="taskItem" data-checked="true"><div><p>Hecha</p></div></li></ul>',
            favorite: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
          },
          {
            id: 'n2', notebookId: 'b1', title: 'Segunda', content: '',
            favorite: false, createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
          },
        ],
      }),
    })
    expect(push1.status).toBe(200)
    expect(await push1.json()).toEqual({ revision: 1 })
    // Legacy content decomposed into user_note_block and stripped from user_note.content
    expect(notes.get('n1')?.content).toBe('')
    expect(blocks.size).toBe(2)
    expect(tasks.size).toBe(2)
    expect(links.size).toBe(1)

    // Verify dedicated read endpoints for tasks & backlinks
    const openTasksRes = await app.request('/api/tasks?openOnly=true')
    expect(openTasksRes.status).toBe(200)
    const openTasksBody = await openTasksRes.json()
    expect(openTasksBody.tasks).toHaveLength(1)
    expect(openTasksBody.tasks[0].text).toBe('Revisar presupuesto')

    const backlinksRes = await app.request('/api/notes/n2/backlinks')
    expect(backlinksRes.status).toBe(200)
    const backlinksBody = await backlinksRes.json()
    expect(backlinksBody.backlinks).toHaveLength(1)
    expect(backlinksBody.backlinks[0].noteId).toBe('n1')

    // Push explicit blocks + dedicated spreadsheet & chart in a single delta
    const noteInsertCallsBefore = client.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO user_note ')).length
    const push2 = await app.request('/api/sync/delta', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'If-Match': '1' },
      body: JSON.stringify({
        notes: [
          {
            id: 'n2', notebookId: 'b1', title: 'Segunda', content: '',
            favorite: true, createdAt: '2026-01-02T00:00:00.000Z', updatedAt: '2026-01-02T00:00:00.000Z',
          },
          {
            id: 'n3', notebookId: 'b1', title: 'Tercera', content: '',
            favorite: false, createdAt: '2026-01-03T00:00:00.000Z', updatedAt: '2026-01-03T00:00:00.000Z',
          },
        ],
        blocks: [
          { id: 'blk-s1', noteId: 'n2', position: 0, blockType: 'spreadsheet', props: { refId: 'sheet-1' }, content: null, plainText: 'Gastos' },
          { id: 'blk-c1', noteId: 'n3', position: 0, blockType: 'chart', props: { refId: 'chart-1' }, content: null, plainText: 'Ventas' },
        ],
        spreadsheets: [
          { id: 'sheet-1', noteId: 'n2', title: 'Gastos', engine: 'univer', engineVersion: '1.4.0', workbook: { id: 'w1', sheetOrder: ['s1'], sheets: {} }, preview: { sheetName: 'Hoja 1', rows: [['Mes', 'Total']] } },
        ],
        charts: [
          { id: 'chart-1', noteId: 'n3', title: 'Ventas', chartType: 'bar', series: [{ name: 'Q1', color: '#5683c4' }], rows: [{ label: 'Enero', values: [10] }] },
        ],
      }),
    })
    expect(push2.status).toBe(200)
    expect(await push2.json()).toEqual({ revision: 2 })
    expect(spreadsheets.size).toBe(1)
    expect(charts.size).toBe(1)

    const noteInsertCallsAfter = client.query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO user_note ')).length
    expect(noteInsertCallsAfter - noteInsertCallsBefore).toBe(1)

    // Fetching since=1 only returns entities from revision 2
    const delta = await app.request('/api/sync/delta?since=1')
    expect(delta.status).toBe(200)
    const body = await delta.json()
    expect(body.revision).toBe(2)
    expect(body.full).toBe(false)
    expect(body.notebooks).toEqual([])
    expect(body.notes.map((n: { id: string }) => n.id)).toEqual(['n2', 'n3'])
    expect(body.blocks.map((b: { id: string }) => b.id)).toEqual(['blk-s1', 'blk-c1'])
    expect(body.spreadsheets.map((s: { id: string }) => s.id)).toEqual(['sheet-1'])
    expect(body.charts.map((c: { id: string }) => c.id)).toEqual(['chart-1'])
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
