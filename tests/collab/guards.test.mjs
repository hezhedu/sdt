import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixture.mjs';
import { checkTask, processCall } from '../../scripts/collab/cli.mjs';

async function prepare(f, maxSteps = 10) {
  await f.complete('analysis', 'test-planning'); await f.complete('test-spec', 'test-planning');
  await f.complete('context', 'qa-project-context'); await f.complete('cases', 'test-case-management');
  await f.ok(['probe', '--config', 'config/playwright-cli.local.json']);
  const data = await f.read('data.json'); data.readiness = 'ready'; data.questions = []; data.datasets[0].state = 'ready'; data.datasets[0].owner = '测试夹具'; data.datasets[0].evidence = ['仅在隔离目录使用']; await f.write('data.json', data);
  const plan = await f.read('execution-plan.json'); plan.maxSteps = maxSteps; await f.write('execution-plan.json', plan);
  await f.complete('data', 'test-data-management');
}

test('技能未读必需参考、或完成后产物变化，不能用旧使用记录放行', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.ok(['skill-load', '--stage', 'analysis', '--skill', 'test-planning']);
  const use = (await f.read('skill-uses.json')).at(-1);
  assert.equal((await f.cli(['skill-finish', '--use', use.id, '--note', '未读参考'])).code, 2);
  await f.ok(['skill-reference', '--use', use.id, '--file', 'references/workflow-templates.md']);
  await f.finish(use.id);
  const req = await f.read('requirements.json'); req.objective += '（更新）'; await f.write('requirements.json', req);
  assert.equal((await f.cli(['review', '--stage', 'analysis'])).code, 2);
});

test('草案可以保留背景问题，但最终规格有未决问题时不能批准', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.complete('analysis', 'test-planning'); await f.complete('test-spec', 'test-planning');
  const ready = await f.read('test-spec.json'); ready.openQuestions = ['权限规则尚未确认']; await f.write('test-spec.json', ready);
  const use = await f.skill('context', 'qa-project-context'); await f.finish(use);
  const blocked = await f.cli(['review', '--stage', 'context']); assert.equal(blocked.code, 2); assert.match(blocked.stderr, /未决/);
});

test('未执行不补成通过，模型不能改写统计或强行验收通过', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await prepare(f); const use = await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  await f.ok(['finish-run']); await f.finish(use); await f.approve('execution'); await f.ok(['prepare-summary']);
  const summary = await f.read('summary.json'); assert.equal(summary.counts['not-run'], 1);
  summary.accepted = true; summary.conclusion = '错误地声称全部通过'; summary.remainingRisks = [];
  await f.write('summary.json', summary); await fs.writeFile(path.join(f.dir, 'summary.md'), '# 待审报告');
  for (const skill of ['qa-metrics', 'qa-report-humanizer']) { const id = await f.skill('summary', skill); await f.finish(id); }
  const rejected = await f.cli(['review', '--stage', 'summary']); assert.equal(rejected.code, 2); assert.match(rejected.stderr, /不得宣称/);
  summary.counts.passed = 99; await f.write('summary.json', summary);
  const forged = await f.cli(['review', '--stage', 'summary']); assert.equal(forged.code, 2); assert.match(forged.stderr, /数值.*必须/);
});

test('执行预算不能被静默超出，证据变化使结果确认失效', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await prepare(f, 1); const use = await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  await f.write('task.json', { operation: 'snapshot', args: [], effect: 'read', caseId: 'TC-001' });
  await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  const limit = await f.cli(['cli', '--task', 'sessions/pilot/task.json']); assert.equal(limit.code, 2); assert.match(limit.stderr, /预算/);
  await f.ok(['finish-run']); await f.finish(use); await f.approve('execution');
  const state = await f.read('session.json'), runFile = path.join(f.root, state.activeRun, 'run.json'), run = JSON.parse(await fs.readFile(runFile, 'utf8'));
  await fs.appendFile(path.join(f.root, run.calls[0].evidence), '\n修改证据');
  assert.equal((await f.cli(['prepare-summary'])).code, 2);
});

test('目标站点、输出解析能力和无 shell 参数传递', async () => {
  const config = { baseUrl: 'https://test.internal', allowedOrigins: [] };
  const caps = { capabilities: ['goto', 'eval'], rawOutput: false };
  assert.throws(() => checkTask({ operation: 'goto', args: ['https://other.internal'], effect: 'navigate' }, config, caps), /允许站点/);
  assert.throws(() => checkTask({ operation: 'eval', args: ['() => true'], effect: 'read', assertion: { equals: true } }, config, caps), /--raw/);
  const argument = 'a&echo %PATH% ! " $HOME ;';
  const result = await processCall(process.execPath, ['-e', 'console.log(process.argv[1])', argument]);
  assert.equal(result.stdout.trim(), argument);
});

test('人工判定需独立确认全部预期，并保留 human 来源而非机器通过', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await prepare(f); await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  await f.write('task.json', { operation: 'snapshot', args: [], effect: 'read', caseId: 'TC-001' }); await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  const state = await f.read('session.json'), runFile = path.join(f.root, state.activeRun, 'run.json'), run = JSON.parse(await fs.readFile(runFile, 'utf8'));
  await f.write('manual.json', { caseId: 'TC-001', evidence: [run.calls[0].evidence], comparisons: [{ expectedIndex: 0, observed: '合成夹具实际核对', verdict: 'passed' }, { expectedIndex: 1, observed: '合成夹具核对第二项', verdict: 'passed' }] });
  assert.equal((await f.cli(['manual-record', '--file', 'sessions/pilot/manual.json'])).code, 2);
  await f.approve('manual-result', ['--file', 'sessions/pilot/manual.json']); await f.ok(['manual-record', '--file', 'sessions/pilot/manual.json']);
  const recorded = JSON.parse(await fs.readFile(runFile, 'utf8')).results[0];
  assert.equal(recorded.source, 'human'); assert.equal(recorded.by, '合成测试夹具'); assert.equal(recorded.status, 'passed');
});

test('一项断言通过不能覆盖未验证的其他预期', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await prepare(f); await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  await f.write('task.json', { operation: 'eval', args: ['healthy'], effect: 'read', caseId: 'TC-001', assertion: { path: ['ok'], equals: true, covers: [0] } });
  await f.ok(['cli', '--task', 'sessions/pilot/task.json']);
  const state = await f.read('session.json'), run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
  await f.write('result.json', { caseId: 'TC-001', checkIds: [run.calls[0].id] });
  const result = await f.cli(['record', '--file', 'sessions/pilot/result.json']); assert.equal(result.code, 2); assert.match(result.stderr, /全部预期/);
});
