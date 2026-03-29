# Meeting Intelligence Platform

## Architecture Document

### 1. System Overview

The platform turns recorded meetings into an auditable operating system for follow-through:

- ingest MP4 meetings
- transcribe and diarize them with Deepgram
- resolve diarized speakers against the employee roster
- extract summaries, action items, projects, and proof
- expose admin and employee workspaces
- run scoped chat assistants for status lookup and safe updates
- send in-app notifications for deadline risk and completions

The architecture is intentionally service-oriented inside a single Node/Express backend. The "agents" are implemented as specialized services with narrow responsibilities, shared PostgreSQL storage, and explicit review points rather than as autonomous black-box workers.

### 2. Architecture Diagram

```mermaid
flowchart LR
  subgraph Users
    A1[Admin]
    A2[Employee]
    A3[Manager]
  end

  subgraph Frontend["React + Vite Frontend"]
    F1[Admin Workspace\nEmployees / Meetings / Action Items / Graph / Admin Chat]
    F2[Employee Workspace\nMy Projects / Team Projects / Employee Chat]
    F3[Notification Center]
  end

  subgraph API["Express API Layer"]
    R1[Admin Session Routes]
    R2[Employee Session Routes]
    R3[Meeting Routes]
    R4[Action Item Routes]
    R5[Admin Chat Routes]
    R6[Employee Chat Routes]
  end

  subgraph Agents["Core Agents / Services"]
    S1[Ingestion + Transcription Agent\nDeepgram pipeline]
    S2[Speaker Naming Agent\nlocal evidence + long-range reasoning]
    S3[Verifier Agent\nreview warnings only]
    S4[Meeting Insights Agent\nsummary + grouped speakers + action items]
    S5[Owner/Project Agent\nowner fit + clustering + graphs]
    S6[Notification Agent\nscheduled reminders + completion events]
    S7[Admin Chat Agent\norg-wide retrieval + preview actions]
    S8[Employee Chat Agent\nscoped retrieval + completion review]
  end

  subgraph Data["PostgreSQL"]
    D1[(employees\n departments)]
    D2[(meetings\n meeting_utterances)]
    D3[(meeting_speaker_identities\n meeting_summaries)]
    D4[(meeting_action_items\n action_item_projects\n action_item_project_links)]
    D5[(chat_threads\n chat_messages\n chat_pending_actions)]
    D6[(notifications)]
  end

  subgraph External["External Tools"]
    X1[Deepgram]
    X2[LLM Provider Layer\nGemini / OpenRouter / Cerebras]
  end

  A1 --> F1
  A2 --> F2
  A3 --> F2
  F1 --> F3
  F2 --> F3

  F1 --> R1
  F1 --> R3
  F1 --> R4
  F1 --> R5
  F2 --> R2
  F2 --> R6

  R3 --> S1
  S1 --> X1
  S1 --> D2
  S1 --> S2

  S2 --> X2
  S2 --> D1
  S2 --> D3
  S2 --> S3
  S2 --> S4

  S3 --> X2
  S3 --> D3

  S4 --> X2
  S4 --> D2
  S4 --> D3
  S4 --> D4
  S4 --> S5
  S4 --> S6

  S5 --> X2
  S5 --> D1
  S5 --> D4

  R4 --> S4
  R5 --> S7
  R6 --> S8
  S7 --> X2
  S8 --> X2
  S7 --> D1
  S7 --> D2
  S7 --> D3
  S7 --> D4
  S7 --> D5
  S7 --> S4
  S8 --> D1
  S8 --> D2
  S8 --> D3
  S8 --> D4
  S8 --> D5
  S8 --> S4
  S7 --> S6
  S8 --> S6

  S6 --> D6
  D6 --> F3
```

### 3. Agent Roles and Responsibilities

| Agent / service | Main job | Inputs | Outputs |
| --- | --- | --- | --- |
| Ingestion + Transcription Agent | Accepts uploaded MP4s, sends them to Deepgram, writes diarized utterances | Meeting file, meeting metadata | `meetings`, `meeting_utterances`, raw transcript |
| Speaker Naming Agent | Maps speaker numbers to employees, departments, or unresolved people | Utterances, employee roster, departments | `meeting_speaker_identities` |
| Verifier Agent | Audits naming decisions without changing them | Speaker assignments, evidence, grouped turns | review warnings and verifier flags |
| Meeting Insights Agent | Builds grouped speaker blocks, summary, action items, deadlines, proof | Utterances, speaker identities, meeting metadata | `meeting_summaries`, `meeting_action_items` |
| Owner / Project Agent | Resolves best-fit owners, groups action items into projects, builds graph payloads | Action items, historical context, employee hierarchy | `action_item_projects`, graph payloads |
| Notification Agent | Emits deadline reminders and completion notifications | Action items, completion events, hierarchy, report-to data | `notifications` |
| Admin Chat Agent | Global retrieval + Q&A + safe mutation previews | All meetings, items, projects, proofs | chat answers, `chat_pending_actions` |
| Employee Chat Agent | Scoped retrieval + subordinate visibility + completion review flow | Employee scope, subordinate scope, proofs | chat answers, verification questions, `chat_pending_actions` |

### 4. Communication Model

The services communicate in three ways:

1. **Synchronous service chaining**
   - Uploading a meeting starts transcription.
   - Successful transcription invokes speaker naming.
   - Successful speaker naming triggers meeting insights refresh.
   - Meeting insights rebuild projects and graph data.

2. **Database-mediated state passing**
   - PostgreSQL is the shared memory layer.
   - Each agent writes durable outputs that downstream agents consume.
   - This keeps the pipeline restart-safe and makes every output auditable.

3. **Scheduled and event-driven side effects**
   - The notification agent runs every minute for deadline reminders.
   - Completion notifications are event-driven when action items move from incomplete to complete.
   - Chat confirmations call the same update services used by the admin review UI, then trigger downstream refreshes.

### 5. Tool Integrations

#### External tools

- **Deepgram**
  - Used for speech-to-text, diarization, and utterance-level timing.
  - The system stores raw utterances, confidence, speaker number, and word JSON for later proof.

- **Configurable LLM provider layer**
  - Used for speaker-name extraction, long-range speaker reasoning, verification, meeting summaries, action-item extraction, owner-fit decisions, and chatbot responses.
  - The backend supports multiple providers behind the same structured-output contract so deployment can swap providers without rewriting agent logic.

#### Internal tools

- **PostgreSQL**
  - Source of truth for employees, hierarchy, meetings, speakers, action items, projects, chat threads, pending actions, and notifications.

- **React Flow**
  - Used on the frontend to render global and meeting-specific graphs of speakers, action items, doers, and projects.

### 6. Error-Handling and Recovery Logic

The system is designed around recoverable stages, explicit flags, and human review.

#### Pipeline state and retries

- Meetings track:
  - `status`
  - `speaker_naming_status`
  - `insights_status`
  - paired error fields for each stage
- This makes failures visible in the UI and allows targeted retries without re-uploading the file.
- Admins can rerun speaker resolution and downstream insights for a single meeting.

#### Structured-output safety

- LLM calls are wrapped in timeouts and JSON/schema parsing.
- Speaker naming uses local evidence and long-range evidence as separate stages so one weak stage does not overwrite the other.
- The verifier agent is advisory only: it adds warnings and review flags but does not silently mutate assignments.

#### Human-in-the-loop review

- Speaker identities and action items carry:
  - confidence
  - reasons
  - proof
  - review flags
- Admin overrides are first-class and preserved.
- When a speaker or action item is changed manually, the dependent project and graph views are recomputed so stale downstream state does not linger.

#### Safe mutations

- Chatbots never directly mutate action items on first pass.
- They create **preview actions** in `chat_pending_actions`.
- A human must confirm or cancel.
- Employee completion is chat-first so the system can store how the owner said the work was completed before marking it done.

#### Notification safety

- Deadline reminders are deduplicated per recipient, action item, and reminder window.
- Completion notifications only fire on a real state transition from incomplete to complete.
- If report-to is missing, routing falls back to the highest relevant department leader and the admin.

### 7. Why This Architecture Works

This design balances automation with control:

- durable storage instead of opaque agent memory
- strong proof trails instead of unsupported guesses
- scoped employee access instead of global visibility
- preview-before-confirm for any write path
- recomputation after human override so the workspace stays consistent

The result is a system that can automate the expensive parts of operational follow-through without losing trust, auditability, or recoverability.

---

## Impact Model

### 1. Modeling Assumptions

To keep the math concrete, assume a mid-sized engineering/product organization using the platform for operating reviews, staff meetings, project syncs, and escalation follow-up.

#### Baseline assumptions

- 120 employees
- 18 managers / directors / leads
- 30 action-bearing meetings per month
- 8 extracted action items per meeting on average
- 240 action items per month
- blended loaded labor rate: **$75/hour**
- average missed-deadline cleanup cost: **45 minutes** of combined manager + contributor time
- one customer/security/compliance-sensitive miss avoided per quarter is worth **$12,000** in prevented credits, concessions, or delayed revenue

### 2. Time Saved

#### A. Meeting review and note consolidation

Before the platform:

- 35 min to review the recording/transcript
- 20 min to identify owners, deadlines, and follow-ups
- total: **55 min/meeting**

With the platform:

- 15 min to review extracted summary, speakers, and flagged items

Savings:

- **40 min/meeting**
- `30 meetings/month x 40 min = 1,200 min = 20 hours/month`

#### B. Action-item status chasing

Before the platform:

- managers/admins spend about **6 min per action item** chasing status, clarifying owner, or finding the source proof

With the platform:

- the action item, owner, proof, project context, and chatbot status lookup reduce this to **2 min**

Savings:

- **4 min/item**
- `240 items/month x 4 min = 960 min = 16 hours/month`

#### C. Self-serve status questions via chat

Assume:

- 300 status/look-up questions per month across admin + employee usage
- manual lookup would take 5 min
- chatbot answer with linked proof takes 1 min to review

Savings:

- **4 min/question**
- `300 x 4 min = 1,200 min = 20 hours/month`

#### D. Fewer missed-deadline rescues

Assume:

- reminder notifications and clearer ownership reduce late items by **16 per month**
- each avoided rescue saves **45 min**

Savings:

- `16 x 45 min = 720 min = 12 hours/month`

#### Total monthly time saved

- Meeting review: **20.0 h**
- Status chasing: **16.0 h**
- Self-serve Q&A: **20.0 h**
- Fewer rescues: **12.0 h**

**Total = 68.0 hours/month**

### 3. Cost Reduced

Using the $75/hour loaded rate:

- `68.0 hours/month x $75 = $5,100/month`
- `~$61,200/year`

This is the direct labor-efficiency model only. It does **not** include softer gains like better onboarding, fewer duplicate conversations, or higher manager span-of-control.

### 4. Revenue Recovered / Risk Avoided

This platform also reduces missed follow-through on customer-facing, compliance, and operational items.

Assumption:

- avoiding **1 meaningful miss per quarter**
- average recovered value per avoided miss = **$12,000**
  - example forms: support credits avoided, renewal concession avoided, faster escalation closure, or faster release unblock

Modeled recovered value:

- `4 quarters/year x $12,000 = $48,000/year`

This is intentionally conservative. In security/compliance-heavy environments, a single avoided miss can easily be worth more than that.

### 5. Summary of Quantified Impact

| Category | Monthly impact | Annual impact |
| --- | ---: | ---: |
| Labor time saved | 68.0 hours | 816 hours |
| Direct cost reduced | $5,100 | $61,200 |
| Revenue / risk recovered | — | $48,000 |
| Total modeled business impact | — | **$109,200/year** |

### 6. Sensitivity Check

If the organization is smaller or meeting volume is lower, the model still holds directionally.

- At half the meeting volume, direct labor savings still remain around **$30K/year**
- At the current modeled volume, even a few hundred dollars per month of transcription/LLM spend leaves the system strongly ROI-positive

### 7. Executive Readout

Back-of-envelope conclusion:

- the platform is best understood as an **operating leverage** system, not just a transcription tool
- it saves manager/admin time every week
- it improves closure rates on action items
- it creates an auditable proof chain for who said what, who owns what, and whether it was done
- even with conservative assumptions, the business case lands around **$100K/year of value** for a mid-sized org

