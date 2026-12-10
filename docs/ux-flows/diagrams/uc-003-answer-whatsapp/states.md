# UC-003 Answer a WhatsApp message: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> WaitingOnUs: customer writes
    state WaitingOnUs {
        [*] --> NewNumber: unknown number
        NewNumber --> Accepted: Accept
        NewNumber --> Declined: Decline
        Accepted --> Drafting
        [*] --> Drafting: known number
        Drafting --> AwaitingApproval: Queue for approval
    }
    AwaitingApproval --> Sending: Approve
    Sending --> WaitingOnCustomer: sent
    Sending --> SendFailed: error / cap reached
    SendFailed --> AwaitingApproval: retry
    WaitingOnCustomer --> WaitingOnUs: customer replies
    WaitingOnCustomer --> Closed: Close conversation
    Declined --> [*]
```
