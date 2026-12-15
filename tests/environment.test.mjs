import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadEnvironment, resolveStep, redactor, sanitizeResults } from '../scripts/environment.mjs';
import { validateModel, readJson } from '../scripts/model.mjs';
import { fixture } from './fixture.mjs';

const settings = () => ({ name: 'intranet-fixture', baseUrl: 'https://test.internal', browser: { channel: 'chrome', headless: true }, routes: { login: '/app/login', success: '/app/home' }, credentials: { usernameEnv: 'SDT_USERNAME', passwordEnv: 'SDT_PASSWORD' } });
const credentials = { SDT_USERNAME: 'fixture-user', SDT_PASSWORD: 'fixture-password' };
const save = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2));

test('环境变量绑定、路径前缀和 CSS 定位均可通过输入校验', async () => {
  const r = await readJson('tests/data/requirements.json');
  const cases = await readJson('tests/data/cases.json');
  cases.cases[0].steps[0] = { action: 'goto', pathFromConfig: 'login' };
  cases.cases[0].steps[1] = { action: 'fill', selector: '#user', valueFromEnv: 'SDT_USERNAME' };
  assert.deepEqual(validateModel(r, cases), []);
  assert.equal(resolveStep(cases.cases[0].steps[0], settings(), credentials).path, '/app/login');
  assert.equal(resolveStep(cases.cases[0].steps[1], settings(), credentials).value, 'fixture-user');
  assert.throws(() => resolveStep({ action: 'fill', valueFromEnv: 'SDT_PASSWORD' }, settings(), {}), /SDT_PASSWORD/);
  assert.throws(() => resolveStep({ action: 'goto', pathFromConfig: 'missing' }, settings(), credentials), /routes 缺少/);
});

test('支持 Windows UTF-8 BOM，拒绝占位地址和 URL 中的凭据', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdt-env-unit-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'settings.json');
  await fs.writeFile(file, '\uFEFF' + JSON.stringify(settings()));
  const runtime = await loadEnvironment(file, credentials);
  assert.equal(runtime.config.browser.channel, 'chrome');
  assert.ok(!JSON.stringify(runtime.context).includes(credentials.SDT_PASSWORD));
  assert.ok(!JSON.stringify(runtime.context).includes(credentials.SDT_USERNAME));
  await save(file, { ...settings(), baseUrl: 'https://CHANGE-ME.invalid' });
  await assert.rejects(loadEnvironment(file, credentials), /占位/);
  await save(file, { ...settings(), baseUrl: 'https://user:secret@test.internal' });
  await assert.rejects(loadEnvironment(file, credentials), /无账号/);
  await save(file, settings());
  await assert.rejects(loadEnvironment(file, {}), /缺少环境变量/);
});

test('错误和实际结果中的凭据可脱敏，原对象不被改写', () => {
  const scrub = redactor(Object.values(credentials));
  const original = { error: 'fill fixture-password failed', actual: ['fixture-user'] };
  assert.deepEqual(scrub(original), { error: 'fill [已隐藏] failed', actual: ['[已隐藏]'] });
  assert.equal(original.error, 'fill fixture-password failed');
  const safe = sanitizeResults([{ caseId: 'TC-001', status: 'passed', steps: [{ status: 'passed', actual: 'passed' }] }], redactor(['passed']));
  assert.equal(safe[0].status, 'passed', '脱敏不能改写结果状态');
  assert.equal(safe[0].steps[0].status, 'passed');
  assert.equal(safe[0].steps[0].actual, '[已隐藏]');
});

test('环境文件和账号身份改变会使执行计划确认失效', async t => {
  const f = await fixture(); t.after(f.cleanup);
  const file = path.join(f.root, 'config/runtime.local.json');
  await save(file, settings());
  await f.approve('inputs'); await f.approve('test-spec'); await f.approve('cases');
  await f.approve('plan', ['--env', 'config/runtime.local.json'], credentials);
  const otherUser = await f.cli(['run', '--env', 'config/runtime.local.json'], { ...credentials, SDT_USERNAME: 'different-user' });
  assert.equal(otherUser.code, 2); assert.match(otherUser.stderr, /尚未人工确认/);
  const changed = settings(); changed.timeouts = { assertionMs: 12000 };
  await save(file, changed);
  const result = await f.cli(['run', '--env', 'config/runtime.local.json'], credentials);
  assert.equal(result.code, 2); assert.match(result.stderr, /尚未人工确认/);
  assert.equal((await f.cli(['run', '--env', 'config/runtime.local.json', '--url', 'http://other.internal'], credentials)).code, 2);
});
