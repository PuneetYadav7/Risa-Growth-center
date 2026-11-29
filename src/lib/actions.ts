// Domain mutations. Each returns the records to save; the app applies them to state and persists them.
// Pipeline edits never overwrite history: a stage change appends a new full-state version, stamped at
// the selected snapshot date, so every snapshot stays consistent with the source rules.
import { Rec, Tables, Task, Payment, CampaignMeta, Settings, Stage, Activity } from './types';
import { buildModel } from './analytics';

const now = () => new Date().toISOString();
const uid = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toUpperCase();
/** Express an instant in +05:30, like the source data. */
const toIst = (ms: number) => `${new Date(ms + 5.5 * 3600000).toISOString().slice(0, 19)}+05:30`;
/**
 * Edits made while viewing date D take effect at 18:00 IST on D. When an earlier version already sits at or
 * after that time, the new one is placed one second later, so the newest edit always wins (capped at end of day).
 */
export const stampFor = (asOf: string, after?: string | null) => {
  const base = Date.parse(`${asOf}T18:00:00+05:30`);
  const end = Date.parse(`${asOf}T23:59:59+05:30`);
  const prev = after ? Date.parse(after) : NaN;
  return toIst(Number.isFinite(prev) && prev >= base ? Math.min(prev + 1000, end) : base);
};

/** Money must be a real, non-negative number. */
const money = (n: unknown, label: string) => {
  if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) throw new Error(`${label} must be a number of 0 or more.`);
  return n;
};

export function applyRecs(tables: Tables, recs: Rec[], removed: string[] = []): Tables {
  const next = { ...tables } as Tables;
  const rm = new Set(removed);
  const touched = new Set([...recs.map(r => r.tbl), ...removed.map(pk => pk.split(':')[0])]);
  for (const tbl of touched) {
    const list = (next as any)[tbl] ? [...(next as any)[tbl]] as Rec[] : [];
    const idx = new Map(list.map((r, i) => [r.pk, i]));
    for (const r of recs.filter(r => r.tbl === tbl)) { const i = idx.get(r.pk); if (i === undefined) { idx.set(r.pk, list.length); list.push(r); } else list[i] = r; }
    (next as any)[tbl] = list.filter(r => !rm.has(r.pk));
  }
  return next;
}

export type Origin = 'user' | 'ai';

export function createTask(t: Omit<Task, 'task_id' | 'created_at' | 'status' | 'source'> & Partial<Pick<Task, 'status'>>, origin: Origin): Rec[] {
  const task: Task = { task_id: uid('TK'), created_at: now(), status: t.status || 'todo', source: origin === 'ai' ? 'ai' : 'manual', ...t };
  if (!task.title?.trim()) throw new Error('A task needs a title.');
  return [{ pk: `tasks:${task.task_id}`, tbl: 'tasks', origin, data: task }];
}

export function updateTask(tables: Tables, task_id: string, patch: Partial<Task>): Rec[] {
  const r = tables.tasks.find(x => x.data.task_id === task_id);
  if (!r) throw new Error(`No task ${task_id}`);
  return [{ ...r, data: { ...r.data, ...patch } }];
}

export function upsertCampaignMeta(tables: Tables, id: string, patch: Partial<CampaignMeta>): Rec[] {
  const r = tables.campaign_meta.find(x => x.data.sponsor_campaign_id === id);
  const base: CampaignMeta = r?.data as CampaignMeta || { sponsor_campaign_id: id, status: 'active', budget_inr: 0, spend_inr: 0, simulated: false };
  if (patch.budget_inr !== undefined) money(patch.budget_inr, 'Budget');
  if (patch.spend_inr !== undefined) money(patch.spend_inr, 'Spend');
  // Budget and spend lose their "simulated" label separately: entering one does not make the other real.
  const budgetSim = patch.budget_inr !== undefined ? false : base.budget_simulated ?? base.simulated;
  const spendSim = patch.spend_inr !== undefined ? false : base.spend_simulated ?? base.simulated;
  return [{ pk: `campaign_meta:${id}`, tbl: 'campaign_meta', origin: 'user', data: { ...base, ...patch, budget_simulated: budgetSim, spend_simulated: spendSim, simulated: budgetSim || spendSim } }];
}

export function createCampaign(c: { campaign_name: string; channel: string; objective: string; audience: string; owner_name: string; owner_id: string; planned_start_at: string; planned_end_at: string; budget_inr: number }, asOf: string): Rec[] {
  if (!c.campaign_name?.trim()) throw new Error('A campaign needs a name.');
  money(c.budget_inr, 'Budget');
  if (Date.parse(c.planned_end_at) < Date.parse(c.planned_start_at)) throw new Error('The end date cannot be before the start date.');
  const id = uid('SCU');
  const row = { campaign_name: c.campaign_name, channel: c.channel, objective: c.objective, audience: c.audience, owner_name: c.owner_name, owner_id: c.owner_id,
    planned_start_at: c.planned_start_at, planned_end_at: c.planned_end_at, created_at: stampFor(asOf), sponsor_campaign_id: id };
  return [
    { pk: `campaigns:${id}`, tbl: 'campaigns', origin: 'user', data: row },
    { pk: `campaign_meta:${id}`, tbl: 'campaign_meta', origin: 'user', data: { sponsor_campaign_id: id, status: 'planned', budget_inr: c.budget_inr, spend_inr: 0, simulated: false } },
  ];
}

export function changeStage(tables: Tables, asOf: string, opportunity_id: string, stage: Stage, opts: { proposed_value_inr?: number; confirmed_value_inr?: number } = {}): Rec[] {
  const m = buildModel(tables, asOf);
  const cur = m.latestOpp.get(opportunity_id);
  if (!cur) throw new Error(`Opportunity ${opportunity_id} is not visible on ${asOf}.`);
  const proposed = opts.proposed_value_inr ?? cur.proposed_value_inr ?? 0;
  const confirmed = stage === 'partner_confirmed' ? (opts.confirmed_value_inr ?? (cur.confirmed_value_inr || proposed)) : 0;
  money(proposed, 'Proposed value'); money(confirmed, 'Confirmed value');
  const hid = uid('OHU');
  const row = { opportunity_name: cur.opportunity_name, brand_name: cur.brand_name, stage, proposed_value_inr: proposed, confirmed_value_inr: confirmed,
    owner_name: cur.owner_name, effective_at: stampFor(asOf, cur.effective_at), history_id: hid, opportunity_id, brand_id: cur.brand_id, owner_id: cur.owner_id };
  return [{ pk: `opportunity_history:${hid}`, tbl: 'opportunity_history', origin: 'user', data: row }];
}

export function createOpportunity(tables: Tables, asOf: string, o: { brand_id: string; sponsor_campaign_id: string; support_type: 'cash' | 'in_kind'; proposed_value_inr: number }): Rec[] {
  const m = buildModel(tables, asOf);
  const brand = m.brandsById.get(o.brand_id); const camp = m.campaignsById.get(o.sponsor_campaign_id);
  if (!brand || !camp) throw new Error('Pick a brand and campaign that exist on the selected date.');
  money(o.proposed_value_inr, 'Proposed value');
  const id = uid('OU'); const at = stampFor(asOf);
  const contact = m.rows.contacts.find(c => c.brand_id === o.brand_id);
  const opp = { opportunity_name: `${brand.brand_name} festival partnership`, brand_name: brand.brand_name, primary_contact_name: contact?.contact_name ?? null,
    originating_campaign_name: camp.campaign_name, support_type: o.support_type, created_at: at, opportunity_id: id, brand_id: brand.brand_id,
    primary_contact_id: contact?.contact_id ?? null, sponsor_campaign_id: camp.sponsor_campaign_id };
  const owner = tables.campaign_meta.find(r => r.data.sponsor_campaign_id === camp.sponsor_campaign_id)?.data || {};
  const hid = uid('OHU');
  const hist = { opportunity_name: opp.opportunity_name, brand_name: brand.brand_name, stage: 'prospecting', proposed_value_inr: o.proposed_value_inr, confirmed_value_inr: 0,
    owner_name: owner.owner_name || camp.owner_name, effective_at: at, history_id: hid, opportunity_id: id, brand_id: brand.brand_id, owner_id: owner.owner_id || camp.owner_id };
  return [
    { pk: `opportunities:${id}`, tbl: 'opportunities', origin: 'user', data: opp },
    { pk: `opportunity_history:${hid}`, tbl: 'opportunity_history', origin: 'user', data: hist },
  ];
}

export function addPayment(tables: Tables, asOf: string, p: Omit<Payment, 'payment_id' | 'received_at'> & { received_at?: string }): Rec[] {
  const m = buildModel(tables, asOf);
  const o = m.latestOpp.get(p.opportunity_id);
  if (!o) throw new Error('Unknown opportunity.');
  if (o.stage !== 'partner_confirmed') throw new Error('Payments can only be recorded against confirmed partnerships.');
  if (!(p.amount_inr > 0)) throw new Error('Amount must be positive.');
  const already = (tables.payments || []).filter(r => r.data.opportunity_id === p.opportunity_id).reduce((s, r) => s + r.data.amount_inr, 0);
  if (o.confirmed_value_inr > 0 && already + p.amount_inr > o.confirmed_value_inr)
    throw new Error(`This would exceed the confirmed value. ₹${Math.max(0, o.confirmed_value_inr - already).toLocaleString('en-IN')} is still unpaid.`);
  const id = uid('PAY');
  return [{ pk: `payments:${id}`, tbl: 'payments', origin: 'user', data: { ...p, payment_id: id, received_at: p.received_at || stampFor(asOf) } }];
}

export function updateSettings(tables: Tables, patch: Partial<Settings>): Rec[] {
  const r = tables.settings.find(x => x.data.key === 'assumptions');
  return [{ pk: 'settings:assumptions', tbl: 'settings', origin: 'user', data: { ...(r?.data || { key: 'assumptions', collection_rate: 0.8, in_kind_counts_as_cash: false }), ...patch } }];
}

/** Removes a task. Returns the key to delete and the activity entry that records it. */
export function deleteTask(tables: Tables, task_id: string, who: string): { removed: string[]; log: Rec[] } {
  const r = tables.tasks.find(x => x.data.task_id === task_id);
  if (!r) throw new Error(`No task ${task_id}`);
  const id = uid('ACT');
  const entry: Activity = { activity_id: id, at: now(), who, area: 'Task', campaign_id: r.data.campaign_id ?? null, label: `Deleted: ${r.data.title}`,
    changes: [{ field: 'status', from: r.data.status, to: 'deleted' }] };
  return { removed: [r.pk], log: [{ pk: `activity:${id}`, tbl: 'activity', origin: 'user', data: entry }] };
}

/** A settings-table row other than the cash assumption (saved plan scenario, bet signals). */
export function saveSettingsDoc(key: string, patch: Record<string, unknown>, tables: Tables): Rec[] {
  const r = tables.settings.find(x => x.data.key === key);
  return [{ pk: `settings:${key}`, tbl: 'settings', origin: 'user', data: { ...(r?.data || {}), ...patch, key } }];
}

// ---------- Activity log ----------
const AREA: Partial<Record<string, string>> = { tasks: 'Task', campaign_meta: 'Campaign', campaigns: 'Campaign', opportunity_history: 'Deal stage', opportunities: 'Deal', payments: 'Payment', settings: 'Assumption' };
const HIDDEN = new Set(['history_id', 'effective_at', 'created_at', 'key', 'simulated', 'budget_simulated', 'spend_simulated', 'chat_ref']);

/** Compare records about to be saved with the current state and describe what changed (who, when, old, new). */
export function activityFor(before: Tables, recs: Rec[], who: string): Rec[] {
  const out: Rec[] = [];
  for (const r of recs) {
    const area = AREA[r.tbl];
    if (!area) continue;
    let old = (before[r.tbl] || []).find(x => x.pk === r.pk)?.data;
    if (r.tbl === 'opportunity_history') {
      old = before.opportunity_history.map(x => x.data)
        .filter(h => h.opportunity_id === r.data.opportunity_id && Date.parse(h.effective_at) <= Date.parse(r.data.effective_at))
        .sort((a, b) => Date.parse(b.effective_at) - Date.parse(a.effective_at) || String(b.history_id).localeCompare(String(a.history_id)))[0];
    }
    const changes = old
      ? Object.keys(r.data).filter(k => !HIDDEN.has(k) && JSON.stringify(old![k]) !== JSON.stringify(r.data[k])).map(field => ({ field, from: old![field] ?? null, to: r.data[field] ?? null }))
      : [];
    if (old && !changes.length) continue;
    const campaign = before.campaigns.find(c => c.data.sponsor_campaign_id === r.data.sponsor_campaign_id)?.data.campaign_name;
    const name = r.data.title || r.data.opportunity_name || r.data.campaign_name || campaign || r.data.payment_id || r.data.key || r.pk;
    const id = uid('ACT');
    const campaign_id: string | null = r.data.sponsor_campaign_id ?? r.data.campaign_id
      ?? before.opportunities.find(o => o.data.opportunity_id === r.data.opportunity_id)?.data.sponsor_campaign_id ?? null;
    const entry: Activity = { activity_id: id, at: now(), who, area, campaign_id, label: `${old ? 'Updated' : 'Created'}: ${name}`, changes };
    out.push({ pk: `activity:${id}`, tbl: 'activity', origin: r.origin === 'ai' ? 'ai' : 'user', data: entry });
  }
  return out;
}
