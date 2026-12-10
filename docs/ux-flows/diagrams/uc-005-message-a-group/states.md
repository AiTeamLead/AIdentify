# UC-005 Message a group of people (campaign): states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> Draft
    Draft --> AwaitingApproval: Submit
    AwaitingApproval --> Draft: Edit message (approval withdrawn)
    AwaitingApproval --> Running: Approve
    AwaitingApproval --> Cancelled: Decline
    Running --> Paused: Pause / mailbox problem
    Paused --> Running: Resume
    Running --> Done: all rows sent or invalid
    Running --> Cancelled: Cancel
    Done --> [*]
    Cancelled --> [*]
```
