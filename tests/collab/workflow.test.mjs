import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixture.mjs';
import { resolveShim } from '../../scripts/collab/cli.mjs';

async function beforeData(f) {
  await f.complete('analysis', 'test-planning');
  await f.complete('test-spec', 'test-planning');
  await f.complete('context', 'qa-project-context');
  await f.complete('cases', 'test-case-management');
  await f.ok(['probe', '--config', 'config/playwright-cli.local.json']);
}
async function readyData(f) {
  const data = await f.read('data.json');
  data.readiness = 'ready'; data.questions = [];
  data.datasets[0].state = 'ready'; data.datasets[0].owner = '合成夹具'; data.datasets[0].evidence = ['临时模拟数据，非真实系统'];
  await f.write('data.json', data);
  await f.complete('data', 'test-data-management');
}

test('七阶段：实际加载技能、人工补路径、补数据、暂停恢复、断言和汇总', { timeout: 90000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  assert.equal((await f.cli(['review', '--stage', 'analysis'])).code, 2, '未加载技能不能以引用链接代替执行');
  await f.complete('analysis', 'test-planning');
  await f.complete('test-spec', 'test-planning');
  const question = { kind: 'route', question: '从哪个菜单进入工作台？', resumePoint: '当前页面，尚未点击', caseIds: ['TC-001'] };
  await f.write('question.json', question);
  await f.ok(['pause', '--file', 'sessions/pilot/question.json']);
  assert.equal((await f.cli(['review', '--stage', 'context'])).code, 2);
  const q = (await f.read('interactions.json')).at(-1);
  await f.ok(['answer', '--question', q.id, '--by', '合成测试夹具', '--text', '登录后从工作台入口进入', '--impact', 'context']);
  await f.complete('context', 'qa-project-context'); await f.complete('cases', 'test-case-management');
  await f.ok(['probe', '--config', 'config/playwright-cli.local.json']);
  assert.equal((await f.cli(['review', '--stage', 'data'])).code, 2, '数据未就绪不能执行');
  await readyData(f);
  const use = await f.skill('execution', 'playwright-cli');
  await f.approve('start'); await f.ok(['start']);
  assert.equal((await f.cli(['start'])).code, 2, '执行授权不能重复使用');
  const task = { operation: 'snapshot', args: [], effect: 'read', caseId: 'TC-001' };
  await f.write('task.json', task); await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  await f.write('question.json', { kind: 'data', question: '该账号是否允许提交？', resumePoint: '已打开工作台，尚未提交' });
  await f.ok(['pause', '--file', 'sessions/pilot/question.json']);
  assert.equal((await f.cli(['cli', '--task', 'sessions/pilot/task.json'])).code, 2);
  const q2 = (await f.read('interactions.json')).at(-1);
  await f.ok(['answer', '--question', q2.id, '--by', '合成测试夹具', '--text', '此账号可使用，数据状态已核实', '--impact', 'data']);
  assert.equal((await f.cli(['review', '--stage', 'resume'])).code, 2, '影响数据时旧数据确认失效');
  await readyData(f); await f.approve('resume'); await f.ok(['resume']);
  await f.write('task.json', { operation: 'eval', args: ['healthy'], effect: 'read', caseId: 'TC-001', assertion: { path: ['ok'], equals: true, covers: [0, 1] } });
  await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  const state = await f.read('session.json'), run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
  await f.write('result.json', { caseId: 'TC-001', checkIds: [run.calls.at(-1).id] }); await f.ok(['record', '--file', 'sessions/pilot/result.json']);
  assert.equal((await f.cli(['record', '--file', 'sessions/pilot/task.json'])).code, 2, '不能自行声明通过');
  await f.write('task.json', { ...task, operation: 'screenshot', note: '关键结果<script>' });
  await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  await f.ok(['finish-run']); await f.finish(use); await f.approve('execution');
  await f.ok(['prepare-summary']);
  const summary = await f.read('summary.json'); summary.accepted = true; summary.conclusion = '仅模拟用例的机器断言通过，不代表真实系统'; summary.remainingRisks = ['尚未进行真实系统验证'];
  await f.write('summary.json', summary); await fs.writeFile(path.join(f.dir, 'summary.md'), '# 合成流程结果\n\n模拟断言通过，真实系统未验证。');
  for (const name of ['qa-metrics', 'qa-report-humanizer']) { const id = await f.skill('summary', name); await f.finish(id); }
  await f.approve('summary');
  const report = () => fs.readFile(path.join(f.dir, 'summary.html'), 'utf8');
  assert.match(await report(), /待人工确认/);
  await f.ok(['finalize']);
  const html = await report();
  assert.match(html, /汇总已人工确认/);
  assert.match(html, /关键结果&lt;script&gt;/);
  assert.match(html, /data:image\/png;base64,iVBOR/);
  assert.match(html, /TC-001/);
  assert.equal((await f.read('final-review.json')).counts.passed, 1);
  const uses = await f.read('skill-uses.json'); assert.ok(uses.every(u => u.instructionSha256 && u.mechanism === 'local-file-loader'));
});

test('探索/数据准备必须独立确认，不能混入正式测试结果', { timeout: 60000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  await beforeData(f); const use = await f.skill('data', 'playwright-cli');
  await f.write('task.json', { operation: 'snapshot', args: [], effect: 'read', note: '仅查看数据准备页面' });
  const extra = ['--task', 'sessions/pilot/task.json', '--config', 'config/playwright-cli.local.json', '--purpose', 'setup'];
  assert.equal((await f.cli(['cli', ...extra])).code, 2);
  await f.approve('action', extra); await f.ok(['cli', ...extra]);
  assert.equal((await f.cli(['cli', ...extra])).code, 2, '准备操作确认仅用一次');
  assert.equal((await f.read('session.json')).activeRun, null);
  const uses = await f.read('skill-uses.json'); assert.ok(uses.some(u => u.id === use));
});

test('未知 CLI 命令、超范围操作和伪造断言不能通过', { timeout: 60000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  await beforeData(f); await readyData(f); await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  await f.write('task.json', { operation: 'install-browser', args: [], effect: 'read', caseId: 'TC-001' });
  const unsupported = await f.cli(['cli', '--task', 'sessions/pilot/task.json']); assert.equal(unsupported.code, 2); assert.match(unsupported.stderr, /未发现命令/);
  // invoke 失败会暂停；通过明确的人工作业恢复，而不是静默重试。
  await f.approve('resume'); await f.ok(['resume']);
  await f.write('task.json', { operation: 'click', args: ['e1'], effect: 'delete', caseId: 'TC-001' });
  const forbidden = await f.cli(['cli', '--task', 'sessions/pilot/task.json']); assert.equal(forbidden.code, 2); assert.match(forbidden.stderr, /超出已确认范围/);
  await f.write('task.json', { operation: 'eval', args: ['broken'], effect: 'read', caseId: 'TC-001', assertion: { path: ['ok'], equals: true, covers: [0, 1] } });
  await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  const state = await f.read('session.json'), run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
  await f.write('result.json', { caseId: 'TC-001', checkIds: [run.calls.at(-1).id], status: 'passed' });
  await f.ok(['record', '--file', 'sessions/pilot/result.json']);
  const changed = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
  assert.equal(changed.results[0].status, 'failed', '输入声称通过不能覆盖机器失败');
});

test('Windows npm .cmd 解析为现有 Node + JS 入口，不使用 shell 拼接', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await fs.mkdir(path.join(f.root, 'node_modules/existing-cli'), { recursive: true });
  await fs.writeFile(path.join(f.root, 'node_modules/existing-cli/cli.js'), 'console.log("existing")');
  const shim = path.join(f.root, 'playwright-cli.cmd');
  await fs.writeFile(shim, '@ECHO off\n"%dp0%node.exe" "%dp0%node_modules\\existing-cli\\cli.js" %*');
  const resolved = await resolveShim(shim);
  assert.equal(resolved.prefixArgs[0], path.join(f.root, 'node_modules/existing-cli/cli.js'));
});
