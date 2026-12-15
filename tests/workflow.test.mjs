import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fixture } from './fixture.mjs';
import { describeStep } from '../scripts/progress.mjs';

test('阶段必须顺序确认，输入变化使确认失效，旧自审不能放行', async t => {
  const f = await fixture(); t.after(f.cleanup);
  assert.equal((await f.cli(['run'])).code, 2);
  assert.equal((await f.cli(['review', 'cases'])).code, 2);
  assert.equal((await f.cli(['confirm', 'not-a-token', '--reviewer', 'test', '--note', 'test'])).code, 2);
  const request = await f.approve('inputs');
  assert.equal((await f.cli(['confirm', request.token, '--reviewer', 'test', '--note', '重复'])).code, 2);
  assert.equal((await f.cli(['review', 'cases'])).code, 2, '没有 Test Spec 确认不能审用例');
  await f.approve('test-spec');
  await f.approve('cases');
  assert.equal((await f.cli(['run'])).code, 2, '没有执行计划确认，不能运行');
  await f.approve('plan');
  assert.equal((await f.cli(['run', '--mode', 'buggy'])).code, 2, '不能使用正常版授权运行缺陷版');
  const file = path.join(f.root, 'artifacts/cases.json');
  const original = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, original + '\n');
  assert.equal((await f.cli(['run'])).code, 2, '用例变化后旧确认失效');
  assert.equal((await f.cli(['review', 'plan'])).code, 2);
  await fs.writeFile(file, original);
  await fs.appendFile(path.join(f.root, 'scripts/progress.mjs'), '\n// changed\n');
  assert.equal((await f.cli(['run'])).code, 2, '执行代码改变后计划确认失效');
});

test('待确认产物改变后不能确认旧令牌', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.approve('inputs');
  await f.cli(['review', 'test-spec']);
  const state = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/workflow.json'), 'utf8'));
  await fs.appendFile(path.join(f.root, 'artifacts/requirements.json'), '\n');
  const result = await f.cli(['confirm', state.requests.at(-1).token, '--reviewer', 'test', '--note', '旧内容']);
  assert.equal(result.code, 2); assert.match(result.stderr, /内容已改变/);
});

test('旧自动四轮入口不能绕过确认', async t => {
  const f = await fixture(); t.after(f.cleanup);
  const result = await f.cli(['verify']);
  assert.equal(result.code, 2); assert.match(result.stderr, /每轮必须/);
});

test('过程描述隐藏密码输入', () => {
  const description = describeStep({ action: 'fill', label: 'Password', value: 'sensitive-test-value' });
  assert.ok(!description.includes('sensitive-test-value')); assert.match(description, /已隐藏/);
});
