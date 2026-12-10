# UC-003 Answer a WhatsApp message: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Customer
    actor Owner
    participant App as Owner app
    participant API as Server
    participant WA as WhatsApp Cloud API
    Customer->>WA: Message
    WA->>API: Webhook (inbound)
    API->>API: Thread waiting_on_us (lib/inbox.js)
    Owner->>App: Front Desk, Open Inbox
    App-->>Owner: CRM Inbox (from GET /api/clinic, state.inbox)
    alt New number
        Owner->>App: Accept
        App->>API: POST /api/clinic/wa/triage {decision: accept}
    end
    Owner->>App: Queue for approval
    App->>API: POST /api/clinic/inbox/draft
    API-->>App: 200 (draft + approval queued, audit entry)
    Owner->>App: Approve and send on WhatsApp
    App->>API: POST /api/clinic/decide {approve}
    API->>WA: Send (WA_OUT_PER_HOUR / PER_DAY caps)
    alt Sent
        WA-->>API: 200 wamid
        API-->>App: done
    else Failed
        WA-->>API: error
        API-->>App: Send failed
    end
```
