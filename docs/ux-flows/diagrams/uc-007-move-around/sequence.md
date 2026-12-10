# UC-007 Move between sections and tabs: sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app
    participant Hist as Browser history
    participant SS as sessionStorage
    Owner->>App: Click Follow-ups tab
    App->>Hist: pushState {screen: front, tab: followups, steps: 1}
    App->>SS: aaas_tabs = {front: followups, ...}
    Owner->>App: Sidebar CRM, then Campaigns tab
    App->>Hist: pushState {crm, contacts, steps 0}, then {crm, campaigns, steps 1}
    Owner->>App: Back to Front Desk
    App->>Hist: history.go(-2)
    Hist-->>App: popstate {front, followups}
    App-->>Owner: Front Desk, Follow-ups
    Owner->>App: Refresh
    App->>SS: read aaas_view, aaas_tabs
    App-->>Owner: Same section and tab
```
