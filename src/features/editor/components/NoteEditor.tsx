import { lazy, Suspense, useState, useRef, useEffect } from "react";
import { EditorState } from "@tiptap/pm/state";
import { AttachmentNode } from '../extensions/attachment-extension';
import { BlockId } from '../extensions/block-id-extension';
import { FILE_ACCEPT, storeAttachment } from '../../../infrastructure/storage/attachments';
import { BlockAssetContext, ChartBlock, SpreadsheetBlock, BlockPaste, EDIT_BLOCK_EVENT, prepareBlockChange, type EditBlockDetail } from '../extensions/note-block-extension';
import { BLOCK_LIMIT, byteSize, newChart, newSpreadsheet, type BlockData, type BlockKind } from '../blocks/note-blocks';
import { blocksToTipTapDoc, tiptapDocToBlocks, type BlockAssetLookup, type JsonNode, type NoteBlock } from '../../workspace/model/blocks';
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import TaskList from "@tiptap/extension-task-list";
import TaskItem from "@tiptap/extension-task-item";
import { TextStyle, FontSize, Color } from "@tiptap/extension-text-style";
import { TableKit } from "@tiptap/extension-table";
import { characterCount, wordCount, type Note } from "../../workspace/model/notes";
import { cachedPlainText } from '../../../infrastructure/storage/search-index';

const BlockDialog = lazy(() => import('../blocks/BlockDialog'));
import type { ToolbarPlacement } from "../toolbar/editor-layout";
import { DEFAULT_EDITOR_SPACING, type EditorSpacing } from '../formatting/editor-spacing';
import { NoteLink, type NoteLinkSuggestion } from "../extensions/note-link-extension";
import { SlashCommand, type SlashSuggestion } from "../extensions/slash-command-extension";
import { noteTitle, rankNoteLinks } from "../links/note-links";
import { filterSlashCommands, type SlashCommandItem } from "../slash/slash-commands";
import { useI18n } from "../../../shared/i18n";
import FloatingToolbar from "../toolbar/FloatingToolbar";
import NoteLinkMenu from "../links/NoteLinkMenu";
import SlashCommandMenu from "../slash/SlashCommandMenu";
import TableControls from "../table/TableControls";

const editorClasses = [
  "min-h-75 text-[15px] leading-[var(--editor-leading)] text-secondary outline-none [overflow-wrap:anywhere]",
  "[&_p]:mb-[var(--editor-paragraph-gap)] [&_strong]:font-semibold",
  "[&_h1]:mt-6 [&_h1]:mb-3 [&_h1]:text-[26px] [&_h1]:leading-snug [&_h1]:font-semibold [&_h1]:text-ink",
  "[&_h2]:mt-6 [&_h2]:mb-3 [&_h2]:text-[21px] [&_h2]:leading-snug [&_h2]:font-semibold [&_h2]:text-ink",
  "[&_h3]:mt-6 [&_h3]:mb-3 [&_h3]:text-lg [&_h3]:leading-snug [&_h3]:font-semibold [&_h3]:text-ink",
  "[&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-5.5 [&_ol]:mb-4 [&_ol]:list-decimal [&_ol]:pl-5.5 [&_li_p]:mb-1",
  "[&_blockquote]:my-5.5 [&_blockquote]:border-l-2 [&_blockquote]:border-strong [&_blockquote]:pl-4.5 [&_blockquote]:text-muted",
  "[&_code]:rounded-sm [&_code]:bg-soft [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[0.9em]",
  "[&_pre]:mb-4 [&_pre]:overflow-x-auto [&_pre]:rounded [&_pre]:bg-subtle [&_pre]:p-4 [&_pre]:font-mono [&_pre_code]:bg-transparent [&_pre_code]:p-0",
  "[&_a]:underline [&_a]:underline-offset-3 [&_a.note-link]:text-ink [&_a.note-link]:decoration-strong [&_s]:line-through [&_hr]:my-6 [&_hr]:border-0 [&_hr]:border-t [&_hr]:border-line",
  "[&_ul[data-type=taskList]]:list-none [&_ul[data-type=taskList]]:pl-0 [&_ul[data-type=taskList]_li]:flex [&_ul[data-type=taskList]_li]:items-baseline [&_ul[data-type=taskList]_li]:gap-2 [&_ul[data-type=taskList]_li>div]:flex-1 [&_input[type=checkbox]]:accent-primary",
  "[&>p.is-editor-empty:first-child]:before:pointer-events-none [&>p.is-editor-empty:first-child]:before:float-left [&>p.is-editor-empty:first-child]:before:h-0 [&>p.is-editor-empty:first-child]:before:text-faint [&>p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]",
].join(" ");

interface Props {
  note: Note;
  blocks?: NoteBlock[];
  assets?: BlockAssetLookup;
  spacing?: EditorSpacing;
  onChange: (content: string) => void;
  onBlocksChange?: (blocks: NoteBlock[], cleanHtml: string) => void;
  onSaveAsset?: (kind: BlockKind, id: string, data: BlockData) => void;
  onTitleChange: (title: string) => void;
  toolbarPosition: ToolbarPlacement;
  onToolbarPositionChange: (position: ToolbarPlacement) => void;
  notes: Note[];
  onOpenNote: (id: string) => void;
  checkBlockContent: (content: string) => string | null;
}

export default function NoteEditor({
  note,
  blocks,
  assets,
  spacing = DEFAULT_EDITOR_SPACING,
  onChange,
  onBlocksChange,
  onSaveAsset,
  onTitleChange,
  toolbarPosition,
  onToolbarPositionChange,
  notes,
  onOpenNote,
  checkBlockContent,
}: Props) {
  const { language, locale, t } = useI18n();
  const placeholderRef = useRef(t("editor.placeholder"));
  placeholderRef.current = t("editor.placeholder");
  const boundaryRef = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const attachRef = useRef<(files: File[]) => void>(() => {});
  const [fileError, setFileError] = useState('');
  const [attaching, setAttaching] = useState(false);
  const [draft, setDraft] = useState<{ kind: BlockKind; data: BlockData; id?: string } | null>(null);
  const [writing, setWriting] = useState(false);
  const [suggestion, setSuggestion] = useState<NoteLinkSuggestion | null>(null);
  const [linkIndex, setLinkIndex] = useState(0);
  const [slashSuggestion, setSlashSuggestion] = useState<SlashSuggestion | null>(null);
  const [slashIndex, setSlashIndex] = useState(0);
  const dismissedSlashFromRef = useRef<number | null>(null);
  const openRef = useRef(onOpenNote);
  const onChangeRef = useRef(onChange);
  const onBlocksChangeRef = useRef(onBlocksChange);
  const assetsRef = useRef(assets);
  const noteIdRef = useRef(note.id);
  const loadedNoteIdRef = useRef(note.id);
  const suggestionRef = useRef(suggestion);
  const matchesRef = useRef<Note[]>([]);
  const indexRef = useRef(0);
  const insertRef = useRef<(target: Note) => void>(() => undefined);
  const slashSuggestionRef = useRef(slashSuggestion);
  const slashItemsRef = useRef<SlashCommandItem[]>([]);
  const slashIndexRef = useRef(0);
  const executeSlashRef = useRef<(item: SlashCommandItem) => void>(() => undefined);
  openRef.current = onOpenNote;
  onChangeRef.current = onChange;
  onBlocksChangeRef.current = onBlocksChange;
  assetsRef.current = assets;
  noteIdRef.current = note.id;
  suggestionRef.current = suggestion;
  indexRef.current = linkIndex;
  slashSuggestionRef.current = slashSuggestion;
  slashIndexRef.current = slashIndex;
  const editor = useEditor({
    immediatelyRender: true,
    extensions: [
      StarterKit.configure({
        link: {
          openOnClick: false,
          autolink: true,
          HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" },
        },
      }),
      NoteLink.configure({
        onSuggest: (next) => {
          setSuggestion(next);
          setLinkIndex(0);
        },
      }),
      SlashCommand.configure({
        onSuggest: (next) => {
          if (!next) {
            dismissedSlashFromRef.current = null;
            setSlashSuggestion(null);
            return;
          }
          if (dismissedSlashFromRef.current === next.from) return;
          dismissedSlashFromRef.current = null;
          setSlashSuggestion(next);
          setSlashIndex(0);
        },
      }),
      Placeholder.configure({ placeholder: () => placeholderRef.current }),
      TaskList,
      TaskItem.configure({ nested: true }),
      TableKit.configure({
        table: {
          resizable: true,
          renderWrapper: true,
          cellMinWidth: 72,
        },
      }),
      ChartBlock,
      SpreadsheetBlock,
      AttachmentNode,
      BlockPaste,
      BlockId,
      TextStyle,
      FontSize,
      Color,
    ],
    content: blocks?.length ? blocksToTipTapDoc(blocks) : note.content,
    onUpdate: ({ editor }) => {
      const html = editor.getHTML();
      if (onBlocksChangeRef.current) {
        const nextBlocks = tiptapDocToBlocks(noteIdRef.current, editor.getJSON() as JsonNode, assetsRef.current);
        onBlocksChangeRef.current(nextBlocks, html);
      } else {
        onChangeRef.current(html);
      }
    },
    editorProps: {
      attributes: {
        class: editorClasses,
        "aria-label": t("editor.contentAria"),
        role: "textbox",
        "aria-multiline": "true",
      },
      handlePaste: (_view, event) => {
        const clipboard = event.clipboardData;
        const files = [...(clipboard?.files ?? [])];
        // Some browsers expose pasted screenshots only as image/* clipboard items,
        // with an empty FileList. Prefer the item representation in that case.
        const images = [...(clipboard?.items ?? [])]
          .filter(item => item.kind === 'file' && item.type.startsWith('image/'))
          .map(item => item.getAsFile())
          .filter((file): file is File => Boolean(file));
        const attachments = files.length ? files : images;
        if (!attachments.length) return false;
        event.preventDefault();
        attachRef.current(attachments);
        return true;
      },
      handleDrop: (view, event, _slice, moved) => {
        const files = [...(event.dataTransfer?.files ?? [])];
        if (moved || !files.length) return false;
        event.preventDefault();
        const position = view.posAtCoords({ left: event.clientX, top: event.clientY });
        if (position) editor?.commands.setTextSelection(position.pos);
        attachRef.current(files); return true;
      },
      handleDOMEvents: {
        focus: () => {
          setWriting(true);
          return false;
        },
        blur: () => {
          setWriting(false);
          return false;
        },
      },
      handleClick: (_view, _pos, event) => {
        const target = event.target;
        if (!(target instanceof Element)) return false;
        const id = target.closest("a[data-note-id]")?.getAttribute("data-note-id");
        if (!id) return false;
        event.preventDefault();
        openRef.current(id);
        return true;
      },
      handleKeyDown: (_view, event) => {
        const current = suggestionRef.current;
        const matches = matchesRef.current;
        if (current) {
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setSuggestion(null);
            return true;
          }
          if (!matches.length) return false;
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const delta = event.key === "ArrowDown" ? 1 : -1;
            const next = (indexRef.current + delta + matches.length) % matches.length;
            indexRef.current = next;
            setLinkIndex(next);
            return true;
          }
          if (event.key === "Enter") {
            event.preventDefault();
            insertRef.current(matches[indexRef.current]);
            return true;
          }
          return false;
        }
        const slash = slashSuggestionRef.current;
        const slashItems = slashItemsRef.current;
        if (!slash) return false;
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dismissedSlashFromRef.current = slash.from;
          setSlashSuggestion(null);
          return true;
        }
        if (!slashItems.length) return false;
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          const delta = event.key === "ArrowDown" ? 1 : -1;
          const next = (slashIndexRef.current + delta + slashItems.length) % slashItems.length;
          slashIndexRef.current = next;
          setSlashIndex(next);
          return true;
        }
        if (event.key === "Enter" || event.key === "Tab") {
          event.preventDefault();
          const target = slashItems[Math.min(slashIndexRef.current, slashItems.length - 1)];
          if (target) executeSlashRef.current(target);
          return true;
        }
        return false;
      },
    },
  });
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    editor.view.dispatch(editor.state.tr.setMeta("i18n", language));
  }, [editor, language]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    if (loadedNoteIdRef.current !== note.id) {
      loadedNoteIdRef.current = note.id;
      setFileError('');
      setDraft(null);
      setSuggestion(null);
      setLinkIndex(0);
      dismissedSlashFromRef.current = null;
      setSlashSuggestion(null);
      setSlashIndex(0);
      editor.commands.setContent(blocks?.length ? blocksToTipTapDoc(blocks) : note.content, { emitUpdate: false });
      // Reset ProseMirror plugin state (including undo/redo history) for the newly opened note.
      editor.view.updateState(EditorState.create({
        doc: editor.state.doc,
        plugins: editor.state.plugins,
      }));
      boundaryRef.current?.querySelector('[data-document-scroll]')?.scrollTo?.({ top: 0 });
      return;
    }
    if (!blocks?.length && editor.getHTML() !== note.content) {
      editor.commands.setContent(note.content, { emitUpdate: false });
    }
  }, [editor, note.id, note.content, blocks]);
  attachRef.current = (files) => {
    if (!editor || attaching) return;
    setAttaching(true); setFileError('');
    void (async () => {
      try {
        for (const file of files) {
          const attachment = await storeAttachment(file);
          if (editor.isDestroyed) return;
          editor.chain().focus().insertContentAt(editor.state.selection.to, [{ type: 'attachment', attrs: attachment }, { type: 'paragraph' }]).run();
        }
      } catch (error) { setFileError(error instanceof Error ? error.message : t('editor.attachmentError')); }
      finally { setAttaching(false); }
    })();
  };
  useEffect(() => {
    const boundary = boundaryRef.current;
    if (!boundary) return;
    const open = (event: Event) => setDraft((event as CustomEvent<EditBlockDetail>).detail);
    boundary.addEventListener(EDIT_BLOCK_EVENT, open);
    return () => boundary.removeEventListener(EDIT_BLOCK_EVENT, open);
  }, [editor]);
  const applyBlock = (data: BlockData) => {
    if (!editor || !draft) return t('editor.editorMissing');
    if (byteSize(JSON.stringify(data)) > BLOCK_LIMIT) return t('editor.blockLimit');
    try {
      const normalized = Boolean(onSaveAsset);
      const assetId = draft.id ?? crypto.randomUUID();
      const { transaction, html } = prepareBlockChange(editor, draft.kind, data, draft.id, {
        normalized,
        nextId: assetId,
      });
      const error = normalized ? null : checkBlockContent(html);
      if (error) return error;
      onSaveAsset?.(draft.kind, assetId, data);
      editor.view.dispatch(transaction);
      return null;
    } catch (error) { return error instanceof Error ? error.message : t('editor.blockApplyError'); }
  };
  insertRef.current = (target: Note) => {
    const current = suggestionRef.current;
    if (!editor || !current) return;
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: current.from, to: current.to },
        [
          {
            type: "text",
            text: noteTitle(target.title),
            marks: [{ type: "noteLink", attrs: { id: target.id } }],
          },
          { type: "text", text: " " },
        ],
      )
      .run();
    setSuggestion(null);
  };
  const matches = suggestion
    ? rankNoteLinks(notes, suggestion.query, note.id)
    : [];
  matchesRef.current = matches;

  executeSlashRef.current = (item: SlashCommandItem) => {
    const current = slashSuggestionRef.current;
    if (!editor || !current) return;
    const range = { from: current.from, to: current.to };
    dismissedSlashFromRef.current = null;
    setSlashSuggestion(null);
    setSlashIndex(0);

    if (item.id === "noteLink") {
      editor.chain().focus().insertContentAt(range, "[[").run();
      return;
    }
    if (item.id === "date") {
      const today = new Date().toLocaleDateString(locale, {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      editor.chain().focus().insertContentAt(range, `${today} `).run();
      return;
    }
    const chain = editor.chain().focus().deleteRange(range);
    switch (item.id) {
      case "heading1":
        chain.setHeading({ level: 1 }).run();
        return;
      case "heading2":
        chain.setHeading({ level: 2 }).run();
        return;
      case "heading3":
        chain.setHeading({ level: 3 }).run();
        return;
      case "bulletList":
        chain.toggleBulletList().run();
        return;
      case "orderedList":
        chain.toggleOrderedList().run();
        return;
      case "taskList":
        chain.toggleTaskList().run();
        return;
      case "blockquote":
        chain.toggleBlockquote().run();
        return;
      case "codeBlock":
        chain.setCodeBlock().run();
        return;
      case "horizontalRule":
        chain.setHorizontalRule().run();
        return;
      case "table":
        chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        return;
      case "chart":
        chain.run();
        setDraft({ kind: "chart", data: newChart() });
        return;
      case "spreadsheet":
        chain.run();
        setDraft({ kind: "spreadsheet", data: newSpreadsheet() });
        return;
      case "attachment":
        chain.run();
        fileInput.current?.click();
        return;
    }
  };
  const slashItems = slashSuggestion
    ? filterSlashCommands(slashSuggestion.query, language)
    : [];
  slashItemsRef.current = slashItems;

  const text = useEditorState({
    editor,
    selector: ({ editor }) => editor && !editor.isDestroyed ? editor.getText() : null,
  });
  const words = wordCount(text ?? cachedPlainText(note));
  const characters = characterCount(text ?? cachedPlainText(note));

  if (!editor) return null;
  return (
    <div
      ref={boundaryRef}
      className="relative isolate flex min-h-0 flex-1 flex-col"
    >
      <input ref={fileInput} type="file" multiple accept={FILE_ACCEPT} className="hidden" aria-label={t("editor.selectFilesAria")} onChange={event => { attachRef.current([...(event.target.files ?? [])]); event.target.value = ''; }} />
      {(fileError || attaching) && <p className="px-6 py-2 text-sm text-muted" role={fileError ? 'alert' : 'status'}>{fileError || t('editor.savingAttachment')}</p>}
      {draft && <Suspense fallback={null}><BlockDialog initial={draft.data} onApply={applyBlock} onClose={() => setDraft(null)} /></Suspense>}
      <FloatingToolbar
        onInsertAttachment={() => fileInput.current?.click()}
        onInsertTable={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
        onInsertBlock={kind => setDraft({ kind, data: kind === 'chart' ? newChart() : newSpreadsheet() })}
        editor={editor}
        boundaryRef={boundaryRef}
        placement={toolbarPosition}
        onPlacementChange={onToolbarPositionChange}
      />
      <TableControls editor={editor} />
      <div
        className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin]"
        data-document-scroll
      >
        <article className="mx-auto w-full max-w-5xl px-4 pt-5 pb-12 min-[651px]:px-10 min-[651px]:pt-10 min-[651px]:pb-24 min-[901px]:pl-14 min-[901px]:pr-20 min-[901px]:pb-28">
          <input
            className="block w-full bg-transparent p-0 text-[28px] leading-snug font-semibold tracking-tight outline-none placeholder:text-faint min-[651px]:text-3xl"
            aria-label={t("editor.titleAria")}
            placeholder={t("common.untitled")}
            value={note.title}
            onChange={(event) => onTitleChange(event.target.value)}
            onFocus={() => setWriting(true)}
            onBlur={() => setWriting(false)}
          />
          <BlockAssetContext.Provider value={assets}>
            <EditorContent editor={editor} data-editor-spacing={spacing} className="mt-6" />
          </BlockAssetContext.Provider>
          {suggestion && (
            <NoteLinkMenu
              editor={editor}
              notes={matches}
              suggestion={suggestion}
              activeIndex={Math.min(linkIndex, Math.max(matches.length - 1, 0))}
              onPick={(target) => insertRef.current(target)}
            />
          )}
          {!suggestion && slashSuggestion && (
            <SlashCommandMenu
              editor={editor}
              items={slashItems}
              suggestion={slashSuggestion}
              activeIndex={Math.min(slashIndex, Math.max(slashItems.length - 1, 0))}
              onActiveIndexChange={(index) => {
                slashIndexRef.current = index;
                setSlashIndex(index);
              }}
              onPick={(item) => executeSlashRef.current(item)}
              onClose={() => {
                dismissedSlashFromRef.current = slashSuggestion.from;
                setSlashSuggestion(null);
              }}
            />
          )}
        </article>
      </div>
      <p
        className={`pointer-events-none absolute inset-x-0 bottom-3 hidden min-[651px]:block text-center text-[11px] text-faint ${writing ? "opacity-100" : "opacity-0"}`}
        aria-hidden={writing ? undefined : true}
      >
        {words === 1 ? t("editor.wordOne") : t("editor.wordMany", { count: words })} ·{" "}
        {characters === 1 ? t("editor.charOne") : t("editor.charMany", { count: characters })}
      </p>
    </div>
  );
}
