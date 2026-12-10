---
name: Reviews and referrals
description: Ask happy customers for a review or a referral after a visit
needs: business
tools: read_dashboard, review_requests, front_desk, crm, customer_activity, inbox_draft_reply
recipe: [{"tool":"review_requests","input":{"action":"list"}}]
version: 2
---
# Reviews and referrals

Use this after a job, visit or order is complete, or when the owner asks for more reviews.

1. Find who has not been asked yet: `review_requests` list shows customers with a completed visit in the last 45 days. `front_desk` list_appointments and `crm` find give the rest of the picture.
2. Skip anyone who complained, who has an open problem (`customer_activity`), who opted out, or who was already asked.
3. Draft one short thank-you with a single ask: a review link if the owner gave one, otherwise a reply to say how it went. Use `review_requests` draft (id = the person id from the list), which uses the owner's tone and the reminder limits. Do not offer money or gifts for a review.
4. If the customer replies unhappy, do not push a review. Tell the owner and draft an apology or a fix for them to approve.
5. Report how many requests are waiting for approval.

Never write a review yourself or pretend to be a customer. Nothing is sent without the owner's approval.
