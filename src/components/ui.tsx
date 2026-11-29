// Shared building blocks for every page: one look for cards, tables, status badges, drawers and forms.
import { ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, CheckCircle2, CircleDashed, Eye, HelpCircle, Loader2, OctagonX, X } from 'lucide-react';
import type { Dashboard } from '../lib/analytics';
import type { Rec, Stage, Tables, Task } from '../lib/types';
import type { PlanCase, PlanInputs } from '../lib/plan';
import { Sparkline } from './charts';

export type PageId = 'overview' | 'funnel' | 'pipeline' | 'campaigns' | 'tasks' | 'budget' | 'data' | 'settings';

export interface PageProps {
  d: Dashboard; tables: Tables; asOf: string;
  /** Saves records. Rejects if storage fails, after restoring the previous state. */
  mutate: (recs: Rec[], removed?: string[], msg?: string) => Promise<void>;
  ask: (q: string) => void;
  goto: (page: PageId) => void;
  planCase: PlanCase;
  openCampaign: (id: string) => void;
}

// ---------- Plain-language labels (one term per thing) ----------
export const STAGE_LABEL: Record<Stage, string> = {
  prospecting: 'Prospecting', contacted: 'Contacted', proposal_sent: 'Proposal sent', negotiating: 'Negotiating',
  partner_confirmed: 'Confirmed', lost: 'Lost', withdrawn: 'Withdrawn',
};
export const STAGES = Object.keys(STAGE_LABEL) as Stage[];
export const TASK_STATUS_LABEL: Record<Task['status'], string> = { todo: 'To do', in_progress: 'In progress', blocked: 'Blocked', done: 'Done' };
export const TASK_STATUSES = Object.keys(TASK_STATUS_LABEL) as Task['status'][];
export const CHANNEL_LABEL: Record<string, string> = { email: 'Email', linkedin: 'LinkedIn', introduction: 'Introduction', web_inbound: 'Web inbound' };
export const channelLabel = (c?: string) => (c ? CHANNEL_LABEL[c] || c : '—');
export const SUPPORT_LABEL: Record<string, string> = { cash: 'Cash', in_kind: 'In-kind' };
export const cap = (s?: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—');
export const fmtDate = (d?: string | null) => {
  if (!d) return '—';
  const x = new Date(`${d.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(x.getTime()) ? d : x.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};

/** Reads "15,000", "₹15000" or "1.5L". Returns null for anything that is not a number of 0 or more. */
export function parseMoney(text: string): number | null {
  const s = text.replace(/[₹,\s]/g, '').toLowerCase();
  const m = /^(\d+(?:\.\d+)?|\.\d+)(l|k|cr)?$/.exec(s);
  if (!m) return null;
  const mult = m[2] === 'cr' ? 1e7 : m[2] === 'l' ? 1e5 : m[2] === 'k' ? 1e3 : 1;
  return Math.round(Number(m[1]) * mult);
}
export const MONEY_ERROR = 'Enter an amount of 0 or more, for example 15,000.';

/** Runs one write at a time: blocks double clicks and shows the error next to the control. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const run = async (fn: () => Promise<unknown> | unknown): Promise<boolean> => {
    if (lock.current) return false;
    lock.current = true; setBusy(true); setError('');
    try { await fn(); return true; }
    catch (e: any) { setError(e?.message || 'Something went wrong.'); return false; }
    finally { lock.current = false; setBusy(false); }
  };
  return { busy, error, setError, run };
}

// ---------- Layout ----------
export function Card({ title, sub, actions, children, className = '' }: { title?: ReactNode; sub?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`card ${className}`}>
      {(title || actions) && <header className="card-head"><div><h2>{title}</h2>{sub && <p className="sub">{sub}</p>}</div>{actions && <div className="row">{actions}</div>}</header>}
      {children}
    </section>
  );
}

export function Tip({ text }: { text: string }) {
  return <span className="tip" tabIndex={0} title={text} aria-label={text}><HelpCircle size={14} /></span>;
}

export function Delta({ value, format = (v: number) => String(v) }: { value: number; format?: (v: number) => string }) {
  if (!value) return <span className="muted">No change vs last week</span>;
  const up = value > 0;
  return <span className={up ? 'up' : 'down'}>{up ? <ArrowUpRight size={14} /> : <ArrowDownRight size={14} />}{format(Math.abs(value))} vs last week</span>;
}

export function Kpi({ label, value, tip, meta, progress, spark, badge }: { label: string; value: ReactNode; tip: string; meta?: ReactNode; progress?: number | null; spark?: number[]; badge?: ReactNode }) {
  return (
    <div className="card kpi">
      <div className="kpi-label"><span>{label}</span><Tip text={tip} />{badge}</div>
      <div className="kpi-row"><div className="kpi-value">{value}</div>{spark && <Sparkline values={spark} label={label} />}</div>
      {progress != null && <div className="meter" role="img" aria-label={`${progress}% of goal`}><div style={{ width: `${Math.min(100, progress)}%` }} /></div>}
      {meta && <div className="kpi-meta">{meta}</div>}
    </div>
  );
}

const TONE: Record<string, { tone: string; icon: typeof Eye }> = {
  Scale: { tone: 'good', icon: CheckCircle2 }, Change: { tone: 'warn', icon: AlertTriangle }, Watch: { tone: 'warn', icon: Eye },
  Stop: { tone: 'bad', icon: OctagonX }, 'Not enough data': { tone: 'idle', icon: CircleDashed },
};
/** Scale / Watch / Change / Stop. Colour always comes with an icon and a word. */
export function RuleBadge({ status }: { status: string }) {
  const t = TONE[status] || TONE['Not enough data'];
  const Icon = t.icon;
  return <span className={`badge ${t.tone}`}><Icon size={12} />{status}</span>;
}
export const Badge = ({ tone = 'idle', children, title }: { tone?: 'good' | 'warn' | 'bad' | 'idle' | 'ai' | 'plain'; children: ReactNode; title?: string }) => <span className={`badge ${tone}`} title={title}>{children}</span>;
export const SimBadge = () => <Badge tone="plain" title="A simulated assumption. The source data has no budgets or spend.">Simulated</Badge>;

export function Callout({ tone = 'info', children, action }: { tone?: 'info' | 'warn'; children: ReactNode; action?: ReactNode }) {
  return <div className={`callout ${tone}`}><div>{children}</div>{action}</div>;
}
export const ErrorNote = ({ children }: { children: ReactNode }) => (children ? <div className="error" role="alert">{children}</div> : null);
export function Empty({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="empty"><p>{children}</p>{action}</div>;
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return <div className="segmented" role="group" aria-label={label}>{options.map(([k, l]) => <button type="button" key={k} className={value === k ? 'on' : ''} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>;
}

export function Button({ busy, children, className = '', ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean }) {
  return <button type="button" {...rest} className={className} disabled={rest.disabled || busy}>{busy && <Loader2 size={14} className="spin" />}{children}</button>;
}

export function Field({ label, required, error, children, wide }: { label: string; required?: boolean; error?: string; children: ReactNode; wide?: boolean }) {
  return <label className={`field ${wide ? 'wide' : ''}`}><span>{label}{required && <em aria-label="required"> *</em>}</span>{children}{error && <small>{error}</small>}</label>;
}

export function Drawer({ title, sub, onClose, children, footer }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const close = useRef(onClose); close.current = onClose;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey); ref.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <div className="overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="drawer" role="dialog" aria-modal="true" tabIndex={-1} ref={ref}>
        <header><div><h2>{title}</h2>{sub && <p className="sub">{sub}</p>}</div><button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
        <div className="drawer-body">{children}</div>
        {footer && <footer>{footer}</footer>}
      </div>
    </div>
  );
}

// ---------- Sortable, paginated table ----------
export interface Column<T> { key: string; label: ReactNode; num?: boolean; sort?: (row: T) => string | number | null | undefined; render: (row: T) => ReactNode }

export function DataTable<T>({ columns, rows, rowKey, onRowClick, empty, pageSize = 0, rowClass, foot, initialSort }: {
  columns: Column<T>[]; rows: T[]; rowKey: (r: T) => string; onRowClick?: (r: T) => void; empty: ReactNode;
  pageSize?: number; rowClass?: (r: T) => string; foot?: ReactNode; initialSort?: { key: string; dir: 1 | -1 };
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(initialSort || null);
  const [page, setPage] = useState(0);
  const sorted = useMemo(() => {
    const col = sort && columns.find(c => c.key === sort.key);
    if (!col?.sort) return rows;
    return [...rows].sort((a, b) => {
      const x = col.sort!(a), y = col.sort!(b);
      if (x == null || x === '') return y == null || y === '' ? 0 : 1;
      if (y == null || y === '') return -1;
      return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * sort!.dir;
    });
  }, [rows, sort, columns]);
  const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const current = Math.min(page, pages - 1);
  const shown = pageSize ? sorted.slice(current * pageSize, (current + 1) * pageSize) : sorted;
  if (!rows.length) return <>{empty}</>;
  return (
    <>
      <div className="table-wrap">
        <table className="t">
          <thead><tr>{columns.map(c => (
            <th key={c.key} className={c.num ? 'num' : ''} aria-sort={sort?.key === c.key ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>
              {c.sort ? <button type="button" onClick={() => setSort(s => (s?.key === c.key ? { key: c.key, dir: s.dir === 1 ? -1 : 1 } : { key: c.key, dir: c.num ? -1 : 1 }))}>{c.label}{sort?.key === c.key && (sort.dir === 1 ? <ArrowUp size={12} /> : <ArrowDown size={12} />)}</button> : c.label}
            </th>))}</tr></thead>
          <tbody>{shown.map(r => (
            <tr key={rowKey(r)} className={`${onRowClick ? 'clickable' : ''} ${rowClass?.(r) || ''}`} tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? e => { if (!(e.target as HTMLElement).closest('button,input,select,a,label')) onRowClick(r); } : undefined}
              onKeyDown={onRowClick ? e => { if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(r); } : undefined}>
              {columns.map(c => <td key={c.key} className={c.num ? 'num' : ''}>{c.render(r)}</td>)}
            </tr>))}</tbody>
          {foot && <tfoot>{foot}</tfoot>}
        </table>
      </div>
      {pages > 1 && <div className="pager"><span className="muted">Rows {current * pageSize + 1}–{current * pageSize + shown.length} of {sorted.length}</span>
        <Button className="small" disabled={current === 0} onClick={() => setPage(current - 1)}>Previous</Button>
        <Button className="small" disabled={current >= pages - 1} onClick={() => setPage(current + 1)}>Next</Button></div>}
    </>
  );
}

export type ScenarioState = [PlanInputs, (p: PlanInputs) => void];
