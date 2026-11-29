// Analytics engine. Pure functions over the current data state and a snapshot date.
// Source rules followed (from the dataset's Read me):
//  - a selected date means the END of that day in Asia/Kolkata; nothing after it is visible
//  - identical rows repeated with the same stable ID are import retries -> deduplicated
//  - histories are full-state versions -> take the latest eligible version per entity
//  - outreach attempts, contacts, responding brands, qualified brands and confirmed partnerships
//    are different populations, counted separately (brands by brand_id)
//  - confirmed value is a reported amount, NOT cash received
import {
  Row, Tables, Stage, OPEN_STAGES, CLOSED_STAGES, Task, Payment, CampaignMeta, Settings,
} from './types';

export const DEFAULT_AS_OF = '2025-04-20';
export const HISTORY_START = '2025-01-15';

export const cutoffMs = (asOf: string) => Date.parse(`${asOf}T23:59:59.999+05:30`);
const t = (iso?: string | null) => (iso ? Date.parse(iso) : NaN);
const DAY = 86400000;
const round = (n: number, d = 1) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const pct = (a: number, b: number) => (b > 0 ? round((a / b) * 100, 1) : null);
const uniq = <T,>(xs: T[]) => Array.from(new Set(xs));

export interface DataQuality {
  duplicate_rows_removed: Record<string, number>;
  conflicting_ids: Record<string, string[]>;
  rows_after_cutoff_excluded: Record<string, number>;
}

const ID_FIELD: Record<string, string> = {
  brands: 'brand_id', contacts: 'contact_id', campaigns: 'sponsor_campaign_id',
  interactions: 'interaction_id', qualification: 'history_id', opportunities: 'opportunity_id',
  opportunity_history: 'history_id', activations: 'activation_id',
};
const TIME_FIELD: Record<string, string> = {
  brands: 'created_at', contacts: 'created_at', campaigns: 'created_at', interactions: 'occurred_at',
  qualification: 'effective_at', opportunities: 'created_at', opportunity_history: 'effective_at',
  activations: 'linked_at', targets: 'effective_at',
};

/** Deduplicate by stable ID and drop rows after the cutoff. */
export function snapshot(tables: Tables, asOf: string) {
  const cut = cutoffMs(asOf);
  const dq: DataQuality = { duplicate_rows_removed: {}, conflicting_ids: {}, rows_after_cutoff_excluded: {} };
  const out: Record<string, Row[]> = {};
  for (const tbl of Object.keys(ID_FIELD).concat(['targets', 'event'])) {
    const recs = (tables as any)[tbl] as { data: Row }[] | undefined;
    const rows = (recs || []).map(r => r.data);
    const idf = ID_FIELD[tbl];
    const seen = new Map<string, string>();
    const kept: Row[] = [];
    let dups = 0;
    for (const r of rows) {
      if (!idf) { kept.push(r); continue; }
      const id = r[idf];
      const sig = JSON.stringify(r);
      if (seen.has(id)) {
        dups++;
        if (seen.get(id) !== sig) (dq.conflicting_ids[tbl] ||= []).push(id);
        continue; // keep the first copy
      }
      seen.set(id, sig);
      kept.push(r);
    }
    const tf = TIME_FIELD[tbl];
    const visible = tf ? kept.filter(r => !(t(r[tf]) > cut)) : kept;
    dq.duplicate_rows_removed[tbl] = dups;
    dq.rows_after_cutoff_excluded[tbl] = kept.length - visible.length;
    out[tbl] = visible;
  }
  return { rows: out, dq };
}

function latestBy(rows: Row[], key: string, timeField = 'effective_at') {
  const m = new Map<string, Row>();
  for (const r of rows) {
    const cur = m.get(r[key]);
    if (!cur || t(r[timeField]) > t(cur[timeField]) ||
        (t(r[timeField]) === t(cur[timeField]) && String(r.history_id) > String(cur.history_id))) m.set(r[key], r);
  }
  return m;
}

export const WARM_CHANNELS = ['introduction', 'web_inbound'];
export const channelGroup = (channel?: string) => (WARM_CHANNELS.includes(channel || '') ? 'warm' : 'cold');

export interface Model {
  asOf: string;
  rows: Record<string, Row[]>;
  dq: DataQuality;
  campaignsById: Map<string, Row>;
  brandsById: Map<string, Row>;
  latestQual: Map<string, Row>;
  latestOpp: Map<string, Row>;          // latest history version per opportunity, joined with opportunity record
  oppHist: Map<string, Row[]>;          // sorted versions per opportunity
  target: Row | null;
}

export function buildModel(tables: Tables, asOf: string): Model {
  const { rows, dq } = snapshot(tables, asOf);
  const campaignsById = new Map(rows.campaigns.map(c => [c.sponsor_campaign_id, c]));
  const brandsById = new Map(rows.brands.map(b => [b.brand_id, b]));
  const latestQual = latestBy(rows.qualification, 'brand_id');
  const oppRec = new Map(rows.opportunities.map(o => [o.opportunity_id, o]));
  const oppHist = new Map<string, Row[]>();
  for (const h of rows.opportunity_history) {
    if (!oppRec.has(h.opportunity_id)) continue;
    (oppHist.get(h.opportunity_id) || oppHist.set(h.opportunity_id, []).get(h.opportunity_id)!).push(h);
  }
  for (const v of oppHist.values()) v.sort((a, b) => t(a.effective_at) - t(b.effective_at) || String(a.history_id).localeCompare(String(b.history_id)));
  const latestOpp = new Map<string, Row>();
  for (const [id, hs] of oppHist) {
    const o = oppRec.get(id)!;
    const camp = campaignsById.get(o.sponsor_campaign_id);
    latestOpp.set(id, {
      ...o, ...hs[hs.length - 1],
      opportunity_name: o.opportunity_name,
      channel: camp?.channel, channel_group: channelGroup(camp?.channel),
      industry: brandsById.get(o.brand_id)?.industry,
      stages_reached: uniq(hs.map(h => h.stage)),
      ever_confirmed: hs.some(h => h.stage === 'partner_confirmed'),
      last_change_at: hs[hs.length - 1].effective_at,
    });
  }
  const tg = [...rows.targets].sort((a, b) => t(a.effective_at) - t(b.effective_at));
  return { asOf, rows, dq, campaignsById, brandsById, latestQual, latestOpp, oppHist, target: tg.length ? tg[tg.length - 1] : null };
}

// ---------- Funnel metrics for any subset ----------
export interface FunnelMetrics {
  brands_touched: number; contacts_touched: number; outreach_attempts: number; delivered_attempts: number;
  replied_attempts: number; reply_rate_pct: number | null;
  conversation_brands: number; positive_brands: number; meeting_brands: number; opt_out_contacts: number;
  qualified_brands: number; opportunities: number; proposals: number; negotiations: number;
  confirmed: number; lost: number; withdrawn: number; open: number;
  confirmed_value_inr: number; confirmed_cash_inr: number; confirmed_in_kind_inr: number;
  open_pipeline_inr: number; avg_deal_inr: number | null;
  win_rate_pct: number | null; brand_to_confirmed_pct: number | null; meeting_to_opportunity_pct: number | null;
  withdrawn_after_confirm: number; stalled_open: number; median_days_to_confirm: number | null;
}

function median(xs: number[]) { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

export function funnel(m: Model, filter: { campaignIds?: string[]; ownerIds?: string[]; industry?: string; brandIds?: Set<string> } = {}): FunnelMetrics {
  const camps = filter.campaignIds ? new Set(filter.campaignIds) : null;
  const inter = m.rows.interactions.filter(i =>
    (!camps || camps.has(i.sponsor_campaign_id)) &&
    (!filter.ownerIds || filter.ownerIds.includes(i.owner_id)) &&
    (!filter.industry || m.brandsById.get(i.brand_id)?.industry === filter.industry) &&
    (!filter.brandIds || filter.brandIds.has(i.brand_id)));
  const ev = (types: string[], outcome?: string) => inter.filter(i => types.includes(i.event_type) && (!outcome || i.outcome === outcome));
  const attempts = uniq(ev(['outreach_sent']).map(i => i.attempt_id));
  const delivered = uniq(ev(['delivered']).map(i => i.attempt_id));
  const repliedAttempts = uniq(ev(['replied']).map(i => i.attempt_id)).filter(a => attempts.includes(a));
  const conv = uniq(ev(['replied', 'introduction_received', 'web_inbound']).map(i => i.brand_id));
  const pos = uniq([...ev(['replied'], 'positive'), ...ev(['introduction_received', 'web_inbound'])].map(i => i.brand_id));
  const meet = uniq(ev(['meeting_held']).map(i => i.brand_id));
  const optout = uniq(ev(['opt_out']).map(i => i.contact_id));
  const qual = [...m.latestQual.values()].filter(q => q.qualification_status === 'qualified' &&
    (!camps || camps.has(q.sponsor_campaign_id)) &&
    (!filter.industry || m.brandsById.get(q.brand_id)?.industry === filter.industry) &&
    (!filter.ownerIds || filter.ownerIds.includes(m.brandsById.get(q.brand_id)?.owner_id)) &&
    (!filter.brandIds || filter.brandIds.has(q.brand_id)));
  const opps = [...m.latestOpp.values()].filter(o =>
    (!camps || camps.has(o.sponsor_campaign_id)) &&
    (!filter.ownerIds || filter.ownerIds.includes(o.owner_id)) &&
    (!filter.industry || o.industry === filter.industry) &&
    (!filter.brandIds || filter.brandIds.has(o.brand_id)));
  const by = (s: Stage) => opps.filter(o => o.stage === s);
  const conf = by('partner_confirmed');
  const open = opps.filter(o => OPEN_STAGES.includes(o.stage));
  const cut = cutoffMs(m.asOf);
  const daysToConfirm: number[] = [];
  for (const o of conf) {
    const hs = m.oppHist.get(o.opportunity_id)!;
    const c = hs.find(h => h.stage === 'partner_confirmed');
    if (c) daysToConfirm.push((t(c.effective_at) - t(hs[0].effective_at)) / DAY);
  }
  const confVal = conf.reduce((s, o) => s + (o.confirmed_value_inr || 0), 0);
  const cash = conf.filter(o => o.support_type !== 'in_kind').reduce((s, o) => s + (o.confirmed_value_inr || 0), 0);
  const closed = conf.length + by('lost').length + by('withdrawn').length;
  const brands = uniq(inter.map(i => i.brand_id));
  return {
    brands_touched: brands.length,
    contacts_touched: uniq(inter.map(i => i.contact_id)).length,
    outreach_attempts: attempts.length,
    delivered_attempts: delivered.length,
    replied_attempts: repliedAttempts.length,
    reply_rate_pct: pct(repliedAttempts.length, attempts.length),
    conversation_brands: conv.length,
    positive_brands: pos.length,
    meeting_brands: meet.length,
    opt_out_contacts: optout.length,
    qualified_brands: qual.length,
    opportunities: opps.length,
    proposals: opps.filter(o => o.stages_reached.includes('proposal_sent')).length,
    negotiations: opps.filter(o => o.stages_reached.includes('negotiating')).length,
    confirmed: conf.length, lost: by('lost').length, withdrawn: by('withdrawn').length, open: open.length,
    confirmed_value_inr: confVal, confirmed_cash_inr: cash, confirmed_in_kind_inr: confVal - cash,
    open_pipeline_inr: open.reduce((s, o) => s + (o.proposed_value_inr || 0), 0),
    avg_deal_inr: conf.length ? Math.round(confVal / conf.length) : null,
    win_rate_pct: pct(conf.length, closed),
    brand_to_confirmed_pct: pct(uniq(conf.map(o => o.brand_id)).length, brands.length),
    meeting_to_opportunity_pct: pct(opps.length, meet.length),
    withdrawn_after_confirm: opps.filter(o => o.stage === 'withdrawn' && o.ever_confirmed).length,
    stalled_open: open.filter(o => (cut - t(o.last_change_at)) / DAY >= 10).length,
    median_days_to_confirm: round(median(daysToConfirm) ?? NaN, 1),
  };
}

// ---------- Stage-based forecast ----------
/** P(confirmed | reached stage s), learned from closed opportunities in the snapshot, per channel group. */
export function stageWinRates(m: Model) {
  const res: Record<string, Record<string, { p: number | null; n: number }>> = {};
  const opps = [...m.latestOpp.values()];
  for (const g of ['warm', 'cold', 'all']) {
    res[g] = {};
    for (const s of OPEN_STAGES) {
      const pool = opps.filter(o => (g === 'all' || o.channel_group === g) && o.stages_reached.includes(s) && CLOSED_STAGES.includes(o.stage));
      const wins = pool.filter(o => o.stage === 'partner_confirmed').length;
      res[g][s] = { p: pool.length ? wins / pool.length : null, n: pool.length };
    }
  }
  return res;
}

export function forecast(m: Model) {
  const rates = stageWinRates(m);
  const eventEnd = t((m.rows as any).event?.[0]?.event_ends_at) || Date.parse('2025-04-13T20:00:00+05:30');
  const eventPassed = cutoffMs(m.asOf) > eventEnd;
  const open = [...m.latestOpp.values()].filter(o => OPEN_STAGES.includes(o.stage));
  let expDeals = 0, expValue = 0;
  const detail = open.map(o => {
    const r = rates[o.channel_group][o.stage];
    const p = eventPassed ? 0 : (r.p !== null && r.n >= 5 ? r.p : rates.all[o.stage].p ?? 0);
    expDeals += p; expValue += p * (o.proposed_value_inr || 0);
    return { opportunity_id: o.opportunity_id, brand: o.brand_name, stage: o.stage, channel_group: o.channel_group, proposed_value_inr: o.proposed_value_inr, win_probability: round(p, 2) };
  });
  const f = funnel(m);
  return {
    event_passed: eventPassed,
    confirmed_now: f.confirmed,
    projected_confirmed: round(f.confirmed + expDeals, 1),
    projected_value_inr: Math.round(f.confirmed_value_inr + expValue),
    method: 'Confirmed so far + Σ(open opportunity × historical win rate from its current stage, per warm/cold channel group; overall rate if fewer than 5 closed examples). Zero once the event has passed.',
    stage_win_rates: rates,
    open_detail: detail,
  };
}

// ---------- Segment comparisons ----------
export type Dimension = 'campaign' | 'channel' | 'channel_group' | 'owner' | 'industry';
export function segments(m: Model, dim: Dimension) {
  const camps = [...m.campaignsById.values()];
  const groups: { key: string; label: string; filter: Parameters<typeof funnel>[1] }[] = [];
  if (dim === 'campaign') camps.forEach(c => groups.push({ key: c.sponsor_campaign_id, label: c.campaign_name, filter: { campaignIds: [c.sponsor_campaign_id] } }));
  if (dim === 'channel') uniq(camps.map(c => c.channel)).forEach(ch => groups.push({ key: ch, label: ch, filter: { campaignIds: camps.filter(c => c.channel === ch).map(c => c.sponsor_campaign_id) } }));
  if (dim === 'channel_group') ['warm', 'cold'].forEach(g => groups.push({ key: g, label: g === 'warm' ? 'Warm (intros, creators, inbound)' : 'Cold (email, LinkedIn, revival)', filter: { campaignIds: camps.filter(c => channelGroup(c.channel) === g).map(c => c.sponsor_campaign_id) } }));
  if (dim === 'owner') ownerList(m).forEach(o => groups.push({ key: o.owner_id, label: o.owner_name, filter: { ownerIds: [o.owner_id] } }));
  if (dim === 'industry') uniq(m.rows.brands.map(b => b.industry)).sort().forEach(ind => groups.push({ key: ind, label: ind, filter: { industry: ind } }));
  return groups.map(g => ({ key: g.key, label: g.label, ...funnel(m, g.filter) }));
}

export function ownerList(m: Model) {
  const map = new Map<string, string>();
  for (const tbl of ['brands', 'campaigns', 'opportunity_history']) for (const r of m.rows[tbl]) if (r.owner_id) map.set(r.owner_id, r.owner_name);
  return [...map].map(([owner_id, owner_name]) => ({ owner_id, owner_name })).sort((a, b) => a.owner_name.localeCompare(b.owner_name));
}

// ---------- Weekly trend ----------
export function weeklyTrend(tables: Tables, from = HISTORY_START, to = DEFAULT_AS_OF) {
  const out: { week_ending: string; conversations: number; meetings: number; qualified: number; confirmed: number; confirmed_value_inr: number; qualified_goal: number | null; confirmed_goal: number | null }[] = [];
  let d = new Date(`${from}T12:00:00+05:30`);
  const end = new Date(`${to}T12:00:00+05:30`);
  // first week ends on the first Sunday on/after `from`
  while (d.getUTCDay() !== 0) d = new Date(d.getTime() + DAY);
  const push = (date: string) => {
    const m = buildModel(tables, date); const f = funnel(m);
    out.push({ week_ending: date, conversations: f.conversation_brands, meetings: f.meeting_brands, qualified: f.qualified_brands, confirmed: f.confirmed, confirmed_value_inr: f.confirmed_value_inr, qualified_goal: m.target?.qualified_brands_goal ?? null, confirmed_goal: m.target?.confirmed_partnerships_goal ?? null });
  };
  for (; d <= end; d = new Date(d.getTime() + 7 * DAY)) push(isoDate(d));
  if (out[out.length - 1]?.week_ending !== to) push(to);
  return out;
}
export const isoDate = (d: Date) => new Date(d.getTime() + 5.5 * 3600000).toISOString().slice(0, 10);
export const addDays = (date: string, n: number) => isoDate(new Date(Date.parse(`${date}T12:00:00+05:30`) + n * DAY));

// ---------- Diagnose ----------
export function bottleneck(f: FunnelMetrics) {
  const steps: { from: string; to: string; rate: number | null; base: number }[] = [
    { from: 'brands touched', to: 'conversations', rate: pct(f.conversation_brands, f.brands_touched), base: f.brands_touched },
    { from: 'conversations', to: 'meetings', rate: pct(f.meeting_brands, f.conversation_brands), base: f.conversation_brands },
    { from: 'meetings', to: 'opportunities', rate: pct(f.opportunities, f.meeting_brands), base: f.meeting_brands },
    { from: 'opportunities', to: 'proposals', rate: pct(f.proposals, f.opportunities), base: f.opportunities },
    { from: 'proposals', to: 'negotiations', rate: pct(f.negotiations, f.proposals), base: f.proposals },
    { from: 'negotiations', to: 'confirmed', rate: pct(f.confirmed, f.negotiations), base: f.negotiations },
  ];
  const valid = steps.filter(s => s.base >= 3 && s.rate !== null);
  if (!valid.length) return null;
  return valid.reduce((a, b) => ((b.rate as number) < (a.rate as number) ? b : a));
}

export type RuleStatus = 'Scale' | 'Change' | 'Stop' | 'Watch' | 'Not enough data';
export function campaignRule(f: FunnelMetrics, eventPassed: boolean): { status: RuleStatus; reason: string } {
  if (f.brands_touched < 5) return { status: 'Not enough data', reason: `Only ${f.brands_touched} brands touched (need 5+).` };
  const closed = f.confirmed + f.lost + f.withdrawn;
  if (closed >= 3 && (f.brand_to_confirmed_pct ?? 0) >= 30 && (f.win_rate_pct ?? 0) >= 60)
    return { status: 'Scale', reason: `${f.brand_to_confirmed_pct}% of brands became confirmed partners and ${f.win_rate_pct}% of closed deals were won.` };
  if (f.brands_touched >= 20 && f.confirmed === 0 && (closed >= 3 || f.stalled_open >= 5))
    return { status: 'Stop', reason: `0 confirmed partners from ${f.brands_touched} brands; ${f.lost + f.withdrawn} lost or withdrawn and ${f.stalled_open} open deals stalled 10+ days.` };
  if (closed >= 3 && f.opportunities >= 3 && (f.win_rate_pct ?? 0) < 30)
    return { status: 'Change', reason: `Brands engage (${f.meeting_brands} meetings, ${f.opportunities} opportunities) but only ${f.confirmed} confirmed: fix the late stages.` };
  if (closed < 3) return { status: 'Not enough data', reason: `Only ${closed} closed deals so far.` };
  return { status: 'Watch', reason: `Mixed: ${f.brand_to_confirmed_pct}% brand-to-partner, win rate ${f.win_rate_pct ?? '–'}%.` + (eventPassed ? ' Event has passed.' : '') };
}

// ---------- Full dashboard payload ----------
export interface CampaignView extends Row {
  sponsor_campaign_id: string; campaign_name: string; channel: string; owner_name: string; objective: string;
  channel_group: string; metrics: FunnelMetrics; rule: { status: RuleStatus; reason: string };
  bottleneck: ReturnType<typeof bottleneck>; status: string; budget_inr: number | null; spend_inr: number | null;
  end_date: string | null; bet_id: string | null;
  budget_simulated: boolean; notes?: string; cost_per_partner_inr: number | null; cash_recorded_inr: number; open_tasks: number;
}
export function dashboard(tables: Tables, asOf: string) {
  const m = buildModel(tables, asOf);
  const f = funnel(m);
  const fc = forecast(m);
  const prev = funnel(buildModel(tables, addDays(asOf, -7)));
  const tasks = (tables.tasks || []).map(r => r.data as Task);
  const payments = (tables.payments || []).map(r => r.data as Payment).filter(p => !(t(p.received_at) > cutoffMs(asOf)));
  const meta = new Map((tables.campaign_meta || []).map(r => [(r.data as CampaignMeta).sponsor_campaign_id, r.data as CampaignMeta]));
  const settings = ((tables.settings || []).find(r => r.data.key === 'assumptions')?.data || { collection_rate: 0.8, in_kind_counts_as_cash: false }) as Settings;
  const campaigns: CampaignView[] = [...m.campaignsById.values()].map(c => {
    const cf = funnel(m, { campaignIds: [c.sponsor_campaign_id] });
    const mt = meta.get(c.sponsor_campaign_id);
    const paid = payments.filter(p => m.latestOpp.get(p.opportunity_id)?.sponsor_campaign_id === c.sponsor_campaign_id).reduce((s, p) => s + p.amount_inr, 0);
    return <CampaignView><unknown>{
      ...c, channel_group: channelGroup(c.channel), metrics: cf, rule: campaignRule(cf, fc.event_passed), bottleneck: bottleneck(cf),
      owner_id: mt?.owner_id ?? c.owner_id, owner_name: mt?.owner_name ?? c.owner_name,
      end_date: mt?.end_date ?? (c.planned_end_at ? String(c.planned_end_at).slice(0, 10) : null), bet_id: mt?.bet_id || null,
      status: mt?.status ?? 'active', budget_inr: mt?.budget_inr ?? null, spend_inr: mt?.spend_inr ?? null, budget_simulated: mt?.simulated ?? true, notes: mt?.notes,
      cost_per_partner_inr: mt && cf.confirmed ? Math.round(mt.spend_inr / cf.confirmed) : null,
      cash_recorded_inr: paid,
      open_tasks: tasks.filter(tk => tk.campaign_id === c.sponsor_campaign_id && tk.status !== 'done').length,
    };
  });
  const recorded = payments.reduce((s, p) => s + p.amount_inr, 0);
  const cashBase = settings.in_kind_counts_as_cash ? f.confirmed_value_inr : f.confirmed_cash_inr;
  const owners = ownerList(m).map(o => {
    const of = funnel(m, { ownerIds: [o.owner_id] });
    const ownedBrands = m.rows.brands.filter(b => b.owner_id === o.owner_id).length;
    const myTasks = tasks.filter(tk => tk.owner_name === o.owner_name);
    return { ...o, brands_owned: ownedBrands, confirmed: of.confirmed, confirmed_value_inr: of.confirmed_value_inr, open_opportunities: of.open, stalled_open: of.stalled_open,
      open_tasks: myTasks.filter(tk => tk.status !== 'done').length, overdue_tasks: myTasks.filter(tk => tk.status !== 'done' && tk.due_date && tk.due_date < asOf).length };
  });
  const budget = { total_budget_inr: campaigns.reduce((s, c) => s + (c.budget_inr || 0), 0), total_spend_inr: campaigns.reduce((s, c) => s + (c.spend_inr || 0), 0), simulated: campaigns.some(c => c.budget_simulated) };
  return {
    as_of: asOf,
    target: m.target,
    totals: f,
    week_over_week: Object.fromEntries((['conversation_brands', 'meeting_brands', 'qualified_brands', 'opportunities', 'confirmed', 'confirmed_value_inr', 'open_pipeline_inr'] as const).map(k => [k, { now: f[k], seven_days_ago: prev[k], change: (f[k] as number) - (prev[k] as number) }])),
    targets_vs_actual: m.target ? {
      version: m.target.target_version,
      qualified_brands: { goal: m.target.qualified_brands_goal, actual: f.qualified_brands, pct_of_goal: pct(f.qualified_brands, m.target.qualified_brands_goal) },
      confirmed_partnerships: { goal: m.target.confirmed_partnerships_goal, actual: f.confirmed, pct_of_goal: pct(f.confirmed, m.target.confirmed_partnerships_goal) },
    } : null,
    qualification_status: Object.fromEntries(['unreviewed', 'engaged', 'qualified', 'unqualified', 'dormant'].map(s => [s, [...m.latestQual.values()].filter(q => q.qualification_status === s).length])),
    stage_counts: Object.fromEntries(['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'].map(s => [s, [...m.latestOpp.values()].filter(o => o.stage === s).length])),
    cash: {
      confirmed_cash_type_inr: f.confirmed_cash_inr, confirmed_in_kind_inr: f.confirmed_in_kind_inr,
      payments_recorded_inr: recorded, payments_count: payments.length,
      expected_collectible_inr: Math.round(cashBase * settings.collection_rate),
      collection_rate_assumption: settings.collection_rate,
      note: 'The source data records no payments. "Confirmed value" is a reported amount, not bank receipt. Recorded cash comes only from payments entered in this tool; expected collectible is an assumption.',
    },
    forecast: fc,
    campaigns,
    channel_groups: segments(m, 'channel_group'),
    owners,
    budget,
    data_quality: m.dq,
    model: m,
  };
}
export type Dashboard = ReturnType<typeof dashboard>;
