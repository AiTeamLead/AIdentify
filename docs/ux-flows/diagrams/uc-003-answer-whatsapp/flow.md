# UC-003 Answer a WhatsApp message: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((Front Desk)) --> Conn{WhatsApp connected?}
    Conn -->|No| Hint([Connect WhatsApp]) --> Integ[Settings: Integrations]
    Conn -->|Yes| Line[One line: N conversations wait on you]
    Line --> Open([Open Inbox])
    Open --> Inbox[CRM: Inbox, Waiting on you]
    Inbox --> Pick([Pick conversation])
    Pick --> NewNum{New number?}
    NewNum -->|Yes| Tri([Accept as lead / Decline])
    Tri --> Inbox
    NewNum -->|No| Reply([Edit reply, Queue for approval])
    Reply --> Appr{Approve now?}
    Appr -->|Yes| Sent>Sent on WhatsApp, Waiting on them]
    Appr -->|Later| Q>Waits in Approvals]
    class Integ,Line,Inbox screen
    class Conn,NewNum,Appr decision
    class Hint,Open,Pick,Tri,Reply action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
