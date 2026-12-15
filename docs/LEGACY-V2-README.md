# SDT：需求 / SDD 输入 → Test Spec → 用例 → 测试执行

Windows x64 内网部署请先阅读 [部署与配置指南](docs/WINDOWS-INTRANET.md)。使用已有 Chrome 和内网 npm 仓库；地址在环境文件本机配置，凭据由环境变量提供。

测试流程：**输入与范围 → 人工确认 → Test Spec → 人工确认 → 用例 → 人工确认 → 执行计划 → 人工确认 → 执行结果 → 人工确认 → 最终结论 → 人工确认**。

当前支持独立需求，也支持需求加可选 SDD spec、plan、todo。执行工具仍为 Playwright；尚未接入 browser-use。

## 开始使用

```bash
npm ci
npx playwright install chromium
npm run sdt:inputs
npm run sdt:spec
npm run sdt:validate
```

当前 `artifacts/inputs.json` 只登记登录需求，`artifacts/test-spec.md` 是本次形成的待确认测试规格。`sdt:spec` 仅校验 agent 编写的 JSON 并渲染 Markdown，不自动理解任意文档，也不授予执行权限。没有 Playwright Chromium 时尝试使用本机 Chrome。

在 OpenCode 中发出：

> 使用 spec-driven-testing 技能，读取输入清单中的需求及可选 SDD 产物，先展示输入、版本和范围，等我确认后生成 Test Spec。每阶段展示产物后停下来；不要自动批准、生成下一阶段产物或执行测试。执行时持续展示步骤、预期与实际、耗时和证据。

技能入口为 `.opencode/skills/spec-driven-testing/SKILL.md`。新流程要求重新确认；以前已完成的需求、用例和测试记录保留，但不代表确认了新增 Test Spec。

## 1. 登记输入并确认

编辑 `artifacts/inputs.json`：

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

- 没有 SDD 文档时只登记需求，不需要占位。
- optional=true 的文件不存在时跳过并提示；必需文件缺失则失败。
- 至少一份需求或行为规格；只有 plan/todo 不能作为验收依据。
- status 为 approved/draft/unknown，是提供者声明的文档状态，程序不验证审批身份。草稿和未知状态会提示，由人工判断适用性。
- 支持 UTF-8 文本（Markdown、纯文本、JSON 等）。Word/PDF 要先转换为可评审文本。

```bash
npm run sdt:inputs
npm run sdt:review -- inputs
```

第一条收集原文、角色、版本、摘要、缺失项与提醒到 `input-snapshot.json`；第二条展示输入并产生确认令牌，随即停止。

阅读产物后，由本人确认，或在聊天中明确确认后由 agent 代录：

```bash
npm run sdt:confirm -- <当前阶段令牌> --reviewer "你的姓名" --note "确认内容及依据"
```

每阶段使用新令牌；确认不会自动执行下一阶段。

## 2. 生成并确认 Test Spec

输入确认后，agent 阅读全部输入，更新 `requirements.json` 并编写 `test-spec.json`：

| 内容 | 作用 |
|---|---|
| 来源与逐份分析 | 每份需求、spec、plan、todo 的用途和发现 |
| 目标、范围、范围外 | 确定本轮测什么、哪些不测 |
| 测试策略 | 根据业务与技术风险选择测试层级和方法 |
| 环境、账号、数据、依赖 | 定义执行准备要求 |
| 测试条件 | 稳定 ID、需求关联、原文引用、Given/When/Then、优先级 |
| 进入、退出、阻塞条件 | 规定就绪与结果判断原则 |
| 风险、冲突、未决问题 | 暴露分歧，等待澄清，不静默选边 |

需求和 SDD spec 用于行为预期；plan 用于依赖和技术风险；todo 用于交付范围与遗漏风险。任务勾选不代表通过，缺少开发任务也不应自动删除业务测试。

```bash
npm run sdt:spec
npm run sdt:review -- test-spec
```

程序校验原文引用、来源类型、输入摘要、需求覆盖、未决问题和已记录冲突，然后生成可读 Markdown。每条验收条件至少引用需求或行为规格，不能仅引用 plan/todo。语义分析及冲突识别仍由 agent 和人工完成，程序不保证自动找出全部矛盾。

有冲突时先列出双方原文和问题，请用户澄清。把实际处理决定写入 resolution 并设为 resolved 后，仍要提交整份 Test Spec 人工确认。

本次示例中六条需求拆成七条测试条件，REQ-003 的空邮箱、空密码分别覆盖。用例预期不因引入 Test Spec 改变。

## 3. 生成并确认用例

Test Spec 确认后才生成/修改 `cases.json`。每条用例都要有：

```json
{
  "id": "TC-002",
  "requirements": ["REQ-002"],
  "testConditions": ["TCOND-002"]
}
```

其余字段仍包含 title、precondition、kind 和 steps。未知需求、未知条件、关联不一致、条件漏测或未知执行动作会被拒绝。

```bash
npm run sdt:review -- cases
```

查看用例、前置、输入、预期、需求和条件覆盖，再人工确认。

## 4. 确认执行计划并执行

```bash
npm run sdt:review -- plan --mode fixed
# 人工确认本阶段新令牌后
npm run sdt:run -- --mode fixed
```

目标、版本、环境数据、浏览器、用例与步骤总数、证据策略须审阅。外部系统给两条命令都加 `--url http://目标地址`，且须满足当前用例的页面和数据契约，不能只改 URL 自动适配任意系统。

计划授权仅用一次；重跑、切换版本、缺陷验证或回归都要重新确认计划。旧的自动四轮 `sdt:verify` 已停用。

执行中逐条输出用例、中文操作描述、预期与实际、当前 URL、耗时、错误和证据。密码字段在普通输入日志中隐藏，截图与 Trace 仍可能包含页面数据。日志按北京时间显示，JSON 使用 UTC ISO 时间。浏览器内部操作连续执行，不在每次点击前弹窗。

## 5. 核查执行结果

```bash
npm run sdt:review -- execution --run outputs/<本轮目录>
```

展示需求 → Test Spec 条件 → 用例 → 结果与证据。自动报告默认待人工评审；确认表示证据已核查，不把失败改成通过。退出码：自动检查通过为 0，失败/错误为 1，阻塞/门禁为 2；非零时仍有报告，须阅读原因。

## 6. 确认最终结论

```bash
npm run sdt:review -- conclusion --run outputs/<本轮目录>
# 人工确认新令牌后
npm run sdt:finalize -- --run outputs/<本轮目录>
```

结果核查与最终结论分别确认。原始 run.json 不改写，人工结论单独保存。失败不能因完成评审变成通过；范围外事项仍未验证。

## 产物

| 文件 | 内容 |
|---|---|
| `artifacts/inputs.json` | 输入角色、路径、版本、状态及可选标记 |
| `artifacts/input-snapshot.json` | 当前原文和摘要 |
| `artifacts/requirements.json` | 需求提取与 BDD 条件 |
| `artifacts/test-spec.json` / `.md` | 可校验测试规格与可读稿 |
| `artifacts/cases.json` | 用例、需求及测试条件关联 |
| `artifacts/workflow.json` | 分阶段确认历史，保留旧版记录 |
| `outputs/<本轮>/progress.log` / `events.jsonl` | 详细文本日志与结构化事件 |
| `outputs/<本轮>/run.partial.json` / `run.json` | 进度快照和完整结果、条件矩阵、缺陷候选 |
| `outputs/<本轮>/test-spec.*` / `input-snapshot.json` | 本轮归档的测试依据 |
| `outputs/<本轮>/report.html` / `.md` | 自动报告和证据入口 |
| `outputs/<本轮>/evidence/*.png` / `*.zip` | 截图及 Playwright Trace |
| `outputs/<本轮>/final-review.json` / `conclusion.*` | 人工确认后的结论 |

查看 Trace：`npx playwright show-trace outputs/<目录>/evidence/TC-002.zip`。`artifacts/test-design.md` 是旧版用例快照，新流程以当前 Test Spec、cases.json 和评审输出为准。

## SDD 示例

可直接用于当前登录场景的一套输入已准备在 `sdd/login/`：

- `spec.md`：六条业务需求对应七条行为验收条件。
- `plan.md`：模块、接口、依赖、技术风险和复核顺序。
- `todo.md`：开发复核任务，全部状态待核实，不代表功能尚未实现或测试已通过。
- `inputs.json`：原始需求加上述三份草案的输入清单。

接入这套资料时，在项目根目录执行：

```bash
cp sdd/login/inputs.json artifacts/inputs.json
npm run sdt:inputs
npm run sdt:review -- inputs
```

随后等待人工输入确认，再由 agent 结合四份原文重新分析 Test Spec。输入切换后旧 Test Spec 摘要失效是预期行为，不能只改摘要沿用原来的来源分析。三份 SDD 文档都是待确认草稿。

以下为程序验证使用的隔离样例：

- `examples/inputs-with-sdd.json`：需求加 SDD spec/plan/todo 输入清单。
- `examples/test-spec-with-sdd.json`：结合四份输入的测试规格示例，inputDigest 是占位，需重新收集后由 agent 核查再填入。
- `examples/sdd/conflicting-spec.md`：故意构造的冲突样例，仅用于验证问题暴露与阻断。

这些是隔离样例，未加入当前真实输入。使用自己的 SDD 文档时在 inputs.json 登记实际路径，运行 sdt:inputs，再由 agent 分析，不能只替换摘要就认为已经理解了新文档。

## 确认与能力边界

输入文件、清单、可选文件出现/消失、Test Spec 或用例变化都会使相关确认失效。计划还绑定执行代码、依赖锁和目标；结果确认绑定证据和本轮依据副本。`sdt:status` 查看历史，不保证历史摘要仍有效。

本地 JSON 确认不是账号认证、防篡改审计或多人权限系统；聊天代录依靠 agent 遵守真实确认。Test Spec 中环境与策略为声明内容，程序不会自动执行任意自然语言准备规则。

需求分析和 Test Spec 由 agent 理解后编写；Node.js 负责校验与编排，Playwright 负责浏览器操作和断言。无独立 LLM API、数据库、任务平台或 browser-use 集成。

实现模块：inputs.mjs（输入）、test-spec.mjs（规格）、model.mjs（追踪与聚合）、workflow.mjs（确认）、progress.mjs（日志）、sdt.mjs（命令和执行）。源技能位于 skills/spec-driven-testing，已同步 OpenCode 副本。

借鉴 qe-requirements-validation 的可测试性、BDD、追踪和缺口分析，以及 acceptance-testing 的验收证据链；未调用 Agentic QE 平台，链接见技能。

## 验证实现

```bash
npm test
npm run test:browser
```

逻辑测试覆盖仅需求、完整 SDD 输入、可选缺失、非行为输入拒绝、引用与追踪、冲突阻断、摘要失效和阶段顺序。浏览器测试在临时目录使用明确标注的合成确认，验证正常、缺陷、环境阻塞与证据链，不代替项目真实人工确认。
