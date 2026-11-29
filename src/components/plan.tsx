import { useState } from 'react';
import { ViewProps } from './views';
import { FLOOR, AIM, runPlan, betWaterfall, SLIDE3_RULES, INPUT_NOTES, PlanInputs } from '../lib/plan';
import { updateSettings } from '../lib/actions';
import { BarList, fmtL } from './charts';
import { TableName, SOURCE_TABLES, APP_TABLES } from '../lib/types';
import { FIELD_GUIDE } from '../lib/seed';

export function Plan({ ask }: ViewProps) {
  const [inp, setInp] = useState<PlanInputs>({ ...AIM });
  const f = runPlan(FLOOR), a = runPlan(AIM), c = runPlan(inp);
  const keys = Object.keys(FLOOR) as (keyof PlanInputs)[];
  const pctKeys = ['renewal_rate', 'warm_rate', 'cold_close_rate', 'cash_share', 'withdrawal_rate', 'collection_rate'];
  const show = (k: keyof PlanInputs, v: number) => (pctKeys.includes(k) ? `${Math.round(v * 1000) / 10}%` : k.endsWith('deal') || k === 'anchor_value' ? `₹${Math.round(v).toLocaleString('en-IN')}` : String(v));
  return (
    <div className="page">
      <div className="callout">The next-edition plan from the strategy slides, as a working model. Change any input to see the cash outcome. Inputs marked <span className="pill sim">assumption</span> are judgements; the rest come from the 2025 data.</div>
      <div className="grid g3">
        {[['Floor (base)', f], ['Aim (stretch)', a], ['Your scenario', c]].map(([label, r]: any) => (
          <div className="card kpi" key={label}><div className="label">{label}: cash before the fest</div><div className="value">{fmtL(r.cash_before_fest_inr)}</div>
            <div className="meta">{r.deals.total.toFixed(1)} deals · {fmtL(r.confirmed_value_inr)} confirmed · {fmtL(r.after_withdrawals_inr)} cash-type after withdrawals</div></div>))}
      </div>
      <div className="grid g2">
        <div className="card"><h2>Inputs</h2>
          <div className="scroll"><table className="t"><thead><tr><th>Input</th><th>Source</th><th className="num">Floor</th><th className="num">Aim</th><th className="num">Scenario</th></tr></thead>
            <tbody>{keys.map(k => (
              <tr key={k}><td>{INPUT_NOTES[k].label}<div className="note">{INPUT_NOTES[k].note}</div></td>
                <td>{INPUT_NOTES[k].source === 'assumption' ? <span className="pill sim">assumption</span> : 'data'}</td>
                <td className="num">{show(k, FLOOR[k])}</td><td className="num">{show(k, AIM[k])}</td>
                <td className="num"><input style={{ width: 100, textAlign: 'right' }} type="number" step="any" value={pctKeys.includes(k) ? Math.round(inp[k] * 1000) / 10 : inp[k]}
                  onChange={e => setInp({ ...inp, [k]: pctKeys.includes(k) ? Number(e.target.value) / 100 : Number(e.target.value) })} aria-label={INPUT_NOTES[k].label} /></td></tr>))}</tbody></table></div>
          <div className="row" style={{ marginTop: 8 }}><button className="small" onClick={() => setInp({ ...FLOOR })}>Load floor</button><button className="small" onClick={() => setInp({ ...AIM })}>Load aim</button>
            <button className="small" onClick={() => ask('Walk me through what moves the plan most: which assumption is the biggest risk to the ₹45L aim?')}>Ask the copilot</button></div>
        </div>
        <div className="card"><h2>Five bets: cash added in rank order</h2><p className="sub">Each bet is added on top of the floor in rank order, so nothing is counted twice.</p>
          <BarList rows={betWaterfall().map(w => ({ label: w.bet, value: w.adds_inr }))} format={fmtL} />
          <h2 style={{ marginTop: 16 }}>Scale, change or stop rules</h2>
          <table className="t"><thead><tr><th>Bet</th><th>Early signal</th><th>Scale</th><th>Change</th><th>Stop</th></tr></thead>
            <tbody>{SLIDE3_RULES.map(r => <tr key={r.bet}><td><b>{r.bet}</b><div className="note">{r.variable}</div></td><td>{r.signal}</td><td>{r.scale}</td><td>{r.change}</td><td>{r.stop}</td></tr>)}</tbody></table>
        </div>
      </div>
    </div>
  );
}

export function DataTab({ d, tables, mutate, onReset, storeMode }: ViewProps & { onReset: () => void; storeMode: string }) {
  const [tbl, setTbl] = useState<TableName>('opportunity_history');
  const settings = tables.settings.find(r => r.data.key === 'assumptions')?.data;
  const rows = tables[tbl] || [];
  const cols = rows.length ? Object.keys(rows[0].data) : [];
  const download = () => {
    const blob = new Blob([JSON.stringify(Object.fromEntries([...SOURCE_TABLES, ...APP_TABLES].map(k => [k, tables[k].map(r => r.data)])), null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'risa-sponsor-data.json'; a.click();
  };
  const edited = [...SOURCE_TABLES, ...APP_TABLES].reduce((s, k) => s + tables[k].filter(r => r.origin !== 'seed').length, 0);
  return (
    <div className="page">
      <div className="grid g3">
        <div className="card"><h2>Storage</h2><p>{storeMode === 'supabase' ? 'Supabase (shared database): changes are visible to everyone using this link.' : 'This browser (localStorage): changes persist on this device. Set the Supabase variables to share them.'}</p>
          <p className="note">{edited} records added or edited in the app.</p>
          <div className="row"><button onClick={download}>Download all data (JSON)</button>
            <button onClick={() => { if (confirm('Reset to the original dataset? This deletes every edit, task, payment and campaign change.')) onReset(); }}>Reset to original data</button></div></div>
        <div className="card"><h2>Cash assumption</h2><p className="sub">Used only for "expected collectible". Recorded payments are separate.</p>
          <div className="form"><label>Collected before fest (%)<input type="number" defaultValue={Math.round((settings?.collection_rate ?? 0.8) * 100)} onBlur={e => mutate(updateSettings(tables, { collection_rate: Math.max(0, Math.min(100, Number(e.target.value))) / 100 }), [], 'Assumption saved')} /></label>
            <label>Count in-kind as cash<select defaultValue={settings?.in_kind_counts_as_cash ? 'yes' : 'no'} onChange={e => mutate(updateSettings(tables, { in_kind_counts_as_cash: e.target.value === 'yes' }), [], 'Assumption saved')}><option value="no">no</option><option value="yes">yes</option></select></label></div></div>
        <div className="card"><h2>Source rules applied</h2><ul className="note" style={{ paddingLeft: 18, margin: 0 }}>
          <li>A date means the end of that day, IST; nothing later is visible.</li><li>Identical rows with the same ID are import retries and are removed.</li>
          <li>Histories are full-state versions: the latest version up to the date wins.</li><li>Brands, contacts, attempts and partnerships are counted as separate populations.</li>
          <li>Confirmed value is a reported amount, not cash received.</li></ul></div>
      </div>
      <div className="card"><div className="row"><h2>Records</h2><span className="spacer" />
        <select value={tbl} onChange={e => setTbl(e.target.value as TableName)} aria-label="Table">{[...SOURCE_TABLES, ...APP_TABLES].map(k => <option key={k} value={k}>{k} ({tables[k].length})</option>)}</select></div>
        <p className="sub">Raw rows as stored, including duplicate import retries (the analytics remove them). Showing the first 200.</p>
        <div className="scroll"><table className="t"><thead><tr><th>origin</th>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead>
          <tbody>{rows.slice(0, 200).map(r => <tr key={r.pk}><td>{r.origin}</td>{cols.map(c => <td key={c}>{typeof r.data[c] === 'object' && r.data[c] !== null ? JSON.stringify(r.data[c]) : String(r.data[c] ?? '')}</td>)}</tr>)}</tbody></table></div>
      </div>
      <div className="card"><h2>Field guide</h2><div className="scroll"><table className="t"><thead><tr><th>Table</th><th>Field</th><th>Type</th><th>Meaning</th></tr></thead>
        <tbody>{FIELD_GUIDE.map((f, i) => <tr key={i}><td>{f.source_table}</td><td>{f.field}</td><td>{f.data_type}</td><td>{f.meaning}</td></tr>)}</tbody></table></div></div>
      <p className="note">Data as of {d.as_of}. All brands, contacts and outreach are synthetic.</p>
    </div>
  );
}
