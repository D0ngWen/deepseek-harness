# Proposal

## Why

需求 [plugin_docs/基于多agent的arxiv论文综述系统.md](../../../plugin_docs/基于多agent的arxiv论文综述系统.md) 要求一个链式流水线论文综述系统：质量与可追溯性优先，每条论证绑定证据来源，每步产物可审计。DSH 已具备原生子代理（agentPreset 角色预设 + outputSchema 结构化交接 + 独立 Session 日志）能力，正好承载四个 Agent 角色（检索/分析/综合/审校）的编排，因此以插件形态实现该系统，而不是改动 agent loop。

## What Changes

- 新增实验插件包 `@deepseek-ai/dsh-arxiv-review`（`packages/experimental/arxiv-review/`），包含：
  - `arxiv_search` model-facing 工具：确定性代码调用 arXiv API，解析 Atom XML，去重后返回结构化论文元数据 JSON（标题、摘要、作者、日期、分类、arXiv ID/DOI）。
  - 四个角色预设（检索/分析/综合/审校）及其注册；lead agent 的编排流程提示词（流水线步骤、返工规则、结束条件）。
  - Config 字段全部可从 cordis.yml 配置：论文数上限 `maxPapers`（默认 5）、返工轮次上限 `maxRounds`（默认 3）、时间/调用预算；无硬编码常量。
  - 证据库落盘为工作区文件：`literature-review/<主题>/` 目录下论文卡（一篇一 JSON，含 `evidence.source` 预留字段）、主题-方法-时间矩阵、综述稿、证据覆盖度报告与未支撑论断清单。
  - 受控返工回路：审校输出阻断/非阻断问题清单，阻断问题连同清单回传综合/分析预设，最多 `maxRounds` 轮。
- 新增 `literature-review` profile 安装入口：`dsh plugin --profile literature-review add`，之后 `dsh --profile literature-review "综述 <主题>"` 一条命令运行。
- 已知局限（写入包 README）：v1 分析输入为摘要+元数据，证据位置仅能标注到摘要级（论文卡 schema 的 `evidence.source` v1 取值 `abstract`，v2 引入全文获取时扩展 `fulltext` 无需破坏性变更）；arXiv API 无引用数据，影响力排序退化为相关性+时间排序。

## Capabilities

### New Capabilities

- `arxiv-search`: 确定性 arXiv 检索工具契约——查询执行、Atom XML 解析、去重、元数据字段抽取、结果规模与错误行为。
- `literature-review-pipeline`: 多 agent 综述编排行为——角色预设、结构化 JSON 交接、工作区证据库、迭代结束条件（maxPapers/maxRounds/证据饱和/预算）、审校返工回路、最终产物与可追溯性要求。

### Modified Capabilities

（无——仓库尚无既有 spec，两个能力均为新增。）

## Impact

- 新包 `packages/experimental/arxiv-review/`；按实验组命名规则加入 `scripts/experimental-package-policy.ts` 的 `EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS`。
- 新增依赖：一个维护中的 XML/Atom 解析库（遵循「优先依赖而非手写」政策），不引入网络框架（用 Node 内置 fetch）。
- 包 README 双语（en/zh），含 Model Experience 与 Known Limitations。
- 测试：工具单元测试（真实 API 的录制回放 + 去重/错误路径）、经 Loader 启动的 REAL-composition 测试、模型可见输出的 keyless 快照。
- 不改动 `packages/core`、agent-loop、subagent 子系统本身；全部行为挂在既有扩展点上。
