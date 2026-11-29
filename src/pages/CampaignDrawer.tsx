// Campaign detail, available from every page: metrics over time, editing, linked tasks and change history.
import { useMemo, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { upsertCampaignMeta } from '../lib/actions';
import { buildModel, funnel, weeklyTrend, addDays, ownerList } from '../lib/analytics';
import { BETS } from '../lib/plan';
import { Activity, CampaignMeta, Task } from '../lib/types';
import { LineChart, fmtMoney, fmtPct } from '../components/charts';
import { PageProps, Drawer, Button, Field, ErrorNote, RuleBadge, SimBadge, Badge, useAction, parseMoney, MONEY_ERROR, channelLabel, cap, fmtDate, TASK_STATUS_LABEL } from '../components/ui';
import { ChangeList } from './DataPage';
import { RuleTaskButton } from './Campaigns';

export function CampaignDrawer(props: PageProps & { id: string; onClose: () => void }) {
  const { d, tables, asOf, mutate, ask, goto, id, onClose } = props;
  const c = d.campaigns.find(x => x.sponsor_campaign_id === id);
  const weeks = useMemo(() => weeklyTrend(tables, '2025-01-15', asOf).map(w => {
    const f = funnel(buildModel(tables, w.week_ending), { campaignIds: [id] });
    return { week_ending: w.week_ending, conversations: f.conversation_brands, deals: f.opportunities, confirmed: f.confirmed };
  }), [tables, asOf, id]);

  // The form shows saved values until the user types; "draft" holds only unsaved edits, so it can never go stale.
  const [draft, setDraft] = useState<Partial<Record<'status' | 'budget' | 'spend' | 'notes' | 'owner' | 'end' | 'bet', string>>>({});
  const act = useAction();
  if (!c) return null;
  const owners = ownerList(d.model);
  const saved = { status: c.status, budget: String(c.budget_inr ?? 0), spend: String(c.spend_inr ?? 0), notes: c.notes || '', owner: c.owner_name, end: c.end_date || '', bet: c.bet_id || '' };
  const v = { ...saved, ...draft };
  const dirty = (Object.keys(draft) as (keyof typeof saved)[]).filter(k => draft[k] !== saved[k]);
  const save = () => act.run(async () => {
    const patch: Partial<CampaignMeta> = {};
    for (const k of dirty) {
      if (k === 'budget' || k === 'spend') {
        const n = parseMoney(v[k]); if (n === null) throw new Error(`${cap(k)}: ${MONEY_ERROR}`);
        patch[k === 'budget' ? 'budget_inr' : 'spend_inr'] = n;
      } else if (k === 'status') patch.status = v.status as CampaignMeta['status'];
      else if (k === 'owner') { patch.owner_name = v.owner; patch.owner_id = owners.find(o => o.owner_name === v.owner)?.owner_id; }
      else if (k === 'end') { if (!v.end) throw new Error('A campaign needs an end date.'); patch.end_date = v.end; }
      else if (k === 'bet') patch.bet_id = v.bet;
      else patch.notes = v.notes;
    }
    await mutate(upsertCampaignMeta(tables, id, patch), [], 'Campaign saved');
    setDraft({});
  });
  const close = () => { if (!dirty.length || confirm('Discard your unsaved changes to this campaign?')) onClose(); };
  const tasks = tables.tasks.map(r => r.data as Task).filter(t => t.campaign_id === id);
  const history = tables.activity.map(r => r.data as Activity).filter(a => a.campaign_id === id).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 15);
  const m = c.metrics;
  const set = (k: keyof typeof saved) => (e: { target: { value: string } }) => setDraft({ ...draft, [k]: e.target.value });

  return (
    <Drawer title={c.campaign_name} sub={`${c.sponsor_campaign_id} · ${channelLabel(c.channel)} · ${c.owner_name}`} onClose={close}>
      <div className="row"><RuleBadge status={c.rule.status} /><Badge tone="plain">{cap(c.status)}</Badge>{c.end_date && <Badge tone="plain">Ends {fmtDate(c.end_date)}</Badge>}{c.budget_simulated && <SimBadge />}</div>
      <p>{c.rule.reason}</p>
      {c.bottleneck && <p className="note">Biggest drop: {c.bottleneck.from} → {c.bottleneck.to} at {fmtPct(c.bottleneck.rate)} (of {c.bottleneck.base}).</p>}
      {(c.objective || c.audience) && <p className="note">{[c.objective && `Objective: ${c.objective}`, c.audience && `Audience: ${c.audience}`].filter(Boolean).join(' · ')}</p>}
      <div className="stats">
        {([['Prospects', m.brands_touched], ['Conversations', m.conversation_brands], ['Meetings', m.meeting_brands], ['Deals opened', m.opportunities], ['Confirmed', m.confirmed],
          ['Confirmed value', fmtMoney(m.confirmed_value_inr)], ['Win rate', fmtPct(m.win_rate_pct)], ['Cost per partner', fmtMoney(c.cost_per_partner_inr)], ['Cash recorded', fmtMoney(c.cash_recorded_inr)]] as const)
          .map(([l, x]) => <div key={l}><span>{l}</span><b>{x}</b></div>)}
      </div>
      <div className="row"><RuleTaskButton c={c} {...props} />
        <Button className="small ghost" onClick={() => { onClose(); ask(`Diagnose ${c.campaign_name}: where is it losing brands, what is driving it, and what should we do?`); }}><Sparkles size={14} />Ask why</Button></div>

      <h3>Over time</h3>
      <LineChart data={weeks} x="week_ending" height={170} series={[
        { key: 'conversations', label: 'Conversations', color: 'var(--series-3)' }, { key: 'deals', label: 'Deals opened', color: 'var(--series-2)' }, { key: 'confirmed', label: 'Confirmed', color: 'var(--series-1)' }]} />

      <h3>Edit</h3>
      <div className="form">
        <Field label="Status"><select value={v.status} onChange={set('status')}>{['planned', 'active', 'paused', 'stopped'].map(s => <option key={s} value={s}>{cap(s)}</option>)}</select></Field>
        <Field label="Budget (₹)"><input inputMode="numeric" value={v.budget} onChange={set('budget')} /></Field>
        <Field label="Spend (₹)"><input inputMode="numeric" value={v.spend} onChange={set('spend')} /></Field>
        <Field label="Owner"><select value={v.owner} onChange={set('owner')}>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select></Field>
        <Field label="End date (deadline)"><input type="date" value={v.end} onChange={set('end')} /></Field>
        <Field label="Executes 2026 bet"><select value={v.bet} onChange={set('bet')}><option value="">None</option>{BETS.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></Field>
        <Field label="Notes" wide><textarea rows={3} value={v.notes} onChange={set('notes')} /></Field>
      </div>
      <ErrorNote>{act.error}</ErrorNote>
      <div className="row"><Button className="primary" busy={act.busy} disabled={!dirty.length} title={dirty.length ? undefined : 'Nothing has changed'} onClick={save}>Save changes</Button>
        <Button disabled={!dirty.length} onClick={() => { setDraft({}); act.setError(''); }}>Cancel</Button></div>

      <h3>Linked tasks ({tasks.length})</h3>
      {!tasks.length ? <p className="note">No task is linked to this campaign.</p> : <ul className="list">{tasks.map(t => <li key={t.task_id}><span className="grow">{t.title}<small>{t.owner_name || 'No owner'} · due {fmtDate(t.due_date)}</small></span>
        <Badge tone={t.status === 'done' ? 'good' : t.due_date && t.due_date < asOf ? 'bad' : 'idle'}>{TASK_STATUS_LABEL[t.status]}</Badge></li>)}</ul>}
      <Button className="small" onClick={() => { onClose(); goto('tasks'); }}>Go to Tasks</Button>

      <h3>Change history</h3>
      {!history.length ? <p className="note">No changes have been made in the app since the last reset. Compared with {fmtDate(addDays(asOf, -7))}, funnel changes show on the Funnel page.</p> : <ChangeList items={history} />}
    </Drawer>
  );
}
