---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-13-amend-source-merge

[English](2026-12-13-amend-source-merge.md) | 中文

## 概述

在 latest-reminder 与 rewind source 变体之后加入 'amend' 用户消息 source kind：已发送消息的修订版本，作为 user/message surface 替换落盘。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

旧读取者只会在携带 replace surfaceOp 的替换型 user/message 中遇到该 kind；不理解该 source kind 的读取者仍按事件封套折叠 surface 替换，拒绝未知 source 形状的读取者也只拒绝这一条修订事件，不影响更早记录。既有记录不携带该 kind，双向读取均安全，无需提升版本：旧写入者的日志保持原样，新写入者的 amend 事件可按封套忽略或仅在单事件处显式拒绝。

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/core/agent-loop/tests/amend.spec.ts：通过。pnpm exec vitest run packages/api/session-controller/tests/commands-amend.host.spec.ts packages/client/ui-chat/tests/conversation-node-definitions.client.spec.ts：122 个测试通过。

<a id="dev-note"></a>
## 开发备注

无。
