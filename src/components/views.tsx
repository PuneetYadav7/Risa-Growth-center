import { useMemo, useState } from 'react';
import { Dashboard, weeklyTrend, segments, Dimension, addDays, funnel, buildModel } from '../lib/analytics';
import { Tables, Rec, OPEN_STAGES } from '../lib/types';
import { createTask } from '../lib/actions';
import { Funnel, LineChart, BarList, RulePill, fmtL, fmtPct, fmtK } from './charts';

export interface ViewProps {
  d: Dashboard; tables: Tables; asOf: string;
  mutate: (recs: Rec[], removed?: string[], msg?: string) => Promise<void>;
  ask: (q: string) => void; goto: (tab: string) => void;
}

const Delta = ({ v, money }: { v: number; money?: boolean }) => v === 0 ? <span className="note">no change in 7 days</span> :
  <span className={v > 0 ? 'delta-up' : 'delta-down'}>{v > 0 ? '+' : ''}{money ? fmtL(v) : v} in 7 days</span>;

function Kpi({ label, value, meta, progress }: { label: string; value: string; meta?: React.ReactNode; progress?: number | null }) {
  return (
    <div className="card kpi">
      <div className="label">{label}</div>
      <div className="value">{value}</div>
      {progress != null && <div className="bar-track" aria-hidden><div className="bar-fill" style={{ width: `${Math.min(100, progress)}%` }} /></div>}
      {meta && <div className="meta">{meta}</div>}
    </div>
  );
}

// ---------------- MEASURE ----------------
export function Overview({ d, tables, asOf, ask }: ViewProps) {
  const t = d.totals; const tv = d.targets_vs_actual; const w = d.week_over_week;
  const trend = useMemo(() => weeklyTrend(tables, '2025-01-15', asOf), [tables, asOf]);
  return (
    <div className="page">
      <div className="grid g6">
        <Kpi label="Confirmed partnerships" value={`${t.confirmed}${tv ? ` / ${tv.confirmed_partnerships.goal}` : ''}`} progress={tv?.confirmed_partnerships.pct_of_goal}
          meta={<>{tv ? `${fmtPct(tv.confirmed_partnerships.pct_of_goal)} of goal · ` : ''}<Delta v={w.confirmed.change} /></>} />
        <Kpi label="Confirmed value" value={fmtL(t.confirmed_value_inr)} meta={<>Cash {fmtL(t.confirmed_cash_inr)} · in-kind {fmtL(t.confirmed_in_kind_inr)}</>} />
        <Kpi label="Cash recorded" value={fmtL(d.cash.payments_recorded_inr)} meta={<>{d.cash.payments_count} payments · expected {fmtL(d.cash.expected_collectible_inr)} at {Math.round(d.cash.collection_rate_assumption * 100)}% <span className="pill sim">assumption</span></>} />
        <Kpi label="Qualified brands" value={`${t.qualified_brands}${tv ? ` / ${tv.qualified_brands.goal}` : ''}`} progress={tv?.qualified_brands.pct_of_goal} meta={<Delta v={w.qualified_brands.change} />} />
        <Kpi label="Open pipeline" value={fmtL(t.open_pipeline_inr)} meta={<>{t.open} open deals · {t.stalled_open} stalled 10+ days</>} />
        <Kpi label="Projected partnerships" value={String(d.forecast.projected_confirmed)} meta={d.forecast.event_passed ? 'Event has passed: open deals can no longer pay before the fest' : `Projected value ${fmtL(d.forecast.projected_value_inr)}`} />
      </div>
      {d.cash.payments_recorded_inr === 0 && <div className="callout"><b>Signed is not banked.</b> The source data has no payment records, so cash collected is ₹0 until the team records payments on the Pipeline tab. {fmtL(t.confirmed_value_inr)} is reported deal value. <button className="small" onClick={() => ask('How much cash have we actually collected, and what is at risk?')}>Ask the copilot</button></div>}
      <div className="grid g2">
        <div className="card"><h2>Sponsor funnel</h2><p className="sub">Brands, counted once by ID. Snapshot {asOf}, end of day IST.</p>
          <Funnel steps={[
            { label: 'Brands touched', value: t.brands_touched }, { label: 'Conversations', value: t.conversation_brands }, { label: 'Meetings held', value: t.meeting_brands },
            { label: 'Qualified', value: t.qualified_brands }, { label: 'Opportunities', value: t.opportunities }, { label: 'Proposals sent', value: t.proposals },
            { label: 'Negotiations', value: t.negotiations }, { label: 'Confirmed', value: t.confirmed }]} />
          <p className="note">Opportunities can be opened before a meeting, so a step can exceed the one before it.</p>
        </div>
        <div className="card"><h2>Confirmed partnerships vs goal</h2><p className="sub">Weekly snapshots; the goal steps up when the revised plan starts on 15 Mar.</p>
          <LineChart data={trend} x="week_ending" series={[{ key: 'confirmed', label: 'Confirmed', color: 'var(--s1)' }, { key: 'confirmed_goal', label: 'Goal', color: 'var(--s2)', dashed: true, step: true }]} />
          <LineChart data={trend} x="week_ending" height={150} series={[{ key: 'qualified', label: 'Qualified brands', color: 'var(--s1)' }, { key: 'qualified_goal', label: 'Goal', color: 'var(--s2)', dashed: true, step: true }]} />
        </div>
      </div>
      <div className="card"><h2>Campaign KPIs</h2><p className="sub">Budgets and spend are simulated (the sponsor data has no spend). Rules are explained on the Decide tab.</p>
        <div className="scroll"><table className="t">
          <thead><tr><th>Campaign</th><th>Channel</th><th className="num">Brands</th><th className="num">Reply rate</th><th className="num">Meetings</th><th className="num">Qualified</th><th className="num">Opps</th><th className="num">Confirmed</th><th className="num">Value</th><th className="num">Win rate</th><th className="num">Brand→partner</th><th className="num">Budget</th><th className="num">Spend</th><th className="num">Cost/partner</th><th>Rule</th></tr></thead>
          <tbody>{d.campaigns.map(c => (
            <tr key={c.sponsor_campaign_id}>
              <td><b>{c.campaign_name}</b><div className="note">{c.owner_name} · {c.status}</div></td><td>{c.channel}</td>
              <td className="num">{c.metrics.brands_touched}</td><td className="num">{fmtPct(c.metrics.reply_rate_pct)}</td><td className="num">{c.metrics.meeting_brands}</td><td className="num">{c.metrics.qualified_brands}</td>
              <td className="num">{c.metrics.opportunities}</td><td className="num">{c.metrics.confirmed}</td><td className="num">{fmtL(c.metrics.confirmed_value_inr)}</td><td className="num">{fmtPct(c.metrics.win_rate_pct)}</td><td className="num">{fmtPct(c.metrics.brand_to_confirmed_pct)}</td>
              <td className="num">{fmtK(c.budget_inr)}</td><td className="num">{fmtK(c.spend_inr)}{c.budget_simulated && <div><span className="pill sim">sim</span></div>}</td><td className="num">{fmtK(c.cost_per_partner_inr)}</td>
              <td><RulePill status={c.rule.status} /></td>
            </tr>))}</tbody>
          <tfoot><tr><td><b>Total</b></td><td /><td className="num">{t.brands_touched}</td><td className="num">{fmtPct(t.reply_rate_pct)}</td><td className="num">{t.meeting_brands}</td><td className="num">{t.qualified_brands}</td><td className="num">{t.opportunities}</td><td className="num">{t.confirmed}</td><td className="num">{fmtL(t.confirmed_value_inr)}</td><td className="num">{fmtPct(t.win_rate_pct)}</td><td className="num">{fmtPct(t.brand_to_confirmed_pct)}</td><td className="num">{fmtK(d.budget.total_budget_inr)}</td><td className="num">{fmtK(d.budget.total_spend_inr)}</td><td /><td /></tr></tfoot>
        </table></div>
        <p className="note">Brand totals are distinct brands, so campaign rows can sum to more (a brand reached by two campaigns counts once in the total).</p>
      </div>
    </div>
  );
}

// ---------------- DIAGNOSE ----------------
export function Diagnose({ d, tables, asOf, ask }: ViewProps) {
  const [dim, setDim] = useState<Dimension>('channel_group');
  const seg = useMemo(() => segments(d.model, dim), [d, dim]);
  const prevDash = useMemo(() => { const m = buildModel(tables, addDays(asOf, -7)); return Object.fromEntries([...m.campaignsById.keys()].map(id => [id, funnel(m, { campaignIds: [id] })])); }, [tables, asOf]);
  const stalled = [...d.model.latestOpp.values()].filter(o => OPEN_STAGES.includes(o.stage)).map((o): any => ({ ...o, days: Math.floor((Date.parse(`${asOf}T23:59:59+05:30`) - Date.parse(o.last_change_at)) / 86400000) })).filter(o => o.days >= 10).sort((a, b) => b.days - a.days);
  return (
    <div className="page">
      <div className="card"><div className="row"><h2>Compare segments</h2><span className="spacer" />
        <select value={dim} onChange={e => setDim(e.target.value as Dimension)} aria-label="Dimension">
          <option value="channel_group">Warm vs cold</option><option value="campaign">Campaign</option><option value="channel">Channel</option><option value="owner">Owner</option><option value="industry">Industry</option></select></div>
        <div className="scroll"><table className="t"><thead><tr><th>Segment</th><th className="num">Brands</th><th className="num">Conversations</th><th className="num">Meetings</th><th className="num">Opps</th><th className="num">Negotiations</th><th className="num">Confirmed</th><th className="num">Brand→partner</th><th className="num">Win rate</th><th className="num">Value</th><th className="num">Stalled</th></tr></thead>
          <tbody>{seg.map(s => <tr key={s.key}><td><b>{s.label}</b></td><td className="num">{s.brands_touched}</td><td className="num">{s.conversation_brands}</td><td className="num">{s.meeting_brands}</td><td className="num">{s.opportunities}</td><td className="num">{s.negotiations}</td><td className="num">{s.confirmed}</td><td className="num">{fmtPct(s.brand_to_confirmed_pct)}</td><td className="num">{fmtPct(s.win_rate_pct)}</td><td className="num">{fmtL(s.confirmed_value_inr)}</td><td className="num">{s.stalled_open}</td></tr>)}</tbody></table></div>
      </div>
      <div className="grid g3">
        {d.campaigns.map(c => (
          <div className="card" key={c.sponsor_campaign_id}>
            <div className="row"><h3>{c.campaign_name}</h3><span className="spacer" /><RulePill status={c.rule.status} /></div>
            <p className="note">{c.channel} · {c.owner_name}</p>
            <p style={{ fontSize: 14 }}>{c.bottleneck ? <>Biggest drop: <b>{c.bottleneck.from} → {c.bottleneck.to}</b> at <b>{c.bottleneck.rate}%</b> (of {c.bottleneck.base}).</> : 'Not enough volume to find a bottleneck.'}</p>
            <p className="note">{c.rule.reason}</p>
            <p className="note">Last 7 days: +{c.metrics.conversation_brands - (prevDash[c.sponsor_campaign_id]?.conversation_brands || 0)} conversations, +{c.metrics.opportunities - (prevDash[c.sponsor_campaign_id]?.opportunities || 0)} opps, +{c.metrics.confirmed - (prevDash[c.sponsor_campaign_id]?.confirmed || 0)} confirmed.</p>
            <button className="small" onClick={() => ask(`Diagnose ${c.campaign_name}: where is it losing brands, what is driving it, and what should we do?`)}>Ask why</button>
          </div>))}
      </div>
      <div className="card"><h2>Stalled deals ({stalled.length})</h2><p className="sub">Open opportunities with no stage change for 10+ days. 2025 warm deals took about 10 days from opportunity to signature.</p>
        <div className="scroll"><table className="t"><thead><tr><th>Brand</th><th>Campaign</th><th>Stage</th><th className="num">Proposed</th><th>Owner</th><th className="num">Days idle</th></tr></thead>
          <tbody>{stalled.map(o => <tr key={o.opportunity_id}><td>{o.brand_name}</td><td>{d.model.campaignsById.get(o.sponsor_campaign_id)?.campaign_name}</td><td>{o.stage}</td><td className="num">{fmtK(o.proposed_value_inr)}</td><td>{o.owner_name}</td><td className="num">{o.days}</td></tr>)}</tbody></table></div>
        {stalled.length > 0 && <button className="small" onClick={() => ask('Which stalled deals are worth rescuing first, and who should own the follow-up?')}>Ask the copilot to prioritise</button>}
      </div>
      <div className="card"><h2>Data quality</h2><p className="sub">How the source rules were applied to this snapshot.</p>
        <table className="t"><thead><tr><th>Table</th><th className="num">Duplicate import retries removed</th><th className="num">Rows after the snapshot hidden</th></tr></thead>
          <tbody>{Object.keys(d.data_quality.duplicate_rows_removed).filter(k => k !== 'event').map(k => <tr key={k}><td>{k}</td><td className="num">{d.data_quality.duplicate_rows_removed[k]}</td><td className="num">{d.data_quality.rows_after_cutoff_excluded[k]}</td></tr>)}</tbody></table>
        {Object.keys(d.data_quality.conflicting_ids).length > 0 && <p className="error">Conflicting rows share an ID: {JSON.stringify(d.data_quality.conflicting_ids)}</p>}
      </div>
    </div>
  );
}

// ---------------- DECIDE ----------------
export function Decide({ d, asOf, mutate, ask, goto }: ViewProps) {
  const order = { Scale: 0, Change: 1, Watch: 2, 'Not enough data': 3, Stop: 4 } as Record<string, number>;
  const ranked = [...d.campaigns].sort((a, b) => order[a.rule.status] - order[b.rule.status] || b.metrics.confirmed_value_inr - a.metrics.confirmed_value_inr);
  const stopIds = d.campaigns.filter(c => c.rule.status === 'Stop').map(c => c.sponsor_campaign_id);
  const stopBrands = stopIds.length ? funnel(d.model, { campaignIds: stopIds }).brands_touched : 0; // distinct brands
  const scaleNames = d.campaigns.filter(c => c.rule.status === 'Scale').map(c => c.campaign_name);
  const quickTask = async (c: typeof d.campaigns[number]) => {
    const title = c.rule.status === 'Scale' ? `Scale ${c.campaign_name}: double the lead volume` : c.rule.status === 'Stop' ? `Wind down ${c.campaign_name}; move owner time to warm channels` : `Fix late-stage conversion in ${c.campaign_name}`;
    await mutate(createTask({ title, campaign_id: c.sponsor_campaign_id, owner_name: c.owner_name, due_date: addDays(asOf, 7), priority: c.rule.status === 'Change' ? 'medium' : 'high', reason: c.rule.reason }, 'user'), [], 'Task created');
  };
  return (
    <div className="page">
      <div className="callout"><b>Reallocation:</b> {stopBrands} distinct brands sit in campaigns flagged Stop. {scaleNames.length ? <>Move that owner time to <b>{scaleNames.join(', ')}</b>, which meet the Scale rule.</> : 'No campaign meets the Scale rule yet.'} <button className="small" onClick={() => ask('Given current performance, how should we reallocate owner time and budget across campaigns this week? Draft the tasks.')}>Ask the copilot for a plan</button></div>
      <div className="card"><h2>Scale, change or stop</h2>
        <p className="sub">Scale: ≥30% of brands become partners and ≥60% win rate. Stop: 20+ brands, 0 partners, and 3+ closed or 5+ stalled deals. Change: 3+ opportunities but under 30% win rate. Under 5 brands or 3 closed deals: not enough data.</p>
        <table className="t"><thead><tr><th>Rule</th><th>Campaign</th><th>Why</th><th className="num">Value</th><th className="num">Open tasks</th><th /></tr></thead>
          <tbody>{ranked.map(c => <tr key={c.sponsor_campaign_id}><td><RulePill status={c.rule.status} /></td><td><b>{c.campaign_name}</b><div className="note">{c.owner_name}</div></td><td>{c.rule.reason}</td><td className="num">{fmtL(c.metrics.confirmed_value_inr)}</td><td className="num">{c.open_tasks}</td>
            <td><div className="row"><button className="small" onClick={() => quickTask(c)}>+ Task</button><button className="small ghost" onClick={() => goto('manage')}>Edit campaign</button></div></td></tr>)}</tbody></table>
      </div>
      <div className="grid g2">
        <div className="card"><h2>Team load</h2><p className="sub">Where owner time is going vs where deals come from.</p>
          <div className="scroll"><table className="t"><thead><tr><th>Owner</th><th className="num">Brands owned</th><th className="num">Confirmed</th><th className="num">Value</th><th className="num">Open deals</th><th className="num">Stalled</th><th className="num">Open tasks</th><th className="num">Overdue</th></tr></thead>
            <tbody>{d.owners.map(o => <tr key={o.owner_id}><td>{o.owner_name}</td><td className="num">{o.brands_owned}</td><td className="num">{o.confirmed}</td><td className="num">{fmtL(o.confirmed_value_inr)}</td><td className="num">{o.open_opportunities}</td><td className="num">{o.stalled_open}</td><td className="num">{o.open_tasks}</td><td className={`num ${o.overdue_tasks ? 'overdue' : ''}`}>{o.overdue_tasks}</td></tr>)}</tbody></table></div></div>
        <div className="card"><h2>Value by campaign</h2><p className="sub">Confirmed value, ranked.</p>
          <BarList rows={[...d.campaigns].sort((a, b) => b.metrics.confirmed_value_inr - a.metrics.confirmed_value_inr).map(c => ({ label: c.campaign_name, value: c.metrics.confirmed_value_inr }))} format={fmtL} /></div>
      </div>
    </div>
  );
}
