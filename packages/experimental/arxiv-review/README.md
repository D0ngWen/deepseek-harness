---
description: "Experimental plugin package for a multi-agent arXiv literature review pipeline with traceable evidence files."
kind: "package-reference"
---

# @deepseek-ai/dsh-arxiv-review

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-arxiv-review` is the experimental plugin package for a multi-agent arXiv literature review pipeline. The current package registers the `arxiv-review` Cordis plugin with validated iteration and time-budget configuration; the `arxiv_search` tool, role presets, orchestration prompt, and workspace evidence files arrive in later changes. The [experimental package group](../README.md) lists this package.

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

The plugin accepts three validated configuration fields: `maxPapers` (integer ≥ 1, default 5), `maxRounds` (integer ≥ 1, default 3), and `timeBudgetMinutes` (positive number, default 30). An invalid value fails plugin load with a validation error naming the field. The plugin registers no tools, presets, or prompts yet.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

[`src/index.ts`](src/index.ts) exports the function plugin `name`, empty `inject`, the `Config` schema for `maxPapers`, `maxRounds`, and `timeBudgetMinutes`, and no-op `apply`. The deterministic retrieval core in `src/query.ts`, `src/atom.ts`, `src/dedup.ts`, and `src/search.ts` builds arXiv API queries, parses Atom XML with `fast-xml-parser`, merges versioned arXiv IDs keeping the newest metadata, and enforces the requested result limit. Network, HTTP, parse, and query-argument failures throw typed `ArxivReviewError` codes; the plugin registers no model-facing tool yet.

</details>

-----

<a id="model-experience"></a>
## Model Experience

None, as the plugin registers no model context, tools, or Session events.

#### KV Cache effect

None; the plugin does not modify model requests.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- **Scaffold only** — the package registers the plugin with validated iteration and time-budget configuration; the arXiv search tool, role presets, orchestration prompt, and evidence files are not implemented yet.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
