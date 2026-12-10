---
name: Social media
description: Plan, write and schedule posts and keep the social calendar tidy
needs: business
tools: read_dashboard, social_calendar, publish_social_post, create_image, customer_activity
recipe: [{"tool":"social_calendar","input":{"action":"list"}}]
version: 1
---
# Social media

Use this for posts, captions, festival greetings and the social calendar.

To see what is already planned, call `run_skill` for this skill (it lists the social calendar). Then continue with the steps below.

1. Look first: `social_calendar` list shows what is already planned, so you do not repeat a post or crowd one day.
2. Write in the owner's voice and only with facts you know: real services, prices and offers from the business profile. No invented statistics, testimonials or results.
3. Make a picture with `create_image` when the post needs one, unless the owner attached a picture (use that exact link).
4. Queue the post with `publish_social_post` (networks, text, image, optional time). It waits for the owner's approval; one approval per post. After queueing, stop: do not post it another way.
5. Changes: `social_calendar` cancel or reschedule a post that has not been published. A published post cannot be changed from here.

Read `references/post-checklist.md` before writing a post for a new network or a festival.
