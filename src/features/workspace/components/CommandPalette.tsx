import { useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { filterNotes, searchExcerpt, type Note } from '../model/notes';
import type { Notebook } from '../model/workspace';
import { formatRelativeDate } from '../model/note-insights';
import { cachedPlainText, searchNotesFts } from '../../../infrastructure/storage/search-index';
import ItemIcon from '../icons/ItemIcon';
import { Book, Search, Star } from '../../../shared/ui/icons';
import { formatShortcut } from '../../../shared/lib/shortcuts';
import { useI18n } from '../../../shared/i18n';

export interface CommandAction {
  id: string;
  label: string;
  keywords?: string;
  shortcut?: string;
  icon: ReactNode;
  run: () => void;
}

interface Props {
  notes: Note[];
  notebooks: Notebook[];
  actions: CommandAction[];
  onSelectNote: (note: Note) => void;
  onSelectNotebook: (id: string) => void;
  onClose: () => void;
}

type PaletteEntry =
  | { kind: 'note'; id: string; note: Note; notebookName: string; excerpt: ReturnType<typeof searchExcerpt>; titleMatch: ReturnType<typeof searchExcerpt> }
  | { kind: 'notebook'; id: string; notebook: Notebook; count: number }
  | { kind: 'action'; id: string; action: CommandAction };

const normalize = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('es');

export default function CommandPalette({
  notes,
  notebooks,
  actions,
  onSelectNote,
  onSelectNotebook,
  onClose,
}: Props) {
  const { language, t } = useI18n();
  const [input, setInput] = useState('');
  const deferred = useDeferredValue(input);
  const [ftsIds, setFtsIds] = useState<string[] | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  const commandsOnly = deferred.trimStart().startsWith('>');
  const rawQuery = (commandsOnly ? deferred.trimStart().slice(1) : deferred).trim();
  const normalizedQuery = normalize(rawQuery);

  const notebookNames = useMemo(() => new Map(notebooks.map(b => [b.id, b.name])), [notebooks]);
  const noteCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const note of notes) counts.set(note.notebookId, (counts.get(note.notebookId) ?? 0) + 1);
    return counts;
  }, [notes]);
  const notesById = useMemo(() => new Map(notes.map(n => [n.id, n])), [notes]);

  useEffect(() => {
    previousFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    inputRef.current?.focus();
    return () => {
      if (previousFocus.current?.isConnected) previousFocus.current.focus();
    };
  }, []);

  useEffect(() => {
    if (commandsOnly || !rawQuery) { setFtsIds(null); return; }
    let cancelled = false;
    void searchNotesFts(rawQuery).then(ids => {
      if (!cancelled) setFtsIds(ids);
    });
    return () => { cancelled = true; };
  }, [commandsOnly, rawQuery]);

  const sections = useMemo(() => {
    const matchedActions: PaletteEntry[] = actions
      .filter(action => {
        if (!normalizedQuery) return true;
        return normalize(`${action.label} ${action.keywords ?? ''}`).includes(normalizedQuery);
      })
      .map(action => ({ kind: 'action', id: `action:${action.id}`, action }));

    if (commandsOnly) {
      return matchedActions.length ? [{ title: t('palette.sectionCommands'), items: matchedActions }] : [];
    }

    let matchedNotes: Note[];
    if (!rawQuery) {
      matchedNotes = [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 6);
    } else if (ftsIds !== null) {
      matchedNotes = ftsIds.map(id => notesById.get(id)).filter((n): n is Note => Boolean(n)).slice(0, 12);
    } else {
      matchedNotes = filterNotes(notes, rawQuery, false).slice(0, 12);
    }

    const noteEntries: PaletteEntry[] = matchedNotes.map(note => {
      const title = note.title || t('common.untitled');
      return {
        kind: 'note',
        id: `note:${note.id}`,
        note,
        notebookName: notebookNames.get(note.notebookId) ?? t('common.notebook'),
        titleMatch: rawQuery ? searchExcerpt(title, rawQuery, 40) : null,
        excerpt: rawQuery ? searchExcerpt(cachedPlainText(note).replace(/\s+/gu, ' '), rawQuery, 44) : null,
      };
    });

    const notebookEntries: PaletteEntry[] = notebooks
      .filter(book => !normalizedQuery || normalize(`${book.name} ${book.description}`).includes(normalizedQuery))
      .slice(0, rawQuery ? 6 : 4)
      .map(notebook => ({
        kind: 'notebook',
        id: `notebook:${notebook.id}`,
        notebook,
        count: noteCounts.get(notebook.id) ?? 0,
      }));

    const groups: { title: string; items: PaletteEntry[] }[] = [];
    if (noteEntries.length) groups.push({ title: rawQuery ? t('palette.sectionPages') : t('palette.sectionRecent'), items: noteEntries });
    if (notebookEntries.length) groups.push({ title: t('palette.sectionNotebooks'), items: notebookEntries });
    if (matchedActions.length) groups.push({ title: t('palette.sectionCommands'), items: rawQuery ? matchedActions : matchedActions.slice(0, 6) });
    return groups;
  }, [actions, commandsOnly, ftsIds, normalizedQuery, noteCounts, notebookNames, notebooks, notes, notesById, rawQuery, t]);

  const flatItems = useMemo(() => sections.flatMap(section => section.items), [sections]);
  const safeIndex = flatItems.length ? Math.min(activeIndex, flatItems.length - 1) : 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [deferred]);

  useEffect(() => {
    const active = flatItems[safeIndex];
    if (!active) return;
    const node = document.getElementById(`palette-opt-${safeIndex}`);
    node?.scrollIntoView?.({ block: 'nearest' });
  }, [flatItems, safeIndex]);

  const execute = (entry: PaletteEntry) => {
    onClose();
    if (entry.kind === 'note') onSelectNote(entry.note);
    else if (entry.kind === 'notebook') onSelectNotebook(entry.notebook.id);
    else entry.action.run();
  };

  const handleKeyDown = (event: React.KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (!flatItems.length) return;
    if (event.key === 'ArrowDown' || (event.ctrlKey && event.key.toLowerCase() === 'n')) {
      event.preventDefault();
      setActiveIndex(i => (i + 1) % flatItems.length);
    } else if (event.key === 'ArrowUp' || (event.ctrlKey && event.key.toLowerCase() === 'p')) {
      event.preventDefault();
      setActiveIndex(i => (i - 1 + flatItems.length) % flatItems.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      execute(flatItems[safeIndex]);
    }
  };

  const highlight = (excerpt: NonNullable<ReturnType<typeof searchExcerpt>>) => (
    <>
      {excerpt.before}
      <mark className="bg-primary px-0.5 text-on-primary">{excerpt.match}</mark>
      {excerpt.after}
    </>
  );

  let runningIndex = 0;

  return createPortal(
    <div
      className="motion-backdrop fixed inset-0 z-50 flex items-start justify-center bg-overlay px-4 pt-[11vh]"
      onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('palette.title')}
        onKeyDown={handleKeyDown}
        className="motion-dialog flex max-h-[72vh] w-full max-w-xl flex-col border border-strong bg-surface text-ink shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <Search size={16} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={flatItems[safeIndex] ? `palette-opt-${safeIndex}` : undefined}
            aria-label={t('palette.searchAria')}
            placeholder={t('palette.placeholder')}
            value={input}
            onChange={event => setInput(event.target.value)}
            className="min-w-0 flex-1 bg-transparent text-sm text-ink outline-none placeholder:text-faint"
          />
          <kbd className="hidden border border-line bg-subtle px-1.5 py-0.5 text-[10px] text-muted sm:inline-block">
            Esc
          </kbd>
        </div>

        <div
          ref={listRef}
          id="command-palette-list"
          role="listbox"
          className="min-h-0 flex-1 overflow-y-auto py-1.5 [scrollbar-width:thin]"
        >
          {sections.length === 0 ? (
            <p role="status" className="px-4 py-8 text-center text-xs text-muted">
              {t('palette.noMatches', { query: rawQuery })}
            </p>
          ) : (
            sections.map(section => (
              <div key={section.title} className="py-1">
                <div className="px-4 py-1 text-[11px] font-medium text-muted">
                  {section.title}
                </div>
                {section.items.map(item => {
                  const idx = runningIndex++;
                  const active = idx === safeIndex;
                  return (
                    <button
                      key={item.id}
                      id={`palette-opt-${idx}`}
                      data-palette-id={item.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => execute(item)}
                      className={`flex w-full cursor-pointer items-center gap-3 border-l-2 px-3.5 py-2 text-left text-xs transition-colors ${
                        active
                          ? 'border-primary bg-selection text-ink'
                          : 'border-transparent text-secondary hover:bg-hover'
                      }`}
                    >
                      {item.kind === 'note' ? (
                        <>
                          <ItemIcon icon={item.note.icon} kind="note" size={15} className="shrink-0 text-muted" />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-1.5">
                              <span className="truncate font-medium text-ink">
                                {item.titleMatch ? highlight(item.titleMatch) : (item.note.title || t('common.untitled'))}
                              </span>
                              {item.note.favorite && <Star size={11} fill="currentColor" className="shrink-0 text-muted" />}
                            </span>
                            {item.excerpt && (
                              <span className="mt-0.5 block truncate text-[11px] text-muted">
                                {highlight(item.excerpt)}
                              </span>
                            )}
                          </span>
                          <span className="hidden shrink-0 text-[11px] text-muted sm:inline">
                            {item.notebookName}
                          </span>
                          <span className="shrink-0 text-[11px] text-faint tabular-nums">
                            {formatRelativeDate(item.note.updatedAt, Date.now(), language)}
                          </span>
                        </>
                      ) : item.kind === 'notebook' ? (
                        <>
                          {item.notebook.icon ? (
                            <ItemIcon icon={item.notebook.icon} kind="notebook" size={15} className="shrink-0 text-muted" />
                          ) : (
                            <Book size={15} className="shrink-0 text-muted" />
                          )}
                          <span className="min-w-0 flex-1 truncate font-medium text-ink">{item.notebook.name}</span>
                          <span className="shrink-0 text-[11px] text-muted tabular-nums">
                            {item.count} {item.count === 1 ? t('cover.pageOne') : t('cover.pageMany')}
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="shrink-0 text-muted">{item.action.icon}</span>
                          <span className="min-w-0 flex-1 truncate font-medium text-ink">{item.action.label}</span>
                          {item.action.shortcut && (
                            <kbd className="shrink-0 border border-line bg-subtle px-1.5 py-0.5 text-[10px] text-muted">
                              {formatShortcut(item.action.shortcut)}
                            </kbd>
                          )}
                        </>
                      )}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>

        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-subtle px-4 py-2 text-[11px] text-muted">
          <div className="flex items-center gap-3">
            <span>↑↓ {t('palette.footerNavigate')}</span>
            <span>↵ {t('palette.footerOpen')}</span>
            <span>&gt; {t('palette.footerCommands')}</span>
          </div>
          <span>{formatShortcut('Mod+K')}</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
