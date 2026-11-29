import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { FLOOR, AIM, runPlan, betWaterfall, SLIDE3_RULES, INPUT_NOTES, PlanInputs, scoredBets, evaluateBets, BetSignals, SignalKey, PLAN_CASE_LABEL } from '../lib/plan';
import { saveSettingsDoc } from '../lib/actions';
import { funnel } from '../lib/analytics';
import { BarList, fmtINR, fmtMoney, fmtPct } from '../components/charts';
import { PageProps, ScenarioState, Card, Kpi, Button, Callout, DataTable, Field, Empty, ErrorNote, RuleBadge, SimBadge, Segmented, Badge, useAction, parseMoney, Tip } from '../components/ui';

type Tab = 'budget' | 'scenario' | 'bets';
const PCT_KEYS: (keyof PlanInputs)[] = ['renewal_rate', 'warm_rate', 'cold_close_rate', 'cash_share', 'withdrawal_rate', 'collection_rate'];
const isMoneyKey = (k: keyof PlanInputs) => k.endsWith('deal') || k === 'anchor_value';
export const showInput = (k: keyof PlanInputs, v: number) => (PCT_KEYS.includes(k) ? fmtPct(v * 100) : isMoneyKey(k) ? fmtINR(v) : String(v));

/** Inputs for the early signals each bet is judged on (slide 3). */
const SIGNALS: { id: string; fields: { key: SignalKey; label: string; yesNo?: boolean }[] }[] = [
  { id: 'cash', fields: [{ key: 'cash_signings', label: 'Signings so far' }, { key: 'cash_advance_paid_pct', label: '% paid advance in 7 days' }, { key: 'cash_days_to_sign', label: 'Days to sign' }] },
  { id: 'renewal', fields: [{ key: 'renewal_packs', label: 'Proof Packs sent' }, { key: 'renewal_renewed', label: 'Renewed' }] },
  { id: 'referral', fields: [{ key: 'referral_signings', label: 'Signings asked' }, { key: 'referral_intros', label: 'Intros received' }, { key: 'referral_meet_pct', label: '% of intros that met' }] },
  { id: 'inbound', fields: [{ key: 'inbound_forms_per_week', label: 'Forms a week' }, { key: 'inbound_qualify_pct', label: '% that qualify' }] },
  { id: 'anchor', fields: [{ key: 'anchor_meetings', label: 'Senior meetings' }, { key: 'anchor_proposal', label: 'Proposal sent', yesNo: true }, { key: 'anchor_verbal_yes', label: 'Verbal yes', yesNo: true }] },
  { id: 'cold', fields: [{ key: 'cold_closed', label: 'Of 15 negotiations, closed' }] },
  { id: 'guardrail', fields: [{ key: 'guard_confirmed_inr', label: 'Confirmed value so far (₹)' }, { key: 'guard_plan_inr', label: 'Planned value by now (₹)' }] },
];

export function Budget(props: PageProps & { scenario: ScenarioState }) {
  const [tab, setTab] = useState<Tab>('budget');
  return (
    <div className="page">
      <Segmented label="Section" value={tab} options={[['budget', 'Campaign budget'], ['scenario', 'Plan scenarios'], ['bets', 'Five bets and rules']]} onChange={setTab} />
      {tab === 'budget' ? <BudgetTab {...props} /> : tab === 'scenario' ? <ScenarioTab {...props} /> : <BetsTab {...props} />}
    </div>
  );
}

function BudgetTab({ d, openCampaign }: PageProps) {
  const total = d.budget.total_budget_inr, spent = d.budget.total_spend_inr;
  return (
    <>
      <div className="grid kpis">
        <Kpi label="Allocated" value={fmtMoney(total)} tip="Sum of campaign budgets." badge={d.budget.simulated ? <SimBadge /> : undefined} meta="The 2026 plan separately assumes a ₹1L budget." />
        <Kpi label="Spent" value={fmtMoney(spent)} tip="Sum of campaign spend." progress={total ? (spent / total) * 100 : null} meta={total ? `${fmtPct((spent / total) * 100)} of allocated` : 'No budget entered'} />
        <Kpi label="Remaining" value={fmtMoney(total - spent)} tip="Allocated minus spent." />
        <Kpi label="Blended cost per partner" value={fmtMoney(d.totals.confirmed ? Math.round(spent / d.totals.confirmed) : null)} tip="Total spend ÷ confirmed partnerships." />
      </div>
      <Callout tone="warn">The sponsor dataset has no spend. Seeded budgets and spend are <b>simulated</b>, so cost and return figures show how the tool works, not proven results. Select a campaign to enter real figures.</Callout>
      <Card title="Budget by campaign">
        <DataTable rows={d.campaigns} rowKey={c => c.sponsor_campaign_id} onRowClick={c => openCampaign(c.sponsor_campaign_id)} empty={<Empty>No campaigns on this date.</Empty>}
          columns={[
            { key: 'name', label: 'Campaign', sort: c => c.campaign_name, render: c => <><b>{c.campaign_name}</b>{c.budget_simulated && <> <SimBadge /></>}</> },
            { key: 'budget', label: 'Allocated', num: true, sort: c => c.budget_inr, render: c => fmtMoney(c.budget_inr) },
            { key: 'spend', label: 'Spent', num: true, sort: c => c.spend_inr, render: c => fmtMoney(c.spend_inr) },
            { key: 'left', label: 'Remaining', num: true, sort: c => (c.budget_inr ?? 0) - (c.spend_inr ?? 0), render: c => { const r = (c.budget_inr ?? 0) - (c.spend_inr ?? 0); return r < 0 ? <Badge tone="bad">Over by {fmtMoney(-r)}</Badge> : fmtMoney(r); } },
            { key: 'used', label: 'Used', num: true, sort: c => (c.budget_inr ? (c.spend_inr ?? 0) / c.budget_inr : null), render: c => fmtPct(c.budget_inr ? ((c.spend_inr ?? 0) / c.budget_inr) * 100 : null) },
            { key: 'cpp', label: <>Cost per partner</>, num: true, sort: c => c.cost_per_partner_inr, render: c => fmtMoney(c.cost_per_partner_inr) },
            { key: 'roi', label: <>Value per ₹ spent <Tip text="Confirmed value ÷ spend. Confirmed value is not cash received." /></>, num: true, sort: c => (c.spend_inr ? c.metrics.confirmed_value_inr / c.spend_inr : null), render: c => (c.spend_inr ? `${(c.metrics.confirmed_value_inr / c.spend_inr).toFixed(1)}×` : '—') },
            { key: 'flag', label: 'Flag', sort: c => c.rule.status, render: c => <RuleBadge status={c.rule.status} /> },
          ]} />
      </Card>
      <Card title="Confirmed value by campaign" sub="Ranked.">
        <BarList rows={[...d.campaigns].sort((a, b) => b.metrics.confirmed_value_inr - a.metrics.confirmed_value_inr).map(c => ({ label: c.campaign_name, value: c.metrics.confirmed_value_inr }))} format={fmtMoney} />
      </Card>
    </>
  );
}

function ScenarioTab({ tables, mutate, ask, planCase, scenario: [inp, setInp] }: PageProps & { scenario: ScenarioState }) {
  const floor = runPlan(FLOOR), aim = runPlan(AIM), mine = runPlan(inp);
  const keys = Object.keys(FLOOR) as (keyof PlanInputs)[];
  const saved = tables.settings.find(r => r.data.key === 'plan_scenario')?.data.inputs as PlanInputs | undefined;
  const act = useAction();
  const unsaved = JSON.stringify(inp) !== JSON.stringify(saved || AIM);
  const update = (k: keyof PlanInputs, text: string) => {
    let n = Math.max(0, Number(text) || 0);
    if (PCT_KEYS.includes(k)) n = Math.min(100, n) / 100;
    setInp({ ...inp, [k]: n });
  };
  return (
    <>
      <Callout>The next-edition plan from the strategy deck, as a working model. Change any input to see the cash outcome. Inputs marked <Badge tone="plain">Assumed</Badge> are judgements; the rest come from the 2025 data.</Callout>
      <div className="grid three">
        {([['floor', PLAN_CASE_LABEL.floor, floor], ['aim', PLAN_CASE_LABEL.aim, aim], ['mine', 'Your scenario', mine]] as const).map(([k, label, r]) => (
          <div className={`card kpi ${planCase === k ? 'selected' : ''}`} key={k}><div className="kpi-label"><span>{label}: cash before the fest</span></div><div className="kpi-value">{fmtMoney(r.cash_before_fest_inr)}</div>
            <div className="kpi-meta">{r.deals.total.toFixed(1)} deals · {fmtMoney(r.confirmed_value_inr)} confirmed · {fmtMoney(r.after_withdrawals_inr)} cash-type after withdrawals{k === 'mine' && <div>{fmtMoney(r.cash_before_fest_inr - (planCase === 'floor' ? floor : aim).cash_before_fest_inr)} against {PLAN_CASE_LABEL[planCase]}</div>}</div></div>))}
      </div>
      <Card title="Inputs" sub={saved ? 'A saved scenario is loaded for the whole team. The copilot can read it.' : 'Starts from the aim. Save to share it and let the copilot read it.'}
        actions={<><Button className="small" onClick={() => setInp({ ...FLOOR })}>Load floor</Button><Button className="small" onClick={() => setInp({ ...AIM })}>Load aim</Button>
          <Button className="small ghost" onClick={() => ask('Walk me through what moves the plan most: which assumption is the biggest risk to the ₹45L aim?')}><Sparkles size={14} />Ask the copilot</Button></>}>
        <div className="table-wrap"><table className="t"><thead><tr><th>Input</th><th>Tag</th><th className="num">Floor</th><th className="num">Aim</th><th className="num">Your scenario</th></tr></thead>
          <tbody>{keys.map(k => (
            <tr key={k}><td>{INPUT_NOTES[k].label}<div className="note">{INPUT_NOTES[k].note}</div></td>
              <td>{INPUT_NOTES[k].source === 'assumption' ? <Badge tone="plain">Assumed</Badge> : <Badge tone="plain">Sourced</Badge>}</td>
              <td className="num">{showInput(k, FLOOR[k])}</td><td className="num">{showInput(k, AIM[k])}</td>
              <td className="num"><span className="unit">{isMoneyKey(k) ? '₹' : ''}<input className="num-input" type="number" min={0} max={PCT_KEYS.includes(k) ? 100 : undefined} step="any" value={PCT_KEYS.includes(k) ? Math.round(inp[k] * 1000) / 10 : inp[k]} onChange={e => update(k, e.target.value)} aria-label={INPUT_NOTES[k].label} />{PCT_KEYS.includes(k) ? '%' : ''}</span></td></tr>))}</tbody></table></div>
        <ErrorNote>{act.error}</ErrorNote>
        <div className="row"><Button className="primary" busy={act.busy} disabled={!unsaved} title={unsaved ? undefined : 'Nothing has changed'} onClick={() => act.run(() => mutate(saveSettingsDoc('plan_scenario', { inputs: inp }, tables), [], 'Scenario saved'))}>Save scenario</Button>
          <Button disabled={!unsaved} onClick={() => setInp({ ...(saved || AIM) })}>Discard changes</Button></div>
      </Card>
      <Card title="Cash added in rank order" sub="Each bet is added on top of the floor in rank order, so nothing is counted twice.">
        <BarList rows={betWaterfall().map(w => ({ label: w.bet, value: w.adds_inr }))} format={fmtMoney} />
      </Card>
    </>
  );
}

function BetsTab({ d, tables, mutate, ask, openCampaign }: PageProps) {
  const saved = (tables.settings.find(r => r.data.key === 'bet_signals')?.data.signals || {}) as BetSignals;
  const asText = (s: BetSignals) => Object.fromEntries(Object.entries(s).map(([k, v]) => [k, String(v)])) as Partial<Record<SignalKey, string>>;
  const [draft, setDraft] = useState<Partial<Record<SignalKey, string>> | null>(null);
  const text = draft ?? asText(saved);
  const act = useAction();
  const parsed: BetSignals = {};
  const bad: string[] = [];
  for (const [k, v] of Object.entries(text) as [SignalKey, string][]) {
    if (v === '') continue;
    const n = k.endsWith('_inr') ? parseMoney(v) : Number(v);
    if (n === null || !Number.isFinite(n) || n < 0 || (k.endsWith('_pct') && n > 100)) bad.push(k); else parsed[k] = n;
  }
  const statuses = evaluateBets(parsed);
  const set = (k: SignalKey, v: string) => setDraft({ ...text, [k]: v });
  const save = () => act.run(async () => {
    if (bad.length) throw new Error('Fix the highlighted values: use numbers of 0 or more, and keep percentages at 100 or less.');
    await mutate(saveSettingsDoc('bet_signals', { signals: parsed }, tables), [], 'Bet signals saved'); setDraft(null);
  });
  return (
    <>
      <Card title="Five ranked bets and the capped test" sub="Score = cash added (₹L) × confidence (high 1.0, medium 0.7, low 0.4) ÷ owner-weeks. Rejected: more cold email (0 of 141), in-kind counted as cash, discounts, paid listings.">
        <DataTable rows={scoredBets()} rowKey={b => b.id} empty={null}
          columns={[
            { key: 'name', label: 'Bet', render: b => <><b>{b.name}</b><div className="note">{b.what}</div></> },
            { key: 'adds', label: 'Adds', num: true, sort: b => b.adds_inr, render: b => <>{fmtMoney(b.adds_inr)}<div className="note">{b.meetings} meetings</div></> },
            { key: 'budget', label: 'Budget', num: true, sort: b => b.budget_inr, render: b => fmtMoney(b.budget_inr) },
            { key: 'who', label: 'Owner and weeks', render: b => <>{b.owners}<div className="note">{b.weeks}</div></> },
            { key: 'test', label: 'Test and KPI', render: b => b.test },
            { key: 'score', label: 'Score', num: true, sort: b => b.score, render: b => b.score.toFixed(b.score < 1 ? 2 : 1) },
            { key: 'call', label: 'Call', render: b => <Badge tone="plain">{b.call}</Badge> },
          ]} />
      </Card>
      <Card title="Each bet from prospect to cash" sub="Built from campaigns linked to a bet. To link one, open the campaign and set “Executes 2026 bet”. Plan columns are the slide 2 additions.">
        <div className="table-wrap"><table className="t"><thead><tr><th>Bet</th><th>Linked campaigns</th><th className="num">Prospects</th><th className="num">Conversations</th><th className="num">Meetings</th><th className="num">Plan added meetings</th><th className="num">Proposals</th><th className="num">Signed</th><th className="num">Cash recorded</th><th className="num">Plan added cash</th><th>Rule status</th></tr></thead>
          <tbody>{scoredBets().map(b => {
            const linked = d.campaigns.filter(c => c.bet_id === b.id);
            const f = linked.length ? funnel(d.model, { campaignIds: linked.map(c => c.sponsor_campaign_id) }) : null;
            const status = statuses.find(x => x.id === b.id)!;
            return <tr key={b.id}><td><b>{b.name}</b></td>
              <td>{linked.length ? linked.map(c => <button type="button" className="link-btn" key={c.sponsor_campaign_id} onClick={() => openCampaign(c.sponsor_campaign_id)}>{c.campaign_name}</button>) : <span className="muted">None linked</span>}</td>
              <td className="num">{f?.brands_touched ?? '—'}</td><td className="num">{f?.conversation_brands ?? '—'}</td><td className="num">{f?.meeting_brands ?? '—'}</td><td className="num">{b.meetings}</td><td className="num">{f?.proposals ?? '—'}</td><td className="num">{f?.confirmed ?? '—'}</td>
              <td className="num">{linked.length ? fmtMoney(linked.reduce((s, c) => s + c.cash_recorded_inr, 0)) : '—'}</td><td className="num">{fmtMoney(b.adds_inr)}</td><td><RuleBadge status={status.status} /></td></tr>;
          })}</tbody></table></div>
      </Card>
      <Card title="Early-signal tracker" sub="Enter what you measure in the next edition. Each rule from slide 3 is applied as you type; blank means not measured. These are team entries, not 2025 data."
        actions={<><label className="inline">Campaign week<input className="num-input" type="number" min={0} max={20} value={text.week ?? ''} onChange={e => set('week', e.target.value)} /></label>
          <Button className="small ghost" onClick={() => ask('Check the 2026 bet rules: which are tripped, why, and what task should we create?')}><Sparkles size={14} />Ask the copilot</Button></>}>
        <div className="grid two">
          {SIGNALS.map(group => { const s = statuses.find(x => x.id === group.id)!; return (
            <div className="tile" key={group.id}>
              <div className="row"><b>{s.name}</b><span className="spacer" /><RuleBadge status={s.status} /></div>
              <p className="note">{s.reason}{s.action && <> <b>Action:</b> {s.action}</>}</p>
              <div className="form tight">{group.fields.map(f => <Field key={f.key} label={f.label} error={bad.includes(f.key) ? 'Invalid value' : ''}>
                {f.yesNo ? <select value={text[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}><option value="">Not known</option><option value="1">Yes</option><option value="0">No</option></select>
                  : <input inputMode="decimal" value={text[f.key] ?? ''} onChange={e => set(f.key, e.target.value)} />}</Field>)}</div>
            </div>); })}
        </div>
        <ErrorNote>{act.error}</ErrorNote>
        <div className="row"><Button className="primary" busy={act.busy} disabled={!draft} title={draft ? undefined : 'Nothing has changed'} onClick={save}>Save signals</Button><Button disabled={!draft} onClick={() => { setDraft(null); act.setError(''); }}>Cancel</Button></div>
      </Card>
      <Card title="Scale, change or stop rules" sub="As written on slide 3 of the strategy deck.">
        <div className="table-wrap"><table className="t"><thead><tr><th>Bet</th><th>Early signal</th><th>Scale if</th><th>Change if</th><th>Stop if</th></tr></thead>
          <tbody>{SLIDE3_RULES.map(r => <tr key={r.bet}><td><b>{r.bet}</b><div className="note">{r.variable}</div></td><td>{r.signal}</td><td>{r.scale}</td><td>{r.change}</td><td>{r.stop}</td></tr>)}</tbody></table></div>
      </Card>
    </>
  );
}
