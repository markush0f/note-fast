import { readBlock, type BlockData, type ChartBlockData, type SpreadsheetBlockData } from '../../editor/blocks/note-blocks';
import { DEFAULT_LANGUAGE, localeFor, translate, type Language } from '../../../shared/i18n';
import type { Note } from './notes';

export interface NoteTaskItem {
  text: string;
  checked: boolean;
}

export interface NoteInsight {
  excerpt: string;
  wordCount: number;
  tasks: NoteTaskItem[];
  openTasks: number;
  charts: ChartBlockData[];
  spreadsheets: SpreadsheetBlockData[];
  attachmentCount: number;
}

const insightCache = new Map<string, { content: string; insight: NoteInsight }>();

function extractSpreadsheetPreviewRows(sheet: SpreadsheetBlockData, maxRows = 4, maxCols = 4): string[][] {
  if (sheet.preview?.rows?.length) {
    return sheet.preview.rows.slice(0, maxRows).map(row => row.slice(0, maxCols));
  }
  const firstId = sheet.workbook?.sheetOrder?.[0];
  const cellData = firstId ? (sheet.workbook.sheets[firstId]?.cellData as Record<string, Record<string, { v?: unknown }>> | undefined) : undefined;
  if (!cellData) return [];
  const rowKeys = Object.keys(cellData).map(Number).filter(n => Number.isInteger(n) && n >= 0).sort((a, b) => a - b).slice(0, maxRows);
  const rows: string[][] = [];
  for (const r of rowKeys) {
    const rowObj = cellData[String(r)] ?? {};
    const cols = Array.from({ length: maxCols }, (_, c) => {
      const v = rowObj[String(c)]?.v;
      return v !== undefined && v !== null ? String(v) : '';
    });
    if (cols.some(Boolean)) rows.push(cols);
  }
  return rows;
}

export function spreadsheetMiniRows(sheet: SpreadsheetBlockData): string[][] {
  return extractSpreadsheetPreviewRows(sheet, 4, 4);
}

export function extractNoteInsight(note: Pick<Note, 'id' | 'content'>): NoteInsight {
  const cached = insightCache.get(note.id);
  if (cached && cached.content === note.content) return cached.insight;

  const empty: NoteInsight = {
    excerpt: '',
    wordCount: 0,
    tasks: [],
    openTasks: 0,
    charts: [],
    spreadsheets: [],
    attachmentCount: 0,
  };

  if (!note.content.trim() || typeof DOMParser === 'undefined') {
    insightCache.set(note.id, { content: note.content, insight: empty });
    return empty;
  }

  const doc = new DOMParser().parseFromString(note.content, 'text/html');
  const charts: ChartBlockData[] = [];
  const spreadsheets: SpreadsheetBlockData[] = [];

  doc.querySelectorAll('[data-ntbk-block]').forEach(el => {
    const block: BlockData | null = readBlock(el.getAttribute('data-ntbk-block'), el.getAttribute('data-ntbk-payload'));
    if (block) {
      if ('series' in block) charts.push(block);
      else spreadsheets.push(block);
    }
    el.remove();
  });

  const attachmentNodes = doc.querySelectorAll('[data-attachment-id]');
  const attachmentCount = attachmentNodes.length;
  attachmentNodes.forEach(el => el.remove());

  const tasks: NoteTaskItem[] = [];
  doc.querySelectorAll('li[data-type="taskItem"]').forEach(li => {
    const checked = li.getAttribute('data-checked') === 'true'
      || Boolean(li.querySelector(':scope > label > input[type="checkbox"]:checked'));
    const clone = li.cloneNode(true) as Element;
    clone.querySelectorAll('ul, ol, label').forEach(sub => sub.remove());
    const text = (clone.textContent ?? '').replace(/\s+/gu, ' ').trim();
    if (text) tasks.push({ text, checked });
  });

  const rawText = (doc.body.textContent ?? '').replace(/\s+/gu, ' ').trim();
  const wordCount = rawText ? rawText.split(/\s+/u).length : 0;
  const excerpt = rawText.length > 180 ? `${rawText.slice(0, 177).trimEnd()}…` : rawText;

  const insight: NoteInsight = {
    excerpt,
    wordCount,
    tasks,
    openTasks: tasks.filter(t => !t.checked).length,
    charts,
    spreadsheets,
    attachmentCount,
  };

  insightCache.set(note.id, { content: note.content, insight });
  if (insightCache.size > 5_000) {
    const first = insightCache.keys().next().value;
    if (first !== undefined) insightCache.delete(first);
  }
  return insight;
}

export function formatRelativeDate(iso: string, now = Date.now(), language: Language = DEFAULT_LANGUAGE): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const diffMin = Math.round((now - time) / 60_000);
  if (diffMin < 1) return translate(language, 'date.now');
  if (diffMin < 60) return translate(language, 'date.minutesAgo', { count: diffMin });
  const diffHours = Math.round(diffMin / 60);
  if (diffHours < 24) return translate(language, 'date.hoursAgo', { count: diffHours });
  const diffDays = Math.round(diffHours / 24);
  if (diffDays === 1) return translate(language, 'date.yesterday');
  if (diffDays < 7) return translate(language, 'date.daysAgo', { count: diffDays });
  return new Date(time).toLocaleDateString(localeFor(language), { day: 'numeric', month: 'short' });
}
