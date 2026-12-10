# UC-002 Take an enquiry through to an invoice: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app
    participant API as Server
    Owner->>App: + New enquiry, fill, save
    App->>API: POST /api/clinic/enquiries
    alt Duplicate phone
        API-->>App: 409 {existing}
        App-->>Owner: Add anyway / open existing
    else Saved
        API-->>App: 200 {clinic}
    end
    Owner->>App: Book on the row, pick time
    App->>API: POST /api/clinic/appointments
    API-->>App: 200 {clinic}
    Owner->>App: Mark completed
    App->>API: POST /api/clinic/appointments/update {status: completed}
    Owner->>App: Create invoice, save
    App->>API: POST /api/clinic/invoices
    API-->>App: 200 {clinic}
    App-->>Owner: Invoice listed in Billing
```
