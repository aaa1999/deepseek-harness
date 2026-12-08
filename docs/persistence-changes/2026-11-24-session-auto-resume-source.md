---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-11-24-session-auto-resume-source

English | [中文](2026-11-24-session-auto-resume-source.zh.md)

## Summary

Adds the `session-auto-resume` message source kind, which the optional Session auto-resume bundle writes on the continuation `user/message` it sends to a Session a Host restart interrupted.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-11-24-session-auto-resume-source
baseline: false
changes:
  - root: "event:agent/inbox/spliced"
    previous: "2026-11-14-amend-source"
    after: "b35b3c074ab421102b35cf27d693ec5e48222747c68d739e88ff041b2fa2eecb"
    decision: same-version
  - root: "event:developer/message"
    previous: "2026-11-14-amend-source"
    after: "16669a0710759acfcf86224b1bd8eeee659af6b7cc10e09a0604891e6afb05d1"
    decision: same-version
  - root: "event:session/title-llm-request"
    previous: "2026-11-14-amend-source"
    after: "cbf46ce4a5556668c8e52c9f5181a024512b5ab1f03efcf987c6fbc87bc75a80"
    decision: same-version
  - root: "event:user/message"
    previous: "2026-11-14-amend-source"
    after: "07d1f9784a8f6f679827e1ce67f22ed58ac5ef7d42eb0478fe27f84d891c7b15"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

Existing records remain valid; no existing variant changes. MessageSource is merge-extensible and every reader falls through an unknown kind: model request reconstruction keeps the message as user input, and the Web Chat shows it as a generic Turn-trigger row titled “Execution requested”. An older reader therefore interprets a newer log safely, and a newer reader reads every older log unchanged.

<a id="verification"></a>

<a id="verification"></a>
## Verification

pnpm exec vitest run packages/experimental/session-auto-resume: the Loader composition test resumes an interrupted Session through the production agent loop, and the model request carries the continuation message with source kind session-auto-resume.

<a id="dev-note"></a>

<a id="dev-note"></a>
## Dev Note

None.
