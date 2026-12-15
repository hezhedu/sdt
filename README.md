# SDT V3：面向存量系统的七阶段协作测试

需求分析 → Test Spec 初稿 → 业务背景与修订规格 → 测试用例 → 测试数据准备 → 测试执行 → 结果汇总。

每个阶段必须人工确认；阶段内可以多次补问路径、角色、业务规则和数据，保存断点，确认后恢复。用户观察、人确认、文档预期和 agent 假设分开记录。

本版本直接加载离线原始技能，并使用已有 Playwright CLI。不安装 Playwright SDK/浏览器，不要求锁定 CLI 版本，没有运行时 npm 依赖。历史 V2 SDK 实现保留在源码中供复核，但不在新 CLI-only 包中发布，也不作为默认入口。

## 内网上手

完整说明：[Windows 内网 V3](docs/WINDOWS-INTRANET-V3.md)。

1. 解压新包，OpenCode 打开含 .opencode 的项目根目录。
2. 复制 config/playwright-cli.example.json 为 config/playwright-cli.local.json，填写已有 CLI 和本机测试地址。
3. 在 artifacts/inputs.json 登记需求及可选 SDD 产物，不发送账号密码。
4. 让 OpenCode 加载 spec-driven-testing，先分析需求、展示产物并等人工确认。

可发给 OpenCode：

> 使用项目 spec-driven-testing 技能，按七阶段流程测试这次存量功能变更。使用我已有的 Playwright CLI，不安装、升级或锁版本。每阶段实际加载专项技能和参考资料。背景、路径、权限和数据不清楚就分次问我，保存恢复点。先展示需求分析后停止，等我确认。

命令入口是 `node scripts/sdt-collab.mjs`，或 `npm run sdt -- ...`（无需 npm install）。

```text
node scripts/sdt-collab.mjs init --session pilot --manifest artifacts/inputs.json
node scripts/sdt-collab.mjs probe --session pilot --config config/playwright-cli.local.json
node scripts/sdt-collab.mjs status --session pilot
```

init 只创建空白产物和输入快照，不代替模型做需求分析；probe 只检查已有帮助，不执行安装或登录。

## 直接复用的技能

| 阶段 | 原始技能 |
|---|---|
| 需求分析 / Test Spec | test-planning（需求分解、覆盖与计划部分） |
| 业务背景 | qa-project-context；需要时 exploratory-testing |
| 用例 | test-case-management（本地文件模式） |
| 数据 | test-data-management（按实际选择现有/人工/页面/已有API） |
| 浏览器 | 微软 playwright-cli |
| 汇总 | qa-metrics + qa-report-humanizer |

共 8 个原始专项技能，连同 LICENSE 和本地 references 放在 skills/ 与 .opencode/skills/。来源和原始文件摘要见 skills/third-party-sources.json。采用 MIT 与 Apache-2.0；前期发现有非商业限制的其他候选没有纳入企业内网包。

主技能：[SKILL.md](skills/spec-driven-testing/SKILL.md)。它要求 OpenCode 显式加载专项技能；本地 skill-load/skill-reference 加载器实际读取原文并记录摘要、采用部分和产物。不把参考链接或一条声明当成已执行技能。记录证明文件读取和关联，不自动证明模型遵守全部语义要求。

## 运行记录

每个 sessions/<会话>/ 含需求、Test Spec 草案/确认稿、context、cases、data、execution-plan，另有：

- approvals.json：按内容摘要记录阶段、具体准备操作、执行开始/恢复与人工判定的确认。
- skill-uses.json：实际读取的技能、参考与产物摘要。
- interactions.json：多轮问题、真实答复、影响阶段与恢复点。
- cli-probe.json：已有 CLI 实际版本、帮助与能力，不强制版本匹配。
- preparation/：背景探索/数据准备证据，不计入正式通过率。
- runs/<ID>/：正式命令输出、断言、截图/Trace 引用和用例结果。
- execution.json/.md、summary.json/.md、final-review.json：自动记录、技能整理与人工最终结论。

示例在 examples/collab，字段与完整作业流程在主技能 references/。不要原样冒用演示背景为真实系统事实。

## 结果判定

CLI 成功不等于用例通过。机器判断要求纯 JSON 返回、真实断言 ID 和全部预期覆盖。解析能力不足时阻塞或通过 manual-result 由人逐项确认，结果标 source=human，不能伪称机器通过。

预算、站点和 effect 有明确范围；此工具是本地流程门禁，不是任意浏览器脚本的安全沙箱，也不提供身份认证或防篡改审计。截图、快照、Trace 可能包含业务和输入数据，按内网规则保管。

## 验证和打包

```text
npm test
npm run package:intranet
```

逻辑测试无需网络或 npm 依赖。真实 CLI 测试是可选的 `npm run test:cli`，需要 SDT_LIVE_CLI_CONFIG 指向本机已有 CLI，默认不假定安装位置，测试只使用本地演示。

新包为 dist/sdt-v3-cli-collab-intranet.zip，带技能、参考、许可证、样例、Windows 配置说明，不含真实会话/配置/凭据/历史确认、node_modules、SDK或浏览器。V2 文档在 docs/LEGACY-V2-*，不随 V3 包分发。

## 离线 HTML 总结与关键证据截图

在数据阶段确认 read 权限、截图范围与调用预算，核对本机 screenshot 支持 --filename。正式执行时，每个可截图用例在关键结果页截取一张，失败或阻塞时优先保留异常现场，在离开页面、暂停或关闭会话前完成。避开密码、令牌和敏感页面。已暂停时按原流程恢复，不能绕过确认。无法截图时记录原因到 summary.md，不能补造证据。

将下面的任务写到会话下的 task.json，替换用例编号与说明，使用原有 cli 命令执行。空 args 会自动分配本次运行下唯一 PNG 文件名并登记附件。自定义参数仍按原方式用 evidenceFiles 登记。

```json
{"operation":"screenshot","args":[],"effect":"read","caseId":"TC-001","note":"提交后的结果页"}
```

```powershell
node scripts/sdt-collab.mjs cli --session pilot --task sessions/pilot/task.json
```

review --stage summary 自动生成 sessions/<会话>/summary.html 预览，人工确认后 finalize 根据已确认的输入重新生成正式版。单文件离线打开，按用例嵌入本轮已登记的 PNG、JPEG、WebP 和人工判定截图。只登记关键截图。图片随 HTML 一同携带，按内网证据要求保管。历史已确认会话可再次 finalize 生成报告，未采集的截图不能事后恢复。
