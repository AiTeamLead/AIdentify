# Screen map: owner app (dashboard mode), Front Desk and CRM

Sidebar sections are reachable from every screen. Only the routes that matter for Front Desk and CRM are drawn. Social Media, Website and Skills are folded into one node. After the fix, a Dashboard tile opens its list with the matching filter, and tabs are kept on refresh and in browser history.

```mermaid
graph TD
    SignIn((Sign in)) --> Bot[Bot Mode]
    Bot -->|Dashboard switch| Dash[Dashboard]
    subgraph FD["Front Desk"]
        FDList[Pipeline or Enquiries]
        FDAppt[Appointments]
        FDFollow[Follow-ups]
        FDRev[Reviews and Referrals]
        FDCat[Catalogue]
    end
    subgraph CRMg["CRM"]
        Contacts[Contacts]
        Inbox[Inbox]
        Campaigns[Campaigns]
    end
    Dash -->|Hot / Warm / Cold / Due / Won tile, filter set| FDList
    Dash -->|Open enquiries tile| FDList
    Dash -->|Today tile| FDAppt
    Dash -->|Follow-ups due tile| FDFollow
    Dash -->|Revenue / Payments tiles| Billing[Billing]
    FDList -->|lead name / next step| Lead[[Lead pop-up]]
    FDList -->|WhatsApp line: Open Inbox| Inbox
    Inbox -->|Open lead| Lead
    Contacts -->|Message ticked people| Campaigns
    Lead -->|drafts| Approvals[Approvals]
    Inbox -->|reply queued| Approvals
    Campaigns -->|approve once| Approvals
    Inbox -->|Connect accounts| Integ[Settings: Integrations]
    Dash -.->|sidebar| Other[Social Media, Funnels, Skills]
    Dash -->|Needs your OK card| Approvals
    Bot -->|menu: Approvals| ApprPanel[[Approvals pop-up]]
    Dash -.->|sidebar: Help| Guide[Guide and product tour]
    class Bot,Dash,FDList,FDAppt,FDFollow,FDRev,FDCat,Contacts,Inbox,Campaigns,Billing,Approvals,Integ,Other screen
    class Lead action
    classDef screen fill:#e8e8e8,stroke:#999,stroke-width:2px
    classDef decision fill:#fff3cd,stroke:#ffc107,stroke-width:2px
    classDef action fill:#d4edda,stroke:#28a745,stroke-width:1px
    classDef error fill:#f8d7da,stroke:#dc3545,stroke-width:1px
```
