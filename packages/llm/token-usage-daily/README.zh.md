---
description: "跨会话按天汇总 Token 用量：以每小时分桶的会话快照为基础，为 /token-usage 命令与统计视图提供数据。"
kind: "package-reference"
---

# @deepseek-ai/dsh-token-usage-daily

[English](README.md) | 中文

## 概述

通过 `ctx.tokenUsageDaily` 读取跨全部会话、按天分组的 Token 用量。`tokenUsageDaily` projection 沿用 token-meter 的供应商上报用量与重试替换语义，但把每次结算计入事件所在 UTC 小时桶；汇总服务把每个会话的整行快照写入存储域，读取时按配置时区把小时聚合为天。本包不产生模型可见内容，也不介入循环决策。

## 目录

- [使用本包](#use-this-package)
- [实现要点](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="使用本包"></a>
## 使用本包

<a id="use-this-package"></a>

当产品界面需要"每天用了多少 token"的全局视角而非单会话累计时挂载本插件。`ctx.tokenUsageDaily.recent(days)` 返回服务时区与截至今天、零填充的 `days` 行日用量；`tokenUsageDaily` Remote 命名空间向客户端流式推送配置的 `historyDays` 窗口。配置项：`timezone`（IANA 名称，缺省取主机本地时区）、`historyDays`（默认 30）、实时落盘节奏 `writeEveryEvents`（默认 25）与 `writeIntervalMs`（默认 30000）、以及启动回填开关 `backfill`（默认 true，折叠汇总尚未统计过的存量会话）。

<a id="实现要点"></a>
## 实现要点

<a id="understand-the-implementation"></a>

projection 状态是"每个有用量的小时一组桶 + 记录所属小时的重试替换槽"，跨小时边界的替换从上报它的那个小时扣减。小时键为 UTC 索引——状态不含展示时区，checkpoint 在任意读取端分组下都有效，`timezone` 变化只是纯读取端变化。活跃会话按配置节奏与结束时机整行 upsert（入队时读取 projection 快照），整行替换使重放与重复投递不可能重复计数。启动回填经 `ctx.sessionQuery.readSession` 用同一纯折叠处理存量日志，已存在的行直接跳过，单会话失败以警告收敛。

<a id="model-experience"></a>
## 模型体验

<a id="model-experience"></a>

### 每日用量汇总

#### What the model sees

无。汇总只读取 agent loop 已记录在 `assistant/message` 与 `assistant/attempt` 事件上的用量，不写任何会话事件、提示词段落或工具。`tokenUsageDaily` Remote 只服务浏览器；其日用量表格从不进入模型请求。

#### Token effect

零直接 token 影响。折叠日志与提供视图不消耗任何模型 token，也没有消费方因此发起模型调用。

#### KV Cache effect

与模型请求路径无关。读取存量日志与写入汇总域不会触碰任何会话的请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 统计口径与 token-meter 的结算语义一致：被重试的步骤只计入最终生效尝试的用量，不是把每次尝试累加的计费口径。
- 已存行的数据不清理；读取窗口（`historyDays`，`recent` 至多 366 天）只限制展示范围。
- 回填会一次性扫描所有未知存量会话；加载失败的会话保持未统计，直到它再次活跃或下次启动重试。

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
