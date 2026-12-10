---
name: Reviews and referrals
description: Ask happy customers for a review or a referral after a visit
needs: business
tools: read_dashboard, front_desk, crm, customer_activity, inbox_draft_reply
version: 1
---
# Reviews and referrals

Use this after a job, visit or order is complete, or when the owner asks for more reviews.

1. Find customers whose visit is completed: `front_desk` list_appointments (status completed) and `crm` find.
2. Skip anyone who complained, who has an open problem (`customer_activity`), who opted out, or who was already asked.
3. Draft one short thank-you with a single ask: a review link if the owner gave one, otherwise a reply to say how it went. Use `inbox_draft_reply`. Do not offer money or gifts for a review.
4. If the customer replies unhappy, do not push a review. Tell the owner and draft an apology or a fix for them to approve.
5. Report how many requests are waiting for approval.

Never write a review yourself or pretend to be a customer. Nothing is sent without the owner's approval.
