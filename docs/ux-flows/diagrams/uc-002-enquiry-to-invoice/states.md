# UC-002 Take an enquiry through to an invoice: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> EnquiryOpen: saved (status new)
    EnquiryOpen --> Booked: booking saved
    EnquiryOpen --> Closed: Close
    Closed --> EnquiryOpen: Reopen
    Booked --> Completed: Mark completed
    Booked --> NoShow: Missed
    Completed --> Invoiced: invoice created
    Invoiced --> Paid: Mark paid (Billing)
    Paid --> [*]
```
