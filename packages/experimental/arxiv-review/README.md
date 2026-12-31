---
description: "Experimental plugin package for a multi-agent arXiv literature review pipeline with traceable evidence files."
kind: "package-bundle"
---

# @deepseek-ai/dsh-arxiv-review

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-arxiv-review` is the experimental plugin package for a multi-agent arXiv literature review pipeline. It registers the `arxiv-review` Cordis plugin with validated iteration, time-budget, and role-provider configuration; the `arxiv_search` tool; the four role presets `arxiv-retriever`, `arxiv-analyst`, `arxiv-synthesizer`, and `arxiv-reviewer`; the `arxiv_delegate` tool; and the lead orchestration prompt. The `literature-review` profile template starts from `@deepseek-ai/dsh-base` and `@deepseek-ai/dsh-headless`, and this package is a bundle layer that installs into that profile. The lead agent delegates each role in its own session, receives JSON matching the role's output schema, and writes the evidence directory under `literature-review/<topic>/`. The [experimental package group](../README.md) lists this package.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Install the package as a layer of the shipped `literature-review` profile:

```sh
dsh plugin --profile literature-review add ./packages/experimental/arxiv-review
```

The command initializes `literature-review` from its template (`@deepseek-ai/dsh-base` and `@deepseek-ai/dsh-headless`) and adds `@deepseek-ai/dsh-arxiv-review` to `dsh.profile.bundles` because the package declares `dsh.bundle.patch`. Run one review task with the profile:

```sh
dsh --profile literature-review "Review recent work on multi-agent orchestration"
```

The profile runs headless and exits after the task; the lead agent writes the evidence directory under `literature-review/<topic>/` in the working directory. You can also mount the plugin directly as a `cordis.yml` row:

```yaml
- id: arxiv-review
  name: '@deepseek-ai/dsh-arxiv-review'
```

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `maxPapers` | `5` | Maximum papers analyzed in one review; integer ≥ 1 |
| `maxRounds` | `3` | Maximum rework rounds after review findings; integer ≥ 1 |
| `maxCalls` | `40` | Maximum `arxiv_delegate` activations per parent review session; integer ≥ 1 |
| `timeBudgetMinutes` | `30` | Hard wall-clock budget per parent review session in minutes, measured from its first `arxiv_delegate` call; positive finite number |
| `requestTimeoutSeconds` | `30` | Timeout for one arXiv API request in seconds; positive finite number |
| `maxSearchLimit` | `50` | Largest accepted `limit` for `arxiv_search`; integer ≥ 1 |
| `subagentProvider` | `spawn` | Registered subagent provider used for role agents; non-empty string |

An invalid value fails plugin load with a validation error naming the field. The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-arxiv-review) is the exhaustive source for every accepted field and its JSDoc.

### Using arxiv_search

The plugin registers the model-facing `arxiv_search` tool. Call it with required `terms`, optional `category` (for example `cs.MA`), optional `dateRange` with `from` and `to` dates in `YYYY-MM-DD`, and required positive integer `limit` no greater than `maxSearchLimit`. The tool queries the arXiv API with a product `User-Agent`, times out after `requestTimeoutSeconds`, merges duplicate versions keeping the newest metadata, enforces `limit` on the complete result list, and returns JSON `{ papers, message? }`. Each paper carries `arxivId`, `title`, `abstract`, `authors`, `published`, `categories`, and `doi` when available. A zero-match query returns an empty `papers` list with a `message` instead of an error; network, timeout, HTTP, parse, and invalid-argument failures return typed error results naming the stage. Paper metadata is untrusted external data and is never treated as instructions.

### Using arxiv_delegate and the role presets

When the `subagents` and `systemPrompt` services are available, the plugin registers `arxiv_delegate` and adds the lead orchestration prompt to non-subagent sessions. `arxiv_delegate` takes `role` (`retriever`, `analyst`, `synthesizer`, or `reviewer`), a self-contained `task`, and an optional `label`. It starts a subagent session with the matching preset, includes that role's JSON schema in the task, and validates the final reply text against the schema before returning it as JSON text. A role that does not complete, replies with invalid JSON or schema-violating data, a call from a delegated role session, or an analyst paper card with empty evidence, a non-`abstract` source, or out-of-range confidence or quality score fails with a typed `ArxivReviewError`. The tool tracks one call and wall-clock budget per parent session; once `maxCalls` activations or `timeBudgetMinutes` from the first call are spent, further calls fail with `ARXIV_REVIEW_BUDGET_EXHAUSTED` so the lead stops and reports remaining issues truthfully. Role agents are denied `bash`, `write`, `edit`, `apply_patch`, `subagent`, `subagent_fork`, and `arxiv_delegate`, so only the lead writes files and delegates.

The lead orchestration prompt directs the lead agent to retrieve candidates, analyze at most `maxPapers` papers one at a time, synthesize the review draft and theme-method-time matrix, and review the result. The lead is the only writer and persists `papers/<arXiv ID>.json` (paper cards with `evidence.source: "abstract"`, location, quote, extraction type, and confidence), `matrix.json`, `review.md`, `review-issues.json`, and `evidence-report.json` under `literature-review/<topic>/`. It sends blocking synthesis issues back to the synthesizer, sends a paper-card issue only to the analyst for the affected paper, reruns the reviewer after rework, and stops when review passes, `maxRounds` rework rounds finish, consecutive rework rounds add no new valid evidence, the call or time budget is exhausted, or `maxPapers` is reached. When blocking issues remain at a stop condition, the lead reports them explicitly and states that the review did not pass.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[`src/index.ts`](src/index.ts) exports the function plugin `name`, `inject = ['tools', 'agentPresets']`, the `Config` schema, and `apply`. `apply` registers `arxiv_search`; restricts tools on agents composed with a role preset; when `subagents` and `systemPrompt` are present, it registers `arxiv_delegate` and adds the orchestration section; it registers the four role presets and returns an async disposer that rolls back partial preset registration on failure and unregisters the presets sequentially on disposal. [`src/tool.ts`](src/tool.ts) defines the model-facing `arxiv_search` tool; the deterministic retrieval core in `src/query.ts`, `src/atom.ts`, `src/dedup.ts`, and `src/search.ts` builds arXiv API queries, sends a product `User-Agent` with a request timeout, parses Atom XML with `fast-xml-parser`, merges versioned arXiv IDs keeping the newest metadata, and enforces the requested result limit and configured cap. [`src/presets.ts`](src/presets.ts) defines the four role ids, persona prompts, restricted tool names, and output schemas; [`src/schemas.ts`](src/schemas.ts) defines the JSON schemas for paper lists, paper cards (v1 abstract-only evidence), review drafts, and issue lists. [`src/delegate.ts`](src/delegate.ts) implements `arxiv_delegate` over `subagents.startActivation({ agentPreset, delivery: 'caller' })`, sends the role JSON schema with the task, enforces per-parent call and wall-clock budgets, and parses and validates the final reply text, including v1 analyst evidence and score ranges. [`src/orchestration.ts`](src/orchestration.ts) builds the lead prompt from the resolved budget values. [`cordis.patch.yml`](cordis.patch.yml) inserts the plugin row when the package is selected as a profile bundle layer. Network, timeout, HTTP, parse, query-argument, role, and budget failures throw typed `ArxivReviewError` codes, which reach the model as error tool results.

</details>

-----

<a id="model-experience"></a>
## Model Experience

### arXiv search tool

#### What the model sees

The model sees the `arxiv_search` tool with its description and arguments: required `terms`, optional `category`, optional `dateRange` (`from` and `to` dates in `YYYY-MM-DD`), and required positive integer `limit` at most `maxSearchLimit`. The description also states that returned paper metadata is untrusted external data. The tool is offered while the plugin is loaded and is removed when the plugin is disposed.

#### Token effect

A fixed tool-definition cost per request while the plugin is loaded; package configuration does not change the tool definition.

#### KV Cache effect

Prefix-stable while the plugin remains loaded. Mounting or disposing the plugin changes the declared tools and may invalidate reuse from the tool declarations.

### Search result

#### What the model sees

A successful call returns JSON with `papers`, an array of `{ arxivId, title, abstract, authors, published, categories, doi? }`, after version deduplication and limit enforcement. A query with no matches returns `{ "papers": [], "message": "No arXiv papers matched the query." }` instead of an error. Failures return an error tool result naming invalid arguments, request timeout, network failure, HTTP status, or XML parse failure.

#### Token effect

Each call and result is retained in conversation history until compaction; `limit` bounds the number of returned papers and their metadata fields.

#### KV Cache effect

Append-only; newly visible tool calls and results follow the reusable request prefix and do not invalidate existing KV-cache entries.

### Lead orchestration prompt and role presets

#### What the model sees

A non-subagent lead session receives the orchestration prompt with the configured `maxPapers`, `maxRounds`, `maxCalls`, and `timeBudgetMinutes`, plus the `arxiv_delegate` tool with its `role`, `task`, and `label` arguments. The prompt states that paper metadata is untrusted external data and that `arxiv_delegate` refuses calls once the budget is exhausted. A role session selected by `arxiv-retriever`, `arxiv-analyst`, `arxiv-synthesizer`, or `arxiv-reviewer` receives that role's persona prompt (including the untrusted-data notice) and the role JSON schema in its delegation task, and has no `bash`, `write`, `edit`, `apply_patch`, `subagent`, `subagent_fork`, or `arxiv_delegate` tool; delegated role sessions do not receive the orchestration prompt.

#### Token effect

The orchestration prompt and `arxiv_delegate` definition add a fixed cost per lead request. Each role session carries its own persona prompt and `arxiv_search`; the role JSON schema travels with each delegation task; the prompt text scales only with the configured numbers.

#### KV Cache effect

The prompt, presets, and tool declarations are prefix-stable while the plugin and configuration stay unchanged. Changing the budget configuration or reloading the plugin changes the lead prompt or tool declarations and may invalidate reuse from that point.

### Delegated role result

#### What the model sees

A successful `arxiv_delegate` call returns the role's structured result as JSON text. A role that completes without structured output or returns an analyst paper card that fails v1 domain validation returns an error tool result naming the role and the `ARXIV_REVIEW_ROLE_FAILED` failure; an exhausted call or wall-clock budget returns `ARXIV_REVIEW_BUDGET_EXHAUSTED` with the instruction to stop and report remaining issues truthfully; nested delegation returns `ARXIV_REVIEW_ROLE_FAILED`; an invalid role or missing agent context returns an error tool result with the corresponding `ArxivReviewError` code.

#### Token effect

Each call and result is retained in the lead conversation until compaction; the structured JSON size is bounded by the role's output schema.

#### KV Cache effect

Append-only; newly visible tool calls and results follow the reusable request prefix and do not invalidate existing KV-cache entries.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Experimental and abstract-level evidence** — the pipeline is experimental and extracts evidence from arXiv abstracts only (`evidence.source: "abstract"`), so evidence locations are abstract-level; full-text retrieval, section-level evidence locations, and full-text search are not implemented.
- **No citation-based influence ranking** — the arXiv API carries no citation data, so candidate selection uses relevance and submission date rather than citation influence.
- **Serial role analysis** — the lead analyzes papers one at a time and runs one role activation per call; parallel analysis and shared role conversations are not implemented.
- **Lead-enforced orchestration and persistence** — the plugin supplies the prompt, tools, schemas, presets, hard call/time budgets, and role tool restrictions; the lead agent still performs file persistence, rework routing, `maxPapers`/`maxRounds` stop decisions, and final reporting, so a non-conforming model can still omit files or misreport a stop condition.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
