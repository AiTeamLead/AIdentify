# UC-006 Follow up people who have gone quiet: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> Listing
    Listing --> Empty: nobody in a list
    Listing --> Drafting: Draft follow-up
    Drafting --> Drafted: 200
    Drafting --> Error: 4xx / 5xx
    Error --> Listing
    Drafted --> Listing: draft shown under Follow-up drafts
```
