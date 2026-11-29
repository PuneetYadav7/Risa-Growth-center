# Sponsorship Growth Center — RISA Growth APM assignment (Challenge B)

**Author:** Puneet Yadav · **Track:** Challenge B, Sponsorship Growth · **City:** Mumbai

A working command center for a college-fest sponsorship team: analytics dashboard, campaign and task manager, and an embedded AI Growth Analyst that answers from the live data and turns insights into confirmed actions.

- **Live app:** `<add your Vercel URL here>`
- **Strategy deck (Part 1, 3 slides + appendix):** `<add the PDF link>`

---

## 1. What the product does (mapped to the brief)

| Brief requirement | Where it lives |
|---|---|
| **Measure:** full funnel, campaign KPIs, targets vs actuals, conversion rates, budgets, projected outcomes | **Overview** (KPI cards with 2025 goals and next-edition targets, weekly actual vs goal, spend vs budget, cost per partner, forecast), **Funnel** (prospects → conversations → proposals → signed → cash, 2025 actual vs deck plan), **Campaigns** (budget and funnel metrics per campaign) |
| **Diagnose:** what works, what underperforms, bottlenecks, drivers of change | **Funnel**: stage drill-down to campaigns, warm/cold, campaign, channel, owner and industry breakdowns, biggest drop per campaign, 7/14/30-day change by campaign, stalled deals. Data quality is on **Data & Assumptions** |
| **Support decisions:** prioritise, allocate, scale / change / stop | **Campaigns** (flags, decision board, reallocation note, one-click rule task), **Budget & Scenarios** (budget by campaign, plan scenarios, five ranked bets, slide 3 early-signal tracker, each bet's funnel against plan), **Needs attention** on Overview |
| **Manage execution:** campaigns, tasks, owners, deadlines, action items; edits update analytics | **Campaigns** (add; edit status, owner, deadline, budget, spend, notes, bet), **Tasks** (table and board; add, edit, move, delete with confirmation; overdue flags; team load), **Pipeline** (stage changes, new deals, payments, days to sign, advances not recorded). An **activity log** records who changed what |
| **AI Growth Analyst & Copilot** (brownie points) | Docked panel on every page; the chat stays when you change page or close the panel. 15 function-calling tools over current data; knows the open page and campaign; drafts tasks, campaign changes and stage changes that you confirm or dismiss; shows evidence and data gaps |
| Persistent changes, reliable updates | Supabase (shared) or browser storage (per device); failed saves are rolled back and reported; "Reset to original data" restores the source dataset |

### One complete workflow (demo script)
1. **Overview:** 24 of 28 partnerships (86% of goal), ₹22.4L confirmed, but **₹0 cash recorded**. The callout explains why: the source has no payments.
2. Ask the copilot: *"Which campaigns should we scale, change or stop, and why?"* It calls `get_campaigns` and answers. Scale: Warm Intros, Partner Interest Form, Creator Referrals. Stop: Brand Discovery Email, Brand Leader LinkedIn, Past Conversation Revival (0 partners from 141 cold brands). Each verdict comes with its rule and numbers.
3. Follow-up: *"Why is LinkedIn not converting?"* It finds the bottleneck at negotiation → confirmed (0 of 6, 9 deals stalled) and notes the 61% reply rate, so **a reply is not qualification**.
4. *"Draft a task to fix it."* An action card appears (owner and due date are editable). Click **Create task**: the task is saved, **View task** opens it on **Tasks** with an "AI, confirmed" tag that links back to the chat message, the activity log records it, and the copilot is told it was created. A task does not change funnel results or a campaign's flag; to change campaign status, confirm a separate campaign-change card.
5. *"How much cash have we actually collected?"* The answer is ₹0 recorded: the data has no receipts, ₹22.4L is reported value, and expected collectible is an assumption. It says what data would be needed.
6. In **Pipeline**, record a ₹40K advance on a confirmed deal, then ask again. The answer updates to ₹0.4L recorded.
7. Change the **snapshot date** to 1 Mar 2025. Everything (and the copilot) now shows 10 of 20 under the launch plan, and no later outcomes leak in.

---

## 2. Data sources and research

**Provided dataset:** *Sponsor Dataset.xlsx* (CampusFest 2025, fictional, 15 Jan to 20 Apr 2025): 180 brands, 270 contacts, 6 campaigns, 953 interaction rows, 434 qualification versions, 58 opportunities, 230 opportunity versions, 3 activations, 2 target versions. The original data ships with the app (`src/data/sponsor_dataset.json`, converted with no edits) and is restored by **Reset**.

**External research (Part 1):**
- Mood Indigo (IIT Bombay): 150,000+ attendance in 2022 ([Wikipedia](https://en.wikipedia.org/wiki/Mood_Indigo_(festival))). Corporate sponsorship of more than ₹1 crore and 50+ corporates were reported ([DNA](https://dnaindia.com/mumbai/report-brands-rule-at-iit-bombay-fest-1140945); older articles, used as a scale reference only).
- Techfest (IIT Bombay): ₹2 crore budget with Reliance Jio as title sponsor (2015) ([Business Standard](https://www.business-standard.com/article/current-affairs/iit-bombay-s-techfest-to-kick-off-tomorrow-115010100476_1.html)). This shows Mumbai fests land title sponsors, and supports the anchor-sponsor bet.
- University of Mumbai: 700,000+ students across about 800 affiliates ([Times Higher Education](https://www.timeshighereducation.com/world-university-rankings/university-mumbai)).
- Mumbai as India's advertising and FMCG headquarters town ([Tofler](https://www.tofler.in/blog/top-10/top-10-advertising-companies-in-mumbai/)).
- RISA Labs context: AI operating system for oncology, Series A 2026 ([HIT Consultant](https://hitconsultant.net/2026/01/12/risa-labs-closes-11-1m-series-a-to-scale-ai-operating-system-for-oncology-nationwide/)). Sponsorship is an enterprise B2B motion, like RISA's own growth.

---

## 3. How the data rules are applied
Implemented in `src/lib/analytics.ts` and covered by tests:
- **Snapshot date** = end of that day, Asia/Kolkata. Rows with a later timestamp are invisible, so no later outcome leaks into an earlier snapshot.
- **Import retries:** identical rows sharing a stable ID are removed (3 interactions, 1 qualification version, 2 opportunity versions). Conflicting rows with the same ID would be flagged on the Diagnose tab.
- **Histories** are full-state versions: the latest version up to the snapshot wins. Histories are never summed.
- **Populations** are kept separate: outreach attempts, contacts, brands (by `brand_id`), qualified brands and confirmed partnerships.
- **Targets** use the version in force on the snapshot date (launch plan 40/20, revised plan from 15 Mar 55/28).
- **Confirmed value ≠ cash.** Cash collected comes only from payments entered in the tool. Expected collectible is shown separately, labelled as an assumption.
- **Activations** are associations only, never treated as causal uplift.
- **Edits never overwrite history:** a stage change appends a new version stamped at 18:00 IST on the selected snapshot date.

### Metric definitions
| Metric | Definition |
|---|---|
| Brands touched | Distinct `brand_id` with any interaction |
| Conversation | Brand with a reply (any outcome), an introduction or an inbound form |
| Meeting | Brand with a `meeting_held` event |
| Qualified | Brands whose **latest** qualification status is `qualified` |
| Reply rate | Attempts with a reply ÷ attempts with `outreach_sent` |
| Win rate | Confirmed ÷ (confirmed + lost + withdrawn), latest stage |
| Brand→partner | Distinct confirmed brands ÷ brands touched |
| Stalled | Open opportunity with no stage change for 10+ days (2025 warm deals took about 10 days end to end) |
| Bottleneck | The funnel step with the lowest conversion, among steps with 3+ items entering |
| Projected partnerships | Confirmed + Σ(open deal × historical win rate from its current stage, per warm/cold group; overall rate if fewer than 5 closed examples). Zero after the event ends |

### Scale / change / stop rules (campaign level, Campaigns page)
- **Scale:** 3+ closed deals, ≥30% of brands become partners **and** ≥60% win rate
- **Stop:** 20+ brands, 0 partners, **and** 3+ closed or 5+ stalled deals
- **Change:** 3+ closed deals and 3+ opportunities but under 30% win rate (people engage, but deals don't close)
- **Not enough data:** under 5 brands or under 3 closed deals

---

## 4. Part 1 calculations (slides 1–3 and appendix)

### What 2025 shows (computed from the dataset)
| Fact | Value |
|---|---|
| Confirmed partnerships vs goal | 24 vs 28 (86%) |
| Confirmed value | ₹22.4L = ₹20.0L cash-type + ₹2.4L in-kind (4 deals) |
| Average and range of deal size | ₹93,333 (₹35K–₹2L) |
| Warm channels (intros, creator referrals, inbound) | 44 brands → 24 deals (55%); 25 opportunities, 96% win rate |
| Cold channels (email, LinkedIn, revival) | 141 distinct brands → 0 deals; 33 opportunities, 15 reached negotiation; 1 signed then withdrew |
| Withdrawal after signing | 1 of 25 confirmations (4%) |
| Days from opportunity to signature (warm) | ~10 (5 to proposal, 3 to negotiate, 2 to sign) |
| Conversion by industry | 9–16% in every sector, so the path to a brand matters more than its sector |
| Owner load | Kabir owned 126 of 180 brands (mostly cold) and closed 0 |

### Slide 1: floor (base) and aim (stretch)
`cash before fest = [(renewals × renewal deal + warm × warm deal + cold × cold deal) × cash share + anchor] × (1 − withdrawal) × collection`

| Line | Floor | Aim |
|---|---|---|
| Renewals | 24 × 50% (A) = 12 at ₹93.3K | 24 × 70% (A) = 16.8 at ₹1.15L (A) |
| New warm brands | 44 × 45% = 19.8 | 66 × 50% = 33 |
| Cold negotiations rescued | 0 | 15 × 20% (A) = 3 at ₹68.8K |
| Anchor / title sponsor | — | 1 × ₹5L (A) |
| Confirmed value | ₹29.7L | ₹57.2L |
| × 89% cash share × 96% (withdrawals) | ₹25.4L | ₹49.5L |
| × collected before fest | 80% (A) → **₹20.4L** | 92% (A) → **₹45.6L** |

(A) = assumption. The 45% floor warm rate trims 2025's 55% for regression to the mean. The collection rate is built as 50% advance × 95% paid + 50% balance × 65% on time = 80%. With an advance required before branding goes live: 50% × 100% + 50% × 84% = 92%.

**Sensitivity (floor):** collection 60–90% gives ₹15.3L–₹22.9L. Renewal 30–70% moves it ±₹3.1L. Without the anchor, the aim is ₹41.2L.

### Appendix: stage by stage
| Stage | Floor | Aim |
|---|---|---|
| Prospects | 68 (24 renewals + 44 new) | 241 (24 + 66 + 141 cold + 10 anchor targets) |
| Conversations | 68 | 170 |
| Meetings | 55 | 104 |
| Proposals | 39 | 80 |
| Signed | 32 | 54 |

Stage rates (meeting → proposal → signed): new warm brands use the 2025 rates (82% → 69% → 96%), trimmed to 80% → 65% → 87% at the floor. Renewals are assumptions: 83% → 80% → 75% at the floor, 92% → 90% → 85% at the aim. **Capacity:** 55 / 104 meetings over 9 weeks = 6 / 12 a week, against a 2025 peak of 10.

### Slide 2: prioritisation framework
**Score = cash added (₹L) × confidence (high 1.0 / medium 0.7 / low 0.4) ÷ owner-weeks.** Cash is added in rank order on top of the floor, so nothing is counted twice:

| Rank | Bet | Adds | Confidence | Owner-weeks | Score | Call |
|---|---|---|---|---|---|---|
| 1 | Cash-first contracts | +₹3.1L | medium | 0.5 | 4.3 | Double down |
| 2 | Renewal and upgrade | +₹6.4L | high | 2 | 3.2 | Double down |
| 3 | Referral engine | +₹7.1L | medium | 3 | 1.7 | Double down |
| 4 | Inbound magnet | +₹2.6L | medium | 2 | 0.9 | Run lean |
| 5 | Anchor title sponsor | +₹4.4L | low | 2 | 0.9 | Time-boxed |
| — | Cold-deal rescue | +₹1.6L | low | 4 | 0.16 | Capped test only |

**Rejected:** more cold email (0 of 141 brands closed), counting in-kind as cash, discounts to close, paid fest-listing sites. Budget: ₹1L (assumption) = ₹5K + ₹20K + ₹30K + ₹25K + ₹15K + ₹5K.

### Slide 3: why the thresholds sit where they do
- **Cash-first:** >12 days to sign is the first sign that upfront terms slow deals (2025 ≈ 10 days). >15 days means they're costing deals.
- **Renewal:** 5 of 8 (63%) is on track for the 70% aim. 2 of 8 or fewer is below even the 50% floor.
- **Referral:** the aim needs ~16 intros from ~17 renewals plus new signings, which is ≈0.7 per signing.
- **Inbound:** the aim needs 24 inbound brands over ~8 weeks, which is 3 a week. 2025 inbound converted 41%.
- **Anchor:** the least proven bet (top 2025 deal was ₹2L), so it has the hardest stop, at week 7. That still leaves 3 weeks to reassign its owner.

---

## 5. The AI copilot: how it works
- **Model:** Google Gemini via function calling. The server proxy (`api/gemini.ts`) keeps `GEMINI_API_KEY` secret. It tries `GEMINI_MODEL`, then `gemini-3.8-flash`, `gemini-3-flash-preview` and `gemini-2.5-flash`, moving on only when a model is unavailable or rate-limited.
- **Grounding:** the model never sees raw tables. It calls **15 tools** that run in the browser on the *current* saved data and the selected snapshot date (`src/lib/copilot.ts`): `describe_data`, `get_overview`, `get_campaigns`, `compare_segments`, `get_trend`, `compare_dates`, `list_opportunities`, `get_brand`, `get_forecast`, `list_tasks`, `get_plan` (with what-if overrides), `calculate` (exact arithmetic, no `eval`), and three **propose_*** tools.
- **Connected to execution:** `propose_task`, `propose_campaign_change` and `propose_stage_change` only *draft* a change. The user confirms or dismisses it in an action card, and the next message tells the model what happened. Confirmed AI tasks are tagged in the task list.
- **Honest about uncertainty:** the system prompt requires a tool result for every number, a label on any judgement, a "not enough data" flag on small samples, and a plain statement when the data can't answer, including what data would be needed. `describe_data` lists what's missing (receipts, real spend, sponsor ROI, reasons for declines, anything after 20 Apr 2025).
- **Follow-ups:** the full conversation (including tool calls) is kept across pages and when the panel is closed, so "and for creators?" works. **Clear chat** (with confirmation) removes it; reloading the browser also starts a new chat.
- **Context:** the model is told which page and campaign are open. This is context only; numbers still come from tools.
- **Transparency:** each answer has an **Evidence** chip listing every lookup, the tables and fields it reads, its arguments and a result summary (not individual row IDs). Missing information is shown as a "Data gap" callout.
- **Why brands drop off:** campaign lookups include reply outcomes, opt-outs and recorded brand-status reasons; brand lookups include sponsor activations; the overview lookup includes recent in-app changes.

---

## 6. Setup

### Run locally (no accounts needed)
```bash
npm install
npm run dev          # http://localhost:5173 — data is saved in your browser
npm test             # 51 automated tests
```
For the copilot locally, create `.env` with `GEMINI_API_KEY=...`, or paste a key in the copilot's ⚙ settings.

### Deploy (free tiers): about 15 minutes
1. **Gemini key:** go to [Google AI Studio](https://aistudio.google.com/apikey), choose *Create API key*, and copy it.
2. **Supabase:** create a project at [supabase.com](https://supabase.com). Open **SQL Editor**, paste `supabase/schema.sql` and run it. Then open **Project Settings → API** and copy the *Project URL* and the *anon public* key. The app loads the original dataset into Supabase on first open.
3. **GitHub:** create a new repository and upload this folder (everything except `node_modules` and `dist`).
4. **Vercel:** go to [vercel.com](https://vercel.com), choose *Add New → Project*, and import the repo. The framework is detected as **Vite**. Add these environment variables:
   - `GEMINI_API_KEY` = your key (server-only)
   - `VITE_SUPABASE_URL` = Project URL
   - `VITE_SUPABASE_ANON_KEY` = anon key

   Then click **Deploy**. The `api/` folder becomes the `/api/gemini` serverless function.
5. Open the URL and ask the copilot a question. Change something, refresh, and it's still there.

Without the Supabase variables the app still works, saving in each viewer's browser.

---

## 7. Tools used
| Tool | Plan | Used for |
|---|---|---|
| Claude (Anthropic) | paid | Data analysis, model calculations, slide drafting, writing and testing the app code |
| React 19, Vite 8, TypeScript, lucide-react | open source | Front end, icons and build |
| Supabase (`@supabase/supabase-js`) | free tier | Persistent shared storage |
| Google Gemini API | free tier | Copilot model (function calling) |
| Vercel | Hobby (free) | Hosting and the serverless proxy |
| Vitest, Playwright | open source | Unit tests and an end-to-end browser test (mocked model) |

No templates were used. Charts are hand-written SVG. Everything was **verified**: the analytics are checked against an independent Python analysis of the dataset (tests assert 24 partners, ₹22.4L, ₹20.0L cash, 60 qualified, 141 cold brands, duplicate counts, target versions, no leakage into earlier snapshots), and the plan model reproduces the slide numbers (₹20.4L / ₹45.6L).

## 8. Testing
- `tests/analytics.test.ts`: dataset rules, the warm/cold split, targets, snapshot isolation, forecast, rules, the plan model, and edits flowing through to analytics.
- `tests/copilot.test.ts`: every tool runs on real data and stays under the size limit; owner and campaign name matching; the calculator rejects code and division by zero.
- `tests/proxy.test.ts`: key required, model fallback, key sent in a header (not the URL), no retry on bad requests.
- `tests/fixes.test.ts`: newest edit wins, money and date validation, campaign matching, rule sample sizes, agreement with the deck (appendix actuals, slide 2 adds and scores, slide 3 boundaries), activity log, task deletion and copilot drop-off data.
- Browser run (Playwright with Microsoft Edge, scripted model, local storage; the script is not part of this repo): 66 checks covering propagation, persistence, double clicks, chat, confirm-before-save, reset, failed saves, and 1440 / 1024 / 390 px layouts. Live Gemini and Supabase were not part of this run.

## 9. Known limitations
- **Synthetic data, one season.** Rates come from one fictional fest. The plan treats them as priors, not certainties.
- **No real cash or spend data.** Budgets and spend are simulated (labelled in the UI). Cash is only what users record. "Advance not recorded" does not mean unpaid.
- **No next-edition data yet.** Bet signals are typed in by the team, and a bet's funnel is empty until campaigns are linked to it. The deck's "flags tripped rules every Monday" is on demand: rules show on Overview and the copilot checks them when asked. There is no scheduler.
- **No budget-to-result model.** Moving budget does not predict more partners; the copilot should say the data cannot answer that.
- **Funnel plan comparison.** The base plan works renewals and new warm brands only, so compare it with the Warm filter. The deck gives no stop threshold per funnel stage.
- **Copilot quality depends on Gemini.** Free-tier rate limits can slow replies, and the model can still phrase things imperfectly. The guardrails (tools for every number, confirm-to-act) reduce but don't remove that risk. It was tested with a scripted model, not against live Gemini.
- **Demo security.** The Supabase policy lets anyone with the link read, write and delete, and `/api/gemini` accepts requests from any caller using your key. "Acting as" is a label, not a sign-in, so the activity log is not an audit trail. Real use needs authentication, per-role policies and rate limits.
- **Multiple users.** There is no live sync (use Refresh) and simultaneous edits to one record are last-write-wins.
- **Backdated edits.** Edits are stamped on the selected snapshot date. Editing while viewing an old date inserts a version in the past; a later version still wins on later dates. Tasks and campaign settings are not versioned by date.
- **Single sponsor currency (INR) and one fest;** no multi-event support.
