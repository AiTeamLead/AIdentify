# UC-006 Follow up people who have gone quiet: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((Dashboard)) --> Tile([Follow-ups due tile])
    Start2((Sidebar)) --> FD([Front Desk, Follow-ups tab])
    Tile --> F[Front Desk: Follow-ups]
    FD --> F
    F --> Lists[New enquiries, Gone quiet, High value]
    Lists --> Who{Opted out?}
    Who -->|Yes| None>No message button]
    Who -->|No| Draft([Draft follow-up / Draft message])
    Draft --> D[Follow-up drafts list]
    D --> Ap>Waits in Approvals]
    class F,Lists,D screen
    class Who decision
    class Tile,FD,Draft action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
