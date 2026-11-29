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
