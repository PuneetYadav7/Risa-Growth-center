import { useState } from 'react';
import { Plus, Sparkles } from 'lucide-react';
import { createCampaign, createTask } from '../lib/actions';
import { ownerList, addDays, funnel, CampaignView, RuleStatus } from '../lib/analytics';
import { fmtMoney, fmtPct } from '../components/charts';
import { PageProps, Card, Button, Callout, DataTable, Column, Drawer, Field, Empty, ErrorNote, RuleBadge, SimBadge, Segmented, Badge, useAction, parseMoney, MONEY_ERROR, channelLabel, cap, CHANNEL_LABEL, fmtDate } from '../components/ui';

/** Task suggested by a campaign's rule verdict (used by the "+ Task" button). */
export function ruleTask(c: CampaignView, asOf: string) {
  const title = c.rule.status === 'Scale' ? `Scale ${c.campaign_name}: double the lead volume`
    : c.rule.status === 'Stop' ? `Wind down ${c.campaign_name}; move owner time to warm channels`
      : c.rule.status === 'Change' ? `Fix late-stage conversion in ${c.campaign_name}`
        : `Review ${c.campaign_name}: ${c.rule.status === 'Watch' ? 'mixed results' : 'collect enough data to judge it'}`;
  return createTask({ title, campaign_id: c.sponsor_campaign_id, owner_name: c.owner_name, due_date: addDays(asOf, 7),
    priority: c.rule.status === 'Stop' || c.rule.status === 'Scale' ? 'high' : 'medium', reason: c.rule.reason }, 'user');
}
export const campaignStatusTone = (s: string) => (s === 'active' ? 'plain' : 'idle');

export function RuleTaskButton({ c, asOf, mutate, tables }: Pick<PageProps, 'asOf' | 'mutate' | 'tables'> & { c: CampaignView }) {
  const act = useAction();
  const title = ruleTask(c, asOf)[0].data.title;
  const exists = tables.tasks.some(r => r.data.title === title && r.data.status !== 'done');
  return <><Button className="small" busy={act.busy} disabled={exists} title={exists ? 'An open task with this title already exists' : title}
    onClick={() => act.run(() => mutate(ruleTask(c, asOf), [], 'Task created'))}><Plus size={14} />{exists ? 'Task open' : 'Task'}</Button><ErrorNote>{act.error}</ErrorNote></>;
}

const BOARD: { title: string; includes: RuleStatus[] }[] = [
  { title: 'Scale', includes: ['Scale'] }, { title: 'Watch', includes: ['Watch', 'Not enough data'] }, { title: 'Change', includes: ['Change'] }, { title: 'Stop', includes: ['Stop'] },
];

export function Campaigns(props: PageProps) {
  const { d, asOf, ask, openCampaign } = props;
  const [view, setView] = useState<'table' | 'board'>('table');
  const [cols, setCols] = useState<'summary' | 'funnel'>('summary');
  const [f, setF] = useState({ q: '', channel: '', status: '', owner: '' });
  const [adding, setAdding] = useState(false);
  const list = d.campaigns.filter(c =>
    (!f.q || `${c.campaign_name} ${c.audience || ''}`.toLowerCase().includes(f.q.toLowerCase())) &&
    (!f.channel || c.channel === f.channel) && (!f.status || c.status === f.status) && (!f.owner || c.owner_name === f.owner));
  const uniq = (xs: string[]) => [...new Set(xs)].sort();
  const scale = d.campaigns.filter(c => c.rule.status === 'Scale').map(c => c.campaign_name);
  const stopIds = d.campaigns.filter(c => c.rule.status === 'Stop').map(c => c.sponsor_campaign_id);
  const stopBrands = stopIds.length ? funnel(d.model, { campaignIds: stopIds }).brands_touched : 0;

  const num = (key: string, label: string, get: (c: CampaignView) => number | null, fmt: (n: any) => React.ReactNode = n => n ?? '—'): Column<CampaignView> => ({ key, label, num: true, sort: get, render: c => fmt(get(c)) });
  const name: Column<CampaignView> = { key: 'name', label: 'Campaign', sort: c => c.campaign_name, render: c => <><b>{c.campaign_name}</b><div className="note">{c.sponsor_campaign_id}</div></> };
  const flag: Column<CampaignView> = { key: 'flag', label: 'Flag', sort: c => c.rule.status, render: c => <RuleBadge status={c.rule.status} /> };
  const summary: Column<CampaignView>[] = [name, flag,
    { key: 'channel', label: 'Channel', sort: c => c.channel, render: c => channelLabel(c.channel) },
    { key: 'owner', label: 'Owner', sort: c => c.owner_name, render: c => c.owner_name },
    { key: 'status', label: 'Status', sort: c => c.status, render: c => <Badge tone={campaignStatusTone(c.status)}>{cap(c.status)}</Badge> },
    { key: 'end', label: 'Deadline', sort: c => c.end_date, render: c => fmtDate(c.end_date) },
    num('budget', 'Budget', c => c.budget_inr, fmtMoney),
    { key: 'spend', label: 'Spent', num: true, sort: c => c.spend_inr, render: c => <>{fmtMoney(c.spend_inr)}{c.budget_simulated && <div><SimBadge /></div>}</> },
    num('brands', 'Prospects', c => c.metrics.brands_touched), num('conf', 'Confirmed', c => c.metrics.confirmed),
    num('b2p', 'Brand → partner', c => c.metrics.brand_to_confirmed_pct, fmtPct), num('cpp', 'Cost per partner', c => c.cost_per_partner_inr, fmtMoney),
    { key: 'audience', label: 'Audience', sort: c => c.audience, render: c => <span className="clip" title={c.audience}>{c.audience || '—'}</span> }];
  const funnelCols: Column<CampaignView>[] = [name, flag,
    num('brands', 'Prospects', c => c.metrics.brands_touched), num('reply', 'Reply rate', c => c.metrics.reply_rate_pct, fmtPct), num('conv', 'Conversations', c => c.metrics.conversation_brands),
    num('meet', 'Meetings', c => c.metrics.meeting_brands), num('qual', 'Qualified', c => c.metrics.qualified_brands), num('opps', 'Deals opened', c => c.metrics.opportunities),
    num('prop', 'Proposals', c => c.metrics.proposals), num('conf', 'Confirmed', c => c.metrics.confirmed), num('value', 'Confirmed value', c => c.metrics.confirmed_value_inr, fmtMoney),
    num('win', 'Win rate', c => c.metrics.win_rate_pct, fmtPct), num('tasks', 'Open tasks', c => c.open_tasks)];
  const T = d.totals;

  return (
    <div className="page">
      <Callout action={<Button className="small" onClick={() => ask('Given current performance, how should we reallocate owner time and budget across campaigns this week? Draft the tasks.')}><Sparkles size={14} />Ask for a plan</Button>}>
        <b>Reallocation:</b> {stopBrands} distinct brands sit in campaigns flagged Stop. {scale.length ? <>Move that owner time to <b>{scale.join(', ')}</b>, which meet the Scale rule.</> : 'No campaign meets the Scale rule yet.'}
      </Callout>
      <Card title={`Campaigns (${list.length})`} sub="Flags are calculated from funnel data and move automatically. Select a campaign for detail and editing."
        actions={<><Segmented label="View" value={view} options={[['table', 'Table'], ['board', 'Decision board']]} onChange={setView} /><Button className="primary" onClick={() => setAdding(true)}><Plus size={16} />Add campaign</Button></>}>
        <div className="filters">
          <input type="search" placeholder="Search name or audience" aria-label="Search campaigns" value={f.q} onChange={e => setF({ ...f, q: e.target.value })} />
          <select aria-label="Channel filter" value={f.channel} onChange={e => setF({ ...f, channel: e.target.value })}><option value="">All channels</option>{uniq(d.campaigns.map(c => c.channel)).map(x => <option key={x} value={x}>{channelLabel(x)}</option>)}</select>
          <select aria-label="Status filter" value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="">All statuses</option>{uniq(d.campaigns.map(c => c.status)).map(x => <option key={x} value={x}>{cap(x)}</option>)}</select>
          <select aria-label="Owner filter" value={f.owner} onChange={e => setF({ ...f, owner: e.target.value })}><option value="">All owners</option>{uniq(d.campaigns.map(c => c.owner_name)).map(x => <option key={x}>{x}</option>)}</select>
          {view === 'table' && <><span className="spacer" /><Segmented label="Columns" value={cols} options={[['summary', 'Budget and results'], ['funnel', 'Funnel metrics']]} onChange={setCols} /></>}
        </div>
        {!list.length ? <Empty action={<Button className="small" onClick={() => setF({ q: '', channel: '', status: '', owner: '' })}>Clear filters</Button>}>No campaign matches these filters.</Empty>
          : view === 'table' ? <>
            <DataTable key={cols} rows={list} rowKey={c => c.sponsor_campaign_id} onRowClick={c => openCampaign(c.sponsor_campaign_id)} columns={cols === 'summary' ? summary : funnelCols} empty={null}
              foot={list.length === d.campaigns.length ? <tr>{(cols === 'summary'
                ? ['All campaigns', '', '', '', '', '', fmtMoney(d.budget.total_budget_inr), fmtMoney(d.budget.total_spend_inr), T.brands_touched, T.confirmed, fmtPct(T.brand_to_confirmed_pct), fmtMoney(T.confirmed ? Math.round(d.budget.total_spend_inr / T.confirmed) : null), '']
                : ['All campaigns', '', T.brands_touched, fmtPct(T.reply_rate_pct), T.conversation_brands, T.meeting_brands, T.qualified_brands, T.opportunities, T.proposals, T.confirmed, fmtMoney(T.confirmed_value_inr), fmtPct(T.win_rate_pct), '']
              ).map((v, i) => <td key={i} className={i > (cols === 'summary' ? 5 : 1) ? 'num' : ''}>{v}</td>)}</tr> : undefined} />
            <p className="note">Brand totals are distinct brands, so campaign rows can add up to more.</p>
          </> : (
            <div className="board">
              {BOARD.map(col => { const items = list.filter(c => col.includes.includes(c.rule.status)); return (
                <div className="column" key={col.title}>
                  <h3>{col.title} <span className="muted">{items.length}</span></h3>
                  {!items.length && <p className="note">No campaign here.</p>}
                  {items.map(c => <article className="tile" key={c.sponsor_campaign_id}>
                    <b>{c.campaign_name}</b><span className="note">{c.owner_name} · {cap(c.status)}</span>
                    <RuleBadge status={c.rule.status} /><p className="note">{c.rule.reason}</p>
                    <div className="row"><Button className="small" onClick={() => openCampaign(c.sponsor_campaign_id)}>Open</Button><RuleTaskButton c={c} {...props} /></div>
                  </article>)}
                </div>); })}
            </div>)}
        <details className="rules"><summary>How flags are decided</summary>
          <p>Under 5 brands: not enough data. <b>Scale:</b> 3+ closed deals, at least 30% of brands become partners and at least 60% win rate. <b>Stop:</b> 20+ brands, no partner, and 3+ closed or 5+ stalled deals. <b>Change:</b> 3+ closed deals, 3+ deals opened and under 30% win rate. Otherwise, under 3 closed deals is not enough data; the rest are Watch.</p></details>
      </Card>
      {adding && <NewCampaignDrawer {...props} onClose={() => setAdding(false)} />}
    </div>
  );
}

function NewCampaignDrawer({ d, asOf, mutate, onClose }: PageProps & { onClose: () => void }) {
  const owners = ownerList(d.model);
  const defaultEnd = asOf < '2025-04-10' ? '2025-04-10' : addDays(asOf, 14);
  const [f, setF] = useState({ campaign_name: '', channel: 'introduction', objective: '', audience: '', owner_id: owners[0]?.owner_id || '', budget: '10,000', start: asOf, end: defaultEnd });
  const act = useAction();
  const budget = parseMoney(f.budget);
  const errors = { budget: budget === null ? MONEY_ERROR : '', end: f.end < f.start ? 'The end date cannot be before the start date.' : '' };
  const ready = !!f.campaign_name.trim() && !!f.owner_id && !!f.start && !!f.end && !errors.budget && !errors.end;
  const save = () => act.run(async () => {
    const owner = owners.find(o => o.owner_id === f.owner_id)!;
    await mutate(createCampaign({ campaign_name: f.campaign_name.trim(), channel: f.channel, objective: f.objective, audience: f.audience, owner_id: owner.owner_id, owner_name: owner.owner_name,
      planned_start_at: `${f.start}T09:00:00+05:30`, planned_end_at: `${f.end}T18:00:00+05:30`, budget_inr: budget! }, asOf), [], 'Campaign created');
    onClose();
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Drawer title="Add campaign" sub="Created as Planned on the snapshot date." onClose={onClose}
      footer={<><Button onClick={onClose}>Cancel</Button><Button className="primary" busy={act.busy} disabled={!ready} title={ready ? undefined : 'Fill in the required fields'} onClick={save}>Create campaign</Button></>}>
      <div className="form">
        <Field label="Name" required wide><input value={f.campaign_name} onChange={set('campaign_name')} placeholder="e.g. Partner-gets-partner referrals" /></Field>
        <Field label="Channel"><select value={f.channel} onChange={set('channel')}>{Object.entries(CHANNEL_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>
        <Field label="Owner" required><select value={f.owner_id} onChange={set('owner_id')}>{owners.map(o => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}</select></Field>
        <Field label="Objective" wide><input value={f.objective} onChange={set('objective')} /></Field>
        <Field label="Audience" wide><input value={f.audience} onChange={set('audience')} /></Field>
        <Field label="Start date" required><input type="date" value={f.start} onChange={set('start')} /></Field>
        <Field label="End date" required error={errors.end}><input type="date" value={f.end} min={f.start} onChange={set('end')} /></Field>
        <Field label="Budget (₹)" required error={errors.budget}><input inputMode="numeric" value={f.budget} onChange={set('budget')} /></Field>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
    </Drawer>
  );
}
