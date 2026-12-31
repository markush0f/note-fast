import { describe, expect, it } from 'vitest'
import { blocksToCleanHtml, decomposeLegacyHtml } from '../src/note-decompose'

describe('note-decompose', () => {
  it('decomposes rich HTML including embedded spreadsheet, chart, tasks, links, and attachments into normalized tables', () => {
    const sheetPayload = JSON.stringify({
      version: 1,
      title: 'Presupuesto',
      engine: 'univer',
      engineVersion: '1.4.0',
      workbook: { id: 'w1', sheetOrder: ['s1'], sheets: { s1: { id: 's1', name: 'Hoja 1', rowCount: 10, columnCount: 5, cellData: {} } } },
      preview: { sheetName: 'Hoja 1', rows: [['Concepto', 'Importe'], ['Servidor', '20']] },
    }).replace(/"/g, '&quot;')

    const chartPayload = JSON.stringify({
      version: 1,
      title: 'Visitas',
      type: 'line',
      series: [{ name: 'Web', color: '#5683c4' }],
      rows: [{ label: 'Ene', values: [12] }, { label: 'Feb', values: [28] }],
    }).replace(/"/g, '&quot;')

    const html = [
      '<h2>Resumen</h2>',
      '<p>Enlace a <a class="note-link" href="#" data-note-id="note-target">Otra página</a> con <strong>negrita</strong>.</p>',
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><div><p>Tarea pendiente</p></div></li><li data-type="taskItem" data-checked="true"><div><p>Tarea lista</p></div></li></ul>',
      `<div data-ntbk-block="spreadsheet" data-block-id="sheet-1" data-ntbk-payload="${sheetPayload}">Presupuesto</div>`,
      `<div data-ntbk-block="chart" data-block-id="chart-1" data-ntbk-payload="${chartPayload}">Visitas</div>`,
      '<div data-attachment-id="11111111-1111-4111-a111-111111111111" data-name="foto.png" data-type="image/png" data-size="1024"></div>',
    ].join('')

    const result = decomposeLegacyHtml('note-1', html, '2026-01-01T00:00:00.000Z')
    expect(result.blocks.map(b => b.blockType)).toEqual([
      'heading',
      'paragraph',
      'task_list',
      'spreadsheet',
      'chart',
      'attachment',
    ])
    expect(result.spreadsheets).toHaveLength(1)
    expect(result.spreadsheets[0]).toMatchObject({ id: 'sheet-1', noteId: 'note-1', title: 'Presupuesto' })
    expect(result.charts).toHaveLength(1)
    expect(result.charts[0]).toMatchObject({ id: 'chart-1', noteId: 'note-1', title: 'Visitas', chartType: 'line' })
    expect(result.tasks).toHaveLength(2)
    expect(result.tasks[0]).toMatchObject({ text: 'Tarea pendiente', checked: false })
    expect(result.tasks[1]).toMatchObject({ text: 'Tarea lista', checked: true })
    expect(result.links).toHaveLength(1)
    expect(result.links[0]).toMatchObject({ sourceNoteId: 'note-1', targetNoteId: 'note-target', label: 'Otra página' })

    // Reconstructed clean HTML contains references without heavy data-ntbk-payload bloat
    const cleanHtml = blocksToCleanHtml(result.blocks)
    expect(cleanHtml).toContain('data-ntbk-block="spreadsheet" data-block-id="sheet-1"')
    expect(cleanHtml).toContain('data-ntbk-block="chart" data-block-id="chart-1"')
    expect(cleanHtml).not.toContain('data-ntbk-payload')
    expect(cleanHtml).toContain('data-attachment-id="11111111-1111-4111-a111-111111111111"')
    expect(cleanHtml).toContain('data-note-id="note-target"')
  })

  it('produces deterministic IDs for idempotent re-runs', () => {
    const html = '<p>Hola</p><p>Mundo</p>'
    const a = decomposeLegacyHtml('note-1', html)
    const b = decomposeLegacyHtml('note-1', html)
    expect(a.blocks.map(x => x.id)).toEqual(b.blocks.map(x => x.id))
  })
})
