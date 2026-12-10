# UC-006 Follow up people who have gone quiet: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app
    participant API as Server
    Owner->>App: Follow-ups due tile
    App->>App: go('front','followups'), pushState
    App-->>Owner: Follow-ups lists (from state)
    Owner->>App: Draft follow-up
    App->>API: POST /api/clinic/recall/draft {id}
    API-->>App: 200 (draft + approval queued, audit entry)
    App-->>Owner: Draft listed, badge on Approvals
```
