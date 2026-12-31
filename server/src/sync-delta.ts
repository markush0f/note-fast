import type { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import type { Pool, PoolClient } from 'pg'
import {
  blocksToCleanHtml,
  decomposeLegacyHtml,
  extractLinksFromBlocks,
  extractTasksFromBlocks,
  isValidBlock,
  isValidChart,
  isValidSpreadsheet,
  type BlockType,
  type DeltaChart,
  type DeltaNoteBlock,
  type DeltaSpreadsheet,
  type DerivedNoteLink,
  type DerivedTask,
  type JsonNode,
} from './note-decompose'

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
  language?: string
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
  blocks?: DeltaNoteBlock[]
  spreadsheets?: DeltaSpreadsheet[]
  charts?: DeltaChart[]
  deletedNoteIds?: string[]
  deletedNotebookIds?: string[]
  deletedBlockIds?: string[]
  deletedSpreadsheetIds?: string[]
  deletedChartIds?: string[]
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
  if (value.blocks !== undefined && (!Array.isArray(value.blocks) || value.blocks.length > 50_000 || !value.blocks.every(isValidBlock))) return false
  if (value.spreadsheets !== undefined && (!Array.isArray(value.spreadsheets) || value.spreadsheets.length > 1_000 || !value.spreadsheets.every(isValidSpreadsheet))) return false
  if (value.charts !== undefined && (!Array.isArray(value.charts) || value.charts.length > 1_000 || !value.charts.every(isValidChart))) return false
  if (value.deletedNoteIds !== undefined && !isStringIdArray(value.deletedNoteIds, 5_000)) return false
  if (value.deletedNotebookIds !== undefined && !isStringIdArray(value.deletedNotebookIds, 1_000)) return false
  if (value.deletedBlockIds !== undefined && !isStringIdArray(value.deletedBlockIds, 50_000)) return false
  if (value.deletedSpreadsheetIds !== undefined && !isStringIdArray(value.deletedSpreadsheetIds, 1_000)) return false
  if (value.deletedChartIds !== undefined && !isStringIdArray(value.deletedChartIds, 1_000)) return false
  if (value.settings !== undefined) {
    if (!isRecord(value.settings)) return false
    const { theme, editorSpacing, toolbarPosition, language } = value.settings
    if ((theme !== undefined && typeof theme !== 'string')
      || (editorSpacing !== undefined && typeof editorSpacing !== 'string')
      || (toolbarPosition !== undefined && !isValidToolbarPosition(toolbarPosition))
      || (language !== undefined && (typeof language !== 'string' || language.length > 16))) {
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

async function batchUpsertBlocks(
  client: PoolClient,
  userId: string,
  blocks: DeltaNoteBlock[],
  revision: number,
  updateOnConflict: boolean,
) {
  if (!blocks.length) return
  const ids = blocks.map(b => b.id)
  const noteIds = blocks.map(b => b.noteId)
  const parentIds = blocks.map(b => b.parentId ?? null)
  const positions = blocks.map(b => b.position)
  const blockTypes = blocks.map(b => b.blockType)
  const propsList = blocks.map(b => JSON.stringify(b.props ?? {}))
  const contents = blocks.map(b => b.content === null ? null : JSON.stringify(b.content))
  const plainTexts = blocks.map(b => b.plainText ?? '')
  const conflictClause = updateOnConflict
    ? `DO UPDATE SET
         note_id = EXCLUDED.note_id,
         parent_id = EXCLUDED.parent_id,
         position = EXCLUDED.position,
         block_type = EXCLUDED.block_type,
         props = EXCLUDED.props,
         content = EXCLUDED.content,
         plain_text = EXCLUDED.plain_text,
         revision = EXCLUDED.revision,
         updated_at = NOW()`
    : 'DO NOTHING'
  await client.query(
    `INSERT INTO user_note_block (user_id, id, note_id, parent_id, position, block_type, props, content, plain_text, revision, updated_at)
     SELECT $1, id, note_id, parent_id, position, block_type, props, content, plain_text, $10, NOW()
     FROM UNNEST($2::text[], $3::text[], $4::text[], $5::integer[], $6::text[], $7::jsonb[], $8::jsonb[], $9::text[])
       AS t(id, note_id, parent_id, position, block_type, props, content, plain_text)
     ON CONFLICT (user_id, id) ${conflictClause}`,
    [userId, ids, noteIds, parentIds, positions, blockTypes, propsList, contents, plainTexts, revision],
  )
}

async function batchUpsertSpreadsheets(
  client: PoolClient,
  userId: string,
  spreadsheets: DeltaSpreadsheet[],
  revision: number,
  updateOnConflict: boolean,
) {
  if (!spreadsheets.length) return
  const ids = spreadsheets.map(s => s.id)
  const noteIds = spreadsheets.map(s => s.noteId)
  const titles = spreadsheets.map(s => s.title)
  const engines = spreadsheets.map(s => s.engine)
  const engineVersions = spreadsheets.map(s => s.engineVersion)
  const workbooks = spreadsheets.map(s => JSON.stringify(s.workbook))
  const previews = spreadsheets.map(s => JSON.stringify(s.preview))
  const conflictClause = updateOnConflict
    ? `DO UPDATE SET
         note_id = EXCLUDED.note_id,
         title = EXCLUDED.title,
         engine = EXCLUDED.engine,
         engine_version = EXCLUDED.engine_version,
         workbook = EXCLUDED.workbook,
         preview = EXCLUDED.preview,
         revision = EXCLUDED.revision,
         updated_at = NOW()`
    : 'DO NOTHING'
  await client.query(
    `INSERT INTO user_spreadsheet (user_id, id, note_id, title, engine, engine_version, workbook, preview, revision, created_at, updated_at)
     SELECT $1, id, note_id, title, engine, engine_version, workbook, preview, $9, NOW(), NOW()
     FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::jsonb[], $8::jsonb[])
       AS t(id, note_id, title, engine, engine_version, workbook, preview)
     ON CONFLICT (user_id, id) ${conflictClause}`,
    [userId, ids, noteIds, titles, engines, engineVersions, workbooks, previews, revision],
  )
}

async function batchUpsertCharts(
  client: PoolClient,
  userId: string,
  charts: DeltaChart[],
  revision: number,
  updateOnConflict: boolean,
) {
  if (!charts.length) return
  const ids = charts.map(c => c.id)
  const noteIds = charts.map(c => c.noteId)
  const titles = charts.map(c => c.title)
  const chartTypes = charts.map(c => c.chartType)
  const seriesList = charts.map(c => JSON.stringify(c.series))
  const rowsList = charts.map(c => JSON.stringify(c.rows))
  const conflictClause = updateOnConflict
    ? `DO UPDATE SET
         note_id = EXCLUDED.note_id,
         title = EXCLUDED.title,
         chart_type = EXCLUDED.chart_type,
         series = EXCLUDED.series,
         rows = EXCLUDED.rows,
         revision = EXCLUDED.revision,
         updated_at = NOW()`
    : 'DO NOTHING'
  await client.query(
    `INSERT INTO user_chart (user_id, id, note_id, title, chart_type, series, rows, revision, created_at, updated_at)
     SELECT $1, id, note_id, title, chart_type, series, rows, $8, NOW(), NOW()
     FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[], $6::jsonb[], $7::jsonb[])
       AS t(id, note_id, title, chart_type, series, rows)
     ON CONFLICT (user_id, id) ${conflictClause}`,
    [userId, ids, noteIds, titles, chartTypes, seriesList, rowsList, revision],
  )
}

async function syncDerivedForNotes(
  client: PoolClient,
  userId: string,
  noteIds: string[],
  revision: number,
) {
  if (!noteIds.length) return
  const uniqueNoteIds = [...new Set(noteIds)]
  const blocksRes = await client.query<{
    id: string; note_id: string; parent_id: string | null; position: number
    block_type: BlockType; props: Record<string, unknown>; content: JsonNode[] | null; plain_text: string
  }>(
    `SELECT id, note_id, parent_id, position, block_type, props, content, plain_text
     FROM user_note_block
     WHERE user_id = $1 AND note_id = ANY($2::text[])
     ORDER BY note_id, position`,
    [userId, uniqueNoteIds],
  )

  const byNote = new Map<string, DeltaNoteBlock[]>()
  for (const row of blocksRes.rows) {
    const list = byNote.get(row.note_id) ?? []
    list.push({
      id: row.id,
      noteId: row.note_id,
      parentId: row.parent_id,
      position: row.position,
      blockType: row.block_type,
      props: row.props ?? {},
      content: row.content,
      plainText: row.plain_text ?? '',
    })
    byNote.set(row.note_id, list)
  }

  const allTasks: DerivedTask[] = []
  const allLinks: DerivedNoteLink[] = []
  for (const noteId of uniqueNoteIds) {
    const blocks = byNote.get(noteId) ?? []
    allTasks.push(...extractTasksFromBlocks(noteId, blocks))
    allLinks.push(...extractLinksFromBlocks(noteId, blocks))
  }

  await client.query(
    'DELETE FROM user_task WHERE user_id = $1 AND note_id = ANY($2::text[])',
    [userId, uniqueNoteIds],
  )
  if (allTasks.length) {
    await client.query(
      `INSERT INTO user_task (user_id, id, note_id, block_id, position, text, checked, revision, updated_at)
       SELECT $1, id, note_id, block_id, position, text, checked, $8, NOW()
       FROM UNNEST($2::text[], $3::text[], $4::text[], $5::integer[], $6::text[], $7::boolean[])
         AS t(id, note_id, block_id, position, text, checked)
       ON CONFLICT (user_id, id) DO UPDATE SET
         block_id = EXCLUDED.block_id,
         position = EXCLUDED.position,
         text = EXCLUDED.text,
         checked = EXCLUDED.checked,
         revision = EXCLUDED.revision,
         updated_at = NOW()`,
      [
        userId,
        allTasks.map(t => t.id),
        allTasks.map(t => t.noteId),
        allTasks.map(t => t.blockId),
        allTasks.map(t => t.position),
        allTasks.map(t => t.text),
        allTasks.map(t => t.checked),
        revision,
      ],
    )
  }

  await client.query(
    'DELETE FROM user_note_link WHERE user_id = $1 AND source_note_id = ANY($2::text[])',
    [userId, uniqueNoteIds],
  )
  if (allLinks.length) {
    await client.query(
      `INSERT INTO user_note_link (user_id, source_note_id, target_note_id, block_id, label)
       SELECT $1, source_note_id, target_note_id, block_id, label
       FROM UNNEST($2::text[], $3::text[], $4::text[], $5::text[])
         AS t(source_note_id, target_note_id, block_id, label)
       ON CONFLICT (user_id, source_note_id, target_note_id) DO UPDATE SET
         block_id = EXCLUDED.block_id,
         label = EXCLUDED.label`,
      [
        userId,
        allLinks.map(l => l.sourceNoteId),
        allLinks.map(l => l.targetNoteId),
        allLinks.map(l => l.blockId),
        allLinks.map(l => l.label),
      ],
    )
  }
}

export async function backfillLegacyNotesForUser(client: PoolClient, userId: string): Promise<number> {
  const legacyRes = await client.query<{
    id: string; content: string; revision: number; updated_at: Date | string
  }>(
    `SELECT n.id, n.content, n.revision, n.updated_at
     FROM user_note n
     WHERE n.user_id = $1
       AND n.content <> ''
       AND NOT EXISTS (
         SELECT 1 FROM user_note_block b WHERE b.user_id = n.user_id AND b.note_id = n.id
       )`,
    [userId],
  )
  if (!legacyRes.rows.length) return 0

  const blocks: DeltaNoteBlock[] = []
  const spreadsheets: DeltaSpreadsheet[] = []
  const charts: DeltaChart[] = []
  const noteIds: string[] = []
  let maxRev = 1

  for (const row of legacyRes.rows) {
    const ts = row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at)
    const decomposed = decomposeLegacyHtml(row.id, row.content, ts)
    blocks.push(...decomposed.blocks)
    spreadsheets.push(...decomposed.spreadsheets)
    charts.push(...decomposed.charts)
    noteIds.push(row.id)
    if (row.revision > maxRev) maxRev = row.revision
  }

  await batchUpsertBlocks(client, userId, blocks, maxRev, false)
  await batchUpsertSpreadsheets(client, userId, spreadsheets, maxRev, false)
  await batchUpsertCharts(client, userId, charts, maxRev, false)
  await syncDerivedForNotes(client, userId, noteIds, maxRev)

  // Clear duplicated monolithic HTML payload from user_note now that blocks/spreadsheets/charts own it.
  await client.query(
    `UPDATE user_note SET content = '', content_md = ''
     WHERE user_id = $1 AND id = ANY($2::text[])`,
    [userId, noteIds],
  )
  return noteIds.length
}

export async function backfillAllUsersNotes(database: Pick<Pool, 'query' | 'connect'>): Promise<number> {
  const usersRes = await database.query<{ user_id: string }>(
    `SELECT DISTINCT user_id FROM user_note WHERE content <> ''`,
  )
  let total = 0
  for (const { user_id } of usersRes.rows) {
    const client = await database.connect()
    try {
      await client.query('BEGIN')
      await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [user_id])
      total += await backfillLegacyNotesForUser(client, user_id)
      await client.query('COMMIT')
    } catch (error) {
      await client.query('ROLLBACK')
      throw error
    } finally {
      client.release()
    }
  }
  return total
}

async function hydrateFromLegacyWorkspace(client: PoolClient, userId: string, revision: number, payload: unknown) {
  if (!isRecord(payload) || ![4, 5].includes(Number(payload.version))) return
  const notebooks = Array.isArray(payload.notebooks) ? payload.notebooks.filter(isValidNotebook) : []
  const notes = Array.isArray(payload.notes) ? payload.notes.filter(isValidNote) : []
  await batchUpsertNotebooks(client, userId, notebooks, revision || 1, false)
  await batchUpsertNotes(client, userId, notes, revision || 1, false)
  await backfillLegacyNotesForUser(client, userId)
  await client.query(
    `INSERT INTO user_settings (user_id, theme, editor_spacing, toolbar_position, language, revision, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, NOW())
     ON CONFLICT (user_id) DO NOTHING`,
    [
      userId,
      typeof payload.theme === 'string' ? payload.theme : null,
      typeof payload.editorSpacing === 'string' ? payload.editorSpacing : null,
      serializeToolbarPosition(payload.toolbarPosition),
      typeof payload.language === 'string' ? payload.language : null,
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
  } else {
    await backfillLegacyNotesForUser(client, userId)
  }
}

const toIso = (value: Date | string | null) => value == null ? undefined : (value instanceof Date ? value.toISOString() : value)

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

  const [notebooksRes, notesRes, blocksRes, spreadsheetsRes, chartsRes, settingsRes] = await Promise.all([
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
      id: string; note_id: string; parent_id: string | null; position: number
      block_type: BlockType; props: Record<string, unknown>; content: JsonNode[] | null; plain_text: string
    }>(
      'SELECT id, note_id, parent_id, position, block_type, props, content, plain_text FROM user_note_block WHERE user_id = $1 ORDER BY note_id, position',
      [userId],
    ),
    database.query<{
      id: string; note_id: string; title: string; engine: string; engine_version: string
      workbook: Record<string, unknown>; preview: { sheetName: string; rows: string[][] }
      created_at: Date | string; updated_at: Date | string
    }>(
      'SELECT id, note_id, title, engine, engine_version, workbook, preview, created_at, updated_at FROM user_spreadsheet WHERE user_id = $1',
      [userId],
    ),
    database.query<{
      id: string; note_id: string; title: string; chart_type: 'bar' | 'line' | 'pie'
      series: { name: string; color: string }[]; rows: { label: string; values: number[] }[]
      created_at: Date | string; updated_at: Date | string
    }>(
      'SELECT id, note_id, title, chart_type, series, rows, created_at, updated_at FROM user_chart WHERE user_id = $1',
      [userId],
    ),
    database.query<{
      theme: string | null; editor_spacing: string | null; toolbar_position: string | null; language: string | null
    }>(
      'SELECT theme, editor_spacing, toolbar_position, language FROM user_settings WHERE user_id = $1',
      [userId],
    ),
  ])

  if (!notebooksRes.rows.length && !notesRes.rows.length && !settingsRes.rows.length) {
    return { workspace: legacyPayload, revision }
  }

  const blocks: DeltaNoteBlock[] = blocksRes.rows.map(row => ({
    id: row.id,
    noteId: row.note_id,
    parentId: row.parent_id,
    position: row.position,
    blockType: row.block_type,
    props: row.props ?? {},
    content: row.content,
    plainText: row.plain_text ?? '',
  }))
  const blocksByNote = new Map<string, DeltaNoteBlock[]>()
  for (const b of blocks) {
    const list = blocksByNote.get(b.noteId) ?? []
    list.push(b)
    blocksByNote.set(b.noteId, list)
  }

  const spreadsheets: DeltaSpreadsheet[] = spreadsheetsRes.rows.map(row => ({
    id: row.id,
    noteId: row.note_id,
    title: row.title,
    engine: row.engine,
    engineVersion: row.engine_version,
    workbook: row.workbook,
    preview: row.preview,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }))

  const charts: DeltaChart[] = chartsRes.rows.map(row => ({
    id: row.id,
    noteId: row.note_id,
    title: row.title,
    chartType: row.chart_type,
    series: row.series,
    rows: row.rows,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }))

  const notebooks: DeltaNotebook[] = notebooksRes.rows.map(row => ({
    id: row.id,
    name: row.name,
    description: row.description,
    ...(row.icon ? { icon: row.icon } : {}),
    ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
  }))

  const notes: DeltaNote[] = notesRes.rows.map(row => {
    const noteBlocks = blocksByNote.get(row.id)
    const content = noteBlocks?.length ? blocksToCleanHtml(noteBlocks) : row.content
    return {
      id: row.id,
      notebookId: row.notebook_id,
      title: row.title,
      content,
      favorite: row.favorite,
      ...(row.icon ? { icon: row.icon } : {}),
      createdAt: toIso(row.created_at)!,
      updatedAt: toIso(row.updated_at)!,
      ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
    }
  })

  const settingsRow = settingsRes.rows[0]
  const toolbarPosition = deserializeToolbarPosition(settingsRow?.toolbar_position ?? null)
  return {
    revision,
    workspace: {
      version: 5,
      notebooks,
      notes,
      blocks,
      spreadsheets,
      charts,
      ...(settingsRow?.theme ? { theme: settingsRow.theme } : {}),
      ...(settingsRow?.editor_spacing ? { editorSpacing: settingsRow.editor_spacing } : {}),
      ...(toolbarPosition !== undefined ? { toolbarPosition } : {}),
      ...(settingsRow?.language ? { language: settingsRow.language } : {}),
    },
  }
}

export function deltaSyncRoutes(
  app: Hono<{ Bindings: { clientIp?: string } }>,
  database: Pick<Pool, 'query' | 'connect'>,
  userFor: (request: Request) => Promise<{ id: string } | undefined>,
) {
  app.use('/api/sync/delta', bodyLimit({
    maxSize: 10 * 1024 * 1024,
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

      if (since === 0 && ws.rows[0]?.payload) {
        await ensureHydratedFromLegacy(client, user.id, revision, ws.rows[0].payload)
      }

      const [notebooksRes, notesRes, blocksRes, spreadsheetsRes, chartsRes, settingsRes] = await Promise.all([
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
          id: string; note_id: string; parent_id: string | null; position: number
          block_type: BlockType; props: Record<string, unknown>; content: JsonNode[] | null; plain_text: string
        }>(
          'SELECT id, note_id, parent_id, position, block_type, props, content, plain_text FROM user_note_block WHERE user_id = $1 AND revision > $2 ORDER BY note_id, position',
          [user.id, since],
        ),
        client.query<{
          id: string; note_id: string; title: string; engine: string; engine_version: string
          workbook: Record<string, unknown>; preview: { sheetName: string; rows: string[][] }
          created_at: Date | string; updated_at: Date | string
        }>(
          'SELECT id, note_id, title, engine, engine_version, workbook, preview, created_at, updated_at FROM user_spreadsheet WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
        client.query<{
          id: string; note_id: string; title: string; chart_type: 'bar' | 'line' | 'pie'
          series: { name: string; color: string }[]; rows: { label: string; values: number[] }[]
          created_at: Date | string; updated_at: Date | string
        }>(
          'SELECT id, note_id, title, chart_type, series, rows, created_at, updated_at FROM user_chart WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
        client.query<{
          theme: string | null; editor_spacing: string | null; toolbar_position: string | null; language: string | null
        }>(
          'SELECT theme, editor_spacing, toolbar_position, language FROM user_settings WHERE user_id = $1 AND revision > $2',
          [user.id, since],
        ),
      ])
      await client.query('COMMIT')

      const notebooks: DeltaNotebook[] = notebooksRes.rows.map(row => ({
        id: row.id,
        name: row.name,
        description: row.description,
        ...(row.icon ? { icon: row.icon } : {}),
        ...(row.deleted_at ? { deletedAt: toIso(row.deleted_at) } : {}),
      }))
      const blocks: DeltaNoteBlock[] = blocksRes.rows.map(row => ({
        id: row.id,
        noteId: row.note_id,
        parentId: row.parent_id,
        position: row.position,
        blockType: row.block_type,
        props: row.props ?? {},
        content: row.content,
        plainText: row.plain_text ?? '',
      }))
      const spreadsheets: DeltaSpreadsheet[] = spreadsheetsRes.rows.map(row => ({
        id: row.id,
        noteId: row.note_id,
        title: row.title,
        engine: row.engine,
        engineVersion: row.engine_version,
        workbook: row.workbook,
        preview: row.preview,
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at),
      }))
      const charts: DeltaChart[] = chartsRes.rows.map(row => ({
        id: row.id,
        noteId: row.note_id,
        title: row.title,
        chartType: row.chart_type,
        series: row.series,
        rows: row.rows,
        createdAt: toIso(row.created_at),
        updatedAt: toIso(row.updated_at),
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
        ...(settingsRow.language ? { language: settingsRow.language } : {}),
      } : undefined

      return c.json({
        revision,
        full: since === 0,
        notebooks,
        notes,
        blocks,
        spreadsheets,
        charts,
        ...(settings ? { settings } : {}),
      })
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
      if (current.rows[0]?.payload) {
        await ensureHydratedFromLegacy(client, user.id, currentRev, current.rows[0].payload)
      }
      const nextRev = currentRev + 1

      await batchUpsertNotebooks(client, user.id, body.notebooks ?? [], nextRev, true)

      const incomingBlocks = [...(body.blocks ?? [])]
      const incomingSpreadsheets = [...(body.spreadsheets ?? [])]
      const incomingCharts = [...(body.charts ?? [])]
      const explicitBlockNoteIds = new Set(incomingBlocks.map(b => b.noteId))
      const decomposedNoteIds: string[] = []

      // Normalize notes: if a note arrives with legacy HTML content and no explicit blocks,
      // decompose it server-side into user_note_block / user_spreadsheet / user_chart.
      const normalizedNotes: DeltaNote[] = (body.notes ?? []).map(note => {
        if (!explicitBlockNoteIds.has(note.id) && note.content.trim()) {
          const decomposed = decomposeLegacyHtml(note.id, note.content, note.updatedAt)
          incomingBlocks.push(...decomposed.blocks)
          incomingSpreadsheets.push(...decomposed.spreadsheets)
          incomingCharts.push(...decomposed.charts)
          decomposedNoteIds.push(note.id)
        }
        return { ...note, content: '', contentMd: '' }
      })

      await batchUpsertNotes(client, user.id, normalizedNotes, nextRev, true)

      // Track notes whose derived tables (user_task, user_note_link) need atomic refresh.
      const affectedNoteIds = new Set<string>(decomposedNoteIds)
      for (const b of incomingBlocks) affectedNoteIds.add(b.noteId)

      if (decomposedNoteIds.length) {
        await client.query(
          'DELETE FROM user_note_block WHERE user_id = $1 AND note_id = ANY($2::text[])',
          [user.id, decomposedNoteIds],
        )
      }

      if (body.deletedBlockIds?.length) {
        const deletedBlocksRes = await client.query<{ note_id: string }>(
          'DELETE FROM user_note_block WHERE user_id = $1 AND id = ANY($2::text[]) RETURNING note_id',
          [user.id, body.deletedBlockIds],
        )
        for (const row of deletedBlocksRes.rows) affectedNoteIds.add(row.note_id)
      }

      await batchUpsertBlocks(client, user.id, incomingBlocks, nextRev, true)
      await batchUpsertSpreadsheets(client, user.id, incomingSpreadsheets, nextRev, true)
      await batchUpsertCharts(client, user.id, incomingCharts, nextRev, true)

      if (body.deletedSpreadsheetIds?.length) {
        await client.query(
          'DELETE FROM user_spreadsheet WHERE user_id = $1 AND id = ANY($2::text[])',
          [user.id, body.deletedSpreadsheetIds],
        )
      }
      if (body.deletedChartIds?.length) {
        await client.query(
          'DELETE FROM user_chart WHERE user_id = $1 AND id = ANY($2::text[])',
          [user.id, body.deletedChartIds],
        )
      }
      if (body.deletedNoteIds?.length) {
        for (const id of body.deletedNoteIds) affectedNoteIds.delete(id)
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

      if (affectedNoteIds.size) {
        await syncDerivedForNotes(client, user.id, [...affectedNoteIds], nextRev)
      }

      if (body.settings) {
        await client.query(
          `INSERT INTO user_settings (user_id, theme, editor_spacing, toolbar_position, language, revision, updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, NOW())
           ON CONFLICT (user_id) DO UPDATE SET
             theme = COALESCE(EXCLUDED.theme, user_settings.theme),
             editor_spacing = COALESCE(EXCLUDED.editor_spacing, user_settings.editor_spacing),
             toolbar_position = COALESCE(EXCLUDED.toolbar_position, user_settings.toolbar_position),
             language = COALESCE(EXCLUDED.language, user_settings.language),
             revision = EXCLUDED.revision,
             updated_at = NOW()`,
          [
            user.id,
            body.settings.theme ?? null,
            body.settings.editorSpacing ?? null,
            serializeToolbarPosition(body.settings.toolbarPosition),
            body.settings.language ?? null,
            nextRev,
          ],
        )
      }

      if (current.rows.length) {
        await client.query(
          'UPDATE user_workspace SET revision = $2, updated_at = NOW() WHERE user_id = $1',
          [user.id, nextRev],
        )
      } else {
        await client.query(
          `INSERT INTO user_workspace (user_id, payload, revision, updated_at)
           VALUES ($1, '{"version":5,"notes":[],"notebooks":[]}'::jsonb, $2, NOW())`,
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

  // Dedicated read endpoints powered by the normalized tables & indexes
  app.get('/api/tasks', async (c) => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const openOnly = c.req.query('openOnly') === 'true'
    const result = await database.query<{
      id: string; note_id: string; note_title: string; notebook_id: string
      block_id: string | null; position: number; text: string; checked: boolean; updated_at: Date | string
    }>(
      `SELECT t.id, t.note_id, n.title AS note_title, n.notebook_id, t.block_id, t.position, t.text, t.checked, t.updated_at
       FROM user_task t
       JOIN user_note n ON n.user_id = t.user_id AND n.id = t.note_id
       WHERE t.user_id = $1 AND n.deleted_at IS NULL ${openOnly ? 'AND t.checked = FALSE' : ''}
       ORDER BY n.updated_at DESC, t.position ASC`,
      [user.id],
    )
    return c.json({
      tasks: result.rows.map(row => ({
        id: row.id,
        noteId: row.note_id,
        noteTitle: row.note_title,
        notebookId: row.notebook_id,
        blockId: row.block_id,
        position: row.position,
        text: row.text,
        checked: row.checked,
        updatedAt: toIso(row.updated_at),
      })),
    })
  })

  app.get('/api/notes/:id/backlinks', async (c) => {
    const user = await userFor(c.req.raw)
    if (!user) return c.json({ error: 'unauthorized' }, 401)
    const targetId = c.req.param('id')
    const result = await database.query<{
      source_note_id: string; title: string; notebook_id: string; block_id: string | null; label: string
    }>(
      `SELECT l.source_note_id, n.title, n.notebook_id, l.block_id, l.label
       FROM user_note_link l
       JOIN user_note n ON n.user_id = l.user_id AND n.id = l.source_note_id
       WHERE l.user_id = $1 AND l.target_note_id = $2 AND n.deleted_at IS NULL
       ORDER BY n.updated_at DESC`,
      [user.id, targetId],
    )
    return c.json({
      backlinks: result.rows.map(row => ({
        noteId: row.source_note_id,
        title: row.title,
        notebookId: row.notebook_id,
        blockId: row.block_id,
        label: row.label,
      })),
    })
  })
}
