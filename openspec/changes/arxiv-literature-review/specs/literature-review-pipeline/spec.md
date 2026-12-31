# Spec Delta

## Purpose

定义以 DSH 子代理为载体的链式论文综述编排行为：四个角色预设、结构化交接、工作区证据库、迭代结束条件与受控返工回路，产出可追溯的综述与证据覆盖度报告。

## ADDED Requirements

### Requirement: 四个角色预设随插件注册

插件 SHALL 注册四个 agent 预设（检索、分析、综合、审校），各自拥有面向该角色的独立系统提示词与结构化输出 schema。lead agent SHALL 通过编排提示词获知完整流水线步骤、返工规则与结束条件。

#### Scenario: profile 启动后预设可用

- **WHEN** 以 `literature-review` profile 启动会话并请求一次综述
- **THEN** lead agent 能以对应预设启动四个角色的子代理，且各角色子代理返回符合其角色输出 schema 的 JSON（由 `arxiv_delegate` 校验）

### Requirement: 阶段间结构化交接

相邻阶段 SHALL 只通过结构化 JSON（检索→分析：候选论文列表；分析→综合：论文卡集合；综合→审校：综述草稿与矩阵）交接，不共享对话上下文；每个子代理拥有独立会话日志。

#### Scenario: 交接产物为结构化数据

- **WHEN** 检索子代理完成工作
- **THEN** 分析阶段收到的输入是符合检索角色输出 schema 的 JSON 论文列表，而非检索会话的对话记录

### Requirement: 证据库落盘为工作区文件

论文卡 SHALL 以每篇一个 JSON 文件写入工作区综述目录（`literature-review/<主题>/papers/<arXiv ID>.json`），矩阵、综述稿、覆盖度报告各为独立文件。论文卡 MUST 含 `evidence.source` 字段（v1 取值 `abstract`）及证据位置与原文摘录。

#### Scenario: 分析完成产出论文卡文件

- **WHEN** 一篇论文的分析子代理结束
- **THEN** 综述目录下存在以该论文 arXiv ID 命名的论文卡文件，含研究问题、方法、结果、局限、证据位置、质量评分与 `evidence.source`

#### Scenario: 中断后证据可审计

- **WHEN** 流水线在综合阶段中断
- **THEN** 已完成论文卡文件保留在工作区，可独立打开核对

### Requirement: 迭代结束条件

流水线 SHALL 在满足以下任一条件时停止：分析论文数达到 `maxPapers` 或检索结果耗尽；审校通过（无阻断问题）；返工轮次达到 `maxRounds`；证据饱和（连续轮次无新增有效证据）；时间/调用预算耗尽。轮次或预算耗尽而审校仍有阻断问题时，MUST 在最终输出中如实报告未解决的问题清单，MUST NOT 静默当作通过。

#### Scenario: 论文数上限

- **WHEN** 配置 `maxPapers: 5` 且检索返回 12 篇
- **THEN** 流水线只分析 5 篇并在输出中说明还有未覆盖的候选

#### Scenario: 返工轮次耗尽

- **WHEN** 第 3 轮（`maxRounds: 3`）审校仍存在阻断问题
- **THEN** 流水线停止，最终输出附未解决的阻断问题清单并明确标注综述未通过审校

### Requirement: 受控返工回路

审校子代理 SHALL 输出阻断/非阻断问题清单。阻断问题 MUST 连同清单回传综合或分析阶段返工；单篇论文的返工 MUST 只重跑该篇，不要求重跑其他已完成论文。非阻断问题 SHALL 记录进最终输出。

#### Scenario: 阻断问题触发定向返工

- **WHEN** 审校判定问题出在某篇论文的论文卡
- **THEN** 仅该篇的分析子代理被重新启动并收到问题清单，其他论文卡不被重跑

### Requirement: 可追溯的最终产物

最终输出 SHALL 包含：综述正文、主题-方法-时间矩阵、证据覆盖度报告、未支撑论断清单。综述正文中每条论证 MUST 绑定证据来源（arXiv ID、证据位置、原文摘录、抽取类型、置信度）。

#### Scenario: 输出含追溯产物

- **WHEN** 流水线正常结束
- **THEN** 工作区综述目录下存在综述稿与证据覆盖度报告，覆盖度报告列出每条论断的证据引用与全部未支撑论断

### Requirement: 迭代参数经 Config 配置

`maxPapers`（默认 5）、`maxRounds`（默认 3）、时间预算 MUST 为 cordis.yml 可配置的校验字段；非法取值 MUST 在加载时显式报错，不接受隐藏默认值。

#### Scenario: 配置覆盖默认值

- **WHEN** cordis.yml 将 `maxPapers` 设为 20
- **THEN** 该会话的论文数上限为 20，未显式配置的字段保持默认值

#### Scenario: 非法配置显式失败

- **WHEN** cordis.yml 将 `maxRounds` 设为 `-1`
- **THEN** 插件加载失败并报告该字段非法，而非以默认值静默运行
