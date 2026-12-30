# Chief runs marketing campaigns as one workflow

Status: built (MKT-1 to MKT-5). Meta ads (paid ads and MKT-6) are deferred; ignore those parts below. See docs/FIX-REPORT.md for what is verified.

## Context
The team wants Chief to run your diagram for clients: research → plan → posts and ads → leads → CRM → replies → booking → payment → report → next plan.
Most of the pieces exist. What is missing is the thing that ties them together: a campaign record, lead attribution and a report.
Paid ads, v1 (decided): Chief writes the ad and a tracked link; the client runs it in Meta and types in the spend.
In the app this is called **Marketing plan**, because "Campaign" already means an outreach send in CRM.

## Diagram vs. the code today
Read from the code, not run.

| Box | State | Where / gap |
|---|---|---|
| Describe your business | Exists | `onboarding-chat.js`, packs |
| Research and strategy | Partial | `web_search`, business profile; no saved plan |
| Social posts, approved | Exists | `queueSocialPost` (`clinic.js`), one approval each |
| Paid ads | Missing | Composio lists Meta Ads; not used here |
| Ad click → WhatsApp or form | Partial | WhatsApp parser drops ad `referral`; `/book` ignores UTM |
| Website chat | Exists | `/c/<token>`; check the lead shows in the owner CRM (step 1) |
| CSV/Excel, lead sourcing | Exists | CRM upload, `leadsource.js` |
| Lead CRM | Exists, two stores | `as_clinic` patients and `as_data` leads; sync seen only clinic → data |
| Front desk drafts, approval, send, auto-reply | Exists | `frontdesk.js`, `channels.js` |
| Follow-up | Exists | `follow_ups` tool, inbox nudges |
| Booking link | Exists | `/book`; does not emit `lead.created`, so workflows never fire from it |
| Invoice and UPI | Exists | `clinic-payments.js` |
| Morning briefing | Partial | greeting when Chief is opened; nothing pushed |
| Analytics, CPL, ROI | Missing | only `weeklySummaryText`, `recoveredOf` |

## Optimised flow
1. Owner tells Chief the goal ("20 new bookings in August").
2. Chief researches and saves a Marketing plan: audience, offer, dates, posts, outreach wording, ad copy, budget.
3. **Approve the plan once.** The server then creates the post drafts and outreach campaigns. Each still needs its own approval, so nothing leaves unapproved.
4. Leads arrive through links tagged with the plan id.
5. The existing front desk and follow-ups handle them. No second follow-up engine, so nobody is messaged twice.
6. Chief reports leads → bookings → paid ₹, plus CPL/ROI when spend is entered, and uses it for the next plan.

Why not `lib/workflows.js`: it is per lead. Its scheduled runs have no contact, so post and send steps are skipped.
Why not a skill alone: Chief stops at 7 tool steps per run, too few to create a whole campaign.

## Steps (one commit each, on a branch; `npm test` passes before merge)

0. `git checkout -b feat/marketing-plan`.
1. **MKT-1 lead capture.** `/book` (`clinic.js`) reads UTM with `utmOf`/`mergeUtm` (`tracking.js`), stores `campaign` on enquiry, patient and appointment, and emits `lead.created` (`emitCrmEvent`). `syncWorkspace` carries `campaign`. Test whether a website-chat lead reaches the owner CRM; fix if not.
   Test: `test/mkt-attribution.test.mjs`.
2. **MKT-2 plan record.** New `lib/campaigns.js`, key `as_mkt:<email>`, registered in `tenancy.js` and `backend.js` (`SERVER_ONLY`, `PER_USER`, delete cleanup). Holds goal, audience, offer, dates, posts, outreach, ad copy, tracked link, spend, status, created ids.
   Test: `test/mkt-plan.test.mjs`, including isolation between two accounts.
3. **MKT-3 Chief tools.** `lib/tools/marketing.js`: `marketing_plan_save`, `marketing_plan_list`, `marketing_report`, business accounts only, on the Bot Mode chat (`/api/workplace/chat`) and `/api/clinic/chat`. `skills/campaign/SKILL.md`. Intentional updates to `tool-registry.test.mjs`; keep `skills-builtin.test.mjs` passing (it pins the built-in list).
4. **MKT-4 approve and launch.** New approval kind `mplan`. On approve, server code calls `queueSocialPost` and `chiefOutreachStart`, saving each created id so a retry creates nothing twice. Audit entry. Caps and consent checks stay as they are.
   Test: nothing is sent or posted before the per-item approval; approving twice creates no duplicates.
5. **MKT-5 report.** Computed from records only: leads, bookings, paid invoices per plan; spend typed by the owner; CPL/ROI shown only when spend > 0. The next plan draft reads it. One line in Chief's opener (`chiefBrief`).
   Test: `test/mkt-report.test.mjs`.
6. **MKT-6 click-to-WhatsApp.** Keep the ad `referral` in `waMessages` (`channels.js`) and put it on the lead. Confirm the payload fields in Meta's docs first.
7. `npm run map`; update `docs/FIX-REPORT.md`.

New wording goes in `lib/clinic-packs.js`, with no industry branches. No new screen in v1: the plan shows in Chief chat and Approvals.

## Verification
- `npm test`.
- By hand with mock AI: ask Chief for a plan → approve → see drafts in Approvals → open the tracked link and book → mark an invoice paid → ask for the report.

## Stays UNVERIFIED (a person must run these)
- Real posting to Instagram, Facebook, LinkedIn and X.
- A real WhatsApp send, template approval, and a real click-to-WhatsApp ad.
- Plan quality with a real AI model.

## Later, not in v1
- Chief creating Meta ads (spend caps, approval, live ad account).
- A pushed morning briefing.
- A campaign screen in the owner app.
