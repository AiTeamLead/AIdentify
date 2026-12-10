# UC-001 Work today's leads from the Dashboard: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((Dashboard)) --> Tile([Click Hot leads])
    Tile --> List[Front Desk: Pipeline, Hot filter on]
    List --> Any{Hot leads?}
    Any -->|No| Chip([Pick another filter chip]) --> List
    Any -->|Yes| Next([Click next-step button])
    Next --> Pop[Lead pop-up on that step]
    Pop --> Step([Record step: requirements / visit / result])
    Step --> Slot{Slot free?}
    Slot -->|No| Alt([Pick an offered free time]) --> Step
    Slot -->|Yes| Saved>Stage moved, draft in Approvals]
    Saved --> Close([Close]) --> List
    List -.->|empty catalogue notice| Cat[Front Desk: Catalogue]
    class List,Pop,Cat screen
    class Any,Slot decision
    class Tile,Chip,Next,Step,Alt,Close action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
