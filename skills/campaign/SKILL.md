---
name: Marketing plans
description: Plan a marketing campaign end to end, get it approved, and report what it brought
needs: business
tools: marketing_plan_list, marketing_plan_save, marketing_report, marketing_spend, web_search
version: 1
---
# Marketing plans

Use this when the owner wants a marketing campaign, more bookings or customers, or asks how a campaign went.

1. Ask only for what you cannot work out: the goal (with a number and a date if they have one), any offer, and the ad budget.
2. Call `marketing_plan_list`. Keep what brought leads before and drop what did not.
3. Use `web_search` only for facts you need, such as local festivals or what similar businesses offer.
4. Write the plan with `marketing_plan_save`: audience, offer, dates, a few posts with {{link}}, one message to existing contacts, and ad wording with a daily budget. Use only real services and prices.
5. Ask "Did these people agree to be messaged by your business?" before setting outreach consent.
6. Say the plan is waiting for approval, and stop. Do not also create the posts or messages yourself.
7. Later, when they tell you what they spent, call `marketing_spend`. For results use `marketing_report` and quote only its numbers.
