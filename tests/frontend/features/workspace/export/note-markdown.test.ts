// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { blockHTML, newChart, newSpreadsheet } from '../../../../../src/features/editor/blocks/note-blocks';
import { createNote } from '../../../../../src/features/workspace/model/notes';
import { cachedMarkdown, formatNoteMarkdown, htmlToMarkdown } from '../../../../../src/features/workspace/export/note-markdown';

describe('note-markdown projection for AI agents', () => {
  it('converts TipTap HTML structure, formatting, task lists, code, links and attachments', () => {
    const html = [
      '<h2>Resumen</h2>',
      '<p>Texto con <strong>negrita</strong>, <em>cursiva</em>, <code>codigo()</code> y <a href="https://example.com">enlace</a>.</p>',
      '<blockquote><p>Una cita importante</p></blockquote>',
      '<ul data-type="taskList">',
      '<li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>Hecho</p></div></li>',
      '<li data-type="taskItem" data-checked="false"><label><input type="checkbox"></label><div><p>Pendiente</p></div></li>',
      '</ul>',
      '<pre><code class="language-ts">const x = 1;</code></pre>',
      '<figure data-attachment-id="11111111-1111-4111-8111-111111111111" data-name="factura.pdf" data-type="application/pdf"></figure>',
      '<figure data-attachment-id="22222222-2222-4222-8222-222222222222" data-name="captura.png" data-type="image/png"></figure>',
    ].join('');

    const md = htmlToMarkdown(html);
    expect(md).toContain('## Resumen');
    expect(md).toContain('Texto con **negrita**, *cursiva*, `codigo()` y [enlace](https://example.com).');
    expect(md).toContain('> Una cita importante');
    expect(md).toContain('- [x] Hecho');
    expect(md).toContain('- [ ] Pendiente');
    expect(md).toContain('```ts\nconst x = 1;\n```');
    expect(md).toContain('[factura.pdf](ntbk://attachment/11111111-1111-4111-8111-111111111111)');
    expect(md).toContain('![captura.png](ntbk://attachment/22222222-2222-4222-8222-222222222222)');
  });

  it('renders chart and Univer spreadsheet blocks as readable Markdown tables', () => {
    const chart = newChart();
    const sheet = newSpreadsheet();
    const firstSheetId = sheet.workbook.sheetOrder[0];
    sheet.workbook.sheets[firstSheetId].cellData = {
      0: { 0: { v: 'Mes' }, 1: { v: 'Ingresos' } },
      1: { 0: { v: 'Enero' }, 1: { v: 1200 } },
      2: { 0: { v: 'Febrero' }, 1: { v: 1850 } },
    };

    const html = `${blockHTML('chart', chart)}${blockHTML('spreadsheet', sheet)}`;
    const md = htmlToMarkdown(html);

    expect(md).toContain('### Gráfica (bar)');
    expect(md).toContain('| Etiqueta | Serie 1 |');
    expect(md).toContain('| Enero | 10 |');
    expect(md).toContain('### Hoja de cálculo');
    expect(md).toContain('| Mes | Ingresos |');
    expect(md).toContain('| Febrero | 1850 |');
  });

  it('formats a complete standalone Markdown document with YAML frontmatter and caches conversions', () => {
    const note = {
      ...createNote('book-1'),
      id: 'note-1',
      title: 'Plan Q1',
      favorite: true,
      content: '<p>Objetivo principal</p>',
    };
    expect(cachedMarkdown(note)).toBe('Objetivo principal');
    const doc = formatNoteMarkdown(note, { notebookName: 'Trabajo' });
    expect(doc).toContain('---\n');
    expect(doc).toContain('id: "note-1"');
    expect(doc).toContain('title: "Plan Q1"');
    expect(doc).toContain('notebook: "Trabajo"');
    expect(doc).toContain('favorite: true');
    expect(doc).toContain('# Plan Q1\n\nObjetivo principal');
  });
});
