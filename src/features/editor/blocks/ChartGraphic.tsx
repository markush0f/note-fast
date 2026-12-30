import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import type { ChartBlockData } from './note-blocks';

const colors = ['#5683c4', '#b279a2', '#59a89c', '#e2a14a', '#d46c79', '#8c8cc4'];

export function ChartGraphic({ data, fixed = false }: { data: ChartBlockData; fixed?: boolean }) {
  const rows = data.rows.map(r => Object.fromEntries([['label', r.label], ...r.values.map((v, i) => [`s${i}`, v])]));
  const size = { width: 640, height: 280 };
  const chart = data.type === 'pie' ? (
    <PieChart {...size}><Pie data={rows} dataKey="s0" nameKey="label" cx="50%" cy="50%" outerRadius={95} isAnimationActive={false}>{rows.map((_, i) => <Cell key={i} fill={colors[i % colors.length]} />)}</Pie>{!fixed && <Tooltip />}<Legend /></PieChart>
  ) : data.type === 'bar' ? (
    <BarChart {...size} data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" /><YAxis />{!fixed && <Tooltip />}<Legend />{data.series.map((s, i) => <Bar key={i} dataKey={`s${i}`} name={s.name} fill={s.color} isAnimationActive={false} />)}</BarChart>
  ) : (
    <LineChart {...size} data={rows}><CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="label" /><YAxis />{!fixed && <Tooltip />}<Legend />{data.series.map((s, i) => <Line key={i} dataKey={`s${i}`} name={s.name} stroke={s.color} isAnimationActive={false} />)}</LineChart>
  );
  return fixed ? chart : <div className="h-70 w-full text-xs"><ResponsiveContainer width="100%" height="100%">{chart}</ResponsiveContainer></div>;
}

export default ChartGraphic;
