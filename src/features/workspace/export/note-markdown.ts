import { type BlockData, type SpreadsheetBlockData } from '../../editor/blocks/note-blocks';
import { resolveBlockData, type BlockAssetLookup } from '../model/blocks';
import type { Note } from '../model/notes';

const markdownCache = new Map<string, { key: string; md: string }>();

function escapeTableCell(value: unknown): string {
  return String(value ?? '').replace(/\r?\n/gu, ' ').replace(/\|/gu, '\\|').trim();
}

function renderMarkdownTable(headers: string[], rows: (string | number)[][]): string {
  if (!headers.length && !rows.length) return '';
  const colCount = Math.max(headers.length, ...rows.map(r => r.length), 1);
  const head = Array.from({ length: colCount }, (_, i) => escapeTableCell(headers[i] ?? `Col ${i + 1}`));
  const sep = Array.from({ length: colCount }, () => '---');
  const body = rows.map(row =>
    `| ${Array.from({ length: colCount }, (_, i) => escapeTableCell(row[i] ?? '')).join(' | ')} |`,
  );
  return [`| ${head.join(' | ')} |`, `| ${sep.join(' | ')} |`, ...body].join('\n');
}

function extractSpreadsheetRows(data: SpreadsheetBlockData, maxRows = 200, maxCols = 26): { sheetName: string; rows: string[][] }[] {
  const results: { sheetName: string; rows: string[][] }[] = [];
  const sheets = data.workbook?.sheets ?? {};
  const order = data.workbook?.sheetOrder ?? [];

  for (const sheetId of order) {
    const sheet = sheets[sheetId];
    if (!sheet) continue;
    const cellData = sheet.cellData as Record<string, Record<string, { v?: unknown; f?: string }>> | undefined;
    if (!cellData) continue;

    const rowIndices = Object.keys(cellData).map(Number).filter(n => Number.isInteger(n) && n >= 0 && n < maxRows).sort((a, b) => a - b);
    if (!rowIndices.length) continue;

    let highestCol = -1;
    for (const r of rowIndices) {
      const rowObj = cellData[String(r)];
      if (!rowObj) continue;
      for (const cKey of Object.keys(rowObj)) {
        const c = Number(cKey);
        const cell = rowObj[cKey];
        if (Number.isInteger(c) && c >= 0 && c < maxCols && cell && (cell.v !== undefined && cell.v !== null && cell.v !== '')) {
          if (c > highestCol) highestCol = c;
        }
      }
    }
    if (highestCol < 0) continue;

    const rows: string[][] = [];
    for (const r of rowIndices) {
      const rowObj = cellData[String(r)] ?? {};
      const row = Array.from({ length: highestCol + 1 }, (_, c) => {
        const cell = rowObj[String(c)];
        return cell?.v !== undefined && cell?.v !== null ? String(cell.v) : '';
      });
      if (row.some(cell => cell !== '')) rows.push(row);
    }
    if (rows.length) results.push({ sheetName: sheet.name || 'Hoja', rows });
  }

  if (!results.length && data.preview?.rows?.length) {
    results.push({ sheetName: data.preview.sheetName || 'Hoja 1', rows: data.preview.rows });
  }
  return results;
}

function blockToMarkdown(data: BlockData): string {
  if ('series' in data) {
    const headers = ['Etiqueta', ...data.series.map(s => s.name)];
    const rows = data.rows.map(r => [r.label, ...r.values]);
    const table = renderMarkdownTable(headers, rows);
    return `### ${data.title || 'Gráfica'} (${data.type})\n\n${table}`;
  }
  const sheets = extractSpreadsheetRows(data);
  if (!sheets.length) return `### ${data.title || 'Hoja de cálculo'}\n\n_(Hoja vacía)_`;
  return sheets.map(({ sheetName, rows }) => {
    const [first, ...rest] = rows;
    const table = rest.length ? renderMarkdownTable(first, rest) : renderMarkdownTable(first, []);
    const heading = sheets.length > 1 ? `### ${data.title || 'Hoja de cálculo'} — ${sheetName}` : `### ${data.title || 'Hoja de cálculo'}`;
    return `${heading}\n\n${table}`;
  }).join('\n\n');
}

function inlineChildren(node: Node): string {
  let out = '';
  node.childNodes.forEach(child => { out += renderInline(child); });
  return out;
}

function renderInline(node: Node): string {
  if (node.nodeType === 3) {
    return (node.textContent ?? '').replace(/\s+/gu, ' ');
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (tag === 'br') return '  \n';
  if (tag === 'strong' || tag === 'b') {
    const inner = inlineChildren(el).trim();
    return inner ? `**${inner}**` : '';
  }
  if (tag === 'em' || tag === 'i') {
    const inner = inlineChildren(el).trim();
    return inner ? `*${inner}*` : '';
  }
  if (tag === 's' || tag === 'del' || tag === 'strike') {
    const inner = inlineChildren(el).trim();
    return inner ? `~~${inner}~~` : '';
  }
  if (tag === 'code') {
    const text = el.textContent ?? '';
    return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
  }
  if (tag === 'a') {
    const label = inlineChildren(el).trim();
    const noteId = el.getAttribute('data-note-id');
    const href = noteId ? `ntbk://note/${noteId}` : (el.getAttribute('href') ?? '').trim();
    if (!label && !href) return '';
    return href ? `[${label || href}](${href})` : label;
  }
  if (tag === 'img') {
    const alt = (el.getAttribute('alt') ?? 'imagen').trim();
    const src = (el.getAttribute('src') ?? '').trim();
    return src ? `![${alt}](${src})` : '';
  }
  if (tag === 'input') return '';
  return inlineChildren(el);
}

function renderList(listEl: Element, ordered: boolean, depth: number): string {
  const indent = '  '.repeat(depth);
  const isTaskList = listEl.getAttribute('data-type') === 'taskList';
  const lines: string[] = [];
  let index = 1;

  listEl.childNodes.forEach(child => {
    if (child.nodeType !== 1 || (child as Element).tagName.toLowerCase() !== 'li') return;
    const li = child as Element;
    const isTaskItem = isTaskList || li.getAttribute('data-type') === 'taskItem';
    const checked = li.getAttribute('data-checked') === 'true'
      || Boolean(li.querySelector(':scope > label > input[type="checkbox"]:checked'));

    const marker = isTaskItem ? `- [${checked ? 'x' : ' '}] ` : (ordered ? `${index++}. ` : '- ');
    const textParts: string[] = [];
    const nestedLists: string[] = [];

    li.childNodes.forEach(itemChild => {
      if (itemChild.nodeType === 1) {
        const sub = itemChild as Element;
        const subTag = sub.tagName.toLowerCase();
        if (subTag === 'ul') { nestedLists.push(renderList(sub, false, depth + 1)); return; }
        if (subTag === 'ol') { nestedLists.push(renderList(sub, true, depth + 1)); return; }
        if (subTag === 'label' && isTaskItem) return;
        if (subTag === 'div' || subTag === 'p') {
          const inner = renderBlockChildren(sub, depth + 1).trim();
          if (inner) textParts.push(inner);
          return;
        }
      }
      const inline = renderInline(itemChild).trim();
      if (inline) textParts.push(inline);
    });

    const line = `${indent}${marker}${textParts.join(' ').trim()}`.trimEnd();
    lines.push(line);
    for (const nested of nestedLists) {
      if (nested) lines.push(nested);
    }
  });

  return lines.join('\n');
}

function renderHtmlTable(table: Element): string {
  const rows: string[][] = [];
  table.querySelectorAll('tr').forEach(tr => {
    const cells: string[] = [];
    tr.querySelectorAll('th, td').forEach(cell => cells.push(inlineChildren(cell).trim()));
    if (cells.length) rows.push(cells);
  });
  if (!rows.length) return '';
  const [header, ...body] = rows;
  return renderMarkdownTable(header, body);
}

function renderBlock(node: Node, depth = 0, assets?: BlockAssetLookup): string {
  if (node.nodeType === 3) {
    return (node.textContent ?? '').replace(/\s+/gu, ' ').trim();
  }
  if (node.nodeType !== 1) return '';
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  if (el.hasAttribute('data-ntbk-block')) {
    const data = resolveBlockData(
      el.getAttribute('data-ntbk-block'),
      el.getAttribute('data-block-id'),
      el.getAttribute('data-ntbk-payload'),
      assets,
    );
    return data ? blockToMarkdown(data) : '';
  }

  if (el.hasAttribute('data-attachment-id')) {
    const id = el.getAttribute('data-attachment-id') ?? '';
    const name = el.getAttribute('data-name') || 'adjunto';
    const type = el.getAttribute('data-type') || '';
    const prefix = type.startsWith('image/') ? '!' : '';
    return `${prefix}[${name}](ntbk://attachment/${id})`;
  }

  if (/^h[1-6]$/.test(tag)) {
    const level = Number(tag[1]);
    const text = inlineChildren(el).trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }
  if (tag === 'p') return inlineChildren(el).trim();
  if (tag === 'hr') return '---';
  if (tag === 'pre') {
    const codeEl = el.querySelector('code');
    const langMatch = codeEl?.className.match(/language-([\w+-]+)/);
    const lang = langMatch?.[1] ?? '';
    const code = (codeEl?.textContent ?? el.textContent ?? '').replace(/\n$/, '');
    return `\`\`\`${lang}\n${code}\n\`\`\``;
  }
  if (tag === 'blockquote') {
    const inner = renderBlockChildren(el, depth, assets);
    if (!inner) return '';
    return inner.split('\n').map(line => (line ? `> ${line}` : '>')).join('\n');
  }
  if (tag === 'ul') return renderList(el, false, depth);
  if (tag === 'ol') return renderList(el, true, depth);
  if (tag === 'table') return renderHtmlTable(el);

  return renderBlockChildren(el, depth, assets);
}

function renderBlockChildren(parent: Node, depth = 0, assets?: BlockAssetLookup): string {
  const blocks: string[] = [];
  let inlineBuffer = '';
  const flushInline = () => {
    const trimmed = inlineBuffer.trim();
    if (trimmed) blocks.push(trimmed);
    inlineBuffer = '';
  };

  parent.childNodes.forEach(child => {
    if (child.nodeType === 1) {
      const el = child as Element;
      const tag = el.tagName.toLowerCase();
      const isBlockTag = el.hasAttribute('data-ntbk-block')
        || el.hasAttribute('data-attachment-id')
        || ['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'blockquote', 'pre', 'hr', 'table', 'figure'].includes(tag);
      if (isBlockTag) {
        flushInline();
        const rendered = renderBlock(el, depth, assets).trim();
        if (rendered) blocks.push(rendered);
        return;
      }
    }
    inlineBuffer += renderInline(child);
  });
  flushInline();
  return blocks.join('\n\n');
}

/**
 * Converts TipTap note HTML (including task lists, attachments, charts, and Univer spreadsheets)
 * into clean, structured Markdown optimized for AI agents.
 */
export function htmlToMarkdown(html: string, assets?: BlockAssetLookup): string {
  if (!html || !html.trim()) return '';
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ').trim();
  }
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return renderBlockChildren(doc.body, 0, assets).replace(/\n{3,}/gu, '\n\n').trim();
}

export function cachedMarkdown(note: Pick<Note, 'id' | 'content'>, assets?: BlockAssetLookup): string {
  const key = `${note.content}|${assets ? `${assets.charts.size}:${assets.spreadsheets.size}` : ''}`;
  const cached = markdownCache.get(note.id);
  if (cached && cached.key === key) return cached.md;
  const md = htmlToMarkdown(note.content, assets);
  markdownCache.set(note.id, { key, md });
  if (markdownCache.size > 5_000) {
    const firstKey = markdownCache.keys().next().value;
    if (firstKey !== undefined) markdownCache.delete(firstKey);
  }
  return md;
}

function yamlString(value: string): string {
  return JSON.stringify(value);
}

/**
 * Formats a complete standalone Markdown document with YAML frontmatter for external AI agents,
 * MCP tools, or filesystem export.
 */
export function formatNoteMarkdown(note: Note, options?: { notebookName?: string }): string {
  const title = note.title || 'Sin título';
  const frontmatter = [
    '---',
    `id: ${yamlString(note.id)}`,
    `title: ${yamlString(title)}`,
    `notebookId: ${yamlString(note.notebookId)}`,
    ...(options?.notebookName ? [`notebook: ${yamlString(options.notebookName)}`] : []),
    `favorite: ${note.favorite}`,
    `createdAt: ${yamlString(note.createdAt)}`,
    `updatedAt: ${yamlString(note.updatedAt)}`,
    ...(note.deletedAt ? [`deletedAt: ${yamlString(note.deletedAt)}`] : []),
    '---',
  ].join('\n');
  const body = cachedMarkdown(note);
  return body ? `${frontmatter}\n\n# ${title}\n\n${body}\n` : `${frontmatter}\n\n# ${title}\n`;
}
