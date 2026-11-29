import { describe, it, expect } from 'vitest';
import { seedTables } from '../src/lib/seed';
import { runTool, TOOL_DECLARATIONS } from '../src/lib/copilot';
import { calculate } from '../src/lib/calc';

const ctx = { tables: seedTables(), asOf: '2025-04-20' };
const calls: [string, any][] = [
  ['describe_data', {}], ['get_overview', {}], ['get_campaigns', {}], ['get_campaigns', { campaign: 'linkedin' }],
  ['compare_segments', { dimension: 'owner' }], ['compare_segments', { dimension: 'industry' }], ['get_trend', { from: '2025-02-01', to: '2025-03-01' }],
  ['compare_dates', { date_a: '2025-03-01', date_b: '2025-03-15' }], ['list_opportunities', { status: 'stalled' }], ['list_opportunities', { status: 'confirmed', campaign: 'SC05' }],
  ['get_brand', { query: 'Beardo' }], ['get_brand', { query: 'Cedar' }], ['get_forecast', { as_of: '2025-03-10' }], ['list_tasks', { status: 'open' }],
  ['get_plan', { overrides: { renewal_rate: 0.6 } }], ['calculate', { expression: '24/28*100' }],
  ['propose_task', { title: 'Call stalled LinkedIn deals', campaign_id: 'Brand Leader LinkedIn', owner_name: 'riya', due_date: '2025-04-25', priority: 'high', reason: 'test' }],
  ['propose_campaign_change', { campaign_id: 'SC01', status: 'paused', reason: 'Stop rule' }], ['propose_stage_change', { opportunity_id: 'O037', stage: 'lost', reason: 'x' }],
];
describe('every tool runs', () => {
  it('declarations match implementations', () => { expect(TOOL_DECLARATIONS.length).toBe(15); });
  for (const [n, a] of calls) it(`${n} ${JSON.stringify(a)}`, () => {
    const r = runTool(n, a, ctx);
    const s = JSON.stringify(r.result);
    expect(s.length).toBeLessThan(60000);
    if (n === 'get_campaigns' && a.campaign) expect(r.result.campaigns[0].name).toBe('Brand Leader LinkedIn');
    if (n === 'calculate') expect(r.result.value).toBeCloseTo(85.714, 2);
    if (n === 'propose_task') { expect(r.pending?.kind).toBe('create_task'); expect((r.pending as any).draft.owner_name).toBe('Riya Kapoor'); expect((r.pending as any).draft.campaign_id).toBe('SC03'); }
    if (n === 'get_plan') expect(r.result.custom.result.cash_before_fest_inr).toBeLessThan(r.result.aim.result.cash_before_fest_inr);
    if (n === 'get_brand' && a.query === 'Cedar') expect(r.result.ambiguous).toBe(true);
    console.log(n, s.length);
  });
  it('calculator', () => {
    expect(calculate('2,240,000 / 24')).toBeCloseTo(93333.33, 1);
    expect(calculate('45% * 44')).toBeCloseTo(19.8);
    expect(calculate('round(10/3, 2)')).toBe(3.33);
    expect(() => calculate('alert(1)')).toThrow();
    expect(() => calculate('1/0')).toThrow();
  });
});
