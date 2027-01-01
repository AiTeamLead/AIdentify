# House Workspace Lead Nurture Setup

This guide explains how to run AIdentify's own lead generation and nurture engine natively inside a dedicated house workspace on `app.aidentify.site`.

## 1. Environment Variables (`.env` on EC2)

### Platform Lifecycle Hooks
Set `HOUSE_WORKSPACE_EMAIL` to the owner login email of your house workspace:

```env
HOUSE_WORKSPACE_EMAIL=contact.aidentify@gmail.com
```

When unset, all lifecycle hooks are a safe no-op. When set, platform events asynchronously upsert the user into the house workspace CRM (matched by email), update their stage and tags, and emit workflow trigger events without ever blocking user-facing requests.

### Transactional System Email (Generic SMTP)
Password resets, sign-in codes, and sender verification emails support standard SMTP env vars (compatible with Brevo, Resend, or any SMTP relay):

```env
# Example: Brevo (300 emails/day free)
SMTP_HOST=smtp-relay.brevo.com
SMTP_PORT=587
SMTP_USER=your-brevo-smtp-login
SMTP_PASS=your-brevo-smtp-key
SMTP_FROM="AIdentify <hello@aidentify.site>"

# Example: Resend (100 emails/day, 3,000/mo free)
# SMTP_HOST=smtp.resend.com
# SMTP_PORT=465
# SMTP_USER=resend
# SMTP_PASS=re_xxxxxxxxx
# SMTP_FROM="AIdentify <hello@aidentify.site>"
```

Priority order for system emails: generic `SMTP_*` -> `SES_*` -> `GMAIL_USER` / `GMAIL_APP_PASSWORD`. When none are set, system emails fail gracefully without crashing.

## 2. Signed Inbound Lead Webhook

Each workspace has a per-workspace secret webhook URL:

- **Endpoint:** `POST /api/webhooks/leads/:token`
- **Manage in UI:** Settings -> Integrations -> **Inbound lead webhook** (copy URL or rotate secret)
- **Manage via API:** `GET /api/leads/webhook` and `POST /api/leads/webhook/rotate`
- **Accepted formats:** `application/json` and `application/x-www-form-urlencoded` (including GoHighLevel form/custom webhook payloads).
- **Behavior:**
  - Validates input (requires at least an email or phone) and rate-limits per IP (60/min) and per token (120/min).
  - Upserts and dedupes leads by email or normalized phone.
  - Captures `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` as fields and tags (e.g. `utm:ad1`).
  - Stores marketing email consent (`consent`, `email_consent`) and WhatsApp opt-in (`whatsapp_opt_in`, tag `wa:optin`). Never overwrites an existing `Opted out` status.
  - Fires `form.submitted` (and `lead.created` for new leads) so workspace workflows trigger automatically.

## 3. Lifecycle Event Names & Stages

| Event | When It Fires | CRM Stage | Tag Added |
|---|---|---|---|
| `app.signup` | New user signs up via `POST /api/auth/signup` | `Signed up` | `app:signed-up` |
| `app.activated` | User creates chat widget or generates first AI reply | `Activated` | `app:activated` |
| `credits.low` | Free trial credits drop to <= 30 (and > 0) | *(unchanged)* | `credits:low` |
| `credits.empty` | Total credits reach 0 | `Credits empty` | `credits:empty` |
| `plan.paid` | Workspace upgrades to a paid plan | `Paid` (status `Converted`) | `app:paid`, `plan:<id>` |

All 5 event names are valid workflow triggers in `lib/workflows.js` (`POST /api/workflows/import`). Each event is idempotent per user so it will not double-fire.

## 4. WhatsApp Workflow Fallback (`wa.me`)

When a workflow `send_whatsapp` step runs and WhatsApp Business Cloud API is not connected:
- Leads with `consent === 'Opted out'` or `whatsapp_opt_in === false` are skipped.
- For eligible leads, AIdentify queues an Approval card with the drafted message and a pre-filled `https://wa.me/<digits>?text=<encoded>` link.
- In **Approvals**, tap **Open in WhatsApp** to send from your phone, then tap **Mark sent** to record it on the lead timeline.

## 5. Funnels UTM Capture, Meta Pixel & Chat Widget UTM

- **Funnels:** Set an optional digits-only **Meta Pixel ID** in the funnel editor. Landing pages (`/f/<code>`) capture `utm_*` query params into hidden fields, persist them through submission onto the CRM lead, and fire `fbq('track', 'PageView')` on load and `fbq('track', 'Lead')` on the thank-you page (with strict CSP).
- **Website Chat Widget:** `/c/<token>.js` automatically reads `utm_*` from the host page URL and attaches them as fields and `utm:<content>` tags on the visitor's CRM lead.
