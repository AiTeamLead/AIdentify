# UC-004 Find a customer and see their history: flow

Screen-to-screen navigation with decisions.

```mermaid
graph TD
    Start((Sidebar: CRM)) --> Contacts[CRM: Contacts, last tab kept]
    Contacts --> Search([Type in Search / pick Show])
    Search --> Count[Count: 3 of 120 contacts, Clear]
    Count --> Match{Any match?}
    Match -->|No| Clear([Clear]) --> Contacts
    Match -->|Yes| Name([Click name])
    Name --> Hist[Row open: activity, appointments, invoices]
    Hist --> Act{Act?}
    Act -->|Book| Book[Booking form]
    Act -->|Draft follow-up / Ask for review| Q>Draft in Approvals]
    Act -->|No| Contacts
    class Contacts,Count,Hist,Book screen
    class Match,Act decision
    class Search,Clear,Name action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
