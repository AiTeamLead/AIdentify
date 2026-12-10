---
name: Front desk
description: Handle new enquiries, customer messages and bookings for the business
needs: business
tools: read_dashboard, front_desk, inbox_list, inbox_thread, inbox_draft_reply, customer_activity, crm, propose_action
recipe: [{"tool":"front_desk","input":{"action":"list_enquiries"}},{"tool":"front_desk","input":{"action":"list_appointments","days":3}},{"tool":"inbox_list"}]
version: 1
---
# Front desk

Use this when the owner asks about enquiries, new messages, bookings or "who is waiting for a reply".

To see the whole picture in one go, call `run_skill` for this skill: new enquiries, the next 3 days of appointments, and who is waiting for a reply. Then continue with the steps below.

1. Start with `front_desk` (list_enquiries, list_appointments) and `inbox_list` to see who is waiting. Newest and overdue first.
2. Before you answer anyone, read the whole conversation with `inbox_thread` and check the record with `crm` find or `customer_activity`. Never ask a customer something they already told us.
3. Reply: write the answer from the business profile, prices and services you know. Use `inbox_draft_reply` for a WhatsApp reply. It waits for the owner's approval; it is never sent from here. If a fact is missing (price, opening hours), say so and ask the owner instead of guessing.
4. Booking: confirm the day and time with the customer in the draft. After the owner approves and the booking exists, use `front_desk` set_enquiry_status (booked) and set_appointment_status for changes. Changing a status does not message the customer.
5. Close the loop: tell the owner in two lines what you drafted, what is waiting for them, and who still needs a reply.

Read `references/enquiry-checklist.md` only when an enquiry is unclear or you need the standard questions to ask.

Never promise a price, discount, slot or result that the owner has not given. Anything that goes to a customer waits for approval.
