import { describe, it, expect } from 'vitest';
import { seedTables } from '../src/lib/seed';
import { buildModel, funnel, dashboard, segments, forecast } from '../src/lib/analytics';

const T = seedTables();
describe('analytics on original data, as of 2025-04-20', () => {
  const m = buildModel(T, '2025-04-20');
  const f = funnel(m);
  it('dedupes import retries', () => {
    expect(m.dq.duplicate_rows_removed.interactions).toBe(3);
    expect(m.dq.duplicate_rows_removed.qualification).toBe(1);
    expect(m.dq.duplicate_rows_removed.opportunity_history).toBe(2);
  });
  it('matches the Python analysis', () => {
    expect(f.brands_touched).toBe(180);
    expect(f.confirmed).toBe(24);
    expect(f.confirmed_value_inr).toBe(2240000);
    expect(f.confirmed_cash_inr).toBe(2000000);
    expect(f.qualified_brands).toBe(60);
    expect(f.opportunities).toBe(58);
    expect(f.withdrawn_after_confirm).toBe(1);
    expect(f.open_pipeline_inr).toBe(1440000);
  });
  it('warm vs cold split', () => {
    const g = segments(m, 'channel_group');
    const warm = g.find(x => x.key === 'warm')!, cold = g.find(x => x.key === 'cold')!;
    expect(warm.brands_touched).toBe(44); expect(warm.confirmed).toBe(24);
    expect(cold.brands_touched).toBe(141); expect(cold.confirmed).toBe(0); expect(cold.negotiations).toBe(15);
  });
  it('targets use the revised plan', () => {
    expect(m.target?.confirmed_partnerships_goal).toBe(28);
    expect(m.target?.qualified_brands_goal).toBe(55);
  });
  it('earlier snapshot hides later outcomes', () => {
    const early = funnel(buildModel(T, '2025-03-01'));
    expect(early.confirmed).toBeLessThan(24);
    expect(buildModel(T, '2025-03-01').target?.target_version).toBe('Sponsor launch plan');
  });
  it('forecast is zero after the event', () => {
    expect(forecast(m).projected_confirmed).toBe(24);
    const mid = forecast(buildModel(T, '2025-03-10'));
    expect(mid.projected_confirmed!).toBeGreaterThan(mid.confirmed_now);
  });
  it('dashboard rules flag cold campaigns', () => {
    const d = dashboard(T, '2025-04-20');
    const byId = Object.fromEntries(d.campaigns.map(c => [c.sponsor_campaign_id, c.rule.status]));
    console.log(byId, d.campaigns.map(c => [c.campaign_name, c.bottleneck]));
    expect(byId.SC01).toBe('Stop');
    expect(byId.SC05).toBe('Scale');
  });
});

import { runPlan, FLOOR, AIM, betWaterfall } from '../src/lib/plan';
import { changeStage, applyRecs, createTask, addPayment } from '../src/lib/actions';
describe('plan model matches the slides', () => {
  it('floor and aim', () => {
    expect(Math.round(runPlan(FLOOR).cash_before_fest_inr / 1e4) / 10).toBe(20.4);
    expect(Math.round(runPlan(AIM).cash_before_fest_inr / 1e4) / 10).toBe(45.6);
    const w = betWaterfall(); console.log(w.map(x => [x.bet, Math.round(x.adds_inr / 1e4) / 10]));
  });
});
describe('edits update analytics', () => {
  it('confirming an open deal raises confirmed count and value', () => {
    const m0 = buildModel(T, '2025-04-20');
    const open = [...m0.latestOpp.values()].find(o => o.stage === 'negotiating')!;
    const T2 = applyRecs(T, changeStage(T, '2025-04-20', open.opportunity_id, 'partner_confirmed'));
    const f2 = funnel(buildModel(T2, '2025-04-20'));
    expect(f2.confirmed).toBe(25);
    expect(f2.confirmed_value_inr).toBe(2240000 + open.proposed_value_inr);
    // earlier snapshot unaffected
    expect(funnel(buildModel(T2, '2025-04-19')).confirmed).toBe(24);
    const pay = addPayment(T2, '2025-04-20', { opportunity_id: open.opportunity_id, amount_inr: 30000, kind: 'advance' });
    const T3 = applyRecs(T2, pay);
    expect(dashboard(T3, '2025-04-20').cash.payments_recorded_inr).toBe(30000);
    const T4 = applyRecs(T3, createTask({ title: 'x', priority: 'high' }, 'ai'));
    expect(T4.tasks.length).toBe(T.tasks.length + 1);
  });
});
