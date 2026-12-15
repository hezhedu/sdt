import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, expect } from '@playwright/test';
import { startDemo } from '../demo/server.mjs';
import { loadInputs, assess } from './model.mjs';
import { readWorkflow, requestApproval, requireApproval, confirmRequest, consumePlan, requireCurrentExecution } from './workflow.mjs';
import { createProgress, describeStep } from './progress.mjs';
import { collectInputs, loadSnapshot, inputSummary } from './inputs.mjs';
import { writeTestSpecMarkdown } from './test-spec.mjs';
import { loadEnvironment, resolveStep, validateBindings, secretValues, redactor, sanitizeResults, browserOptions, checkService } from './environment.mjs';

const outputRoot = path.resolve('outputs');
const now = () => new Date().toISOString();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n');
let scrubError = value => value;
const pct = n => `${Math.round(n * 100)}%`;

async function step(page, original, baseUrl, config) {
  const s = resolveStep(original, config);
  const locate = () => s.selector ? page.locator(s.selector) : page.getByRole(s.role, { name: s.name, exact: true });
  switch (s.action) {
    case 'goto': await page.goto(baseUrl + s.path); return { url: page.url() };
    case 'fill': await (s.selector ? page.locator(s.selector) : page.getByLabel(s.label, { exact: true })).fill(s.value); return { filled: s.label ?? s.selector, value: original.valueFromEnv || /密码|password|secret|token/i.test(s.label ?? s.selector) ? '[已隐藏]' : s.value };
    case 'click': await locate().click(); return { clicked: s.name ?? s.selector };
    case 'expectUrl': {
      try { await expect(page).toHaveURL(baseUrl + s.path, { timeout: config.timeouts.assertionMs }); }
      catch (e) { e.actual = page.url(); e.expected = baseUrl + s.path; throw e; }
      return { actual: page.url(), expected: baseUrl + s.path };
    }
    case 'expectText': case 'expectBodyText': {
      const locator = s.action === 'expectBodyText' ? page.locator('body') : s.selector ? page.locator(s.selector) : page.getByRole(s.role);
      try { await expect(locator).toContainText(s.text, { timeout: config.timeouts.assertionMs }); }
      catch (e) { e.actual = await locator.allTextContents().catch(() => []); e.expected = s.text; throw e; }
      return { actual: await locator.allTextContents(), expected: s.text };
    }
    case 'expectHidden': {
      const locator = locate();
      try { await expect(locator).toBeHidden({ timeout: config.timeouts.assertionMs }); }
      catch (e) { e.actual = 'visible'; e.expected = 'hidden'; throw e; }
      return { actual: 'hidden', expected: 'hidden' };
    }
    default: throw new Error(`未知动作 ${s.action}`);
  }
}

async function writeReport(dir, run, model) {
  const summary = assess(model.requirements, model.cases, run.results);
  run.conditionMatrix = model.testSpec.conditions.map(c => {
    const linked = model.cases.cases.filter(x => x.testConditions.includes(c.id));
    const statuses = linked.map(x => run.results.find(r => r.caseId === x.id)?.status ?? 'not-run');
    return { conditionId: c.id, requirements: c.requirementIds, sourceRefs: c.sourceRefs, cases: linked.map(x => x.id), status: ['failed', 'error', 'blocked', 'not-run'].find(s => statuses.includes(s)) ?? 'passed' };
  });
  run.assessment = summary;
  run.defectCandidates = run.results.filter(r => r.status === 'failed').map(r => ({ id: `DEF-${r.caseId}`, caseId: r.caseId, requirements: model.cases.cases.find(c => c.id === r.caseId).requirements, testConditions: r.testConditions, status: '待测试人员确认', error: r.error, evidence: r.evidence }));
  for (const name of ['test-spec.json', 'test-spec.md', 'input-snapshot.json']) await fs.copyFile(path.join('artifacts', name), path.join(dir, name));
  await json(path.join(dir, 'run.json'), run);
  const header = `# SDT 执行报告\n\n- 人工评审：待确认（自动结果不代表人工验收）\n- 过程日志：[progress.log](progress.log)\n- 运行：${run.id}\n- 版本：${run.mode}\n- 结论：${summary.accepted ? '自动检查通过，待人工评审' : '自动检查未通过，待人工评审'}\n- 设计覆盖：${pct(summary.designCoverage)}；执行覆盖：${pct(summary.executionCoverage)}；需求验收通过率：${pct(summary.acceptanceRate)}\n- 用例统计：${Object.entries(summary.counts).map(([k, v]) => `${k}=${v}`).join('，')}\n\n`;
  const matrix = `| 需求 | 用例 | 结果 |\n|---|---|---|\n${summary.matrix.map(r => `| ${r.requirementId} ${r.title} | ${r.cases.join(', ')} | ${r.status} |`).join('\n')}\n\n`;
  const details = run.results.map(r => `## ${r.caseId} ${r.title}\n\n状态：${r.status}\n\n${r.error ? `错误：${r.error}\n\n` : ''}${r.evidence?.screenshot ? `[截图](${r.evidence.screenshot}) · [执行轨迹](${r.evidence.trace})\n\n` : ''}`).join('');
  const conditionTable = `## Test Spec 条件追踪\n\n[Test Spec](test-spec.md) · [输入快照](input-snapshot.json)\n\n| 条件 | 需求 | 用例 | 状态 |\n|---|---|---|---|\n${run.conditionMatrix.map(c => `| ${c.conditionId} | ${c.requirements.join(', ')} | ${c.cases.join(', ')} | ${c.status} |`).join('\n')}\n\n`;
  await fs.writeFile(path.join(dir, 'report.md'), header + matrix + conditionTable + details + '\n覆盖率只表示已关联的规格与用例，不证明规格或场景完整。失败是缺陷候选，操作错误和阻塞需要诊断。\n');
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>SDT ${esc(run.mode)} 报告</title><style>body{font:16px system-ui;max-width:1100px;margin:40px auto;padding:20px;color:#172b4d}table{border-collapse:collapse;width:100%}td,th{border:1px solid #ddd;padding:10px;text-align:left}pre{white-space:pre-wrap;background:#f5f7fa;padding:16px}img{max-width:650px;border:1px solid #ddd}.passed{color:#087443}.failed,.error{color:#b42318}details{margin:16px 0;padding:14px;background:#f5f7fa}</style><h1>SDT 测试报告 · ${esc(run.mode)}</h1><p>${esc(run.id)} · ${esc(run.startedAt)}</p><h2>${summary.accepted ? '自动检查通过，待人工评审' : '自动检查未通过，待人工评审'}</h2><p>设计覆盖 ${pct(summary.designCoverage)} · 执行覆盖 ${pct(summary.executionCoverage)} · 需求验收通过率 ${pct(summary.acceptanceRate)}</p><p>${esc(JSON.stringify(summary.counts))}</p><p>评审：${esc(model.review.reviewer)}。覆盖率只代表本轮已定义范围，不证明场景完整。</p><table><tr><th>需求</th><th>关联用例</th><th>状态</th></tr>${summary.matrix.map(r => `<tr><td>${esc(r.requirementId)} ${esc(r.title)}</td><td>${esc(r.cases.join(', '))}</td><td class="${r.status}">${r.status}</td></tr>`).join('')}</table><p><a href="progress.log">详细过程日志</a> · <a href="events.jsonl">结构化事件</a> · <a href="conclusion.html">人工最终结论（完成后生成）</a></p><h2>Test Spec 条件追踪</h2><p><a href="test-spec.md">本轮测试规格</a> · <a href="test-spec.json">结构化规格</a> · <a href="input-snapshot.json">原始输入快照</a></p><table><tr><th>测试条件</th><th>需求</th><th>用例</th><th>状态</th></tr>${run.conditionMatrix.map(c => `<tr><td>${esc(c.conditionId)}</td><td>${esc(c.requirements.join(", "))}</td><td>${esc(c.cases.join(", "))}</td><td>${c.status}</td></tr>`).join('')}</table><h2>过程与证据</h2>${run.results.map(r => `<details ${r.status !== 'passed' ? 'open' : ''}><summary class="${r.status}">${esc(r.caseId)} ${esc(r.title)} · ${r.status}</summary>${r.error ? `<pre>${esc(r.error)}</pre>` : ''}${r.evidence?.screenshot ? `<a href="${esc(r.evidence.trace)}">下载 Playwright trace</a><p><img src="${esc(r.evidence.screenshot)}" alt="${esc(r.caseId)} 最终页面"></p>` : ''}<pre>${esc(JSON.stringify(r.steps, null, 2))}</pre></details>`).join('')}<p><a href="run.json">完整执行 JSON</a> · <a href="report.md">Markdown 报告</a></p></html>`;
  await fs.writeFile(path.join(dir, 'report.html'), html);
  return run;
}

async function execute(mode, model, externalUrl, approval, runtime) {
  const config = runtime.config;
  validateBindings(model.cases, config);
  const scrub = redactor(secretValues(model.cases, runtime.secrets));
  scrubError = scrub;
  const id = `${now().replace(/[:.]/g, '-')}-${mode}`;
  const dir = path.join(outputRoot, id);
  await fs.mkdir(path.join(dir, 'evidence'), { recursive: true });
  const progress = createProgress(dir, scrub);
  await consumePlan(approval.token, id);
  const run = { id, mode, humanReview: 'pending', planApproval: approval, startedAt: now(), hashes: model.review.hashes, sourceSha256: model.requirements.sourceSha256, testSpec: { id: model.testSpec.id, version: model.testSpec.version, inputDigest: model.snapshot.digest, conditions: model.testSpec.conditions }, inputSources: model.snapshot.sources.map(({ content, ...s }) => s), results: [], environment: { node: process.version, platform: process.platform, arch: process.arch, name: config.name ?? 'local-demo', configFile: approval.context.environmentFile ?? null, timeouts: config.timeouts, ignoreHTTPSErrors: config.tls.ignoreHTTPSErrors } };
  progress.log('运行开始', `运行 ${id}；版本 ${mode}；${model.cases.cases.length} 条用例`, { output: dir, reviewer: approval.reviewer });
  let app, browser;
  try {
    progress.log('环境准备', externalUrl ? `连接外部目标 ${externalUrl}` : `启动本地演示应用 ${mode}`);
    if (!externalUrl) app = await startDemo(mode);
    const baseUrl = externalUrl ?? app.url;
    run.baseUrl = baseUrl;
    const launch = await browserOptions(config, chromium);
    progress.log('浏览器启动', '启动本地浏览器，不下载浏览器', launch);
    browser = await chromium.launch(launch);
    run.environment.browserChannel = launch.channel ?? (launch.executablePath ? 'configured-executable' : 'playwright-chromium');
    run.environment.browser = browser.version();
    progress.log('浏览器就绪', `版本 ${browser.version()}`);
    const service = await checkService(browser, config, baseUrl);
    progress.log('服务检查', service.skipped ? '已按配置跳过服务检查' : `目标返回 HTTP ${service.status}`, service);
    for (const [caseIndex, c] of model.cases.cases.entries()) {
      progress.log('用例开始', `[${caseIndex + 1}/${model.cases.cases.length}] ${c.id} ${c.title}`, { requirements: c.requirements, testConditions: c.testConditions, precondition: c.precondition });
      const result = { caseId: c.id, title: c.title, testConditions: c.testConditions, status: 'passed', startedAt: now(), steps: [] };
      let context;
      try {
        context = await browser.newContext({ viewport: { width: 1100, height: 760 }, ignoreHTTPSErrors: config.tls.ignoreHTTPSErrors });
        await context.tracing.start({ screenshots: true, snapshots: true, sources: true });
        const page = await context.newPage();
        page.setDefaultTimeout(config.timeouts.actionMs);
        page.setDefaultNavigationTimeout(config.timeouts.navigationMs);
        for (let i = 0; i < c.steps.length; i++) {
          const s = c.steps[i], record = { index: i + 1, action: s.action, startedAt: now() };
          record.description = describeStep(s);
          result.steps.push(record);
          const started = Date.now();
          progress.log('步骤开始', `${c.id} [${i + 1}/${c.steps.length}] ${record.description}`);
          try { record.actual = await step(page, s, baseUrl, config); record.status = 'passed'; }
          catch (e) { record.status = s.action.startsWith('expect') ? 'failed' : 'error'; record.actual = e.actual; record.expected = e.expected; record.error = e.message; throw e; }
          finally {
            record.finishedAt = now(); record.durationMs = Date.now() - started;
            record.url = page.url();
            progress.log('步骤结束', `${c.id} ${record.status}，耗时 ${record.durationMs}ms`, { actual: record.actual, expected: record.expected, url: record.url, error: record.error });
          }
        }
      } catch (e) {
        result.status = result.steps.at(-1)?.status === 'failed' ? 'failed' : 'error';
        result.error = e.message;
      } finally {
        if (context) {
          result.evidence = {};
          const screenshot = `evidence/${c.id}.png`, trace = `evidence/${c.id}.zip`;
          try { await context.pages()[0]?.screenshot({ path: path.join(dir, screenshot), fullPage: true }); result.evidence.screenshot = screenshot; }
          catch (e) { result.evidenceError = e.message; result.status = 'error'; }
          try { await context.tracing.stop({ path: path.join(dir, trace) }); result.evidence.trace = trace; }
          catch (e) { result.evidenceError = e.message; result.status = 'error'; }
          await context.close();
        }
        result.finishedAt = now(); run.results.push(result);
        progress.log('用例结束', `${c.id} ${result.status}`, { error: result.error, evidence: result.evidence, evidenceError: result.evidenceError });
        await json(path.join(dir, 'run.partial.json'), { ...run, results: sanitizeResults(run.results, scrub) });
      }
    }
  } catch (e) {
    run.blockedReason = e.message;
    progress.log('环境阻塞', e.message);
    for (const c of model.cases.cases.filter(c => !run.results.some(r => r.caseId === c.id))) run.results.push({ caseId: c.id, title: c.title, status: 'blocked', error: e.message, steps: [] });
  } finally { await browser?.close(); await app?.close(); }
  run.finishedAt = now();
  run.results = sanitizeResults(run.results, scrub);
  if (run.blockedReason) run.blockedReason = scrub(run.blockedReason);
  await writeReport(dir, run, model);
  progress.log('执行完成', '自动结果已生成，必须人工确认执行结果后才能进入结论阶段', { counts: run.assessment.counts, designCoverage: pct(run.assessment.designCoverage), executionCoverage: pct(run.assessment.executionCoverage), acceptanceRate: pct(run.assessment.acceptanceRate), report: path.join(dir, 'report.html') });
  progress.log('下一步', `npm run sdt:review -- execution --run ${path.relative(process.cwd(), dir)}`);
  await progress.flush();
  console.log(`${mode}: ${JSON.stringify(run.assessment.counts)} → ${path.relative(process.cwd(), dir)}/report.html`);
  return { run, dir };
}

const option = name => {
  const index = process.argv.indexOf(name);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  if (!value || value.startsWith('--')) throw new Error(`${name} 缺少参数`);
  return value;
};
const executionOptions = async () => {
  const mode = option('--mode') ?? 'fixed';
  if (!['fixed', 'buggy'].includes(mode)) throw new Error('mode 必须为 fixed 或 buggy');
  const environmentFile = option('--env');
  if (environmentFile && option('--url')) throw new Error('--env 和 --url 不能同时使用；地址由环境文件统一管理');
  const runtime = await loadEnvironment(environmentFile);
  scrubError = redactor(runtime.secrets);
  const target = runtime.config.baseUrl ?? option('--url') ?? null;
  if (target && !['http:', 'https:'].includes(new URL(target).protocol)) throw new Error('目标必须为 HTTP(S) 地址');
  return { context: { mode, target, ...runtime.context }, runtime };
};

async function review(stage) {
  if (stage === 'inputs') {
    const snapshot = await loadSnapshot();
    await requestApproval(stage, {}, inputSummary(snapshot)); return;
  }
  if (stage === 'requirements') throw new Error('新版请使用 review inputs → review test-spec；历史需求确认仍保留，但不放行新流程');
  await requireApproval('inputs');
  if (stage === 'test-spec') {
    const { markdown } = await writeTestSpecMarkdown();
    await requestApproval(stage, {}, markdown); return;
  }
  await requireApproval('test-spec');
  const model = await loadInputs();
  if (stage === 'cases') {
    const summary = model.cases.cases.map(c => `${c.id} ${c.title} → ${c.requirements.join(', ')} → ${c.testConditions.join(', ')}\n  前置：${c.precondition}\n${c.steps.map((s, i) => `  ${i + 1}. ${describeStep(s)}`).join('\n')}`).join('\n\n');
    await requestApproval(stage, {}, summary); return;
  }
  await requireApproval('cases');
  if (stage === 'plan') {
    const { context, runtime } = await executionOptions();
    validateBindings(model.cases, runtime.config);
    const summary = `版本：${context.mode}\n目标：${context.target ?? '本地演示应用，动态端口'}\n环境：${runtime.config.name ?? 'local-demo'}；浏览器：${runtime.config.browser.channel}；headless=${runtime.config.browser.headless}\n环境文件：${context.environmentFile ?? '未使用'}\n超时：${JSON.stringify(runtime.config.timeouts)}\n账号：${runtime.config.credentials?.usernameEnv ?? '演示数据'}（变量值不展示）\n健康检查：${runtime.config.healthCheck.enabled ? runtime.config.healthCheck.path : '跳过'}；TLS 忽略错误：${runtime.config.tls.ignoreHTTPSErrors}\n用例：${model.cases.cases.map(c => c.id).join(', ')}\n操作与断言：${model.cases.cases.reduce((n, c) => n + c.steps.length, 0)} 步\n每条用例隔离会话；保留逐步日志、截图和 Trace。授权仅用于单次执行，重跑需重新确认。`;
    await requestApproval(stage, context, summary); return;
  }
  if (!['execution', 'conclusion'].includes(stage)) throw new Error('阶段必须为 inputs、test-spec、cases、plan、execution 或 conclusion');
  const runDir = option('--run');
  if (!runDir) throw new Error('必须提供 --run outputs/<运行目录>');
  const run = await requireCurrentExecution(runDir);
  if (stage === 'conclusion') await requireApproval('execution', { runDir });
  const summary = `运行：${run.id}\n报告：${runDir}/report.html\n日志：${runDir}/progress.log\n${run.results.map(r => `${r.caseId} ${r.title}: ${r.status}${r.error ? ' / ' + r.error.split('\n')[0] : ''}`).join('\n')}\n需求结果：${run.assessment.matrix.map(r => `${r.requirementId}=${r.status}`).join(', ')}\n设计覆盖 ${pct(run.assessment.designCoverage)}，执行覆盖 ${pct(run.assessment.executionCoverage)}，验收通过率 ${pct(run.assessment.acceptanceRate)}\n缺陷候选：${run.defectCandidates.length} 个。\n${stage === 'execution' ? '请核查证据是否可信、阻塞/错误分类是否正确。确认表示完成结果核查，不会把失败改为通过。' : '请确认最终结论及剩余风险。自动检查' + (run.assessment.accepted ? '通过；仍不覆盖规格范围外的风险。' : '未通过；确认评审不等于验收通过。')}`;
  await requestApproval(stage, { runDir }, summary);
}

async function main() {
  const command = process.argv[2] ?? 'validate';
  if (command === 'doctor') {
    const { runtime } = await executionOptions();
    if (!runtime.config.baseUrl) throw new Error('预检查必须提供 --env 环境文件');
    if (Number(process.versions.node.split('.')[0]) < 22) throw new Error('需要 Node.js 22 或更高受支持版本');
    if (process.platform === 'win32' && process.arch !== 'x64') throw new Error('Windows 部署要求 x64 Node.js');
    console.log('运行平台：', process.platform, process.arch, process.version);
    const browser = await chromium.launch(await browserOptions(runtime.config, chromium));
    try { console.log('浏览器：', browser.version()); console.log('服务检查：', await checkService(browser, runtime.config, runtime.config.baseUrl)); } finally { await browser.close(); }
    console.log('环境预检查通过；未执行登录、未验证定位器、未生成任何人工确认。'); return;
  }
  if (command === 'inputs') { await collectInputs(); return; }
  if (command === 'spec') { await writeTestSpecMarkdown(); return; }
  if (command === 'confirm') { await confirmRequest(process.argv[3], option('--reviewer'), option('--note')); return; }
  if (command === 'review') { await review(process.argv[3]); return; }
  if (command === 'status') {
    const state = await readWorkflow();
    console.log('人工确认历史：');
    for (const r of state.requests) console.log(`${r.stage}: ${r.status}${r.consumedAt ? ' / 单次授权已使用' : ''} | ${r.token} | ${r.reviewer ?? '待确认'} | ${r.note ?? ''}`);
    console.log('历史不代表当前文件仍然有效；进入阶段时会重新校验摘要。'); return;
  }
  if (command === 'verify') throw new Error('已取消自动串行四轮执行。每轮必须 review plan → 人工确认 → run → review execution → 人工确认；不得复用一次确认自动执行下一轮。原型逻辑检查使用 npm test。');
  const model = await loadInputs();
  if (command === 'validate') { console.log(`输入与 Test Spec 验证通过：${model.snapshot.sources.length} 份输入，${model.requirements.requirements.length} 条需求，${model.testSpec.conditions.length} 条测试条件，${model.cases.cases.length} 条用例。此命令不代表人工审批，也不授予执行权限。`); return; }
  await requireApproval('inputs'); await requireApproval('test-spec'); await requireApproval('cases');
  if (command === 'run') {
    const { context, runtime } = await executionOptions();
    validateBindings(model.cases, runtime.config);
    const approval = await requireApproval('plan', context);
    const { run } = await execute(context.mode, model, context.target, approval, runtime);
    process.exitCode = run.assessment.accepted ? 0 : run.assessment.counts.blocked ? 2 : 1; return;
  }
  if (command === 'finalize') {
    const runDir = option('--run');
    if (!runDir) throw new Error('必须提供 --run');
    const run = await requireCurrentExecution(runDir);
    const resultReview = await requireApproval('execution', { runDir });
    const conclusionReview = await requireApproval('conclusion', { runDir });
    const conclusion = { runId: run.id, humanReview: 'confirmed', accepted: run.assessment.accepted, resultReview, conclusionReview, finalizedAt: now() };
    await json(path.join(runDir, 'final-review.json'), conclusion);
    const text = `运行 ${run.id}\n人工结果核查：${resultReview.reviewer} / ${resultReview.note}\n人工结论确认：${conclusionReview.reviewer} / ${conclusionReview.note}\n结论：${conclusion.accepted ? '本轮范围内验收通过' : '未通过验收'}\n规格范围外事项仍未验证。`;
    await fs.writeFile(path.join(runDir, 'conclusion.md'), '# 人工确认结论\n\n' + text);
    await fs.writeFile(path.join(runDir, 'conclusion.html'), `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>人工确认结论</title><h1>人工确认结论</h1><pre>${esc(text)}</pre><a href="report.html">查看执行证据</a></html>`);
    console.log(text); return;
  }
  throw new Error('命令：inputs、spec、validate、review、confirm、status、run、finalize');
}

main().catch(e => { console.error('已停止：' + scrubError(e.message)); process.exitCode = 2; });
