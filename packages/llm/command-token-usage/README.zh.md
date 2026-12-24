---
description: "/token-usage 命令：读取 tokenUsageDaily 汇总，打印跨会话的每日 Token 用量。"
kind: "package-reference"
---

# @deepseek-ai/dsh-command-token-usage

[English](README.md) | 中文

## 概述

通过 `/token-usage [days]` 以对齐表格打印跨全部会话、按天分组的 Token 用量：每天一行的输入、缓存读、缓存写、输出与合计，窗口内零填充。处理函数读取 `ctx.tokenUsageDaily.recent(days)`，不触发模型回合，输出也从不进入模型请求。配置项：`days`（默认 7）为无参时的窗口长度；天数参数接受 1 到 366。

## 目录

- [使用本包](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="使用本包"></a>
## 使用本包

<a id="use-this-package"></a>

在已组合 `commands` 运行时与每日用量汇总的地方挂载本插件。`/token-usage` 打印汇总服务时区下截至今天的最近 `days` 天；`/token-usage 30` 扩大窗口。统计口径、实时节奏、回填与时区均来自 `@deepseek-ai/dsh-token-usage-daily`。

<a id="model-experience"></a>
## 模型体验

<a id="model-experience"></a>

### 人类 `/token-usage` 读出

#### What the model sees

无。处理函数不触发模型回合；注册器只在它前后记录 `command/run` 与 `command/done` 这对仅日志事件，表格文本是面向人类的命令结果，从不进入模型请求。

#### Token effect

零直接 token 影响。读取汇总与渲染表格不增加任何模型 token，发起轮次与后续轮次都不受影响。

#### KV Cache effect

与模型请求路径无关。命令只追加仅日志记录，不会触碰已可复用的请求前缀。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- 表格只展示整天数据，不含按会话拆分或图表；更丰富的呈现属于客户端统计视图。

### 开发备注

<details>
<summary>维护者的工作上下文——点击展开</summary>

无。

</details>
