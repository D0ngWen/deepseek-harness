---
description: "Experimental plugin package for a multi-agent arXiv literature review pipeline with traceable evidence files."
kind: "package-reference"
---

# @deepseek-ai/dsh-arxiv-review

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-arxiv-review` is the experimental plugin package for a multi-agent arXiv literature review pipeline. The current package registers the `arxiv-review` Cordis plugin with validated iteration and time-budget configuration and the `arxiv_search` tool; role presets, orchestration prompt, and workspace evidence files arrive in later changes. The [experimental package group](../README.md) lists this package.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

Mount the plugin as a `cordis.yml` row:

```yaml
- id: arxiv-review
  name: '@deepseek-ai/dsh-arxiv-review'
```

The plugin accepts three validated configuration fields: `maxPapers` (integer ≥ 1, default 5), `maxRounds` (integer ≥ 1, default 3), and `timeBudgetMinutes` (positive number, default 30). An invalid value fails plugin load with a validation error naming the field.

### Using arxiv_search

The plugin registers the model-facing `arxiv_search` tool. Call it with required `terms`, optional `category` (for example `cs.MA`), optional `dateRange` with `from` and `to` dates in `YYYY-MM-DD`, and required positive integer `limit`. The tool queries the arXiv API, merges duplicate versions keeping the newest metadata, enforces `limit` on the complete result list, and returns JSON `{ papers, message? }`. Each paper carries `arxivId`, `title`, `abstract`, `authors`, `published`, `categories`, and `doi` when available. A zero-match query returns an empty `papers` list with a `message` instead of an error; network, HTTP, parse, and invalid-argument failures return typed error results naming the stage.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[`src/index.ts`](src/index.ts) exports the function plugin `name`, `inject = ['tools']`, the `Config` schema for `maxPapers`, `maxRounds`, and `timeBudgetMinutes`, and `apply`, which registers `arxiv_search` through `ctx.tools.register(defineTool(...))`. [`src/tool.ts`](src/tool.ts) defines the model-facing tool schema, output rendering, and generic call and result presentation; execution passes the call's abort signal to `searchArxiv`. The deterministic retrieval core in `src/query.ts`, `src/atom.ts`, `src/dedup.ts`, and `src/search.ts` builds arXiv API queries, parses Atom XML with `fast-xml-parser`, merges versioned arXiv IDs keeping the newest metadata, and enforces the requested result limit. Network, HTTP, parse, and query-argument failures throw typed `ArxivReviewError` codes, which reach the model as error tool results.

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

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Tool only** — the package registers `arxiv_search` and the validated configuration; role presets, orchestration prompt, and workspace evidence files are not implemented yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
