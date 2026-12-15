# 内网现有 Playwright CLI 接入

不安装、下载、升级或锁定 CLI/浏览器。先复制 config/playwright-cli.example.json 为本机的 config/playwright-cli.local.json。

配置 command 为已有 CLI；例如 Windows 已安装路径的 playwright-cli.cmd。若是标准 npm shim，适配器读取 shim，转换为现有 node.exe + JS 入口直接调用，不通过 cmd.exe 拼接用户数据。无法解析的定制 shim 必须由人配置：command=现有 node.exe，prefixArgs=[现有 CLI JS 入口]。不会猜测入口或运行安装命令。

baseUrl 在本机填写，不放账号密码。allowedOrigins 只加入明确允许的其他站点。sessionArgs 默认 ["-s={session}"]，如实际 CLI 不同，需要结合 --help 确认后修改，不能盲用。secretEnv 为要隐藏的变量名列表。

```text
node scripts/sdt-collab.mjs probe --session pilot --config config/playwright-cli.local.json
```

probe 仅运行已有 CLI 的 --help/--version，保存实际帮助和能力。--version 不可用时如实记录，不要求某个版本。缺命令就暂停，不使用 npx 下载兜底。子命令参数不清楚时由人/agent先查看本机相应帮助，并记录；顶层命令存在不证明所有参数都支持。

## 正式执行

数据阶段已确认后额外提交 start：

```text
node scripts/sdt-collab.mjs review --session pilot --stage start
# 人确认后
node scripts/sdt-collab.mjs start --session pilot
```

编写任务文件，例如：

```json
{
  "operation": "snapshot",
  "args": [],
  "effect": "read",
  "caseId": "TC-001",
  "note": "核对页面状态，尚未提交业务操作"
}
```

```text
node scripts/sdt-collab.mjs cli --session pilot --task sessions/pilot/task.json
```

effect 对应已确认 allowedEffects。click 可能提交/删除/审批，不能一律标 read；依据当前快照和人的确认分类，不确定时暂停。eval/run-code 可以执行有副作用的代码，必须同样遵守已批准范围。此适配器是流程门禁，不是浏览器代码安全沙箱，不能凭它声称任意脚本已被隔离。

## 凭据

默认可由用户在本次有头会话中完成登录。需要变量输入时，用 args 对象引用，例如：

```json
{"operation":"fill","args":["当前确认的定位器",{"env":"SDT_PASSWORD"}],"effect":"input","caseId":"TC-001"}
```

在本机进程环境中设置变量，不把实际值写入任务文件、聊天或源代码。helper 不使用 shell 拼接，并对普通输出中的这些值脱敏。但是第三方 CLI 的进程参数、内部缓存、原始快照、截图和 Trace 仍可能包含输入或业务信息；不能保证这些由第三方生成的内容已脱敏。敏感环境优先人工输入，并按内网规则保存证据。

## 明确断言

当前机器断言要求本机 CLI 有 --raw，且 eval/run-code 返回纯 JSON：

```json
{
  "operation": "eval",
  "args": ["() => ({ path: location.pathname })"],
  "effect": "read",
  "caseId": "TC-001",
  "assertion": {"path":["path"],"equals":"/已确认的成功路径","covers":[0]}
}
```

预期来自已确认规格。若 --raw 不支持或实际返回封装文本，不能在输出中搜“成功”就算通过；暂停请求帮助/人工核查，不要求升级 CLI。

执行器返回证据 ID。用 result JSON 的 caseId/checkIds 引用本次真实断言，再 record。通过 covers 关联每条预期，全部预期有通过证据才能判整条用例通过。没有解析断言时，可记录 blocked/error，或走下述人工判定，不直接写机器 passed。

截图/Trace 生成的文件用 task.evidenceFiles 明确登记。文件必须在本次 runs/<ID>/ 下，且确实存在；它们与原始命令输出一起绑定结果确认。具体 --filename 参数先核对本机帮助。

完成操作后显式关闭本测试创建的命名会话，不用 close-all/kill-all 影响用户其他浏览器。关闭成功后 finish-run；再记录技能完成并请求 execution 核查。

## 缺少机器解析能力时的人工判定

用户可以核对当前运行的截图、快照和其他证据，对照每条 expected 明确作出判断。先写 JSON：

```json
{
  "caseId":"TC-001",
  "evidence":["sessions/pilot/runs/<ID>/evidence/<证据文件>"],
  "comparisons":[
    {"expectedIndex":0,"observed":"用户核对后的实际观察，不虚构","verdict":"passed"}
  ]
}
```

对照必须覆盖该用例的所有预期。执行器处于 running、没有待答问题时，提交：

```text
node scripts/sdt-collab.mjs review --session pilot --stage manual-result --file sessions/pilot/manual-result.json
# 停止，用户在后续明确确认逐项判定；再代录确认令牌
node scripts/sdt-collab.mjs manual-record --session pilot --file sessions/pilot/manual-result.json
```

确认后结果标记 source=human 并保存确认者和证据。它不是模型自判，也不是机器断言结果；汇总时必须区分两者。没有实际人工答复不得代录。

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
