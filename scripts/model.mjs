import fs from 'node:fs/promises';
import { createHash } from 'node:crypto';

export const sha = value => createHash('sha256').update(value).digest('hex');
export const readJson = async path => JSON.parse((await fs.readFile(path, 'utf8')).replace(/^\uFEFF/, ''));

export function validateModel(requirements, cases) {
  const errors = [];
  const rs = requirements.requirements ?? [], cs = cases.cases ?? [];
  const ids = new Set(rs.map(r => r.id));
  if (!rs.length || !cs.length) errors.push('需求和用例不能为空');
  if (ids.size !== rs.length) errors.push('需求 ID 重复');
  if (new Set(cs.map(c => c.id)).size !== cs.length) errors.push('用例 ID 重复');
  if (requirements.openQuestions?.length) errors.push('存在未解决的需求问题');
  for (const r of rs) for (const key of ['id', 'title', 'sourceAnchor', 'given', 'when', 'then', 'risk']) {
    if (typeof r[key] !== 'string' || !r[key].trim()) errors.push(`${r.id}: 缺少 ${key}`);
  }
  for (const c of cs) {
    if (!c.id || !c.title || !c.precondition) errors.push('用例必须有 ID、标题和前置条件');
    if (!c.requirements?.length || c.requirements.some(id => !ids.has(id))) errors.push(`${c.id}: 缺少或引用未知需求`);
    if (!c.steps?.length || !c.steps.some(s => s.action?.startsWith('expect'))) errors.push(`${c.id}: 缺少步骤或断言`);
    for (const s of c.steps ?? []) {
      const required = { goto: ['path'], fill: ['value'], click: [], expectText: ['text'], expectBodyText: ['text'], expectUrl: ['path'], expectHidden: [] }[s.action];
      if (!required) { errors.push(`${c.id}: 不支持动作 ${s.action}`); continue; }
      if (required.some(k => typeof s[k] !== 'string' && typeof s[{ path: 'pathFromConfig', value: 'valueFromEnv', text: 'textFromEnv' }[k]] !== 'string')) errors.push(`${c.id}: ${s.action} 参数不完整`);
      for (const [literal, reference] of [['path', 'pathFromConfig'], ['value', 'valueFromEnv'], ['text', 'textFromEnv']]) {
        if (s[literal] !== undefined && s[reference] !== undefined) errors.push(`${c.id}: ${literal} 与 ${reference} 不能同时配置`);
        if (s[reference] !== undefined && (typeof s[reference] !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(s[reference]))) errors.push(`${c.id}: ${reference} 引用无效`);
      }
      if (s.action === 'fill' && !(typeof s.selector === 'string' || typeof s.label === 'string')) errors.push(`${c.id}: fill 缺少 selector 或 label`);
      if (['click', 'expectHidden'].includes(s.action) && !(typeof s.selector === 'string' || (typeof s.role === 'string' && typeof s.name === 'string'))) errors.push(`${c.id}: ${s.action} 缺少定位信息`);
      if (s.action === 'expectText' && !(typeof s.selector === 'string' || typeof s.role === 'string')) errors.push(`${c.id}: expectText 缺少定位信息`);
      if (['goto', 'expectUrl'].includes(s.action) && s.path !== undefined && (typeof s.path !== 'string' || !s.path.startsWith('/') || s.path.startsWith('//') || s.path.includes('\\'))) errors.push(`${c.id}: path 必须为站内绝对路径`);
    }
  }
  for (const r of rs) if (!cs.some(c => c.requirements?.includes(r.id))) errors.push(`${r.id}: 没有关联用例`);
  return errors;
}

export async function loadInputs() {
  const { loadTestSpec, validateCaseTrace } = await import('./test-spec.mjs');
  const { snapshot, spec: testSpec } = await loadTestSpec();
  const requirements = await readJson('artifacts/requirements.json');
  const cases = await readJson('artifacts/cases.json');
  const errors = validateModel(requirements, cases);
  errors.push(...validateCaseTrace(testSpec, cases));
  const spec = await fs.readFile(requirements.source);
  if (sha(spec) !== requirements.sourceSha256) errors.push('源规格已改变，需要重新分析和评审');
  if (errors.length) throw new Error(errors.join('\n'));
  const review = { reviewer: '阶段人工确认，见 workflow.json', hashes: {} };
  for (const file of ['artifacts/requirements.json', 'artifacts/cases.json', 'artifacts/test-spec.json', 'artifacts/input-snapshot.json']) review.hashes[file] = sha(await fs.readFile(file));
  return { requirements, cases, review, testSpec, snapshot };
}

export function assess(requirements, cases, results) {
  const matrix = requirements.requirements.map(r => {
    const linked = cases.cases.filter(c => c.requirements.includes(r.id));
    const runs = linked.map(c => results.find(x => x.caseId === c.id));
    const statuses = runs.map(x => x?.status ?? 'not-run');
    const status = !linked.length ? 'uncovered' : ['failed', 'error', 'blocked', 'not-run'].find(x => statuses.includes(x)) ?? 'passed';
    return { requirementId: r.id, title: r.title, cases: linked.map(c => c.id), status };
  });
  return {
    matrix,
    designCoverage: matrix.filter(r => r.cases.length).length / matrix.length,
    executionCoverage: matrix.filter(r => r.cases.length && r.cases.every(id => ['passed', 'failed'].includes(results.find(x => x.caseId === id)?.status))).length / matrix.length,
    acceptanceRate: matrix.filter(r => r.status === 'passed').length / matrix.length,
    accepted: matrix.length > 0 && matrix.every(r => r.status === 'passed'),
    counts: Object.fromEntries(['passed', 'failed', 'error', 'blocked', 'not-run'].map(s => [s, results.filter(r => r.status === s).length])),
  };
}
