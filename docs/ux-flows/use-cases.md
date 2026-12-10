# Use cases: Front Desk and CRM (owner app, dashboard mode)

Scope: the owner app (`clinic.html`) with the sidebar, not Bot Mode. Source: the code on branch `fix/desk-crm-simple`.
Every industry has the same layout; only the words change (customer / patient / buyer, appointment / visit / site visit).
"Pipeline" packs (real estate and other flow packs) show a lead Pipeline instead of the plain Enquiries list.

Actors: **Owner** (signed in), **System** (the AIdentify server), **Customer** (writes on WhatsApp or a form).

---

## UC-001 · Work today's leads from the Dashboard (Pipeline packs)
- **Actors:** Owner, System
- **Preconditions:** signed in, dashboard mode, a Pipeline pack, at least one lead.
- **Main flow:**
  1. Owner opens the Dashboard and sees the Lead pipeline tiles (Hot, Warm, Cold, Leads due today, Won).
  2. Owner clicks **Hot leads**.
  3. Front Desk › Pipeline opens with the **Hot** filter already on.
  4. Owner clicks a lead's next-step button. The lead pop-up opens on that step.
  5. Owner records the step (for example, books a visit). System saves it and drafts the message.
  6. The draft waits in Approvals. Owner closes the pop-up and is back on the Hot list.
- **Alternative flows:**
  - A1. No hot leads: the list says so; Owner switches the filter chip (Open, Due today, …).
  - A2. The catalogue is empty: a notice links to Front Desk › Catalogue.
  - A3. The slot is taken: the pop-up offers free times.
- **Postconditions:** the lead's stage has moved on; one draft is in Approvals; the audit entry is written.

## UC-002 · Take an enquiry through to an invoice (plain packs)
- **Actors:** Owner, System
- **Preconditions:** signed in, dashboard mode, a non-Pipeline pack.
- **Main flow:**
  1. Owner opens Front Desk (sidebar, or the **Open enquiries** tile, which sets the Open filter).
  2. Owner clicks **+ New enquiry**, fills in name, phone and message, then saves.
  3. On the enquiry row, Owner clicks **Book …**, picks a date and time, then saves.
  4. Front Desk › Appointments: after the visit, Owner clicks **Mark completed**.
  5. Owner clicks **Create invoice**, then saves. The invoice appears in Billing.
- **Alternative flows:**
  - A1. The phone number is already on file: a duplicate warning; Owner adds anyway or opens the existing record.
  - A2. No-show: **Missed**.
  - A3. Owner closes or deletes the enquiry instead.
- **Postconditions:** an appointment completed, an invoice created; the CRM contact shows both.

## UC-003 · Answer a WhatsApp message
- **Actors:** Customer, Owner, System
- **Preconditions:** WhatsApp connected (Settings › Integrations); a customer has written.
- **Main flow:**
  1. On Front Desk, Owner sees one line: "**2 WhatsApp conversations wait on you** · Open Inbox". The sidebar CRM badge shows the same.
  2. Owner clicks **Open Inbox**. CRM › Inbox opens on "Waiting on you".
  3. Owner picks the conversation, then reads the messages and the suggested answer.
  4. Owner edits the reply and clicks **Queue for approval**, or approves a waiting draft (**Approve and send on WhatsApp**).
  5. System sends it under the hourly and daily caps; the thread moves to "Waiting on them".
- **Alternative flows:**
  - A1. A new number: **Accept (add as lead)** or **Decline (never ask again)**.
  - A2. Not connected: Front Desk shows **Connect WhatsApp**, which opens Settings › Integrations.
  - A3. The send fails: the thread shows "Send failed".
- **Postconditions:** the reply is approved and sent (or queued); the audit entry is written.

## UC-004 · Find a customer and see their history
- **Actors:** Owner
- **Preconditions:** signed in, dashboard mode.
- **Main flow:**
  1. Owner clicks **CRM** in the sidebar. Contacts opens (or the last CRM tab used, kept on refresh).
  2. Owner types in **Search** (name, phone, email) and/or picks **Show** (Messaged, Replied, …). The count reads "3 of 120 contacts · Clear".
  3. Owner clicks the name. The row opens: activity, appointments, invoices, paid and due.
  4. Owner acts: **Book …**, **Draft follow-up**, or **Ask for review**.
- **Alternative flows:**
  - A1. No match: Owner clicks **Clear** to see everyone.
  - A2. More than 50 matches: "Showing the first 50. Search to narrow the list."
- **Postconditions:** none (read), or one draft queued in Approvals.

## UC-005 · Message a group of people (campaign)
- **Actors:** Owner, System
- **Preconditions:** contacts in the CRM; an email account or WhatsApp connected.
- **Main flow:**
  1. CRM › Contacts: Owner ticks people (or uses the header box to tick everyone shown).
  2. Owner clicks **Message ticked people** (or **Message everyone shown**) in the tools row.
  3. CRM › Campaigns opens the new-campaign steps: channels, goal and note, then Chief writes the message.
  4. Owner submits; the samples are shown; Owner sends themselves a test, then clicks **Approve & start sending**.
  5. System sends row by row within the daily limits; the campaign shows Sent, Pending and Invalid.
- **Alternative flows:**
  - A1. Nobody ticked: a message asks to tick people first.
  - A2. No mailbox connected: a notice links to Settings › Integrations.
  - A3. Owner pauses or cancels.
- **Postconditions:** a campaign is running or finished; each person's CRM row shows what happened.

## UC-006 · Follow up people who have gone quiet
- **Actors:** Owner, System
- **Preconditions:** customers on file.
- **Main flow:**
  1. Owner clicks the Dashboard **Follow-ups due** tile (the recall count), or Front Desk › Follow-ups.
  2. Owner sees three lists: new enquiries to follow up, Gone quiet (no visit in 6 months), and High value.
  3. Owner clicks **Draft follow-up** or **Draft message** on a person.
  4. The draft appears under "Follow-up drafts" and in Approvals.
- **Alternative flows:**
  - A1. Nobody in a list: "Nobody in this list."
  - A2. The person opted out: no message button.
- **Postconditions:** drafts wait in Approvals.

## UC-007 · Move between sections and tabs
- **Actors:** Owner
- **Preconditions:** signed in, dashboard mode.
- **Main flow:**
  1. Owner opens Front Desk › Pipeline, then clicks the **Follow-ups** tab.
  2. Owner opens CRM (sidebar), then the **Campaigns** tab.
  3. Owner presses the browser **Back** button. CRM returns to Contacts (the previous tab).
  4. Owner clicks the on-page **Back to Front Desk** button. Front Desk opens on **Follow-ups**, skipping CRM's tab steps.
  5. Owner refreshes the page. The same section and tab are still open.
- **Alternative flows:**
  - A1. A fresh page load or deep link: the Back button goes to the Dashboard, never out of the app.
  - A2. Sign out or a new sign-in: the saved tabs are forgotten.
- **Postconditions:** Owner is where they expected to be.
