# 多轮人工交互与断点恢复

## 何时暂停

菜单/控件不明确、页面不同、权限或角色不足、数据不存在/状态不匹配、业务规则缺失、准备/清理的副作用不确定、CLI 不支持/调用失败、输出不能解析，都应停止当前动作。不要把这些情况一律归为产品缺陷。

先保存问题 JSON，例如放在 sessions/pilot/question.json：

```json
{
  "kind": "data",
  "question": "此用例需要一笔待审批订单；当前记录已完成。应使用已有哪类记录，还是由谁创建？",
  "resumePoint": "已进入订单列表，尚未点击提交；确认数据后重新抓取页面快照",
  "caseIds": ["TC-001"],
  "observed": "当前列表只有已完成记录",
  "notDone": "未新增、未修改、未提交任何订单"
}
```

kind 为 route、rule、data、operation、environment。

```text
node scripts/sdt-collab.mjs pause --session pilot --file sessions/pilot/question.json
```

展示问题后结束本轮。问一组有共同目的的小问题，不一次发整套背景表。不让用户发送密码；使用变量名或由人手动登录。

## 记录实际回答

用户之后回复后代录，注明影响：

```text
node scripts/sdt-collab.mjs answer --session pilot --question <ID> --by "用户（聊天确认，agent代录）" --text "实际答复" --impact data
```

impact 可以是 analysis、test-spec、context、cases、data 或 none。选择最早受影响的阶段；其后确认会失效。业务规则变化影响需求/规格；菜单路径或角色影响 context；已有用例的数据状态变化影响 data。none 仅适用于不改变已批准产物的操作性说明，不可用于绕过新规则/新数据的评审。

回答本身不等于确认恢复，也不自动改预期。先更新受影响产物，加载相应技能、完成记录并重新 review/confirm。保守地重新审阅后续产物，不无条件重跑已完成测试。

## 恢复

正式运行暂停后，问题都回答、相关产物重新确认，才能：

```text
node scripts/sdt-collab.mjs review --session pilot --stage resume
# 人确认新令牌后
node scripts/sdt-collab.mjs resume --session pilot
```

保留已有操作和证据，预算不归零，不重复提交已经成功的业务动作。恢复后先重新读取当前快照；旧 ref 可能失效。确认是否需要新数据/恢复业务状态，不能凭记忆从旧步骤继续。

## 背景探索和数据准备的独立动作授权

context 阶段探索前，或 cases 阶段之后准备数据时，先加载 playwright-cli 并 probe。为单个操作写 task，明确 effect 和目的。

```text
node scripts/sdt-collab.mjs review --session pilot --stage action --purpose exploration --task sessions/pilot/task.json --config config/playwright-cli.local.json
# 人确认后，执行同一个文件和参数
node scripts/sdt-collab.mjs cli --session pilot --purpose exploration --task sessions/pilot/task.json --config config/playwright-cli.local.json
```

数据准备使用 purpose=setup。授权仅用一次；文件变化重新确认。准备证据在 preparation/，不参与正式用例通过率。不要一次授权“随便探索整个系统”，也不要按上游示例自动 seed、truncate 或清理共享数据。
