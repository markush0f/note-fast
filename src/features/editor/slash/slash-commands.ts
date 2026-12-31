import {
  DEFAULT_LANGUAGE,
  translate,
  type Language,
  type TranslationKey,
} from "../../../shared/i18n";

export interface SlashQuery {
  query: string;
  length: number;
}

export type SlashCommandId =
  | "heading1"
  | "heading2"
  | "heading3"
  | "bulletList"
  | "orderedList"
  | "taskList"
  | "blockquote"
  | "codeBlock"
  | "horizontalRule"
  | "table"
  | "chart"
  | "spreadsheet"
  | "attachment"
  | "noteLink"
  | "date";

export type SlashCommandGroupKey = "text" | "insert";

export interface SlashCommandItem {
  id: SlashCommandId;
  groupKey: SlashCommandGroupKey;
  group: string;
  label: string;
  description: string;
  keywords: string;
  hint?: string;
}

interface SlashCommandSpec {
  id: SlashCommandId;
  groupKey: SlashCommandGroupKey;
  labelKey: TranslationKey;
  descKey: TranslationKey;
  kwKey: TranslationKey;
  hint?: string;
}

const SLASH_SPECS: readonly SlashCommandSpec[] = [
  { id: "heading1", groupKey: "text", labelKey: "slash.heading1.label", descKey: "slash.heading1.desc", kwKey: "slash.heading1.kw", hint: "#" },
  { id: "heading2", groupKey: "text", labelKey: "slash.heading2.label", descKey: "slash.heading2.desc", kwKey: "slash.heading2.kw", hint: "##" },
  { id: "heading3", groupKey: "text", labelKey: "slash.heading3.label", descKey: "slash.heading3.desc", kwKey: "slash.heading3.kw", hint: "###" },
  { id: "bulletList", groupKey: "text", labelKey: "slash.bulletList.label", descKey: "slash.bulletList.desc", kwKey: "slash.bulletList.kw", hint: "-" },
  { id: "orderedList", groupKey: "text", labelKey: "slash.orderedList.label", descKey: "slash.orderedList.desc", kwKey: "slash.orderedList.kw", hint: "1." },
  { id: "taskList", groupKey: "text", labelKey: "slash.taskList.label", descKey: "slash.taskList.desc", kwKey: "slash.taskList.kw", hint: "[]" },
  { id: "blockquote", groupKey: "text", labelKey: "slash.blockquote.label", descKey: "slash.blockquote.desc", kwKey: "slash.blockquote.kw", hint: ">" },
  { id: "codeBlock", groupKey: "text", labelKey: "slash.codeBlock.label", descKey: "slash.codeBlock.desc", kwKey: "slash.codeBlock.kw", hint: "```" },
  { id: "horizontalRule", groupKey: "text", labelKey: "slash.horizontalRule.label", descKey: "slash.horizontalRule.desc", kwKey: "slash.horizontalRule.kw", hint: "---" },
  { id: "table", groupKey: "insert", labelKey: "slash.table.label", descKey: "slash.table.desc", kwKey: "slash.table.kw" },
  { id: "chart", groupKey: "insert", labelKey: "slash.chart.label", descKey: "slash.chart.desc", kwKey: "slash.chart.kw" },
  { id: "spreadsheet", groupKey: "insert", labelKey: "slash.spreadsheet.label", descKey: "slash.spreadsheet.desc", kwKey: "slash.spreadsheet.kw" },
  { id: "attachment", groupKey: "insert", labelKey: "slash.attachment.label", descKey: "slash.attachment.desc", kwKey: "slash.attachment.kw" },
  { id: "noteLink", groupKey: "insert", labelKey: "slash.noteLink.label", descKey: "slash.noteLink.desc", kwKey: "slash.noteLink.kw", hint: "[[" },
  { id: "date", groupKey: "insert", labelKey: "slash.date.label", descKey: "slash.date.desc", kwKey: "slash.date.kw" },
];

export function getSlashCommands(language: Language = DEFAULT_LANGUAGE): SlashCommandItem[] {
  return SLASH_SPECS.map((spec) => ({
    id: spec.id,
    groupKey: spec.groupKey,
    group: translate(
      language,
      spec.groupKey === "text" ? "slash.group.text" : "slash.group.insert",
    ),
    label: translate(language, spec.labelKey),
    description: translate(language, spec.descKey),
    keywords: translate(language, spec.kwKey),
    hint: spec.hint,
  }));
}

export const SLASH_COMMANDS: readonly SlashCommandItem[] = getSlashCommands(DEFAULT_LANGUAGE);

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Matches a `/` command trigger at the start of a block or right after whitespace.
 * Ignores URLs (`https://...`), dates (`12/05`), paths (`a/b`), or a bare `/ ` followed by space.
 */
export function findSlashQuery(textBefore: string): SlashQuery | null {
  const start = textBefore.lastIndexOf("/");
  if (start < 0) return null;
  if (start > 0 && !/\s/u.test(textBefore[start - 1])) return null;
  const query = textBefore.slice(start + 1);
  if (query.length > 40) return null;
  if (/^\s/u.test(query) || query.includes("/")) return null;
  return { query, length: textBefore.length - start };
}

export function filterSlashCommands(
  query: string,
  language: Language = DEFAULT_LANGUAGE,
): SlashCommandItem[] {
  const commands = getSlashCommands(language);
  const search = normalize(query.trim());
  if (!search) return commands;
  const tokens = search.split(/\s+/u).filter(Boolean);

  return commands
    .map((item, index) => {
      const label = normalize(item.label);
      const haystack = normalize(
        `${item.label} ${item.description} ${item.keywords}`,
      );
      if (!tokens.every((token) => haystack.includes(token))) return null;
      const score = label.startsWith(search)
        ? 0
        : label.includes(search)
          ? 1
          : normalize(item.keywords)
                .split(" ")
                .some((k) => k.startsWith(search))
            ? 2
            : 3;
      return { item, score, index };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
}
