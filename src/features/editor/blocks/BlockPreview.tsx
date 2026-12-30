import { lazy, Suspense } from 'react';
import type { BlockData } from './note-blocks';

const LazyChartGraphic = lazy(() => import('./ChartGraphic'));

export function DataTable({ rows, headers }: { rows: (string | number)[][]; headers?: string[] }) {
  return <div className="max-w-full overflow-x-auto"><table className="w-full border-collapse text-left text-xs">
    {headers && <thead><tr>{headers.map((h, i) => <th className="border border-line p-2 font-semibold" key={i} scope="col">{h}</th>)}</tr></thead>}
    <tbody>{rows.map((r, i) => <tr key={i}>{r.map((v, j) => <td className="max-w-60 truncate border border-line p-2" key={j}>{v || (v === 0 ? '0' : '\u00a0')}</td>)}</tr>)}</tbody>
  </table></div>;
}

export default function BlockPreview({ data }: { data: BlockData }) {
  return <div><p className="mb-2 font-semibold">{data.title}</p>{'series' in data ? <>
    <Suspense fallback={<div className="grid h-70 w-full place-content-center text-xs text-muted">Cargando gráfica…</div>}>
      <LazyChartGraphic data={data} />
    </Suspense>
    <details><summary className="cursor-pointer text-sm text-muted">Datos de la gráfica</summary><DataTable headers={['Etiqueta', ...data.series.map(s => s.name)]} rows={data.rows.map(r => [r.label, ...r.values])} /></details>
  </> : <><p className="mb-2 text-xs text-muted">{data.preview.sheetName} · Vista previa parcial (10 filas × 6 columnas)</p><DataTable rows={data.preview.rows} /></>}</div>;
}
