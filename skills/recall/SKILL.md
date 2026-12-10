---
name: Follow-up
description: Bring back customers who went quiet and chase open leads
needs: business
tools: read_dashboard, crm, customer_activity, recent_activity, inbox_list, inbox_draft_reply
version: 1
---
# Follow-up

Use this for "who needs a follow-up", recalls, quiet leads and customers who have not come back.

1. Find who is due: `read_dashboard` shows the counts; `crm` find and `recent_activity` show who was contacted lately. Skip anyone contacted in the last few days and anyone marked do not contact.
2. For each person, check `customer_activity` first: last message, last visit, any opt-out. Never message someone who opted out.
3. Draft one short, warm message per person with `inbox_draft_reply` (WhatsApp). Mention what they came for and offer one easy next step. No pressure words such as "overdue".
4. Mark leads who clearly will not buy with `crm` mark_lost, with the reason they gave. Use opt_out when they ask not to be contacted.
5. Report: how many drafts are waiting for the owner, who was skipped and why.

Messages wait for the owner's approval. At most one nudge per person until they reply.
