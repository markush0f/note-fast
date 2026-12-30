// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import CommandPalette from '../../../../../src/features/workspace/components/CommandPalette';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { createNotebook } from '../../../../../src/features/workspace/model/workspace';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

describe('CommandPalette (Ctrl+K)', () => {
  it('filters notes, supports keyboard navigation and executes selected note', async () => {
    const book = createNotebook('Trabajo');
    const noteA = { ...createNote(book.id), title: 'Arquitectura', content: '<p>Postgres y SQLite</p>', updatedAt: '2026-02-02T10:00:00.000Z' };
    const noteB = { ...createNote(book.id), title: 'Lista de compra', content: '<p>Café y pan</p>', updatedAt: '2026-02-01T10:00:00.000Z' };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const onSelectNote = vi.fn();
    const onSelectNotebook = vi.fn();
    const onClose = vi.fn();
    const runAction = vi.fn();

    try {
      await act(async () => {
        root.render(createElement(CommandPalette, {
          notes: [noteA, noteB],
          notebooks: [book],
          actions: [{ id: 'new', label: 'Nueva página', icon: null, run: runAction }],
          onSelectNote,
          onSelectNotebook,
          onClose,
        }));
      });

      const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
      expect(input).not.toBeNull();
      expect(document.body.textContent).toContain('Arquitectura');

      // Type a query matching noteB
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, 'compra');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(document.body.textContent).toContain('Lista de compra');

      // Press Enter to open matched note
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledOnce();
      expect(onSelectNote).toHaveBeenCalledWith(noteB);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });

  it('filters to commands only with ">" prefix and runs command on Enter', async () => {
    const book = createNotebook('Personal');
    const note = { ...createNote(book.id), title: 'Diario', content: '<p>Hola</p>' };
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const runTheme = vi.fn();
    const onClose = vi.fn();

    try {
      await act(async () => {
        root.render(createElement(CommandPalette, {
          notes: [note],
          notebooks: [book],
          actions: [
            { id: 'new', label: 'Nueva página', icon: null, run: vi.fn() },
            { id: 'theme', label: 'Cambiar a tema claro', keywords: 'apariencia', icon: null, run: runTheme },
          ],
          onSelectNote: vi.fn(),
          onSelectNotebook: vi.fn(),
          onClose,
        }));
      });

      const input = document.querySelector<HTMLInputElement>('[role="combobox"]')!;
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
        setter.call(input, '> tema');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      expect(document.body.textContent).not.toContain('Diario');
      expect(document.body.textContent).toContain('Cambiar a tema claro');

      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      });
      expect(onClose).toHaveBeenCalledOnce();
      expect(runTheme).toHaveBeenCalledOnce();
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
