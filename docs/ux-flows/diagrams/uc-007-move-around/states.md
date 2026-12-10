# UC-007 Move between sections and tabs: states

App and record states.

```mermaid
stateDiagram-v2
    [*] --> Section
    state Section {
        [*] --> Tab0: go() pushState steps 0
        Tab0 --> TabN: tab click pushState steps + 1
        TabN --> TabN: tab click
        TabN --> Tab0: browser Back
    }
    Section --> PreviousSection: Back button history.go(-(steps + 1))
    Section --> Section: refresh (aaas_view + aaas_tabs)
    Section --> SignedOut: Sign out (aaas_tabs removed)
```
