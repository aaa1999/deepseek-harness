---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-11-24-session-auto-resume-source

[English](2026-11-24-session-auto-resume-source.md) | 中文

## 概述

新增 `session-auto-resume` 消息来源类型，可选的会话续跑 bundle 在向被 Host 重启中断的会话发送继续 `user/message` 时写入它。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

已有记录仍然有效，现有变体均未改变。MessageSource 可通过声明合并扩展，所有读取方都会对未知类型走默认分支：模型请求重建把该消息作为用户输入保留，Web 对话界面把它显示为标题为“收到执行请求”的通用回合触发行。因此旧读取方可以安全解读新日志，新读取方读取旧日志的方式不变。

<a id="verification"></a>

<a id="verification"></a>
## 验证

pnpm exec vitest run packages/experimental/session-auto-resume：Loader 组合测试通过生产 agent loop 恢复被中断的会话，模型请求携带来源类型为 session-auto-resume 的继续消息。

<a id="dev-note"></a>

<a id="dev-note"></a>
## 开发备注

无。
