# UC-002 Take an enquiry through to an invoice: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((Front Desk: Enquiries)) --> New([+ New enquiry])
    New --> EnqForm[New enquiry form]
    EnqForm --> Dup{Phone already on file?}
    Dup -->|Yes| DupAsk([Add anyway or open existing]) --> List
    Dup -->|No| List[Enquiries list, Open]
    List --> Book([Book on the row])
    Book --> BookForm[Booking form: date, time]
    BookForm --> Appt[Appointments tab]
    Appt --> Came{Came?}
    Came -->|No| Missed([Missed]) --> Appt
    Came -->|Yes| Done([Mark completed])
    Done --> Inv([Create invoice])
    Inv --> InvForm[Invoice form]
    InvForm --> Out>Invoice in Billing, shown in CRM contact]
    class EnqForm,List,BookForm,Appt,InvForm screen
    class Dup,Came decision
    class New,DupAsk,Book,Missed,Done,Inv action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
