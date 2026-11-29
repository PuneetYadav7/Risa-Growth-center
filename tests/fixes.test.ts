// Regression tests for the audit fixes, and checks that the app agrees with the strategy deck.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { seedTables } from '../src/lib/seed';
import { buildModel, funnel, dashboard, segments, campaignRule } from '../src/lib/analytics';
import { applyRecs, changeStage, upsertCampaignMeta, addPayment, createCampaign, createOpportunity, activityFor, saveSettingsDoc, deleteTask } from '../src/lib/actions';
import { findCampaign, runTool } from '../src/lib/copilot';
import { scoredBets, evaluateBets, PLAN_STAGES } from '../src/lib/plan';

const T = seedTables();
const D = '2025-04-20';
afterEach(() => { vi.useRealTimers(); });

describe('newest edit wins', () => {
  it('a second edit across a minute boundary is not ignored', () => {
    const open = [...buildModel(T, D).latestOpp.values()].find(o => o.stage === 'negotiating')!;
    vi.useFakeTimers();
    vi.setSystemTime(new Date(60000 * 1000 + 55000));
    const t1 = applyRecs(T, changeStage(T, D, open.opportunity_id, 'partner_confirmed'));
    vi.setSystemTime(new Date(60000 * 1001 + 5000));
    const t2 = applyRecs(t1, changeStage(t1, D, open.opportunity_id, 'lost'));
    expect(buildModel(t2, D).latestOpp.get(open.opportunity_id)!.stage).toBe('lost');
  });
  it('create then change stage on the same day works', () => {
    const m = buildModel(T, D);
    const recs = createOpportunity(T, D, { brand_id: m.rows.brands[0].brand_id, sponsor_campaign_id: 'SC02', support_type: 'cash', proposed_value_inr: 50000 });
    const t1 = applyRecs(T, recs);
    const id = recs[0].data.opportunity_id;
    const t2 = applyRecs(t1, changeStage(t1, D, id, 'negotiating'));
    expect(buildModel(t2, D).latestOpp.get(id)!.stage).toBe('negotiating');
  });
});

describe('money and dates are validated', () => {
  it('rejects negative and non-numeric money', () => {
    expect(() => upsertCampaignMeta(T, 'SC01', { budget_inr: -1 })).toThrow();
    expect(() => upsertCampaignMeta(T, 'SC01', { spend_inr: NaN })).toThrow();
  });
  it('rejects overpayment', () => {
    const won = [...buildModel(T, D).latestOpp.values()].find(o => o.stage === 'partner_confirmed')!;
    expect(() => addPayment(T, D, { opportunity_id: won.opportunity_id, amount_inr: won.confirmed_value_inr + 1, kind: 'full' })).toThrow(/exceed/);
  });
  it('rejects a campaign that ends before it starts', () => {
    expect(() => createCampaign({ campaign_name: 'x', channel: 'email', objective: '', audience: '', owner_name: 'a', owner_id: 'b', budget_inr: 0,
      planned_start_at: '2025-04-20T09:00:00+05:30', planned_end_at: '2025-04-10T18:00:00+05:30' }, D)).toThrow(/end date/);
  });
  it('editing budget keeps spend labelled simulated', () => {
    const c = dashboard(applyRecs(T, upsertCampaignMeta(T, 'SC01', { budget_inr: 20000 })), D).campaigns.find(x => x.sponsor_campaign_id === 'SC01')!;
    expect(c.budget_inr).toBe(20000);
    expect(c.budget_simulated).toBe(true);
  });
});

describe('campaign matching', () => {
  const m = buildModel(T, D);
  const id = (q: string) => findCampaign(m, q)?.sponsor_campaign_id ?? null;
  it('picks the intended campaign', () => {
    expect(id('revival email')).toBe('SC06');
    expect(id('Past Conversation Revival email')).toBe('SC06');
    expect(id('creator introduction')).toBe('SC05');
    expect(id('linkedin')).toBe('SC03');
    expect(id('SC04')).toBe('SC04');
  });
  it('refuses an ambiguous or unknown phrase', () => {
    expect(id('introduction')).toBe('SC02'); // only SC02 has the word in its name
    expect(id('billboards')).toBe(null);
    expect((runTool('list_tasks', { campaign: 'billboards' }, { tables: T, asOf: D }).result as any).error).toBeTruthy();
  });
});

describe('rules need 3 closed deals, as documented', () => {
  const base = funnel(buildModel(T, D));
  it('no Scale or Change on under 3 closed deals', () => {
    expect(campaignRule({ ...base, brands_touched: 6, brand_to_confirmed_pct: 33.3, win_rate_pct: 100, confirmed: 2, lost: 0, withdrawn: 0, opportunities: 4, stalled_open: 0 }, false).status).toBe('Not enough data');
    expect(campaignRule({ ...base, brands_touched: 6, brand_to_confirmed_pct: 0, win_rate_pct: null, confirmed: 0, lost: 0, withdrawn: 0, opportunities: 3, stalled_open: 0 }, false).status).toBe('Not enough data');
  });
  it('current verdicts are unchanged', () => {
    expect(Object.fromEntries(dashboard(T, D).campaigns.map(c => [c.sponsor_campaign_id, c.rule.status])))
      .toEqual({ SC01: 'Stop', SC02: 'Scale', SC03: 'Stop', SC04: 'Scale', SC05: 'Scale', SC06: 'Stop' });
  });
});

describe('strategy deck', () => {
  it('appendix 2025 actuals match the dataset', () => {
    const g = segments(buildModel(T, D), 'channel_group');
    const w = g.find(x => x.key === 'warm')!, c = g.find(x => x.key === 'cold')!;
    expect([w.brands_touched, w.conversation_brands, w.meeting_brands, w.proposals, w.confirmed]).toEqual([44, 44, 36, 25, 24]);
    expect([c.brands_touched, c.conversation_brands, c.meeting_brands, c.proposals, c.confirmed]).toEqual([141, 70, 24, 21, 0]);
    expect(PLAN_STAGES.aim.signed).toBe(54);
  });
  it('slide 2 adds and scores match', () => {
    const b = scoredBets();
    expect(b.map(x => Math.round(x.adds_inr / 1e4) / 10)).toEqual([3.1, 6.4, 7.1, 2.6, 4.4, 1.6]);
    expect(b.map(x => Number(x.score.toFixed(x.score < 1 ? 2 : 1)))).toEqual([4.3, 3.2, 1.7, 0.91, 0.88, 0.16]);
  });
  it('slide 3 thresholds, including exact boundaries', () => {
    const st = (s: Parameters<typeof evaluateBets>[0], id: string) => evaluateBets(s).find(x => x.id === id)!.status;
    expect(st({ cash_signings: 10, cash_advance_paid_pct: 95, cash_days_to_sign: 12 }, 'cash')).toBe('Scale');
    expect(st({ cash_signings: 10, cash_advance_paid_pct: 80, cash_days_to_sign: 15 }, 'cash')).toBe('Change');
    expect(st({ cash_signings: 10, cash_advance_paid_pct: 79, cash_days_to_sign: 10 }, 'cash')).toBe('Stop');
    expect(st({ cash_signings: 4, cash_advance_paid_pct: 100, cash_days_to_sign: 5 }, 'cash')).toBe('Not enough data');
    expect(st({ renewal_packs: 8, renewal_renewed: 5 }, 'renewal')).toBe('Scale');
    expect(st({ renewal_packs: 8, renewal_renewed: 3 }, 'renewal')).toBe('Change');
    expect(st({ renewal_packs: 8, renewal_renewed: 2 }, 'renewal')).toBe('Stop');
    expect(st({ week: 6, referral_signings: 10, referral_intros: 3 }, 'referral')).toBe('Stop');
    expect(st({ week: 3, inbound_forms_per_week: 3, inbound_qualify_pct: 39 }, 'inbound')).toBe('Change');
    expect(st({ week: 7 }, 'anchor')).toBe('Stop');
    expect(st({ week: 6, guard_confirmed_inr: 69, guard_plan_inr: 100 }, 'guardrail')).toBe('Change');
    expect(st({}, 'renewal')).toBe('Not enough data');
  });
});

describe('activity log', () => {
  it('records who, old and new; skips no-op saves', () => {
    const [a] = activityFor(T, upsertCampaignMeta(T, 'SC01', { spend_inr: 15000 }), 'Riya Kapoor');
    expect(a.data.who).toBe('Riya Kapoor');
    expect(a.data.changes).toContainEqual({ field: 'spend_inr', from: 14000, to: 15000 });
    const t1 = applyRecs(T, saveSettingsDoc('bet_signals', { signals: { week: 2 } }, T));
    expect(activityFor(t1, saveSettingsDoc('bet_signals', { signals: { week: 2 } }, t1), 'x')).toHaveLength(0);
  });
  it('bet signals do not disturb the cash assumption', () => {
    const t1 = applyRecs(T, saveSettingsDoc('bet_signals', { signals: { week: 2 } }, T));
    expect(dashboard(t1, D).cash.collection_rate_assumption).toBe(0.8);
  });
});

describe('assignment gaps closed', () => {
  it('a campaign owner and deadline can change without touching source rows', () => {
    const t1 = applyRecs(T, upsertCampaignMeta(T, 'SC03', { owner_id: 'X1', owner_name: 'Nisha Rao', end_date: '2025-05-01', bet_id: 'referral' }));
    const c = dashboard(t1, D).campaigns.find(x => x.sponsor_campaign_id === 'SC03')!;
    expect([c.owner_name, c.end_date, c.bet_id]).toEqual(['Nisha Rao', '2025-05-01', 'referral']);
    expect(t1.campaigns).toEqual(T.campaigns);
    expect(c.budget_simulated).toBe(true);
  });
  it('a task can be deleted and the deletion is logged', () => {
    const { removed, log } = deleteTask(T, 'TK001', 'Nisha Rao');
    const t1 = applyRecs(T, log, removed);
    expect(t1.tasks.map(r => r.data.task_id)).not.toContain('TK001');
    expect(t1.activity[0].data.label).toMatch(/^Deleted/);
  });
  it('the copilot can see why brands drop off, activations and in-app changes', () => {
    const li = (runTool('get_campaigns', { campaign: 'SC03' }, { tables: T, asOf: D }).result as any).campaigns[0].drop_off_signals;
    expect(Object.keys(li.reply_outcomes).length).toBeGreaterThan(0);
    expect((runTool('get_brand', { query: 'Beardo' }, { tables: T, asOf: D }).result as any).attendee_activations).toHaveLength(1);
    const t1 = applyRecs(T, activityFor(T, upsertCampaignMeta(T, 'SC01', { spend_inr: 1 }), 'x'));
    expect((runTool('get_overview', {}, { tables: t1, asOf: D }).result as any).recent_changes_made_in_app).toHaveLength(1);
    expect(JSON.stringify(runTool('get_campaigns', {}, { tables: T, asOf: D }).result).length).toBeLessThan(60000);
  });
});
