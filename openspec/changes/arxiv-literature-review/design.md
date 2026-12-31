# Design

## Context

DSH 提供本设计依赖的三个既有扩展点，全部不改核心：

- **子代理**（[docs/subsystems/subagent.md](../../../../docs/subsystems/subagent.md)）：`startActivation` 支持 `agentPreset`（角色独立组合）与 `delivery: 'caller'`（编排方直取最终文本输出），每个子代理是独立 Session（日志隔离）。上游已移除 `outputSchema` / `structured_output` 协议，角色输出 schema 由 `arxiv_delegate` 随任务下发并在返回文本上校验。
- **工具注册**（[docs/cordis-tutorial/07-into-the-harness.md](../../../../docs/cordis-tutorial/07-into-the-harness.md)）：`ctx.tools.register(defineTool(...))` 定义 model-facing 工具，含参数 schema、输出 schema 与 execute。
- **profile 层**：`dsh plugin --profile <name> add <package>` 把插件包注册为 profile 的补丁层，profile 是唯一的应用启动形态。

仓库约束：实验组包命名不带 `experimental-` 前缀（需登记 `scripts/experimental-package-policy.ts` 的 `EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS`）；迭代参数必须是校验过的 Config 字段；错误走类型化 `HarnessError`；模型可见文本需 keyless 快照覆盖。

设计者背景：有 C/C++/Go 大型系统经验、无 TS 经验。设计取向：把可确定性化的逻辑（网络、解析、去重、参数校验）全部放进普通代码，LLM 只承担查询构造、抽取、综合、审校这类语言任务。

## Goals / Non-Goals

**Goals:**

- v1 交付完整链式流水线：检索→分析→综合→审校，含受控返工与全部结束条件。
- 单插件包 `packages/experimental/arxiv-review/` + `literature-review` profile，一条命令运行。
- 论文卡 schema 稳定，v2 引入全文分析时无需破坏性变更。

**Non-Goals:**

- 全文获取与章节级证据（v2；v1 证据位置到摘要级）。
- 逐篇并行分析（v1 串行；并发字段留待确有需要时再加）。
- 引用数据驱动的「影响力」排序（arXiv API 无引用数；v1 = 相关性 + 时间）。
- bundle 分发、Web UI 卡片打磨（experimental 包默认 CLI/headless 场景）。
- 修改 agent-loop、subagent 子系统或任何核心包。

## Decisions

### D1 编排拓扑：真子代理 + 角色预设

lead agent 按编排提示词依次 `startActivation` 启动角色子代理：`agentPreset` 选角色，`delivery: 'caller'` 让编排方直接拿到最终回复；`arxiv_delegate` 在任务中附上该角色的 JSON schema 并解析校验最终回复。相邻阶段只交接经过校验的结构化 JSON，不共享对话上下文。

```
lead agent（编排提示词：流水线步骤、结束条件、返工规则、Config 值注入）
   | 检索:  preset=arxiv-retriever,  校验 schema=论文列表
   |        └─ 调用 arxiv_search 工具（确定性代码）
   | 分析:  逐篇 preset=arxiv-analyst, 校验 schema=论文卡（串行 x N）
   |        └─ lead agent 将论文卡落盘 literature-review/<主题>/papers/<id>.json
   | 综合:  preset=arxiv-synthesizer, 校验 schema=综述草稿+矩阵
   | 审校:  preset=arxiv-reviewer,  校验 schema=问题清单(阻断/非阻断)
   |          ├─ 阻断 → 连同清单重跑综合或指定论文的分析（≤ maxRounds 轮）
   |          └─ 通过 → 落盘终稿+覆盖度报告
```

备选否决：单 agent + 阶段工具（无上下文隔离，N 篇论文撑爆窗口，违背需求的隔离与审计设计）；纯代码 SDK 编排器（确定性最好但偏离「agent 主导」哲学，工作量大，且本质上另写了一个应用）。

### D2 arXiv 拉取：专用确定性工具

`arxiv_search` 工具内完成 fetch（Node 内置 fetch）→ Atom XML 解析（维护中的解析库，选型实现时定，候选 fast-xml-parser）→ 按 arXiv 基础 ID 去重（保留最新版本）→ 字段抽取为 JSON。网络/HTTP/解析三类失败分别报类型化错误；零匹配返回空列表并显式说明。LLM 只构造查询参数与消费结果。

备选否决：复用 web fetch 让 LLM 读原始 XML——让概率性模型做确定性解析，烧 token 且不可审计，违背「质量与可追溯性优先」。

### D3 证据库：工作区文件，单写者

目录结构：

```
literature-review/<主题>/
  papers/<arXiv-ID>.json   # 论文卡：研究问题/方法/数据/结果/局限/
                           #   evidence[]（位置、摘录、抽取类型、置信度、source）
                           #   qualityScore、研究缺口标记
  matrix.json              # 主题-方法-时间矩阵
  review.md                # 综述正文（论证绑定 arXiv ID + 摘录）
  evidence-report.json     # 覆盖度报告 + 未支撑论断清单
  review-issues.json       # 审校问题清单（含非阻断遗留）
```

写者约定：各阶段子代理保持纯返回（JSON schema 校验），lead agent 是唯一落盘者，编排提示词要求「论文卡落盘后方可进入下一阶段」。完整性由审校兜底：论文数与文件数不符记为阻断问题。备选否决：纯会话内交接（上下文压力大、审计不便）；storage 服务（个人使用过度设计）。

**执行分工（Accepted deviations / enforcement split）：** 时间预算（`timeBudgetMinutes`）与调用预算（`maxCalls`）在 `arxiv_delegate` 中硬强制执行：预算耗尽后工具以 `ARXIV_REVIEW_BUDGET_EXHAUSTED` 拒绝新的角色激活，并要求负责人停止并如实报告遗留问题。`maxPapers` 与 `maxRounds` 属内容级编排决策，保留在编排提示词层由负责人执行；角色代理同时禁用写文件、shell 与其他委托工具，以代码兜底单写者纪律。

### D4 交付：单插件包 + profile 层

包名 `@deepseek-ai/dsh-arxiv-review`，目录 `packages/experimental/arxiv-review/`，登记 `EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS`。安装即建层：`dsh plugin --profile literature-review add ./packages/experimental/arxiv-review`。四个角色预设以包内 preset 声明随插件分发（实现时对照 `packages/preset` 现行机制核验注册形态；若插件不能动态注册 preset，则预设声明移入 profile 层，包内只留工具与 Config——不影响本 spec 的外部行为）。编排提示词与论文卡/问题清单的 JSON schema 全部随包分发。

### D5 分析深度：分阶段，schema 前置预留

论文卡 `evidence.source` 从 v1 就存在，取值 `abstract`（v2 扩展 `fulltext`），v2 加全文获取（arXiv HTML/ar5iv 或 PDF 转文本）时论文卡格式、审校对齐逻辑、覆盖度报告均不变。备选否决：第一版直接上全文（HTML 覆盖率不满、PDF 转文本质量参差，实现调试成本高，阻塞 v1 交付）；纯摘要级不预留字段（v2 要做破坏性格式变更）。

### D6 分析并行度：v1 串行

逐篇顺序分析，与需求「接受串行时延」一致，日志顺序清晰。不改 schema、不加并发字段；确有需要时后续以 Config 并发数扩展，属可加性变更。

## Risks / Trade-offs

- [arXiv API 无 SLA、可能限流] → 工具错误显式报告且可重试；默认单次上限规模小（maxPapers=5）；工具测试用录制响应回放，不依赖线上 API。
- [LLM 编排可能跳步（如漏落盘、提前收尾）] → 编排提示词把步骤与结束条件写成硬性检查点；审校把文件完整性、论文数一致、预算状态列为阻断项；模型可见流程文本全部进 keyless 快照锁行为。
- [v1 摘要级证据深度不足] → README Known Limitations 诚实标注；schema 预留保证 v2 升级路径（D5）。
- [TS 零基础实现风险] → 确定性逻辑集中在工具与 Config 校验（可单测）；提示词为纯文本资产；先跑通 keyless 快照再接触真实 API；REAL-composition 测试复用仓库现成测试脚手架。
- [实验组发布/隔离规则误伤] → 严格走 adding-a-package 手册与命名例外登记，`pnpm run constraints`、`hygiene` 兜底。
- [子代理逐篇分析成本随 N 增长] → N 默认 5、可配置；预算字段提供硬停机；开销事件进会话日志可事后核算。

## Migration Plan

绿地新增，无既有消费者。回滚 = `dsh plugin --profile literature-review remove @deepseek-ai/dsh-arxiv-review` 并删除包目录；不触碰任何既有包的公开面。

## Open Questions

- XML 解析库最终选型（fast-xml-parser 或同类）——实现时按维护度与依赖体积定，不影响 spec 与任务结构。
- 预设注册的落地形态（包内声明 vs profile 层声明）——实现时对照 `packages/preset` 机制核验，两个落点外部行为一致（见 D4）。
