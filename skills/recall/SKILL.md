---
name: Follow-up
description: Bring back customers who went quiet and chase open leads
needs: business
tools: read_dashboard, follow_ups, crm, customer_activity, recent_activity, inbox_list, inbox_draft_reply
recipe: [{"tool":"follow_ups","input":{"action":"list"}}]
version: 2
---
# Follow-up

Use this for "who needs a follow-up", recalls, quiet leads and customers who have not come back.

1. Find who is due: `follow_ups` list gives the people who went quiet, longest gap first (`read_dashboard` shows the counts); `crm` find and `recent_activity` show who was contacted lately. Skip anyone contacted in the last few days and anyone marked do not contact.
2. For each person, check `customer_activity` first: last message, last visit, any opt-out. Never message someone who opted out.
3. Draft the message with `follow_ups` draft (id = the person id from the list): it uses the owner's tone and the reminder limits. For a chat that is already open, `inbox_draft_reply` works too. Mention what they came for and offer one easy next step. No pressure words such as "overdue".
4. Mark leads who clearly will not buy with `crm` mark_lost, with the reason they gave. Use opt_out when they ask not to be contacted.
5. Report: how many drafts are waiting for the owner, who was skipped and why.

Messages wait for the owner's approval. At most one nudge per person until they reply.
