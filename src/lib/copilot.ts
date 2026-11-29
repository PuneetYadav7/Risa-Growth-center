// AI Growth Analyst & Copilot: tool definitions (Gemini function calling) and their implementations.
// Tools run in the browser against the CURRENT data state, so answers always reflect saved edits.
import { Tables, Task, Stage, OPEN_STAGES } from './types';
import { buildModel, funnel, dashboard, segments, forecast, weeklyTrend, ownerList, Dimension, cutoffMs, DEFAULT_AS_OF, HISTORY_START, channelGroup, bottleneck, campaignRule } from './analytics';
import { runPlan, FLOOR, AIM, PlanInputs, betWaterfall, SLIDE3_RULES, INPUT_NOTES, PLAN_STAGES, scoredBets, evaluateBets, BetSignals } from './plan';
import { calculate } from './calc';

export interface ToolCtx { tables: Tables; asOf: string; pageContext?: string }
export type PendingAction =
  | { kind: 'create_task'; draft: Omit<Task, 'task_id' | 'created_at' | 'status' | 'source'>; reason: string }
  | { kind: 'update_campaign'; campaign_id: string; campaign_name: string; patch: { status?: string; budget_inr?: number; notes?: string }; reason: string }
  | { kind: 'change_stage'; opportunity_id: string; opportunity_name: string; from_stage: string; stage: Stage; reason: string };

const S = (type: string, extra: any = {}) => ({ type, ...extra });
const dateArg = S('STRING', { description: 'Snapshot date YYYY-MM-DD (end of day IST). Omit to use the date selected in the app.' });

export const TOOL_DECLARATIONS = [
  { name: 'describe_data', description: 'What the data contains and does NOT contain (coverage, period, simulated fields, known gaps). Call this before answering anything about data you are unsure exists.', },
  { name: 'get_overview', description: 'Headline metrics at a snapshot: funnel totals, targets vs actual, stage counts, qualification statuses, cash position, week-over-week change, budget totals, data quality.', parameters: S('OBJECT', { properties: { as_of: dateArg } }) },
  { name: 'get_campaigns', description: 'Per-campaign funnel metrics, conversion rates, scale/change/stop rule status with reason, biggest bottleneck, simulated budget and spend, open tasks. Optionally one campaign by name or ID.', parameters: S('OBJECT', { properties: { as_of: dateArg, campaign: S('STRING', { description: 'Campaign name or ID (e.g. SC03 or "Brand Leader LinkedIn")' }) } }) },
  { name: 'compare_segments', description: 'Compare funnel metrics across a dimension.', parameters: S('OBJECT', { properties: { dimension: S('STRING', { enum: ['campaign', 'channel', 'channel_group', 'owner', 'industry'] }), as_of: dateArg }, required: ['dimension'] }) },
  { name: 'get_trend', description: 'Weekly snapshots (cumulative) of conversations, meetings, qualified brands, confirmed partnerships and value, with the goal in force each week.', parameters: S('OBJECT', { properties: { from: S('STRING'), to: S('STRING') } }) },
  { name: 'compare_dates', description: 'What changed between two snapshot dates, overall and per campaign. Use to explain trends or "what drove the change".', parameters: S('OBJECT', { properties: { date_a: S('STRING'), date_b: S('STRING') }, required: ['date_a', 'date_b'] }) },
  { name: 'list_opportunities', description: 'Opportunities at a snapshot with latest stage, values, owner, campaign, days since last change.', parameters: S('OBJECT', { properties: { as_of: dateArg, status: S('STRING', { enum: ['open', 'confirmed', 'lost', 'withdrawn', 'stalled', 'all'] }), campaign: S('STRING'), owner: S('STRING'), limit: S('INTEGER') } }) },
  { name: 'get_brand', description: 'Everything about one brand: industry, owner, contacts, interaction timeline summary, qualification history, opportunities.', parameters: S('OBJECT', { properties: { query: S('STRING', { description: 'Brand name or ID' }), as_of: dateArg }, required: ['query'] }) },
  { name: 'get_forecast', description: 'Projected confirmed partnerships and value from open pipeline using historical stage win rates, with the method and per-deal probabilities.', parameters: S('OBJECT', { properties: { as_of: dateArg } }) },
  { name: 'list_tasks', description: 'Tasks in the management tool, with owner, campaign, due date, status, overdue flag.', parameters: S('OBJECT', { properties: { status: S('STRING', { enum: ['todo', 'in_progress', 'blocked', 'done', 'open', 'all'] }), owner: S('STRING'), campaign: S('STRING'), overdue_only: S('BOOLEAN') } }) },
  { name: 'get_plan', description: 'The 2026 growth plan from the strategy slides: floor and aim cash model, bet-by-bet waterfall, scale/change/stop rules. Pass overrides to run what-if scenarios (e.g. {"renewal_rate":0.6}).', parameters: S('OBJECT', { properties: { overrides: S('OBJECT', { description: 'Any PlanInputs fields to change, applied on top of the aim (or the floor if base="floor").', properties: Object.fromEntries(Object.keys(FLOOR).map(k => [k, S('NUMBER')])) }), base: S('STRING', { enum: ['floor', 'aim'] }) } }) },
  { name: 'calculate', description: 'Exact arithmetic. Use for every calculation you report (ratios, sums, percentages, what-ifs). Supports + - * / ^ ( ) and min/max/round/sum/avg.', parameters: S('OBJECT', { properties: { expression: S('STRING') }, required: ['expression'] }) },
  { name: 'propose_task', description: 'Draft a task for the team. It is NOT created until the user clicks Confirm. Use after a diagnosis to turn an insight into action.', parameters: S('OBJECT', { properties: { title: S('STRING'), description: S('STRING'), campaign_id: S('STRING'), owner_name: S('STRING'), due_date: S('STRING', { description: 'YYYY-MM-DD' }), priority: S('STRING', { enum: ['high', 'medium', 'low'] }), reason: S('STRING', { description: 'The evidence behind this task' }) }, required: ['title', 'priority', 'reason'] }) },
  { name: 'propose_campaign_change', description: 'Draft a change to a campaign (status scale/pause/stop, budget, notes). Applied only after user confirmation.', parameters: S('OBJECT', { properties: { campaign_id: S('STRING'), status: S('STRING', { enum: ['active', 'paused', 'stopped', 'planned'] }), budget_inr: S('NUMBER'), notes: S('STRING'), reason: S('STRING') }, required: ['campaign_id', 'reason'] }) },
  { name: 'propose_stage_change', description: 'Draft a pipeline stage change for an opportunity. Applied only after user confirmation.', parameters: S('OBJECT', { properties: { opportunity_id: S('STRING'), stage: S('STRING', { enum: ['prospecting', 'contacted', 'proposal_sent', 'negotiating', 'partner_confirmed', 'lost', 'withdrawn'] }), reason: S('STRING') }, required: ['opportunity_id', 'stage', 'reason'] }) },
];

export function systemPrompt(asOf: string, pageContext?: string) {
  return `You are the AI Growth Analyst & Copilot inside the RISA Sponsorship Growth Center, the command center a college-fest sponsorship team uses to run, monitor and optimise sponsor acquisition (fictional CampusFest 2025, Mumbai plan for the next edition).

The app's selected snapshot date is ${asOf} (end of day, Asia/Kolkata). Tools default to it. Data covers ${HISTORY_START} to ${DEFAULT_AS_OF}; the fest ran 12–13 April 2025.

RULES
1. Ground every number in a tool result from THIS conversation. Never invent or recall figures. Use calculate for any arithmetic you report.
2. Answer from the team's data, not generic marketing advice. If you add general reasoning, label it "Judgement:".
3. Separate evidence from assumptions. Budgets/spend are SIMULATED. Plan inputs marked "assumption" are judgements. The source data has NO payment records: confirmed value is not cash received.
4. If the data cannot answer (e.g. bank receipts, sponsor ROI on attendance, competitor fests, why a brand said no, anything after ${DEFAULT_AS_OF}), say so plainly, say what data would be needed, and offer the closest answer the data does support. Call describe_data when unsure.
5. Flag small samples: fewer than 5 brands or fewer than 3 closed deals is "not enough data to conclude".
6. Populations differ: outreach attempts ≠ contacts ≠ brands ≠ qualified brands ≠ confirmed partnerships. Count brands by ID.
7. To act, use propose_task / propose_campaign_change / propose_stage_change. These only DRAFT the change; the user confirms in the UI. Never claim something was created or changed unless the user confirmed it.
8. Diagnose with the funnel: find where conversion drops (bottleneck), compare with warm/cold or other campaigns, and recommend scale / change / stop with the threshold that triggered it.
9. Follow-up questions refer to the earlier conversation; reuse context but re-query tools if the date or data may have changed.
10. Style: lead with the answer in 1–2 sentences, then the key numbers (short bullets or a small table), then "Recommended action" if relevant, then "Evidence / assumptions" in one line. Use ₹ with lakh formatting (₹22.4L). Be concise.
11. When an answer uses numbers, put what comes from tools under "**Facts from data**" and anything assumed or simulated under "**Assumptions**".
12. When information is missing, put it on its own line starting exactly with "Data gap:" and say what is missing.
13. Some ratios divide different populations (for example opportunities ÷ meeting brands) and can pass 100%. Do not present those as conversion rates.
14. There is no attendee or registration data: this is the sponsorship challenge. There is no true CAC either; the closest measure is cost per partner, which uses SIMULATED spend, so say that.
15. get_plan returns the five bets with each bet's current rule status from signals the team has entered. Report tripped rules and respect "Not enough data".${pageContext ? `\n\nWHAT THE USER IS LOOKING AT\n${pageContext}\nUse this to resolve words like "this campaign" or "this page". It is context, not data: still use tools for every number.` : ''}`;
}

const L = (n: number | null | undefined) => (n == null ? null : `₹${(n / 1e5).toFixed(1)}L`);
/** Resolve a campaign from an ID, a name or a phrase. Returns null when the phrase fits more than one. */
export function findCampaign(m: ReturnType<typeof buildModel>, q?: string) {
  if (!q) return null;
  const s = q.toLowerCase().trim();
  if (!s) return null;
  const all = [...m.campaignsById.values()];
  const only = <T,>(xs: T[]) => (xs.length === 1 ? xs[0] : null);
  const exact = all.find(c => c.sponsor_campaign_id.toLowerCase() === s) || all.find(c => c.campaign_name.toLowerCase() === s);
  if (exact) return exact;
  const named = only(all.filter(c => s.includes(c.campaign_name.toLowerCase()))) || only(all.filter(c => c.campaign_name.toLowerCase().includes(s)));
  if (named) return named;
  // Distinctive words decide first; channel words are shared by several campaigns.
  const generic = /^(campaigns?|the|our|email|linkedin|introductions?|web|inbound|web_inbound|sponsors?|brands?)$/;
  const words = s.split(/[^a-z0-9_]+/).filter(w => w.length > 2 && !generic.test(w));
  if (words.length) {
    const scored = all.map(c => ({ c, n: words.filter(w => c.campaign_name.toLowerCase().includes(w)).length })).filter(x => x.n > 0);
    if (scored.length) { const best = Math.max(...scored.map(x => x.n)); return only(scored.filter(x => x.n === best))?.c ?? null; }
    return null;
  }
  return only(all.filter(c => s.includes(String(c.channel))));
}
const validDate = (d: string | undefined, fallback: string) => {
  if (!d) return fallback;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error(`Bad date "${d}" (use YYYY-MM-DD).`);
  return d;
};
function dateNote(d: string) {
  if (d < HISTORY_START) return `Note: ${d} is before the data starts (${HISTORY_START}); nothing is visible yet.`;
  if (d > DEFAULT_AS_OF) return `Note: ${d} is after the data ends (${DEFAULT_AS_OF}); the figures are as of the last recorded date and nothing later is known.`;
  return undefined;
}

export interface ToolResult { result: any; pending?: PendingAction }

/** Why brands drop off: how they replied, who opted out, and the status reasons the team recorded. */
function dropOffSignals(m: ReturnType<typeof buildModel>, campaignId: string) {
  const mine = m.rows.interactions.filter(i => i.sponsor_campaign_id === campaignId);
  const tally = (xs: string[]) => xs.reduce<Record<string, number>>((o, x) => { o[x] = (o[x] || 0) + 1; return o; }, {});
  return {
    reply_outcomes: tally(mine.filter(i => i.event_type === 'replied').map(i => i.outcome)),
    opted_out_contacts: new Set(mine.filter(i => i.event_type === 'opt_out').map(i => i.contact_id)).size,
    latest_brand_status_reasons: tally([...m.latestQual.values()].filter(q => q.sponsor_campaign_id === campaignId).map(q => `${q.qualification_status}: ${q.reason}`)),
  };
}

export function runTool(name: string, args: any, ctx: ToolCtx): ToolResult {
  args = args || {};
  const asOf = validDate(args.as_of, ctx.asOf);
  switch (name) {
    case 'describe_data': return { result: {
      event: 'CampusFest 2025 (fictional), 12–13 Apr 2025. Synthetic brands, contacts and outreach.',
      period: `${HISTORY_START} to ${DEFAULT_AS_OF}`,
      tables: { brands: '180 target brands, industry, owner', contacts: 'people at brands (several per brand)', campaigns: '6 sponsor acquisition campaigns (+ any created in the app)', interactions: 'outreach sent/delivered, replies (positive/neutral/not_interested/wrong_contact), meetings booked/held, opt-outs, intros, inbound forms', qualification: 'brand status history: unreviewed/engaged/qualified/unqualified/dormant with reasons', opportunities: 'potential partnerships, support type cash/in_kind, originating campaign', opportunity_history: 'stage versions with proposed and confirmed value', activations: '3 links from sponsors to attendee campaigns, returned by get_brand (association only, not causal uplift)', targets: 'qualified-brand and confirmed-partnership goals (launch plan, revised plan from 15 Mar)' },
      app_data: { activity: 'changes saved in the app (who, when, old and new values), returned by get_overview', tasks: 'team tasks (3 simulated examples + anything created)', payments: 'cash receipts entered by users (none in source data)', campaign_meta: 'status, budget and spend per campaign; seeded budgets/spend are SIMULATED', plan: 'the 2026 strategy model from the slides (inputs labelled data vs assumption)' },
      not_available: ['actual cash received / bank receipts (only what users record as payments)', 'real campaign spend (budgets are simulated)', 'sponsor ROI or incremental attendance impact', 'reasons a brand declined beyond the short status notes', 'competitor fests or market data', 'anything after 2025-04-20 or about the 2026 edition except the plan assumptions'],
      edits: 'Pipeline edits made in the app append a new version stamped on the selected snapshot date; source records are never overwritten. "Reset to original data" restores the source dataset.',
    } };
    case 'get_overview': {
      const d = dashboard(ctx.tables, asOf);
      return { result: { as_of: asOf, note: dateNote(asOf), totals: d.totals, overall_bottleneck: bottleneck(d.totals), targets_vs_actual: d.targets_vs_actual, stage_counts: d.stage_counts, qualification_status: d.qualification_status, cash: d.cash,
        forecast: { projected_confirmed: d.forecast.projected_confirmed, projected_value_inr: d.forecast.projected_value_inr, event_passed: d.forecast.event_passed },
        week_over_week: d.week_over_week, budget: d.budget, data_quality: d.data_quality,
        recent_changes_made_in_app: (ctx.tables.activity || []).map(r => r.data).sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 15) } };
    }
    case 'get_campaigns': {
      const d = dashboard(ctx.tables, asOf);
      let list = d.campaigns;
      if (args.campaign) { const c = findCampaign(d.model, args.campaign); if (!c) return { result: { error: `No campaign matches "${args.campaign}".`, campaigns: d.campaigns.map(c => [c.sponsor_campaign_id, c.campaign_name]) } }; list = list.filter(x => x.sponsor_campaign_id === c.sponsor_campaign_id); }
      return { result: { as_of: asOf, note: dateNote(asOf), campaigns: list.map(c => ({ id: c.sponsor_campaign_id, name: c.campaign_name, channel: c.channel, channel_group: c.channel_group, owner: c.owner_name, status: c.status,
        budget_inr: c.budget_inr, spend_inr: c.spend_inr, budget_is_simulated: c.budget_simulated, cost_per_partner_inr: c.cost_per_partner_inr, rule: c.rule, bottleneck: c.bottleneck, metrics: c.metrics, cash_recorded_inr: c.cash_recorded_inr, open_tasks: c.open_tasks, notes: c.notes, end_date: c.end_date, bet_id: c.bet_id, drop_off_signals: dropOffSignals(d.model, c.sponsor_campaign_id) })) } };
    }
    case 'compare_segments': {
      const m = buildModel(ctx.tables, asOf);
      const dim = args.dimension as Dimension;
      if (!['campaign', 'channel', 'channel_group', 'owner', 'industry'].includes(dim)) throw new Error('dimension must be campaign, channel, channel_group, owner or industry');
      return { result: { as_of: asOf, dimension: dim, segments: segments(m, dim).map(s => ({ ...s, bottleneck: bottleneck(s) })) } };
    }
    case 'get_trend': {
      const from = validDate(args.from, HISTORY_START), to = validDate(args.to, ctx.asOf);
      return { result: { weeks: weeklyTrend(ctx.tables, from, to) } };
    }
    case 'compare_dates': {
      const a = validDate(args.date_a, ctx.asOf), b = validDate(args.date_b, ctx.asOf);
      const da = dashboard(ctx.tables, a), db = dashboard(ctx.tables, b);
      const keys = ['brands_touched', 'conversation_brands', 'meeting_brands', 'qualified_brands', 'opportunities', 'confirmed', 'confirmed_value_inr', 'open_pipeline_inr', 'lost', 'withdrawn'] as const;
      return { result: { date_a: a, date_b: b, overall: Object.fromEntries(keys.map(k => [k, { a: da.totals[k], b: db.totals[k], change: (db.totals[k] as number) - (da.totals[k] as number) }])),
        target_a: da.target?.target_version, target_b: db.target?.target_version,
        by_campaign: db.campaigns.map(c => { const ca = da.campaigns.find(x => x.sponsor_campaign_id === c.sponsor_campaign_id); return { campaign: c.campaign_name,
          new_conversations: c.metrics.conversation_brands - (ca?.metrics.conversation_brands || 0), new_meetings: c.metrics.meeting_brands - (ca?.metrics.meeting_brands || 0),
          new_opportunities: c.metrics.opportunities - (ca?.metrics.opportunities || 0), new_confirmed: c.metrics.confirmed - (ca?.metrics.confirmed || 0),
          confirmed_value_change_inr: c.metrics.confirmed_value_inr - (ca?.metrics.confirmed_value_inr || 0) }; }) } };
    }
    case 'list_opportunities': {
      const m = buildModel(ctx.tables, asOf); const cut = cutoffMs(asOf);
      const camp = args.campaign ? findCampaign(m, args.campaign) : null;
      const st = args.status || 'all';
      let list = [...m.latestOpp.values()].map(o => ({ id: o.opportunity_id, brand: o.brand_name, brand_id: o.brand_id, industry: o.industry, campaign: m.campaignsById.get(o.sponsor_campaign_id)?.campaign_name, campaign_id: o.sponsor_campaign_id, channel_group: o.channel_group,
        owner: o.owner_name, stage: o.stage, support_type: o.support_type, proposed_value_inr: o.proposed_value_inr, confirmed_value_inr: o.confirmed_value_inr, ever_confirmed: o.ever_confirmed,
        last_change: o.last_change_at?.slice(0, 10), days_since_change: Math.floor((cut - Date.parse(o.last_change_at)) / 86400000) }));
      if (camp) list = list.filter(o => o.campaign_id === camp.sponsor_campaign_id);
      if (args.owner) list = list.filter(o => (o.owner || '').toLowerCase().includes(String(args.owner).toLowerCase()));
      if (st === 'open') list = list.filter(o => OPEN_STAGES.includes(o.stage));
      else if (st === 'confirmed') list = list.filter(o => o.stage === 'partner_confirmed');
      else if (st === 'stalled') list = list.filter(o => OPEN_STAGES.includes(o.stage) && o.days_since_change >= 10);
      else if (st !== 'all') list = list.filter(o => o.stage === st);
      const limit = Math.min(args.limit || 25, 60);
      return { result: { as_of: asOf, count: list.length, total_proposed_inr: list.reduce((s, o) => s + (o.proposed_value_inr || 0), 0), shown: list.slice(0, limit), truncated: list.length > limit } };
    }
    case 'get_brand': {
      const m = buildModel(ctx.tables, asOf); const q = String(args.query || '').toLowerCase();
      const matches = m.rows.brands.filter(b => b.brand_id.toLowerCase() === q || b.brand_name.toLowerCase() === q);
      const fuzzy = matches.length ? matches : m.rows.brands.filter(b => b.brand_name.toLowerCase().includes(q));
      if (!fuzzy.length) return { result: { error: `No brand matches "${args.query}" on ${asOf}.` } };
      if (fuzzy.length > 1 && !matches.length) return { result: { ambiguous: true, matches: fuzzy.slice(0, 10).map(b => ({ id: b.brand_id, name: b.brand_name })) } };
      const b = fuzzy[0];
      const inter = m.rows.interactions.filter(i => i.brand_id === b.brand_id).sort((x, y) => Date.parse(x.occurred_at) - Date.parse(y.occurred_at));
      return { result: { brand: b, attendee_activations: m.rows.activations.filter(a => a.brand_id === b.brand_id).map(a => ({ attendee_campaign: a.attendee_campaign_name, linked_at: a.linked_at, note: a.activation_note })), contacts: m.rows.contacts.filter(c => c.brand_id === b.brand_id).map(c => ({ name: c.contact_name, title: c.job_title, id: c.contact_id })),
        funnel: funnel(m, { brandIds: new Set([b.brand_id]) }),
        interactions: inter.slice(-15).map(i => ({ at: i.occurred_at.slice(0, 10), campaign: i.campaign_name, event: i.event_type, outcome: i.outcome, contact: i.contact_name })),
        qualification_history: m.rows.qualification.filter(qh => qh.brand_id === b.brand_id).sort((x, y) => Date.parse(x.effective_at) - Date.parse(y.effective_at)).map(qh => ({ at: qh.effective_at.slice(0, 10), status: qh.qualification_status, reason: qh.reason })),
        opportunities: [...m.latestOpp.values()].filter(o => o.brand_id === b.brand_id).map(o => ({ id: o.opportunity_id, stage: o.stage, proposed_value_inr: o.proposed_value_inr, confirmed_value_inr: o.confirmed_value_inr, history: m.oppHist.get(o.opportunity_id)!.map(h => `${h.effective_at.slice(0, 10)} ${h.stage}`) })) } };
    }
    case 'get_forecast': { const fc = forecast(buildModel(ctx.tables, asOf)); return { result: { as_of: asOf, ...fc, open_detail: fc.open_detail.slice(0, 40) } }; }
    case 'list_tasks': {
      let ts = ctx.tables.tasks.map(r => r.data as Task);
      const st = args.status || 'all';
      if (st === 'open') ts = ts.filter(x => x.status !== 'done'); else if (st !== 'all') ts = ts.filter(x => x.status === st);
      if (args.owner) ts = ts.filter(x => (x.owner_name || '').toLowerCase().includes(String(args.owner).toLowerCase()));
      if (args.campaign) {
        const c = findCampaign(buildModel(ctx.tables, ctx.asOf), args.campaign);
        if (!c) return { result: { error: `No single campaign matches "${args.campaign}". Ask which one, or use the campaign ID.` } };
        ts = ts.filter(x => x.campaign_id === c.sponsor_campaign_id);
      }
      const withFlag = ts.map(x => ({ ...x, overdue: x.status !== 'done' && !!x.due_date && x.due_date < ctx.asOf }));
      return { result: { as_of: ctx.asOf, count: withFlag.length, tasks: (args.overdue_only ? withFlag.filter(x => x.overdue) : withFlag).slice(0, 40) } };
    }
    case 'get_plan': {
      const base = args.base === 'floor' ? FLOOR : AIM;
      const ov: Partial<PlanInputs> = {};
      for (const [k, v] of Object.entries(args.overrides || {})) { if (!(k in FLOOR)) throw new Error(`Unknown plan input ${k}`); ov[k as keyof PlanInputs] = Number(v); }
      const custom = Object.keys(ov).length ? { base: args.base || 'aim', overrides: ov, result: runPlan({ ...base, ...ov }) } : undefined;
      const saved = ctx.tables.settings.find(r => r.data.key === 'plan_scenario')?.data.inputs as PlanInputs | undefined;
      const signals = (ctx.tables.settings.find(r => r.data.key === 'bet_signals')?.data.signals || {}) as BetSignals;
      return { result: { floor: { inputs: FLOOR, result: runPlan(FLOOR) }, aim: { inputs: AIM, result: runPlan(AIM) }, custom,
        saved_scenario: saved ? { inputs: saved, result: runPlan(saved) } : null, planned_funnel: PLAN_STAGES, bets: scoredBets(), bet_status: evaluateBets(signals), input_sources: INPUT_NOTES, bet_waterfall_inr: betWaterfall(), rules: SLIDE3_RULES,
        note: 'Plan for the next edition, built from 2025 data plus labelled assumptions. It is a model, not observed results.' } };
    }
    case 'calculate': return { result: { expression: args.expression, value: calculate(String(args.expression)) } };
    case 'propose_task': {
      const m = buildModel(ctx.tables, ctx.asOf);
      let campaign_id: string | null = null;
      if (args.campaign_id) { const c = findCampaign(m, args.campaign_id); if (!c) return { result: { error: `Unknown campaign ${args.campaign_id}` } }; campaign_id = c.sponsor_campaign_id; }
      const owners = ownerList(m).map(o => o.owner_name);
      const owner = args.owner_name ? owners.find(o => o.toLowerCase().includes(String(args.owner_name).toLowerCase())) || args.owner_name : null;
      if (args.due_date && !/^\d{4}-\d{2}-\d{2}$/.test(args.due_date)) return { result: { error: 'due_date must be YYYY-MM-DD' } };
      const draft = { title: String(args.title), description: args.description, campaign_id, owner_name: owner, due_date: args.due_date || null, priority: (['high', 'medium', 'low'].includes(args.priority) ? args.priority : 'medium') as Task['priority'], reason: args.reason };
      return { result: { status: 'awaiting_user_confirmation', draft, note: 'Shown to the user with Confirm / Dismiss. Not created yet.' }, pending: { kind: 'create_task', draft, reason: args.reason } };
    }
    case 'propose_campaign_change': {
      const m = buildModel(ctx.tables, ctx.asOf); const c = findCampaign(m, args.campaign_id);
      if (!c) return { result: { error: `Unknown campaign ${args.campaign_id}` } };
      const patch: any = {}; if (args.status) patch.status = args.status; if (args.budget_inr != null) patch.budget_inr = Number(args.budget_inr); if (args.notes) patch.notes = args.notes;
      if (!Object.keys(patch).length) return { result: { error: 'Nothing to change: give status, budget_inr or notes.' } };
      return { result: { status: 'awaiting_user_confirmation', campaign: c.campaign_name, patch }, pending: { kind: 'update_campaign', campaign_id: c.sponsor_campaign_id, campaign_name: c.campaign_name, patch, reason: args.reason } };
    }
    case 'propose_stage_change': {
      const m = buildModel(ctx.tables, ctx.asOf); const o = m.latestOpp.get(args.opportunity_id);
      if (!o) return { result: { error: `Opportunity ${args.opportunity_id} not found on ${ctx.asOf}.` } };
      return { result: { status: 'awaiting_user_confirmation', opportunity: o.opportunity_name, from: o.stage, to: args.stage }, pending: { kind: 'change_stage', opportunity_id: o.opportunity_id, opportunity_name: o.opportunity_name, from_stage: o.stage, stage: args.stage, reason: args.reason } };
    }
    default: throw new Error(`Unknown tool ${name}`);
  }
}

export const SUGGESTED_QUESTIONS = [
  'Are we on track for our partnership target?',
  'Which campaigns should we scale, change or stop, and why?',
  'Why is Brand Leader LinkedIn not converting?',
  'Which open deals are stalled, and what should we do this week?',
  'How much cash have we actually collected?',
  'What if renewals come in at 60% instead of 70%?',
];
export { channelGroup, campaignRule, L };
