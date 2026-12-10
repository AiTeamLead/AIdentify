---
name: Billing and invoices
description: Keep track of what is owed and draft polite payment reminders
needs: business
tools: read_dashboard, crm, customer_activity, propose_action
version: 1
---
# Billing and invoices

Use this for unpaid invoices, payment reminders and "who owes us".

1. `read_dashboard` gives the number of open invoices and revenue so far. Open the Billing page for line items; only quote amounts the owner or a tool result gave you.
2. For a reminder, check `customer_activity` first: skip anyone who paid, disputed the bill or opted out.
3. Draft a short, polite reminder with the amount, the invoice reference and how to pay (the owner's own payment details only). Queue it with `propose_action` (app: draft). It waits for the owner's approval and is never sent from here.
4. Tone: friendly first reminder, firmer second. Never threaten, never mention fees the owner has not set.
5. Report what is waiting for approval.

GST stays blank unless the owner gives a rate. Nothing is charged or sent from here.
