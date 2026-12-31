import type { IWorkbookData } from '@univerjs/core';
import {
  readBlock,
  type BlockData,
  type ChartBlockData,
  type SpreadsheetBlockData,
} from '../../editor/blocks/note-blocks';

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
] as const;

export type BlockType = (typeof BLOCK_TYPES)[number];
const BLOCK_TYPE_SET = new Set<string>(BLOCK_TYPES);

export interface JsonMark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface JsonNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: JsonNode[];
  marks?: JsonMark[];
  text?: string;
}

export interface NoteBlock {
  id: string;
  noteId: string;
  parentId?: string | null;
  position: number;
  blockType: BlockType;
  props: Record<string, unknown>;
  content: JsonNode[] | null;
  plainText: string;
}

export interface StoredSpreadsheet {
  id: string;
  noteId: string;
  title: string;
  engine: string;
  engineVersion: string;
  workbook: IWorkbookData;
  preview: { sheetName: string; rows: string[][] };
  createdAt?: string;
  updatedAt?: string;
}

export interface StoredChart {
  id: string;
  noteId: string;
  title: string;
  chartType: 'bar' | 'line' | 'pie';
  series: { name: string; color: string }[];
  rows: { label: string; values: number[] }[];
  createdAt?: string;
  updatedAt?: string;
}

export interface BlockAssetLookup {
  spreadsheets: ReadonlyMap<string, SpreadsheetBlockData>;
  charts: ReadonlyMap<string, ChartBlockData>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

export function isValidNoteBlock(value: unknown): value is NoteBlock {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.noteId === 'string' &&
    value.noteId.length > 0 &&
    (value.parentId === undefined || value.parentId === null || typeof value.parentId === 'string') &&
    typeof value.position === 'number' &&
    Number.isInteger(value.position) &&
    value.position >= 0 &&
    typeof value.blockType === 'string' &&
    BLOCK_TYPE_SET.has(value.blockType) &&
    isRecord(value.props) &&
    (value.content === null || Array.isArray(value.content)) &&
    typeof value.plainText === 'string'
  );
}

export function isValidStoredSpreadsheet(value: unknown): value is StoredSpreadsheet {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.noteId === 'string' &&
    value.noteId.length > 0 &&
    typeof value.title === 'string' &&
    typeof value.engine === 'string' &&
    typeof value.engineVersion === 'string' &&
    isRecord(value.workbook) &&
    isRecord(value.preview) &&
    typeof value.preview.sheetName === 'string' &&
    Array.isArray(value.preview.rows)
  );
}

export function isValidStoredChart(value: unknown): value is StoredChart {
  if (!isRecord(value)) return false;
  return (
    typeof value.id === 'string' &&
    value.id.length > 0 &&
    typeof value.noteId === 'string' &&
    value.noteId.length > 0 &&
    typeof value.title === 'string' &&
    ['bar', 'line', 'pie'].includes(String(value.chartType)) &&
    Array.isArray(value.series) &&
    Array.isArray(value.rows)
  );
}

export function spreadsheetToBlockData(sheet: StoredSpreadsheet): SpreadsheetBlockData {
  return {
    version: 1,
    title: sheet.title,
    engine: 'univer',
    engineVersion: sheet.engineVersion,
    workbook: sheet.workbook,
    preview: sheet.preview,
  };
}

export function blockDataToSpreadsheet(
  id: string,
  noteId: string,
  data: SpreadsheetBlockData,
  timestamp = new Date().toISOString(),
  existingCreatedAt?: string,
): StoredSpreadsheet {
  return {
    id,
    noteId,
    title: data.title,
    engine: data.engine,
    engineVersion: data.engineVersion,
    workbook: data.workbook,
    preview: data.preview,
    createdAt: existingCreatedAt ?? timestamp,
    updatedAt: timestamp,
  };
}

export function chartToBlockData(chart: StoredChart): ChartBlockData {
  return {
    version: 1,
    title: chart.title,
    type: chart.chartType,
    series: chart.series,
    rows: chart.rows,
  };
}

export function blockDataToChart(
  id: string,
  noteId: string,
  data: ChartBlockData,
  timestamp = new Date().toISOString(),
  existingCreatedAt?: string,
): StoredChart {
  return {
    id,
    noteId,
    title: data.title,
    chartType: data.type,
    series: data.series,
    rows: data.rows,
    createdAt: existingCreatedAt ?? timestamp,
    updatedAt: timestamp,
  };
}

export function buildAssetLookup(assets?: {
  spreadsheets?: StoredSpreadsheet[];
  charts?: StoredChart[];
}): BlockAssetLookup {
  const spreadsheets = new Map<string, SpreadsheetBlockData>();
  const charts = new Map<string, ChartBlockData>();
  for (const s of assets?.spreadsheets ?? []) {
    spreadsheets.set(s.id, spreadsheetToBlockData(s));
  }
  for (const c of assets?.charts ?? []) {
    charts.set(c.id, chartToBlockData(c));
  }
  return { spreadsheets, charts };
}

export function resolveBlockData(
  kind: string | null,
  id: string | null,
  payload: string | null,
  lookup?: BlockAssetLookup,
): BlockData | null {
  if (kind === 'spreadsheet' && id && lookup?.spreadsheets.has(id)) {
    return lookup.spreadsheets.get(id)!;
  }
  if (kind === 'chart' && id && lookup?.charts.has(id)) {
    return lookup.charts.get(id)!;
  }
  return readBlock(kind, payload);
}

export function extractPlainTextFromJson(nodes: JsonNode[] | null | undefined): string {
  if (!nodes?.length) return '';
  const parts: string[] = [];
  const walk = (list: JsonNode[]) => {
    for (const node of list) {
      if (typeof node.text === 'string') {
        parts.push(node.text);
      } else if (node.type === 'hardBreak') {
        parts.push('\n');
      } else if (node.content?.length) {
        const before = parts.length;
        walk(node.content);
        if (
          parts.length > before &&
          ['paragraph', 'heading', 'listItem', 'taskItem', 'tableRow', 'blockquote', 'codeBlock'].includes(node.type)
        ) {
          parts.push('\n');
        }
      }
    }
  };
  walk(nodes);
  return parts.join('').replace(/\n{3,}/g, '\n\n').trim();
}

export function tiptapDocToBlocks(
  noteId: string,
  doc: JsonNode,
  lookup?: BlockAssetLookup,
): NoteBlock[] {
  const topNodes = doc.content ?? [];
  const blocks: NoteBlock[] = [];
  const seenIds = new Set<string>();

  topNodes.forEach((node, position) => {
    let blockId = typeof node.attrs?.blockId === 'string' && node.attrs.blockId
      ? node.attrs.blockId
      : crypto.randomUUID();
    if (seenIds.has(blockId)) blockId = crypto.randomUUID();
    seenIds.add(blockId);

    const push = (blockType: BlockType, props: Record<string, unknown>, content: JsonNode[] | null, plainText: string) => {
      blocks.push({ id: blockId, noteId, parentId: null, position, blockType, props, content, plainText });
    };

    switch (node.type) {
      case 'paragraph':
        push('paragraph', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'heading':
        push('heading', { level: Number(node.attrs?.level ?? 1) }, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'bulletList':
        push('bullet_list', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'orderedList':
        push(
          'ordered_list',
          node.attrs?.start && Number(node.attrs.start) !== 1 ? { start: Number(node.attrs.start) } : {},
          node.content ?? [],
          extractPlainTextFromJson(node.content),
        );
        break;
      case 'taskList':
        push('task_list', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'blockquote':
        push('blockquote', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'codeBlock':
        push(
          'code_block',
          typeof node.attrs?.language === 'string' && node.attrs.language ? { language: node.attrs.language } : {},
          node.content ?? [],
          extractPlainTextFromJson(node.content),
        );
        break;
      case 'horizontalRule':
        push('horizontal_rule', {}, null, '');
        break;
      case 'table':
        push('table', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
      case 'attachment': {
        const attachmentId = String(node.attrs?.id ?? '');
        const name = String(node.attrs?.name ?? 'Adjunto');
        const type = String(node.attrs?.type ?? '');
        const size = Number(node.attrs?.size ?? 0);
        push('attachment', { attachmentId, name, type, size }, null, name);
        break;
      }
      case 'spreadsheetBlock': {
        const refId = String(node.attrs?.id ?? blockId);
        const title = lookup?.spreadsheets.get(refId)?.title ?? '';
        push('spreadsheet', { refId }, null, title);
        break;
      }
      case 'chartBlock': {
        const refId = String(node.attrs?.id ?? blockId);
        const title = lookup?.charts.get(refId)?.title ?? '';
        push('chart', { refId }, null, title);
        break;
      }
      default:
        push('paragraph', {}, node.content ?? [], extractPlainTextFromJson(node.content));
        break;
    }
  });

  return blocks;
}

export function blockToTipTapNode(block: NoteBlock): JsonNode {
  switch (block.blockType) {
    case 'paragraph':
      return { type: 'paragraph', attrs: { blockId: block.id }, ...(block.content?.length ? { content: block.content } : {}) };
    case 'heading':
      return { type: 'heading', attrs: { blockId: block.id, level: Number(block.props.level ?? 1) }, ...(block.content?.length ? { content: block.content } : {}) };
    case 'bullet_list':
      return { type: 'bulletList', attrs: { blockId: block.id }, content: block.content ?? [] };
    case 'ordered_list':
      return { type: 'orderedList', attrs: { blockId: block.id, ...(block.props.start ? { start: Number(block.props.start) } : {}) }, content: block.content ?? [] };
    case 'task_list':
      return { type: 'taskList', attrs: { blockId: block.id }, content: block.content ?? [] };
    case 'blockquote':
      return { type: 'blockquote', attrs: { blockId: block.id }, content: block.content?.length ? block.content : [{ type: 'paragraph' }] };
    case 'code_block':
      return { type: 'codeBlock', attrs: { blockId: block.id, ...(block.props.language ? { language: String(block.props.language) } : {}) }, ...(block.content?.length ? { content: block.content } : {}) };
    case 'horizontal_rule':
      return { type: 'horizontalRule', attrs: { blockId: block.id } };
    case 'table':
      return { type: 'table', attrs: { blockId: block.id }, content: block.content ?? [] };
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
      };
    case 'spreadsheet':
      return {
        type: 'spreadsheetBlock',
        attrs: {
          blockId: block.id,
          id: String(block.props.refId ?? block.id),
          payload: '',
        },
      };
    case 'chart':
      return {
        type: 'chartBlock',
        attrs: {
          blockId: block.id,
          id: String(block.props.refId ?? block.id),
          payload: '',
        },
      };
  }
}

export function blocksToTipTapDoc(blocks: NoteBlock[]): JsonNode {
  const ordered = [...blocks].sort((a, b) => a.position - b.position);
  return {
    type: 'doc',
    content: ordered.length ? ordered.map(blockToTipTapNode) : [{ type: 'paragraph' }],
  };
}

function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function renderJsonInlineHtml(nodes: JsonNode[] | null | undefined): string {
  if (!nodes?.length) return '';
  return nodes.map(node => {
    if (node.type === 'hardBreak') return '<br>';
    if (node.type === 'text') {
      let out = escapeText(node.text ?? '');
      for (const mark of node.marks ?? []) {
        if (mark.type === 'bold') out = `<strong>${out}</strong>`;
        else if (mark.type === 'italic') out = `<em>${out}</em>`;
        else if (mark.type === 'underline') out = `<u>${out}</u>`;
        else if (mark.type === 'strike') out = `<s>${out}</s>`;
        else if (mark.type === 'code') out = `<code>${out}</code>`;
        else if (mark.type === 'noteLink' && typeof mark.attrs?.id === 'string') {
          out = `<a class="note-link" href="#" data-note-id="${escapeAttr(mark.attrs.id)}">${out}</a>`;
        } else if (mark.type === 'link' && typeof mark.attrs?.href === 'string') {
          out = `<a href="${escapeAttr(mark.attrs.href)}" target="_blank" rel="noopener noreferrer">${out}</a>`;
        } else if (mark.type === 'textStyle' && mark.attrs) {
          const styles: string[] = [];
          if (typeof mark.attrs.color === 'string' && mark.attrs.color) styles.push(`color: ${mark.attrs.color}`);
          if (typeof mark.attrs.fontSize === 'string' && mark.attrs.fontSize) styles.push(`font-size: ${mark.attrs.fontSize}`);
          if (styles.length) out = `<span style="${escapeAttr(styles.join('; '))}">${out}</span>`;
        }
      }
      return out;
    }
    return renderJsonNodeHtml(node);
  }).join('');
}

function renderJsonNodeHtml(node: JsonNode): string {
  const blockAttr = typeof node.attrs?.blockId === 'string' ? ` data-block-id="${escapeAttr(node.attrs.blockId)}"` : '';
  switch (node.type) {
    case 'paragraph':
      return `<p${blockAttr}>${renderJsonInlineHtml(node.content)}</p>`;
    case 'heading': {
      const level = Math.min(6, Math.max(1, Number(node.attrs?.level ?? 1)));
      return `<h${level}${blockAttr}>${renderJsonInlineHtml(node.content)}</h${level}>`;
    }
    case 'bulletList':
      return `<ul${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ul>`;
    case 'orderedList': {
      const start = Number(node.attrs?.start ?? 1);
      const startAttr = start > 1 ? ` start="${start}"` : '';
      return `<ol${blockAttr}${startAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ol>`;
    }
    case 'listItem':
      return `<li>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</li>`;
    case 'taskList':
      return `<ul data-type="taskList"${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</ul>`;
    case 'taskItem': {
      const checked = node.attrs?.checked === true;
      return `<li data-type="taskItem" data-checked="${checked ? 'true' : 'false'}"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</div></li>`;
    }
    case 'blockquote':
      return `<blockquote${blockAttr}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</blockquote>`;
    case 'codeBlock': {
      const lang = typeof node.attrs?.language === 'string' && node.attrs.language ? ` class="language-${escapeAttr(node.attrs.language)}"` : '';
      return `<pre${blockAttr}><code${lang}>${renderJsonInlineHtml(node.content)}</code></pre>`;
    }
    case 'horizontalRule':
      return `<hr${blockAttr}>`;
    case 'table':
      return `<table${blockAttr}><tbody>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</tbody></table>`;
    case 'tableRow':
      return `<tr>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</tr>`;
    case 'tableHeader':
    case 'tableCell': {
      const tag = node.type === 'tableHeader' ? 'th' : 'td';
      const colspan = Number(node.attrs?.colspan ?? 1);
      const rowspan = Number(node.attrs?.rowspan ?? 1);
      const span = `${colspan > 1 ? ` colspan="${colspan}"` : ''}${rowspan > 1 ? ` rowspan="${rowspan}"` : ''}`;
      return `<${tag}${span}>${(node.content ?? []).map(renderJsonNodeHtml).join('')}</${tag}>`;
    }
    case 'attachment': {
      const id = escapeAttr(String(node.attrs?.id ?? ''));
      const name = escapeAttr(String(node.attrs?.name ?? 'Adjunto'));
      const type = escapeAttr(String(node.attrs?.type ?? ''));
      const size = escapeAttr(String(node.attrs?.size ?? 0));
      return `<div data-attachment-id="${id}" data-name="${name}" data-type="${type}" data-size="${size}"${blockAttr}></div>`;
    }
    case 'spreadsheetBlock':
      return `<div data-ntbk-block="spreadsheet" data-block-id="${escapeAttr(String(node.attrs?.id ?? ''))}"></div>`;
    case 'chartBlock':
      return `<div data-ntbk-block="chart" data-block-id="${escapeAttr(String(node.attrs?.id ?? ''))}"></div>`;
    default:
      return renderJsonInlineHtml(node.content);
  }
}

export function blocksToCleanHtml(blocks: NoteBlock[]): string {
  const ordered = [...blocks].sort((a, b) => a.position - b.position);
  return ordered.map(block => renderJsonNodeHtml(blockToTipTapNode(block))).join('');
}

/** Extract legacy embedded data-ntbk-payload spreadsheets/charts from HTML into dedicated entities. */
export function extractLegacyPayloadsFromHtml(
  noteId: string,
  html: string,
  timestamp = new Date().toISOString(),
): { cleanHtml: string; spreadsheets: StoredSpreadsheet[]; charts: StoredChart[] } {
  if (!html.includes('data-ntbk-payload') || typeof DOMParser === 'undefined') {
    return { cleanHtml: html, spreadsheets: [], charts: [] };
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const spreadsheets: StoredSpreadsheet[] = [];
  const charts: StoredChart[] = [];

  doc.querySelectorAll('[data-ntbk-block][data-ntbk-payload]').forEach(el => {
    const kind = el.getAttribute('data-ntbk-block');
    const payload = el.getAttribute('data-ntbk-payload');
    const id = el.getAttribute('data-block-id') || crypto.randomUUID();
    const parsed = readBlock(kind, payload);
    if (parsed) {
      el.setAttribute('data-block-id', id);
      el.removeAttribute('data-ntbk-payload');
      if ('series' in parsed) {
        charts.push(blockDataToChart(id, noteId, parsed, timestamp));
      } else {
        spreadsheets.push(blockDataToSpreadsheet(id, noteId, parsed, timestamp));
      }
    }
  });

  return { cleanHtml: doc.body.innerHTML, spreadsheets, charts };
}

export function extractTasksFromBlocks(blocks: NoteBlock[]): { text: string; checked: boolean }[] {
  const tasks: { text: string; checked: boolean }[] = [];
  const textOfTaskItem = (item: JsonNode): string => {
    const parts: string[] = [];
    for (const child of item.content ?? []) {
      if (child.type === 'taskList' || child.type === 'bulletList' || child.type === 'orderedList') continue;
      const t = extractPlainTextFromJson([child]).replace(/\s+/g, ' ').trim();
      if (t) parts.push(t);
    }
    return parts.join(' ').trim();
  };

  const walk = (nodes: JsonNode[] | null | undefined) => {
    if (!nodes?.length) return;
    for (const node of nodes) {
      if (node.type === 'taskItem') {
        const text = textOfTaskItem(node);
        if (text) tasks.push({ text, checked: node.attrs?.checked === true });
      }
      if (node.content?.length) walk(node.content);
    }
  };

  const ordered = [...blocks].sort((a, b) => a.position - b.position);
  for (const block of ordered) {
    if (block.blockType === 'task_list' || block.blockType === 'blockquote' || block.blockType === 'bullet_list' || block.blockType === 'ordered_list') {
      walk(block.content);
    }
  }
  return tasks;
}

export function extractAttachmentIdsFromBlocks(blocks: NoteBlock[]): string[] {
  const ids: string[] = [];
  for (const block of blocks) {
    if (block.blockType !== 'attachment') continue;
    const id = String(block.props.attachmentId ?? block.props.id ?? '').trim();
    if (id) ids.push(id);
  }
  return ids;
}
