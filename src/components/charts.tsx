import { useState } from 'react';

// ---------- Number formats (Indian system, used everywhere) ----------
const NONE = '—';
const trim1 = (n: number) => (Math.round(n * 10) / 10).toFixed(1);
/** Full rupees with Indian grouping: ₹1,25,000 */
export const fmtINR = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? NONE : `${n < 0 ? '−' : ''}₹${Math.abs(Math.round(n)).toLocaleString('en-IN')}`);
/** Compact rupees: ₹3.4Cr, ₹1.2L; under a lakh the full amount is shown so nothing rounds to zero. */
export const fmtMoney = (n: number | null | undefined) => {
  if (n == null || !Number.isFinite(n)) return NONE;
  const a = Math.abs(n), sign = n < 0 ? '−' : '';
  if (a >= 1e7) return `${sign}₹${trim1(a / 1e7)}Cr`;
  if (a >= 1e5) return `${sign}₹${trim1(a / 1e5)}L`;
  return fmtINR(n);
};
export const fmtPct = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? NONE : `${trim1(n)}%`);

/** Horizontal funnel. A percentage is shown only when the step is a true part of the one before it. */
export function Funnel({ steps }: { steps: { label: string; value: number; ratio?: boolean }[] }) {
  const max = Math.max(1, ...steps.map(s => s.value));
  return (
    <div role="table" aria-label="Funnel">
      <div className="funnel-row funnel-head" role="row"><span>Stage</span><span /><span className="cnt">Count</span><span className="conv">From previous</span></div>
      {steps.map((s, i) => {
        const prev = i ? steps[i - 1].value : null;
        const nested = s.ratio !== false && !!prev && s.value <= prev;
        return (
          <div className="funnel-row" role="row" key={s.label}>
            <span>{s.label}</span>
            <div><div className="bar" style={{ width: `${(s.value / max) * 100}%` }} /></div>
            <span className="cnt">{s.value}</span>
            <span className="conv" title={i && !nested ? 'Not a true conversion: this count is not a subset of the stage above.' : undefined}>
              {i ? (nested ? fmtPct((s.value / prev!) * 100) : NONE) : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Small trend line for KPI cards. */
export function Sparkline({ values, label }: { values: number[]; label: string }) {
  if (values.length < 2) return null;
  const W = 96, H = 28, max = Math.max(...values), min = Math.min(...values), span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * (W - 2) + 1},${H - 3 - ((v - min) / span) * (H - 6)}`).join(' ');
  return <svg className="spark" width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: weekly trend`}><polyline points={pts} fill="none" stroke="var(--series-1)" strokeWidth={1.75} strokeLinejoin="round" /></svg>;
}

/** Line chart, one y-axis. Series: actual (solid) and goal (step, dashed). Optional dated marker. */
export function LineChart({ data, x, series, height = 200, yFormat = (v: number) => String(v), marker }:
  { data: any[]; x: string; series: { key: string; label: string; color: string; dashed?: boolean; step?: boolean }[]; height?: number; yFormat?: (v: number) => string; marker?: { date: string; label: string } }) {
  const [hover, setHover] = useState<number | null>(null);
  if (!data.length) return <div className="empty">No data for this period.</div>;
  const W = 560, H = height, P = { l: 44, r: 12, t: 12, b: 26 };
  const vals = data.flatMap(d => series.map(s => d[s.key]).filter((v: any) => v != null)) as number[];
  const max = Math.max(1, ...vals) * 1.1;
  const xs = (i: number) => P.l + (i / Math.max(1, data.length - 1)) * (W - P.l - P.r);
  const ys = (v: number) => P.t + (1 - v / max) * (H - P.t - P.b);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(f => f * max);
  const path = (k: string, step?: boolean) => {
    let started = false;
    return data.map((d, i) => {
      if (d[k] == null) return '';
      if (!started) { started = true; return `M${xs(i)},${ys(d[k])}`; }
      return step ? `H${xs(i)}V${ys(d[k])}` : `L${xs(i)},${ys(d[k])}`;
    }).join('');
  };
  const markerAt = marker ? data.findIndex(d => String(d[x]) >= marker.date) : -1;
  const idx = hover != null && hover < data.length ? hover : null;
  return (
    <div style={{ position: 'relative' }}>
      <div className="legend">{series.map(s => <span key={s.key}><i style={{ background: s.color }} className={s.dashed ? 'dashed' : ''} />{s.label}</span>)}</div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={series.map(s => s.label).join(' vs ')}
        onMouseLeave={() => setHover(null)}
        onMouseMove={e => { const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W; const i = Math.round(((px - P.l) / (W - P.l - P.r)) * (data.length - 1)); setHover(Math.max(0, Math.min(data.length - 1, i))); }}>
        {ticks.map(tk => <g key={tk}><line x1={P.l} x2={W - P.r} y1={ys(tk)} y2={ys(tk)} stroke="var(--grid)" /><text x={P.l - 6} y={ys(tk) + 4} fontSize="10" textAnchor="end" fill="var(--muted)">{yFormat(Math.round(tk))}</text></g>)}
        {data.map((d, i) => (i % Math.ceil(data.length / 7) === 0 || i === data.length - 1) && <text key={i} x={xs(i)} y={H - 8} fontSize="10" textAnchor="middle" fill="var(--muted)">{String(d[x]).slice(5)}</text>)}
        {markerAt >= 0 && <g><line x1={xs(markerAt)} x2={xs(markerAt)} y1={P.t} y2={H - P.b} stroke="var(--muted)" strokeDasharray="2 3" /><text x={xs(markerAt) - 4} y={P.t + 8} fontSize="10" textAnchor="end" fill="var(--muted)">{marker!.label}</text></g>}
        {series.map(s => <path key={s.key} d={path(s.key, s.step)} fill="none" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '5 4' : undefined} strokeLinejoin="round" />)}
        {idx != null && <line x1={xs(idx)} x2={xs(idx)} y1={P.t} y2={H - P.b} stroke="var(--axis)" />}
        {idx != null && series.map(s => data[idx][s.key] != null && <circle key={s.key} cx={xs(idx)} cy={ys(data[idx][s.key])} r={4} fill={s.color} stroke="var(--surface)" strokeWidth={2} />)}
      </svg>
      {idx != null && (
        <div className="chart-tip" style={{ left: `${Math.min(86, Math.max(14, (xs(idx) / W) * 100))}%`, top: 24 }}>
          <b>{data[idx][x]}</b>{series.map(s => <div key={s.key}>{s.label}: {data[idx][s.key] == null ? NONE : yFormat(data[idx][s.key])}</div>)}
        </div>
      )}
    </div>
  );
}

/** Ranked horizontal bars (single series). */
export function BarList({ rows, format = (v: number) => String(v) }: { rows: { label: string; value: number }[]; format?: (v: number) => string }) {
  if (!rows.length) return <div className="empty">Nothing to show yet.</div>;
  const max = Math.max(1, ...rows.map(r => Math.abs(r.value)));
  return (
    <div>
      {rows.map(r => (
        <div key={r.label} className="funnel-row bars" title={`${r.label}: ${format(r.value)}`}>
          <span>{r.label}</span>
          <div><div className="bar" style={{ width: `${(Math.abs(r.value) / max) * 100}%` }} /></div>
          <span className="cnt">{format(r.value)}</span>
        </div>
      ))}
    </div>
  );
}
