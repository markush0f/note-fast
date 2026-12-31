import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import {
  Calendar,
  Code,
  Link,
  List,
  MediaImage,
  NumberedListLeft,
  Quote,
  StatsUpSquare,
  Table2Columns,
  TaskList,
} from "../../../shared/ui/icons";
import type { SlashSuggestion } from "../extensions/slash-command-extension";
import { useI18n } from "../../../shared/i18n";
import type {
  SlashCommandId,
  SlashCommandItem,
} from "./slash-commands";

interface Props {
  editor: Editor;
  items: SlashCommandItem[];
  suggestion: SlashSuggestion;
  activeIndex: number;
  onActiveIndexChange: (index: number) => void;
  onPick: (item: SlashCommandItem) => void;
  onClose: () => void;
}

function HeadingBadge({ level }: { level: 1 | 2 | 3 }) {
  return (
    <span
      aria-hidden="true"
      className="font-mono text-[11px] font-semibold tracking-tight leading-none"
    >
      H{level}
    </span>
  );
}

function DividerIcon() {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      aria-hidden="true"
      focusable="false"
    >
      <line x1="3" y1="12" x2="21" y2="12" />
    </svg>
  );
}

function TableGridIcon() {
  return (
    <svg
      width={15}
      height={15}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="4" width="18" height="16" />
      <line x1="3" y1="10" x2="21" y2="10" />
      <line x1="3" y1="15" x2="21" y2="15" />
      <line x1="9" y1="4" x2="9" y2="20" />
      <line x1="15" y1="4" x2="15" y2="20" />
    </svg>
  );
}

function commandIcon(id: SlashCommandId): ReactNode {
  switch (id) {
    case "heading1":
      return <HeadingBadge level={1} />;
    case "heading2":
      return <HeadingBadge level={2} />;
    case "heading3":
      return <HeadingBadge level={3} />;
    case "bulletList":
      return <List size={15} />;
    case "orderedList":
      return <NumberedListLeft size={15} />;
    case "taskList":
      return <TaskList size={15} />;
    case "blockquote":
      return <Quote size={15} />;
    case "codeBlock":
      return <Code size={15} />;
    case "horizontalRule":
      return <DividerIcon />;
    case "table":
      return <TableGridIcon />;
    case "chart":
      return <StatsUpSquare size={15} />;
    case "spreadsheet":
      return <Table2Columns size={15} />;
    case "attachment":
      return <MediaImage size={15} />;
    case "noteLink":
      return <Link size={15} />;
    case "date":
      return <Calendar size={15} />;
  }
}

export default function SlashCommandMenu({
  editor,
  items,
  suggestion,
  activeIndex,
  onActiveIndexChange,
  onPick,
  onClose,
}: Props) {
  const { t } = useI18n();
  const menuRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ left: number; top: number; maxHeight: number } | null>(null);

  useLayoutEffect(() => {
    const place = () => {
      if (editor.isDestroyed) return;
      const pos = Math.min(suggestion.from, editor.state.doc.content.size);
      let coords: { left: number; top: number; bottom: number };
      try {
        coords = editor.view.coordsAtPos(pos);
      } catch {
        return;
      }
      const width = 288;
      const preferredHeight = 320;
      const margin = 8;
      const gap = 6;
      const spaceBelow = window.innerHeight - coords.bottom - margin - gap;
      const spaceAbove = coords.top - margin - gap;
      const openAbove = spaceBelow < 200 && spaceAbove > spaceBelow;
      const maxHeight = Math.max(
        140,
        Math.min(preferredHeight, openAbove ? spaceAbove : spaceBelow),
      );
      const top = openAbove
        ? Math.max(margin, coords.top - gap - maxHeight)
        : Math.max(margin, coords.bottom + gap);
      const left = Math.max(
        margin,
        Math.min(coords.left, window.innerWidth - width - margin),
      );
      setBox({ left, top, maxHeight });
    };
    place();
    const scroller = editor.view.dom.closest("[data-document-scroll]");
    scroller?.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      scroller?.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, [editor, suggestion.from, suggestion.to, suggestion.query]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) {
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [onClose]);

  useEffect(() => {
    const option = menuRef.current?.querySelector<HTMLElement>(
      `[data-slash-index="${activeIndex}"]`,
    );
    option?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, items.length]);

  if (!box) return null;

  const groups: { group: string; entries: { item: SlashCommandItem; index: number }[] }[] = [];
  items.forEach((item, index) => {
    const existing = groups.find((entry) => entry.group === item.group);
    if (existing) existing.entries.push({ item, index });
    else groups.push({ group: item.group, entries: [{ item, index }] });
  });

  return createPortal(
    <div
      ref={menuRef}
      role="listbox"
      aria-label={t("slash.menuAria")}
      className="motion-menu fixed z-50 flex w-72 flex-col overflow-hidden border border-strong bg-surface text-ink shadow-xl shadow-black/20"
      style={{ left: box.left, top: box.top, maxHeight: box.maxHeight }}
    >
      <div className="min-h-0 flex-1 overflow-y-auto py-1 [scrollbar-width:thin]">
        {items.length === 0 ? (
          <p role="status" className="px-3 py-4 text-center text-xs text-muted">
            {t("slash.empty", { query: suggestion.query })}
          </p>
        ) : (
          groups.map(({ group, entries }, groupIndex) => (
            <div
              key={group}
              className={groupIndex > 0 ? "mt-1 border-t border-line pt-1" : undefined}
            >
              <div className="px-3 py-1 text-[10px] font-medium tracking-wide text-muted uppercase">
                {group}
              </div>
              {entries.map(({ item, index }) => {
                const active = index === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    data-slash-id={item.id}
                    data-slash-index={index}
                    aria-selected={active}
                    className={`flex w-full cursor-pointer items-center gap-2.5 border-l-2 px-2.5 py-1.5 text-left transition-colors ${
                      active
                        ? "border-primary bg-selection text-ink"
                        : "border-transparent text-secondary hover:bg-hover/60 hover:text-ink"
                    }`}
                    onMouseEnter={() => onActiveIndexChange(index)}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onPick(item)}
                  >
                    <span
                      className={`flex size-7 shrink-0 items-center justify-center border ${
                        active
                          ? "border-strong bg-surface text-ink"
                          : "border-line bg-subtle text-muted"
                      }`}
                    >
                      {commandIcon(item.id)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-xs font-medium leading-tight">
                        {item.label}
                      </span>
                      <span className="block truncate text-[11px] leading-tight text-muted">
                        {item.description}
                      </span>
                    </span>
                    {item.hint && (
                      <kbd className="shrink-0 border border-line bg-subtle px-1.5 py-0.5 font-mono text-[10px] text-muted">
                        {item.hint}
                      </kbd>
                    )}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      <div className="flex items-center justify-between border-t border-line bg-subtle px-3 py-1.5 text-[10px] text-muted">
        <span>{t("slash.footer")}</span>
        <span>Esc</span>
      </div>
    </div>,
    document.body,
  );
}
