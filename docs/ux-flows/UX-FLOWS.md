# UX Flows: AIdentify owner app, Front Desk and CRM (dashboard mode)

Scope: Front Desk and CRM in the owner app (`clinic.html`), as changed on branch `fix/desk-crm-simple`. Bot Mode, Social Media, Website, Skills and Billing are out of scope. They appear only where a flow lands on them.

- Use cases: [use-cases.md](use-cases.md) (UC-001 … UC-007)
- Diagrams: [diagrams/INDEX.md](diagrams/INDEX.md)
- Wireframes (clickable, start at [dashboard.html](wireframes/dashboard.html)): [wireframes/INDEX.md](wireframes/INDEX.md)

## Master screen map
[diagrams/screen-map.md](diagrams/screen-map.md)

## Screen inventory
| Screen | Purpose | Wireframe | Use cases |
|---|---|---|---|
| Dashboard | The day at a glance; tiles open their list with a filter | [dashboard.html](wireframes/dashboard.html) | UC-001, 002, 006 |
| Front Desk › Pipeline (Open / Hot / Warm / Due today) | Leads by temperature and next step (pipeline industries) | [front-pipeline-open.html](wireframes/front-pipeline-open.html), [hot](wireframes/front-pipeline.html), [warm](wireframes/front-pipeline-warm.html), [due](wireframes/front-pipeline-due.html) | UC-001, 003 |
| Front Desk › Enquiries | The same list for industries without a pipeline | [front-enquiries.html](wireframes/front-enquiries.html) | UC-002 |
| Front Desk › Appointments | Bookings: completed, missed, invoice | [front-appointments.html](wireframes/front-appointments.html) | UC-002 |
| Front Desk › Follow-ups | New enquiries, gone quiet, high value | [front-followups.html](wireframes/front-followups.html) | UC-006 |
| Front Desk › Reviews & Referrals | Ask after a visit | [front-reviews.html](wireframes/front-reviews.html) | UC-006 |
| Front Desk › Catalogue | What leads are matched against | [front-catalogue.html](wireframes/front-catalogue.html) | UC-001 |
| Lead pop-up | One lead's next step | [lead-popup.html](wireframes/lead-popup.html) | UC-001 |
| New enquiry / Book / Create invoice (pop-ups) | Forms | [new-enquiry](wireframes/new-enquiry.html), [book](wireframes/book.html), [invoice](wireframes/invoice.html) | UC-002, 004 |
| CRM › Contacts (+ opened row) | Everyone the business knows, with history | [crm-contacts.html](wireframes/crm-contacts.html), [crm-contact.html](wireframes/crm-contact.html) | UC-004, 005 |
| CRM › Inbox | The one home for WhatsApp and comment conversations | [crm-inbox.html](wireframes/crm-inbox.html) | UC-003 |
| CRM › Campaigns (+ new) | Group messages, approved once | [crm-campaigns.html](wireframes/crm-campaigns.html), [campaign-new.html](wireframes/campaign-new.html) | UC-005 |
| Approvals | Everything outbound waits here | [approvals.html](wireframes/approvals.html) | UC-001, 003, 005, 006 |
| Settings › Integrations | Connect WhatsApp and the mailbox | [settings-integrations.html](wireframes/settings-integrations.html) | UC-003, 005 |
| Billing (stub) | Where an invoice lands | [billing-note.html](wireframes/billing-note.html) | UC-002 |

## Use case diagrams
| Use case | Flow | States | Sequence |
|---|---|---|---|
| UC-001 Work today's leads | [flow](diagrams/uc-001-work-todays-leads/flow.md) | [states](diagrams/uc-001-work-todays-leads/states.md) | [sequence](diagrams/uc-001-work-todays-leads/sequence.md) |
| UC-002 Enquiry to invoice | [flow](diagrams/uc-002-enquiry-to-invoice/flow.md) | [states](diagrams/uc-002-enquiry-to-invoice/states.md) | [sequence](diagrams/uc-002-enquiry-to-invoice/sequence.md) |
| UC-003 Answer WhatsApp | [flow](diagrams/uc-003-answer-whatsapp/flow.md) | [states](diagrams/uc-003-answer-whatsapp/states.md) | [sequence](diagrams/uc-003-answer-whatsapp/sequence.md) |
| UC-004 Find a customer | [flow](diagrams/uc-004-find-customer/flow.md) | [states](diagrams/uc-004-find-customer/states.md) | [sequence](diagrams/uc-004-find-customer/sequence.md) |
| UC-005 Message a group | [flow](diagrams/uc-005-message-a-group/flow.md) | [states](diagrams/uc-005-message-a-group/states.md) | [sequence](diagrams/uc-005-message-a-group/sequence.md) |
| UC-006 Follow up the quiet ones | [flow](diagrams/uc-006-follow-up-quiet/flow.md) | [states](diagrams/uc-006-follow-up-quiet/states.md) | [sequence](diagrams/uc-006-follow-up-quiet/sequence.md) |
| UC-007 Move around | [flow](diagrams/uc-007-move-around/flow.md) | [states](diagrams/uc-007-move-around/states.md) | [sequence](diagrams/uc-007-move-around/sequence.md) |

## Clickable prototype links (main routes)
| From | Element | To |
|---|---|---|
| dashboard.html | Hot leads / Warm / Leads due today tile | front-pipeline.html / -warm / -due (filter on) |
| dashboard.html | Open enquiries tile | front-pipeline-open.html |
| dashboard.html | Today / Follow-ups due tile | front-appointments.html / front-followups.html |
| front-pipeline*.html | WhatsApp line: Open Inbox | crm-inbox.html |
| front-pipeline*.html | lead row | lead-popup.html |
| front-enquiries.html | Book appointment | book.html |
| front-appointments.html | Create invoice | invoice.html, then billing-note.html |
| crm-contacts.html | name | crm-contact.html |
| crm-contacts.html | Message ticked people | campaign-new.html, then crm-campaigns.html |
| crm-inbox.html | Queue for approval / Accept | approvals.html / front-pipeline-open.html |
| every screen | ← Back to … | the previous section, on the tab you left |

## Navigation patterns
- **Sidebar** (the bottom bar in the 375px wireframes) is on every screen. The CRM badge counts conversations waiting on you; the Approvals badge counts drafts.
- **In-page tabs** for Front Desk, CRM and Settings. A tab click is a browser-history entry (`pushState`, `steps + 1`), and the open tab is kept for the browser tab (`sessionStorage` `aaas_tabs`).
- **Back button** at the top of every section except the Dashboard. It returns to the previous *section* on the tab you left (`history.go(-(steps + 1))`). Browser Back steps through tabs one by one.
- **Dashboard tiles** carry a filter (`data-f`) into the Pipeline.
- **Pop-ups** for forms and the lead workflow; Close returns to the same list.
- **One home per thing:** conversations in CRM › Inbox; "+ New enquiry" in Front Desk; group messages in CRM › Campaigns; every outbound message in Approvals.

## Open questions (for a later round)
1. Lists stop at 25 (Front Desk) and 50 (CRM) with no paging. Add "Show more", or leave search as the way in?
2. Should the lead pop-up become its own page, so a lead can be linked to and two leads compared?
3. On phones (≤800px) the sidebar strip is not sticky. Should it stick to the top?
4. Every sign-in opens Bot Mode (UX-1). Should dashboard users be able to make the Dashboard their start page?
5. "+ New customer" in CRM opens the booking form. Should it be a plain "add person" form?
6. Campaigns can start from Contacts (tick people) or from "+ New campaign". Keep both?
