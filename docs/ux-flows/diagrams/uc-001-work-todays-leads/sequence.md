# UC-001 Work today's leads from the Dashboard: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app (clinic.html)
    participant API as Server (lib/backend.js)
    Owner->>App: Click Hot leads tile
    App->>App: leadFilter = 'hot', go('front','enquiries'), pushState
    App-->>Owner: Pipeline with Hot on (state already loaded via GET /api/clinic)
    Owner->>App: Click next step, fill the form
    App->>API: POST /api/clinic/flow {id, action: req / visit / visit-result / sale}
    alt Slot taken
        API-->>App: 200 {slotTaken, alternatives}
        App-->>Owner: Free times offered
    else Saved
        API-->>App: 200 {clinic, queued}
        App-->>Owner: Toast: saved, N messages waiting in Approvals
    else Invalid
        API-->>App: 400 {message}
        App-->>Owner: Error in the pop-up
    end
```
