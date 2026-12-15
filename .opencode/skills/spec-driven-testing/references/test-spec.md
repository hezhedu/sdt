> 历史 V2 说明，仅供旧版复核。V3 请阅读 stages.md、interaction.md、cli.md，不使用本文件的旧命令或产物路径。

# Test Spec 输入、产物与约束

## 输入清单

编辑 artifacts/inputs.json，路径相对项目根目录。支持 UTF-8 文本文档（Markdown、纯文本、JSON 等）；Word/PDF 需要先提取并评审可读文本，本实现不自动解析这些格式。

```json
{
  "version": 1,
  "sources": [
    { "id": "business", "role": "requirements", "path": "spec/需求.md", "version": "V1", "status": "approved" },
    { "id": "design", "role": "sdd-spec", "path": "sdd/spec.md", "status": "draft", "optional": true },
    { "id": "implementation", "role": "sdd-plan", "path": "sdd/plan.md", "optional": true },
    { "id": "tasks", "role": "sdd-todo", "path": "sdd/todo.md", "optional": true }
  ]
}
```

role 可选 requirements、sdd-spec、sdd-plan、sdd-todo、reference。至少一份有效需求或行为规格。未提供 SDD 项不需占位；optional=true 的文件不存在时跳过并提示，必需文件缺失时报错。状态 approved/draft/unknown 是用户提供的来源元数据，不由脚本验证审批身份。未知和草稿必须提示，不能静默覆盖已确认要求。

运行 sdt:inputs 仅复制原文、版本和摘要到 input-snapshot.json；不是语义提取。阅读全部 sources[].content，记录每份资料的用途和发现。可选文件后来出现也会导致快照失效。

## 需求与测试规格

requirements.json 仍保存主来源 source/sourceSha256、requirements（id/title/sourceAnchor/given/when/then/risk）、openQuestions 等。主来源必须登记到快照。跨文档引用在 Test Spec 条件中保存。

test-spec.json 的可运行示例是项目 artifacts/test-spec.json；含 SDD 的示例是 examples/test-spec-with-sdd.json。后者 inputDigest 为占位，必须在真实收集后重新分析、填写当前摘要，不能原样运行。

必需字段：

- id/title/version/objective/inputDigest。
- sourceAnalysis：每份实际存在的输入必须有 sourceId、usage、findings；不能登记了文档却不读。
- scope.in、scope.out：非空字符串数组。无额外排除项也明确写明范围边界。
- strategy：level、method、rationale，可附 sourceRefs 引用技术依据。
- environment：target、browser；accounts、data、dependencies 数组。无依赖时明确填“无”。这里只声明需求，执行计划阶段仍须验证就绪度。
- criteria.entry/exit/blocked：进入、退出和阻塞条件数组。这些是待人工评审的测试策略，不是任意规则执行引擎。
- risks：风险数组。
- conditions：稳定 id、title、requirementIds、sourceRefs、given/when/then、level、automation、priority。
- conflicts：没有冲突时显式为空；openQuestions：未决问题数组，非空时不得提交通过校验。

条件引用格式：

```json
{
  "id": "TCOND-002",
  "title": "错误密码被拒绝",
  "requirementIds": ["REQ-002"],
  "sourceRefs": [{ "sourceId": "business", "quote": "错误密码不得登录" }],
  "given": "已有账号，用户未登录",
  "when": "提交错误密码",
  "then": "显示失败提示，且不能进入工作台",
  "level": "e2e",
  "automation": "playwright",
  "priority": "P1"
}
```

quote 必须是来源原文中的连续文字。验收条件至少引用一份需求或行为规格，不能仅引用 plan/todo。引用存在不证明预期语义正确；模型应核对，人工必须评审。

## 冲突、遗漏与任务状态

不设“文件名优先”的自动规则。需求与 SDD spec 冲突时列出双方原文，不自行选择。plan/todo 用于策略、依赖、交付风险，不因任务缺失而删除业务测试，也不因任务完成而认定通过。

```json
{
  "id": "CONFLICT-001",
  "summary": "错误密码是否允许登录",
  "sourceRefs": [
    { "sourceId": "business", "quote": "错误密码不得登录" },
    { "sourceId": "design", "quote": "错误密码允许登录" }
  ],
  "status": "open"
}
```

先展示问题等待用户澄清。用户明确处理决定后才改为 resolved 并记录 resolution 的决定及依据；仍需提交整份 Test Spec 确认。程序只会拦截已记录冲突，不会自动理解并发现所有语义冲突。示例 examples/sdd/conflicting-spec.md 是故意构造的测试夹具，不是实际业务要求。

## 可读稿与用例

`sdt:spec` 校验 JSON 并确定性渲染 test-spec.md，不调用 LLM、不自动生成语义内容，也不代表批准。修改以 JSON 为准，再重新渲染；两份文件一起绑定 Test Spec 确认。

用例须含 `requirements` 和 `testConditions` 两组 ID，逐一对应。一个需求有多个独立测试条件时，必须全部有用例。当前示例 REQ-003 拆为空邮箱和空密码两个条件，不用一个“必填校验”用例笼统替代。

所有后续确认绑定输入、Test Spec 和相应产物；历史五阶段确认保留但不能复用为新版批准。若迁移已有用例，仅添加追踪字段也要重新评审。不要代替用户确认这些草案。
