---
description: "The /token-usage command printing cross-session daily token usage from the tokenUsageDaily rollup."
kind: "package-reference"
---

# @deepseek-ai/dsh-command-token-usage

English | [中文](README.zh.md)

## Summary

Use `/token-usage [days]` to print day-grouped token usage across every session as an aligned table: input, cache read, cache write, output, and total per day, zero-filled to the window. The handler reads `ctx.tokenUsageDaily.recent(days)`, runs without a model turn, and its output never enters a model request. Configuration: `days` (default 7) for the argument-less window; the day argument accepts 1 to 366.

## Table of Contents

- [Use this package](#use-this-package)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin wherever the `commands` runtime and the daily-usage rollup are composed. `/token-usage` prints the last `days` days ending today in the rollup's serving timezone; `/token-usage 30` widens the window. Counting semantics, live cadence, backfill, and the timezone come from `@deepseek-ai/dsh-token-usage-daily`.

<a id="model-experience"></a>
## Model Experience

### Human `/token-usage` readout

#### What the model sees

Nothing. The handler runs without a model turn; the registry pairs `command/run` and `command/done` log-only events around it, and the table text is a human-facing command result that never enters a model request.

#### Token effect

Zero direct token effect. Reading the rollup and rendering the table add no model tokens, in the issuing turn or any later one.

#### KV Cache effect

Independent of the model request path. The command appends log-only records, leaving an already-reusable request prefix untouched.

## Known Limitations and Deferred Work

- The table shows whole days only, with no per-session breakdown or chart; richer presentation belongs to the client statistics view.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
