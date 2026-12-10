# UC-007 Move between sections and tabs: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    A[Front Desk: Pipeline] -->|tab click, pushState steps 1| B[Front Desk: Follow-ups]
    B -->|sidebar, pushState steps 0| C[CRM: Contacts]
    C -->|tab click, steps 1| D[CRM: Campaigns]
    D -->|browser Back| C
    D -->|Back to Front Desk button: history.go -2| B
    B -->|refresh| R{Saved in sessionStorage?}
    R -->|Yes| B
    R -->|No: fresh sign-in| Bot[Bot Mode]
    E((Deep link / fresh load)) -->|Back button| Dash[Dashboard]
    class A,B,C,D,Dash,Bot screen
    class R decision
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
