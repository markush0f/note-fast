import { useState } from "react";
import {
  ICON_CATEGORIES,
  ITEM_ICONS,
  filterItemIcons,
  type IconCategory,
  type ItemIconId,
} from "./item-icons";
import { useI18n } from "../../../shared/i18n";
import Dialog from "../../../shared/ui/Dialog";
import ItemIcon from "./ItemIcon";
import { Search, Xmark } from "../../../shared/ui/icons";
import { Button } from "../../../shared/ui/ui";

interface Props {
  name: string;
  value?: ItemIconId;
  onSelect: (icon: ItemIconId | null) => void;
  onClose: () => void;
}

export default function IconPicker({ name, value, onSelect, onClose }: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<IconCategory | "all">("all");
  const results = filterItemIcons(query, category);
  return (
    <Dialog title={t("icons.title")} description={name} onClose={onClose}>
      <div className="mt-4 flex h-9 items-center gap-2 rounded border border-line px-2 text-muted focus-within:border-strong">
        <Search size={15} />
        <input
          className="min-w-0 flex-1 bg-transparent text-xs text-ink outline-none placeholder:text-muted"
          aria-label={t("icons.searchAria")}
          placeholder={t("icons.searchPlaceholder")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <Button
            variant="icon"
            aria-label={t("icons.clearSearch")}
            onClick={() => setQuery("")}
          >
            <Xmark size={14} />
          </Button>
        )}
      </div>
      <div className="my-3 flex items-center justify-between gap-2">
        <select
          className="max-w-45 rounded border border-line bg-surface px-2 py-1.5 text-xs text-secondary outline-none focus:border-strong"
          aria-label={t("icons.categoryAria")}
          value={category}
          onChange={(event) =>
            setCategory(event.target.value as IconCategory | "all")
          }
        >
          <option value="all">{t("icons.allCategories")}</option>
          {Object.entries(ICON_CATEGORIES).map(([id, label]) => (
            <option value={id} key={id}>
              {label}
            </option>
          ))}
        </select>
        <span className="text-[10px] text-muted" role="status">
          {t("icons.countOf", { shown: results.length, total: ITEM_ICONS.length })}
        </span>
      </div>
      <div
        className="max-h-[min(320px,40dvh)] overflow-y-auto overscroll-contain p-1 [scrollbar-width:thin]"
        role="group"
        aria-label={t("icons.availableAria")}
      >
        {results.length ? (
          <div className="grid grid-cols-5 gap-1.5">
            {results.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                aria-label={label}
                title={label}
                aria-pressed={value === id}
                className="flex aspect-square w-full cursor-pointer items-center justify-center rounded-md border border-transparent text-secondary hover:bg-hover aria-pressed:border-strong aria-pressed:bg-selection aria-pressed:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-strong"
                onClick={() => onSelect(id)}
              >
                <ItemIcon icon={id} kind="note" size={24} />
              </button>
            ))}
          </div>
        ) : (
          <p className="py-8 text-center text-xs text-muted">
            {t("icons.empty")}
          </p>
        )}
      </div>
      <div className="mt-5 flex justify-between gap-2">
        <Button variant="text" onClick={() => onSelect(null)}>
          {t("icons.resetDefault")}
        </Button>
        <Button onClick={onClose}>{t("common.cancel")}</Button>
      </div>
    </Dialog>
  );
}
