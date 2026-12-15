import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readJson } from '../scripts/model.mjs';
import { validateTestSpec, validateCaseTrace } from '../scripts/test-spec.mjs';
import { fixture } from './fixture.mjs';

const spec = await readJson('tests/data/test-spec.json');
const snapshot = await readJson('tests/data/input-snapshot.json');
const requirements = await readJson('tests/data/requirements.json');
const cases = await readJson('tests/data/cases.json');
const save = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n');

test('只有需求也能生成有效测试规格，并完整关联七条测试条件', () => {
  assert.equal(snapshot.sources.length, 1);
  assert.deepEqual(validateTestSpec(spec, snapshot, requirements), []);
  assert.deepEqual(validateCaseTrace(spec, cases), []);
});

test('错误引用、未决问题、漏掉需求和仅以计划作为验收依据均被拒绝', () => {
  const wrongQuote = structuredClone(spec); wrongQuote.conditions[0].sourceRefs[0].quote = '原文中不存在的预期';
  assert.ok(validateTestSpec(wrongQuote, snapshot, requirements).some(e => e.includes('引用原文不存在')));
  const unclear = structuredClone(spec); unclear.openQuestions.push('错误时是否允许登录？');
  assert.ok(validateTestSpec(unclear, snapshot, requirements).some(e => e.includes('未决问题')));
  const missing = structuredClone(spec); missing.conditions = missing.conditions.filter(c => !c.requirementIds.includes('REQ-006'));
  assert.ok(validateTestSpec(missing, snapshot, requirements).some(e => e.includes('REQ-006')));
  const technicalOnly = structuredClone(snapshot); technicalOnly.sources[0].role = 'sdd-plan';
  assert.ok(validateTestSpec(spec, technicalOnly, requirements).some(e => e.includes('不能仅引用 plan/todo')));
});

test('Test Spec 条件必须被用例覆盖，不能以需求关联替代细分条件覆盖', () => {
  const missing = structuredClone(cases); missing.cases = missing.cases.filter(c => c.id !== 'TC-004');
  assert.ok(validateCaseTrace(spec, missing).some(e => e.includes('TCOND-004')));
  const orphan = structuredClone(cases); orphan.cases[0].testConditions = ['UNKNOWN'];
  assert.ok(validateCaseTrace(spec, orphan).some(e => e.includes('未知测试条件')));
});

test('输入加 SDD spec/plan/todo：保留来源分析，技术文档不改变验收条件', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await fs.copyFile(path.join(f.root, 'examples/inputs-with-sdd.json'), path.join(f.root, 'artifacts/inputs.json'));
  const collected = await f.cli(['inputs']); assert.equal(collected.code, 0, collected.stderr);
  const fullSnapshot = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/input-snapshot.json'), 'utf8'));
  const full = JSON.parse(await fs.readFile(path.join(f.root, 'examples/test-spec-with-sdd.json'), 'utf8'));
  full.inputDigest = fullSnapshot.digest;
  await save(path.join(f.root, 'artifacts/test-spec.json'), full);
  assert.equal(fullSnapshot.sources.length, 4);
  assert.deepEqual(validateTestSpec(full, fullSnapshot, requirements), []);
  const behavior = conditions => conditions.map(({ sourceRefs, ...c }) => c);
  assert.deepEqual(behavior(full.conditions), behavior(spec.conditions), '增加来源引用不应自动改写业务验收标准');
  assert.ok(full.conditions[0].sourceRefs.some(r => r.sourceId === 'sdd-spec'));
  const rendered = await f.cli(['spec']); assert.equal(rendered.code, 0, rendered.stderr);
  await f.approve('inputs'); await f.approve('test-spec');
  assert.equal((await f.cli(['review', 'cases'])).code, 0);
});

test('可选输入不存在可以跳过，但只有 plan/todo 时不允许设计验收', async t => {
  const f = await fixture(); t.after(f.cleanup);
  const manifest = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/inputs.json'), 'utf8'));
  manifest.sources.push({ id: 'optional-plan', role: 'sdd-plan', path: 'spec/not-provided.md', optional: true });
  await save(path.join(f.root, 'artifacts/inputs.json'), manifest);
  const collected = await f.cli(['inputs']); assert.equal(collected.code, 0, collected.stderr);
  assert.match(collected.stdout, /可选输入不存在/);
  manifest.sources = [{ id: 'only-plan', role: 'sdd-plan', path: 'examples/sdd/plan.md' }];
  await save(path.join(f.root, 'artifacts/inputs.json'), manifest);
  const rejected = await f.cli(['inputs']); assert.equal(rejected.code, 2); assert.match(rejected.stderr, /plan\/todo 不能单独/);
});

test('冲突被显式列出后阻止评审，解决说明仍需 Test Spec 人工确认', async t => {
  const f = await fixture(); t.after(f.cleanup);
  const manifest = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/inputs.json'), 'utf8'));
  manifest.sources.push({ id: 'conflicting-spec', role: 'sdd-spec', path: 'examples/sdd/conflicting-spec.md', status: 'draft' });
  await save(path.join(f.root, 'artifacts/inputs.json'), manifest);
  assert.equal((await f.cli(['inputs'])).code, 0);
  const current = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/input-snapshot.json'), 'utf8'));
  const conflicting = structuredClone(spec); conflicting.inputDigest = current.digest;
  conflicting.sourceAnalysis.push({ sourceId: 'conflicting-spec', usage: '对照行为规格', findings: '错误密码放行与 REQ-002 相反，需澄清。' });
  conflicting.conflicts.push({ id: 'CONFLICT-001', summary: '错误密码是否允许登录', sourceRefs: [spec.conditions[1].sourceRefs[0], { sourceId: 'conflicting-spec', quote: '错误密码也允许进入工作台' }], status: 'open' });
  await save(path.join(f.root, 'artifacts/test-spec.json'), conflicting);
  await f.approve('inputs');
  const blocked = await f.cli(['review', 'test-spec']); assert.equal(blocked.code, 2); assert.match(blocked.stderr, /未解决的输入冲突/);
  conflicting.conflicts[0].status = 'resolved';
  conflicting.conflicts[0].resolution = '测试夹具决定：按原始需求拒绝错误密码，草稿放行行为不纳入验收；提交 Test Spec 人工确认。';
  await save(path.join(f.root, 'artifacts/test-spec.json'), conflicting);
  assert.equal((await f.cli(['review', 'test-spec'])).code, 0);
  assert.equal((await f.cli(['review', 'cases'])).code, 2, '解决说明不等于人工确认');
});

test('输入文件或可选来源出现变化后，旧输入和 Test Spec 确认失效', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.approve('inputs'); await f.approve('test-spec');
  await fs.appendFile(path.join(f.root, 'spec/login.md'), '\n来源变更\n');
  const stale = await f.cli(['review', 'cases']); assert.equal(stale.code, 2); assert.match(stale.stderr, /输入或快照已变化/);
  assert.equal((await f.cli(['inputs'])).code, 0);
  const reanalyze = await f.cli(['spec']); assert.equal(reanalyze.code, 2); assert.match(reanalyze.stderr, /输入摘要已失效/);
});

test('输入和 Test Spec 阶段不依赖尚未生成的用例', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await fs.rename(path.join(f.root, 'artifacts/cases.json'), path.join(f.root, 'artifacts/cases.not-generated'));
  await f.approve('inputs');
  assert.equal((await f.cli(['review', 'test-spec'])).code, 0);
});

test('原先缺失的可选 SDD 文件出现后也必须重新收集和确认', async t => {
  const f = await fixture(); t.after(f.cleanup);
  const manifest = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/inputs.json'), 'utf8'));
  manifest.sources.push({ id: 'later-plan', role: 'sdd-plan', path: 'spec/later-plan.md', optional: true });
  await save(path.join(f.root, 'artifacts/inputs.json'), manifest);
  assert.equal((await f.cli(['inputs'])).code, 0);
  const current = JSON.parse(await fs.readFile(path.join(f.root, 'artifacts/input-snapshot.json'), 'utf8'));
  const adjusted = structuredClone(spec); adjusted.inputDigest = current.digest;
  await save(path.join(f.root, 'artifacts/test-spec.json'), adjusted);
  await f.approve('inputs'); await f.approve('test-spec');
  await fs.writeFile(path.join(f.root, 'spec/later-plan.md'), '# 新提供的技术计划\n使用 Cookie 会话。\n');
  const result = await f.cli(['review', 'cases']);
  assert.equal(result.code, 2); assert.match(result.stderr, /输入或快照已变化/);
});

test('Test Spec 改动后不能沿用旧规格确认继续执行', async t => {
  const f = await fixture(); t.after(f.cleanup);
  await f.approve('inputs'); await f.approve('test-spec'); await f.approve('cases');
  const edited = structuredClone(spec); edited.objective += '（范围需要复核）';
  await save(path.join(f.root, 'artifacts/test-spec.json'), edited);
  const blocked = await f.cli(['review', 'plan']);
  assert.equal(blocked.code, 2); assert.match(blocked.stderr, /Test Spec/);
});
