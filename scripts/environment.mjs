import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const defaultRuntime = {
  browser: { channel: 'auto', headless: true },
  timeouts: { actionMs: 3000, navigationMs: 30000, assertionMs: 2000, healthMs: 3000 },
  healthCheck: { enabled: true, path: '/', expectedStatuses: [200] },
  tls: { ignoreHTTPSErrors: false },
  routes: {},
};
const digest = value => createHash('sha256').update(value).digest('hex');
const namePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

export async function loadEnvironment(file, env = process.env, { requireCredentials = true } = {}) {
  if (!file) return { config: structuredClone(defaultRuntime), context: {}, secrets: [] };
  const bytes = await fs.readFile(file);
  const raw = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  const config = {
    ...structuredClone(defaultRuntime), ...raw,
    browser: { ...defaultRuntime.browser, ...raw.browser },
    timeouts: { ...defaultRuntime.timeouts, ...raw.timeouts },
    healthCheck: { ...defaultRuntime.healthCheck, ...raw.healthCheck },
    tls: { ...defaultRuntime.tls, ...raw.tls },
  };
  if (!config.name || !config.baseUrl) throw new Error('环境文件必须配置 name 和 baseUrl');
  const url = new URL(config.baseUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash || !['', '/'].includes(url.pathname)) throw new Error('baseUrl 必须是无账号、查询参数和路径前缀的 HTTP(S) 站点地址；应用路径前缀放入 routes');
  if (url.hostname.endsWith('.invalid') || config.baseUrl.includes('CHANGE-ME')) throw new Error('请先在内网填写真实 baseUrl，当前仍是占位地址');
  config.baseUrl = url.origin;
  if (!['auto', 'chrome', 'chromium'].includes(config.browser.channel)) throw new Error('browser.channel 必须为 chrome、chromium 或 auto');
  for (const key of ['headless']) if (typeof config.browser[key] !== 'boolean') throw new Error(`browser.${key} 必须是布尔值`);
  if (typeof config.tls.ignoreHTTPSErrors !== 'boolean' || typeof config.healthCheck.enabled !== 'boolean') throw new Error('TLS 和健康检查开关必须为布尔值');
  for (const [key, value] of Object.entries(config.timeouts)) if (!Number.isInteger(value) || value <= 0) throw new Error(`超时 ${key} 必须为正整数毫秒`);
  if (!Array.isArray(config.healthCheck.expectedStatuses) || !config.healthCheck.expectedStatuses.length || config.healthCheck.expectedStatuses.some(s => !Number.isInteger(s) || s < 100 || s > 599)) throw new Error('healthCheck.expectedStatuses 必须为 HTTP 状态码数组');
  for (const value of [config.healthCheck.path, ...Object.values(config.routes)]) validateSitePath(value);
  const credentials = config.credentials;
  if (!credentials || !namePattern.test(credentials.usernameEnv) || !namePattern.test(credentials.passwordEnv)) throw new Error('credentials 必须指定 usernameEnv 和 passwordEnv 变量名，不能填写账号密码');
  if (Object.keys(credentials).some(k => !['usernameEnv', 'passwordEnv'].includes(k))) throw new Error('credentials 只能保存变量名；请移除其他字段，真实凭据只放环境变量');
  for (const name of [credentials.usernameEnv, credentials.passwordEnv]) if (requireCredentials && !env[name]) throw new Error(`缺少环境变量 ${name}，请在启动 OpenCode/执行器的进程中配置`);
  const secrets = [];
  // 只处理本项目引用的凭据，不读取或记录其他系统变量。
  for (const name of [credentials.usernameEnv, credentials.passwordEnv]) if (env[name]) secrets.push(env[name]);
  return {
    config,
    context: { environmentFile: file.replaceAll('\\', '/'), environmentSha256: digest(bytes), environmentName: config.name, usernameFingerprint: env[credentials.usernameEnv] ? digest(env[credentials.usernameEnv]) : null },
    secrets,
  };
}

export function validateSitePath(value) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) throw new Error('页面路径必须是以 / 开始的站内路径，不能包含反斜杠');
}

export function resolveStep(original, config, env = process.env) {
  const step = { ...original };
  if (step.pathFromConfig) {
    step.path = config.routes?.[step.pathFromConfig];
    if (typeof step.path !== 'string') throw new Error(`环境 routes 缺少 ${step.pathFromConfig}`);
  }
  for (const key of ['value', 'text']) {
    const variable = step[key + 'FromEnv'];
    if (variable) {
      if (!namePattern.test(variable) || env[variable] === undefined || env[variable] === '') throw new Error(`缺少或无效的用例环境变量 ${variable}`);
      step[key] = env[variable];
    }
  }
  if (['goto', 'expectUrl'].includes(step.action)) validateSitePath(step.path);
  return step;
}

export function validateBindings(cases, config, env = process.env) {
  for (const c of cases.cases) for (const s of c.steps) resolveStep(s, config, env);
}

export function secretValues(cases, initial = [], env = process.env) {
  const values = [...initial];
  for (const c of cases.cases) for (const s of c.steps) for (const name of [s.valueFromEnv, s.textFromEnv]) if (name && env[name]) values.push(env[name]);
  return [...new Set(values)].filter(Boolean).sort((a, b) => b.length - a.length);
}

export function redactor(values) {
  const strings = [...new Set(values.filter(Boolean))].sort((a, b) => b.length - a.length);
  return function scrub(value) {
    if (typeof value === 'string') { for (const secret of strings) value = value.split(secret).join('[已隐藏]'); return value; }
    if (Array.isArray(value)) return value.map(scrub);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v)]));
    return value;
  };
}

export function sanitizeResults(results, scrub) {
  return results.map(result => ({
    ...result,
    ...(result.error ? { error: scrub(result.error) } : {}),
    ...(result.evidenceError ? { evidenceError: scrub(result.evidenceError) } : {}),
    steps: result.steps.map(step => {
      const safe = { ...step };
      for (const key of ['description', 'actual', 'expected', 'url', 'error']) if (safe[key] !== undefined) safe[key] = scrub(safe[key]);
      return safe;
    }),
  }));
}

export async function browserOptions(config, chromium) {
  if (config.browser.executablePath) {
    await fs.access(config.browser.executablePath);
    return { headless: config.browser.headless, executablePath: config.browser.executablePath };
  }
  if (config.browser.channel === 'chrome') return { headless: config.browser.headless, channel: 'chrome' };
  if (config.browser.channel === 'chromium') {
    await fs.access(chromium.executablePath());
    return { headless: config.browser.headless };
  }
  try { await fs.access(chromium.executablePath()); return { headless: config.browser.headless }; }
  catch { return { headless: config.browser.headless, channel: 'chrome' }; }
}

export async function checkService(browser, config, baseUrl) {
  if (!config.healthCheck.enabled) return { skipped: true };
  const context = await browser.newContext({ ignoreHTTPSErrors: config.tls.ignoreHTTPSErrors });
  try {
    const response = await context.request.get(baseUrl + config.healthCheck.path, { timeout: config.timeouts.healthMs });
    const status = response.status();
    if (!config.healthCheck.expectedStatuses.includes(status)) throw new Error(`环境检查 HTTP ${status} 不在允许状态 ${config.healthCheck.expectedStatuses.join(', ')} 中`);
    return { url: response.url(), status };
  } finally { await context.close(); }
}
