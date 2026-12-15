import fs from 'node:fs/promises';
import path from 'node:path';

export function describeStep(s) {
  switch (s.action) {
    case 'goto': return `打开页面 ${s.pathFromConfig ? 'routes.' + s.pathFromConfig : s.path}`;
    case 'fill': return `填写「${s.label ?? s.selector}」：${s.valueFromEnv ? '[环境变量 ' + s.valueFromEnv + '，值已隐藏]' : /密码|password|secret|token/i.test(s.label ?? s.selector) ? '[已隐藏]' : s.value}`;
    case 'click': return `点击 ${s.selector ?? s.role + '「' + s.name + '」'}`;
    case 'expectText': return `检查 ${s.selector ?? s.role} 包含文本「${s.textFromEnv ? '[环境变量 ' + s.textFromEnv + ']' : s.text}」`;
    case 'expectBodyText': return `检查页面包含文本「${s.textFromEnv ? '[环境变量 ' + s.textFromEnv + ']' : s.text}」`;
    case 'expectUrl': return `检查页面地址为 ${s.pathFromConfig ? 'routes.' + s.pathFromConfig : s.path}`;
    case 'expectHidden': return `检查 ${s.selector ?? s.role + '「' + s.name + '」'}不可见`;
    default: return s.action;
  }
}

export function createProgress(dir, scrub = value => value) {
  let chain = Promise.resolve();
  return {
    log(event, message, detail) {
      const record = scrub({ time: new Date().toISOString(), event, message, ...(detail === undefined ? {} : { detail }) });
      const line = `[${new Date(record.time).toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}] [${record.event}] ${record.message}${record.detail === undefined ? '' : '\n    ' + JSON.stringify(record.detail)}`;
      console.log(line);
      chain = chain.then(async () => {
        await fs.appendFile(path.join(dir, 'progress.log'), line + '\n');
        await fs.appendFile(path.join(dir, 'events.jsonl'), JSON.stringify(record) + '\n');
      });
      // 立即注册拒绝处理，最终由 flush 向调用者报告写入错误。
      chain.catch(() => {});
    },
    flush() { return chain; }
  };
}
