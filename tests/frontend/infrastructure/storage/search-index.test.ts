// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildFtsQuery, cachedPlainText } from '../../../../src/infrastructure/storage/search-index';
import { computeWorkspaceDelta } from '../../../../src/infrastructure/sync/offline-sync';
import { createNote } from '../../../../src/features/workspace/model/notes';
import { DEFAULT_NOTEBOOK_ID, DEFAULT_NOTEBOOK_NAME, type Workspace } from '../../../../src/features/workspace/model/workspace';

describe('search-index & workspace delta', () => {
  it('builds safe FTS5 prefix queries from user text', () => {
    expect(buildFtsQuery('  presupuesto   anual  ')).toBe('"presupuesto"* AND "anual"*');
    expect(buildFtsQuery('foo"bar* (test)')).toBe('"foobar"* AND "test"*');
    expect(buildFtsQuery('   ')).toBe('');
  });

  it('caches extracted plain text until note content changes', () => {
    const note = { id: 'n-cache-1', content: '<p>Hola <strong>mundo</strong></p>' };
    expect(cachedPlainText(note)).toBe('Hola mundo');
    expect(cachedPlainText(note)).toBe('Hola mundo');
    expect(cachedPlainText({ id: 'n-cache-1', content: '<p>Actualizado</p>' })).toBe('Actualizado');
  });

  it('computes minimal delta containing only modified/deleted notes and notebooks', () => {
    const n1 = { ...createNote(DEFAULT_NOTEBOOK_ID), id: 'n1', title: 'Uno', content: '<p>A</p>' };
    const n2 = { ...createNote(DEFAULT_NOTEBOOK_ID), id: 'n2', title: 'Dos', content: '<p>B</p>' };
    const base: Workspace = {
      version: 4,
      notebooks: [{ id: DEFAULT_NOTEBOOK_ID, name: DEFAULT_NOTEBOOK_NAME, description: '' }],
      notes: [n1, n2],
      theme: 'light',
    };
    const next: Workspace = {
      ...base,
      notes: [{ ...n1, title: 'Uno editado' }],
    };

    const delta = computeWorkspaceDelta(base, next);
    expect(delta.notes?.map(n => n.id)).toEqual(['n1']);
    expect(delta.deletedNoteIds).toEqual(['n2']);
    expect(delta.notebooks).toBeUndefined();
    expect(delta.settings).toBeUndefined();
  });
});
