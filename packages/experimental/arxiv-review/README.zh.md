---
description: "多 agent 的 arXiv 文献综述流水线实验插件包，生成可追溯的证据文件。"
kind: "package-reference"
---

# @deepseek-ai/dsh-arxiv-review

[English](README.md) | 中文

## 概述

`@deepseek-ai/dsh-arxiv-review` 是多 agent arXiv 文献综述流水线的实验插件包。当前包注册 `arxiv-review` Cordis 插件及其校验后的迭代与时间预算配置；`arxiv_search` 工具、角色预设、编排提示词和工作区证据文件将在后续变更中加入。[实验包分组](../README.zh.md)列出了本包。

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

插件接受三个校验字段：`maxPapers`（整数 ≥ 1，默认 5）、`maxRounds`（整数 ≥ 1，默认 3）与 `timeBudgetMinutes`（正数，默认 30）。非法取值会使插件加载失败，并报错指明该字段。插件目前不注册工具、预设或提示词。

-----

<a id="understand-the-implementation"></a>
## 理解实现

<details>
<summary>实现细节——点击展开</summary>

[`src/index.ts`](src/index.ts) 导出函数插件的 `name`、空 `inject`、包含 `maxPapers`、`maxRounds` 与 `timeBudgetMinutes` 的 `Config` schema，以及空操作 `apply`。`src/query.ts`、`src/atom.ts`、`src/dedup.ts` 与 `src/search.ts` 中的确定性检索核心负责构造 arXiv API 查询、用 `fast-xml-parser` 解析 Atom XML、按基础 arXiv ID 合并版本并保留最新元数据，以及强制执行调用方声明的结果上限。网络、HTTP、解析与查询参数失败均抛出带类型化 `ArxivReviewError` 错误码；插件目前不注册面向模型的工具。

</details>

-----

<a id="model-experience"></a>
## 模型体验

无，因为插件不注册任何模型上下文、工具或 Session 事件。

#### KV Cache 影响

无；插件不修改模型请求。

## 已知限制与延期工作

<a id="known-limitations-and-deferred-work"></a>

- **仅脚手架** — 包只注册了带校验迭代与时间预算配置的插件；arXiv 检索工具、角色预设、编排提示词和证据文件尚未实现。

<a id="dev-note"></a>
### 开发备注

<details>
<summary>维护者工作上下文——点击展开</summary>

无。

</details>
