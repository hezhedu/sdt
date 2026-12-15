# 阶段作业、产物和完成标准

所有文件放在 sessions/<会话>/，模板由 init 建立；不要改写 artifacts 下已有历史审批。原始输入在项目内登记到 artifacts/inputs.json，保持 requirements / sdd-spec / sdd-plan / sdd-todo / reference 角色，可选文件不存在时明确跳过。

## 公共命令

`node scripts/sdt-collab.mjs review --session <会话> --stage <阶段>` 展示产物并产生令牌，然后停止。

用户在之后的聊天明确确认后，才能代录：

`node scripts/sdt-collab.mjs confirm --session <会话> --token <令牌> --by "用户名称（聊天确认，agent代录）" --note "引用实际确认内容"`

也可用户本人在终端确认。文件/关联背景变化使确认失效；本地文件不是身份认证或防篡改审批系统。

## 1. analysis

加载 test-planning，必读 references/workflow-templates.md。取需求发现、场景分解和覆盖方法；不要为了套用 sprint 模板索要无关的排期或构造人员估算。

requirements.json 包含 objective、source、sourceSha256、requirements、unchangedBehaviors、changeImpact、assumptions、openQuestions。主来源必须在 input-snapshot 中；每条需求有 id/title/given/when/then/risk/sourceRefs，引用为 `{sourceId, quote}`，quote 必须在原文出现。

完成标准：本次变化、保持行为、可测预期和需求本身的歧义已确认；不可测业务规则先问人，技术/页面背景未知不伪造。

## 2. test-spec

加载 test-planning，必读 references/workflow-templates.md。test-spec-draft.json 字段与之前 Test Spec 格式兼容：id/title/version/objective/inputDigest、sourceAnalysis、scope.in/out、strategy、environment、criteria.entry/exit/blocked、risks、conditions、conflicts、openQuestions。

condition 字段：id、title、requirementIds、sourceRefs、given/when/then、level、automation、priority。来源至少包含需求/行为规格，不能只有 plan/todo。

草案允许明确的背景未知项和未解决冲突，但不能把它们伪装成已确认预期。确认仅表示“方向可用于补背景”，不授予执行权限。

## 3. context

加载 qa-project-context，必读 references/examples.md。优先读取已存在的 .agents/qa-project-context.md；仅记录有证据的技术/业务事实，没有源码或 CI 信息就写未知，不虚构技术栈。不要求为了单条功能测试一次回答整份通用问卷。

有界探索另加载 exploratory-testing 与 playwright-cli。exploratory-testing 的 references/session-templates.md、heuristics-and-automation.md 用于明确任务、记录观察和复盘；不要把探索自动算进通过率。

context.json：

- facts：`{id,text,sourceType:"human|document|observation",source}`。
- journeys：`{id,requirementIds,steps:[已确认的业务操作路径]}`。
- questions：`{question,resolution}`；关键问题未解决不能继续。
- relatedModules、unchangedBehaviors，以及可选 projectContextFile。

将本轮相关信息同步到 context.json，保留来源。最终修订稿另存 test-spec.json，必须去除未解决的预期和背景冲突。context 阶段同时确认背景和修订稿，不改已经批准的 draft 文件。

完成标准：路径、必要角色与状态规则可用；实际账号/数据实体的就绪度在 data 阶段确认，不提前声称可执行。

## 4. cases

加载 test-case-management，必读 references/linting.md、import-and-traceability.md。明确存储工具是“本地文件”，只使用用例解剖、批量编写、去歧义和追踪部分；不调用外部平台 API。

cases.json 的 cases 每条包含 id/title/precondition、requirements、testConditions、steps 和 expected。steps 是业务步骤 `{action:"明确动作",expected:"可观察结果"}`，不要求永久保存页面 ref 或写固定自动化脚本。运行时由 CLI 快照选择控件。

完成标准：所有测试条件有用例；每步可理解，预期可观察，路径来自已确认背景。执行器未知能力不伪装成自动化覆盖。

## 5. data

加载 test-data-management，必读 references/seeding-and-synthetic.md。先选择现有或人工准备方法，已有 API/页面准备要逐项确认。上游的工厂和数据库示例不是安装或改数据的授权。

data.json：readiness=ready/not-ready，datasets、notRequired、questions。dataset 字段：id、caseIds、owner、method(existing/manual/ui/api)、reference（本机对象/变量引用）、preconditions、state、evidence、cleanup.policy/instructions。不可清理的账务/流程数据记录其台账和影响，不默认删除；共享账号也不删除。

每个用例要么有 ready 数据，要么在 notRequired 中记录 `{caseId,reason}`。数据证据包括人工确认原文引用、对象状态记录、页面/接口证据。程序能检查结构，不能证明人声明的数据状态是真的，因此数据确认必须展示具体证据。

execution-plan.json：cliConfig、allowedEffects、maxSteps、maxCliTimeMs、dataSetupBoundary。允许效果为 read、navigate、input、create、update、submit、delete、approve。预算计算的是 CLI 调用步数与累计调用耗时，不是人的等待时间。计划必须列出允许提交或变更的对象/范围；不确定效果就询问。

需要 probe 产物，确认当前命令能力；不会安装任何工具。

## 6. execution

加载 playwright-cli，必读 references/session-management.md、references/running-code.md。正式执行额外的 start 审批防止“数据确认就直接操作”。start 创建唯一命名会话与 runs/<ID>/run.json。

每条 task 用 CLI 适配器执行，保存退出码、输出、耗时、目的和关联用例。机器断言必须是 eval/run-code 在 --raw 下返回的纯 JSON，指定 path、equals，以及 covers（本断言验证的用例 expected 零起始索引）。不允许在整段 CLI 输出里搜索成功文案判断通过。输出解析失败自动暂停。

用 record 输入 `{caseId,checkIds:[对应CLI证据ID]}` 自动判定 passed/failed；缺机器证据时先记录 blocked/error，或走 manual-result 的独立人工判定；不得直接声明机器通过。finish-run 不把未执行用例补成通过。

暂停/恢复见 interaction.md。运行结束后 skill-finish，再 review execution，明确未测、失败、错误、阻塞与数据/环境原因。原始结果不可由报告技能修改。

## 7. summary

执行结果确认后运行 prepare-summary，生成真实统计。依次加载 qa-metrics（references/dashboards.md）和 qa-report-humanizer（references/filler-blocklist.md）。只采用实际可算的指标；无代码覆盖、缺陷分母、历史记录时明确未知，不发明目标和趋势，不安装 dashboard。

填 summary.json 的 conclusion、remainingRisks、accepted，以及 summary.md。runId/counts 必须与原始结果一致；有任何未通过项不能 accepted=true。

报告至少覆盖：结论限定、已测/未测、真实统计与分母、关键失败/阻塞、证据路径、环境/数据问题、残余风险与下一步。人确认 summary 后 finalize 归档。
