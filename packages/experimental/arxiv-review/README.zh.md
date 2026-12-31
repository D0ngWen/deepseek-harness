---
description: "多 agent 的 arXiv 文献综述流水线实验插件包，生成可追溯的证据文件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-arxiv-review

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-arxiv-review` 是多 agent arXiv 文献综述流水线的实验插件包。当前包注册 `arxiv-review` Cordis 插件及其校验后的迭代与时间预算配置，以及 `arxiv_search` 工具；角色预设、编排提示词和工作区证据文件将在后续变更中加入。[实验包分组](../README.zh.md)列出了本包。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把插件作为 `cordis.yml` 配置行挂载：

```yaml
- id: arxiv-review
  name: '@deepseek-ai/dsh-arxiv-review'
```

插件接受三个校验字段：`maxPapers`（整数 ≥ 1，默认 5）、`maxRounds`（整数 ≥ 1，默认 3）与 `timeBudgetMinutes`（正数，默认 30）。非法取值会使插件加载失败，并报错指明该字段。

### 使用 arxiv_search

插件注册面向模型的 `arxiv_search` 工具。调用时传入必填 `terms`、可选 `category`（例如 `cs.MA`）、可选 `dateRange`（包含 `YYYY-MM-DD` 格式的 `from` 与 `to` 日期）以及必填正整数 `limit`。工具查询 arXiv API，按基础 ID 合并重复版本并保留最新元数据，对完整结果列表强制执行 `limit`，返回 JSON `{ papers, message? }`。每篇论文包含 `arxivId`、`title`、`abstract`、`authors`、`published`、`categories`，并在存在时包含 `doi`。零匹配查询返回空 `papers` 列表并附带 `message`，而不是报错；网络、HTTP、解析与非法参数失败会返回指明失败阶段的类型化错误结果。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

[`src/index.ts`](src/index.ts) 导出函数插件的 `name`、`inject = ['tools']`、包含 `maxPapers`、`maxRounds` 与 `timeBudgetMinutes` 的 `Config` schema，以及 `apply`；`apply` 通过 `ctx.tools.register(defineTool(...))` 注册 `arxiv_search`。[`src/tool.ts`](src/tool.ts) 定义面向模型的工具 schema、输出渲染以及通用调用与结果呈现；执行时会把调用的中止信号传给 `searchArxiv`。`src/query.ts`、`src/atom.ts`、`src/dedup.ts` 与 `src/search.ts` 中的确定性检索核心负责构造 arXiv API 查询、用 `fast-xml-parser` 解析 Atom XML、按基础 arXiv ID 合并版本并保留最新元数据，以及强制执行调用方声明的结果上限。网络、HTTP、解析与查询参数失败均抛出带类型化 `ArxivReviewError` 错误码，并以错误工具结果到达模型。

</details>

-----

<a id="model-experience"></a>
## 模型体验

### arXiv 检索工具

#### 模型看到的内容

模型会看到 `arxiv_search` 工具及其描述与参数：必填 `terms`、可选 `category`、可选 `dateRange`（包含 `YYYY-MM-DD` 格式的 `from` 与 `to` 日期），以及必填正整数 `limit`。插件加载期间提供该工具，插件释放时移除该工具。

#### Token 影响

插件加载期间，每次请求都会产生固定的工具定义 token 开销；包配置不会改变工具定义。

#### KV Cache 影响

只要插件保持加载，前缀就保持稳定。挂载或释放插件会改变声明的工具，并可能使从工具声明起的复用失效。

### 检索结果

#### 模型看到的内容

成功调用返回 JSON，其中 `papers` 是 `{ arxivId, title, abstract, authors, published, categories, doi? }` 数组，已完成版本去重并应用数量上限。零匹配查询返回 `{ "papers": [], "message": "No arXiv papers matched the query." }`，而不是报错。失败会返回错误工具结果，指明非法参数、网络失败、HTTP 状态或 XML 解析失败。

#### Token 影响

每次调用与结果都会保留在对话历史中直到压缩；`limit` 限制返回论文数量及其元数据字段规模。

#### KV Cache 影响

仅追加；新可见的工具调用与结果位于可复用请求前缀之后，不会使现有 KV Cache 条目失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅工具** — 包注册了 `arxiv_search` 与校验后的配置；角色预设、编排提示词和工作区证据文件尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
