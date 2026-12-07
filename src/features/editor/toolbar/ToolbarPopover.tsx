import {
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";

interface Props {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  align: "left" | "right";
  label: string;
  children: ReactNode;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}

export default function ToolbarPopover({
  open,
  anchorRef,
  align,
  label,
  children,
  onKeyDown,
}: Props) {
  const [box, setBox] = useState<{
    left: number;
    top: number;
    above: boolean;
    maxHeight: number;
  } | null>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = anchorRef.current;
      if (!anchor) return;
      const rect = anchor.getBoundingClientRect();
      const width = 248;
      const above = Boolean(anchor.closest('[data-toolbar-orientation="horizontal"]'));
      const viewport = window.visualViewport;
      const preferred = above ? rect.left : align === 'right' ? rect.right + 8 : rect.left - width - 8;
      const maxHeight = above
        ? Math.min(360, Math.max(0, rect.top - (viewport?.offsetTop ?? 0) - 16))
        : Math.min(360, window.innerHeight - 16);
      setBox({
        left: Math.max(8, Math.min(preferred, window.innerWidth - width - 8)),
        top: above ? rect.top - 8 : Math.max(8, Math.min(rect.top, window.innerHeight - 8 - 120)),
        maxHeight, above,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    window.visualViewport?.addEventListener('resize', place);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      window.visualViewport?.removeEventListener('resize', place);
    };
  }, [open, align, anchorRef]);

  if (!box) return null;
  return createPortal(
    <div
      data-toolbar-popover
      role="group"
      aria-label={label}
      hidden={!open}
      onKeyDown={onKeyDown}
      style={{ left: box.left, top: box.top, maxHeight: box.maxHeight, transform: box.above ? 'translateY(-100%)' : undefined }}
      className="fixed z-50 w-[248px] overflow-y-auto rounded-xl border border-line bg-surface p-1.5 shadow-lg shadow-black/10"
    >
      {children}
    </div>,
    document.body,
  );
}
