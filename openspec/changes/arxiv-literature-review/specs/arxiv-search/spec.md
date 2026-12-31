# Spec Delta

## Purpose

为综述流水线（及其他模型工作流）提供确定性的 arXiv 检索工具：查询执行、元数据抽取、去重与错误报告全部由代码完成，模型只负责构造查询和消费结果。

## ADDED Requirements

### Requirement: 结构化查询返回论文元数据

`arxiv_search` 工具 SHALL 接受包含检索词、arXiv 分类过滤、时间范围与结果数量上限的查询参数，向 arXiv 官方 API 发起请求，并返回论文元数据 JSON 列表。每篇论文 MUST 包含标题、摘要、作者列表、提交日期、分类列表与 arXiv ID；DOI 存在时 MUST 一并返回。

#### Scenario: 正常查询

- **WHEN** 模型以检索词 "multi-agent orchestration"、分类 `cs.MA`、上限 20 调用工具
- **THEN** 工具返回不超过 20 篇论文的 JSON 列表，每篇含标题、摘要、作者、日期、分类与 arXiv ID

#### Scenario: 检索词无匹配

- **WHEN** 查询在 arXiv 中无任何匹配结果
- **THEN** 工具返回空列表并在结果中显式说明零匹配，而不是报错

### Requirement: 检索结果去重

同一 arXiv ID（含不同版本号）MUST 在返回前合并为一条，保留最新版本的元数据。

#### Scenario: 版本去重

- **WHEN** API 返回中出现 `2401.12345v1` 与 `2401.12345v2`
- **THEN** 返回列表只含一条该论文的记录，元数据取 v2

### Requirement: 结果规模上限在完整结果上生效

工具 MUST 对返回的完整列表（含全部元数据字段）强制执行调用方声明的数量上限，不得返回超限条目。

#### Scenario: 精确达到上限

- **WHEN** API 命中 15 篇而调用方上限为 5
- **THEN** 返回列表恰好 5 条

### Requirement: 检索失败显式报告

arXiv API 不可达、HTTP 错误或响应无法解析时，工具 SHALL 以类型化错误失败并指明失败原因（网络、HTTP 状态或解析阶段）；MUST NOT 用空列表或部分结果静默替代失败。

#### Scenario: API 不可达

- **WHEN** arXiv API 请求超时或连接被拒
- **THEN** 工具返回携带原因的网络类错误，模型可见可重试的失败信息

#### Scenario: 响应解析失败

- **WHEN** API 返回无法解析为合法 Atom XML 的内容
- **THEN** 工具返回解析类错误，不产出任何论文条目
