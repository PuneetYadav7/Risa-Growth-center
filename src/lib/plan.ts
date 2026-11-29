// The Part 1 growth model (slides 1–3), so the plan can be explored and re-run with new assumptions.
// Historical inputs come from the 2025 data; everything marked assumption is a judgement.
export interface PlanInputs {
  past_partners: number;        // 2025 partners eligible to renew (data: 24)
  renewal_rate: number;         // assumption
  renewal_avg_deal: number;     // ₹; data avg ₹93,333, upgrade is an assumption
  intro_brands: number; creator_brands: number; inbound_brands: number; // data: 8 / 19 / 17
  warm_rate: number;            // brand → signed (data: 55%; floor trims to 45%)
  warm_avg_deal: number;        // data: ₹93,333
  cold_negotiations: number;    // data: 15 reached negotiation
  cold_close_rate: number;      // assumption (data: 0%)
  cold_avg_deal: number;        // data: ₹68,788 average proposal
  anchor_deals: number; anchor_value: number; // assumption
  cash_share: number;           // data: ₹20.0L of ₹22.4L was cash-type
  withdrawal_rate: number;      // data: 1 of 25 confirmations withdrawn
  collection_rate: number;      // assumption: 50% advance + balance
}

export const FLOOR: PlanInputs = { past_partners: 24, renewal_rate: 0.5, renewal_avg_deal: 93333, intro_brands: 8, creator_brands: 19, inbound_brands: 17, warm_rate: 0.45, warm_avg_deal: 93333,
  cold_negotiations: 15, cold_close_rate: 0, cold_avg_deal: 68788, anchor_deals: 0, anchor_value: 500000, cash_share: 2000000 / 2240000, withdrawal_rate: 1 / 25, collection_rate: 0.8 };
export const AIM: PlanInputs = { ...FLOOR, renewal_rate: 0.7, renewal_avg_deal: 115000, intro_brands: 16, creator_brands: 26, inbound_brands: 24, warm_rate: 0.5, cold_close_rate: 0.2, anchor_deals: 1, collection_rate: 0.92 };

export const INPUT_NOTES: Record<keyof PlanInputs, { label: string; source: 'data' | 'assumption'; note: string }> = {
  past_partners: { label: 'Past partners to renew', source: 'data', note: '24 confirmed partnerships in 2025.' },
  renewal_rate: { label: 'Renewal rate', source: 'assumption', note: 'No renewal history in the data.' },
  renewal_avg_deal: { label: 'Average renewal deal (₹)', source: 'assumption', note: '2025 average deal was ₹93,333; above that is an upgrade assumption.' },
  intro_brands: { label: 'Brands from partner/alumni intros', source: 'data', note: '8 in 2025.' },
  creator_brands: { label: 'Brands from creator referrals', source: 'data', note: '19 in 2025.' },
  inbound_brands: { label: 'Brands from the inbound form', source: 'data', note: '17 in 2025.' },
  warm_rate: { label: 'Warm brand → signed rate', source: 'data', note: '2025: 24 of 44 warm brands signed (55%).' },
  warm_avg_deal: { label: 'Average warm deal (₹)', source: 'data', note: '2025 average confirmed deal.' },
  cold_negotiations: { label: 'Cold deals reaching negotiation', source: 'data', note: '15 in 2025.' },
  cold_close_rate: { label: 'Cold negotiation close rate', source: 'assumption', note: '2025: 0 of 15 stayed confirmed.' },
  cold_avg_deal: { label: 'Average cold deal (₹)', source: 'data', note: 'Average 2025 cold proposal.' },
  anchor_deals: { label: 'Anchor / title deals', source: 'assumption', note: 'Largest 2025 deal was ₹2L.' },
  anchor_value: { label: 'Anchor deal value (₹)', source: 'assumption', note: 'Assumed ₹5L.' },
  cash_share: { label: 'Cash share of confirmed value', source: 'data', note: '₹20.0L of ₹22.4L was cash-type.' },
  withdrawal_rate: { label: 'Withdrawal after signing', source: 'data', note: '1 of 25 confirmations withdrew.' },
  collection_rate: { label: 'Collected before the fest', source: 'assumption', note: 'No payment data exists; 50% advance + balance due 7 days pre-fest.' },
};

export function runPlan(p: PlanInputs) {
  const renewals = p.past_partners * p.renewal_rate;
  const warmBrands = p.intro_brands + p.creator_brands + p.inbound_brands;
  const warm = warmBrands * p.warm_rate;
  const cold = p.cold_negotiations * p.cold_close_rate;
  const nonAnchorValue = renewals * p.renewal_avg_deal + warm * p.warm_avg_deal + cold * p.cold_avg_deal;
  const anchorValue = p.anchor_deals * p.anchor_value;
  const confirmed = nonAnchorValue + anchorValue;
  const cashType = nonAnchorValue * p.cash_share + anchorValue;
  const afterWithdrawals = cashType * (1 - p.withdrawal_rate);
  const cashPreFest = afterWithdrawals * p.collection_rate;
  return {
    deals: { renewals, warm, cold, anchor: p.anchor_deals, total: renewals + warm + cold + p.anchor_deals },
    warm_brands: warmBrands,
    confirmed_value_inr: Math.round(confirmed),
    cash_type_inr: Math.round(cashType),
    after_withdrawals_inr: Math.round(afterWithdrawals),
    cash_before_fest_inr: Math.round(cashPreFest),
  };
}

/** Slide 2: incremental cash from each bet, added in rank order on top of the floor. */
export function betWaterfall() {
  const steps: { bet: string; change: Partial<PlanInputs> }[] = [
    { bet: '1 Cash-first contracts', change: { collection_rate: AIM.collection_rate } },
    { bet: '2 Renewal and upgrade', change: { renewal_rate: AIM.renewal_rate, renewal_avg_deal: AIM.renewal_avg_deal } },
    { bet: '3 Referral engine', change: { intro_brands: AIM.intro_brands, creator_brands: AIM.creator_brands, warm_rate: AIM.warm_rate } },
    { bet: '4 Inbound magnet', change: { inbound_brands: AIM.inbound_brands } },
    { bet: '5 Anchor title sponsor', change: { anchor_deals: AIM.anchor_deals } },
    { bet: 'Cold-deal rescue (capped test)', change: { cold_close_rate: AIM.cold_close_rate } },
  ];
  let cur = { ...FLOOR }; let prev = runPlan(cur).cash_before_fest_inr;
  return [{ bet: 'Floor', adds_inr: prev, cumulative_inr: prev }, ...steps.map(s => {
    cur = { ...cur, ...s.change }; const v = runPlan(cur).cash_before_fest_inr; const r = { bet: s.bet, adds_inr: v - prev, cumulative_inr: v }; prev = v; return r;
  })];
}

export const SLIDE3_RULES = [
  { bet: '1 Cash-first', variable: 'Advance paid within 7 days of signing', signal: 'First 10 signings, by week 3', scale: '≥95% paid and ≤12 days to sign → 100% upfront for deals under ₹1L', change: '80–95% or 12–15 days → 30% advance plus reminders', stop: 'Under 80% or over 15 days → back to the old terms' },
  { bet: '2 Renewal', variable: 'Renewal rate', signal: 'First 8 Proof Packs, by week 2', scale: '5+ of 8 renew → send to the other 16 that week', change: '3–4 of 8 → add leads data, offer a smaller tier', stop: '2 or fewer → drop upgrades' },
  { bet: '3 Referral', variable: 'Intros per signing', signal: 'Intros from the first 10 signings, by week 4', scale: '≥0.7 per signing and ≥80% become meetings → ask for 2, raise creator fee', change: '0.4–0.7 → ask at renewal with a ready intro email', stop: 'Under 0.4 by week 6 → move Nisha and Riya to renewals' },
  { bet: '4 Inbound', variable: 'Forms per week', signal: 'Forms in weeks 2–3', scale: '≥3 a week and ≥40% qualify → more QR spots', change: '≥3 a week but under 40% qualify → add a budget question', stop: 'Under 1 a week by week 5 → stop promotion' },
  { bet: '5 Anchor', variable: 'Senior meetings', signal: '4 meetings by week 4', scale: 'Verbal yes by week 6 → add an owner and naming rights', change: 'No proposal yet → two ₹2.5L co-title deals', stop: 'No proposal by week 7 → drop it' },
];

// ---------- Strategy deck appendix: stage-by-stage funnel behind slide 1 ----------
export type PlanCase = 'floor' | 'aim';
export const PLAN_CASE_LABEL: Record<PlanCase, string> = { floor: 'Floor (base)', aim: 'Aim (stretch)' };
export const PLAN_STAGES: Record<PlanCase, { prospects: number; conversations: number; meetings: number; proposals: number; signed: number }> = {
  floor: { prospects: 68, conversations: 68, meetings: 55, proposals: 39, signed: 32 },
  aim: { prospects: 241, conversations: 170, meetings: 104, proposals: 80, signed: 54 },
};

// ---------- Strategy deck slide 2: five bets and the capped test ----------
export const BETS = [
  { id: 'cash', name: 'Cash-first contracts', what: '50% advance before branding; 3% off to pay in full', waterfall: '1 Cash-first contracts', meetings: 0, budget_inr: 5000, owners: 'Kabir', weeks: 'W1 on', test: '≥95% pay the advance in 7 days', confidence: 'medium', owner_weeks: 0.5, call: 'Double down' },
  { id: 'renewal', name: 'Renewal and upgrade', what: '"Proof Pack" of results for 24 partners, plus upgrades', waterfall: '2 Renewal and upgrade', meetings: 2, budget_inr: 20000, owners: 'Riya, Meera', weeks: 'W1–4', test: 'Pilot 8: ≥60% renew, ≥30% upgrade', confidence: 'high', owner_weeks: 2, call: 'Double down' },
  { id: 'referral', name: 'Referral engine', what: 'Intro ask at each signing; alumni and creator intros', waterfall: '3 Referral engine', meetings: 13, budget_inr: 30000, owners: 'Nisha, Riya', weeks: 'W2–9', test: '≥0.7 intros per signing; ≥80% meet', confidence: 'medium', owner_weeks: 3, call: 'Double down' },
  { id: 'inbound', name: 'Inbound magnet', what: 'Sponsor page and "Sponsor us" QR on attendee ads', waterfall: '4 Inbound magnet', meetings: 6, budget_inr: 25000, owners: 'Kabir', weeks: 'W1–9', test: '≥3 forms a week; ≥40% qualify', confidence: 'medium', owner_weeks: 2, call: 'Run lean' },
  { id: 'anchor', name: 'Anchor title sponsor', what: 'One ₹5L exclusive deal from 10 big brands', waterfall: '5 Anchor title sponsor', meetings: 4, budget_inr: 15000, owners: 'Meera', weeks: 'W1–7', test: 'Proposal by W6, or stop at W7', confidence: 'low', owner_weeks: 2, call: 'Time-boxed' },
  { id: 'cold', name: 'Cold-deal rescue', what: 'Capped test on stalled cold negotiations', waterfall: 'Cold-deal rescue (capped test)', meetings: 24, budget_inr: 5000, owners: 'Not assigned', weeks: '4 weeks', test: 'Stop at W6 if 0 of 15 close', confidence: 'low', owner_weeks: 4, call: 'Capped test' },
] as const;
const CONFIDENCE = { high: 1, medium: 0.7, low: 0.4 } as const;
/** Slide 2 score = cash added (₹L, to 1 decimal as on the slide) × confidence ÷ owner-weeks. */
export function scoredBets() {
  const adds = new Map(betWaterfall().map(w => [w.bet, w.adds_inr]));
  return BETS.map(b => {
    const adds_inr = adds.get(b.waterfall) ?? 0;
    return { ...b, adds_inr, score: (Math.round(adds_inr / 1e4) / 10) * CONFIDENCE[b.confidence] / b.owner_weeks };
  });
}

// ---------- Strategy deck slide 3: scale / change / stop rules for each bet ----------
/** Early signals the team enters during the next edition. Blank means not measured yet. */
export type SignalKey =
  | 'week' | 'cash_signings' | 'cash_advance_paid_pct' | 'cash_days_to_sign' | 'renewal_packs' | 'renewal_renewed'
  | 'referral_signings' | 'referral_intros' | 'referral_meet_pct' | 'inbound_forms_per_week' | 'inbound_qualify_pct'
  | 'anchor_meetings' | 'anchor_proposal' | 'anchor_verbal_yes' | 'cold_closed' | 'guard_confirmed_inr' | 'guard_plan_inr';
export type BetSignals = Partial<Record<SignalKey, number>>;

export type BetVerdict = 'Scale' | 'Change' | 'Stop' | 'Watch' | 'Not enough data';
export interface BetStatus { id: string; name: string; status: BetVerdict; reason: string; action: string }

export function evaluateBets(s: BetSignals): BetStatus[] {
  const has = (...k: SignalKey[]) => k.every(x => typeof s[x] === 'number' && Number.isFinite(s[x] as number));
  const week = s.week ?? 0;
  const out = (id: string, name: string, status: BetVerdict, reason: string, i?: number): BetStatus => {
    const r = i === undefined ? null : SLIDE3_RULES[i];
    return { id, name, status, reason, action: !r ? '' : status === 'Scale' ? r.scale : status === 'Change' ? r.change : status === 'Stop' ? r.stop : '' };
  };
  const res: BetStatus[] = [];

  if (!has('cash_signings', 'cash_advance_paid_pct', 'cash_days_to_sign') || s.cash_signings! < 5)
    res.push(out('cash', 'Cash-first', 'Not enough data', 'Needs at least 5 signings, the advance-paid % and days to sign.', 0));
  else {
    const p = s.cash_advance_paid_pct!, d = s.cash_days_to_sign!;
    res.push(out('cash', 'Cash-first', p < 80 || d > 15 ? 'Stop' : p >= 95 && d <= 12 ? 'Scale' : 'Change', `${p}% paid the advance; ${d} days to sign.`, 0));
  }

  if (!has('renewal_packs', 'renewal_renewed') || s.renewal_packs! < 8)
    res.push(out('renewal', 'Renewal', 'Not enough data', 'Needs the first 8 Proof Packs.', 1));
  else {
    const n = s.renewal_renewed!;
    res.push(out('renewal', 'Renewal', n >= 5 ? 'Scale' : n >= 3 ? 'Change' : 'Stop', `${n} of the first Proof Packs renewed.`, 1));
  }

  if (!has('referral_signings', 'referral_intros') || s.referral_signings! < 5)
    res.push(out('referral', 'Referral', 'Not enough data', 'Needs at least 5 signings and the intros they gave.', 2));
  else {
    const per = s.referral_intros! / s.referral_signings!, meet = s.referral_meet_pct;
    const st: BetVerdict = per >= 0.7 ? (meet !== undefined && meet >= 80 ? 'Scale' : 'Watch') : per >= 0.4 ? 'Change' : week >= 6 ? 'Stop' : 'Watch';
    res.push(out('referral', 'Referral', st, `${per.toFixed(2)} intros per signing${meet === undefined ? '; meeting rate not entered' : `; ${meet}% became meetings`}.`, 2));
  }

  if (!has('inbound_forms_per_week') || week < 2)
    res.push(out('inbound', 'Inbound', 'Not enough data', 'Needs forms per week, from week 2 onwards.', 3));
  else {
    const f = s.inbound_forms_per_week!, q = s.inbound_qualify_pct;
    const st: BetVerdict = f >= 3 ? (q === undefined ? 'Watch' : q >= 40 ? 'Scale' : 'Change') : f < 1 && week >= 5 ? 'Stop' : 'Watch';
    res.push(out('inbound', 'Inbound', st, `${f} forms a week${q === undefined ? '' : `; ${q}% qualify`} (week ${week}).`, 3));
  }

  if (s.anchor_verbal_yes === 1 && week > 0 && week <= 6) res.push(out('anchor', 'Anchor', 'Scale', `Verbal yes by week ${week}.`, 4));
  else if (week < 4) res.push(out('anchor', 'Anchor', 'Not enough data', 'The first signal is due in week 4.', 4));
  else if (s.anchor_proposal === 1) res.push(out('anchor', 'Anchor', 'Watch', 'A proposal is out; waiting for a decision.', 4));
  else res.push(out('anchor', 'Anchor', week >= 7 ? 'Stop' : 'Change', `No proposal by week ${week}${has('anchor_meetings') ? ` after ${s.anchor_meetings} senior meetings` : ''}.`, 4));

  if (has('cold_closed') && week >= 6) res.push(out('cold', 'Cold-deal test', s.cold_closed! > 0 ? 'Watch' : 'Stop', `${s.cold_closed} of 15 closed by week ${week}.`));
  else res.push(out('cold', 'Cold-deal test', 'Not enough data', 'Judged at week 6.'));

  if (has('guard_confirmed_inr', 'guard_plan_inr') && s.guard_plan_inr! > 0 && week >= 6) {
    const share = Math.round((s.guard_confirmed_inr! / s.guard_plan_inr!) * 1000) / 10;
    const tripped = share < 70;
    res.push({ id: 'guardrail', name: 'Whole-plan guardrail', status: tripped ? 'Change' : 'Watch', reason: `Confirmed value is ${share}% of plan at week ${week}.`, action: tripped ? 'Move time from bets 4–5 into renewals and referrals.' : '' });
  } else res.push({ id: 'guardrail', name: 'Whole-plan guardrail', status: 'Not enough data', reason: 'Needs confirmed value and planned value, from week 6.', action: '' });
  return res;
}
