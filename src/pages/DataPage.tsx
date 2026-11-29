import { useMemo, useState } from 'react';
import { Download, RotateCcw } from 'lucide-react';
import { FLOOR, AIM, INPUT_NOTES, PlanInputs } from '../lib/plan';
import { updateSettings } from '../lib/actions';
import { SOURCE_TABLES, APP_TABLES, TableName, Activity, Tables } from '../lib/types';
import { FIELD_GUIDE, seedTables } from '../lib/seed';
import { fmtMoney, fmtPct } from '../components/charts';
import { PageProps, Card, Button, DataTable, Field, Empty, ErrorNote, Badge, Segmented, useAction, fmtDate } from '../components/ui';
import { showInput } from './Budget';

const SOURCES: [string, string, string][] = [
  ['Mood Indigo attendance, 150,000+ (2022)', 'https://en.wikipedia.org/wiki/Mood_Indigo_(festival)', 'Wikipedia'],
  ['Mood Indigo corporate sponsorship, older scale reference', 'https://dnaindia.com/mumbai/report-brands-rule-at-iit-bombay-fest-1140945', 'DNA'],
  ['Techfest ₹2Cr budget with a title sponsor (2015)', 'https://www.business-standard.com/article/current-affairs/iit-bombay-s-techfest-to-kick-off-tomorrow-115010100476_1.html', 'Business Standard'],
  ['University of Mumbai, 700,000+ students', 'https://www.timeshighereducation.com/world-university-rankings/university-mumbai', 'Times Higher Education'],
  ['Mumbai as an advertising and FMCG headquarters city', 'https://www.tofler.in/blog/top-10/top-10-advertising-companies-in-mumbai/', 'Tofler'],
];

const shown = (v: unknown) => (v === null || v === undefined || v === '' ? '(empty)' : typeof v === 'object' ? JSON.stringify(v) : String(v));
export function ChangeList({ items }: { items: Activity[] }) {
  return <ul className="list">{items.map(a => <li key={a.activity_id}><span className="grow">{a.area}: {a.label}
    <small>{a.who} · {new Date(a.at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</small>
    {a.changes.map(c => <small key={c.field}><b>{c.field}</b>: {shown(c.from).slice(0, 160)} → {shown(c.to).slice(0, 160)}</small>)}</span></li>)}</ul>;
}

type Tab = 'assumptions' | 'records' | 'activity' | 'quality';

export function DataPage(props: PageProps & { onReset: () => Promise<void> }) {
  const { d, tables, onReset } = props;
  const [tab, setTab] = useState<Tab>('assumptions');
  const act = useAction();
  const edited = [...SOURCE_TABLES, ...APP_TABLES].filter(k => k !== 'activity').reduce((s, k) => s + tables[k].filter(r => r.origin !== 'seed').length, 0);
  const download = () => {
    const blob = new Blob([JSON.stringify(Object.fromEntries([...SOURCE_TABLES, ...APP_TABLES].map(k => [k, tables[k].map(r => r.data)])), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'risa-sponsor-data.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const reset = () => { if (confirm('Reset to the original dataset?\n\nThis permanently deletes every edit, deal change, task, payment, saved scenario and activity entry, and clears the chat.')) act.run(onReset); };
  return (
    <div className="page">
      <Card title="Original data" sub={`${edited} records have been added or edited in the app. The source rows can always be restored.`}
        actions={<><Button onClick={download}><Download size={16} />Download all data (JSON)</Button><Button className="danger" busy={act.busy} onClick={reset}><RotateCcw size={16} />Reset to original data</Button></>}>
        <ErrorNote>{act.error}</ErrorNote>
      </Card>
      <Segmented label="Section" value={tab} options={[['assumptions', 'Assumptions'], ['records', 'Records'], ['activity', `Activity log (${tables.activity.length})`], ['quality', 'Data quality and rules']]} onChange={setTab} />
      {tab === 'assumptions' && <Assumptions {...props} />}
      {tab === 'records' && <Records tables={tables} />}
      {tab === 'activity' && <Card title="Activity log" sub="Every change saved in the app: who, when, old value and new value. Newest first.">
        {!tables.activity.length ? <Empty>No changes since the original data was loaded.</Empty> : <ActivityPages items={tables.activity.map(r => r.data as Activity)} />}</Card>}
      {tab === 'quality' && <>
        <Card title="Source rules applied"><ul className="bullets">
          <li>A date means the end of that day, IST; nothing later is visible.</li><li>Identical rows with the same ID are import retries and are removed.</li>
          <li>Histories are full-state versions: the latest version up to the date wins.</li><li>Brands, contacts, attempts and partnerships are counted as separate populations.</li>
          <li>Confirmed value is a reported amount, not cash received.</li></ul></Card>
        <Card title="Data quality" sub={`How the source rules apply to the snapshot of ${fmtDate(d.as_of)}.`}>
          <div className="table-wrap"><table className="t"><thead><tr><th>Table</th><th className="num">Duplicate import retries removed</th><th className="num">Rows after the snapshot hidden</th></tr></thead>
            <tbody>{Object.keys(d.data_quality.duplicate_rows_removed).filter(k => k !== 'event').map(k => <tr key={k}><td>{k}</td><td className="num">{d.data_quality.duplicate_rows_removed[k]}</td><td className="num">{d.data_quality.rows_after_cutoff_excluded[k]}</td></tr>)}</tbody></table></div>
          <ErrorNote>{Object.keys(d.data_quality.conflicting_ids).length > 0 && `Conflicting rows share an ID: ${JSON.stringify(d.data_quality.conflicting_ids)}`}</ErrorNote>
          <p className="note">All brands, contacts and outreach are synthetic.</p>
        </Card>
        <Card title="Field guide"><DataTable rows={FIELD_GUIDE.map((f, i) => ({ ...f, i }))} rowKey={f => String(f.i)} pageSize={20} empty={<Empty>No field guide.</Empty>}
          columns={[{ key: 'table', label: 'Table', sort: f => f.source_table, render: f => f.source_table }, { key: 'field', label: 'Field', sort: f => f.field, render: f => f.field }, { key: 'type', label: 'Type', render: f => f.data_type }, { key: 'meaning', label: 'Meaning', render: f => f.meaning }]} /></Card>
      </>}
    </div>
  );
}

function ActivityPages({ items }: { items: Activity[] }) {
  const [n, setN] = useState(25);
  const sorted = useMemo(() => [...items].sort((a, b) => b.at.localeCompare(a.at)), [items]);
  return <><ChangeList items={sorted.slice(0, n)} />{sorted.length > n && <Button className="small" onClick={() => setN(n + 25)}>Show more ({sorted.length - n} older)</Button>}</>;
}

function Assumptions({ d, tables, mutate }: PageProps) {
  const settings = tables.settings.find(r => r.data.key === 'assumptions')?.data;
  const saved = { rate: String(Math.round((settings?.collection_rate ?? 0.8) * 1000) / 10), kind: settings?.in_kind_counts_as_cash ? 'yes' : 'no' };
  const [draft, setDraft] = useState<Partial<typeof saved>>({});
  const v = { ...saved, ...draft };
  const dirty = v.rate !== saved.rate || v.kind !== saved.kind;
  const act = useAction();
  const save = () => act.run(async () => {
    const n = Number(v.rate);
    if (v.rate.trim() === '' || !Number.isFinite(n) || n < 0 || n > 100) throw new Error('Collection rate must be between 0 and 100.');
    await mutate(updateSettings(tables, { collection_rate: n / 100, in_kind_counts_as_cash: v.kind === 'yes' }), [], 'Assumption saved'); setDraft({});
  });
  const lastEdit = (match: (a: Activity) => boolean) => {
    const hit = tables.activity.map(r => r.data as Activity).filter(match).sort((a, b) => b.at.localeCompare(a.at))[0];
    return hit ? `${new Date(hit.at).toLocaleDateString('en-IN')} by ${hit.who}` : 'Original';
  };
  const rows = [
    ...(Object.keys(FLOOR) as (keyof PlanInputs)[]).map(k => ({ id: k, name: INPUT_NOTES[k].label, value: FLOOR[k] === AIM[k] ? showInput(k, FLOOR[k]) : `Floor ${showInput(k, FLOOR[k])} · Aim ${showInput(k, AIM[k])}`, sourced: INPUT_NOTES[k].source === 'data', note: INPUT_NOTES[k].note, edited: 'Fixed in the deck' })),
    { id: 'live_rate', name: 'Cash collected before the fest (used for expected collectible)', value: fmtPct(d.cash.collection_rate_assumption * 100), sourced: false, note: 'No payment data exists.', edited: lastEdit(a => a.area === 'Assumption' && a.changes.some(c => c.field === 'collection_rate')) },
    ...d.campaigns.map(c => ({ id: c.sponsor_campaign_id, name: `Budget and spend: ${c.campaign_name}`, value: `${fmtMoney(c.budget_inr)} · ${fmtMoney(c.spend_inr)} spent`, sourced: false, note: c.budget_simulated ? 'At least one figure is still simulated.' : 'Entered by the team, not in the source data.', edited: lastEdit(a => a.area === 'Campaign' && a.campaign_id === c.sponsor_campaign_id) })),
    { id: 'meetings', name: 'Capacity: meetings over 9 weeks', value: 'Floor 55 · Aim 104', sourced: false, note: '6 and 12 a week, against a 2025 peak of 10.', edited: 'Fixed in the deck' },
  ];
  return (
    <>
      <Card title="Cash assumption" sub='Used only for "expected collectible". Recorded payments are separate.'>
        <div className="form"><Field label="Collected before the fest (%)"><input inputMode="decimal" value={v.rate} onChange={e => setDraft({ ...draft, rate: e.target.value })} /></Field>
          <Field label="Count in-kind as cash"><select value={v.kind} onChange={e => setDraft({ ...draft, kind: e.target.value })}><option value="no">No</option><option value="yes">Yes</option></select></Field></div>
        <ErrorNote>{act.error}</ErrorNote>
        <div className="row"><Button className="primary" busy={act.busy} disabled={!dirty} title={dirty ? undefined : 'Nothing has changed'} onClick={save}>Save assumption</Button><Button disabled={!dirty} onClick={() => { setDraft({}); act.setError(''); }}>Cancel</Button></div>
      </Card>
      <Card title="All assumptions and inputs" sub="Sourced means computed from the provided 2025 dataset. Assumed means a judgement or a simulated value.">
        <DataTable rows={rows} rowKey={r => r.id} empty={null} columns={[
          { key: 'name', label: 'Assumption', sort: r => r.name, render: r => <>{r.name}<div className="note">{r.note}</div></> },
          { key: 'value', label: 'Value', render: r => r.value },
          { key: 'tag', label: 'Tag', sort: r => (r.sourced ? 'Sourced' : 'Assumed'), render: r => <Badge tone="plain">{r.sourced ? 'Sourced' : 'Assumed'}</Badge> },
          { key: 'edited', label: 'Last edited', render: r => r.edited },
        ]} />
      </Card>
      <Card title="External research behind the city choice"><ul className="bullets">{SOURCES.map(([what, url, who]) => <li key={url}>{what}: <a href={url} target="_blank" rel="noreferrer">{who}</a></li>)}</ul></Card>
    </>
  );
}

function Records({ tables }: { tables: Tables }) {
  const [tbl, setTbl] = useState<TableName>('opportunity_history');
  const [mode, setMode] = useState<'current' | 'original'>('current');
  const original = useMemo(() => seedTables(), []);
  const rows = (mode === 'current' ? tables : original)[tbl] || [];
  const cols = [...new Set(rows.flatMap(r => Object.keys(r.data)))];
  return (
    <Card title="Records" sub="Raw rows as stored, including duplicate import retries (the analytics remove them). Read-only."
      actions={<><Segmented label="Dataset" value={mode} options={[['current', 'Current'], ['original', 'Original']]} onChange={setMode} />
        <select value={tbl} onChange={e => setTbl(e.target.value as TableName)} aria-label="Table">{[...SOURCE_TABLES, ...APP_TABLES].map(k => <option key={k} value={k}>{k} ({(mode === 'current' ? tables : original)[k].length})</option>)}</select></>}>
      <DataTable key={`${tbl}-${mode}`} rows={rows} rowKey={r => r.pk} pageSize={25} empty={<Empty>This table has no rows.</Empty>}
        columns={[{ key: '_origin', label: 'origin', sort: r => r.origin, render: r => r.origin },
          ...cols.map(c => ({ key: c, label: c, sort: (r: any) => { const x = r.data[c]; return typeof x === 'object' ? JSON.stringify(x) : x; }, render: (r: any) => { const x = r.data[c]; return <span className="clip" title={typeof x === 'object' ? JSON.stringify(x) : String(x ?? '')}>{typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x ?? '')}</span>; } }))]} />
    </Card>
  );
}
