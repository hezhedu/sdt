import fs from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { read, sha, now, nonempty } from './common.mjs';

export const operations = ['open', 'goto', 'snapshot', 'find', 'click', 'dblclick', 'fill', 'type', 'press', 'select', 'check', 'uncheck', 'upload', 'hover', 'eval', 'run-code', 'screenshot', 'tracing-start', 'tracing-stop', 'close', 'tab-list', 'tab-select', 'state-save', 'state-load'];
export const effects = ['read', 'navigate', 'input', 'create', 'update', 'submit', 'delete', 'approve'];

export async function configuration(file) {
  const bytes = await fs.readFile(file), config = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  if (!nonempty(config.command)) throw new Error('CLI 配置必须指定现有 command；不会安装或下载工具');
  if (!Array.isArray(config.prefixArgs ?? [])) throw new Error('prefixArgs 必须为参数数组');
  if (config.baseUrl) {
    const url = new URL(config.baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.hostname.endsWith('.invalid')) throw new Error('请配置真实 HTTP(S) baseUrl，不含账号密码');
  }
  return { ...config, file, digest: sha(bytes), prefixArgs: config.prefixArgs ?? [], timeoutMs: config.timeoutMs ?? 30000, sessionArgs: config.sessionArgs ?? ['-s={session}'] };
}

export async function resolveShim(file, node = process.execPath) {
  const text = await fs.readFile(file, 'utf8');
  for (const match of text.matchAll(/"([^"\r\n]+\.m?js)"/g)) {
    const token = match[1];
    if (!/^%(?:~dp0|dp0%)/i.test(token)) continue;
    const relative = token.replace(/^%(?:~dp0|dp0%)[\\/]*/i, '').replaceAll('\\', path.sep);
    const entry = path.resolve(path.dirname(file), relative);
    try {
      await fs.access(entry);
      let executable = path.join(path.dirname(file), 'node.exe');
      try { await fs.access(executable); } catch { executable = node; }
      return { command: executable, prefixArgs: [entry] };
    } catch {}
  }
  throw new Error('无法安全解析此 .cmd 入口。请将 command 配为现有 node.exe，prefixArgs 配为 CLI 的 JS 入口；不通过 cmd.exe 拼接业务参数');
}

export async function launchInfo(config) {
  if (process.platform !== 'win32') return { command: config.command, prefixArgs: config.prefixArgs };
  let command = config.command;
  if (!path.isAbsolute(command) && !command.includes('/') && !command.includes('\\')) {
    const found = await processCall('where.exe', [command], 10000);
    if (found.code !== 0) throw new Error('找不到配置的 CLI，请填写绝对路径');
    command = found.stdout.trim().split(/\r?\n/)[0];
  }
  if (/\.(?:cmd|bat)$/i.test(command)) {
    const resolved = await resolveShim(command);
    return { command: resolved.command, prefixArgs: [...resolved.prefixArgs, ...config.prefixArgs] };
  }
  return { command, prefixArgs: config.prefixArgs };
}

export function processCall(command, arguments_, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, arguments_, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', timedOut = false, oversized = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    const append = (name, chunk) => {
      if (name === 'stdout') stdout += chunk; else stderr += chunk;
      if (stdout.length + stderr.length > 2_000_000) { oversized = true; child.kill(); }
    };
    child.stdout.on('data', data => append('stdout', data)); child.stderr.on('data', data => append('stderr', data));
    child.on('error', e => { clearTimeout(timer); reject(e); });
    child.on('close', code => { clearTimeout(timer); resolve({ code: code ?? -1, stdout, stderr, timedOut, oversized }); });
  });
}

export async function probe(config) {
  const launch = await launchInfo(config);
  const help = await processCall(launch.command, [...launch.prefixArgs, '--help'], config.timeoutMs);
  if (help.code !== 0 || !help.stdout.trim()) throw new Error('现有 CLI 的 --help 调用失败：' + help.stderr);
  const version = await processCall(launch.command, [...launch.prefixArgs, '--version'], config.timeoutMs);
  const capabilities = operations.filter(op => new RegExp(`(^|[\\s,])${op}(?=[\\s,\\[<]|$)`, 'm').test(help.stdout));
  return { at: now(), launch, configDigest: config.digest, version: version.code === 0 ? version.stdout.trim() : 'CLI 未提供 --version', capabilities, rawOutput: help.stdout.includes('--raw'), help: help.stdout, digest: sha(JSON.stringify({ help: help.stdout, version: version.stdout, launch })) };
}

export function checkTask(task, config, capabilities) {
  if (!operations.includes(task.operation) || !capabilities.capabilities.includes(task.operation)) throw new Error(`本地 CLI 帮助中未发现命令 ${task.operation}；先核对帮助，不安装或升级`);
  if (!effects.includes(task.effect)) throw new Error('必须明确操作 effect，未知影响应暂停询问');
  if (!Array.isArray(task.args) || task.args.some(a => typeof a !== 'string' && !(a && typeof a.env === 'string'))) throw new Error('args 必须为字符串或 {env:变量名} 数组');
  if (['open', 'goto'].includes(task.operation)) {
    const target = task.args.find(a => typeof a === 'string' && /^https?:\/\//.test(a));
    if (target) {
      const url = new URL(target);
      const allowed = [new URL(config.baseUrl).origin, ...(config.allowedOrigins ?? [])];
      if (!allowed.includes(url.origin)) throw new Error('目标不在已配置的允许站点中');
    }
  }
  if (task.assertion && !['eval', 'run-code'].includes(task.operation)) throw new Error('机器断言只接受 eval/run-code 的纯 JSON 返回，不能在普通 CLI 日志中搜索预期文本判通过');
  if (task.assertion && !capabilities.rawOutput) throw new Error('当前 CLI 未声明 --raw，不能假定输出解析格式；请暂停核实或采用人工核查');
}

export async function invoke(config, capabilities, task, sessionName, env = process.env) {
  checkTask(task, config, capabilities);
  const secrets = (config.secretEnv ?? []).map(name => env[name]).filter(Boolean);
  const args = task.args.map(a => {
    if (typeof a === 'string') return a;
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(a.env) || !env[a.env]) throw new Error(`缺少变量 ${a.env}`);
    secrets.push(env[a.env]); return env[a.env];
  });
  const scrub = value => {
    if (typeof value === 'string') { for (const secret of secrets.sort((a, b) => b.length - a.length)) value = value.split(secret).join('[已隐藏]'); return value; }
    if (value && typeof value === 'object') return Array.isArray(value) ? value.map(scrub) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
    return value;
  };
  const commandArgs = [...capabilities.launch.prefixArgs, ...(task.assertion ? ['--raw'] : []), ...config.sessionArgs.map(a => a.replaceAll('{session}', sessionName)), task.operation, ...args];
  const result = await processCall(capabilities.launch.command, commandArgs, config.timeoutMs);
  let assertion;
  if (task.assertion && result.code === 0) {
    let value;
    try { value = JSON.parse(result.stdout.trim()); if (typeof value === 'string') value = JSON.parse(value); }
    catch { throw new Error('CLI 未返回可解析的纯 JSON；不能判为测试通过'); }
    const keys = task.assertion.path ?? [];
    if (!Array.isArray(keys) || keys.some(k => !['string', 'number'].includes(typeof k) || ['__proto__', 'constructor', 'prototype'].includes(String(k)))) throw new Error('断言 path 无效');
    for (const key of keys) value = value?.[key];
    if (value === undefined || !Object.hasOwn(task.assertion, 'equals')) throw new Error('断言字段不存在或缺少 equals');
    assertion = { passed: JSON.stringify(value) === JSON.stringify(task.assertion.equals), actual: scrub(value), expected: scrub(task.assertion.equals), covers: task.assertion.covers };
  }
  return { ...result, stdout: scrub(result.stdout), stderr: scrub(result.stderr), ...(assertion ? { assertion } : {}) };
}
