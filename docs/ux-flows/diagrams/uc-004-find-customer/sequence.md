# UC-004 Find a customer and see their history: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app
    participant API as Server
    Owner->>App: Sidebar CRM
    App->>API: GET /api/clinic/activity?view=crm (cached 15 s)
    API-->>App: 200 {rows, extra}
    App-->>Owner: Contacts with "What happened"
    Owner->>App: Type in Search
    App->>App: Filter crmRows() in the page (no request)
    App-->>Owner: 3 of 120 contacts, Clear
    Owner->>App: Draft follow-up on the open row
    App->>API: POST /api/clinic/recall/draft
    API-->>App: 200 (draft queued, audit entry)
    App-->>Owner: Toast: waiting in Approvals
```
