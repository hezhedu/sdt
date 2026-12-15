import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixture.mjs';
import { startDemo } from '../../demo/server.mjs';

test('使用已存在 CLI 和本机浏览器完成登录、机器断言、截图及人工结果核查', { skip: !process.env.SDT_LIVE_CLI_CONFIG, timeout: 120000 }, async t => {
  const f = await fixture(); t.after(f.cleanup);
  const app = await startDemo('fixed'); t.after(app.close);
  const local = JSON.parse(await fs.readFile(process.env.SDT_LIVE_CLI_CONFIG, 'utf8'));
  local.baseUrl = app.url; local.secretEnv = ['SDT_TEST_USER', 'SDT_TEST_PASSWORD'];
  await fs.writeFile(path.join(f.root, 'config/playwright-cli.local.json'), JSON.stringify(local));
  await f.complete('analysis', 'test-planning'); await f.complete('test-spec', 'test-planning');
  await f.complete('context', 'qa-project-context'); await f.complete('cases', 'test-case-management');
  await f.ok(['probe', '--config', 'config/playwright-cli.local.json']);
  const data = await f.read('data.json'); data.readiness = 'ready'; data.questions = []; data.datasets[0].state = 'ready'; data.datasets[0].owner = '隔离浏览器测试'; data.datasets[0].evidence = ['本次启动的本地演示服务']; await f.write('data.json', data);
  await f.complete('data', 'test-data-management');
  const use = await f.skill('execution', 'playwright-cli'); await f.approve('start'); await f.ok(['start']);
  const invoke = async task => { await f.write('live-task.json', { caseId: 'TC-001', ...task }); return f.ok(['cli', '--task', 'sessions/pilot/live-task.json'], { SDT_TEST_USER: 'tester@example.com', SDT_TEST_PASSWORD: 'Correct123!' }); };
  const state = await f.read('session.json');
  try {
    await invoke({ operation: 'open', args: [app.url + '/login', '--browser=chrome'], effect: 'navigate' });
    await invoke({ operation: 'snapshot', args: [], effect: 'read' });
    const fill = await invoke({ operation: 'fill', args: ["input[name='email']", { env: 'SDT_TEST_USER' }], effect: 'input' });
    assert.ok(!fill.stdout.includes('tester@example.com'));
    await invoke({ operation: 'fill', args: ["input[name='password']", { env: 'SDT_TEST_PASSWORD' }], effect: 'input' });
    await invoke({ operation: 'click', args: ["getByRole('button', { name: '登录' })"], effect: 'submit' });
    await invoke({ operation: 'run-code', args: ['async page => { await page.waitForURL("**/dashboard"); return {ok: await page.getByRole("heading", {name:"欢迎回来"}).isVisible() && await page.getByText("tester@example.com", {exact:true}).isVisible()}; }'], effect: 'read', assertion: { path: ['ok'], equals: true, covers: [0, 1] } });
    let run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
    await f.write('result.json', { caseId: 'TC-001', checkIds: [run.calls.at(-1).id] }); await f.ok(['record', '--file', 'sessions/pilot/result.json']);
    await invoke({ operation: 'screenshot', args: ['--filename=' + state.activeRun + '/evidence/final.png'], effect: 'read', evidenceFiles: [state.activeRun + '/evidence/final.png'] });
    await invoke({ operation: 'close', args: [], effect: 'read' });
    await f.ok(['finish-run']); await f.finish(use); await f.approve('execution');
    const result = await f.read('execution.json'); assert.equal(result.counts.passed, 1);
    run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
    assert.ok(run.calls.some(c => c.attachments?.length));
  } finally {
    // 失败路径仅关闭本测试创建的命名会话，不关闭用户其他浏览器。
    const { configuration, probe, invoke: directInvoke } = await import('../../scripts/collab/cli.mjs');
    const config = await configuration(path.join(f.root, 'config/playwright-cli.local.json'));
    const caps = await probe(config);
    const run = JSON.parse(await fs.readFile(path.join(f.root, state.activeRun, 'run.json'), 'utf8'));
    await directInvoke(config, caps, { operation: 'close', args: [], effect: 'read' }, run.sessionName).catch(() => {});
  }
});
