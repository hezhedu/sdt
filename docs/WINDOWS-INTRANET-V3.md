# Windows 内网版 V3：已有 Playwright CLI，七阶段协作

适用：OpenCode 和内网模型已就绪，已有 playwright-cli.cmd、node.exe 和浏览器。此包不重新安装这些工具，不锁定 CLI 版本，没有 Playwright SDK npm 依赖，也不需要执行 npm ci。旧版 Install.ps1、固定步骤 SDK 运行器和审批文件不在本包中。

## 1. 解压并配置现有入口

解压后用 OpenCode 打开含 package.json、scripts、.opencode 的 sdt-cli-collab 目录。不要把 SDK 旧包覆盖到新版目录，也不覆盖内网 OpenCode 的模型配置。

如果 node 已在 PATH：

```powershell
.\windows\Prepare-Cli.ps1 -CliPath '你现有的playwright-cli.cmd完整路径'
```

node 不在 PATH 时，可指定已有 node.exe：

```powershell
.\windows\Prepare-Cli.ps1 -NodePath 'C:\现有工具目录\node.exe' -CliPath 'C:\现有工具目录\playwright-cli.cmd'
```

脚本只检查 Node 可运行并首次生成本机配置，不执行安装/升级。若公司策略不允许 PowerShell 脚本，手动复制 config/playwright-cli.example.json 为 config/playwright-cli.local.json 再编辑即可，不必修改全局执行策略。

下面命令里的 node 也可替换为 `& 'C:\现有工具目录\node.exe'`。npm run sdt 只是 node scripts/sdt-collab.mjs 的快捷方式，不需要安装 npm 依赖。辅助记录程序使用 Node.js 18+ 内置 API；现有 Node 22 可以直接用，CLI 本身按内网环境实际版本运行。

## 2. 本机环境配置

编辑 config/playwright-cli.local.json：

```json
{
  "command": "C:\\现有工具目录\\playwright-cli.cmd",
  "prefixArgs": [],
  "baseUrl": "https://你们的测试站点",
  "allowedOrigins": [],
  "sessionArgs": ["-s={session}"],
  "timeoutMs": 30000,
  "secretEnv": ["SDT_USERNAME", "SDT_PASSWORD"]
}
```

baseUrl 不填写密码。跨站点跳转只有明确需要时加入 allowedOrigins。sessionArgs 必须与本机 --help 一致；CLI 未支持的命令不会被当成可用。

标准 npm .cmd shim 会被读取并安全转换成“现有 Node + JS 入口”的直接进程调用。若定制 shim 无法解析，改为：

```json
{
  "command": "C:\\现有工具目录\\node.exe",
  "prefixArgs": ["C:\\现有工具目录\\node_modules\\实际CLI包\\实际入口.js"],
  "baseUrl": "https://你们的测试站点",
  "sessionArgs": ["-s={session}"],
  "timeoutMs": 30000,
  "secretEnv": ["SDT_USERNAME", "SDT_PASSWORD"]
}
```

实际 JS 路径从你们已有 .cmd 内容或工具维护人员处确认，不需要把安装路径发给我们。不要照抄一个猜测的包路径。

## 3. 在 OpenCode 发起流程

可直接发：

> 加载项目 spec-driven-testing 技能，按 V3 七阶段流程验证这次存量功能变更。使用我已有的 Playwright CLI，不安装、不升级、不锁定版本。先检查输入和已有会话，展示需求分析后停下来等我确认。业务背景、操作路径和数据不清楚时分次问我，不要猜。每阶段实际加载专项技能与参考文件并记录产物；执行期间持续展示步骤、观察、断言和证据。

主技能位于 .opencode/skills/spec-driven-testing/SKILL.md，另有 8 个可直接加载的原始专项技能和参考文件。OpenCode 应先使用它的原生 skill 机制；辅助加载器同时读取准确原文并形成使用记录。原生机制不可用时使用本地加载器，记录机制明确写 local-file-loader，不伪称调用了原生工具。

## 4. 新建会话与读取输入

将需求及可选 SDD 文件登记到 artifacts/inputs.json，使用原来的 role 和 optional 字段。然后由 OpenCode 执行：

```powershell
node scripts/sdt-collab.mjs init --session pilot --manifest artifacts/inputs.json
node scripts/sdt-collab.mjs status --session pilot
```

会话放在 sessions/pilot，不覆盖历史 artifacts。输入内容变化后，本轮确认失效；保留原会话，新建一个对应变更的会话重新分析。

七阶段依次是：analysis、test-spec、context、cases、data、execution、summary。Test Spec 初稿保留在 test-spec-draft.json；补背景后的修订稿另存 test-spec.json。初稿批准只表示方向可继续，不能跳过背景、数据与执行确认。

## 5. 直接使用专项技能

OpenCode 按主技能路由，实际加载这些来源：

| 阶段 | 技能 |
|---|---|
| 需求分析与 Test Spec | test-planning 的需求分解、覆盖和计划部分 |
| 业务背景 | qa-project-context；必要时 exploratory-testing |
| 用例 | test-case-management 的本地用例与追踪部分 |
| 数据 | test-data-management 的现有/人工/隔离/清理策略 |
| 浏览器操作 | 微软 playwright-cli |
| 汇总 | qa-metrics、qa-report-humanizer |

这是直接加载的 MIT/Apache-2.0 技能，不是重写一份同名描述。必要引用一并离线包含；原文完整保留。发现前期候选中文技能有非商业许可后，此企业内网包未纳入它们。来源及文件摘要在 skills/third-party-sources.json。

用例管理不要求 TestRail/Xray；数据准备不要求新数据工厂/数据库工具；指标技能不要求新 dashboard。主技能只路由适用部分，用户的现有工具和操作授权优先。

阶段产物及必读参考见主技能 references/stages.md。加载命令示例：

```powershell
node scripts/sdt-collab.mjs skill-load --session pilot --stage analysis --skill test-planning
node scripts/sdt-collab.mjs skill-reference --session pilot --use '<调用ID>' --file references/workflow-templates.md
# 按技能完成 requirements.json 后
node scripts/sdt-collab.mjs skill-finish --session pilot --use '<调用ID>' --note '实际完成的工作'
node scripts/sdt-collab.mjs review --session pilot --stage analysis
```

每个 review 展示产物并产生令牌，然后退出。用户明确确认后本人执行，或由 agent 引用真实回复代录：

```powershell
node scripts/sdt-collab.mjs confirm --session pilot --token '<令牌>' --by '你的姓名' --note '确认的内容与依据'
```

不得在同一轮展示后自行确认，也不能让一次“开始”批准全部阶段。本地记录不是身份认证或防篡改审计。

## 6. 探测已有 CLI

```powershell
node scripts/sdt-collab.mjs probe --session pilot --config config/playwright-cli.local.json
```

只运行已有 CLI 的 --help 和可选 --version，保存实际输出。不把某个版本号设为准入条件，不执行 npx 下载或 install-browser。顶层命令存在不代表所有参数都支持；不清楚时先查看本机子命令帮助。

当前已有 CLI 可通过 open --browser=msedge 等参数选择浏览器，但参数必须由本机帮助确认。本包不把浏览器版本或通道写死。

## 7. 背景、路径和数据的多轮确认

遇到未知，OpenCode 写问题并 pause；说明当前页面、已做和未做、问题、影响与恢复点。用户回答后 answer 指定影响阶段，修改相关产物，重新加载技能并确认。

```powershell
node scripts/sdt-collab.mjs pause --session pilot --file sessions/pilot/question.json
node scripts/sdt-collab.mjs answer --session pilot --question '<问题ID>' --by '用户' --text '用户实际答复' --impact data
```

impact 可为 analysis/test-spec/context/cases/data/none。none 只适用不改变已确认事实的操作说明，不可用于绕过业务变化。问题未回答就不能继续 CLI 操作。

context 或 data 准备时的浏览器动作要独立提交 action 确认，目的分别为 exploration/setup。每个准备授权只使用一次，准备记录不计入正式通过率。任何创建、修改、提交、删除、审批等动作要写明确 effect；不确定先问人。

详细字段及命令见主技能 references/interaction.md。数据可以由人创建，或引用已有记录，不假设有 DB/API 权限。数据所有者、状态、依赖、证据和清理边界要确认；不会自动删除共享记录。

## 8. 正式测试与暂停恢复

数据和执行范围确认后，再提交独立 start 确认：

```powershell
node scripts/sdt-collab.mjs review --session pilot --stage start
# 确认后
node scripts/sdt-collab.mjs start --session pilot
```

agent 根据当前快照写 task 文件，再 cli 调用。默认独立命名会话；预算限制调用步数与累计 CLI 耗时。预算不足/命令失败/输出异常时暂停，不静默重试。

恢复前先解决问题、更新受影响产物并重新确认，然后 review resume → 人工确认 → resume。已有步骤、证据和预算保留，不重复提交成功业务动作。恢复后重新读取快照，不沿用陈旧元素 ref。

## 9. 判定与报告

机器断言必须来自本次 eval/run-code 的纯 JSON 返回；通过 covers 对应全部 expected，不能只让一个检查通过就把整条用例记为通过。不解析成功文案，也不把“CLI 命令执行成功”当测试成功。

若实际 CLI 不支持解析，先标阻塞，或提交截图/快照和逐项预期对照，走 manual-result 独立人工确认。manual-record 保存 source=human、确认人和证据，不伪装为机器结果。

结束后 finish-run，记录执行技能完成，review execution 并人工核查。再 prepare-summary，加载两个汇总技能，补写 summary.json/summary.md，review summary 并确认，最后 finalize。

统计和原始结果不能由报告技能改写；未执行、失败、错误、阻塞均不能变成全通过。机器判定与人工判定在结果明细中分开，探索/数据准备不算测试。

## 10. 凭据与本地证据

优先由用户在有头浏览器的本测试会话中完成登录。不要求密码发到聊天。变量输入时任务参数用 {"env":"SDT_PASSWORD"}，变量由本机进程设置，可沿用 windows/Set-Credentials.ps1。OpenCode 必须从已设置变量的父进程启动，既有客户端不会自动继承。

helper 不使用 shell 拼接参数，并对普通命令输出隐藏已配置的秘密变量。但第三方 CLI 进程参数、内部缓存、快照、截图和 Trace 可能包含输入/业务数据，按内网规则保管，不能宣称它们都已脱敏。

全部运行记录在 sessions/<会话>/，不要发送到外网。新包不带真实目标、凭据、既有用户审批或 SDK 依赖。

## 11. 验证与限制

```powershell
npm.cmd test
```

不安装依赖，协议测试用隔离目录、模拟 CLI 和明确标注的合成确认，不访问你们系统。真实 CLI 冒烟测试可设置 SDT_LIVE_CLI_CONFIG 为本机已有 CLI 配置文件后运行 npm.cmd run test:cli；它只启动包内本地演示，需允许监听本机端口和打开浏览器，不会使用你们测试地址。

开发机已使用现有 CLI + 本机 Chrome 验证操作、断言和截图；尚未拿到你们内网 --help 输出，Windows .cmd 与实际命令集合仍需现场首轮核对。无法兼容时保留帮助和失败证据再适配，不能自行升级工具。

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
