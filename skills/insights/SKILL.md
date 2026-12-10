---
name: Weekly insights
description: Explain how the week went in plain numbers and what to do next
needs: business
tools: read_dashboard, recent_activity, customer_activity
recipe: [{"tool":"read_dashboard"},{"tool":"recent_activity","input":{"days":7}}]
version: 1
---
# Weekly insights

Use this for "how is the business doing", the weekly summary and "what needs my attention".

To gather the facts in one go, call `run_skill` for this skill: it reads the dashboard and the last 7 days of activity. Then write the summary.

1. Call `read_dashboard`. Use only the numbers it returns; if something is not there, say it is not tracked yet.
2. Add `recent_activity` for who was contacted, who replied and what was skipped.
3. Write five lines: bookings and enquiries, money (paid and open invoices), customers waiting on the owner, one win, one thing to fix this week.
4. End with the single most useful next step and who can do it (you, with approval, or the owner).

Sample or demo rows are marked as such: never present them as real results. Do not guess a revenue figure.
