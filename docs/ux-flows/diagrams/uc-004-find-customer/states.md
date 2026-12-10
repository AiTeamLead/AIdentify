# UC-004 Find a customer and see their history: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> AllContacts
    AllContacts --> Filtered: search or Show filter
    Filtered --> Filtered: more typing
    Filtered --> NoMatch: 0 rows
    NoMatch --> AllContacts: Clear
    Filtered --> AllContacts: Clear
    Filtered --> RowOpen: click name
    AllContacts --> RowOpen: click name
    RowOpen --> Filtered: click name again
    note right of Filtered: Activity loads in the background (GET /api/clinic/activity?view=crm), rows show a placeholder until then
```
