# UC-005 Message a group of people (campaign): flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((CRM: Contacts)) --> Tick([Tick people / tick everyone shown])
    Tick --> Msg([Message ticked people])
    Msg --> Any{Anyone ticked?}
    Any -->|No| Ask>Message: tick people first]
    Any -->|Yes| Wiz[Campaigns: new campaign steps]
    Wiz --> Box{Email / WhatsApp connected?}
    Box -->|No| Integ[Settings: Integrations]
    Box -->|Yes| Write([Pick channel and goal, Chief writes])
    Write --> Submit([Submit])
    Submit --> Review[Review samples]
    Review --> Test([Send me a test])
    Test --> Review
    Review --> Approve([Approve and start sending])
    Approve --> Run>Sending within daily limits: Sent / Pending / Invalid]
    class Wiz,Integ,Review screen
    class Any,Box decision
    class Tick,Msg,Write,Submit,Test,Approve action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
