import { useState } from 'react';

export const fmtL = (n: number | null | undefined) => (n == null ? '–' : `₹${(n / 1e5).toFixed(1)}L`);
export const fmtK = (n: number | null | undefined) => (n == null ? '–' : n >= 1e5 ? fmtL(n) : `₹${Math.round(n / 1000)}K`);
export const fmtPct = (n: number | null | undefined) => (n == null ? '–' : `${n}%`);

/** Horizontal funnel: one series, one hue; step conversion shown as text. */
export function Funnel({ steps }: { steps: { label: string; value: number }[] }) {
  const max = Math.max(1, ...steps.map(s => s.value));
  return (
    <div role="table" aria-label="Funnel">
      <div className="funnel-row note" role="row"><span>Stage</span><span /><span className="cnt" style={{ fontWeight: 600, color: 'var(--muted)' }}>Count</span><span className="conv">From prev.</span></div>
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].value : null;
        return (
          <div className="funnel-row" role="row" key={s.label} title={`${s.label}: ${s.value}`}>
            <span>{s.label}</span>
            <div><div className="bar" style={{ width: `${(s.value / max) * 100}%` }} /></div>
            <span className="cnt">{s.value}</span>
            <span className="conv">{prev ? `${Math.round((s.value / prev) * 100)}%` : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Line chart, one y-axis. Series: actual (solid) + goal (step, dashed = plan). Crosshair tooltip. */
export function LineChart({ data, x, series, height = 200, yFormat = (v: number) => String(v) }:
  { data: any[]; x: string; series: { key: string; label: string; color: string; dashed?: boolean; step?: boolean }[]; height?: number; yFormat?: (v: number) => string }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 560, H = height, P = { l: 44, r: 12, t: 10, b: 26 };
  const vals = data.flatMap(d => series.map(s => d[s.key]).filter((v: any) => v != null)) as number[];
  const max = Math.max(1, ...vals) * 1.1;
  const xs = (i: number) => P.l + (i / Math.max(1, data.length - 1)) * (W - P.l - P.r);
  const ys = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => f * max);
  const path = (k: string, step?: boolean) => data.map((d, i) => d[k] == null ? '' : (i === 0 ? `M${xs(i)},${ys(d[k])}` : step ? `H${xs(i)}V${ys(d[k])}` : `L${xs(i)},${ys(d[k])}`)).join('');
  return (
    <div style={{ position: 'relative' }}>
      <div className="legend">{series.map(s => <span key={s.key}><i style={{ background: s.color, opacity: s.dashed ? 0.7 : 1 }} />{s.label}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={series.map(s => s.label).join(' vs ')}
        onMouseLeave={() => setHover(null)}
        onMouseMove={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (data.length - 1)); setHover(Math.max(0, Math.min(data.length - 1, i))); }}>
        {ticks.map(tk => <g key={tk}><line x1={P.l} x2={W - P.r} y1={ys(tk)} y2={ys(tk)} stroke="var(--grid)" /><text x={P.l - 6} y={ys(tk) + 4} fontSize="10" textAnchor="end" fill="var(--muted)">{yFormat(Math.round(tk))}</text></g>)}
        <line x1={P.l} x2={W - P.r} y1={ys(0)} y2={ys(0)} stroke="var(--axis)" />
        {data.map((d, i) => (i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && <text key={i} x={xs(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="var(--muted)">{String(d[x]).slice(5)}</text>)}
        {series.map(s => <path key={s.key} d={path(s.key, s.step)} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />)}
        {hover != null && <line x1={xs(hover)} x2={xs(hover)} y1={P.t} y2={H - P.b} stroke="var(--axis)" />}
        {hover != null && series.map(s => data[hover][s.key] != null && <circle key={s.key} cx={xs(hover)} cy={ys(data[hover][s.key])} r={4} fill={s.color} stroke="#fff" strokeWidth={2} />)}
      </svg>
      {hover != null && (
        <div className="chart-tip" style={{ left: `${(xs(hover) / W) * 100}%`, top: 24 }}>
          <b>{data[hover][x]}</b>{series.map(s => <div key={s.key}>{s.label}: {data[hover][s.key] == null ? '–' : yFormat(data[hover][s.key])}</div>)}
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars (single series). */
export function BarList({ rows, format = (v: number) => String(v) }: { rows: { label: string; value: number; note?: string }[]; format?: (v: number) => string }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.value)));
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} className="funnel-row" style={{ gridTemplateColumns: 'minmax(150px, 40%) 1fr 70px' }} title={`${r.label}: ${format(r.value)}`}>
          <span>{r.label}</span>
          <div><div className="bar" style={{ width: `${(Math.abs(r.value) / max) * 100}%`, background: r.value < 0 ? 'var(--bad)' : 'var(--s1)' }} /></div>
          <span className="cnt">{format(r.value)}{r.note ? <span className="note"> {r.note}</span> : null}</span>
        </div>
      ))}
    </div>
  );
}

export function RulePill({ status }: { status: string }) {
  const cls = ['Scale', 'Change', 'Stop', 'Watch'].includes(status) ? status : 'na';
  const icon = status === 'Scale' ? '▲' : status === 'Stop' ? '■' : status === 'Change' ? '◆' : '●';
  return <span className={`pill ${cls}`}><span aria-hidden>{icon}</span>{status}</span>;
}
