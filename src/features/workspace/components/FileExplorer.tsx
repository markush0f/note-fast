import { memo, useDeferredValue, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import { MoreHoriz, Palette, EditPencil, Plus, Star, Trash, Book, NavArrowRight, Copy, Page } from '../../../shared/ui/icons';
import { Button, iconButtonClass, MenuItems } from '../../../shared/ui/ui';
import { filterNotes, searchExcerpt, type Note } from '../model/notes';
import type { Notebook } from '../model/workspace';
import { cachedPlainText, searchNotesFts } from '../../../infrastructure/storage/search-index';
import { useI18n } from '../../../shared/i18n';
import ItemIcon from '../icons/ItemIcon';
import type { ItemTarget } from '../icons/item-icons';

const NOTE_DRAG_TYPE = 'application/x-ntbk-note';

interface Props {
  notes: Note[];
  notebooks: Notebook[];
  selection: ItemTarget | null;
  activeNotebookId: string | null;
  query: string;
  searchNotebookId?: string;
  favorites: boolean;
  onSelect: (note: Note) => void;
  onSelectNotebook: (id: string) => void;
  onNewNote: (notebookId: string) => void;
  onNewNotebook: () => void;
  onRenameNotebook: (notebook: Notebook) => void;
  onChangeNotebookIcon: (notebook: Notebook) => void;
  onDeleteNotebook: (notebook: Notebook) => void;
  onMoveNote: (noteId: string, notebookId: string) => void;
  onRenameNote?: (noteId: string, title: string) => void;
  onDuplicateNote?: (note: Note) => void;
  onToggleFavorite?: (noteId: string) => void;
  onChangeNoteIcon?: (note: Note) => void;
  onMoveNoteDialog?: (note: Note) => void;
  onDeleteNote?: (noteId: string) => void;
}

interface ContextMenuState {
  note: Note;
  x: number;
  y: number;
}

function FileExplorer(props: Props) {
  const { t } = useI18n();
  const { notes, notebooks, selection, activeNotebookId, query, favorites } = props;
  const deferredQuery = useDeferredValue(query);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(activeNotebookId ? [activeNotebookId] : []));
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [ftsIds, setFtsIds] = useState<string[] | null>(null);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const menuRef = useRef<HTMLDivElement>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  const notebookNames = useMemo(() => new Map(notebooks.map(book => [book.id, book.name])), [notebooks]);
  const notesById = useMemo(() => new Map(notes.map(note => [note.id, note])), [notes]);
  const notesByNotebook = useMemo(() => {
    const grouped = new Map<string, Note[]>();
    for (const note of notes) {
      const list = grouped.get(note.notebookId);
      if (list) list.push(note);
      else grouped.set(note.notebookId, [note]);
    }
    return grouped;
  }, [notes]);

  const searchNotebookId = props.searchNotebookId && notebookNames.has(props.searchNotebookId) ? props.searchNotebookId : '';
  const trimmedQuery = deferredQuery.trim();
  const filtering = Boolean(trimmedQuery || favorites || searchNotebookId);

  useEffect(() => {
    if (!trimmedQuery) { setFtsIds(null); return; }
    let cancelled = false;
    void searchNotesFts(trimmedQuery).then(ids => {
      if (!cancelled) setFtsIds(ids);
    });
    return () => { cancelled = true; };
  }, [trimmedQuery]);

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => {
      setContextMenu(null);
      menuTriggerRef.current = null;
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !menuRef.current?.contains(event.target) &&
        !menuTriggerRef.current?.contains(event.target)
      ) {
        close();
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        const trigger = menuTriggerRef.current;
        close();
        trigger?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (renamingId) {
      renameInputRef.current?.focus();
      renameInputRef.current?.select();
    }
  }, [renamingId]);

  const toggleNoteMenu = (button: HTMLButtonElement, note: Note) => {
    if (contextMenu?.note.id === note.id) {
      setContextMenu(null);
      menuTriggerRef.current = null;
      return;
    }
    const rect = button.getBoundingClientRect();
    const menuWidth = 208;
    const menuHeight = 260;
    const x = Math.max(8, Math.min(rect.right - menuWidth, window.innerWidth - menuWidth - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const y = spaceBelow >= menuHeight
      ? rect.bottom + 4
      : Math.max(8, rect.top - menuHeight - 4);
    menuTriggerRef.current = button;
    setContextMenu({ note, x, y });
  };

  const commitRename = (note: Note) => {
    const trimmed = renameValue.trim();
    if (trimmed !== note.title) props.onRenameNote?.(note.id, trimmed);
    setRenamingId(null);
  };

  const results = useMemo(() => {
    if (!filtering) return [];
    if (trimmedQuery && ftsIds !== null) {
      const matched: Note[] = [];
      for (const id of ftsIds) {
        const note = notesById.get(id);
        if (!note) continue;
        if (searchNotebookId && note.notebookId !== searchNotebookId) continue;
        if (favorites && !note.favorite) continue;
        matched.push(note);
      }
      return matched;
    }
    const pool = searchNotebookId ? (notesByNotebook.get(searchNotebookId) ?? []) : notes;
    return filterNotes(pool, deferredQuery, favorites);
  }, [filtering, trimmedQuery, ftsIds, notesById, searchNotebookId, favorites, notesByNotebook, notes, deferredQuery]);

  const highlighted = (excerpt: NonNullable<ReturnType<typeof searchExcerpt>>) => (
    <>
      {excerpt.before}
      <mark className="bg-primary px-0.5 font-medium text-on-primary">{excerpt.match}</mark>
      {excerpt.after}
    </>
  );

  const resetDrag = () => { setDraggedId(null); setDropTarget(null); };

  const noteRows = (values: Note[], showNotebook = false, focusable = true) => values.map(note => {
    const title = note.title || t('common.untitled');
    const text = cachedPlainText(note);
    const body = showNotebook && trimmedQuery ? searchExcerpt(text.replace(/\s+/gu, ' '), deferredQuery) : null;
    const titleMatch = showNotebook && trimmedQuery ? searchExcerpt(title, deferredQuery) : null;
    const isSelected = selection?.kind === 'note' && selection.id === note.id;
    const isMenuTarget = contextMenu?.note.id === note.id;

    if (renamingId === note.id) {
      return (
        <li key={note.id} className="mb-0.5 px-2 py-1">
          <div className="flex items-center gap-2 border border-strong bg-surface px-1.5 py-1">
            <ItemIcon icon={note.icon} kind="note" size={13} className="shrink-0 text-muted" />
            <input
              ref={renameInputRef}
              aria-label={t('explorer.newPageTitleAria')}
              maxLength={200}
              value={renameValue}
              onChange={event => setRenameValue(event.target.value)}
              onBlur={() => commitRename(note)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  commitRename(note);
                } else if (event.key === 'Escape') {
                  event.preventDefault();
                  setRenamingId(null);
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none"
            />
          </div>
        </li>
      );
    }

    return (
      <li key={note.id} className="[content-visibility:auto] [contain-intrinsic-size:auto_32px]">
        <div
          className={`group/note mb-0.5 flex ${showNotebook ? 'items-start' : 'items-center'} transition-colors ${
            isSelected || isMenuTarget
              ? 'bg-selection/45 text-ink'
              : 'text-secondary hover:bg-hover/60 hover:text-ink'
          } ${draggedId === note.id ? 'opacity-40' : ''}`}
        >
          <button
            type="button"
            tabIndex={focusable ? 0 : -1}
            data-search-result={showNotebook || undefined}
            draggable
            aria-label={t('explorer.openPageAria', { title })}
            aria-current={isSelected ? 'true' : undefined}
            title={`${title}\n${text || t('explorer.emptyPage')}`}
            onClick={() => props.onSelect(note)}
            onDragStart={event => {
              event.dataTransfer.setData(NOTE_DRAG_TYPE, note.id);
              event.dataTransfer.effectAllowed = 'move';
              setDraggedId(note.id);
              setAnnouncement(t('explorer.dragHint'));
            }}
            onDragEnd={resetDrag}
            className="min-w-0 flex-1 cursor-grab py-1.5 pl-2.5 pr-1 text-left active:cursor-grabbing focus-visible:outline-2 focus-visible:outline-strong"
          >
            <span className="flex items-center gap-2 text-xs leading-5">
              <ItemIcon icon={note.icon} kind="note" size={13} className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 truncate">{titleMatch ? highlighted(titleMatch) : title}</span>
              {note.favorite && <Star size={11} className="shrink-0 text-muted" fill="currentColor" />}
            </span>
            {showNotebook && (
              <span className="block truncate pl-5 text-[10px] leading-4 text-muted">
                {notebookNames.get(note.notebookId) ?? t('common.notebook')}
              </span>
            )}
            {body && (
              <span className="mt-0.5 block pl-5 text-xs leading-snug text-secondary">
                {highlighted(body)}
              </span>
            )}
          </button>
          <button
            type="button"
            tabIndex={focusable ? 0 : -1}
            aria-label={t('explorer.actionsFor', { title })}
            aria-haspopup="menu"
            aria-expanded={isMenuTarget}
            onClick={event => {
              event.stopPropagation();
              toggleNoteMenu(event.currentTarget, note);
            }}
            className={`${iconButtonClass} size-6! mr-0.5 shrink-0 transition-opacity ${showNotebook ? 'mt-1' : ''} ${
              isMenuTarget
                ? 'opacity-100 bg-hover text-ink'
                : 'opacity-0 focus-visible:opacity-100 group-hover/note:opacity-100 max-[650px]:opacity-100 [@media(hover:none)]:opacity-100'
            }`}
          >
            <MoreHoriz size={15} />
          </button>
        </div>
      </li>
    );
  });

  const destinations = (notebookId: string) => ({
    onDragOver: (event: DragEvent<HTMLElement>) => {
      const note = draggedId ? notesById.get(draggedId) : undefined;
      if (!note || note.notebookId === notebookId || !event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) {
        event.dataTransfer.dropEffect = 'none';
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = 'move';
      setDropTarget(notebookId);
    },
    onDragLeave: (event: DragEvent<HTMLElement>) => {
      if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
        setDropTarget(current => current === notebookId ? null : current);
      }
    },
    onDrop: (event: DragEvent<HTMLElement>) => {
      const note = draggedId ? notesById.get(draggedId) : undefined;
      if (!note || note.notebookId === notebookId || !event.dataTransfer.types.includes(NOTE_DRAG_TYPE)) return;
      event.preventDefault();
      event.stopPropagation();
      const id = event.dataTransfer.getData(NOTE_DRAG_TYPE);
      if (id === draggedId) {
        props.onMoveNote(id, notebookId);
        setAnnouncement(t('explorer.movedAnnouncement', { notebook: notebookNames.get(notebookId) ?? '' }));
      }
      resetDrag();
    },
  });

  return (
    <div
      className="min-h-0 flex-1 overflow-auto px-2.5 pb-4 [scrollbar-width:thin]"
      onScroll={() => { if (contextMenu) setContextMenu(null); }}
    >
      <p role="status" className="sr-only">{announcement}</p>
      {filtering ? (
        <div>
          <ul className="list-none" aria-label={t('explorer.results')}>{noteRows(results, true)}</ul>
          {!results.length && (
            <p role="status" className="px-3 py-9 text-center text-xs text-muted">
              {query || searchNotebookId ? t('explorer.noResults') : t('explorer.noFavorites')}
            </p>
          )}
        </div>
      ) : (
        <ul className="list-none pt-1">
          {notebooks.map(book => {
            const pages = filterNotes(notesByNotebook.get(book.id) ?? [], '', false);
            const isExpanded = expanded.has(book.id);
            const current = selection?.kind === 'notebook' && selection.id === book.id;

            return (
              <li key={book.id}>
                <div
                  {...destinations(book.id)}
                  data-drop-target={dropTarget === book.id ? 'true' : undefined}
                  className={`group/book mb-0.5 flex items-center ${
                    dropTarget === book.id
                      ? 'bg-selection/70'
                      : current
                        ? 'bg-selection/45 text-ink'
                        : 'hover:bg-hover/60'
                  }`}
                >
                  <button
                    type="button"
                    className="flex size-6 shrink-0 cursor-pointer items-center justify-center text-muted transition-colors duration-120 hover:text-ink"
                    aria-label={isExpanded ? t('explorer.collapseAria', { name: book.name }) : t('explorer.expandAria', { name: book.name })}
                    aria-expanded={isExpanded}
                    onClick={() => setExpanded(previous => {
                      const next = new Set(previous);
                      if (next.has(book.id)) next.delete(book.id);
                      else next.add(book.id);
                      return next;
                    })}
                  >
                    <NavArrowRight
                      size={13}
                      className={`transition-transform duration-150 ease-out ${isExpanded ? 'rotate-90' : 'rotate-0'}`}
                    />
                  </button>
                  <button
                    type="button"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 py-1.5 pr-1 text-left text-xs font-medium text-secondary hover:text-ink aria-[current=true]:text-ink"
                    aria-label={t('explorer.openNotebookAria', { name: book.name })}
                    aria-current={current ? 'true' : undefined}
                    onClick={() => {
                      props.onSelectNotebook(book.id);
                      setExpanded(previous => new Set([...previous, book.id]));
                    }}
                  >
                    {book.icon ? (
                      <ItemIcon icon={book.icon} kind="notebook" size={14} className="shrink-0 text-muted" />
                    ) : (
                      <Book size={14} className="shrink-0 text-muted" />
                    )}
                    <span className="min-w-0 flex-1 truncate">{book.name}</span>
                    <span className="shrink-0 text-[10px] text-faint tabular-nums">{pages.length}</span>
                  </button>
                  <details className="relative shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover/book:opacity-100 open:opacity-100">
                    <summary
                      className={`${iconButtonClass} size-6! list-none [&::-webkit-details-marker]:hidden`}
                      aria-label={t('explorer.notebookOptionsAria', { name: book.name })}
                    >
                      <MoreHoriz size={15} />
                    </summary>
                    <MenuItems>
                      <Button variant="menu" onClick={() => props.onNewNote(book.id)}>
                        <Plus size={15} />{t('app.newPage')}
                      </Button>
                      <Button variant="menu" onClick={() => props.onRenameNotebook(book)}>
                        <EditPencil size={15} />{t('app.renameNotebook')}
                      </Button>
                      <Button variant="menu" onClick={() => props.onChangeNotebookIcon(book)}>
                        <Palette size={15} />{t('note.changeIcon')}
                      </Button>
                      <Button variant="menuDanger" onClick={() => props.onDeleteNotebook(book)}>
                        <Trash size={15} />{t('notebook.deleteAction')}
                      </Button>
                    </MenuItems>
                  </details>
                </div>
                <div className="tree-collapse" data-open={isExpanded ? 'true' : 'false'} aria-hidden={!isExpanded}>
                  <div>
                    <ul className="ml-3 list-none border-l border-line pl-1.5">
                      {noteRows(pages, false, isExpanded)}
                      <li>
                        <button
                          type="button"
                          tabIndex={isExpanded ? 0 : -1}
                          className="flex items-center gap-1.5 px-2.5 py-1 text-[11px] text-faint transition-colors duration-120 hover:text-ink"
                          onClick={() => props.onNewNote(book.id)}
                        >
                          <Plus size={12} />{t('app.newPage')}
                        </button>
                      </li>
                    </ul>
                  </div>
                </div>
              </li>
            );
          })}
          {!notebooks.length && (
            <li className="px-3 py-8 text-center text-xs text-muted">{t('explorer.emptyNotebooks')}</li>
          )}
        </ul>
      )}
      {filtering && draggedId !== null && (
        <div className="mt-3" aria-label={t('explorer.dropNotebooks')}>
          <p className="px-2 pb-1 text-[10px] text-muted">{t('explorer.moveToAnother')}</p>
          {notebooks.map(book => (
            <button
              key={book.id}
              {...destinations(book.id)}
              type="button"
              className="flex w-full cursor-pointer items-center gap-2 px-2 py-2 text-left text-xs hover:bg-hover"
              onClick={() => { props.onMoveNote(draggedId, book.id); resetDrag(); }}
            >
              <Book size={15} />
              {book.name}
            </button>
          ))}
        </div>
      )}

      {contextMenu && typeof document !== 'undefined' && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={t('explorer.actionsFor', { title: contextMenu.note.title || t('common.untitled') })}
          style={{ left: `${contextMenu.x}px`, top: `${contextMenu.y}px` }}
          className="motion-menu fixed z-50 w-52 border border-strong bg-surface p-1 text-ink shadow-xl shadow-black/40"
        >
          <Button
            variant="menu"
            role="menuitem"
            className="py-1.5!"
            onClick={() => {
              const target = contextMenu.note;
              setContextMenu(null);
              props.onSelect(target);
            }}
          >
            <Page size={14} />{t('explorer.openPage')}
          </Button>
          {props.onRenameNote && (
            <Button
              variant="menu"
              role="menuitem"
              className="py-1.5!"
              onClick={() => {
                const target = contextMenu.note;
                setContextMenu(null);
                setRenamingId(target.id);
                setRenameValue(target.title);
              }}
            >
              <EditPencil size={14} />{t('explorer.rename')}
            </Button>
          )}
          {props.onDuplicateNote && (
            <Button
              variant="menu"
              role="menuitem"
              className="py-1.5!"
              onClick={() => {
                const target = contextMenu.note;
                setContextMenu(null);
                props.onDuplicateNote?.(target);
              }}
            >
              <Copy size={14} />{t('explorer.duplicate')}
            </Button>
          )}
          {props.onToggleFavorite && (
            <Button
              variant="menu"
              role="menuitem"
              className="py-1.5!"
              onClick={() => {
                const id = contextMenu.note.id;
                setContextMenu(null);
                props.onToggleFavorite?.(id);
              }}
            >
              <Star size={14} fill={contextMenu.note.favorite ? 'currentColor' : 'none'} />
              {contextMenu.note.favorite ? t('note.removeFavorite') : t('note.addFavorite')}
            </Button>
          )}
          {props.onChangeNoteIcon && (
            <Button
              variant="menu"
              role="menuitem"
              className="py-1.5!"
              onClick={() => {
                const target = contextMenu.note;
                setContextMenu(null);
                props.onChangeNoteIcon?.(target);
              }}
            >
              <Palette size={14} />{t('note.changeIcon')}
            </Button>
          )}
          {props.onMoveNoteDialog && notebooks.length > 1 && (
            <Button
              variant="menu"
              role="menuitem"
              className="py-1.5!"
              onClick={() => {
                const target = contextMenu.note;
                setContextMenu(null);
                props.onMoveNoteDialog?.(target);
              }}
            >
              <Book size={14} />{t('note.moveTo')}
            </Button>
          )}
          {props.onDeleteNote && (
            <>
              <div className="my-1 h-px bg-line" role="separator" />
              <Button
                variant="menuDanger"
                role="menuitem"
                className="py-1.5!"
                onClick={() => {
                  const id = contextMenu.note.id;
                  setContextMenu(null);
                  props.onDeleteNote?.(id);
                }}
              >
                <Trash size={14} />{t('common.delete')}
              </Button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  );
}

export default memo(FileExplorer);
