import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

const TOP_LEVEL_BLOCK_TYPES = [
  'paragraph',
  'heading',
  'bulletList',
  'orderedList',
  'taskList',
  'blockquote',
  'codeBlock',
  'horizontalRule',
  'table',
  'attachment',
  'chartBlock',
  'spreadsheetBlock',
];

const BLOCK_ID_KEY = new PluginKey('ntbkBlockId');

/**
 * Assigns a stable UUID (`blockId`) to every top-level block in the TipTap document.
 * Preserves IDs across edits and guarantees uniqueness when blocks are split or pasted.
 */
export const BlockId = Extension.create({
  name: 'blockId',
  addGlobalAttributes() {
    return [
      {
        types: TOP_LEVEL_BLOCK_TYPES,
        attributes: {
          blockId: {
            default: null,
            parseHTML: element => element.getAttribute('data-ntbk-bid'),
            renderHTML: attributes =>
              typeof attributes.blockId === 'string' && attributes.blockId
                ? { 'data-ntbk-bid': attributes.blockId }
                : {},
          },
        },
      },
    ];
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: BLOCK_ID_KEY,
        appendTransaction(transactions, _oldState, newState) {
          if (!transactions.some(tr => tr.docChanged)) return null;
          const seen = new Set<string>();
          let tr = newState.tr;
          let modified = false;
          newState.doc.forEach((node, pos) => {
            if (!TOP_LEVEL_BLOCK_TYPES.includes(node.type.name)) return;
            const current = typeof node.attrs.blockId === 'string' ? node.attrs.blockId : '';
            if (!current || seen.has(current)) {
              const id = crypto.randomUUID();
              seen.add(id);
              tr = tr.setNodeMarkup(pos, undefined, { ...node.attrs, blockId: id });
              modified = true;
            } else {
              seen.add(current);
            }
          });
          if (!modified) return null;
          tr.setMeta('addToHistory', false);
          return tr;
        },
      }),
    ];
  },
});
