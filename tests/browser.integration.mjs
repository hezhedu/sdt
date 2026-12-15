import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixture.mjs';
import { startDemo } from '../demo/server.mjs';

test('隔离环境验证浏览器日志、单次授权与人工结论链路', { timeout: 90000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.approve('inputs'); await f.approve('test-spec'); await f.approve('cases');
  await f.approve('plan');
  const result = await f.cli(['run']);
  assert.equal(result.code, 0, result.stderr + result.stdout);
  assert.match(result.stdout, /步骤开始/); assert.match(result.stdout, /步骤结束/); assert.match(result.stdout, /待人工确认|必须人工确认/);
  const state = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/workflow.json'), 'utf8'));
  const runId = state.requests.findLast(r => r.stage === 'plan').runId;
  const runDir = 'outputs/' + runId;
  const run = JSON.parse(await fs.readFile(path.join(f.root, runDir, 'run.json'), 'utf8'));
  assert.equal(run.humanReview, 'pending'); assert.equal(run.assessment.counts.passed, 7);
  assert.equal(run.testSpec.conditions.length, 7);
  assert.deepEqual(run.results[0].testConditions, ['TCOND-001']);
  const events = (await fs.readFile(path.join(f.root, runDir, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  assert.equal(events.filter(e => e.event === '步骤开始').length, run.results.reduce((n, r) => n + r.steps.length, 0));
  assert.equal(events.filter(e => e.event === '步骤结束').length, events.filter(e => e.event === '步骤开始').length);
  assert.equal((await f.cli(['run'])).code, 2, '单次执行授权不能重用');
  assert.equal((await f.cli(['finalize', '--run', runDir])).code, 2);
  assert.equal((await f.cli(['review', 'conclusion', '--run', runDir])).code, 2);
  await f.approve('execution', ['--run', runDir]);
  assert.equal((await f.cli(['finalize', '--run', runDir])).code, 2, '结果确认不能代替最终结论确认');
  await f.approve('conclusion', ['--run', runDir]);
  assert.equal((await f.cli(['finalize', '--run', runDir])).code, 0);
  const final = JSON.parse(await fs.readFile(path.join(f.root, runDir, 'final-review.json'), 'utf8'));
  assert.equal(final.humanReview, 'confirmed'); assert.equal(final.accepted, true);
  const evidenceFile = path.join(f.root, runDir, run.results[0].evidence.screenshot);
  const originalEvidence = await fs.readFile(evidenceFile);
  await fs.appendFile(evidenceFile, 'changed-after-review');
  assert.equal((await f.cli(['finalize', '--run', runDir])).code, 2, '证据改变后人工确认失效');
  await fs.writeFile(evidenceFile, originalEvidence);

  await f.approve('plan', ['--mode', 'buggy']);
  const defective = await f.cli(['run', '--mode', 'buggy']);
  assert.equal(defective.code, 1, defective.stderr + defective.stdout);
  assert.match(defective.stdout, /TC-002 failed/);
  const after = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/workflow.json'), 'utf8'));
  const defectDir = 'outputs/' + after.requests.findLast(r => r.stage === 'plan').runId;
  await f.approve('execution', ['--run', defectDir]);
  await f.approve('conclusion', ['--run', defectDir]);
  assert.equal((await f.cli(['finalize', '--run', defectDir])).code, 0);
  const defectFinal = JSON.parse(await fs.readFile(path.join(f.root, defectDir, 'final-review.json'), 'utf8'));
  assert.equal(defectFinal.accepted, false, '人工完成评审不能将失败变为通过');

  const dead = await startDemo('fixed'); const target = dead.url; await dead.close();
  await f.approve('plan', ['--url', target]);
  const unavailable = await f.cli(['run', '--url', target]);
  assert.equal(unavailable.code, 2);
  assert.match(unavailable.stdout, /环境阻塞/);
  const blockedState = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/workflow.json'), 'utf8'));
  const blockedDir = 'outputs/' + blockedState.requests.findLast(r => r.stage === 'plan').runId;
  const blockedRun = JSON.parse(await fs.readFile(path.join(f.root, blockedDir, 'run.json'), 'utf8'));
  assert.equal(blockedRun.assessment.counts.blocked, 7);
  assert.equal(blockedRun.assessment.executionCoverage, 0);
  assert.equal(blockedRun.humanReview, 'pending');
});

test('配置真实环境入口的同类流程：Chrome、变量凭据、CSS 定位、日志脱敏与预检查', { timeout: 90000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  const app = await startDemo('fixed'); t.after(app.close);
  const env = { SDT_USERNAME: 'tester@example.com', SDT_PASSWORD: 'Correct123!' };
  const config = { name: 'intranet-runtime-fixture', baseUrl: app.url, browser: { channel: 'chrome', headless: true }, healthCheck: { path: '/login', expectedStatuses: [200] }, routes: { login: '/login', success: '/dashboard' }, credentials: { usernameEnv: 'SDT_USERNAME', passwordEnv: 'SDT_PASSWORD' } };
  await fs.writeFile(path.join(f.root, 'config/runtime.local.json'), JSON.stringify(config));
  const args = ['--env', 'config/runtime.local.json'];
  const doctor = await f.cli(['doctor', ...args], env);
  assert.equal(doctor.code, 0, doctor.stderr); assert.match(doctor.stdout, /预检查通过/);
  const casesFile = path.join(f.root, 'artifacts/cases.json');
  const cases = JSON.parse(await fs.readFile(casesFile, 'utf8'));
  for (const c of cases.cases) for (const s of c.steps) {
    if (s.action === 'fill' && s.value === env.SDT_USERNAME) { delete s.value; s.valueFromEnv = 'SDT_USERNAME'; s.selector = "input[name='email']"; delete s.label; }
    if (s.action === 'fill' && s.value === env.SDT_PASSWORD) { delete s.value; s.valueFromEnv = 'SDT_PASSWORD'; s.selector = "input[name='password']"; delete s.label; }
    if (s.path === '/login') { delete s.path; s.pathFromConfig = 'login'; }
    if (s.path === '/dashboard') { delete s.path; s.pathFromConfig = 'success'; }
  }
  await fs.writeFile(casesFile, JSON.stringify(cases));
  await f.approve('inputs'); await f.approve('test-spec'); await f.approve('cases');
  await f.approve('plan', args, env);
  const result = await f.cli(['run', ...args], env);
  assert.equal(result.code, 0, result.stderr + result.stdout);
  assert.ok(!result.stdout.includes(env.SDT_USERNAME)); assert.ok(!result.stdout.includes(env.SDT_PASSWORD));
  const state = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/workflow.json'), 'utf8'));
  const runId = state.requests.findLast(r => r.stage === 'plan').runId;
  for (const file of ['run.json', 'run.partial.json', 'progress.log', 'events.jsonl']) {
    const content = await fs.readFile(path.join(f.root, 'outputs', runId, file), 'utf8');
    // 原始测试规格与源码可能包含公开演示账号；执行结果和过程日志不得输出变量值。
    const checked = file.endsWith('.json') ? JSON.stringify(JSON.parse(content).results) : content;
    assert.ok(!checked.includes(env.SDT_PASSWORD), file);
    assert.ok(!checked.includes(env.SDT_USERNAME), file);
  }
  await f.approve('execution', ['--run', 'outputs/' + runId]);
  await f.approve('conclusion', ['--run', 'outputs/' + runId]);
  assert.equal((await f.cli(['finalize', '--run', 'outputs/' + runId])).code, 0);
});
