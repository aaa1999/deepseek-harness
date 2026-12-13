---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-13-amend-source-merge

English | [中文](2026-12-13-amend-source-merge.zh.md)

## Summary

Adds the 'amend' user-message source kind after the latest-reminder and rewind source variants: a revision of an earlier sent message that lands as a user/message surface replacement.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-13-amend-source-merge
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-25-latest-reminder-source"
    after: "0a519fda4cf8b309ecd8c83dba872b59f4c2d2b37eda5a52aee315ab8e8ac0fa"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "58c229a4f0fe3719a4531f036413e5a127bb91b96fcfd13a4033f74927d9fba3"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-25-latest-reminder-source"
    after: "7d237edf2c9f64c2fdf593e00e4a62dfbaea596b4db776f52baecb1509590545"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-25-latest-reminder-source"
    after: "06c688acbaef965ef4b2fbcbcfd90ab28025453c51868079a5b34b244ce7adfe"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Older readers meet the new kind only inside a replacement user/message whose surfaceOp already declares a replace range; readers that do not understand the source kind still fold the surface replacement by its envelope, and any reader that refuses unknown source shapes refuses only that revision turn, never earlier records. Existing records never carry the kind, so both reader directions are safe without a version bump: an old writer's logs stay exactly as before, and a new writer's amend events are ignorable-by-envelope or refused loudly at the single event.

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/core/agent-loop/tests/amend.spec.ts: passed. pnpm exec vitest run packages/api/session-controller/tests/commands-amend.host.spec.ts packages/client/ui-chat/tests/conversation-node-definitions.client.spec.ts: 122 tests passed.

<a id="dev-note"></a>
## Dev Note

None.
