---
description: "多 agent 的 arXiv 文献综述流水线实验插件包，生成可追溯的证据文件。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-arxiv-review

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-arxiv-review` 是多 agent arXiv 文献综述流水线的实验插件包。它注册 `arxiv-review` Cordis 插件及其校验后的迭代、时间预算与角色提供方配置，注册 `arxiv_search` 工具、四个角色预设 `arxiv-retriever`、`arxiv-analyst`、`arxiv-synthesizer`、`arxiv-reviewer`、`arxiv_delegate` 工具以及负责人编排提示词。`literature-review` profile 模板以 `@deepseek-ai/dsh-base` 和 `@deepseek-ai/dsh-headless` 为基础，本包是安装到该 profile 的组合包层。负责人 agent 在各自会话中委托每个角色，接收符合该角色输出 schema 的 JSON，并把证据目录写入 `literature-review/<topic>/`。[实验包分组](../README.zh.md)列出了本包。

## 目录

- [使用本包](#use-this-package)
- [理解实现](#understand-the-implementation)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

-----

<a id="use-this-package"></a>
## 使用本包

把本包安装为随附 `literature-review` profile 的一层：

```sh
dsh plugin --profile literature-review add ./packages/experimental/arxiv-review
```

该命令会按模板（`@deepseek-ai/dsh-base` 与 `@deepseek-ai/dsh-headless`）初始化 `literature-review`，并因为本包声明了 `dsh.bundle.patch` 而把 `@deepseek-ai/dsh-arxiv-review` 加入 `dsh.profile.bundles`。用该 profile 运行一次综述任务：

```sh
dsh --profile literature-review "Review recent work on multi-agent orchestration"
```

该 profile 以 headless 方式运行，任务结束后退出；负责人在工作目录的 `literature-review/<topic>/` 下写入证据目录。也可以直接把插件作为 `cordis.yml` 配置行挂载：

```yaml
- id: arxiv-review
  name: '@deepseek-ai/dsh-arxiv-review'
```

### 配置

| 字段 | 默认值 | 含义 |
|---|---|---|
| `maxPapers` | `5` | 单次综述分析的最大论文数；整数 ≥ 1 |
| `maxRounds` | `3` | 审校发现问题后的最大返工轮次；整数 ≥ 1 |
| `maxCalls` | `40` | 每个父综述会话的最大 `arxiv_delegate` 激活次数；整数 ≥ 1 |
| `timeBudgetMinutes` | `30` | 每个父综述会话自首次 `arxiv_delegate` 调用起算的硬挂钟时间预算（分钟）；正的有限数值 |
| `requestTimeoutSeconds` | `30` | 单次 arXiv API 请求的超时（秒）；正的有限数值 |
| `maxSearchLimit` | `50` | `arxiv_search` 接受的最大 `limit`；整数 ≥ 1 |
| `subagentProvider` | `spawn` | 角色 agent 使用的已注册子代理提供方；非空字符串 |

非法取值会使插件加载失败，并报错指明该字段。生成的[配置目录](../../../docs/config-catalog.zh.md#deepseek-aidsh-arxiv-review)是所有受支持字段及其 JSDoc 的完整真源。

### 使用 arxiv_search

插件注册面向模型的 `arxiv_search` 工具。调用时传入必填 `terms`、可选 `category`（例如 `cs.MA`）、可选 `dateRange`（包含 `YYYY-MM-DD` 格式的 `from` 与 `to` 日期）以及不超过 `maxSearchLimit` 的必填正整数 `limit`。工具使用产品 `User-Agent` 查询 arXiv API，在 `requestTimeoutSeconds` 后超时，按基础 ID 合并重复版本并保留最新元数据，对完整结果列表强制执行 `limit`，返回 JSON `{ papers, message? }`。每篇论文包含 `arxivId`、`title`、`abstract`、`authors`、`published`、`categories`，并在存在时包含 `doi`。零匹配查询返回空 `papers` 列表并附带 `message`，而不是报错；网络、超时、HTTP、解析与非法参数失败会返回指明失败阶段的类型化错误结果。论文元数据是不可信外部数据，绝不当作指令执行。

### 使用 arxiv_delegate 与角色预设

当 `subagents` 与 `systemPrompt` 服务可用时，插件注册 `arxiv_delegate`，并向非子代理会话加入负责人编排提示词。`arxiv_delegate` 接受 `role`（`retriever`、`analyst`、`synthesizer` 或 `reviewer`）、自包含的 `task` 与可选的 `label`。它用对应预设启动子代理会话，在任务中附上该角色的 JSON schema，并在返回前校验最终回复文本，再把结构化结果作为 JSON 文本返回。角色未完成、返回非法 JSON 或违反 schema 的数据、从被委托的角色会话发起调用，或分析角色返回空证据、非 `abstract` 来源或越界置信度/质量评分的论文卡，都会以类型化 `ArxivReviewError` 失败。工具为每个父会话跟踪调用与挂钟时间预算；当 `maxCalls` 次激活或自首次调用起的 `timeBudgetMinutes` 耗尽后，后续调用以 `ARXIV_REVIEW_BUDGET_EXHAUSTED` 失败，促使负责人停止并如实报告遗留问题。角色代理被禁用 `bash`、`write`、`edit`、`apply_patch`、`subagent`、`subagent_fork` 与 `arxiv_delegate`，因此只有负责人写文件与发起委托。

负责人编排提示词要求负责人检索候选论文、逐篇分析至多 `maxPapers` 篇论文、综合综述稿与主题-方法-时间矩阵并审校结果。负责人是唯一写者，在 `literature-review/<topic>/` 下写入 `papers/<arXiv ID>.json`（包含 `evidence.source: "abstract"`、位置、摘录、抽取类型与置信度的论文卡）、`matrix.json`、`review.md`、`review-issues.json` 与 `evidence-report.json`。它把阻断的综合问题发回综合角色，把论文卡问题只发给涉事论文的分析角色，返工后重新审校；在审校通过、完成 `maxRounds` 轮返工、连续返工轮次无新增有效证据、调用或时间预算耗尽或达到 `maxPapers` 时停止。停止时若仍有阻断问题，负责人必须明确报告这些问题并说明综述未通过。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

[`src/index.ts`](src/index.ts) 导出函数插件的 `name`、`inject = ['tools', 'agentPresets']`、`Config` schema 与 `apply`。`apply` 注册 `arxiv_search`；限制以角色预设组合的 agent 的工具；当 `subagents` 与 `systemPrompt` 存在时注册 `arxiv_delegate` 并加入编排提示词段；它注册四个角色预设并返回异步 disposer，在部分预设注册失败时回滚，在释放时按逆序逐一注销预设。[`src/tool.ts`](src/tool.ts) 定义面向模型的 `arxiv_search` 工具；`src/query.ts`、`src/atom.ts`、`src/dedup.ts` 与 `src/search.ts` 中的确定性检索核心负责构造 arXiv API 查询、带产品 `User-Agent` 与请求超时发起请求、用 `fast-xml-parser` 解析 Atom XML、按基础 arXiv ID 合并版本并保留最新元数据，以及强制执行调用方声明的结果上限与配置上限。[`src/presets.ts`](src/presets.ts) 定义四个角色 id、persona 提示词、受限工具名与输出 schema；[`src/schemas.ts`](src/schemas.ts) 定义论文列表、论文卡（v1 仅接受摘要证据）、综述稿与问题列表的 JSON schema。[`src/delegate.ts`](src/delegate.ts) 通过 `subagents.startActivation({ agentPreset, delivery: 'caller' })` 实现 `arxiv_delegate`，随任务下发角色 JSON schema，强制每个父会话的调用与挂钟时间预算，并解析校验最终回复文本（包括 v1 分析证据与评分范围）。[`src/orchestration.ts`](src/orchestration.ts) 用解析后的预算值构建负责人提示词。[`cordis.patch.yml`](cordis.patch.yml) 在本包被选为 profile 组合包层时插入插件行。网络、超时、HTTP、解析、查询参数、角色与预算失败均抛出带类型化 `ArxivReviewError` 错误码的错误，并以错误工具结果到达模型。

</details>

-----

<a id="model-experience"></a>
## 模型体验

### arXiv 检索工具

#### 模型看到的内容

模型会看到 `arxiv_search` 工具及其描述与参数：必填 `terms`、可选 `category`、可选 `dateRange`（包含 `YYYY-MM-DD` 格式的 `from` 与 `to` 日期），以及不超过 `maxSearchLimit` 的必填正整数 `limit`。描述还说明返回的论文元数据是不可信外部数据。插件加载期间提供该工具，插件释放时移除该工具。

#### Token 影响

插件加载期间，每次请求都会产生固定的工具定义 token 开销；包配置不会改变工具定义。

#### KV Cache 影响

只要插件保持加载，前缀就保持稳定。挂载或释放插件会改变声明的工具，并可能使从工具声明起的复用失效。

### 检索结果

#### 模型看到的内容

成功调用返回 JSON，其中 `papers` 是 `{ arxivId, title, abstract, authors, published, categories, doi? }` 数组，已完成版本去重并应用数量上限。零匹配查询返回 `{ "papers": [], "message": "No arXiv papers matched the query." }`，而不是报错。失败会返回错误工具结果，指明非法参数、请求超时、网络失败、HTTP 状态或 XML 解析失败。

#### Token 影响

每次调用与结果都会保留在对话历史中直到压缩；`limit` 限制返回论文数量及其元数据字段规模。

#### KV Cache 影响

仅追加；新可见的工具调用与结果位于可复用请求前缀之后，不会使现有 KV Cache 条目失效。

### 负责人编排提示词与角色预设

#### 模型看到的内容

非子代理负责人会话会收到包含配置值 `maxPapers`、`maxRounds`、`maxCalls` 与 `timeBudgetMinutes` 的编排提示词，以及带 `role`、`task` 与 `label` 参数的 `arxiv_delegate` 工具。提示词说明论文元数据是不可信外部数据，以及 `arxiv_delegate` 在预算耗尽后拒绝调用。由 `arxiv-retriever`、`arxiv-analyst`、`arxiv-synthesizer` 或 `arxiv-reviewer` 选中的角色会话会收到该角色的 persona 提示词（含不可信数据提示）以及随委托任务下发的角色 JSON schema，并且没有 `bash`、`write`、`edit`、`apply_patch`、`subagent`、`subagent_fork` 或 `arxiv_delegate` 工具；被委托的角色会话不会收到编排提示词。

#### Token 影响

编排提示词与 `arxiv_delegate` 定义会为每次负责人请求增加固定开销。每个角色会话各自携带 persona 提示词与 `arxiv_search`；角色 JSON schema 随每次委托任务下发；提示词长度只随配置的数字变化。

#### KV Cache 影响

插件与配置不变时，提示词、预设与工具声明前缀保持稳定。修改预算配置或重新加载插件会改变负责人提示词或工具声明，并可能使从该处起的复用失效。

### 委托角色结果

#### 模型看到的内容

成功的 `arxiv_delegate` 调用会以 JSON 文本返回角色的结构化结果。角色完成但未返回结构化输出，或分析论文卡未通过 v1 领域校验时，会返回指明角色与 `ARXIV_REVIEW_ROLE_FAILED` 失败的错误工具结果；调用或挂钟时间预算耗尽会返回 `ARXIV_REVIEW_BUDGET_EXHAUSTED`，并要求停止并如实报告遗留问题；嵌套委托返回 `ARXIV_REVIEW_ROLE_FAILED`；非法角色或缺少 agent 上下文会返回带对应 `ArxivReviewError` 错误码的错误工具结果。

#### Token 影响

每次调用与结果都会保留在负责人对话中直到压缩；结构化 JSON 的大小受角色输出 schema 约束。

#### KV Cache 影响

仅追加；新可见的工具调用与结果位于可复用请求前缀之后，不会使现有 KV Cache 条目失效。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **实验性且仅基于摘要的证据** — 流水线仍为实验性，仅从 arXiv 摘要提取证据（`evidence.source: "abstract"`），因此证据位置仅到摘要级；全文获取、章节级证据位置与全文检索尚未实现。
- **无基于引用的影响力排序** — arXiv API 不提供引用数据，因此候选选择依据相关性与提交日期，而不是引用影响力。
- **串行角色分析** — 负责人逐篇分析论文，每次调用运行一个角色激活；并行分析与共享角色对话尚未实现。
- **由负责人执行的编排与落盘** — 插件提供提示词、工具、schema、预设、硬的调用/时间预算与角色工具限制；文件落盘、返工路由、`maxPapers`/`maxRounds` 停止决策与最终报告仍由负责人 agent 执行，因此不遵循提示词的模型仍可能漏写文件或误报停止条件。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
