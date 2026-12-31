import { createHash } from 'node:crypto'

export const BLOCK_TYPES = [
  'paragraph',
  'heading',
  'bullet_list',
  'ordered_list',
  'task_list',
  'blockquote',
  'code_block',
  'horizontal_rule',
  'table',
  'attachment',
  'spreadsheet',
  'chart',
] as const

export type BlockType = (typeof BLOCK_TYPES)[number]
const BLOCK_TYPE_SET = new Set<string>(BLOCK_TYPES)

export interface JsonMark {
  type: string
  attrs?: Record<string, unknown>
}

export interface JsonNode {
  type: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  marks?: JsonMark[]
  text?: string
}

export interface DeltaNoteBlock {
  id: string
  noteId: string
  parentId?: string | null
  position: number
  blockType: BlockType
  props: Record<string, unknown>
  content: JsonNode[] | null
  plainText: string
}

export interface DeltaSpreadsheet {
  id: string
  noteId: string
  title: string
  engine: string
  engineVersion: string
  workbook: Record<string, unknown>
  preview: { sheetName: string; rows: string[][] }
  createdAt?: string
  updatedAt?: string
}

export interface DeltaChart {
  id: string
  noteId: string
  title: string
  chartType: 'bar' | 'line' | 'pie'
  series: { name: string; color: string }[]
  rows: { label: string; values: number[] }[]
  createdAt?: string
  updatedAt?: string
}

export interface DerivedTask {
  id: string
  noteId: string
  blockId: string
  position: number
  text: string
  checked: boolean
}

export interface DerivedNoteLink {
  sourceNoteId: string
  targetNoteId: string
  blockId: string
  label: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isValidBlock(value: unknown): value is DeltaNoteBlock {
  if (!isRecord(value)) return false
  return typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 128
    && typeof value.noteId === 'string' && value.noteId.length > 0 && value.noteId.length <= 128
    && (value.parentId === undefined || value.parentId === null || (typeof value.parentId === 'string' && value.parentId.length <= 128))
    && typeof value.position === 'number' && Number.isInteger(value.position) && value.position >= 0 && value.position <= 100_000
    && typeof value.blockType === 'string' && BLOCK_TYPE_SET.has(value.blockType)
    && isRecord(value.props)
    && (value.content === null || Array.isArray(value.content))
    && typeof value.plainText === 'string'
}

export function isValidSpreadsheet(value: unknown): value is DeltaSpreadsheet {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || !value.id.length || value.id.length > 128) return false
  if (typeof value.noteId !== 'string' || !value.noteId.length || value.noteId.length > 128) return false
  if (typeof value.title !== 'string' || typeof value.engine !== 'string' || typeof value.engineVersion !== 'string') return false
  if (!isRecord(value.workbook) || !isRecord(value.preview)) return false
  const preview = value.preview
  if (typeof preview.sheetName !== 'string' || !Array.isArray(preview.rows)) return false
  return true
}

export function isValidChart(value: unknown): value is DeltaChart {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || !value.id.length || value.id.length > 128) return false
  if (typeof value.noteId !== 'string' || !value.noteId.length || value.noteId.length > 128) return false
  if (typeof value.title !== 'string') return false
  if (!['bar', 'line', 'pie'].includes(String(value.chartType))) return false
  if (!Array.isArray(value.series) || !Array.isArray(value.rows)) return false
  return true
}

export function deterministicUuid(seed: string): string {
  const hex = createHash('sha256').update(seed).digest('hex').slice(0, 32)
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`
}

// --- Lightweight zero-dependency HTML parser for server-side legacy migration ---

interface HtmlElement {
  kind: 'element'
  tag: string
  attrs: Record<string, string>
  children: HtmlNode[]
}
interface HtmlText {
  kind: 'text'
  value: string
}
type HtmlNode = HtmlElement | HtmlText

const VOID_TAGS = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'area', 'base', 'embed', 'source', 'wbr'])

function decodeEntities(raw: string): string {
  return raw.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, code: string) => {
    const lower = code.toLowerCase()
    if (lower === 'amp') return '&'
    if (lower === 'lt') return '<'
    if (lower === 'gt') return '>'
    if (lower === 'quot') return '"'
    if (lower === 'apos') return "'"
    if (lower === 'nbsp') return '\u00a0'
    if (lower.startsWith('#x')) {
      const cp = Number.parseInt(lower.slice(2), 16)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match
    }
    if (lower.startsWith('#')) {
      const cp = Number.parseInt(lower.slice(1), 10)
      return Number.isFinite(cp) ? String.fromCodePoint(cp) : match
    }
    return match
  })
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(raw)) !== null) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    attrs[name] = decodeEntities(value)
  }
  return attrs
}

function parseHtmlFragment(html: string): HtmlNode[] {
  const root: HtmlElement = { kind: 'element', tag: 'root', attrs: {}, children: [] }
  const stack: HtmlElement[] = [root]
  const tokenPattern = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:\s+[^<>"]*?(?:"[^"]*"|'[^']*')?)*?)\s*(\/?)>|([^<]+)/g
  let match: RegExpExecArray | null
  while ((match = tokenPattern.exec(html)) !== null) {
    if (match[5] !== undefined) {
      const text = decodeEntities(match[5])
      if (text) stack[stack.length - 1].children.push({ kind: 'text', value: text })
      continue
    }
    if (match[1] !== undefined) {
      const closing = match[1].toLowerCase()
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tag === closing) {
          stack.length = i
          break
        }
      }
      continue
    }
    if (match[2] !== undefined) {
      const tag = match[2].toLowerCase()
      const attrs = parseAttributes(match[3] ?? '')
      const selfClosing = match[4] === '/' || VOID_TAGS.has(tag)
      const element: HtmlElement = { kind: 'element', tag, attrs, children: [] }
      stack[stack.length - 1].children.push(element)
      if (!selfClosing) stack.push(element)
    }
  }
  return root.children
}

function parseStyle(style: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!style) return out
  for (const part of style.split(';')) {
    const idx = part.indexOf(':')
    if (idx < 0) continue
    const key = part.slice(0, idx).trim().toLowerCase()
    const val = part.slice(idx + 1).trim()
    if (key && val) out[key] = val
  }
  return out
}

function collectInline(nodes: HtmlNode[], activeMarks: JsonMark[] = []): JsonNode[] {
  const out: JsonNode[] = []
  for (const node of nodes) {
    if (node.kind === 'text') {
      if (!node.value) continue
      out.push(activeMarks.length ? { type: 'text', text: node.value, marks: activeMarks } : { type: 'text', text: node.value })
      continue
    }
    const { tag, attrs, children } = node
    if (tag === 'br') {
      out.push({ type: 'hardBreak' })
      continue
    }
    let nextMark: JsonMark | null = null
    if (tag === 'strong' || tag === 'b') nextMark = { type: 'bold' }
    else if (tag === 'em' || tag === 'i') nextMark = { type: 'italic' }
    else if (tag === 'u') nextMark = { type: 'underline' }
    else if (tag === 's' || tag === 'del' || tag === 'strike') nextMark = { type: 'strike' }
    else if (tag === 'code') nextMark = { type: 'code' }
    else if (tag === 'a') {
      if (attrs['data-note-id']) {
        nextMark = { type: 'noteLink', attrs: { id: attrs['data-note-id'] } }
      } else if (attrs.href) {
        nextMark = {
          type: 'link',
          attrs: {
            href: attrs.href,
            target: attrs.target ?? '_blank',
            rel: attrs.rel ?? 'noopener noreferrer',
          },
        }
      }
    } else if (tag === 'span' && attrs.style) {
      const style = parseStyle(attrs.style)
      const textStyleAttrs: Record<string, string> = {}
      if (style.color) textStyleAttrs.color = style.color
      if (style['font-size']) textStyleAttrs.fontSize = style['font-size']
      if (Object.keys(textStyleAttrs).length) nextMark = { type: 'textStyle', attrs: textStyleAttrs }
    }
    const marks = nextMark ? [...activeMarks, nextMark] : activeMarks
    out.push(...collectInline(children, marks))
  }
  return out
}

function nodeText(nodes: HtmlNode[]): string {
  let out = ''
  for (const n of nodes) {
    if (n.kind === 'text') out += n.value
    else out += nodeText(n.children)
  }
  return out
}

function convertListItems(el: HtmlElement, isTaskList: boolean): JsonNode[] {
  const items: JsonNode[] = []
  for (const child of el.children) {
    if (child.kind !== 'element' || child.tag !== 'li') continue
    const itemIsTask = isTaskList || child.attrs['data-type'] === 'taskItem'
    const checked = child.attrs['data-checked'] === 'true'
      || child.children.some(c => c.kind === 'element' && c.tag === 'label' && c.children.some(i => i.kind === 'element' && i.tag === 'input' && 'checked' in i.attrs))

    const content: JsonNode[] = []
    const inlineBuffer: HtmlNode[] = []
    const flushInline = () => {
      if (!inlineBuffer.length) return
      const inlines = collectInline(inlineBuffer)
      inlineBuffer.length = 0
      if (inlines.length) content.push({ type: 'paragraph', content: inlines })
    }

    const inspectChildren = (list: HtmlNode[]) => {
      for (const c of list) {
        if (c.kind === 'element') {
          if (itemIsTask && c.tag === 'label') continue
          if (c.tag === 'div') { inspectChildren(c.children); continue }
          if (c.tag === 'p') {
            flushInline()
            const inlines = collectInline(c.children)
            content.push(inlines.length ? { type: 'paragraph', content: inlines } : { type: 'paragraph' })
            continue
          }
          if (c.tag === 'ul') {
            flushInline()
            const nestedTask = c.attrs['data-type'] === 'taskList'
            content.push({ type: nestedTask ? 'taskList' : 'bulletList', content: convertListItems(c, nestedTask) })
            continue
          }
          if (c.tag === 'ol') {
            flushInline()
            content.push({ type: 'orderedList', content: convertListItems(c, false) })
            continue
          }
        }
        inlineBuffer.push(c)
      }
    }

    inspectChildren(child.children)
    flushInline()
    if (!content.length) content.push({ type: 'paragraph' })

    items.push(
      itemIsTask
        ? { type: 'taskItem', attrs: { checked }, content }
        : { type: 'listItem', content },
    )
  }
  return items
}

function convertTable(el: HtmlElement): JsonNode[] {
  const rows: JsonNode[] = []
  const collectRows = (nodes: HtmlNode[]) => {
    for (const n of nodes) {
      if (n.kind !== 'element') continue
      if (n.tag === 'thead' || n.tag === 'tbody' || n.tag === 'tfoot') { collectRows(n.children); continue }
      if (n.tag !== 'tr') continue
      const cells: JsonNode[] = []
      for (const cell of n.children) {
        if (cell.kind !== 'element' || (cell.tag !== 'th' && cell.tag !== 'td')) continue
        const colspan = Number(cell.attrs.colspan ?? '1') || 1
        const rowspan = Number(cell.attrs.rowspan ?? '1') || 1
        const cellContent: JsonNode[] = []
        const inlineBuf: HtmlNode[] = []
        for (const cc of cell.children) {
          if (cc.kind === 'element' && cc.tag === 'p') {
            if (inlineBuf.length) {
              const inlines = collectInline(inlineBuf)
              inlineBuf.length = 0
              if (inlines.length) cellContent.push({ type: 'paragraph', content: inlines })
            }
            const inlines = collectInline(cc.children)
            cellContent.push(inlines.length ? { type: 'paragraph', content: inlines } : { type: 'paragraph' })
          } else {
            inlineBuf.push(cc)
          }
        }
        if (inlineBuf.length) {
          const inlines = collectInline(inlineBuf)
          if (inlines.length) cellContent.push({ type: 'paragraph', content: inlines })
        }
        if (!cellContent.length) cellContent.push({ type: 'paragraph' })
        cells.push({
          type: cell.tag === 'th' ? 'tableHeader' : 'tableCell',
          attrs: { colspan, rowspan, colwidth: null },
          content: cellContent,
        })
      }
      if (cells.length) rows.push({ type: 'tableRow', content: cells })
    }
  }
  collectRows(el.children)
  return rows
}

export function extractPlainTextFromJson(nodes: JsonNode[] | null | undefined): string {
  if (!nodes?.length) return ''
  const parts: string[] = []
  const walk = (list: JsonNode[]) => {
    for (const node of list) {
      if (typeof node.text === 'string') {
        parts.push(node.text)
      } else if (node.type === 'hardBreak') {
        parts.push('\n')
      } else if (node.content?.length) {
        const before = parts.length
        walk(node.content)
        if (parts.length > before && ['paragraph', 'heading', 'listItem', 'taskItem', 'tableRow', 'blockquote', 'codeBlock'].includes(node.type)) {
          parts.push('\n')
        }
      }
    }
  }
  walk(nodes)
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim()
}

export function extractTasksFromBlocks(noteId: string, blocks: DeltaNoteBlock[]): DerivedTask[] {
  const tasks: DerivedTask[] = []
  let position = 0

  const textOfTaskItem = (item: JsonNode): string => {
    const parts: string[] = []
    for (const child of item.content ?? []) {
      if (child.type === 'taskList' || child.type === 'bulletList' || child.type === 'orderedList') continue
      const t = extractPlainTextFromJson([child]).replace(/\s+/g, ' ').trim()
      if (t) parts.push(t)
    }
    return parts.join(' ').trim()
  }

  const walk = (blockId: string, nodes: JsonNode[] | null | undefined, path: string) => {
    if (!nodes?.length) return
    nodes.forEach((node, idx) => {
      if (node.type === 'taskItem') {
        const text = textOfTaskItem(node)
        const checked = node.attrs?.checked === true
        if (text) {
          tasks.push({
            id: deterministicUuid(`task:${noteId}:${blockId}:${path}.${idx}`),
            noteId,
            blockId,
            position: position++,
            text,
            checked,
          })
        }
      }
      if (node.content?.length) {
        walk(blockId, node.content, `${path}.${idx}`)
      }
    })
  }

  const ordered = [...blocks].sort((a, b) => a.position - b.position)
  for (const block of ordered) {
    if (block.blockType === 'task_list' || block.blockType === 'blockquote' || block.blockType === 'bullet_list' || block.blockType === 'ordered_list') {
      walk(block.id, block.content, '0')
    }
  }
  return tasks
}

export function extractLinksFromBlocks(noteId: string, blocks: DeltaNoteBlock[]): DerivedNoteLink[] {
  const byTarget = new Map<string, DerivedNoteLink>()

  const walk = (blockId: string, nodes: JsonNode[] | null | undefined) => {
    if (!nodes?.length) return
    for (const node of nodes) {
      if (node.marks?.length) {
        for (const mark of node.marks) {
          if (mark.type === 'noteLink' && typeof mark.attrs?.id === 'string' && mark.attrs.id) {
            const targetNoteId = mark.attrs.id
            if (targetNoteId !== noteId && !byTarget.has(targetNoteId)) {
              byTarget.set(targetNoteId, {
                sourceNoteId: noteId,
                targetNoteId,
                blockId,
                label: (node.text ?? '').trim(),
              })
            }
          }
        }
      }
      if (node.content?.length) walk(blockId, node.content)
    }
  }

  const ordered = [...blocks].sort((a, b) => a.position - b.position)
  for (const block of ordered) {
    walk(block.id, block.content)
  }
  return [...byTarget.values()]
}

export interface DecomposedNote {
  blocks: DeltaNoteBlock[]
  spreadsheets: DeltaSpreadsheet[]
  charts: DeltaChart[]
  tasks: DerivedTask[]
  links: DerivedNoteLink[]
}

export function decomposeLegacyHtml(noteId: string, html: string, timestamp = new Date().toISOString()): DecomposedNote {
  if (!html || !html.trim()) {
    return { blocks: [], spreadsheets: [], charts: [], tasks: [], links: [] }
  }
  const nodes = parseHtmlFragment(html)
  const blocks: DeltaNoteBlock[] = []
  const spreadsheets: DeltaSpreadsheet[] = []
  const charts: DeltaChart[] = []
  const usedBlockIds = new Set<string>()
  let position = 0

  const nextBlockId = (preferred?: string): string => {
    if (preferred && !usedBlockIds.has(preferred)) {
      usedBlockIds.add(preferred)
      return preferred
    }
    let idx = position
    let candidate = deterministicUuid(`block:${noteId}:${idx}`)
    while (usedBlockIds.has(candidate)) {
      idx++
      candidate = deterministicUuid(`block:${noteId}:${idx}`)
    }
    usedBlockIds.add(candidate)
    return candidate
  }

  const pushBlock = (
    blockType: BlockType,
    props: Record<string, unknown>,
    content: JsonNode[] | null,
    plainText: string,
    preferredId?: string,
  ) => {
    blocks.push({
      id: nextBlockId(preferredId),
      noteId,
      parentId: null,
      position: position++,
      blockType,
      props,
      content,
      plainText,
    })
  }

  const inspectTop = (list: HtmlNode[]) => {
    for (const node of list) {
      if (node.kind === 'text') {
        const trimmed = node.value.trim()
        if (trimmed) {
          pushBlock('paragraph', {}, [{ type: 'text', text: trimmed }], trimmed)
        }
        continue
      }
      const { tag, attrs, children } = node

      // Heavy blocks (spreadsheet / chart)
      if (attrs['data-ntbk-block'] === 'spreadsheet' || attrs['data-ntbk-block'] === 'chart') {
        const kind = attrs['data-ntbk-block']
        const refId = attrs['data-block-id'] || deterministicUuid(`${kind}:${noteId}:${position}`)
        const rawPayload = attrs['data-ntbk-payload']
        let title = ''
        if (rawPayload) {
          try {
            const parsed = JSON.parse(rawPayload) as Record<string, unknown>
            if (kind === 'spreadsheet' && isRecord(parsed.workbook) && isRecord(parsed.preview)) {
              title = typeof parsed.title === 'string' ? parsed.title : ''
              const sheet: DeltaSpreadsheet = {
                id: refId,
                noteId,
                title,
                engine: typeof parsed.engine === 'string' ? parsed.engine : 'univer',
                engineVersion: typeof parsed.engineVersion === 'string' ? parsed.engineVersion : '1.4.0',
                workbook: parsed.workbook,
                preview: {
                  sheetName: typeof parsed.preview.sheetName === 'string' ? parsed.preview.sheetName : 'Hoja 1',
                  rows: Array.isArray(parsed.preview.rows) ? parsed.preview.rows as string[][] : [],
                },
                createdAt: timestamp,
                updatedAt: timestamp,
              }
              spreadsheets.push(sheet)
            } else if (kind === 'chart' && ['bar', 'line', 'pie'].includes(String(parsed.type))) {
              title = typeof parsed.title === 'string' ? parsed.title : ''
              const chart: DeltaChart = {
                id: refId,
                noteId,
                title,
                chartType: parsed.type as 'bar' | 'line' | 'pie',
                series: Array.isArray(parsed.series) ? parsed.series as { name: string; color: string }[] : [],
                rows: Array.isArray(parsed.rows) ? parsed.rows as { label: string; values: number[] }[] : [],
                createdAt: timestamp,
                updatedAt: timestamp,
              }
              charts.push(chart)
            }
          } catch {
            // Malformed legacy payload: preserve placeholder block without crashing migration.
          }
        }
        const fallbackText = title || nodeText(children).trim()
        pushBlock(kind, { refId }, null, fallbackText, deterministicUuid(`block-ref:${noteId}:${refId}`))
        continue
      }

      // Attachments
      if (attrs['data-attachment-id']) {
        const attachmentId = attrs['data-attachment-id']
        const name = attrs['data-name'] ?? 'Adjunto'
        const mime = attrs['data-type'] ?? ''
        const size = Number(attrs['data-size'] ?? '0') || 0
        pushBlock('attachment', { attachmentId, name, type: mime, size }, null, name, attrs['data-block-id'])
        continue
      }

      // Table wrapper generated by TipTap
      if (tag === 'div' && (attrs.class ?? '').includes('tableWrapper')) {
        inspectTop(children)
        continue
      }

      if (tag === 'p') {
        const content = collectInline(children)
        pushBlock('paragraph', {}, content.length ? content : [], extractPlainTextFromJson(content), attrs['data-block-id'])
        continue
      }
      if (/^h[1-6]$/.test(tag)) {
        const level = Number(tag[1])
        const content = collectInline(children)
        pushBlock('heading', { level }, content.length ? content : [], extractPlainTextFromJson(content), attrs['data-block-id'])
        continue
      }
      if (tag === 'ul') {
        const isTask = attrs['data-type'] === 'taskList'
        const items = convertListItems(node, isTask)
        pushBlock(isTask ? 'task_list' : 'bullet_list', {}, items, extractPlainTextFromJson(items), attrs['data-block-id'])
        continue
      }
      if (tag === 'ol') {
        const start = Number(attrs.start ?? '1') || 1
        const items = convertListItems(node, false)
        pushBlock('ordered_list', start !== 1 ? { start } : {}, items, extractPlainTextFromJson(items), attrs['data-block-id'])
        continue
      }
      if (tag === 'blockquote') {
        const inner = decomposeLegacyHtml(noteId, serializeRawHtml(children), timestamp)
        const quoteNodes: JsonNode[] = inner.blocks.map(blockToTipTapNode)
        pushBlock('blockquote', {}, quoteNodes.length ? quoteNodes : [{ type: 'paragraph' }], extractPlainTextFromJson(quoteNodes), attrs['data-block-id'])
        continue
      }
      if (tag === 'pre') {
        const codeChild = children.find((c): c is HtmlElement => c.kind === 'element' && c.tag === 'code')
        const langMatch = (codeChild?.attrs.class ?? '').match(/language-([\w+-]+)/)
        const codeText = codeChild ? nodeText(codeChild.children) : nodeText(children)
        const content: JsonNode[] = codeText ? [{ type: 'text', text: codeText }] : []
        pushBlock('code_block', langMatch ? { language: langMatch[1] } : {}, content, codeText, attrs['data-block-id'])
        continue
      }
      if (tag === 'hr') {
        pushBlock('horizontal_rule', {}, null, '', attrs['data-block-id'])
        continue
      }
      if (tag === 'table') {
        const rows = convertTable(node)
        pushBlock('table', {}, rows, extractPlainTextFromJson(rows), attrs['data-block-id'])
        continue
      }

      // Generic container fallback
      const inlines = collectInline([node])
      if (inlines.length) {
        pushBlock('paragraph', {}, inlines, extractPlainTextFromJson(inlines))
      }
    }
  }

  inspectTop(nodes)
  const tasks = extractTasksFromBlocks(noteId, blocks)
  const links = extractLinksFromBlocks(noteId, blocks)
  return { blocks, spreadsheets, charts, tasks, links }
}

function serializeRawHtml(nodes: HtmlNode[]): string {
  return nodes.map(n => {
    if (n.kind === 'text') return escapeText(n.value)
    const attrs = Object.entries(n.attrs).map(([k, v]) => ` ${k}="${escapeAttr(v)}"`).join('')
    if (VOID_TAGS.has(n.tag)) return `<${n.tag}${attrs}>`
    return `<${n.tag}${attrs}>${serializeRawHtml(n.children)}</${n.tag}>`
  }).join('')
}

export function blockToTipTapNode(block: DeltaNoteBlock): JsonNode {
  switch (block.blockType) {
    case 'paragraph':
      return { type: 'paragraph', attrs: { blockId: block.id }, ...(block.content?.length ? { content: block.content } : {}) }
    case 'heading':
      return { type: 'heading', attrs: { blockId: block.id, level: Number(block.props.level ?? 1) }, ...(block.content?.length ? { content: block.content } : {}) }
    case 'bullet_list':
      return { type: 'bulletList', attrs: { blockId: block.id }, content: block.content ?? [] }
    case 'ordered_list':
      return { type: 'orderedList', attrs: { blockId: block.id, ...(block.props.start ? { start: Number(block.props.start) } : {}) }, content: block.content ?? [] }
    case 'task_list':
      return { type: 'taskList', attrs: { blockId: block.id }, content: block.content ?? [] }
    case 'blockquote':
      return { type: 'blockquote', attrs: { blockId: block.id }, content: block.content?.length ? block.content : [{ type: 'paragraph' }] }
    case 'code_block':
      return { type: 'codeBlock', attrs: { blockId: block.id, ...(block.props.language ? { language: String(block.props.language) } : {}) }, ...(block.content?.length ? { content: block.content } : {}) }
    case 'horizontal_rule':
      return { type: 'horizontalRule', attrs: { blockId: block.id } }
    case 'table':
      return { type: 'table', attrs: { blockId: block.id }, content: block.content ?? [] }
    case 'attachment':
      return {
        type: 'attachment',
        attrs: {
          blockId: block.id,
          id: String(block.props.attachmentId ?? block.props.id ?? ''),
          name: String(block.props.name ?? 'Adjunto'),
          type: String(block.props.type ?? ''),
          size: Number(block.props.size ?? 0),
        },
      }
    case 'spreadsheet':
      return {
        type: 'spreadsheetBlock',
        attrs: {
          blockId: block.id,
          id: String(block.props.refId ?? block.id),
          payload: '',
        },
      }
    case 'chart':
      return {
        type: 'chartBlock',
        attrs: {
          blockId: block.id,
          id: String(block.props.refId ?? block.id),
          payload: '',
        },
      }
  }
}

function renderJsonInlineHtml(nodes: JsonNode[] | null | undefined): string {
  if (!nodes?.length) return ''
  return nodes.map(node => {
    if (node.type === 'hardBreak') return '<br>'
    if (node.type === 'text') {
      let out = escapeText(node.text ?? '')
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') out = `<strong>${out}</strong>`
        else if (mark.type === 'italic') out = `<em>${out}</em>`
        else if (mark.type === 'underline') out = `<u>${out}</u>`
        else if (mark.type === 'strike') out = `<s>${out}</s>`
        else if (mark.type === 'code') out = `<code>${out}</code>`
        else if (mark.type === 'noteLink' && typeof mark.attrs?.id === 'string') {
          out = `<a class="note-link" href="#" data-note-id="${escapeAttr(mark.attrs.id)}">${out}</a>`
        } else if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
          out = `<a href="${escapeAttr(mark.attrs.href)}" target="_blank" rel="noopener noreferrer">${out}</a>`
        } else if (mark.type === 'textStyle' && mark.attrs) {
          const styles: string[] = []
          if (typeof mark.attrs.color === 'string' && mark.attrs.color) styles.push(`color: ${mark.attrs.color}`)
          if (typeof mark.attrs.fontSize === 'string' && mark.attrs.fontSize) styles.push(`font-size: ${mark.attrs.fontSize}`)
          if (styles.length) out = `<span style="${escapeAttr(styles.join('; '))}">${out}</span>`
        }
      }
      return out
    }
    return renderJsonNodeHtml(node)
  }).join('')
}

function renderJsonNodeHtml(node: JsonNode): string {
  const blockAttr = typeof node.attrs?.blockId === 'string' ? ` data-block-id="${escapeAttr(node.attrs.blockId)}"` : ''
  switch (node.type) {
    case 'paragraph':
      return `<p${blockAttr}>${renderJsonInlineHtml(node.content)}</p>`
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)))
      return `<h${level}${blockAttr}>${renderJsonInlineHtml(node.content)}</h${level}>`
    }
    case 'bulletList':
      return `<ul${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ul>`
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1)
      const startAttr = start > 1 ? ` start="${start}"` : ''
      return `<ol${blockAttr}${startAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ol>`
    }
    case 'listItem':
      return `<li>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</li>`
    case 'taskList':
      return `<ul data-type="taskList"${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ul>`
    case 'taskItem': {
      const checked = node.attrs?.checked === true
      return `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</div></li>`
    }
    case 'blockquote':
      return `<blockquote${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</blockquote>`
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' && node.attrs.language ? ` class="language-${escapeAttr(node.attrs.language)}"` : ''
      return `<pre${blockAttr}><code${lang}>${renderJsonInlineHtml(node.content)}</code></pre>`
    }
    case 'horizontalRule':
      return `<hr${blockAttr}>`
    case 'table':
      return `<table${blockAttr}><tbody>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</tbody></table>`
    case 'tableRow':
      return `<tr>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</tr>`
    case 'tableHeader':
    case 'tableCell': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td'
      const colspan = Number(node.attrs?.colspan ?? 1)
      const rowspan = Number(node.attrs?.rowspan ?? 1)
      const span = `${colspan > 1 ? ` colspan="${colspan}"` : ''}${rowspan > 1 ? ` rowspan="${rowspan}"` : ''}`
      return `<${tag}${span}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</${tag}>`
    }
    case 'attachment': {
      const id = escapeAttr(String(node.attrs?.id ?? ''))
      const name = escapeAttr(String(node.attrs?.name ?? 'Adjunto'))
      const type = escapeAttr(String(node.attrs?.type ?? ''))
      const size = escapeAttr(String(node.attrs?.size ?? 0))
      return `<div data-attachment-id="${id}" data-name="${name}" data-type="${type}" data-size="${size}"${blockAttr}></div>`
    }
    case 'spreadsheetBlock': {
      const id = escapeAttr(String(node.attrs?.id ?? ''))
      return `<div data-ntbk-block="spreadsheet" data-block-id="${id}"></div>`
    }
    case 'chartBlock': {
      const id = escapeAttr(String(node.attrs?.id ?? ''))
      return `<div data-ntbk-block="chart" data-block-id="${id}"></div>`
    }
    default:
      return renderJsonInlineHtml(node.content)
  }
}

export function blocksToCleanHtml(blocks: DeltaNoteBlock[]): string {
  const ordered = [...blocks].sort((a, b) => a.position - b.position)
  return ordered.map(block => renderJsonNodeHtml(blockToTipTapNode(block))).join('')
}
