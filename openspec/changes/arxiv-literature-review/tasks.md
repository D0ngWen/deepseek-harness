# Tasks

## 1. 包脚手架与 Config

- [ ] 1.1 按 [docs/cookbook/adding-a-package.md](../../../../docs/cookbook/adding-a-package.md) 创建 `packages/experimental/arxiv-review/`（package.json、tsconfig、`src/index.ts`、locale 骨架），包名 `@deepseek-ai/dsh-arxiv-review`；在 `scripts/experimental-package-policy.ts` 的 `EXPERIMENTAL_PACKAGE_NAME_EXCEPTIONS` 与实验组 README 登记后，验证 `pnpm install && pnpm run constraints` 通过
- [ ] 1.2 实现 Config schema：`maxPapers`（整数 ≥1，默认 5）、`maxRounds`（整数 ≥1，默认 3）、`timeBudgetMinutes`（正数，有默认值）；加载时校验，非法值显式报错；单测覆盖非法值启动失败与默认值生效（对应 spec「迭代参数经 Config 配置」两个场景），验证 `pnpm run test` 通过

## 2. arxiv_search 工具

- [ ] 2.1 选定并引入 XML 解析依赖（候选 fast-xml-parser，见 design 开放问题），实现 fetch → Atom 解析 → 按基础 arXiv ID 去重（保留最新版本）→ 元数据 JSON 抽取（标题/摘要/作者/日期/分类/arXiv ID/DOI）；网络、HTTP、解析三类失败分别报类型化 `HarnessError`；用录制的 Atom fixture 写单元测试（正常、v1/v2 版本去重、零匹配、超限截断、malformed XML、网络失败六例），验证对应 spec 全部场景通过
- [ ] 2.2 以 `ctx.tools.register(defineTool(...))` 注册 `arxiv_search`（参数 schema：检索词/分类/时间范围/数量上限；输出 schema 与 presenter），JSDoc 覆盖非显然契约；经 Loader 启动的 REAL-composition 测试证明工具在真实组合中可被模型调用，验证 `pnpm run test` 通过

## 3. 角色预设与编排资产

- [ ] 3.1 定义论文卡与审校问题清单的 JSON schema（论文卡含 `evidence[]`：位置、摘录、抽取类型、置信度、`source: abstract`，及质量评分、研究缺口；清单含阻断/非阻断分类）；`src/types.ts` 只放类型；单测校验 schema 可拒绝缺 `evidence.source` 的论文卡
- [ ] 3.2 对照 `packages/preset` 现行机制注册四个角色预设（检索/分析/综合/审校，见 design D4 的两个落点与回退方案），各自系统提示词只含角色任务词汇、不含实现词汇；keyless 快照锁定预设组合的模型可见文本
- [ ] 3.3 编写 lead agent 编排提示词（流水线步骤、五项结束条件、返工规则、单写者落盘纪律、预算注入）；keyless 快照锁定编排文本与一个完整流水线回合的模型/用户输出（覆盖「阶段间结构化交接」场景）

## 4. 流水线组装与 profile

- [ ] 4.1 端到端组装：`dsh plugin --profile literature-review add ./packages/experimental/arxiv-review` 建层成功；keyless 回放测试覆盖：论文数上限截断、阻断问题定向返工（仅重跑涉事论文）、`maxRounds` 耗尽后如实输出遗留问题清单、证据目录文件完整落盘（对应 pipeline spec 全部场景），验证 `pnpm run test:snapshot` 通过
- [ ] 4.2 有 `DEEPSEEK_API_KEY` 时跑一次真实 API e2e（检索→落盘论文卡→覆盖度报告），验证工作区产物与 spec「可追溯的最终产物」一致；无 key 环境标注跳过原因

## 5. 文档与集成检查

- [ ] 5.1 双语包 README（en/zh）：使用方式（profile 安装与运行命令）、Config 表、Model Experience、Known Limitations（摘要级证据位置、无引用数据故无影响力排序、串行分析）；验证 `pnpm run test:docs` 通过
- [ ] 5.2 集成检查：`pnpm run typecheck && pnpm run lint && pnpm run duplication`，`build:artifacts` 后跑 `build:check`，再跑 `pnpm run hygiene`；按 [dsh-pre-push-checks](../../../../.agents/skills/dsh-pre-push-checks/SKILL.md) 记录实际执行的命令清单
