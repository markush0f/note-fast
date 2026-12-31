import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { findNoteLinkQuery } from "../links/note-links";
import { findSlashQuery, type SlashQuery } from "../slash/slash-commands";

export interface SlashSuggestion extends SlashQuery {
  from: number;
  to: number;
}

export const SlashCommand = Extension.create<{
  onSuggest: (suggestion: SlashSuggestion | null) => void;
}>({
  name: "slashCommand",
  addOptions() {
    return { onSuggest: () => undefined };
  },
  addProseMirrorPlugins() {
    const onSuggest = this.options.onSuggest;
    let last = "";
    const publish = (suggestion: SlashSuggestion | null) => {
      const key = suggestion
        ? `${suggestion.from}:${suggestion.to}:${suggestion.query}`
        : "";
      if (key === last) return;
      last = key;
      queueMicrotask(() => onSuggest(suggestion));
    };
    return [
      new Plugin({
        key: new PluginKey("slashCommandSuggest"),
        view() {
          return {
            update(view) {
              const selection = view.state.selection;
              if (!selection.empty) {
                publish(null);
                return;
              }
              const $from = selection.$from;
              if ($from.parent.type.name === "codeBlock") {
                publish(null);
                return;
              }
              const inInlineCode = $from
                .marks()
                .some((mark) => mark.type.name === "code");
              if (inInlineCode) {
                publish(null);
                return;
              }
              const before = $from.parent.textBetween(
                0,
                $from.parentOffset,
                undefined,
                "\ufffc",
              );
              if (findNoteLinkQuery(before)) {
                publish(null);
                return;
              }
              const match = findSlashQuery(before);
              publish(
                match
                  ? {
                      ...match,
                      from: selection.from - match.length,
                      to: selection.from,
                    }
                  : null,
              );
            },
            destroy() {
              publish(null);
            },
          };
        },
      }),
    ];
  },
});
