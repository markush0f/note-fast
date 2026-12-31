import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeft,
  ChatBubble,
  SidebarCollapse,
  SidebarExpand,
  Check,
  WarningCircle,
  Download,
  MoreHoriz,
  Refresh,
  Book,
  Palette,
  Plus,
  Search,
  Star,
  Trash,
  Xmark,
  Settings,
  SunLight,
  HalfMoon,
} from "../shared/ui/icons";
import { formatShortcut } from "../shared/lib/shortcuts";
import { Button, iconButtonClass, MenuItems } from "../shared/ui/ui";
import { createNote, type Note } from "../features/workspace/model/notes";
import { cachedMarkdown } from "../features/workspace/export/note-markdown";
import type { PageContext, PageProposal } from "../features/assistant/api/ai";
import { checkBlockContentSize, type BlockData, type BlockKind } from '../features/editor/blocks/note-blocks';
import {
  blockDataToChart,
  blockDataToSpreadsheet,
  buildAssetLookup,
  type NoteBlock,
} from '../features/workspace/model/blocks';
import { clearAuthToken, currentUser, signOut } from "../infrastructure/api/cloud";
import { OfflineNotebook, cachedUser, rememberUser, forgetUser, hasPendingSignout, finishSignout, type OfflineUser, type SyncStatus } from '../infrastructure/sync/offline-sync';
import { setAttachmentAccount } from '../infrastructure/storage/attachments';
import AuthScreen from "../features/auth/components/AuthScreen";
import { isTauri } from "@tauri-apps/api/core";
import {
  createNotebook,
  DEFAULT_NOTEBOOK_ID,
  DEFAULT_NOTEBOOK_NAME,
  deleteForever,
  emptyTrash,
  moveNote,
  purgeTrash,
  restoreNotebook,
  restoreNote,
  setItemIcon,
  trashNotebook,
  trashNote,
  type Notebook,
  type Workspace,
} from "../features/workspace/model/workspace";
import FileExplorer from "../features/workspace/components/FileExplorer";
import Dialog from "../shared/ui/Dialog";
import Tooltip from "../shared/ui/Tooltip";
import EditorErrorBoundary from "../features/editor/components/EditorErrorBoundary";
import { downloadWorkspace } from "../features/workspace/export/backup";
import { applyTheme, getInitialTheme } from "../shared/theme/theme";
import {
  I18nProvider,
  applyLanguage,
  createTranslator,
  getInitialLanguage,
  type Language,
} from "../shared/i18n";
import type { ItemTarget } from "../features/workspace/icons/item-icons";
import { DEFAULT_TOOLBAR_POSITION } from "../features/editor/toolbar/editor-layout";
import UpdateLayout from './UpdateLayout';
import { DEFAULT_EDITOR_SPACING } from '../features/editor/formatting/editor-spacing';
import NoteEditor from "../features/editor/components/NoteEditor";
import NotebookCover from '../features/workspace/components/NotebookCover';

const NoteHistoryDialog = lazy(() => import('../features/workspace/components/NoteHistoryDialog'));
const SettingsDialog = lazy(() => import("../features/settings/components/SettingsDialog"));
const TrashDialog = lazy(() => import("../features/workspace/components/TrashDialog"));
const ChatPanel = lazy(() => import("../features/assistant/components/ChatPanel"));
const IconPicker = lazy(() => import("../features/workspace/icons/IconPicker"));
const CommandPalette = lazy(() => import("../features/workspace/components/CommandPalette"));

export default function App() {
  const notebookRef = useRef<OfflineNotebook | null>(null);
  const [workspace, setWorkspaceState] = useState<Workspace>({
    version: 5,
    notes: [],
    notebooks: [],
    blocks: [],
    spreadsheets: [],
    charts: [],
  });
  const assetLookup = useMemo(
    () => buildAssetLookup(workspace),
    [workspace.spreadsheets, workspace.charts],
  );
  const setWorkspace = (action: Workspace | ((previous: Workspace) => Workspace)) => {
    if (notebookRef.current) notebookRef.current.update(action);
    else setWorkspaceState(action);
  };
  const notes = useMemo(() => workspace.notes.filter((note) => !note.deletedAt), [workspace.notes]);
  const notebooks = useMemo(() => workspace.notebooks.filter((notebook) => !notebook.deletedAt), [workspace.notebooks]);
  const trashedNotes = useMemo(() => workspace.notes.filter((note) => note.deletedAt), [workspace.notes]);
  const trashedNotebooks = useMemo(() => workspace.notebooks.filter((notebook) => notebook.deletedAt), [workspace.notebooks]);
  const [chatGPTResult] = useState(() => new URLSearchParams(location.search).get('chatgpt'));
  const [settingsOpen, setSettingsOpen] = useState(Boolean(chatGPTResult));
  const [chatgptVersion, setChatgptVersion] = useState(0);
  useEffect(() => {
    if (!chatGPTResult) return;
    const url = new URL(location.href);
    url.searchParams.delete('chatgpt');
    history.replaceState(history.state, '', url);
  }, [chatGPTResult]);
  const [trashOpen, setTrashOpen] = useState(false);
  const [historyId, setHistoryId] = useState<string | null>(null);
  const [initialTheme] = useState(getInitialTheme);
  const [preferredLanguage, setPreferredLanguage] = useState<Language>(getInitialLanguage);
  const theme = workspace.theme ?? initialTheme;
  const editorSpacing = workspace.editorSpacing ?? DEFAULT_EDITOR_SPACING;
  const [activeNotebookId, setActiveNotebookId] = useState<string | null>(null);
  const [explorerSelection, setExplorerSelection] = useState<ItemTarget | null>(
    null,
  );
  const [notebookDialog, setNotebookDialog] = useState<{ id?: string; name: string } | null>(null);
  const [notebookError, setNotebookError] = useState('');
  const [iconTarget, setIconTarget] = useState<ItemTarget | null>(null);
  const [deleteNotebookId, setDeleteNotebookId] = useState<string | null>(null);
  const [moveId, setMoveId] = useState<string | null>(null);
  const [moveNotebookId, setMoveNotebookId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const language = loaded ? (workspace.language ?? preferredLanguage) : preferredLanguage;
  const t = useMemo(() => createTranslator(language), [language]);
  const changeLanguage = useCallback((next: Language) => {
    setPreferredLanguage(next);
    applyLanguage(next);
    if (loaded) {
      setWorkspace((previous) => ({ ...previous, language: next }));
    }
  }, [loaded]);
  const desktop = isTauri();
  const [resetToken] = useState(() => isTauri() ? null : new URLSearchParams(location.hash.slice(1)).get('reset'));
  useEffect(() => {
    if (resetToken) history.replaceState(history.state, '', location.pathname + location.search);
  }, [resetToken]);
  const [authState, setAuthState] = useState<"checking" | "signed-out" | "signed-in">("checking");
  const [userEmail, setUserEmail] = useState('');
  const [user, setUser] = useState<OfflineUser | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saveStatus, setSaveStatus] = useState<SyncStatus>('saved');
  const [syncMessage, setSyncMessage] = useState('');
  const [query, setQuery] = useState("");
  const [searchNotebookId, setSearchNotebookId] = useState('');
  const searchNotebook = notebooks.find(book => book.id === searchNotebookId);
  const [favorites, setFavorites] = useState(false);
  const [mobileEditor, setMobileEditor] = useState(false);
  const [sidebarVisible, setSidebarVisible] = useState(true);
  const [chatOpen, setChatOpen] = useState(false);
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const actionsRef = useRef<HTMLDetailsElement>(null);
  const actionsButtonRef = useRef<HTMLElement>(null);
  const selected = notes.find((note) => note.id === selectedId);
  const selectedBlocks = useMemo(
    () => (selectedId ? (workspace.blocks ?? []).filter((block) => block.noteId === selectedId) : undefined),
    [workspace.blocks, selectedId],
  );
  const applyAssistantProposal = (proposal: PageProposal, source: PageContext): boolean => {
    const current = notes.find(note => note.id === source.id);
    if (!current || selectedId !== source.id || current.content !== source.sourceContent) return false;
    const html = proposal.content.split(/\n{2,}/).map(paragraph => `<p>${paragraph.split('\n').map(line => line.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#39;')).join('<br>')}</p>`).join('');
    const content = proposal.action === 'replace' ? html : `${current.content}${html}`;
    setWorkspace((previous) => ({
      ...previous,
      notes: previous.notes.map((note) =>
        note.id === current.id
          ? { ...note, content, updatedAt: new Date().toISOString() }
          : note,
      ),
      ...(previous.blocks ? { blocks: previous.blocks.filter((b) => b.noteId !== current.id) } : {}),
    }));
    return true;
  };
  const iconItem =
    iconTarget?.kind === "note"
      ? notes.find((note) => note.id === iconTarget.id)
      : notebooks.find((book) => book.id === iconTarget?.id);

  const openNotebookDialog = (notebook?: Notebook) => {
    setNotebookError('');
    setNotebookDialog({ id: notebook?.id, name: notebook?.name ?? '' });
  };
  const saveNotebook = () => {
    if (!notebookDialog) return;
    const name = notebookDialog.name.trim();
    if (!name) { setNotebookError(t('notebook.errorEmpty')); return; }
    if (notebooks.some(book => book.id !== notebookDialog.id && book.name.toLocaleLowerCase(language) === name.toLocaleLowerCase(language))) { setNotebookError(t('notebook.errorDuplicate')); return; }
    const book = notebookDialog.id ? { ...notebooks.find(item => item.id === notebookDialog.id)!, name } : createNotebook(name);
    setWorkspace(previous => ({ ...previous, notebooks: notebookDialog.id ? previous.notebooks.map(item => item.id === book.id ? book : item) : [...previous.notebooks, book] }));
    setActiveNotebookId(book.id);
    setExplorerSelection({ kind: 'notebook', id: book.id });
    setFavorites(false); setQuery(''); setSelectedId(null); setNotebookDialog(null);
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        if (await hasPendingSignout()) {
          if (navigator.onLine) { await signOut(); await finishSignout(); }
          if (!cancelled) setAuthState('signed-out');
          return;
        }
        const account = await currentUser();
        await rememberUser(account);
        if (!cancelled) { setUser(account); setUserEmail(account.email); setAuthState('signed-in'); }
      } catch (error) {
        const account = error instanceof Error && error.message === 'unauthorized' ? undefined : await cachedUser();
        if (!cancelled) {
          if (account) { setUser(account); setUserEmail(account.email); setAuthState('signed-in'); }
          else setAuthState('signed-out');
        }
      }
    })().catch(() => { if (!cancelled) setAuthState('signed-out'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (authState !== 'signed-in' || !user) return;
    let cancelled = false;
    let notebook: OfflineNotebook | undefined;
    const timer = setTimeout(() => {
      void (async () => {
        setLoadError('');
        notebook = await OfflineNotebook.open(user, async () => ({
          version: 5, notes: [createNote(DEFAULT_NOTEBOOK_ID)], notebooks: [{ id: DEFAULT_NOTEBOOK_ID, name: DEFAULT_NOTEBOOK_NAME, description: '' }], blocks: [], spreadsheets: [], charts: [],
        }), value => { if (!cancelled) setWorkspaceState(value); }, (status, message) => {
          if (!cancelled) { setSaveStatus(status); setSyncMessage(message ?? ''); }
        });
        if (cancelled) { notebook.stop(); return; }
        notebookRef.current = notebook;
        setAttachmentAccount(user.id);
        const initial = purgeTrash(notebook.workspace);
        setWorkspaceState(initial);
        setSelectedId(null);
        setExplorerSelection(null);
        setActiveNotebookId(initial.notebooks.find(book => !book.deletedAt)?.id ?? null);
        setLoaded(true);
        notebook.update(initial);
      })().catch((error: unknown) => {
        if (!cancelled) setLoadError(error instanceof Error ? error.message : t('app.loadErrorDefault'));
      });
    }, 0);
    return () => { cancelled = true; clearTimeout(timer); notebook?.stop(); notebookRef.current = null; setAttachmentAccount(null); };
  }, [authState, user]);

  useEffect(() => {
    if (!loaded) return;
    const sync = () => { void notebookRef.current?.sync(); };
    const offline = () => setSaveStatus(previous => previous === 'saving' || previous === 'error' ? previous : 'offline');
    const warn = (event: BeforeUnloadEvent) => {
      if (notebookRef.current?.localWritesPending) { event.preventDefault(); event.returnValue = ''; }
    };
    window.addEventListener('online', sync);
    window.addEventListener('offline', offline);
    window.addEventListener('beforeunload', warn);
    const timer = setInterval(sync, 30_000);
    return () => { clearInterval(timer); window.removeEventListener('online', sync); window.removeEventListener('offline', offline); window.removeEventListener('beforeunload', warn); };
  }, [loaded]);

  useEffect(() => {
    if (loaded) applyTheme(theme);
  }, [loaded, theme]);

  useEffect(() => {
    applyLanguage(language);
  }, [language]);

  const addNote = useCallback(
    (notebookId: string = activeNotebookId ?? notebooks[0]?.id ?? DEFAULT_NOTEBOOK_ID) => {
      if (!loaded) return;
      const note = createNote(notebookId);
      setWorkspace((previous) => ({
        ...previous,
        notes: [note, ...previous.notes],
      }));
      setActiveNotebookId(notebookId);
      setSelectedId(note.id);
      setExplorerSelection({ kind: "note", id: note.id });
      setFavorites(false);
      setQuery("");
      setMobileEditor(true);
    },
    [loaded, activeNotebookId, notebooks],
  );

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const key = event.key.toLowerCase();
      if (!event.shiftKey && !event.altKey && key === "k") {
        if (!commandPaletteOpen && document.querySelector('[role="dialog"][aria-modal="true"], [data-app-content][inert]')) return;
        event.preventDefault();
        setCommandPaletteOpen(open => !open);
        return;
      }
      if (document.querySelector('[role="dialog"][aria-modal="true"], [data-app-content][inert]')) return;
      if (event.altKey && !event.shiftKey) {
        if (key === "n") {
          event.preventDefault();
          addNote();
        } else if (key === "b") {
          event.preventDefault();
          openNotebookDialog();
        } else if (key === "f") {
          event.preventDefault();
          setFavorites(value => !value);
        } else if (key === "t") {
          event.preventDefault();
          setTrashOpen(true);
        } else if (key === "l") {
          event.preventDefault();
          setWorkspace(previous => ({ ...previous, theme: (previous.theme ?? initialTheme) === "dark" ? "light" : "dark" }));
        } else if (key === "e") {
          event.preventDefault();
          downloadWorkspace(workspace);
        } else if (selected) {
          if (key === "o" && actionsRef.current) {
            event.preventDefault();
            actionsRef.current.open = !actionsRef.current.open;
          } else if (key === "s") {
            event.preventDefault();
            updateNote(selected.id, { favorite: !selected.favorite });
          } else if (key === "v") {
            event.preventDefault();
            setMoveId(selected.id);
            setMoveNotebookId(selected.notebookId);
          } else if (key === "h") {
            event.preventDefault();
            setHistoryId(selected.id);
          } else if (key === "x") {
            event.preventDefault();
            void exportNote();
          } else if (key === "d") {
            event.preventDefault();
            const { title, content } = selected;
            void import('../features/workspace/export/print-note')
              .then(({ printNote }) => printNote(title, content, assetLookup))
              .catch((error: unknown) => {
                window.alert(error instanceof Error ? error.message : t('note.exportPdfError'));
              });
          } else if (event.key === "Backspace" || event.key === "Delete") {
            event.preventDefault();
            setDeleteId(selected.id);
          }
        }
      } else if (event.shiftKey && !event.altKey && key === "f") {
        event.preventDefault();
        setMobileEditor(false);
        setSidebarVisible(true);
        requestAnimationFrame(() => searchRef.current?.focus());
      } else if (!event.altKey && !event.shiftKey && event.key === "\\") {
        event.preventDefault();
        setSidebarVisible(visible => !visible);
      } else if (!event.altKey && !event.shiftKey && key === "j") {
        event.preventDefault();
        setChatOpen(open => !open);
      } else if (!event.altKey && !event.shiftKey && event.key === ",") {
        event.preventDefault();
        setSettingsOpen(open => !open);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [addNote, commandPaletteOpen, initialTheme, selected, workspace]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !actionsRef.current?.contains(event.target)
      ) {
        if (actionsRef.current) actionsRef.current.open = false;
      }
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);

  const closeActions = () => {
    if (actionsRef.current) actionsRef.current.open = false;
    actionsButtonRef.current?.focus();
  };

  const updateNote = (
    id: string,
    changes: Partial<Pick<Note, "title" | "content" | "favorite">>,
  ) => {
    setWorkspace((previous) => ({
      ...previous,
      notes: previous.notes.map((note) =>
        note.id === id
          ? { ...note, ...changes, updatedAt: new Date().toISOString() }
          : note,
      ),
    }));
  };

  const updateNoteBlocks = (
    id: string,
    noteBlocks: NoteBlock[],
    cleanHtml: string,
  ) => {
    const now = new Date().toISOString();
    const sheetRefs = new Set(
      noteBlocks
        .filter((b) => b.blockType === "spreadsheet")
        .map((b) => String(b.props.refId ?? b.id)),
    );
    const chartRefs = new Set(
      noteBlocks
        .filter((b) => b.blockType === "chart")
        .map((b) => String(b.props.refId ?? b.id)),
    );
    setWorkspace((previous) => {
      const otherBlocks = (previous.blocks ?? []).filter((b) => b.noteId !== id);
      const spreadsheets = (previous.spreadsheets ?? []).filter(
        (s) => s.noteId !== id || sheetRefs.has(s.id),
      );
      const charts = (previous.charts ?? []).filter(
        (c) => c.noteId !== id || chartRefs.has(c.id),
      );
      return {
        ...previous,
        version: 5,
        notes: previous.notes.map((note) =>
          note.id === id ? { ...note, content: cleanHtml, updatedAt: now } : note,
        ),
        blocks: [...otherBlocks, ...noteBlocks],
        spreadsheets,
        charts,
      };
    });
  };

  const saveBlockAsset = (
    noteId: string,
    kind: BlockKind,
    assetId: string,
    data: BlockData,
  ) => {
    const now = new Date().toISOString();
    setWorkspace((previous) => {
      if (kind === "spreadsheet" && !("series" in data)) {
        const list = previous.spreadsheets ?? [];
        const existing = list.find((s) => s.id === assetId);
        const record = blockDataToSpreadsheet(assetId, noteId, data, now, existing?.createdAt);
        const spreadsheets = existing
          ? list.map((s) => (s.id === assetId ? record : s))
          : [...list, record];
        const blocks = (previous.blocks ?? []).map((b) =>
          b.noteId === noteId && b.blockType === "spreadsheet" && b.props.refId === assetId
            ? { ...b, plainText: data.title }
            : b,
        );
        return { ...previous, version: 5, spreadsheets, blocks };
      }
      if (kind === "chart" && "series" in data) {
        const list = previous.charts ?? [];
        const existing = list.find((c) => c.id === assetId);
        const record = blockDataToChart(assetId, noteId, data, now, existing?.createdAt);
        const charts = existing
          ? list.map((c) => (c.id === assetId ? record : c))
          : [...list, record];
        const blocks = (previous.blocks ?? []).map((b) =>
          b.noteId === noteId && b.blockType === "chart" && b.props.refId === assetId
            ? { ...b, plainText: data.title }
            : b,
        );
        return { ...previous, version: 5, charts, blocks };
      }
      return previous;
    });
  };

  const relocateNote = (noteId: string, notebookId: string) => {
    setWorkspace(previous => moveNote(previous, noteId, notebookId));
    if (noteId === selectedId) setActiveNotebookId(notebookId);
  };

  const duplicateNote = (source: Note) => {
    const copy: Note = {
      ...createNote(source.notebookId),
      title: source.title ? `${source.title} ${t('common.copySuffix')}` : `${t('common.untitled')} ${t('common.copySuffix')}`,
      content: source.content,
      ...(source.icon ? { icon: source.icon } : {}),
    };
    setWorkspace(previous => {
      const sheetIdMap = new Map<string, string>();
      const chartIdMap = new Map<string, string>();
      const clonedSheets = (previous.spreadsheets ?? [])
        .filter(s => s.noteId === source.id)
        .map(s => {
          const nextId = crypto.randomUUID();
          sheetIdMap.set(s.id, nextId);
          return { ...s, id: nextId, noteId: copy.id, createdAt: copy.createdAt, updatedAt: copy.updatedAt };
        });
      const clonedCharts = (previous.charts ?? [])
        .filter(c => c.noteId === source.id)
        .map(c => {
          const nextId = crypto.randomUUID();
          chartIdMap.set(c.id, nextId);
          return { ...c, id: nextId, noteId: copy.id, createdAt: copy.createdAt, updatedAt: copy.updatedAt };
        });
      const clonedBlocks = (previous.blocks ?? [])
        .filter(b => b.noteId === source.id)
        .map(b => {
          const refId = typeof b.props.refId === 'string' ? b.props.refId : undefined;
          const nextRef = b.blockType === 'spreadsheet' && refId
            ? sheetIdMap.get(refId) ?? refId
            : b.blockType === 'chart' && refId
              ? chartIdMap.get(refId) ?? refId
              : undefined;
          return {
            ...b,
            id: crypto.randomUUID(),
            noteId: copy.id,
            ...(nextRef ? { props: { ...b.props, refId: nextRef } } : {}),
          };
        });
      let content = copy.content;
      for (const [oldId, nextId] of [...sheetIdMap, ...chartIdMap]) {
        content = content.split(oldId).join(nextId);
      }
      return {
        ...previous,
        notes: [{ ...copy, content }, ...previous.notes],
        ...(previous.blocks ? { blocks: [...previous.blocks, ...clonedBlocks] } : {}),
        ...(previous.spreadsheets || clonedSheets.length ? { spreadsheets: [...(previous.spreadsheets ?? []), ...clonedSheets] } : {}),
        ...(previous.charts || clonedCharts.length ? { charts: [...(previous.charts ?? []), ...clonedCharts] } : {}),
      };
    });
    setSelectedId(copy.id);
    setActiveNotebookId(copy.notebookId);
    setExplorerSelection({ kind: 'note', id: copy.id });
    setMobileEditor(true);
  };

  const removeItem = () => {
    const next = deleteNotebookId ? trashNotebook(workspace, deleteNotebookId) : trashNote(workspace, deleteId ?? '');
    const visible = next.notes.filter(note => !note.deletedAt);
    const visibleNotebooks = next.notebooks.filter(book => !book.deletedAt);
    setWorkspace(next);
    if (!visible.some(note => note.id === selectedId)) { setSelectedId(null); setMobileEditor(false); }
    if (!visibleNotebooks.some(book => book.id === activeNotebookId)) setActiveNotebookId(visibleNotebooks[0]?.id ?? null);
    if (explorerSelection && !(explorerSelection.kind === 'note' ? visible : visibleNotebooks).some(item => item.id === explorerSelection.id)) {
      setExplorerSelection(null);
      setSelectedId(null);
    }
    setDeleteId(null);
    setDeleteNotebookId(null);
  };

  const exportNote = async () => {
    if (!selected) return;
    const title = selected.title || t("common.untitled");
    const escape = (text: string) =>
      text.replace(
        /[&<>"']/g,
        (char) =>
          ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
          })[char]!,
      );
    let content: string;
    try {
      const { exportNoteHTML } = await import('../features/workspace/export/block-export');
      content = await exportNoteHTML(selected.content, assetLookup);
    }
    catch (error) { window.alert(error instanceof Error ? error.message : t('note.exportError')); return; }
    const blob = new Blob(
      [
        `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>${escape(title)}</title><body><h1>${escape(title)}</h1>${content}</body></html>`,
      ],
      { type: "text/html;charset=utf-8" },
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${title.replace(/[^\p{L}\p{N}\s_-]/gu, "").slice(0, 80) || "nota"}.html`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const withUpdates = (content: React.ReactNode) => (
    <I18nProvider language={language} onLanguageChange={changeLanguage}>
      <UpdateLayout beforeApply={async () => { await notebookRef.current?.flush(); }}>
        {content}
      </UpdateLayout>
    </I18nProvider>
  );

  if (resetToken) return withUpdates(<AuthScreen resetToken={resetToken} onResetClosed={() => location.reload()} onAuthenticated={() => {}} />);
  if (authState === "checking")
    return withUpdates(<main className="grid min-h-full place-items-center text-muted" role="status">{t("auth.checkingSession")}</main>);
  if (authState === "signed-out")
    return withUpdates(<AuthScreen onAuthenticated={() => {
      void currentUser().then(async (account) => {
        await rememberUser(account);
        setUser(account); setUserEmail(account.email); setLoaded(false); setAuthState('signed-in');
      }).catch(() => window.alert(t('auth.sessionError')));
    }} />);

  if (loadError)
    return withUpdates(
      <main className="flex min-h-full flex-col items-center justify-center gap-4 p-6 text-center text-muted">
        <WarningCircle size={24} />
        <h1 className="text-lg text-ink">{t("app.loadErrorTitle")}</h1>
        <p className="max-w-100 text-[13px]">
          {loadError} {t("app.loadErrorHint")}
        </p>
        <Button variant="primary" onClick={() => window.location.reload()}>
          {t("common.retry")}
        </Button>
      </main>
    );
  if (!loaded)
    return withUpdates(
      <main
        className="grid min-h-full place-items-center text-muted"
        role="status"
        aria-label={t("app.openingNotebook")}
      >
        <Refresh className="animate-spin motion-reduce:animate-none" />
      </main>
    );

  return withUpdates(
    <div className={`app-shell h-full overflow-hidden ${sidebarVisible ? "sidebar-expanded" : "sidebar-collapsed"} ${chatOpen ? "chat-open" : ""}`}>
      <aside
        className={`app-sidebar ${mobileEditor ? "hidden min-[651px]:flex" : "flex"} min-h-0 border-line bg-sidebar min-[651px]:border-r`}
        aria-label={t("common.notebook")}
        aria-hidden={!sidebarVisible && undefined}
        onKeyDown={event => {
          if (event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          const input = searchRef.current;
          const rows = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-search-result]')];
          const index = rows.findIndex(row => row === event.target);
          if (event.target !== input && index < 0) return;
          if (event.key === 'Enter' && event.target === input && rows.length) {
            event.preventDefault(); rows[0].click();
          } else if (event.key === 'ArrowDown' && rows[index + 1]) {
            event.preventDefault(); rows[index + 1].focus();
          } else if (event.key === 'ArrowUp' && index >= 0) {
            event.preventDefault(); (rows[index - 1] ?? input)?.focus();
          }
        }}
      >
        <div className="app-sidebar-inner">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-line px-3.5">
          <h1 className="flex min-w-0 items-center gap-2 text-[13px] font-semibold tracking-[-0.01em] text-ink">
            <img src={`${import.meta.env.BASE_URL}icon-192.png`} alt="" width={20} height={20} className="size-5 shrink-0" />
            <span className="truncate">IraNotes</span>
          </h1>
          <div className="flex items-center gap-0.5">
            <Tooltip label={t("app.newNotebook")} shortcut={formatShortcut("Mod+Alt+B")}>
              <Button
                variant="icon"
                aria-label={t("app.newNotebook")}
                onClick={() => openNotebookDialog()}
              >
                <Book size={16} />
              </Button>
            </Tooltip>
            <Tooltip label={t("app.newPage")} shortcut={formatShortcut("Mod+Alt+N")}>
              <Button
                variant="icon"
                aria-label={t("app.newPage")}
                onClick={() => addNote(activeNotebookId ?? undefined)}
              >
                <Plus size={17} />
              </Button>
            </Tooltip>
            <Tooltip label={t("app.hideSidebar")} shortcut={formatShortcut("Mod+\\")}>
              <Button
                variant="icon"
                className="hidden min-[651px]:inline-flex"
                aria-label={t("app.hideSidebar")}
                aria-expanded={sidebarVisible}
                onClick={() => setSidebarVisible(false)}
              >
                <SidebarCollapse size={16} />
              </Button>
            </Tooltip>
          </div>
        </header>
        <div className="flex items-center gap-1.5 px-3 pt-3 pb-2">
          <div className="flex h-8 min-w-0 flex-1 items-center gap-2 border border-line bg-surface px-2.5 text-faint transition-colors focus-within:border-strong">
            <Search size={14} className="shrink-0" />
            <input
              ref={searchRef}
              className="min-w-0 w-full bg-transparent text-xs text-ink outline-none placeholder:text-faint"
              aria-label={t("app.searchNotes")}
              placeholder={t("app.searchPlaceholder")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query ? (
              <Tooltip label={t("app.clearSearch")}>
                <button
                  className="flex size-5 shrink-0 cursor-pointer items-center justify-center hover:bg-hover focus-visible:outline-2 focus-visible:outline-strong"
                  aria-label={t("app.clearSearch")}
                  onClick={() => setQuery("")}
                >
                  <Xmark size={13} />
                </button>
              </Tooltip>
            ) : (
              <Tooltip label={t("app.commandPalette")} shortcut={formatShortcut("Mod+K")}>
                <button
                  type="button"
                  onClick={() => setCommandPaletteOpen(true)}
                  aria-label={t("app.openCommandPalette")}
                  className="hidden shrink-0 cursor-pointer border border-line bg-subtle px-1 py-0.5 text-[10px] text-muted hover:border-strong hover:text-ink min-[651px]:inline-block"
                >
                  {formatShortcut("Mod+K")}
                </button>
              </Tooltip>
            )}
          </div>
          <Tooltip label={favorites ? t("app.showAllPages") : t("app.favoritesOnly")} shortcut={formatShortcut("Mod+Alt+F")}>
            <Button
              variant="icon"
              aria-label={t("app.showFavoritesOnly")}
              aria-pressed={favorites}
              onClick={() => setFavorites((value) => !value)}
            >
              <Star size={15} fill={favorites ? "currentColor" : "none"} />
            </Button>
          </Tooltip>
        </div>
        {(query.trim().length > 0 || Boolean(searchNotebookId)) && notebooks.length > 1 && (
          <div className="flex flex-wrap items-center gap-1 px-3 pb-2.5" role="group" aria-label={t("app.filterByNotebook")}>
            {[{ id: '', name: t('common.all') }, ...notebooks].map(book => {
              const active = (searchNotebook?.id ?? '') === book.id;
              return (
                <button
                  key={book.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSearchNotebookId(book.id)}
                  className={`max-w-32 cursor-pointer truncate border px-2 py-0.5 text-[11px] transition-colors focus-visible:outline-2 focus-visible:outline-strong ${
                    active
                      ? 'border-strong bg-selection text-ink'
                      : 'border-line bg-transparent text-muted hover:bg-hover hover:text-ink'
                  }`}
                >
                  {book.name}
                </button>
              );
            })}
          </div>
        )}
        <FileExplorer
          notes={notes}
          notebooks={notebooks}
          selection={explorerSelection}
          activeNotebookId={activeNotebookId}
          query={query}
          searchNotebookId={searchNotebookId}
          favorites={favorites}
          onSelect={note => { setExplorerSelection({ kind: 'note', id: note.id }); setSelectedId(note.id); setActiveNotebookId(note.notebookId); setMobileEditor(true); }}
          onSelectNotebook={id => { setSelectedId(null); setActiveNotebookId(id); setExplorerSelection({ kind: 'notebook', id }); setMobileEditor(true); }}
          onMoveNote={relocateNote}
          onNewNote={addNote}
          onNewNotebook={() => openNotebookDialog()}
          onRenameNotebook={openNotebookDialog}
          onChangeNotebookIcon={book => setIconTarget({ kind: 'notebook', id: book.id })}
          onDeleteNotebook={book => setDeleteNotebookId(book.id)}
          onRenameNote={(id, title) => updateNote(id, { title })}
          onDuplicateNote={duplicateNote}
          onToggleFavorite={id => {
            const target = notes.find(item => item.id === id);
            if (target) updateNote(id, { favorite: !target.favorite });
          }}
          onChangeNoteIcon={note => setIconTarget({ kind: 'note', id: note.id })}
          onMoveNoteDialog={note => {
            setMoveId(note.id);
            setMoveNotebookId(notebooks.find(book => book.id !== note.notebookId)?.id ?? note.notebookId);
          }}
          onDeleteNote={id => setDeleteId(id)}
        />
        <div className="shrink-0 border-t border-line">
          <div className="space-y-0.5 p-2">
            <Tooltip label={chatOpen ? t("app.closeAssistant") : t("app.openAssistant")} shortcut={formatShortcut("Mod+J")}>
              <Button variant="menu" className="py-1.5!" aria-expanded={chatOpen} aria-controls={chatOpen ? 'notebook-chat' : undefined} onClick={() => setChatOpen(value => !value)}>
                <ChatBubble size={15} />
                {t("app.assistant")}
              </Button>
            </Tooltip>
            <Tooltip label={t("app.trash")} shortcut={formatShortcut("Mod+Alt+T")}>
              <Button variant="menu" className="py-1.5!" onClick={() => setTrashOpen(true)}>
                <Trash size={15} />
                <span className="flex-1">{t("app.trash")}</span>
                {trashedNotes.length + trashedNotebooks.length > 0 && (
                  <span className="text-[11px] text-muted tabular-nums">
                    {trashedNotes.length + trashedNotebooks.length}
                  </span>
                )}
              </Button>
            </Tooltip>
            <Tooltip label={t("app.openSettings")} shortcut={formatShortcut("Mod+,")}>
              <Button variant="menu" className="py-1.5!" onClick={() => setSettingsOpen(true)}>
                <Settings size={15} />
                {t("app.settings")}
              </Button>
            </Tooltip>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-line/70 px-3 py-2 text-[11px] text-muted">
            <span className="min-w-0 truncate" title={userEmail}>{import.meta.env.MODE === 'demo' ? t('app.demoMode') : userEmail}</span>
            {import.meta.env.MODE !== 'demo' && (
              <button
                type="button"
                className="shrink-0 cursor-pointer text-muted hover:text-ink focus-visible:outline-2 focus-visible:outline-strong"
                onClick={() => {
                  if (notebookRef.current?.pending && !window.confirm(t('app.signOutConfirm'))) return;
                  void (async () => {
                    try {
                      await notebookRef.current?.flush();
                      if (navigator.onLine) await signOut();
                      else if (desktop) clearAuthToken();
                      await forgetUser(!navigator.onLine);
                      notebookRef.current?.stop();
                      setLoaded(false); setUser(null); setAuthState('signed-out');
                    } catch { window.alert(t('app.signOutError')); }
                  })();
                }}
              >
                {t("app.signOut")}
              </button>
            )}
          </div>
        </div>
        </div>
      </aside>

      <main
        className={`${mobileEditor ? "flex" : "hidden min-[651px]:flex"} min-h-0 min-w-0 flex-col`}
      >
        <header className="flex min-h-14.5 shrink-0 items-center gap-2.5 px-3.5 min-[651px]:min-h-16 min-[651px]:px-5.5 min-[901px]:px-7">
          {!sidebarVisible && (
            <Tooltip label={t("app.showSidebar")} shortcut={formatShortcut("Mod+\\")}>
              <Button
                variant="icon"
                className="hidden min-[651px]:inline-flex"
                aria-label={t("app.showSidebar")}
                aria-expanded={false}
                onClick={() => setSidebarVisible(true)}
              ><SidebarExpand size={18} /></Button>
            </Tooltip>
          )}
          <Button
            variant="icon"
            className="min-[651px]:hidden"
            aria-label={t("app.backToNotebook")}
            onClick={() => setMobileEditor(false)}
          >
            <ArrowLeft size={18} />
          </Button>
          <div
            className={`flex items-center gap-1.5 text-[11px] ${saveStatus === 'error' || saveStatus === 'attachments' ? 'text-danger' : 'text-muted'}`}
            role="status"
          >
            {saveStatus === 'error' || saveStatus === 'attachments' ? (
              <WarningCircle size={13} />
            ) : saveStatus === 'saving' || saveStatus === 'syncing' ? (
              <Refresh
                size={13}
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Check size={13} />
            )}
            <span>
              {saveStatus === "saved"
                ? (import.meta.env.MODE === 'demo' ? t('sync.savedDemo') : t('sync.synced'))
                : saveStatus === 'saving'
                  ? t('sync.saving')
                  : saveStatus === 'syncing'
                    ? t('sync.syncing')
                    : saveStatus === 'offline'
                      ? t('sync.offline')
                      : saveStatus === 'attachments'
                        ? t('sync.attachmentsPending')
                        : t('sync.pending')}
            </span>
            {(saveStatus === 'error' || saveStatus === 'attachments') && (
              <Button
                variant="text"
                className="ml-1"
                onClick={() => notebookRef.current?.retry()}
              >
                {t("common.retry")}
              </Button>
            )}
          </div>
          {syncMessage && <span className="max-w-72 truncate text-[11px] text-danger" title={syncMessage} role="alert">{syncMessage}</span>}
          <Tooltip label={chatOpen ? t('app.hideAssistant') : t('app.openAssistant')} shortcut={formatShortcut("Mod+J")}>
            <Button
              variant="icon"
              className="ml-auto"
              aria-label={chatOpen ? t('app.hideChat') : t('app.showChat')}
              aria-expanded={chatOpen}
              aria-controls={chatOpen ? 'notebook-chat' : undefined}
              onClick={() => setChatOpen(value => !value)}
            >
              <ChatBubble size={18} />
            </Button>
          </Tooltip>
          {selected && (
            <details
              className="relative"
              ref={actionsRef}
              key={selected.id}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  closeActions();
                }
              }}
            >
              <Tooltip label={t("note.options")} shortcut={formatShortcut("Mod+Alt+O")}>
                <summary
                  ref={actionsButtonRef}
                  className={`${iconButtonClass} list-none [&::-webkit-details-marker]:hidden`}
                  aria-label={t("note.options")}
                >
                  <MoreHoriz size={20} />
                </summary>
              </Tooltip>
              <MenuItems>
                <Button
                  variant="menu"
                  onClick={() => {
                    updateNote(selected.id, { favorite: !selected.favorite });
                    closeActions();
                  }}
                >
                  <Star size={15} />
                  <span className="flex-1">
                    {selected.favorite
                      ? t("note.removeFavorite")
                      : t("note.addFavorite")}
                  </span>
                  <kbd className="border border-line bg-subtle px-1 py-0.5 font-mono text-[10px] text-muted">
                    {formatShortcut("Mod+Alt+S")}
                  </kbd>
                </Button>
                <Button
                  variant="menu"
                  onClick={() => {
                    closeActions();
                    setMoveId(selected.id);
                    setMoveNotebookId(selected.notebookId);
                  }}
                >
                  <Book size={15} />
                  <span className="flex-1">{t("note.moveTo")}</span>
                  <kbd className="border border-line bg-subtle px-1 py-0.5 font-mono text-[10px] text-muted">
                    {formatShortcut("Mod+Alt+V")}
                  </kbd>
                </Button>
                <Button
                  variant="menu"
                  onClick={() => {
                    closeActions();
                    setIconTarget({ kind: "note", id: selected.id });
                  }}
                >
                  <Palette size={15} />
                  <span className="flex-1">{t("note.changeIcon")}</span>
                </Button>
                <Button
                  variant="menu"
                  onClick={() => { closeActions(); setHistoryId(selected.id); }}
                >
                  <Refresh size={15} />
                  <span className="flex-1">{t("note.versionHistory")}</span>
                  <kbd className="border border-line bg-subtle px-1 py-0.5 font-mono text-[10px] text-muted">
                    {formatShortcut("Mod+Alt+H")}
                  </kbd>
                </Button>
                <Button
                  variant="menu"
                  aria-label={t("note.exportHtmlAria")}
                  onClick={() => {
                    exportNote();
                    closeActions();
                  }}
                >
                  <Download size={15} />
                  <span className="flex-1">{t("note.exportHtml")}</span>
                  <kbd className="border border-line bg-subtle px-1 py-0.5 font-mono text-[10px] text-muted">
                    {formatShortcut("Mod+Alt+X")}
                  </kbd>
                </Button>
                <Button
                  variant="menu"
                  aria-label={t("note.exportPdfAria")}
                  onClick={() => {
                    const { title, content } = selected;
                    void import('../features/workspace/export/print-note')
                      .then(({ printNote }) => printNote(title, content, assetLookup))
                      .catch((error: unknown) => {
                        window.alert(error instanceof Error ? error.message : t('note.exportPdfError'));
                      });
                    closeActions();
                  }}
                >
                  <Download size={15} />
                  <span className="flex-1">{t("note.exportPdf")}</span>
                  <kbd className="border border-line bg-subtle px-1 py-0.5 font-mono text-[10px] text-muted">
                    {formatShortcut("Mod+Alt+D")}
                  </kbd>
                </Button>
                <Button
                  variant="menuDanger"
                  onClick={() => {
                    closeActions();
                    setDeleteId(selected.id);
                  }}
                >
                  <Trash size={15} />
                  <span className="flex-1">{t("note.deleteNote")}</span>
                  <kbd className="border border-danger/30 bg-subtle px-1 py-0.5 font-mono text-[10px] text-danger">
                    {formatShortcut("Mod+Alt+Del")}
                  </kbd>
                </Button>
              </MenuItems>
            </details>
          )}
        </header>
        {selected ? (
          <div className="motion-view flex min-h-0 flex-1 flex-col">
          <EditorErrorBoundary>
            <NoteEditor
              note={selected}
              blocks={selectedBlocks}
              assets={assetLookup}
              spacing={editorSpacing}
              checkBlockContent={(content) => checkBlockContentSize(workspace, selected.id, content)}
              onChange={(content) => updateNote(selected.id, { content })}
              onBlocksChange={(noteBlocks, cleanHtml) => updateNoteBlocks(selected.id, noteBlocks, cleanHtml)}
              onSaveAsset={(kind, assetId, data) => saveBlockAsset(selected.id, kind, assetId, data)}
              onTitleChange={(title) => updateNote(selected.id, { title })}
              toolbarPosition={
                workspace.toolbarPosition ?? DEFAULT_TOOLBAR_POSITION
              }
              onToolbarPositionChange={(toolbarPosition) =>
                setWorkspace((previous) => ({ ...previous, toolbarPosition }))
              }
              notes={notes}
              onOpenNote={(id) => {
                const target = notes.find((item) => item.id === id);
                if (!target) return;
                setSelectedId(target.id);
                setActiveNotebookId(target.notebookId);
                setExplorerSelection({ kind: "note", id: target.id });
                setFavorites(false);
                setQuery("");
                setMobileEditor(true);
              }}
            />
          </EditorErrorBoundary>
          </div>
        ) : activeNotebookId && notebooks.some(book => book.id === activeNotebookId) ? (
          <div key={activeNotebookId} className="motion-view flex min-h-0 flex-1 flex-col">
            <NotebookCover
              notebook={notebooks.find(book => book.id === activeNotebookId)!}
              notes={notes.filter(note => note.notebookId === activeNotebookId)}
              blocks={workspace.blocks}
              assets={assetLookup}
              allNotebooks={notebooks}
              allNotes={notes}
              onChange={changes => setWorkspace(previous => ({ ...previous, notebooks: previous.notebooks.map(book => book.id === activeNotebookId ? { ...book, ...changes } : book) }))}
              onOpenNote={note => { setSelectedId(note.id); setActiveNotebookId(note.notebookId); setExplorerSelection({ kind: 'note', id: note.id }); setMobileEditor(true); }}
              onNewNote={() => addNote(activeNotebookId)}
              onSelectNotebook={id => { setSelectedId(null); setActiveNotebookId(id); setExplorerSelection({ kind: 'notebook', id }); setMobileEditor(false); }}
              onToggleFavorite={noteId => {
                const target = notes.find(item => item.id === noteId);
                if (target) updateNote(noteId, { favorite: !target.favorite });
              }}
            />
          </div>
        ) : (
          <div className="grid flex-1 place-content-center gap-3 p-6 text-center">
            <p className="text-sm text-muted">{t("app.emptyNoNotebooks")}</p>
            <Button variant="primary" onClick={() => openNotebookDialog()}><Book size={16} /> {t("app.newNotebook")}</Button>
          </div>
        )}
      </main>

      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPalette
            notes={notes}
            notebooks={notebooks}
            onClose={() => setCommandPaletteOpen(false)}
            onSelectNote={note => {
              setSelectedId(note.id);
              setActiveNotebookId(note.notebookId);
              setExplorerSelection({ kind: 'note', id: note.id });
              setFavorites(false);
              setQuery('');
              setMobileEditor(true);
            }}
            onSelectNotebook={id => {
              setSelectedId(null);
              setActiveNotebookId(id);
              setExplorerSelection({ kind: 'notebook', id });
              setMobileEditor(false);
            }}
            actions={[
              {
                id: 'new-note',
                label: t('palette.action.newNote'),
                keywords: t('palette.action.newNoteKw'),
                shortcut: 'Mod+Alt+N',
                icon: <Plus size={15} />,
                run: () => addNote(),
              },
              {
                id: 'new-notebook',
                label: t('palette.action.newNotebook'),
                keywords: t('palette.action.newNotebookKw'),
                shortcut: 'Mod+Alt+B',
                icon: <Book size={15} />,
                run: () => openNotebookDialog(),
              },
              {
                id: 'toggle-chat',
                label: chatOpen ? t('palette.action.closeChat') : t('palette.action.openChat'),
                keywords: t('palette.action.chatKw'),
                shortcut: 'Mod+J',
                icon: <ChatBubble size={15} />,
                run: () => setChatOpen(open => !open),
              },
              {
                id: 'toggle-sidebar',
                label: sidebarVisible ? t('app.hideSidebar') : t('app.showSidebar'),
                keywords: t('palette.action.sidebarKw'),
                shortcut: 'Mod+\\',
                icon: sidebarVisible ? <SidebarCollapse size={15} /> : <SidebarExpand size={15} />,
                run: () => setSidebarVisible(visible => !visible),
              },
              {
                id: 'toggle-theme',
                label: theme === 'dark' ? t('palette.action.switchLight') : t('palette.action.switchDark'),
                keywords: t('palette.action.themeKw'),
                shortcut: 'Mod+Alt+L',
                icon: theme === 'dark' ? <SunLight size={15} /> : <HalfMoon size={15} />,
                run: () => setWorkspace(previous => ({ ...previous, theme: theme === 'dark' ? 'light' : 'dark' })),
              },
              {
                id: 'open-settings',
                label: t('app.openSettings'),
                keywords: t('palette.action.settingsKw'),
                shortcut: 'Mod+,',
                icon: <Settings size={15} />,
                run: () => setSettingsOpen(true),
              },
              {
                id: 'open-trash',
                label: t('palette.action.openTrash'),
                keywords: t('palette.action.trashKw'),
                shortcut: 'Mod+Alt+T',
                icon: <Trash size={15} />,
                run: () => setTrashOpen(true),
              },
              {
                id: 'export-backup',
                label: t('palette.action.exportBackup'),
                keywords: t('palette.action.exportBackupKw'),
                shortcut: 'Mod+Alt+E',
                icon: <Download size={15} />,
                run: () => downloadWorkspace(workspace),
              },
            ]}
          />
        </Suspense>
      )}
      {chatOpen && (
        <Suspense fallback={null}>
          <ChatPanel
            key={user?.id ?? 'signed-out'}
            userId={user?.id ?? ''}
            chatgptVersion={chatgptVersion}
            page={selected ? { id: selected.id, title: selected.title, content: cachedMarkdown(selected, assetLookup).slice(0, 16000), sourceContent: selected.content } : undefined}
            onApplyProposal={applyAssistantProposal}
            open={chatOpen}
            onClose={() => setChatOpen(false)}
          />
        </Suspense>
      )}

      {historyId && selected?.id === historyId && notebookRef.current && <Suspense fallback={null}><NoteHistoryDialog key={historyId} note={selected} notebook={notebookRef.current} onClose={() => setHistoryId(null)} /></Suspense>}
      {trashOpen && (
        <Suspense fallback={null}>
          <TrashDialog
            notes={trashedNotes}
            notebooks={trashedNotebooks}
            onClose={() => setTrashOpen(false)}
            onRestoreNote={(id) => {
              const next = restoreNote(workspace, id);
              const note = next.notes.find((item) => item.id === id);
              setWorkspace(next);
              if (note) {
                setSelectedId(note.id);
                setActiveNotebookId(note.notebookId);
                setExplorerSelection({ kind: "note", id: note.id });
                setMobileEditor(true);
              }
              setTrashOpen(false);
            }}
            onRestoreNotebook={id => {
              setWorkspace(restoreNotebook(workspace, id));
              setActiveNotebookId(id);
              setExplorerSelection({ kind: 'notebook', id });
              setTrashOpen(false);
            }}
            onDeleteNote={(id) =>
              setWorkspace(deleteForever(workspace, { kind: "note", id }))
            }
            onDeleteNotebook={id => setWorkspace(deleteForever(workspace, { kind: 'notebook', id }))}
            onEmpty={() => setWorkspace(emptyTrash(workspace))}
          />
        </Suspense>
      )}
      {settingsOpen && (
        <Suspense fallback={null}>
          <SettingsDialog
            userId={user?.id}
            chatGPTResult={chatGPTResult}
            onChatGPTChange={() => setChatgptVersion(value => value + 1)}
            theme={theme}
            editorSpacing={editorSpacing}
            onEditorSpacingChange={(editorSpacing) => setWorkspace(previous => ({ ...previous, editorSpacing }))}
            onClose={() => setSettingsOpen(false)}
            onThemeChange={(theme) =>
              setWorkspace((previous) => ({ ...previous, theme }))
            }
            onExport={() => downloadWorkspace(workspace)}
            onImport={(imported) => {
              setWorkspace(imported);
              setSelectedId(null);
              setExplorerSelection(null);
              setActiveNotebookId(imported.notebooks.find(book => !book.deletedAt)?.id ?? null);
              setQuery("");
              setFavorites(false);
              setMobileEditor(false);
              setSettingsOpen(false);
            }}
          />
        </Suspense>
      )}
      {iconTarget && iconItem && (
        <Suspense fallback={null}>
          <IconPicker
            name={
              "title" in iconItem ? iconItem.title || t("common.untitled") : iconItem.name
            }
            value={iconItem.icon}
            onClose={() => setIconTarget(null)}
            onSelect={(icon) => {
              setWorkspace((previous) => setItemIcon(previous, iconTarget, icon));
              setIconTarget(null);
            }}
          />
        </Suspense>
      )}
      {moveId && (
        <Dialog title={t("note.moveTitle")} onClose={() => setMoveId(null)}>
          <form onSubmit={event => { event.preventDefault(); if (moveNotebookId) relocateNote(moveId, moveNotebookId); setMoveId(null); }}>
            <label className="mt-4 mb-2 block text-xs text-muted" htmlFor="move-notebook">{t("note.moveDestination")}</label>
            <select id="move-notebook" className="w-full rounded border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-strong" value={moveNotebookId ?? ''} onChange={event => setMoveNotebookId(event.target.value)}>
              {notebooks.map(book => <option key={book.id} value={book.id}>{book.name}</option>)}
            </select>
            <div className="mt-6 flex justify-end gap-2"><Button onClick={() => setMoveId(null)}>{t("common.cancel")}</Button><Button variant="primary" type="submit">{t("note.moveAction")}</Button></div>
          </form>
        </Dialog>
      )}
      {notebookDialog && (
        <Dialog title={notebookDialog.id ? t('app.renameNotebook') : t('app.newNotebook')} onClose={() => setNotebookDialog(null)}>
          <form onSubmit={event => { event.preventDefault(); saveNotebook(); }}>
            <label className="mb-2 mt-4 block text-xs text-muted" htmlFor="notebook-name">{t("notebook.nameLabel")}</label>
            <input id="notebook-name" className="w-full rounded border border-line bg-surface px-3 py-2 text-sm outline-none focus:border-strong aria-invalid:border-danger" value={notebookDialog.name} maxLength={120} aria-invalid={Boolean(notebookError)} aria-describedby={notebookError ? 'notebook-error' : undefined} onChange={event => { setNotebookError(''); setNotebookDialog({ ...notebookDialog, name: event.target.value }); }} />
            {notebookError && <p id="notebook-error" className="mt-2 text-xs text-danger" role="alert">{notebookError}</p>}
            <div className="mt-6 flex justify-end gap-2"><Button onClick={() => setNotebookDialog(null)}>{t("common.cancel")}</Button><Button variant="primary" type="submit">{notebookDialog.id ? t('common.save') : t('app.createNotebook')}</Button></div>
          </form>
        </Dialog>
      )}
      {(deleteId || deleteNotebookId) && (
        <Dialog title={deleteNotebookId ? t('notebook.deleteConfirmTitle') : t('note.deleteConfirmTitle')} description={deleteNotebookId ? t('notebook.deleteConfirmDesc') : t('note.deleteConfirmDesc')} onClose={() => { setDeleteId(null); setDeleteNotebookId(null); }}>
          <div className="mt-6 flex justify-end gap-2"><Button onClick={() => { setDeleteId(null); setDeleteNotebookId(null); }}>{t("common.cancel")}</Button><Button variant="danger" onClick={removeItem}>{deleteNotebookId ? t('notebook.deleteAction') : t('note.deleteAction')}</Button></div>
        </Dialog>
      )}
    </div>
  );
}
