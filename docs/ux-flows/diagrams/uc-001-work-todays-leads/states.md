# UC-001 Work today's leads from the Dashboard: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> Dashboard
    Dashboard --> PipelineHot: Hot tile (leadFilter = hot)
    state PipelineHot {
        [*] --> Listing
        Listing --> Empty: no hot leads
        Empty --> Listing: other filter chip
    }
    PipelineHot --> LeadPopup: next-step button
    state LeadPopup {
        [*] --> Editing
        Editing --> Saving: submit step
        Saving --> SlotTaken: slotTaken
        SlotTaken --> Editing: pick free time
        Saving --> Saved: 200
        Saving --> Error: 4xx / 5xx
        Error --> Editing: fix and retry
    }
    LeadPopup --> PipelineHot: Close
    PipelineHot --> Dashboard: Back
```
