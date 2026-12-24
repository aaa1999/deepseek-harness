---
description: "Cross-session daily token usage totals served from hour-bucketed per-session snapshots, for the /token-usage command and statistics views."
kind: "package-reference"
---

# @deepseek-ai/dsh-token-usage-daily

English | [中文](README.zh.md)

## Summary

Use `ctx.tokenUsageDaily` to read day-grouped token usage across every session. The `tokenUsageDaily` projection folds the same provider-reported usage and retry-replacement semantics as `token-meter`, but buckets each settlement into the UTC epoch hour of its event; the rollup service upserts one whole row per session into its storage domain and groups hours into days of a configurable timezone on read. The package adds no model-visible content and makes no loop decisions.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

Mount this plugin when a product surface needs "how many tokens per day" across sessions rather than one session's running total. `ctx.tokenUsageDaily.recent(days)` returns the serving timezone plus `days` rows ending today, zero-filled; the `tokenUsageDaily` Remote namespace streams the configured `historyDays` window to clients. Configuration: `timezone` (IANA name, host-local when unset), `historyDays` (default 30), `writeEveryEvents` (default 25) and `writeIntervalMs` (default 30000) for the live upsert cadence, and `backfill` (default true) to fold stored sessions the rollup has never counted at startup.

<a id="understand-the-implementation"></a>
## Understand the implementation

The projection state is one bucket set per epoch hour with usage plus the retry-replacement slot carrying its hour, so a replacement crossing an hour boundary subtracts from the hour that reported it. Hour keys are UTC epoch indexes — the state carries no presentation timezone, so checkpoints stay valid under any day grouping the reader applies and a `timezone` change is a pure read-side change. Live sessions upsert their whole row (projection snapshot at queue time) on the configured cadence and at disposal; whole-row replacement makes replays and re-delivered events unable to double-count. The startup backfill folds stored logs through the same pure fold via `ctx.sessionQuery.readSession`, skipping sessions the domain already rows and containing per-session failures as warnings.

<a id="model-experience"></a>
## Model Experience

### Daily usage rollup

#### What the model sees

Nothing. The rollup reads `assistant/message` and `assistant/attempt` events the agent loop already logged and writes no session event, prompt section, or tool. The `tokenUsageDaily` Remote serves browsers only; its day table never enters a model request.

#### Token effect

Zero direct token effect. Folding the log and serving the view cost no model tokens, and no consumer schedules a model call from them.

#### KV Cache effect

Independent of the model request path. Reading stored logs and writing the rollup domain leave every Session's request prefix untouched.

## Known Limitations and Deferred Work

- Counts follow `token-meter` settlement semantics: a retried step contributes its final attempt's usage, not a billing-style sum of every attempt.
- Stored rows are not pruned; the read window (`historyDays`, at most 366 days via `recent`) bounds only what is served.
- The backfill scans every unknown stored session once; a session that fails to load stays uncounted until it is live again or the next startup retries it.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
