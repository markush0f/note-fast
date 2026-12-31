import { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useEditorState, type Editor } from "@tiptap/react";
import { Trash } from "../../../shared/ui/icons";
import { useI18n } from "../../../shared/i18n";

interface Props {
  editor: Editor;
}

const barButtonClass =
  "inline-flex h-7 shrink-0 cursor-pointer items-center gap-1 px-2 text-[11px] font-medium text-secondary transition-colors hover:bg-hover hover:text-ink aria-pressed:bg-selection aria-pressed:text-ink focus-visible:outline-2 focus-visible:outline-strong disabled:cursor-default disabled:opacity-35";

function findActiveTableElement(editor: Editor): HTMLElement | null {
  if (editor.isDestroyed) return null;
  try {
    const domAtPos = editor.view.domAtPos(editor.state.selection.from);
    const node = domAtPos.node;
    const element =
      node instanceof HTMLElement ? node : node.parentElement;
    return element?.closest(".tableWrapper, table") as HTMLElement | null;
  } catch {
    return null;
  }
}

export default function TableControls({ editor }: Props) {
  const { t } = useI18n();
  const barRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; top: number } | null>(null);

  const state = useEditorState({
    editor,
    selector: ({ editor }) => {
      if (!editor || editor.isDestroyed) {
        return {
          active: false,
          from: 0,
          canAddRowBefore: false,
          canAddRowAfter: false,
          canDeleteRow: false,
          canAddColBefore: false,
          canAddColAfter: false,
          canDeleteCol: false,
          canMerge: false,
          canSplit: false,
          canToggleHeader: false,
          headerActive: false,
        };
      }
      const active = editor.isActive("table");
      if (!active) {
        return {
          active: false,
          from: editor.state.selection.from,
          canAddRowBefore: false,
          canAddRowAfter: false,
          canDeleteRow: false,
          canAddColBefore: false,
          canAddColAfter: false,
          canDeleteCol: false,
          canMerge: false,
          canSplit: false,
          canToggleHeader: false,
          headerActive: false,
        };
      }
      return {
        active: true,
        from: editor.state.selection.from,
        canAddRowBefore: editor.can().addRowBefore(),
        canAddRowAfter: editor.can().addRowAfter(),
        canDeleteRow: editor.can().deleteRow(),
        canAddColBefore: editor.can().addColumnBefore(),
        canAddColAfter: editor.can().addColumnAfter(),
        canDeleteCol: editor.can().deleteColumn(),
        canMerge: editor.can().mergeCells(),
        canSplit: editor.can().splitCell(),
        canToggleHeader: editor.can().toggleHeaderRow(),
        headerActive: editor.isActive("tableHeader"),
      };
    },
  });

  useLayoutEffect(() => {
    if (!state.active) {
      setBox(null);
      return;
    }
    const place = () => {
      const tableEl = findActiveTableElement(editor);
      if (!tableEl) {
        setBox(null);
        return;
      }
      const rect = tableEl.getBoundingClientRect();
      const scroller = editor.view.dom.closest("[data-document-scroll]");
      const bounds = scroller?.getBoundingClientRect();
      const hasBounds = Boolean(bounds && bounds.height > 0);
      const minTop = hasBounds ? bounds!.top + 8 : 8;
      const maxBottom = hasBounds ? bounds!.bottom - 8 : window.innerHeight - 8;
      if (hasBounds && (rect.bottom < minTop || rect.top > maxBottom)) {
        setBox(null);
        return;
      }
      const barWidth = barRef.current?.offsetWidth ?? 440;
      const barHeight = barRef.current?.offsetHeight ?? 36;
      const top = Math.max(minTop, rect.top - barHeight - 6);
      const minLeft = Math.max(8, hasBounds ? bounds!.left : 8);
      const maxLeft = Math.max(minLeft, window.innerWidth - barWidth - 8);
      const left = Math.max(minLeft, Math.min(rect.left, maxLeft));
      setBox({ left, top });
    };
    place();
    const frame = requestAnimationFrame(place);
    const scroller = editor.view.dom.closest("[data-document-scroll]");
    scroller?.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      cancelAnimationFrame(frame);
      scroller?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [editor, state.active, state.from]);

  if (!state.active || !box) return null;

  const canMergeOrSplit = state.canMerge || state.canSplit;

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t("table.controlsAria")}
      className="motion-menu fixed z-40 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-0.5 border border-strong bg-surface/95 p-0.5 text-ink shadow-lg shadow-black/20 backdrop-blur-md"
      style={{ left: box.left, top: box.top }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <button
        type="button"
        className={barButtonClass}
        title={t("table.addRowBeforeAria")}
        aria-label={t("table.addRowBeforeAria")}
        disabled={!state.canAddRowBefore}
        onClick={() => editor.chain().focus().addRowBefore().run()}
      >
        {t("table.addRowBefore")}
      </button>
      <button
        type="button"
        className={barButtonClass}
        title={t("table.addRowAfterAria")}
        aria-label={t("table.addRowAfterAria")}
        disabled={!state.canAddRowAfter}
        onClick={() => editor.chain().focus().addRowAfter().run()}
      >
        {t("table.addRowAfter")}
      </button>
      <button
        type="button"
        className={barButtonClass}
        title={t("table.deleteRowAria")}
        aria-label={t("table.deleteRowAria")}
        disabled={!state.canDeleteRow}
        onClick={() => editor.chain().focus().deleteRow().run()}
      >
        {t("table.deleteRow")}
      </button>

      <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

      <button
        type="button"
        className={barButtonClass}
        title={t("table.addColBeforeAria")}
        aria-label={t("table.addColBeforeAria")}
        disabled={!state.canAddColBefore}
        onClick={() => editor.chain().focus().addColumnBefore().run()}
      >
        {t("table.addColBefore")}
      </button>
      <button
        type="button"
        className={barButtonClass}
        title={t("table.addColAfterAria")}
        aria-label={t("table.addColAfterAria")}
        disabled={!state.canAddColAfter}
        onClick={() => editor.chain().focus().addColumnAfter().run()}
      >
        {t("table.addColAfter")}
      </button>
      <button
        type="button"
        className={barButtonClass}
        title={t("table.deleteColAria")}
        aria-label={t("table.deleteColAria")}
        disabled={!state.canDeleteCol}
        onClick={() => editor.chain().focus().deleteColumn().run()}
      >
        {t("table.deleteCol")}
      </button>

      <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

      <button
        type="button"
        className={barButtonClass}
        title={t("table.headerRowAria")}
        aria-label={t("table.headerRowAria")}
        aria-pressed={state.headerActive}
        disabled={!state.canToggleHeader}
        onClick={() => editor.chain().focus().toggleHeaderRow().run()}
      >
        {t("table.headerRow")}
      </button>
      {canMergeOrSplit && (
        <button
          type="button"
          className={barButtonClass}
          title={state.canMerge ? t("table.mergeAria") : t("table.splitAria")}
          aria-label={state.canMerge ? t("table.mergeAria") : t("table.splitAria")}
          onClick={() => editor.chain().focus().mergeOrSplit().run()}
        >
          {state.canMerge ? t("table.merge") : t("table.split")}
        </button>
      )}

      <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

      <button
        type="button"
        className="inline-flex size-7 shrink-0 cursor-pointer items-center justify-center text-muted transition-colors hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-strong"
        title={t("table.deleteTable")}
        aria-label={t("table.deleteTable")}
        onClick={() => editor.chain().focus().deleteTable().run()}
      >
        <Trash size={14} />
      </button>
    </div>,
    document.body,
  );
}
