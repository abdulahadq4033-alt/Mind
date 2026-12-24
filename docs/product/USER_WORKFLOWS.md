# User workflows (planned)

## Change the architecture
```mermaid
flowchart LR
  A[Human or agent drafts change] --> B[Impact check]
  B --> C[Proposal stored]
  C --> D{Human decides}
  D -->|approve| E[New revision]
  D -->|reject| F[Recorded, no change]
```

## Implement a task
1. Agent gets the task and its context.
2. Agent implements on a branch and runs tests.
3. Agent reports the result, including deviations.
4. Human reviews and marks the task done.

## Switch agents
The outgoing agent updates [HANDOFF](../../tasks/HANDOFF.md). The incoming agent follows [AGENTS.md](../../AGENTS.md) and confirms branch and working tree match it.
