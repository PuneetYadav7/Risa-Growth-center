import { useMemo } from 'react';
import { ArrowRight, Sparkles } from 'lucide-react';
import { bottleneck, weeklyTrend, HISTORY_START } from '../lib/analytics';
import { FLOOR, AIM, runPlan, evaluateBets, BetSignals, PLAN_CASE_LABEL } from '../lib/plan';
import type { Task } from '../lib/types';
import { LineChart, fmtMoney, fmtPct } from '../components/charts';
import { PageProps, Card, Kpi, Delta, Callout, Button, RuleBadge, Badge, SimBadge, Empty, fmtDate, cap } from '../components/ui';

export function Overview({ d, tables, asOf, ask, goto, planCase, openCampaign }: PageProps) {
  const t = d.totals; const tv = d.targets_vs_actual; const w = d.week_over_week;
  const trend = useMemo(() => weeklyTrend(tables, HISTORY_START, asOf), [tables, asOf]);
  const plan = runPlan(planCase === 'floor' ? FLOOR : AIM);
  const worst = bottleneck(t);
  const spent = d.budget.total_spend_inr, budget = d.budget.total_budget_inr;
  const blended = t.confirmed ? Math.round(spent / t.confirmed) : null;
  const attention = d.campaigns.filter(c => c.rule.status === 'Stop' || c.rule.status === 'Change');
  const signals = (tables.settings.find(r => r.data.key === 'bet_signals')?.data.signals || {}) as BetSignals;
  const tripped = evaluateBets(signals).filter(b => b.status === 'Stop' || b.status === 'Change');
  const deadlines = tables.tasks.map(r => r.data as Task).filter(x => x.status !== 'done' && x.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!)).slice(0, 5);
  const eventStart = String((d.model.rows as any).event?.[0]?.event_starts_at || '').slice(0, 10);

  return (
    <div className="page">
      <div className="grid kpis">
        <Kpi label="Cash recorded" value={fmtMoney(d.cash.payments_recorded_inr)} tip="Sum of payments the team has recorded up to the snapshot date. The source data has no payment records."
          meta={<><div>Next edition target, {PLAN_CASE_LABEL[planCase]}: <b>{fmtMoney(plan.cash_before_fest_inr)}</b></div><div>{d.cash.payments_count} payments · expected collectible {fmtMoney(d.cash.expected_collectible_inr)} at {fmtPct(d.cash.collection_rate_assumption * 100)} <Badge tone="plain">Assumed</Badge></div></>} />
        <Kpi label="Confirmed partnerships" value={<>{t.confirmed}{tv && <small> / {tv.confirmed_partnerships.goal}</small>}</>} tip="Opportunities whose latest stage is Confirmed. The goal is the 2025 target in force on the snapshot date."
          progress={tv?.confirmed_partnerships.pct_of_goal} spark={trend.map(x => x.confirmed)}
          meta={<><div>{tv ? `${fmtPct(tv.confirmed_partnerships.pct_of_goal)} of the 2025 goal` : 'No goal on this date'}</div><Delta value={w.confirmed.change} /></>} />
        <Kpi label="Confirmed value" value={fmtMoney(t.confirmed_value_inr)} tip="Reported value of confirmed deals. This is not cash received." spark={trend.map(x => x.confirmed_value_inr)}
          meta={<><div>Cash-type {fmtMoney(t.confirmed_cash_inr)} · in-kind {fmtMoney(t.confirmed_in_kind_inr)}</div><Delta value={w.confirmed_value_inr.change} format={fmtMoney} /></>} />
        <Kpi label="Qualified brands" value={<>{t.qualified_brands}{tv && <small> / {tv.qualified_brands.goal}</small>}</>} tip="Brands whose latest qualification status is qualified." progress={tv?.qualified_brands.pct_of_goal} spark={trend.map(x => x.qualified)}
          meta={<><div>{tv ? `${fmtPct(tv.qualified_brands.pct_of_goal)} of the 2025 goal` : 'No goal on this date'}</div><Delta value={w.qualified_brands.change} /></>} />
        <Kpi label="Open pipeline" value={fmtMoney(t.open_pipeline_inr)} tip="Sum of proposed value on deals not yet confirmed, lost or withdrawn."
          meta={<><div>{t.open} open deals · {t.stalled_open} stalled 10+ days</div><Delta value={w.open_pipeline_inr.change} format={fmtMoney} /></>} />
        <Kpi label="Projected partnerships" value={d.forecast.projected_confirmed} tip={d.forecast.method}
          meta={d.forecast.event_passed ? 'The 2025 fest has passed, so open deals add nothing.' : `Projected value ${fmtMoney(d.forecast.projected_value_inr)}`} />
        <Kpi label="Spend vs budget" value={<>{fmtMoney(spent)}<small> / {fmtMoney(budget)}</small></>} tip="Total campaign spend divided by total campaign budget." badge={d.budget.simulated ? <SimBadge /> : undefined}
          progress={budget ? (spent / budget) * 100 : null} meta={budget ? `${fmtPct((spent / budget) * 100)} used · ${fmtMoney(budget - spent)} left` : 'No budget entered'} />
        <Kpi label="Blended cost per partner" value={fmtMoney(blended)} tip="Total campaign spend ÷ confirmed partnerships. The closest measure to CAC in this data." badge={d.budget.simulated ? <SimBadge /> : undefined}
          meta="Includes spend on campaigns that won no partner" />
      </div>

      {d.cash.payments_recorded_inr === 0 && (
        <Callout tone="warn" action={<Button className="small" onClick={() => ask('How much cash have we actually collected, and what is at risk?')}><Sparkles size={14} />Ask the copilot</Button>}>
          <b>Signed is not banked.</b> No payment is recorded, so cash collected is ₹0. {fmtMoney(t.confirmed_value_inr)} is reported deal value. Record payments on the Pipeline page.
        </Callout>)}

      <div className="grid two">
        <Card title="Confirmed partnerships vs goal" sub="Cumulative, weekly. The goal steps up when the revised plan starts on 15 Mar.">
          <LineChart data={trend} x="week_ending" marker={eventStart ? { date: eventStart, label: 'Fest' } : undefined}
            series={[{ key: 'confirmed', label: 'Actual', color: 'var(--series-1)' }, { key: 'confirmed_goal', label: 'Goal', color: 'var(--series-2)', dashed: true, step: true }]} />
        </Card>
        <Card title="Qualified brands vs goal" sub={`Cumulative, weekly, up to ${fmtDate(asOf)}.`}>
          <LineChart data={trend} x="week_ending" marker={eventStart ? { date: eventStart, label: 'Fest' } : undefined}
            series={[{ key: 'qualified', label: 'Actual', color: 'var(--series-1)' }, { key: 'qualified_goal', label: 'Goal', color: 'var(--series-2)', dashed: true, step: true }]} />
        </Card>
      </div>

      <div className="grid three">
        <Card title="Top bottleneck" sub="The funnel step with the lowest conversion, among steps with 3 or more entering.">
          {worst ? <>
            <div className="big-stat">{fmtPct(worst.rate)}</div>
            <p><b>{cap(worst.from)} → {worst.to}</b>, from {worst.base} entering.</p>
            <div className="row"><Button className="small" onClick={() => goto('funnel')}>Open funnel<ArrowRight size={14} /></Button>
              <Button className="small ghost" onClick={() => ask(`Our weakest funnel step is ${worst.from} → ${worst.to}. Why, and what should we do?`)}><Sparkles size={14} />Ask why</Button></div>
          </> : <Empty>Not enough volume to find a bottleneck on this date.</Empty>}
        </Card>

        <Card title="Needs attention" sub="Campaigns on a Stop or Change rule, and tripped 2026 bet rules.">
          {!attention.length && !tripped.length ? <Empty>Nothing has crossed a stop or change threshold.</Empty> : (
            <ul className="list">
              {attention.map(c => <li key={c.sponsor_campaign_id}><RuleBadge status={c.rule.status} /><span className="grow">{c.campaign_name}</span><Button className="small" onClick={() => { goto('campaigns'); openCampaign(c.sponsor_campaign_id); }}>Open</Button></li>)}
              {tripped.map(b => <li key={b.id}><RuleBadge status={b.status} /><span className="grow">{b.name}</span><Button className="small" onClick={() => goto('budget')}>Open</Button></li>)}
            </ul>)}
        </Card>

        <Card title="Upcoming deadlines" sub="The next 5 open tasks by due date." actions={<Button className="small ghost" onClick={() => goto('tasks')}>All tasks</Button>}>
          {!deadlines.length ? <Empty action={<Button className="small" onClick={() => goto('tasks')}>Add a task</Button>}>No open task has a due date.</Empty> : (
            <ul className="list">{deadlines.map(x => <li key={x.task_id}><span className="grow">{x.title}<small>{x.owner_name || 'No owner'}</small></span>
              <Badge tone={x.due_date! < asOf ? 'bad' : 'idle'}>{x.due_date! < asOf ? 'Overdue ' : ''}{fmtDate(x.due_date)}</Badge></li>)}</ul>)}
        </Card>
      </div>
    </div>
  );
}
