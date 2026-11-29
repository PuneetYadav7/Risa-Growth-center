import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Sparkles } from 'lucide-react';
import { segments, Dimension, funnel, buildModel, addDays, cutoffMs, FunnelMetrics } from '../lib/analytics';
import { OPEN_STAGES, Stage } from '../lib/types';
import { FLOOR, AIM, runPlan, PLAN_STAGES, PLAN_CASE_LABEL } from '../lib/plan';
import { Funnel as FunnelChart, fmtMoney, fmtPct } from '../components/charts';
import { PageProps, Card, Button, RuleBadge, Badge, Segmented, DataTable, Column, Empty, STAGE_LABEL, channelLabel, Tip } from '../components/ui';

type StageKey = 'prospects' | 'conversations' | 'proposals' | 'signed' | 'cash';
const DIMENSIONS: [Dimension, string][] = [['channel_group', 'Warm vs cold'], ['campaign', 'Campaign'], ['channel', 'Channel'], ['owner', 'Owner'], ['industry', 'Industry']];
const segLabel = (dim: Dimension, label: string) => (dim === 'channel' ? channelLabel(label) : label);

export function Funnel({ d, tables, asOf, ask, planCase, openCampaign }: PageProps) {
  const [stage, setStage] = useState<StageKey>('conversations');
  const [dim, setDim] = useState<Dimension>('channel_group');
  const t = d.totals;
  const plan = PLAN_STAGES[planCase];
  // The base plan works no cold brands, so the 2025 actuals can be limited to warm or cold campaigns.
  const [scope, setScope] = useState<'all' | 'warm' | 'cold'>('all');
  const scoped = scope === 'all' ? t : d.channel_groups.find(g => g.key === scope)!;
  const inScope = d.campaigns.filter(c => scope === 'all' || c.channel_group === scope);
  const cashRecorded = scope === 'all' ? d.cash.payments_recorded_inr : inScope.reduce((s, c) => s + c.cash_recorded_inr, 0);
  const planCash = runPlan(planCase === 'floor' ? FLOOR : AIM).cash_before_fest_inr;

  const stages: { key: StageKey; label: string; tip: string; actual: number; plan: number; money?: boolean; of: (m: FunnelMetrics) => number }[] = [
    { key: 'prospects', label: 'Prospects', tip: 'Distinct brands with any interaction.', actual: scoped.brands_touched, plan: plan.prospects, of: m => m.brands_touched },
    { key: 'conversations', label: 'Conversations', tip: 'Brands with a reply, an introduction or an inbound form.', actual: scoped.conversation_brands, plan: plan.conversations, of: m => m.conversation_brands },
    { key: 'proposals', label: 'Proposals', tip: 'Deals that reached Proposal sent.', actual: scoped.proposals, plan: plan.proposals, of: m => m.proposals },
    { key: 'signed', label: 'Signed deals', tip: 'Deals whose latest stage is Confirmed.', actual: scoped.confirmed, plan: plan.signed, of: m => m.confirmed },
    { key: 'cash', label: 'Cash collected', tip: 'Payments recorded in this tool. Shown in rupees; the plan figure is cash banked before the fest.', actual: cashRecorded, plan: planCash, money: true, of: () => 0 },
  ];
  const selected = stages.find(s => s.key === stage)!;
  const maxCount = Math.max(...stages.filter(s => !s.money).map(s => Math.max(s.actual, s.plan)), 1);

  const contributing = inScope.map(c => ({ ...c, count: stage === 'cash' ? c.cash_recorded_inr : selected.of(c.metrics) })).filter(c => c.count > 0);
  const contribTotal = contributing.reduce((s, c) => s + c.count, 0);

  const seg = useMemo(() => segments(d.model, dim), [d, dim]);
  const [days, setDays] = useState<'7' | '14' | '30'>('14');
  const since = addDays(asOf, -Number(days));
  const before = useMemo(() => { const m = buildModel(tables, since); return { total: funnel(m), byId: Object.fromEntries([...m.campaignsById.keys()].map(id => [id, funnel(m, { campaignIds: [id] })])) }; }, [tables, since]);
  const prev = before.byId;
  const CHANGE = [['conversation_brands', 'Conversations'], ['meeting_brands', 'Meetings'], ['opportunities', 'Deals opened'], ['proposals', 'Proposals'], ['confirmed', 'Confirmed'], ['lost', 'Lost'], ['confirmed_value_inr', 'Confirmed value']] as const;
  const delta = (now: FunnelMetrics, then: FunnelMetrics | undefined, k: (typeof CHANGE)[number][0]) => (now[k] as number) - ((then?.[k] as number) || 0);
  const stalled = [...d.model.latestOpp.values()].filter(o => OPEN_STAGES.includes(o.stage))
    .map((o): any => ({ ...o, days: Math.floor((cutoffMs(asOf) - Date.parse(o.last_change_at)) / 86400000) })).filter(o => o.days >= 10);

  const segColumns: Column<(typeof seg)[number]>[] = [
    { key: 'label', label: 'Segment', sort: s => s.label, render: s => <b>{segLabel(dim, s.label)}</b> },
    ...([['brands_touched', 'Prospects'], ['conversation_brands', 'Conversations'], ['meeting_brands', 'Meetings'], ['opportunities', 'Deals opened'], ['proposals', 'Proposals'], ['negotiations', 'Negotiations'], ['confirmed', 'Confirmed']] as const)
      .map(([k, l]) => ({ key: k, label: l, num: true, sort: (s: any) => s[k], render: (s: any) => s[k] })),
    { key: 'b2p', label: 'Brand → partner', num: true, sort: s => s.brand_to_confirmed_pct, render: s => fmtPct(s.brand_to_confirmed_pct) },
    { key: 'win', label: 'Win rate', num: true, sort: s => s.win_rate_pct, render: s => fmtPct(s.win_rate_pct) },
    { key: 'value', label: 'Confirmed value', num: true, sort: s => s.confirmed_value_inr, render: s => fmtMoney(s.confirmed_value_inr) },
    { key: 'stalled', label: 'Stalled', num: true, sort: s => s.stalled_open, render: s => s.stalled_open },
  ];

  return (
    <div className="page">
      <Card title="Prospects to cash" sub={`Actual on ${asOf} against the next-edition plan, ${PLAN_CASE_LABEL[planCase]}, from the strategy deck appendix. Select a stage to see which campaigns feed it.`}
        actions={<Segmented label="2025 actuals" value={scope} options={[['all', 'All brands'], ['warm', 'Warm'], ['cold', 'Cold']]} onChange={setScope} />}>
        <div className="cash-funnel">
          {stages.map((s, i) => {
            const before = stages[i - 1];
            const actualRate = before && !s.money && before.actual ? (s.actual / before.actual) * 100 : null;
            const planRate = before && !s.money && before.plan ? (s.plan / before.plan) * 100 : null;
            const diff = actualRate != null && planRate != null ? actualRate - planRate : null;
            return (
              <button type="button" key={s.key} className={`stage ${stage === s.key ? 'on' : ''}`} aria-pressed={stage === s.key} onClick={() => setStage(s.key)}>
                <span className="stage-label">{s.label} <Tip text={s.tip} /></span>
                <span className="stage-value">{s.money ? fmtMoney(s.actual) : s.actual}</span>
                <span className="muted">Plan {s.money ? fmtMoney(s.plan) : s.plan}</span>
                <span className="stage-bar" aria-hidden><i style={{ width: `${Math.min(100, (s.money ? (s.plan ? s.actual / s.plan : 0) : s.actual / maxCount) * 100)}%` }} /></span>
                {diff != null ? <>
                  <span className="stage-rate">{fmtPct(actualRate)} <span className="muted">from previous</span></span>
                  <Badge tone={diff >= 0 ? 'good' : 'warn'}>{diff >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}Plan {fmtPct(planRate)}</Badge>
                </> : <span className="muted">{s.money ? (s.actual ? 'Recorded payments' : 'No payment recorded') : 'Start of funnel'}</span>}
              </button>);
          })}
        </div>
        <p className="note">Green means the 2025 step rate is at or above the planned rate; amber means below it. The deck sets no stop threshold for stages, so none is shown here. Stop rules apply to campaigns and bets.</p>
        {planCase === 'floor' && scope !== 'warm' && <p className="note">The base plan works renewals and new warm brands only. Choose <b>Warm</b> for a like-for-like comparison.</p>}
      </Card>

      <Card title={`Campaigns feeding: ${selected.label}`} sub="A brand reached by two campaigns counts in both rows, so rows can add up to more than the stage total.">
        <DataTable rows={contributing} rowKey={c => c.sponsor_campaign_id} onRowClick={c => openCampaign(c.sponsor_campaign_id)} initialSort={{ key: 'count', dir: -1 }}
          empty={<Empty>{stage === 'cash' ? 'No cash is recorded yet. Record a payment on the Pipeline page.' : 'No campaign has reached this stage on this date.'}</Empty>}
          columns={[
            { key: 'name', label: 'Campaign', sort: c => c.campaign_name, render: c => <><b>{c.campaign_name}</b><div className="note">{channelLabel(c.channel)} · {c.owner_name}</div></> },
            { key: 'count', label: selected.label, num: true, sort: c => c.count, render: c => (selected.money ? fmtMoney(c.count) : c.count) },
            { key: 'share', label: 'Share of rows', num: true, sort: c => c.count, render: c => fmtPct(contribTotal ? (c.count / contribTotal) * 100 : null) },
            { key: 'rule', label: 'Flag', sort: c => c.rule.status, render: c => <RuleBadge status={c.rule.status} /> },
          ]} />
      </Card>

      <Card title="Breakdown" sub="The same funnel split by segment. The data has no college field, so there is no college split."
        actions={<Segmented label="Breakdown" value={dim} options={DIMENSIONS} onChange={setDim} />}>
        <DataTable rows={seg} rowKey={s => s.key} columns={segColumns} empty={<Empty>No segments on this date.</Empty>} />
      </Card>

      <div className="grid two">
        <Card title="Detailed funnel" sub="Brands are counted once by ID. Deals can be opened before a meeting.">
          <FunnelChart steps={[
            { label: 'Brands touched', value: t.brands_touched }, { label: 'Conversations', value: t.conversation_brands }, { label: 'Meetings held', value: t.meeting_brands },
            { label: 'Qualified', value: t.qualified_brands, ratio: false }, { label: 'Deals opened', value: t.opportunities, ratio: false }, { label: 'Proposals sent', value: t.proposals },
            { label: 'Negotiations', value: t.negotiations }, { label: 'Confirmed', value: t.confirmed }]} />
          <p className="note">A dash means the step is not a true subset of the one above, so a percentage would mislead.</p>
        </Card>
        <Card title={`Stalled deals (${stalled.length})`} sub="Open deals with no stage change for 10+ days. 2025 warm deals took about 10 days to sign."
          actions={stalled.length > 0 && <Button className="small" onClick={() => ask('Which stalled deals are worth rescuing first, and who should own the follow-up?')}><Sparkles size={14} />Prioritise</Button>}>
          <DataTable rows={stalled} rowKey={o => o.opportunity_id} pageSize={8} initialSort={{ key: 'days', dir: -1 }} empty={<Empty>No deal is stalled.</Empty>}
            columns={[
              { key: 'brand', label: 'Brand', sort: o => o.brand_name, render: o => <>{o.brand_name}<div className="note">{o.owner_name}</div></> },
              { key: 'campaign', label: 'Campaign', sort: o => d.model.campaignsById.get(o.sponsor_campaign_id)?.campaign_name, render: o => d.model.campaignsById.get(o.sponsor_campaign_id)?.campaign_name },
              { key: 'stage', label: 'Stage', sort: o => o.stage, render: o => STAGE_LABEL[o.stage as Stage] },
              { key: 'value', label: 'Proposed', num: true, sort: o => o.proposed_value_inr, render: o => fmtMoney(o.proposed_value_inr) },
              { key: 'days', label: 'Days idle', num: true, sort: o => o.days, render: o => o.days },
            ]} />
        </Card>
      </div>

      <Card title="What changed, and which campaigns drove it" sub={`${asOf} compared with ${since}. Deals can move back a stage, so a change can be negative.`}
        actions={<><Segmented label="Compare over" value={days} options={[['7', '7 days'], ['14', '14 days'], ['30', '30 days']]} onChange={setDays} />
          <Button className="small ghost" onClick={() => ask(`What changed between ${since} and ${asOf}, and which campaigns drove it?`)}><Sparkles size={14} />Explain</Button></>}>
        <div className="table-wrap"><table className="t"><thead><tr><th>Campaign</th>{CHANGE.map(([k, l]) => <th key={k} className="num">{l}</th>)}</tr></thead>
          <tbody>{d.campaigns.map(c => <tr key={c.sponsor_campaign_id}><td>{c.campaign_name}</td>{CHANGE.map(([k]) => { const n = delta(c.metrics, prev[c.sponsor_campaign_id], k); return <td key={k} className={`num ${n ? '' : 'muted'}`}>{n > 0 ? '+' : ''}{k === 'confirmed_value_inr' ? fmtMoney(n) : n}</td>; })}</tr>)}</tbody>
          <tfoot><tr><td>All campaigns</td>{CHANGE.map(([k]) => { const n = delta(t, before.total, k); return <td key={k} className="num">{n > 0 ? '+' : ''}{k === 'confirmed_value_inr' ? fmtMoney(n) : n}</td>; })}</tr></tfoot></table></div>
      </Card>

      <h2 className="section-title">Where each campaign is losing brands</h2>
      <div className="grid three">
        {d.campaigns.map(c => (
          <Card key={c.sponsor_campaign_id} title={c.campaign_name} sub={`${channelLabel(c.channel)} · ${c.owner_name}`} actions={<RuleBadge status={c.rule.status} />}>
            <p>{c.bottleneck ? <>Biggest drop: <b>{c.bottleneck.from} → {c.bottleneck.to}</b> at <b>{fmtPct(c.bottleneck.rate)}</b> (of {c.bottleneck.base}).</> : 'Not enough volume to find a bottleneck.'}</p>
            <p className="note">{c.rule.reason}</p>
            <div className="row"><Button className="small" onClick={() => openCampaign(c.sponsor_campaign_id)}>Open campaign</Button>
              <Button className="small ghost" onClick={() => ask(`Diagnose ${c.campaign_name}: where is it losing brands, what is driving it, and what should we do?`)}><Sparkles size={14} />Ask why</Button></div>
          </Card>))}
      </div>
    </div>
  );
}
