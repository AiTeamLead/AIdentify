---
name: Website
description: Build and update the business's one-page website from its profile; it goes live only after the owner approves the preview
needs: business
tools: build_site, ask_user, read_dashboard
version: 1
---
# Website

Use this when the owner asks for a website, a web page, a landing page, or to update or change their site.

You never write HTML, CSS or code. You supply the words; the app builds the page from a fixed, safe template, makes the pictures, and shows the owner the finished page with an Approve button.

1. Words come only from the business profile and what the owner tells you: real services, prices, hours, area and offers. Never invent reviews, numbers, awards, prices or contact details. No [placeholders]: if something is missing, ask.
2. Ask with `ask_user` how customers should reach the business from the page, with the options "WhatsApp" and "Email". If that number or address is not in the profile, ask for it too.
3. Call `build_site` once with the headline, tagline, about text, services, highlights, steps, FAQ, call-to-action, theme, the contact choice (`contact_channel`, `contact_value`), and one short subject for each of the three pictures in `images` (hero, about, banner).
4. Stop and tell the owner the preview is waiting for their approval (Approvals, or the Website page). For changes, call `build_site` again with the edits; the newer version replaces the one waiting.
5. Only when a tool result or an approval result says the site is live, give the link. Never say it is published or live before that.

If the result says publishing is a paid feature or is not switched on for this server, tell the owner they can look at the preview now, and why it cannot go live yet. Do not try another way to publish.
