# UC-005 Message a group of people (campaign): sequence

Page and server calls (endpoints as called by clinic.html).

```mermaid
sequenceDiagram
    actor Owner
    participant App as Owner app
    participant API as Server
    participant Mail as Mailbox / WhatsApp
    Owner->>App: Message ticked people
    App->>API: POST /api/outreach/draft (Chief writes the message)
    API-->>App: 200 {msgs}
    Owner->>App: Submit
    App->>API: POST /api/outreach/campaigns, then /campaigns/:id/submit
    API-->>App: 200 (approval queued)
    Owner->>App: Approve and start sending
    App->>API: POST /api/agents/approval {decision: approve}
    API-->>App: 200 {approval: done}
    loop Row by row, within daily limits
        API->>Mail: Send one
        Mail-->>API: ok / bounce
    end
    App->>API: GET /api/outreach/campaigns/:id (every 8 s while sending)
    API-->>App: counts Sent / Pending / Invalid
```
