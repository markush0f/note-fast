// @vitest-environment jsdom
import { act, createElement, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import NoteEditor from '../../../../../src/features/editor/components/NoteEditor';
import { createNote } from '../../../../../src/features/workspace/model/notes';

it('monta en StrictMode e inserta un bloque sin perder el documento', async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const onChange = vi.fn();
  const note = { ...createNote(), content: '<p>Texto conservado</p>' };
  const render = (spacing: 'normal' | 'compact') => act(async () => root.render(createElement(StrictMode, {}, createElement(NoteEditor, {
    note, spacing, onChange, onTitleChange: vi.fn(), toolbarPosition: 'top-left', onToolbarPositionChange: vi.fn(), notes: [note], onOpenNote: vi.fn(), checkBlockContent: () => null,
  }))));
  try {
    await render('normal');
    const editor = host.querySelector('.tiptap');
    expect(editor?.textContent).toContain('Texto conservado');
    expect(editor?.closest('[data-editor-spacing]')?.getAttribute('data-editor-spacing')).toBe('normal');
    await render('compact');
    expect(host.querySelector('.tiptap')).toBe(editor);
    expect(editor?.closest('[data-editor-spacing]')?.getAttribute('data-editor-spacing')).toBe('compact');
    expect(onChange).not.toHaveBeenCalled();
    const railButton = (label: string) => host.querySelector<HTMLButtonElement>(`[role="toolbar"] [aria-label="${label}"]`)!;
    await act(async () => railButton('Aumentar tamaño de texto').click());
    expect(railButton('Tamaño de fuente').textContent).toBe('16');
    await act(async () => railButton('Reducir tamaño de texto').click());
    expect(railButton('Tamaño de fuente').textContent).toBe('15');
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="Insertar"]')!.click());
    const button = (label: string) => [...document.querySelectorAll('button')].find(el => el.getAttribute('aria-label') === label || el.textContent === label)!;
    await act(async () => button('Gráfica').click());
    await vi.waitFor(() => expect(button('Aplicar')).toBeTruthy());
    expect(onChange).not.toHaveBeenCalled();
    await act(async () => button('Aplicar').click());
    expect(onChange).toHaveBeenCalled();
    expect(onChange.mock.calls.at(-1)![0]).toContain('data-ntbk-block="chart"');
    expect(onChange.mock.calls.at(-1)![0]).toContain('Texto conservado');
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});

it('reutiliza la instancia de TipTap al cambiar de nota sin mezclar contenido', async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = document.createElement('div'); document.body.append(host);
  const root = createRoot(host);
  const noteA = { ...createNote(), id: 'note-a', title: 'A', content: '<p>Primera nota</p>' };
  const noteB = { ...createNote(), id: 'note-b', title: 'B', content: '<p>Segunda nota</p>' };
  const renderNote = (current: typeof noteA, onChange: (html: string) => void) => act(async () => root.render(createElement(NoteEditor, {
    note: current, spacing: 'normal', onChange, onTitleChange: vi.fn(), toolbarPosition: 'top-right', onToolbarPositionChange: vi.fn(), notes: [noteA, noteB], onOpenNote: vi.fn(), checkBlockContent: () => null,
  })));
  try {
    const onChangeA = vi.fn();
    await renderNote(noteA, onChangeA);
    const editorEl = host.querySelector('.tiptap');
    expect(editorEl?.textContent).toContain('Primera nota');

    const onChangeB = vi.fn();
    await renderNote(noteB, onChangeB);
    expect(host.querySelector('.tiptap')).toBe(editorEl);
    expect(editorEl?.textContent).toContain('Segunda nota');
    expect(onChangeA).not.toHaveBeenCalled();
    expect(onChangeB).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals();
  }
});
