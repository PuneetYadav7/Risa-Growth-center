import { useMemo, useState } from 'react';
import { ViewProps } from './views';
import { Stage, Task, OPEN_STAGES } from '../lib/types';
import { changeStage, createOpportunity, addPayment, createTask, updateTask, upsertCampaignMeta, createCampaign } from '../lib/actions';
import { ownerList, addDays } from '../lib/analytics';
import { RulePill, fmtK, fmtL } from './charts';

const STAGES: Stage[] = ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'];

// ---------------- PIPELINE ----------------
export function Pipeline({ d, tables, asOf, mutate }: ViewProps) {
  const [filter, setFilter] = useState({ status: 'open', campaign: '', q: '' });
  const [edit, setEdit] = useState<{ id: string; stage: Stage; value: string } | null>(null);
  const [pay, setPay] = useState<{ id: string; amount: string; kind: 'advance' | 'balance' | 'full' } | null>(null);
  const [newOpp, setNewOpp] = useState({ brand_id: '', campaign: '', value: '75000', support: 'cash' as 'cash' | 'in_kind' });
  const [err, setErr] = useState('');
  const m = d.model;
  const paidBy = useMemo(() => { const p: Record<string, number> = {}; for (const r of tables.payments) p[r.data.opportunity_id] = (p[r.data.opportunity_id] || 0) + r.data.amount_inr; return p; }, [tables]);
  const rows = [...m.latestOpp.values()].filter(o =>
    (filter.status === 'all' || (filter.status === 'open' ? OPEN_STAGES.includes(o.stage) : o.stage === filter.status)) &&
    (!filter.campaign || o.sponsor_campaign_id === filter.campaign) &&
    (!filter.q || o.brand_name.toLowerCase().includes(filter.q.toLowerCase()))).sort((a, b) => Date.parse(b.last_change_at) - Date.parse(a.last_change_at));
  const run = async (fn: () => any, msg: string) => { setErr(''); try { await mutate(fn(), [], msg); } catch (e: any) { setErr(e.message); } };
  return (
    <div className="page">
      <div className="callout">Changes take effect on the selected snapshot date (<b>{asOf}</b>, 18:00 IST) and are added as a new history version; the original records are never overwritten. Every chart and the copilot update straight away.</div>
      {err && <div className="error">{err}</div>}
      <div className="card"><div className="row"><h2>Pipeline ({rows.length})</h2><span className="spacer" />
        <input placeholder="Search brand" value={filter.q} onChange={e => setFilter({ ...filter, q: e.target.value })} />
        <select value={filter.status} onChange={e => setFilter({ ...filter, status: e.target.value })} aria-label="Stage filter"><option value="open">Open</option><option value="all">All</option>{STAGES.map(s => <option key={s} value={s}>{s}</option>)}</select>
        <select value={filter.campaign} onChange={e => setFilter({ ...filter, campaign: e.target.value })} aria-label="Campaign filter"><option value="">All campaigns</option>{[...m.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></div>
        <div className="scroll"><table className="t"><thead><tr><th>Brand</th><th>Campaign</th><th>Type</th><th>Stage</th><th className="num">Proposed</th><th className="num">Confirmed</th><th className="num">Cash recorded</th><th>Last change</th><th>Owner</th><th>Actions</th></tr></thead>
          <tbody>{rows.map(o => (
            <tr key={o.opportunity_id}>
              <td><b>{o.brand_name}</b><div className="note">{o.opportunity_id} · {o.industry}</div></td><td>{m.campaignsById.get(o.sponsor_campaign_id)?.campaign_name}</td><td>{o.support_type}</td>
              <td>{edit?.id === o.opportunity_id ? <div className="row">
                <select value={edit.stage} onChange={e => setEdit({ ...edit, stage: e.target.value as Stage })}>{STAGES.map(s => <option key={s}>{s}</option>)}</select>
                <input style={{ width: 90 }} value={edit.value} onChange={e => setEdit({ ...edit, value: e.target.value })} aria-label="Value ₹" />
                <button className="small primary" onClick={() => run(() => changeStage(tables, asOf, o.opportunity_id, edit.stage, { proposed_value_inr: Number(edit.value) || o.proposed_value_inr, confirmed_value_inr: edit.stage === 'partner_confirmed' ? Number(edit.value) || o.proposed_value_inr : undefined }), 'Stage updated').then(() => setEdit(null))}>Save</button>
                <button className="small ghost" onClick={() => setEdit(null)}>Cancel</button></div> : o.stage}</td>
              <td className="num">{fmtK(o.proposed_value_inr)}</td><td className="num">{fmtK(o.confirmed_value_inr)}</td><td className="num">{fmtK(paidBy[o.opportunity_id] || 0)}</td>
              <td>{String(o.last_change_at).slice(0, 10)}</td><td>{o.owner_name}</td>
              <td><div className="row">
                <button className="small" onClick={() => setEdit({ id: o.opportunity_id, stage: o.stage, value: String(o.proposed_value_inr || '') })}>Change stage</button>
                {o.stage === 'partner_confirmed' && (pay?.id === o.opportunity_id ?
                  <><input style={{ width: 80 }} value={pay.amount} onChange={e => setPay({ ...pay, amount: e.target.value })} aria-label="Amount ₹" />
                    <select value={pay.kind} onChange={e => setPay({ ...pay, kind: e.target.value as any })}><option>advance</option><option>balance</option><option>full</option></select>
                    <button className="small primary" onClick={() => run(() => addPayment(tables, asOf, { opportunity_id: o.opportunity_id, amount_inr: Number(pay.amount), kind: pay.kind }), 'Payment recorded').then(() => setPay(null))}>Save</button></>
                  : <button className="small" onClick={() => setPay({ id: o.opportunity_id, amount: String(Math.round((o.confirmed_value_inr || 0) / 2)), kind: 'advance' })}>Record payment</button>)}
              </div></td>
            </tr>))}</tbody></table></div>
      </div>
      <div className="card"><h2>New opportunity</h2>
        <div className="form">
          <label>Brand<select value={newOpp.brand_id} onChange={e => setNewOpp({ ...newOpp, brand_id: e.target.value })}><option value="">Choose…</option>{m.rows.brands.slice().sort((a, b) => a.brand_name.localeCompare(b.brand_name)).map(b => <option key={b.brand_id} value={b.brand_id}>{b.brand_name} ({b.brand_id})</option>)}</select></label>
          <label>Campaign<select value={newOpp.campaign} onChange={e => setNewOpp({ ...newOpp, campaign: e.target.value })}><option value="">Choose…</option>{[...m.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></label>
          <label>Support<select value={newOpp.support} onChange={e => setNewOpp({ ...newOpp, support: e.target.value as any })}><option value="cash">cash</option><option value="in_kind">in_kind</option></select></label>
          <label>Proposed value ₹<input value={newOpp.value} onChange={e => setNewOpp({ ...newOpp, value: e.target.value })} /></label>
          <button className="primary" disabled={!newOpp.brand_id || !newOpp.campaign} onClick={() => run(() => createOpportunity(tables, asOf, { brand_id: newOpp.brand_id, sponsor_campaign_id: newOpp.campaign, support_type: newOpp.support, proposed_value_inr: Number(newOpp.value) || 0 }), 'Opportunity created')}>Add opportunity</button>
        </div>
      </div>
    </div>
  );
}

// ---------------- CAMPAIGNS & TASKS ----------------
export function Manage({ d, tables, asOf, mutate }: ViewProps) {
  const owners = ownerList(d.model);
  const [err, setErr] = useState('');
  const [taskF, setTaskF] = useState({ status: 'open', owner: '', campaign: '' });
  const blank = { title: '', campaign_id: '', owner_name: owners[0]?.owner_name || '', due_date: addDays(asOf, 7), priority: 'medium' as Task['priority'], description: '' };
  const [nt, setNt] = useState(blank);
  const [nc, setNc] = useState({ campaign_name: '', channel: 'introduction', objective: '', audience: '', owner_id: owners[0]?.owner_id || '', budget_inr: '10000' });
  const run = async (fn: () => any, msg: string) => { setErr(''); try { await mutate(fn(), [], msg); return true; } catch (e: any) { setErr(e.message); return false; } };
  const tasks = tables.tasks.map(r => r.data as Task).filter(t =>
    (taskF.status === 'all' || (taskF.status === 'open' ? t.status !== 'done' : t.status === taskF.status)) &&
    (!taskF.owner || t.owner_name === taskF.owner) && (!taskF.campaign || t.campaign_id === taskF.campaign))
    .sort((a, b) => (a.due_date || '9').localeCompare(b.due_date || '9'));
  const campName = (id?: string | null) => (id ? d.model.campaignsById.get(id)?.campaign_name || id : '—');
  return (
    <div className="page">
      {err && <div className="error">{err}</div>}
      <div className="card"><h2>Campaigns</h2><p className="sub">Status, budget, spend and notes save as you edit. Seeded budgets are simulated; once you edit a value it counts as entered data.</p>
        <div className="scroll"><table className="t"><thead><tr><th>Campaign</th><th>Owner</th><th>Rule</th><th>Status</th><th className="num">Budget ₹</th><th className="num">Spend ₹</th><th>Notes</th></tr></thead>
          <tbody>{d.campaigns.map(c => (
            <tr key={c.sponsor_campaign_id}>
              <td><b>{c.campaign_name}</b><div className="note">{c.sponsor_campaign_id} · {c.channel} · {c.objective}</div></td><td>{c.owner_name}</td><td><RulePill status={c.rule.status} /></td>
              <td><select value={c.status} onChange={e => run(() => upsertCampaignMeta(tables, c.sponsor_campaign_id, { status: e.target.value as any }), 'Campaign updated')}>{['planned', 'active', 'paused', 'stopped'].map(s => <option key={s}>{s}</option>)}</select></td>
              <td className="num"><input style={{ width: 90, textAlign: 'right' }} defaultValue={c.budget_inr ?? 0} onBlur={e => Number(e.target.value) !== c.budget_inr && run(() => upsertCampaignMeta(tables, c.sponsor_campaign_id, { budget_inr: Number(e.target.value) || 0 }), 'Budget saved')} />{c.budget_simulated && <div><span className="pill sim">simulated</span></div>}</td>
              <td className="num"><input style={{ width: 90, textAlign: 'right' }} defaultValue={c.spend_inr ?? 0} onBlur={e => Number(e.target.value) !== c.spend_inr && run(() => upsertCampaignMeta(tables, c.sponsor_campaign_id, { spend_inr: Number(e.target.value) || 0 }), 'Spend saved')} /></td>
              <td><input style={{ width: 220 }} defaultValue={c.notes || ''} onBlur={e => e.target.value !== (c.notes || '') && run(() => upsertCampaignMeta(tables, c.sponsor_campaign_id, { notes: e.target.value }), 'Notes saved')} /></td>
            </tr>))}</tbody></table></div>
        <h3 style={{ marginTop: 14 }}>New campaign</h3>
        <div className="form">
          <label>Name<input value={nc.campaign_name} onChange={e => setNc({ ...nc, campaign_name: e.target.value })} placeholder="e.g. Partner-gets-partner referrals" /></label>
          <label>Channel<select value={nc.channel} onChange={e => setNc({ ...nc, channel: e.target.value })}>{['introduction', 'web_inbound', 'email', 'linkedin'].map(c => <option key={c}>{c}</option>)}</select></label>
          <label>Objective<input value={nc.objective} onChange={e => setNc({ ...nc, objective: e.target.value })} /></label>
          <label>Audience<input value={nc.audience} onChange={e => setNc({ ...nc, audience: e.target.value })} /></label>
          <label>Owner<select value={nc.owner_id} onChange={e => setNc({ ...nc, owner_id: e.target.value })}>{owners.map(o => <option key={o.owner_id} value={o.owner_id}>{o.owner_name}</option>)}</select></label>
          <label>Budget ₹<input value={nc.budget_inr} onChange={e => setNc({ ...nc, budget_inr: e.target.value })} /></label>
          <button className="primary" disabled={!nc.campaign_name.trim()} onClick={async () => {
            const o = owners.find(x => x.owner_id === nc.owner_id)!;
            if (await run(() => createCampaign({ ...nc, owner_name: o.owner_name, planned_start_at: `${asOf}T09:00:00+05:30`, planned_end_at: '2025-04-10T18:00:00+05:30', budget_inr: Number(nc.budget_inr) || 0 }, asOf), 'Campaign created')) setNc({ ...nc, campaign_name: '', objective: '', audience: '' });
          }}>Create campaign</button>
        </div>
      </div>

      <div className="card"><div className="row"><h2>Tasks ({tasks.length})</h2><span className="spacer" />
        <select value={taskF.status} onChange={e => setTaskF({ ...taskF, status: e.target.value })} aria-label="Task status"><option value="open">Open</option><option value="all">All</option>{['todo', 'in_progress', 'blocked', 'done'].map(s => <option key={s}>{s}</option>)}</select>
        <select value={taskF.owner} onChange={e => setTaskF({ ...taskF, owner: e.target.value })} aria-label="Task owner"><option value="">All owners</option>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select>
        <select value={taskF.campaign} onChange={e => setTaskF({ ...taskF, campaign: e.target.value })} aria-label="Task campaign"><option value="">All campaigns</option>{[...d.model.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></div>
        <div className="scroll"><table className="t"><thead><tr><th>Task</th><th>Campaign</th><th>Owner</th><th>Due</th><th>Priority</th><th>Status</th><th>Source</th></tr></thead>
          <tbody>{tasks.map(t => { const overdue = t.status !== 'done' && t.due_date && t.due_date < asOf; return (
            <tr key={t.task_id}>
              <td><b>{t.title}</b>{t.reason && <div className="note">Why: {t.reason}</div>}{t.description && <div className="note">{t.description}</div>}</td>
              <td>{campName(t.campaign_id)}</td>
              <td><select value={t.owner_name || ''} onChange={e => run(() => updateTask(tables, t.task_id, { owner_name: e.target.value }), 'Task updated')}><option value="">—</option>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select></td>
              <td><input type="date" value={t.due_date || ''} onChange={e => run(() => updateTask(tables, t.task_id, { due_date: e.target.value }), 'Task updated')} />{overdue && <div className="overdue">Overdue</div>}</td>
              <td><select value={t.priority} onChange={e => run(() => updateTask(tables, t.task_id, { priority: e.target.value as any }), 'Task updated')}>{['high', 'medium', 'low'].map(p => <option key={p}>{p}</option>)}</select></td>
              <td><select value={t.status} onChange={e => run(() => updateTask(tables, t.task_id, { status: e.target.value as any }), 'Task updated')}>{['todo', 'in_progress', 'blocked', 'done'].map(s => <option key={s}>{s}</option>)}</select></td>
              <td>{t.source === 'ai' ? <span className="pill ai">AI, confirmed</span> : t.source === 'simulated' ? <span className="pill sim">simulated</span> : 'manual'}</td>
            </tr>); })}</tbody></table></div>
        <h3 style={{ marginTop: 14 }}>New task</h3>
        <div className="form">
          <label style={{ gridColumn: 'span 2' }}>Title<input value={nt.title} onChange={e => setNt({ ...nt, title: e.target.value })} /></label>
          <label>Campaign<select value={nt.campaign_id} onChange={e => setNt({ ...nt, campaign_id: e.target.value })}><option value="">—</option>{[...d.model.campaignsById.values()].map(c => <option key={c.sponsor_campaign_id} value={c.sponsor_campaign_id}>{c.campaign_name}</option>)}</select></label>
          <label>Owner<select value={nt.owner_name} onChange={e => setNt({ ...nt, owner_name: e.target.value })}>{owners.map(o => <option key={o.owner_id}>{o.owner_name}</option>)}</select></label>
          <label>Due<input type="date" value={nt.due_date} onChange={e => setNt({ ...nt, due_date: e.target.value })} /></label>
          <label>Priority<select value={nt.priority} onChange={e => setNt({ ...nt, priority: e.target.value as any })}>{['high', 'medium', 'low'].map(p => <option key={p}>{p}</option>)}</select></label>
          <button className="primary" disabled={!nt.title.trim()} onClick={async () => { if (await run(() => createTask({ ...nt, campaign_id: nt.campaign_id || null }, 'user'), 'Task created')) setNt(blank); }}>Add task</button>
        </div>
      </div>
      <p className="note">Cash recorded so far: {fmtL(d.cash.payments_recorded_inr)} across {d.cash.payments_count} payments.</p>
    </div>
  );
}
