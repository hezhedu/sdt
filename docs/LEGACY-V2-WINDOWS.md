# Windows x64 内网部署与配置

本包用于 Windows x64、内网 OpenCode/模型已就绪、已有 Chrome 和内网 npm 仓库的环境。它是源码部署包，依赖从内网 npm 安装；不是自带 Node.js/Chrome/模型的独立可执行程序。

## 1. 解压与安装

建议解压到 C:\tools\sdt。在 PowerShell 切换到该目录。预装受支持的 x64 Node.js 22 或更高版本（建议公司批准的 LTS 版本），以及受当前 Playwright 支持的 Windows/Chrome。

```powershell
node --version
node -p "process.arch"
.\windows\Install.ps1 -Registry 'https://你的内网npm仓库地址/'
```

脚本会检查 x64，重写 package-lock.json 中的公共 npm 下载地址为你指定的内网仓库，保留包完整性哈希，然后执行 npm ci。不会请求浏览器下载，不执行测试，不修改全局 npm 配置。

内网仓库必须能提供锁定版本的 @playwright/test、playwright、playwright-core 及适用依赖。仓库认证请使用你本机已有 npm 配置，不把 token 写入项目或仓库 URL。内网 CA 按公司标准安装；npm 可使用本机 cafile 配置，不建议关闭全局 TLS 校验。

PowerShell 策略阻止脚本时按公司规定允许本地脚本运行，也可参考脚本中的命令手动执行；不需要更改全局执行策略。npm 手动调用用 npm.cmd，可避免 npm.ps1 的执行策略问题。

## 2. 填写环境文件

安装后生成 config/intranet.local.json；它不需要传出内网。尚未安装时也可以手动复制：

```powershell
Copy-Item config\intranet.example.json config\intranet.local.json
notepad config\intranet.local.json
```

需要调整：

| 配置 | 填写方式 |
|---|---|
| name | 测试环境名称，例如 uat，不放密码 |
| baseUrl | 站点根地址，例如 https://test.example.internal:8443；不含 /app、查询参数或账号密码 |
| routes.login | 实际登录页完整站内路径，例如 /app/login |
| routes.success | 登录成功后的明确地址路径，例如 /app/home |
| routes.protected | 用于验证未登录访问控制的实际路径 |
| healthCheck.path | 可在登录前访问的检查路径，通常与登录页一致 |
| healthCheck.expectedStatuses | 环境检查允许的 HTTP 状态码，默认 [200]；确需允许 401 等时显式配置 |
| browser.channel | 保持 chrome，使用已安装 Chrome，不下载 Chromium |
| browser.headless | false 可看到浏览器，稳定后可设 true |
| timeouts | 操作、导航、断言及服务检查的超时，单位毫秒 |
| tls.ignoreHTTPSErrors | 默认 false；优先使用企业信任证书。仅在明确允许的测试环境可临时设 true，并在计划中审阅 |
| credentials.usernameEnv/passwordEnv | 保持 SDT_USERNAME、SDT_PASSWORD，保存的是变量名，不是值 |

非标准安装位置可在 browser 内增加：

```json
"executablePath": "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"
```

JSON 的 Windows 路径需写双反斜杠。配置支持 UTF-8 BOM，可使用 Windows 编辑器。应用部署在 /app 下时，把 /app 放进各 routes 和 healthCheck.path，baseUrl 仍只填写站点根地址。

expectUrl 当前为完整地址精确匹配：有查询参数时在路径中明确写出；动态 URL 或复杂 iframe 等场景需要额外适配，不能仅替换 URL 就认为所有登录流程可运行。

## 3. 本机设置账号密码

在准备执行测试的同一 PowerShell 中：

```powershell
. .\windows\Set-Credentials.ps1
```

脚本交互询问账号和密码；密码输入不回显，值不写入 JSON 或脚本。变量只在当前进程及其后续子进程中生效。不要用带真实密码的命令行录入，避免进入历史记录。

如果通过 OpenCode 执行，OpenCode 的工具进程也必须能读取这些变量。已经打开的客户端不会自动继承后来在 PowerShell 中设置的变量。可完全退出客户端后，从设置变量的 PowerShell 启动实际 OpenCode.exe：

```powershell
Start-Process -FilePath '你本机OpenCode.exe的完整路径' -WorkingDirectory (Get-Location).Path
```

确认旧进程完全退出，避免新启动被转交给旧客户端。也可以始终在当前 PowerShell 执行测试命令，由 OpenCode 负责需求与用例设计。测试完毕可清理：

```powershell
Remove-Item Env:SDT_USERNAME -ErrorAction SilentlyContinue
Remove-Item Env:SDT_PASSWORD -ErrorAction SilentlyContinue
```

## 4. 环境预检查

```powershell
.\windows\Run-Sdt.ps1 -Stage Doctor
# 等价命令（已设置凭据时）
npm.cmd run sdt:doctor -- --env config/intranet.local.json
```

检查 Node.js/平台、变量、Chrome 启动和配置的 HTTP 检查入口，不执行登录、不验证字段定位、不创建审批记录。浏览器请求使用环境的 TLS 配置；无需让 Node.js fetch 单独访问根地址。

## 5. 配置真实业务与页面定位

包内需求、SDD 和用例是本地演示样例。先把你们需求以及可选 spec/plan/todo 放入项目，编辑 artifacts/inputs.json，按技能走输入确认 → Test Spec 确认 → 用例确认。

请 OpenCode 读取 config/cases.intranet.example.json 学习变量和定位写法，再为真实业务生成用例；模板中的需求/条件 ID 和页面定位是占位，不要原样覆盖运行。

可执行步骤写法：

```json
{ "action": "goto", "pathFromConfig": "login" }
{ "action": "fill", "label": "用户名", "valueFromEnv": "SDT_USERNAME" }
{ "action": "fill", "selector": "input[name='password']", "valueFromEnv": "SDT_PASSWORD" }
{ "action": "click", "role": "button", "name": "登录" }
{ "action": "expectUrl", "pathFromConfig": "success" }
```

上述每一行是独立步骤对象。label 与页面可访问标签对应；没有合适标签时用 selector 的 CSS 定位。click 可用 role/name 或 selector。expectText 可用 role 或 selector；expectBodyText 可以使用 textFromEnv 检查页面账号。path/value/text 与对应引用字段不能同时配置。

错误密码、不存在账号可分别使用 SDT_INVALID_PASSWORD、SDT_UNKNOWN_USERNAME 等自定义变量；执行前也需在同一进程设置。空输入场景直接保留 value 为 ""，不使用空环境变量。

角色、文本、CSS 选择器需要在内网根据真实页面确认；本包无法预先知道你们系统的 DOM。只定义符合真实需求的成功/失败标准，不沿用演示的“欢迎回来”和 /dashboard。

## 6. 人工确认后执行

输入、Test Spec 和用例确认之后，才提交环境执行计划：

```powershell
.\windows\Run-Sdt.ps1 -Stage Plan
# 展示计划后，按输出的新令牌，由本人确认
npm.cmd run sdt:confirm -- '<令牌>' --reviewer '你的姓名' --note '确认本次环境、用例范围及执行计划'
# 再执行
.\windows\Run-Sdt.ps1 -Stage Run
```

环境文件、账号身份、输入、用例或代码改变后，相关计划确认失效。密码及其他变量值不会写入批准记录；更换测试数据或密码后也应主动重新提交计划。每个计划仅执行一次。

执行结果和结论继续分别确认：

```powershell
npm.cmd run sdt:review -- execution --run outputs/<本轮目录>
# 确认结果令牌后
npm.cmd run sdt:review -- conclusion --run outputs/<本轮目录>
# 确认结论令牌后
npm.cmd run sdt:finalize -- --run outputs/<本轮目录>
```

后续结果核查不要求重新输入密码，但环境文件和证据必须仍然匹配。--env 和 --url 不能同时使用。外部环境默认 mode=fixed 是遗留演示模式参数，不代表你们系统的真实构建版本；真实版本需在 Test Spec/计划说明中记录。

## 7. 日志与本地数据

普通过程日志和执行结果会对已引用的环境变量值脱敏；账号身份仅以摘要绑定计划。原始需求、文档、截图、HTML 内容和 Playwright Trace 仍可能包含业务数据，Trace 可能包含输入操作，包括凭据。它们仅在内网本地保存，按公司测试证据要求管理，不把日志脱敏当成截图/Trace 已脱敏。

config/*.local.json、.npmrc、历史 outputs、确认账本、node_modules 和本机 .venv 不包含在发布包中。新机器从全新审批状态开始。包内有演示账号的公开样例值，不是你们系统的凭据。

## 8. 验证与常见问题

```powershell
npm.cmd test
npm.cmd run test:browser
```

浏览器集成检查会启动本地登录演示，使用临时目录和合成确认，不会连接你的系统。真实环境检查另用 Doctor。

| 问题 | 检查 |
|---|---|
| npm 安装 401/403 | 内网仓库认证、允许的锁定版本、包缓存是否齐全 |
| Chrome 找不到 | 安装位置；配置 executablePath |
| 缺少 SDT_USERNAME/SDT_PASSWORD | 变量是否在执行器进程中设置，客户端是否继承 |
| 环境检查状态码不符合 | 改为适合的登录前检查路径/状态码，不要误用受保护首页 |
| HTTPS 证书错误 | 企业 CA 信任；仅经允许时使用环境级 ignoreHTTPSErrors |
| 元素找不到 | 用例标签、角色或 CSS 与真实页面是否一致，是否需要 iframe 等扩展 |
| 登录后 URL 不匹配 | 实际路径前缀、重定向、查询参数是否已反映到用例 |
| 提示确认已失效 | 重新展示变更后的产物或执行计划，不能手改摘要绕过 |

本版本在开发主机验证了跨平台 JavaScript、配置/变量与 Chrome 集成；PowerShell 和 Windows 实机行为需在你们 Windows 环境做首次验收。包不提供 Windows 系统软件或内网模型服务。
