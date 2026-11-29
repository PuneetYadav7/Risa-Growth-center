# Changelog: UI redesign, bug fixes and assignment gaps (29 Nov 2026)

## What did not change
The dataset, Supabase schema (one `records` table), API proxy, deduplication and snapshot rules, funnel and forecast formulas, plan model and calculator are unchanged. Current campaign verdicts are unchanged: Scale SC02, SC04, SC05; Stop SC01, SC03, SC06.

## What moved

| Before | Now |
|---|---|
| Measure: KPI tiles, cash callout, trend charts | Overview |
| Measure: funnel | Funnel → Detailed funnel |
| Measure: campaign KPI table | Campaigns (two column sets) |
| Diagnose: segments, bottleneck cards, stalled deals | Funnel |
| Diagnose: data quality | Data & Assumptions → Data quality and rules |
| Decide: rules board, + Task, reallocation note | Campaigns (table flag, decision board) |
| Decide: team load | Tasks |
| Decide: value by campaign | Budget & Scenarios |
| Campaigns & tasks | Campaigns (detail drawer, add drawer) and Tasks |
| 2026 plan | Budget & Scenarios |
| Data | Data & Assumptions |
| Chat key settings | Settings |
| Pipeline | Pipeline (editing moved into a drawer) |

## What was added
- **Layout:** collapsible sidebar, top bar, docked copilot, dark mode, responsive layouts, Inter 400/600, lucide icons. Cool slate and indigo replace the cream and rust theme.
- **Overview:** spend vs budget, blended cost per partner, sparklines, fest marker, top bottleneck, needs attention, upcoming deadlines.
- **Funnel:** five-stage actual vs plan (deck appendix), All/Warm/Cold filter, stage drill-down, 7/14/30-day change by campaign.
- **Slide 2 and 3:** five ranked bets with scores, early-signal tracker with the slide 3 rules and week-6 guardrail, each bet's funnel from linked campaigns.
- **Pipeline:** median days to sign, advances not recorded, payment and stage history.
- **Execution:** edit campaign owner, deadline and bet; edit and delete tasks; task board with drag and drop; activity log; "Acting as".
- **Tables:** sorting, search and filters, pagination on long tables, empty states.
- **Copilot:** page and campaign context, per-page questions, evidence chip, data-gap callout, editable action card, link to the created task and back, retry, confirm before clearing. It can now read reply outcomes, opt-outs, status reasons, activations, campaign notes, overall bottleneck, bet status, saved scenario and recent changes.
- **Plan scenarios:** can be saved.
- **Data:** assumptions table with Sourced/Assumed tags, research links, read-only original dataset view. Reset already existed and now also clears the chat.

New stored data is additive: an `activity` row type, `settings` rows `plan_scenario` and `bet_signals`, optional `campaign_meta` fields (`owner_id`, `owner_name`, `end_date`, `bet_id`, `budget_simulated`, `spend_simulated`) and an optional task `chat_ref`. Nothing was renamed or dropped.

## Bugs fixed

| Audit ID | Fix | Logic file touched |
|---|---|---|
| B1 | A newer stage change could be ignored | `actions.ts` |
| B2, B3 | Old input boxes could overwrite saves; "15,000" saved 0 | UI |
| B4 | Repeated clicks could create duplicates | UI |
| B5, B6 | Negative money and overpayments are rejected | `actions.ts`, UI |
| B7 | Entering a budget no longer removes the "simulated" label from spend | `actions.ts` |
| B8 | New campaigns could end before starting | UI, `actions.ts` |
| B9 | Failed saves looked successful | `store.ts`, `App.tsx` |
| B10 | Supabase reset now restores before deleting extras (**not run against Supabase**) | `store.ts` |
| B11 | Pipeline showed later payments on past dates | UI |
| C1–C4, C10 | Chat lost on close; no retry; dropped questions; clear without confirmation | UI |
| C6, C7 | Copilot picked the wrong campaign; silent empty task list | `copilot.ts` |
| L1, L2 | Scale and Change now need 3+ closed deals, as the documentation says | `analytics.ts` |
| L4, L8 | Wrong rule-task titles; confirmed value could be overwritten | UI |
| M1–M3 | No percentages between unrelated counts; consistent rupee and 1-decimal formats | UI, prompt |

## What was removed
Only the three old screen files (`views.tsx`, `manage.tsx`, `plan.tsx`), replaced by `src/pages/`. No feature was removed. The old inline "save when you click away" campaign editing is now an explicit Save and Cancel.

## Requested in the prompt but not built
| Item | Reason |
|---|---|
| Attendee funnel, registrations, show-up rate | This is the sponsorship track |
| Budget sliders that predict results, "apply scenario" | No budget-to-result relationship exists in the data or the deck |
| Red stop threshold on funnel stages | The deck gives none |
| Manual override of a campaign flag | It would change the decision logic |
| College breakdown, audience filter on the funnel | No college field; the funnel engine has no audience dimension |
| Global date-range and channel filters | The snapshot date is the dataset's own time rule; channel filters are per page |
| Inline mini-charts in chat | Not built |
| 2025 stretch goal | None exists. Base/Stretch switches next-edition targets only |

## Test results
- Type check and production build: pass. Build warns that the JavaScript bundle is over 500 kB.
- Unit tests: 51 of 51 pass (33 original, 18 new).
- Browser run, Edge, local storage, **scripted AI model**: 66 of 66 pass, no console errors.
- **Not tested:** live Gemini answers (the 10 audit questions), Supabase, Vercel deployment, other browsers.
