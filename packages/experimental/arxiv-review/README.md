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
| `timeBudgetMinutes` | `30` | Wall-clock budget for one review in minutes; positive finite number |
| `subagentProvider` | `spawn` | Registered subagent provider used for role agents; non-empty string |

An invalid value fails plugin load with a validation error naming the field. The generated [configuration catalog](../../../docs/config-catalog.md#deepseek-aidsh-arxiv-review) is the exhaustive source for every accepted field and its JSDoc.

### Using arxiv_search

The plugin registers the model-facing `arxiv_search` tool. Call it with required `terms`, optional `category` (for example `cs.MA`), optional `dateRange` with `from` and `to` dates in `YYYY-MM-DD`, and required positive integer `limit`. The tool queries the arXiv API, merges duplicate versions keeping the newest metadata, enforces `limit` on the complete result list, and returns JSON `{ papers, message? }`. Each paper carries `arxivId`, `title`, `abstract`, `authors`, `published`, `categories`, and `doi` when available. A zero-match query returns an empty `papers` list with a `message` instead of an error; network, HTTP, parse, and invalid-argument failures return typed error results naming the stage.

### Using arxiv_delegate and the role presets

When the `subagents` and `systemPrompt` services are available, the plugin registers `arxiv_delegate` and adds the lead orchestration prompt to non-subagent sessions. `arxiv_delegate` takes `role` (`retriever`, `analyst`, `synthesizer`, or `reviewer`), a self-contained `task`, and an optional `label`. It starts a subagent session with the matching preset, enforces that role's JSON schema through `structured_output`, and returns the structured result as JSON text. A role that finishes without structured output, or a call from a delegated role session, fails with a typed `ArxivReviewError`.

The lead orchestration prompt directs the lead agent to retrieve candidates, analyze at most `maxPapers` papers one at a time, synthesize the review draft and theme-method-time matrix, and review the result. The lead is the only writer and persists `papers/<arXiv ID>.json` (paper cards with `evidence.source`, location, quote, extraction type, and confidence), `matrix.json`, `review.md`, `review-issues.json`, and `evidence-report.json` under `literature-review/<topic>/`. It sends blocking synthesis issues back to the synthesizer, sends a paper-card issue only to the analyst for the affected paper, reruns the reviewer after rework, and stops when review passes, `maxRounds` rework rounds finish, evidence saturates, the time budget is exhausted, or `maxPapers` is reached. When blocking issues remain at a stop condition, the lead reports them explicitly and states that the review did not pass.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[`src/index.ts`](src/index.ts) exports the function plugin `name`, `inject = ['tools', 'agentPresets']`, the `Config` schema, and `apply`. `apply` registers `arxiv_search`; when `subagents` and `systemPrompt` are present, it registers `arxiv_delegate` and adds the orchestration section; it registers the four role presets and returns an async disposer that rolls back partial preset registration on failure and unregisters the presets on disposal. [`src/tool.ts`](src/tool.ts) defines the model-facing `arxiv_search` tool; the deterministic retrieval core in `src/query.ts`, `src/atom.ts`, `src/dedup.ts`, and `src/search.ts` builds arXiv API queries, parses Atom XML with `fast-xml-parser`, merges versioned arXiv IDs keeping the newest metadata, and enforces the requested result limit. [`src/presets.ts`](src/presets.ts) defines the four role ids, persona prompts, and output schemas; [`src/schemas.ts`](src/schemas.ts) defines the JSON schemas for paper lists, paper cards, review drafts, and issue lists. [`src/delegate.ts`](src/delegate.ts) implements `arxiv_delegate` over `subagents.startActivation({ agentPreset, outputSchema, delivery: 'caller' })` and validates the completed structured result. [`src/orchestration.ts`](src/orchestration.ts) builds the lead prompt from the resolved budget values. [`cordis.patch.yml`](cordis.patch.yml) inserts the plugin row when the package is selected as a profile bundle layer. Network, HTTP, parse, query-argument, and role failures throw typed `ArxivReviewError` codes, which reach the model as error tool results.

</details>

-----

<a id="model-experience"></a>
## Model Experience

### arXiv search tool

#### What the model sees

The model sees the `arxiv_search` tool with its description and arguments: required `terms`, optional `category`, optional `dateRange` (`from` and `to` dates in `YYYY-MM-DD`), and required positive integer `limit`. The tool is offered while the plugin is loaded and is removed when the plugin is disposed.

#### Token effect

A fixed tool-definition cost per request while the plugin is loaded; package configuration does not change the tool definition.

#### KV Cache effect

Prefix-stable while the plugin remains loaded. Mounting or disposing the plugin changes the declared tools and may invalidate reuse from the tool declarations.

### Search result

#### What the model sees

A successful call returns JSON with `papers`, an array of `{ arxivId, title, abstract, authors, published, categories, doi? }`, after version deduplication and limit enforcement. A query with no matches returns `{ "papers": [], "message": "No arXiv papers matched the query." }` instead of an error. Failures return an error tool result naming invalid arguments, network failure, HTTP status, or XML parse failure.

#### Token effect

Each call and result is retained in conversation history until compaction; `limit` bounds the number of returned papers and their metadata fields.

#### KV Cache effect

Append-only; newly visible tool calls and results follow the reusable request prefix and do not invalidate existing KV-cache entries.

### Lead orchestration prompt and role presets

#### What the model sees

A non-subagent lead session receives the orchestration prompt with the configured `maxPapers`, `maxRounds`, and `timeBudgetMinutes`, plus the `arxiv_delegate` tool with its `role`, `task`, and `label` arguments. A role session selected by `arxiv-retriever`, `arxiv-analyst`, `arxiv-synthesizer`, or `arxiv-reviewer` receives that role's persona prompt and the `structured_output` tool for its output schema; delegated role sessions do not receive the orchestration prompt.

#### Token effect

The orchestration prompt and `arxiv_delegate` definition add a fixed cost per lead request. Each role session carries its own persona prompt, the standard tool set, and the role's `structured_output` schema; the prompt text scales only with the configured numbers.

#### KV Cache effect

The prompt, presets, and tool declarations are prefix-stable while the plugin and configuration stay unchanged. Changing the budget configuration or reloading the plugin changes the lead prompt or tool declarations and may invalidate reuse from that point.

### Delegated role result

#### What the model sees

A successful `arxiv_delegate` call returns the role's structured result as JSON text. A role that completes without structured output returns an error tool result naming the role and the `ARXIV_REVIEW_ROLE_FAILED` failure; an invalid role, nested delegation, or missing agent context returns an error tool result with the corresponding `ArxivReviewError` code.

#### Token effect

Each call and result is retained in the lead conversation until compaction; the structured JSON size is bounded by the role's output schema.

#### KV Cache effect

Append-only; newly visible tool calls and results follow the reusable request prefix and do not invalidate existing KV-cache entries.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Experimental and abstract-level evidence** — the pipeline is experimental and extracts evidence from arXiv abstracts only (`evidence.source: "abstract"`), so evidence locations are abstract-level; full-text retrieval, section-level evidence locations, and full-text search are not implemented.
- **No citation-based influence ranking** — the arXiv API carries no citation data, so candidate selection uses relevance and submission date rather than citation influence.
- **Serial role analysis** — the lead analyzes papers one at a time and runs one role activation per call; parallel analysis and shared role conversations are not implemented.
- **Lead-enforced persistence and limits** — the plugin supplies the prompt, tools, schemas, and presets; the lead agent performs file persistence, rework routing, budget checks, and stop-condition reporting, so a non-conforming model can still omit files or misreport a stop condition.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
