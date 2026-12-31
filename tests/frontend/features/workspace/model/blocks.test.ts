// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  blockDataToChart,
  blockDataToSpreadsheet,
  blocksToCleanHtml,
  blocksToTipTapDoc,
  buildAssetLookup,
  extractTasksFromBlocks,
  tiptapDocToBlocks,
} from '../../../../../src/features/workspace/model/blocks';
import { blockHTML, newChart, newSpreadsheet } from '../../../../../src/features/editor/blocks/note-blocks';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { DEFAULT_NOTEBOOK_ID, DEFAULT_NOTEBOOK_NAME, migrateWorkspace, type Workspace } from '../../../../../src/features/workspace/model/workspace';
import { mergeWorkspaces } from '../../../../../src/features/workspace/model/workspace-merge';
import { computeWorkspaceDelta } from '../../../../../src/infrastructure/sync/offline-sync';
import { extractNoteInsight } from '../../../../../src/features/workspace/model/note-insights';

describe('normalized blocks, spreadsheets, and charts', () => {
  it('roundtrips TipTap doc to NoteBlock[] and extracts tasks cleanly', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { blockId: 'b-h1', level: 2 }, content: [{ type: 'text', text: 'Plan semanal' }] },
        {
          type: 'taskList',
          attrs: { blockId: 'b-tasks' },
          content: [
            { type: 'taskItem', attrs: { checked: false }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Revisar facturas' }] }] },
            { type: 'taskItem', attrs: { checked: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Enviar informe' }] }] },
          ],
        },
        { type: 'spreadsheetBlock', attrs: { blockId: 'b-sheet', id: 'sheet-1', payload: '' } },
      ],
    };

    const sheet = blockDataToSpreadsheet('sheet-1', 'n1', newSpreadsheet());
    const lookup = buildAssetLookup({ spreadsheets: [sheet], charts: [] });
    const blocks = tiptapDocToBlocks('n1', doc, lookup);

    expect(blocks.map(b => ({ id: b.id, type: b.blockType, pos: b.position }))).toEqual([
      { id: 'b-h1', type: 'heading', pos: 0 },
      { id: 'b-tasks', type: 'task_list', pos: 1 },
      { id: 'b-sheet', type: 'spreadsheet', pos: 2 },
    ]);

    const tasks = extractTasksFromBlocks(blocks);
    expect(tasks).toEqual([
      { text: 'Revisar facturas', checked: false },
      { text: 'Enviar informe', checked: true },
    ]);

    const restored = blocksToTipTapDoc(blocks);
    expect(restored.content).toHaveLength(3);
    expect(restored.content?.[2]).toMatchObject({ type: 'spreadsheetBlock', attrs: { id: 'sheet-1', blockId: 'b-sheet' } });

    const cleanHtml = blocksToCleanHtml(blocks);
    expect(cleanHtml).toContain('data-ntbk-block="spreadsheet" data-block-id="sheet-1"');
    expect(cleanHtml).not.toContain('data-ntbk-payload');

    const insight = extractNoteInsight({ id: 'n1', content: cleanHtml }, { blocks, assets: lookup });
    expect(insight.openTasks).toBe(1);
    expect(insight.spreadsheets).toHaveLength(1);
  });

  it('migrates legacy v4 embedded payloads into dedicated spreadsheets and charts collections', () => {
    const chart = newChart();
    const sheet = newSpreadsheet();
    const note = {
      ...createNote(DEFAULT_NOTEBOOK_ID),
      content: `<p>Intro</p>${blockHTML('chart', chart, 'c-legacy')}${blockHTML('spreadsheet', sheet, 's-legacy')}`,
    };
    const migrated = migrateWorkspace({
      version: 4,
      notebooks: [{ id: DEFAULT_NOTEBOOK_ID, name: DEFAULT_NOTEBOOK_NAME, description: '' }],
      notes: [note],
    })!;

    expect(migrated.version).toBe(5);
    expect(migrated.charts).toHaveLength(1);
    expect(migrated.charts?.[0].id).toBe('c-legacy');
    expect(migrated.spreadsheets).toHaveLength(1);
    expect(migrated.spreadsheets?.[0].id).toBe('s-legacy');
    expect(migrated.notes[0].content).not.toContain('data-ntbk-payload');
    expect(migrated.notes[0].content).toContain('data-block-id="c-legacy"');
    expect(migrated.notes[0].content).toContain('data-block-id="s-legacy"');
  });

  it('diffs blocks, spreadsheets, and charts independently in computeWorkspaceDelta and merges concurrently', () => {
    const note = createNote(DEFAULT_NOTEBOOK_ID);
    const sheet = blockDataToSpreadsheet('s1', note.id, newSpreadsheet());
    const chart = blockDataToChart('c1', note.id, newChart());
    const base: Workspace = {
      version: 5,
      notebooks: [{ id: DEFAULT_NOTEBOOK_ID, name: DEFAULT_NOTEBOOK_NAME, description: '' }],
      notes: [note],
      blocks: [
        { id: 'b1', noteId: note.id, parentId: null, position: 0, blockType: 'paragraph', props: {}, content: [{ type: 'text', text: 'Antes' }], plainText: 'Antes' },
        { id: 'b2', noteId: note.id, parentId: null, position: 1, blockType: 'spreadsheet', props: { refId: 's1' }, content: null, plainText: sheet.title },
      ],
      spreadsheets: [sheet],
      charts: [chart],
    };

    // Editing only paragraph b1 sends ONLY b1 in delta — never spreadsheets or charts
    const localProseEdit: Workspace = {
      ...base,
      blocks: [
        { ...base.blocks![0], content: [{ type: 'text', text: 'Después' }], plainText: 'Después' },
        base.blocks![1],
      ],
    };
    const proseDelta = computeWorkspaceDelta(base, localProseEdit);
    expect(proseDelta.blocks?.map(b => b.id)).toEqual(['b1']);
    expect(proseDelta.spreadsheets).toBeUndefined();
    expect(proseDelta.charts).toBeUndefined();

    // Editing only spreadsheet s1 on another device sends ONLY s1 in delta — never blocks
    const remoteSheetEdit: Workspace = {
      ...base,
      spreadsheets: [{ ...sheet, title: 'Hoja actualizada' }],
    };
    const sheetDelta = computeWorkspaceDelta(base, remoteSheetEdit);
    expect(sheetDelta.spreadsheets?.map(s => s.id)).toEqual(['s1']);
    expect(sheetDelta.blocks).toBeUndefined();

    // Three-way merge combines both edits without losing either
    const merged = mergeWorkspaces(base, localProseEdit, remoteSheetEdit);
    expect(merged.blocks?.find(b => b.id === 'b1')?.plainText).toBe('Después');
    expect(merged.spreadsheets?.[0].title).toBe('Hoja actualizada');
  });
});
