import { useEffect, useMemo, useState } from 'react';
import type { Notebook } from '../model/workspace';
import type { Note } from '../model/notes';
import type { ChartBlockData, SpreadsheetBlockData } from '../../editor/blocks/note-blocks';
import {
  extractNoteInsight,
  formatRelativeDate,
  spreadsheetMiniRows,
  type NoteInsight,
} from '../model/note-insights';
import type { BlockAssetLookup, NoteBlock } from '../model/blocks';
import ItemIcon from '../icons/ItemIcon';
import IconPicker from '../icons/IconPicker';
import {
  Book,
  Check,
  EditPencil,
  Plus,
  Settings,
  Star,
  StatsUpSquare,
  Table2Columns,
  TaskList,
} from '../../../shared/ui/icons';
import { Button } from '../../../shared/ui/ui';
import Tooltip from '../../../shared/ui/Tooltip';
import { formatShortcut } from '../../../shared/lib/shortcuts';
import { useI18n } from '../../../shared/i18n';

const WIDGET_PREFS_KEY = 'ntbk:cover-widgets:v1';

interface WidgetPrefs {
  favorites: boolean;
  tasks: boolean;
  notebooks: boolean;
}

const DEFAULT_WIDGETS: WidgetPrefs = {
  favorites: true,
  tasks: true,
  notebooks: true,
};

function loadWidgetPrefs(): WidgetPrefs {
  try {
    const raw = localStorage.getItem(WIDGET_PREFS_KEY);
    if (!raw) return DEFAULT_WIDGETS;
    const parsed = JSON.parse(raw) as Partial<WidgetPrefs>;
    return {
      favorites: parsed.favorites !== false,
      tasks: parsed.tasks !== false,
      notebooks: parsed.notebooks !== false,
    };
  } catch {
    return DEFAULT_WIDGETS;
  }
}

function saveWidgetPrefs(prefs: WidgetPrefs) {
  try {
    localStorage.setItem(WIDGET_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage quota or restricted mode; keep in-memory preference.
  }
}

function MiniChartPreview({ chart }: { chart: ChartBlockData }) {
  const { t } = useI18n();
  const values = chart.rows.slice(0, 7).map(r => Math.max(0, r.values[0] ?? 0));
  const max = Math.max(...values, 1);
  const color = chart.series[0]?.color || 'var(--color-primary)';

  return (
    <div className="mt-3 rounded-lg border border-line/80 bg-surface p-3">
      <div className="mb-2 flex items-center justify-between gap-2 text-[11px] text-muted">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-secondary">
          <StatsUpSquare size={13} className="shrink-0 text-primary" />
          <span className="truncate">{chart.title || t('cover.chartBadge')}</span>
        </span>
        <span className="shrink-0 tabular-nums">{t('cover.chartPoints', { count: chart.rows.length })}</span>
      </div>
      {chart.type === 'line' ? (
        <svg viewBox="0 0 200 48" className="h-12 w-full overflow-visible" aria-hidden="true">
          <polyline
            fill="none"
            stroke={color}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            points={values.map((v, i) => {
              const x = values.length > 1 ? (i / (values.length - 1)) * 192 + 4 : 100;
              const y = 44 - (v / max) * 36;
              return `${x.toFixed(1)},${y.toFixed(1)}`;
            }).join(' ')}
          />
          {values.map((v, i) => {
            const x = values.length > 1 ? (i / (values.length - 1)) * 192 + 4 : 100;
            const y = 44 - (v / max) * 36;
            return <circle key={i} cx={x} cy={y} r="2.5" fill={color} />;
          })}
        </svg>
      ) : (
        <div className="flex h-12 items-end gap-1.5" aria-hidden="true">
          {values.map((v, i) => (
            <div key={i} className="flex flex-1 flex-col items-center gap-1">
              <div
                className="w-full rounded-t-sm transition-all"
                style={{
                  height: `${Math.max(12, Math.round((v / max) * 40))}px`,
                  backgroundColor: color,
                  opacity: i === values.length - 1 ? 1 : 0.65,
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MiniSpreadsheetPreview({ sheet }: { sheet: SpreadsheetBlockData }) {
  const { t } = useI18n();
  const rows = spreadsheetMiniRows(sheet);
  if (!rows.length) return null;
  const [header, ...body] = rows;
  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-line/80 bg-surface">
      <div className="flex items-center justify-between gap-2 border-b border-line/70 bg-subtle px-3 py-1.5 text-[11px] text-muted">
        <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-secondary">
          <Table2Columns size={13} className="shrink-0 text-primary" />
          <span className="truncate">{sheet.title || t('toolbar.spreadsheet')}</span>
        </span>
        <span className="shrink-0">{sheet.preview.sheetName}</span>
      </div>
      <table className="w-full border-collapse text-left text-[11px] tabular-nums">
        <thead>
          <tr className="border-b border-line/60 bg-subtle/40 text-muted">
            {header.map((cell, i) => (
              <th key={i} className="max-w-28 truncate px-2.5 py-1 font-medium">{cell || '\u00a0'}</th>
            ))}
          </tr>
        </thead>
        {body.length > 0 && (
          <tbody className="divide-y divide-line/50 text-secondary">
            {body.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c} className="max-w-28 truncate px-2.5 py-1">{cell || '\u00a0'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        )}
      </table>
    </div>
  );
}

function MiniTaskPreview({ insight }: { insight: NoteInsight }) {
  const { t } = useI18n();
  const preview = insight.tasks.slice(0, 3);
  if (!preview.length) return null;
  const done = insight.tasks.length - insight.openTasks;
  return (
    <div className="mt-3 rounded-lg border border-line/80 bg-surface px-3 py-2.5">
      <div className="mb-1.5 flex items-center justify-between text-[11px] text-muted">
        <span className="inline-flex items-center gap-1.5 font-medium text-secondary">
          <TaskList size={13} className="text-primary" />
          {t('toolbar.taskList')}
        </span>
        <span className="tabular-nums">{done}/{insight.tasks.length}</span>
      </div>
      <ul className="space-y-1 text-xs">
        {preview.map((task, i) => (
          <li key={i} className="flex items-center gap-2">
            <span className={`inline-flex size-3.5 shrink-0 items-center justify-center rounded border ${task.checked ? 'border-primary bg-primary text-on-primary' : 'border-strong/60'}`}>
              {task.checked && <Check size={10} />}
            </span>
            <span className={`truncate ${task.checked ? 'text-muted line-through' : 'text-secondary'}`}>{task.text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type IndexFilter = 'all' | 'data' | 'tasks';

interface Props {
  notebook: Notebook;
  notes: Note[];
  blocks?: NoteBlock[];
  assets?: BlockAssetLookup;
  allNotebooks?: Notebook[];
  allNotes?: Note[];
  onChange: (changes: Partial<Pick<Notebook, 'name' | 'description' | 'icon'>>) => void;
  onOpenNote: (note: Note) => void;
  onNewNote: () => void;
  onSelectNotebook?: (id: string) => void;
  onToggleFavorite?: (noteId: string) => void;
}

export default function NotebookCover({
  notebook,
  notes,
  blocks,
  assets,
  allNotebooks,
  allNotes,
  onChange,
  onOpenNote,
  onNewNote,
  onSelectNotebook,
  onToggleFavorite,
}: Props) {
  const { language, t } = useI18n();
  const [iconPickerOpen, setIconPickerOpen] = useState(false);
  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [widgets, setWidgets] = useState<WidgetPrefs>(loadWidgetPrefs);
  const [filter, setFilter] = useState<IndexFilter>('all');

  const toggleWidget = (key: keyof WidgetPrefs) => {
    setWidgets(prev => {
      const next = { ...prev, [key]: !prev[key] };
      saveWidgetPrefs(next);
      return next;
    });
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || !event.altKey || event.shiftKey) return;
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      if (event.key.toLowerCase() === 'w') {
        event.preventDefault();
        setCustomizeOpen(open => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const blocksByNote = useMemo(() => {
    const map = new Map<string, NoteBlock[]>();
    for (const block of blocks ?? []) {
      const list = map.get(block.noteId) ?? [];
      list.push(block);
      map.set(block.noteId, list);
    }
    return map;
  }, [blocks]);

  const enriched = useMemo(() => {
    return [...notes]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map(note => ({ note, insight: extractNoteInsight(note, { blocks: blocksByNote.get(note.id), assets }) }));
  }, [notes, blocksByNote, assets]);

  const lead = enriched[0];
  const secondaryRecent = enriched.slice(1, 3);
  const favorites = useMemo(() => enriched.filter(item => item.note.favorite), [enriched]);

  const pendingTasks = useMemo(() => {
    const items: { note: Note; text: string }[] = [];
    for (const { note, insight } of enriched) {
      for (const task of insight.tasks) {
        if (!task.checked) {
          items.push({ note, text: task.text });
          if (items.length >= 6) return items;
        }
      }
    }
    return items;
  }, [enriched]);

  const totalOpenTasks = useMemo(
    () => enriched.reduce((sum, item) => sum + item.insight.openTasks, 0),
    [enriched],
  );
  const totalDataBlocks = useMemo(
    () => enriched.reduce((sum, item) => sum + item.insight.charts.length + item.insight.spreadsheets.length, 0),
    [enriched],
  );

  const filteredIndex = useMemo(() => {
    if (filter === 'data') {
      return enriched.filter(item => item.insight.charts.length > 0 || item.insight.spreadsheets.length > 0);
    }
    if (filter === 'tasks') {
      return enriched.filter(item => item.insight.openTasks > 0);
    }
    return enriched;
  }, [enriched, filter]);

  const notebookCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of allNotes ?? []) {
      counts.set(n.notebookId, (counts.get(n.notebookId) ?? 0) + 1);
    }
    return counts;
  }, [allNotes]);

  const otherNotebooks = useMemo(
    () => (allNotebooks ?? []).filter(book => book.id !== notebook.id),
    [allNotebooks, notebook.id],
  );

  const hasRightRail = widgets.favorites || widgets.tasks || (widgets.notebooks && otherNotebooks.length > 0);

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-surface" aria-label={t('cover.aria', { name: notebook.name })}>
      <div className="mx-auto w-full max-w-[1440px] px-5 py-7 sm:px-8 sm:py-9 lg:px-12">
        {/* Flush editorial header — no floating hero box or decorative blur */}
        <header className="border-b border-line pb-6">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 flex-1 items-start gap-4">
              <Tooltip label={t('cover.changeIcon')}>
                <button
                  type="button"
                  className="mt-0.5 flex size-12 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-line bg-subtle text-primary transition-colors hover:border-strong hover:bg-hover focus-visible:outline-2 focus-visible:outline-strong"
                  aria-label={t('cover.changeIcon')}
                  onClick={() => setIconPickerOpen(true)}
                >
                  {notebook.icon ? <ItemIcon icon={notebook.icon} kind="notebook" size={26} /> : <Book size={26} />}
                </button>
              </Tooltip>
              <div className="min-w-0 flex-1">
                <input
                  aria-label={t('cover.namePlaceholder')}
                  value={notebook.name}
                  maxLength={120}
                  placeholder={t('cover.namePlaceholder')}
                  onChange={event => onChange({ name: event.target.value })}
                  className="w-full bg-transparent text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-ink outline-none placeholder:text-faint sm:text-[32px]"
                />
                <textarea
                  aria-label={t('cover.descriptionAria')}
                  value={notebook.description}
                  maxLength={500}
                  placeholder={t('cover.descriptionPlaceholder')}
                  rows={1}
                  onChange={event => onChange({ description: event.target.value })}
                  className="mt-1.5 w-full resize-none bg-transparent text-sm leading-6 text-secondary outline-none placeholder:text-muted"
                />
                <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-muted tabular-nums">
                  <span className="inline-flex items-center gap-1.5">
                    <EditPencil size={13} />
                    {enriched.length} {enriched.length === 1 ? t('cover.pageOne') : t('cover.pageMany')}
                  </span>
                  {totalOpenTasks > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <TaskList size={13} />
                      {totalOpenTasks} {totalOpenTasks === 1 ? t('cover.openTaskOne') : t('cover.openTaskMany')}
                    </span>
                  )}
                  {totalDataBlocks > 0 && (
                    <span className="inline-flex items-center gap-1.5">
                      <Table2Columns size={13} />
                      {totalDataBlocks} {totalDataBlocks === 1 ? t('cover.dataBlockOne') : t('cover.dataBlockMany')}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <Tooltip label={t('cover.customizeWidgets')} shortcut={formatShortcut("Mod+Alt+W")}>
                <button
                  type="button"
                  aria-expanded={customizeOpen}
                  onClick={() => setCustomizeOpen(open => !open)}
                  className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-md border border-line bg-surface px-3 text-xs font-medium text-secondary transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-strong"
                >
                  <Settings size={14} />
                  {t('cover.widgets')}
                </button>
              </Tooltip>
              <Tooltip label={t('app.newPage')} shortcut={formatShortcut("Mod+Alt+N")}>
                <Button variant="primary" onClick={onNewNote}>
                  <Plus size={15} />
                  {t('app.newPage')}
                </Button>
              </Tooltip>
            </div>
          </div>

          {customizeOpen && (
            <div
              className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-lg border border-line bg-subtle px-4 py-2.5 text-xs text-secondary"
              aria-label={t('cover.customizeWidgetsAria')}
            >
              <span className="font-medium text-ink">{t('cover.showInRail')}</span>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={widgets.favorites} onChange={() => toggleWidget('favorites')} className="accent-primary" />
                {t('cover.favorites')}
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5">
                <input type="checkbox" checked={widgets.tasks} onChange={() => toggleWidget('tasks')} className="accent-primary" />
                {t('cover.pendingTasks')}
              </label>
              {otherNotebooks.length > 0 && (
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input type="checkbox" checked={widgets.notebooks} onChange={() => toggleWidget('notebooks')} className="accent-primary" />
                  {t('cover.otherNotebooks')}
                </label>
              )}
            </div>
          )}
        </header>

        {/* Main Asymmetric Command Layout */}
        <div className={`mt-7 grid gap-8 ${hasRightRail ? 'lg:grid-cols-[minmax(0,1fr)_300px] xl:grid-cols-[minmax(0,1fr)_340px]' : ''}`}>
          {/* Left column: Active Continue Working Feed + Dense Page Index */}
          <div className="min-w-0 space-y-9">
            {lead && (
              <section aria-labelledby="cover-continue">
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 id="cover-continue" className="text-[13px] font-semibold text-ink">{t('cover.continueWorking')}</h2>
                  <span className="text-xs text-muted tabular-nums">{formatRelativeDate(lead.note.updatedAt, Date.now(), language)}</span>
                </div>

                {/* Lead Note — rich live preview of prose, charts, spreadsheets or tasks */}
                <article className="group rounded-xl border border-line bg-subtle/60 p-4 transition-colors hover:border-strong/60 hover:bg-subtle sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onOpenNote(lead.note)}
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-strong"
                    >
                      <ItemIcon icon={lead.note.icon} kind="note" size={18} className="shrink-0 text-primary" />
                      <span className="truncate text-base font-semibold tracking-[-0.015em] text-ink group-hover:text-primary">
                        {lead.note.title || t('common.untitled')}
                      </span>
                    </button>
                    {onToggleFavorite && (
                      <button
                        type="button"
                        aria-label={lead.note.favorite ? t('note.removeFavorite') : t('cover.pinFavorite')}
                        onClick={() => onToggleFavorite(lead.note.id)}
                        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded text-muted hover:bg-hover hover:text-ink"
                      >
                        <Star size={14} fill={lead.note.favorite ? 'currentColor' : 'none'} className={lead.note.favorite ? 'text-primary' : ''} />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenNote(lead.note)}
                    className="mt-2 block w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-strong"
                  >
                    {lead.insight.excerpt ? (
                      <p className="line-clamp-3 max-w-[70ch] text-sm leading-relaxed text-secondary">
                        {lead.insight.excerpt}
                      </p>
                    ) : (
                      <p className="text-sm text-muted">{t('cover.readyToWrite')}</p>
                    )}
                    {lead.insight.spreadsheets[0] && <MiniSpreadsheetPreview sheet={lead.insight.spreadsheets[0]} />}
                    {!lead.insight.spreadsheets[0] && lead.insight.charts[0] && <MiniChartPreview chart={lead.insight.charts[0]} />}
                    {!lead.insight.spreadsheets[0] && !lead.insight.charts[0] && lead.insight.tasks.length > 0 && <MiniTaskPreview insight={lead.insight} />}
                  </button>
                </article>

                {/* Secondary recent notes — tighter companion strip */}
                {secondaryRecent.length > 0 && (
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    {secondaryRecent.map(({ note, insight }) => (
                      <button
                        key={note.id}
                        type="button"
                        onClick={() => onOpenNote(note)}
                        className="flex min-w-0 cursor-pointer flex-col justify-between rounded-xl border border-line bg-surface p-3.5 text-left transition-colors hover:border-strong/50 hover:bg-subtle/50 focus-visible:outline-2 focus-visible:outline-strong"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="flex min-w-0 items-center gap-2">
                              <ItemIcon icon={note.icon} kind="note" size={15} className="shrink-0 text-muted" />
                              <span className="truncate text-[13px] font-medium text-ink">{note.title || t('common.untitled')}</span>
                            </span>
                            <span className="shrink-0 text-[11px] text-muted tabular-nums">{formatRelativeDate(note.updatedAt, Date.now(), language)}</span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-secondary">
                            {insight.excerpt || t('cover.noTextYet')}
                          </p>
                        </div>
                        {(insight.spreadsheets.length > 0 || insight.charts.length > 0 || insight.openTasks > 0) && (
                          <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-muted">
                            {insight.spreadsheets.length > 0 && (
                              <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-secondary">
                                <Table2Columns size={11} />{t('cover.sheetBadge')}
                              </span>
                            )}
                            {insight.charts.length > 0 && (
                              <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-secondary">
                                <StatsUpSquare size={11} />{t('cover.chartBadge')}
                              </span>
                            )}
                            {insight.openTasks > 0 && (
                              <span className="inline-flex items-center gap-1 rounded bg-subtle px-1.5 py-0.5 text-secondary tabular-nums">
                                <TaskList size={11} />{insight.openTasks} {insight.openTasks === 1 ? t('cover.taskOne') : t('cover.taskMany')}
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {/* Dense scannable notebook index */}
            <section aria-labelledby="cover-recent">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="cover-recent" className="text-[13px] font-semibold text-ink">{t('cover.pagesInNotebook')}</h2>
                {enriched.length > 0 && (
                  <div className="inline-flex rounded-md border border-line bg-subtle p-0.5 text-xs" role="tablist" aria-label={t('cover.filterPages')}>
                    {([
                      ['all', t('cover.filterAll')],
                      ['data', t('cover.filterData')],
                      ['tasks', t('cover.filterTasks')],
                    ] as const).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        role="tab"
                        aria-selected={filter === key}
                        onClick={() => setFilter(key)}
                        className={`cursor-pointer rounded px-2.5 py-1 transition-colors ${filter === key ? 'bg-surface font-medium text-ink shadow-2xs' : 'text-muted hover:text-ink'}`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {enriched.length === 0 ? (
                <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-line bg-subtle/40 px-5 py-7">
                  <p className="text-sm text-secondary">{t('cover.emptyNotebook')}</p>
                  <Button variant="primary" onClick={onNewNote}>
                    <Plus size={15} />
                    {t('cover.createFirstPage')}
                  </Button>
                </div>
              ) : filteredIndex.length === 0 ? (
                <p className="rounded-lg border border-line px-4 py-6 text-center text-xs text-muted">
                  {t('cover.noFilterMatches')}
                </p>
              ) : (
                <div className="divide-y divide-line border-y border-line">
                  {filteredIndex.map(({ note, insight }) => (
                    <div key={note.id} className="group flex items-center gap-2 py-2.5 hover:bg-subtle/60">
                      <button
                        type="button"
                        onClick={() => onOpenNote(note)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-1 text-left focus-visible:outline-2 focus-visible:outline-strong"
                      >
                        <ItemIcon icon={note.icon} kind="note" size={16} className="shrink-0 text-muted group-hover:text-primary" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13px] font-medium text-ink">
                            {note.title || t('common.untitled')}
                          </span>
                          {insight.excerpt && (
                            <span className="block truncate text-xs text-muted">{insight.excerpt}</span>
                          )}
                        </span>
                        <span className="hidden shrink-0 items-center gap-2 text-[11px] text-muted sm:inline-flex">
                          {insight.spreadsheets.length > 0 && <Table2Columns size={13} />}
                          {insight.charts.length > 0 && <StatsUpSquare size={13} />}
                          {insight.openTasks > 0 && <span className="tabular-nums">{t('cover.pendingShort', { count: insight.openTasks })}</span>}
                        </span>
                        <span className="hidden shrink-0 text-xs text-muted tabular-nums sm:block">
                          {formatRelativeDate(note.updatedAt, Date.now(), language)}
                        </span>
                      </button>
                      {onToggleFavorite && (
                        <button
                          type="button"
                          aria-label={note.favorite ? t('cover.unpinPageAria', { title: note.title || t('common.page').toLowerCase() }) : t('cover.pinPageAria', { title: note.title || t('common.page').toLowerCase() })}
                          onClick={() => onToggleFavorite(note.id)}
                          className={`inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded transition-opacity ${note.favorite ? 'text-primary opacity-100' : 'text-muted opacity-0 hover:text-ink group-hover:opacity-100 focus-visible:opacity-100'}`}
                        >
                          <Star size={13} fill={note.favorite ? 'currentColor' : 'none'} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Right column: Customizable Quick-Access Widgets */}
          {hasRightRail && (
            <aside className="space-y-6 lg:border-l lg:border-line lg:pl-7" aria-label={t('cover.quickAccess')}>
              {widgets.favorites && (
                <section aria-labelledby="cover-favorites">
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 id="cover-favorites" className="text-[13px] font-semibold text-ink">{t('cover.favorites')}</h2>
                    {favorites.length > 0 && (
                      <span className="text-xs text-muted tabular-nums">{favorites.length}</span>
                    )}
                  </div>
                  {favorites.length > 0 ? (
                    <ul className="space-y-1">
                      {favorites.slice(0, 6).map(({ note }) => (
                        <li key={note.id}>
                          <button
                            type="button"
                            onClick={() => onOpenNote(note)}
                            className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-ink transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-strong"
                          >
                            <ItemIcon icon={note.icon} kind="note" size={15} className="shrink-0 text-primary" />
                            <span className="min-w-0 flex-1 truncate">{note.title || t('common.untitled')}</span>
                            <Star size={12} fill="currentColor" className="shrink-0 text-primary/70" />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs leading-5 text-muted">
                      {t('cover.favoritesHint')}
                    </p>
                  )}
                </section>
              )}

              {widgets.tasks && (
                <section aria-labelledby="cover-tasks" className={widgets.favorites ? 'border-t border-line pt-5' : ''}>
                  <div className="mb-2.5 flex items-center justify-between">
                    <h2 id="cover-tasks" className="text-[13px] font-semibold text-ink">{t('cover.pendingTasks')}</h2>
                    {totalOpenTasks > 0 && (
                      <span className="text-xs text-muted tabular-nums">{totalOpenTasks}</span>
                    )}
                  </div>
                  {pendingTasks.length > 0 ? (
                    <ul className="space-y-1.5">
                      {pendingTasks.map((item, idx) => (
                        <li key={`${item.note.id}-${idx}`}>
                          <button
                            type="button"
                            onClick={() => onOpenNote(item.note)}
                            className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-strong"
                          >
                            <span className="mt-1 size-3 shrink-0 rounded-xs border border-strong/70" aria-hidden="true" />
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-xs text-ink">{item.text}</span>
                              <span className="block truncate text-[11px] text-muted">{item.note.title || t('common.untitled')}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="text-xs leading-5 text-muted">
                      {t('cover.noPendingTasks')}
                    </p>
                  )}
                </section>
              )}

              {widgets.notebooks && otherNotebooks.length > 0 && onSelectNotebook && (
                <section aria-labelledby="cover-notebooks" className="border-t border-line pt-5">
                  <h2 id="cover-notebooks" className="mb-2.5 text-[13px] font-semibold text-ink">{t('cover.otherNotebooks')}</h2>
                  <ul className="space-y-1">
                    {otherNotebooks.slice(0, 6).map(book => (
                      <li key={book.id}>
                        <button
                          type="button"
                          onClick={() => onSelectNotebook(book.id)}
                          className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-[13px] text-secondary transition-colors hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-strong"
                        >
                          {book.icon ? (
                            <ItemIcon icon={book.icon} kind="notebook" size={15} className="shrink-0 text-primary" />
                          ) : (
                            <Book size={15} className="shrink-0 text-primary" />
                          )}
                          <span className="min-w-0 flex-1 truncate">{book.name}</span>
                          <span className="text-xs text-muted tabular-nums">{notebookCounts.get(book.id) ?? 0}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </aside>
          )}
        </div>
      </div>

      {iconPickerOpen && (
        <IconPicker
          name={notebook.name}
          value={notebook.icon}
          onSelect={icon => {
            onChange({ icon: icon ?? undefined });
            setIconPickerOpen(false);
          }}
          onClose={() => setIconPickerOpen(false)}
        />
      )}
    </main>
  );
}
