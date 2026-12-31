import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";
import { useEditorState, type Editor } from "@tiptap/react";
import { Button } from "../../../shared/ui/ui";
import { useI18n } from "../../../shared/i18n";
import ToolbarPopover from "./ToolbarPopover";
import {
  hexToHsv,
  hsvToHex,
  isTextColor,
  normalizeHexColor,
  TEXT_COLORS,
} from "../formatting/text-format";

const RECENT_COLORS_KEY = "ntbk:recent-colors:v1";

function loadRecentColors(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_COLORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((c): c is string => typeof c === "string" && isTextColor(c)).slice(0, 6)
      : [];
  } catch {
    return [];
  }
}

function saveRecentColor(hex: string): string[] {
  const normalized = hex.toLowerCase();
  const next = [normalized, ...loadRecentColors().filter((c) => c !== normalized)].slice(0, 6);
  try {
    localStorage.setItem(RECENT_COLORS_KEY, JSON.stringify(next));
  } catch {
    /* ignore storage errors */
  }
  return next;
}

export default function ColorPickerPopover({
  editor,
  open,
  anchorRef,
  align,
  onDone,
}: {
  editor: Editor;
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  align: "left" | "right";
  onDone: () => void;
}) {
  const { t } = useI18n();
  const activeColor = useEditorState({
    editor,
    selector: ({ editor }) => {
      const value = editor.getAttributes("textStyle").color;
      return typeof value === "string" ? value : "";
    },
  });

  const initialHex = isTextColor(activeColor) ? activeColor.toLowerCase() : "#60a5fa";
  const [hsv, setHsv] = useState(() => hexToHsv(initialHex));
  const [hexInput, setHexInput] = useState(initialHex);
  const [recent, setRecent] = useState<string[]>(loadRecentColors);
  const svRef = useRef<HTMLDivElement>(null);
  const hueRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const nextHex = isTextColor(activeColor) ? activeColor.toLowerCase() : "#60a5fa";
    setHsv(hexToHsv(nextHex));
    setHexInput(nextHex);
    setRecent(loadRecentColors());
  }, [open, activeColor]);

  const currentHex = hsvToHex(hsv.h, hsv.s, hsv.v);

  const applyColor = (hex: string, close = false) => {
    if (!isTextColor(hex)) return;
    editor.chain().focus().setColor(hex).run();
    if (close) {
      setRecent(saveRecentColor(hex));
      onDone();
    }
  };

  const updateSvFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = svRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    const s = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const v = Math.max(0, Math.min(1, 1 - (event.clientY - rect.top) / rect.height));
    const next = { ...hsv, s, v };
    const hex = hsvToHex(next.h, next.s, next.v);
    setHsv(next);
    setHexInput(hex);
    applyColor(hex, false);
  };

  const updateHueFromPointer = (event: PointerEvent<HTMLDivElement>) => {
    const rect = hueRef.current?.getBoundingClientRect();
    if (!rect || !rect.width) return;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const h = Math.round(ratio * 359);
    const next = { ...hsv, h };
    const hex = hsvToHex(next.h, next.s, next.v);
    setHsv(next);
    setHexInput(hex);
    applyColor(hex, false);
  };

  const commitHexInput = () => {
    const normalized = normalizeHexColor(hexInput);
    if (!normalized) {
      setHexInput(currentHex);
      return;
    }
    setHsv(hexToHsv(normalized));
    setHexInput(normalized);
    applyColor(normalized, true);
  };

  return (
    <ToolbarPopover
      open={open}
      anchorRef={anchorRef}
      align={align}
      label={t("toolbar.textColor")}
    >
      <div className="w-56 space-y-2.5 p-1.5">
        {/* 2D Saturation / Brightness canvas */}
        <div
          ref={svRef}
          role="slider"
          aria-label="Saturación y brillo"
          aria-valuetext={currentHex}
          tabIndex={0}
          className="relative h-32 w-full cursor-crosshair touch-none border border-line select-none"
          style={{
            backgroundColor: `hsl(${hsv.h}, 100%, 50%)`,
            backgroundImage:
              "linear-gradient(to top, #000, transparent), linear-gradient(to right, #fff, transparent)",
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            updateSvFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.buttons & 1) updateSvFromPointer(event);
          }}
          onPointerUp={() => setRecent(saveRecentColor(currentHex))}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 border border-white shadow-[0_0_0_1px_#000]"
            style={{
              left: `${hsv.s * 100}%`,
              top: `${(1 - hsv.v) * 100}%`,
              backgroundColor: currentHex,
            }}
          />
        </div>

        {/* Hue spectrum slider */}
        <div
          ref={hueRef}
          role="slider"
          aria-label="Tono"
          aria-valuemin={0}
          aria-valuemax={359}
          aria-valuenow={hsv.h}
          tabIndex={0}
          className="relative h-3 w-full cursor-ew-resize touch-none border border-line select-none"
          style={{
            backgroundImage:
              "linear-gradient(to right, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)",
          }}
          onPointerDown={(event) => {
            event.preventDefault();
            event.currentTarget.setPointerCapture(event.pointerId);
            updateHueFromPointer(event);
          }}
          onPointerMove={(event) => {
            if (event.buttons & 1) updateHueFromPointer(event);
          }}
          onPointerUp={() => setRecent(saveRecentColor(currentHex))}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 border border-black bg-white"
            style={{ left: `${(hsv.h / 359) * 100}%` }}
          />
        </div>

        {/* Direct HEX input + live swatch */}
        <form
          className="flex items-center gap-1.5"
          onSubmit={(event) => {
            event.preventDefault();
            commitHexInput();
          }}
        >
          <span
            className="size-7 shrink-0 border border-line"
            style={{ backgroundColor: currentHex }}
            aria-hidden="true"
          />
          <input
            type="text"
            aria-label="Código hexadecimal"
            value={hexInput}
            maxLength={7}
            spellCheck={false}
            onChange={(event) => {
              const raw = event.target.value;
              setHexInput(raw);
              const valid = normalizeHexColor(raw);
              if (valid) {
                setHsv(hexToHsv(valid));
                applyColor(valid, false);
              }
            }}
            className="h-7 min-w-0 flex-1 border border-line bg-subtle px-2 font-mono text-xs text-ink outline-none focus:border-strong"
          />
          <Button variant="primary" type="submit" className="h-7 px-2.5! py-0!">
            {t("toolbar.colorApply")}
          </Button>
        </form>

        {/* Quick palette */}
        <div className="grid grid-cols-10 gap-1" role="group" aria-label={t("toolbar.colorPresets")}>
          {TEXT_COLORS.map((swatch) => (
            <button
              key={swatch.id}
              type="button"
              title={swatch.label}
              aria-label={swatch.label}
              aria-pressed={activeColor.toLowerCase() === swatch.id}
              className="h-5 w-full cursor-pointer border border-line aria-pressed:outline-2 aria-pressed:outline-offset-1 aria-pressed:outline-strong"
              style={{ backgroundColor: swatch.id }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setHsv(hexToHsv(swatch.id));
                setHexInput(swatch.id);
                applyColor(swatch.id, true);
              }}
            />
          ))}
        </div>

        {/* Recent custom colors */}
        {recent.length > 0 && (
          <div>
            <p className="mb-1 text-[10px] text-muted">{t("toolbar.colorRecent")}</p>
            <div className="flex flex-wrap gap-1">
              {recent.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  title={hex}
                  aria-label={`Color reciente ${hex}`}
                  className="size-5 cursor-pointer border border-line hover:border-strong"
                  style={{ backgroundColor: hex }}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setHsv(hexToHsv(hex));
                    setHexInput(hex);
                    applyColor(hex, true);
                  }}
                />
              ))}
            </div>
          </div>
        )}

        <Button
          variant="menu"
          className="border-t border-line py-1.5! pt-2!"
          disabled={!activeColor}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            editor.chain().focus().unsetColor().run();
            onDone();
          }}
        >
          {t("toolbar.colorReset")}
        </Button>
      </div>
    </ToolbarPopover>
  );
}
