import test from 'node:test';
import assert from 'node:assert/strict';
import { readJson, validateModel, assess } from '../scripts/model.mjs';

const requirements = await readJson('tests/data/requirements.json');
const cases = await readJson('tests/data/cases.json');

test('未覆盖需求和孤立用例被拒绝', () => {
  const missing = structuredClone(cases); missing.cases = missing.cases.filter(c => !c.requirements.includes('REQ-005'));
  assert.ok(validateModel(requirements, missing).some(e => e.includes('REQ-005')));
  const orphan = structuredClone(cases); orphan.cases[0].requirements = ['UNKNOWN'];
  assert.ok(validateModel(requirements, orphan).some(e => e.includes('未知需求')));
});
test('不支持的执行步骤被拒绝', () => {
  const invalid = structuredClone(cases); invalid.cases[0].steps.push({ action: 'magic' });
  assert.ok(validateModel(requirements, invalid).some(e => e.includes('不支持动作')));
});
test('一个需求关联多个用例，任何一个失败都不能验收通过', () => {
  const results = cases.cases.map(c => ({ caseId: c.id, status: c.id === 'TC-004' ? 'failed' : 'passed' }));
  const result = assess(requirements, cases, results);
  assert.equal(result.matrix.find(r => r.requirementId === 'REQ-003').status, 'failed');
  assert.equal(result.accepted, false);
  assert.equal(result.executionCoverage, 1);
});
test('环境阻塞不计为执行覆盖或验收通过', () => {
  const result = assess(requirements, cases, cases.cases.map(c => ({ caseId: c.id, status: 'blocked' })));
  assert.equal(result.designCoverage, 1);
  assert.equal(result.executionCoverage, 0);
  assert.equal(result.acceptanceRate, 0);
  assert.equal(result.accepted, false);
});
test('未执行不能因其他用例通过而算作验收通过', () => {
  const result = assess(requirements, cases, []);
  assert.equal(result.accepted, false);
  assert.ok(result.matrix.every(r => r.status === 'not-run'));
});
