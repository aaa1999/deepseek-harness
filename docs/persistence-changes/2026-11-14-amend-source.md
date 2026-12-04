---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-14-amend-source

English | [中文](2026-11-14-amend-source.zh.md)

## Summary

Adds the 'amend' user-message source kind: a revision of an earlier sent message that lands as a user/message surface replacement.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-14-amend-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-24-todo-reminder-source"
    after: "0c10e18e0a27c2c2df1a80c09871b4e1d3b6e3b854278c0e6003a612cd623ee2"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "a7a7286fc4c0fd6f6055af9962039c826ccb6af2344e24b026a108b3032b1371"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-24-todo-reminder-source"
    after: "9948b2b9ea0aba497519f19be0f9c6e08b8b8a276a7b61702601a15d13ee9d21"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-24-todo-reminder-source"
    after: "6c532e7f929b70c3437095d41e89c3c87a99f169b49270aaa97074b9bdc030cf"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Older readers meet the new kind only inside a replacement user/message whose surfaceOp already declares a replace range; readers that do not understand the source kind still fold the surface replacement by its envelope, and any reader that refuses unknown source shapes refuses only that revision turn, never earlier records. Existing records never carry the kind, so both reader directions are safe without a version bump: an old writer's logs stay exactly as before, and a new writer's amend events are ignorable-by-envelope or refused loudly at the single event.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/core/agent-loop/tests/amend.spec.ts packages/api/session-controller/tests/commands-amend.host.spec.ts packages/client/ui-chat/tests/conversation-node-definitions.client.spec.ts: 17 amend tests passed beside the unchanged suites.

<a id="dev-note"></a>
## Dev Note

None.
