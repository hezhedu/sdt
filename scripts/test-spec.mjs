import fs from 'node:fs/promises';
import { readJson } from './model.mjs';
import { loadSnapshot, normativeRoles } from './inputs.mjs';

export const testSpecFile = 'artifacts/test-spec.json';
export const testSpecMarkdown = 'artifacts/test-spec.md';
const nonempty = v => typeof v === 'string' && v.trim().length > 0;
const list = v => Array.isArray(v) && v.length > 0 && v.every(nonempty);

export function validateTestSpec(spec, snapshot, requirements, { draft = false } = {}) {
  const errors = [];
  for (const key of ['id', 'title', 'version', 'objective']) if (!nonempty(spec[key])) errors.push(`Test Spec 缺少 ${key}`);
  if (spec.inputDigest !== snapshot.digest) errors.push('Test Spec 的输入摘要已失效，需重新分析');
  if (requirements.sourceSha256 !== snapshot.sources.find(s => s.path === requirements.source)?.sha256) errors.push('需求分析的主来源未登记到输入快照或摘要已失效');
  const reqIds = new Set((requirements.requirements ?? []).map(r => r.id));
  if (!reqIds.size || (!draft && requirements.openQuestions?.length)) errors.push('需求为空或存在未决问题');
  if (!list(spec.scope?.in) || !list(spec.scope?.out)) errors.push('测试范围与范围外事项必须明确');
  for (const key of ['entry', 'exit', 'blocked']) if (!list(spec.criteria?.[key])) errors.push(`缺少 ${key} 条件`);
  for (const key of ['target', 'browser']) if (!nonempty(spec.environment?.[key])) errors.push(`缺少环境 ${key}`);
  for (const key of ['accounts', 'data', 'dependencies']) if (!list(spec.environment?.[key])) errors.push(`缺少环境 ${key}（无依赖时明确填写无）`);
  if (!list(spec.risks)) errors.push('必须说明风险');
  if ((!draft && spec.openQuestions?.length) || !Array.isArray(spec.openQuestions)) errors.push('Test Spec 存在未决问题或缺少 openQuestions');
  const checkRefs = (refs, label, normative = false) => {
    if (!Array.isArray(refs) || !refs.length) { errors.push(`${label}: 缺少来源引用`); return; }
    let hasNormative = false;
    for (const ref of refs) {
      const source = snapshot.sources.find(s => s.id === ref.sourceId);
      if (!source) { errors.push(`${label}: 未知来源 ${ref.sourceId}`); continue; }
      if (!nonempty(ref.quote) || !source.content.includes(ref.quote)) errors.push(`${label}: 引用原文不存在于 ${ref.sourceId}`);
      if (normativeRoles.includes(source.role)) hasNormative = true;
    }
    if (normative && !hasNormative) errors.push(`${label}: 验收条件必须引用需求/行为规格，不能仅引用 plan/todo`);
  };
  if (!Array.isArray(spec.strategy) || !spec.strategy.length) errors.push('缺少测试策略');
  for (const s of spec.strategy ?? []) {
    if (!nonempty(s.level) || !nonempty(s.method) || !nonempty(s.rationale)) errors.push('测试策略缺少层级、方法或理由');
    if (s.sourceRefs?.length) checkRefs(s.sourceRefs, '测试策略');
  }
  const conditions = spec.conditions ?? [];
  if (!conditions.length || new Set(conditions.map(c => c.id)).size !== conditions.length) errors.push('测试条件为空或 ID 重复');
  for (const c of conditions) {
    for (const key of ['id', 'title', 'given', 'when', 'then', 'level', 'automation', 'priority']) if (!nonempty(c[key])) errors.push(`${c.id}: 缺少 ${key}`);
    if (!Array.isArray(c.requirementIds) || !c.requirementIds.length || c.requirementIds.some(id => !reqIds.has(id))) errors.push(`${c.id}: 缺少或引用未知需求`);
    checkRefs(c.sourceRefs, c.id, true);
  }
  for (const id of reqIds) if (!conditions.some(c => c.requirementIds?.includes(id))) errors.push(`${id}: 没有测试条件`);
  if (!Array.isArray(spec.conflicts)) errors.push('必须显式记录 conflicts（没有冲突时为空数组）');
  for (const conflict of spec.conflicts ?? []) {
    checkRefs(conflict.sourceRefs, conflict.id ?? '冲突');
    if (!draft && (conflict.status !== 'resolved' || !nonempty(conflict.resolution))) errors.push(`${conflict.id}: 存在未解决的输入冲突`);
  }
  const reviewedIds = new Set((spec.sourceAnalysis ?? []).map(s => s.sourceId));
  for (const source of snapshot.sources) if (!reviewedIds.has(source.id)) errors.push(`${source.id}: 未记录输入分析，不能悄悄忽略文档`);
  for (const analysis of spec.sourceAnalysis ?? []) {
    if (!snapshot.sources.some(s => s.id === analysis.sourceId) || !nonempty(analysis.usage) || !nonempty(analysis.findings)) errors.push('输入分析必须包含有效 sourceId、用途与发现');
  }
  return errors;
}

export async function loadTestSpec() {
  const snapshot = await loadSnapshot();
  const requirements = await readJson('artifacts/requirements.json');
  const spec = await readJson(testSpecFile);
  const errors = validateTestSpec(spec, snapshot, requirements);
  if (errors.length) throw new Error(errors.join('\n'));
  return { snapshot, requirements, spec };
}

export function validateCaseTrace(spec, cases) {
  const errors = [];
  const conditions = new Map(spec.conditions.map(c => [c.id, c]));
  for (const c of cases.cases) {
    if (!Array.isArray(c.testConditions) || !c.testConditions.length) { errors.push(`${c.id}: 缺少 testConditions，请关联 Test Spec 条件`); continue; }
    for (const id of c.testConditions) {
      const condition = conditions.get(id);
      if (!condition) errors.push(`${c.id}: 未知测试条件 ${id}`);
      else if (!condition.requirementIds.every(r => c.requirements.includes(r))) errors.push(`${c.id}: 测试条件与需求关联不一致`);
    }
    for (const req of c.requirements) if (!c.testConditions.some(id => conditions.get(id)?.requirementIds.includes(req))) errors.push(`${c.id}: ${req} 未通过测试条件追踪`);
  }
  for (const condition of spec.conditions) if (!cases.cases.some(c => c.testConditions?.includes(condition.id))) errors.push(`${condition.id}: 没有关联用例`);
  return errors;
}

const cell = v => String(v).replaceAll('|', '\\|').replaceAll('\n', '<br>');
export function renderTestSpec(spec, snapshot) {
  const bullets = values => values.map(v => '- ' + v).join('\n');
  return `# ${spec.title} — ${spec.version}\n\nID：${spec.id}；状态：待人工确认，以 workflow.json 中的当前摘要为准。\n\n## 目标\n\n${spec.objective}\n\n## 输入与来源分析\n\n| 来源 | 类型 / 状态 | 用途 | 发现 |\n|---|---|---|---|\n${spec.sourceAnalysis.map(a => { const s = snapshot.sources.find(x => x.id === a.sourceId); return `| ${cell(a.sourceId)} / ${cell(s.path)} | ${s.role} / ${s.status} | ${cell(a.usage)} | ${cell(a.findings)} |`; }).join('\n')}\n\n缺失可选输入：${snapshot.missing.map(s => s.id).join('、') || '无'}\n\n## 测试范围\n\n${bullets(spec.scope.in)}\n\n## 范围外\n\n${bullets(spec.scope.out)}\n\n## 测试策略\n\n${spec.strategy.map(s => `- ${s.level} / ${s.method}：${s.rationale}${s.sourceRefs?.length ? '（来源 ' + s.sourceRefs.map(r => r.sourceId).join(', ') + '）' : ''}`).join('\n')}\n\n## 环境与数据\n\n- 目标：${spec.environment.target}\n- 浏览器：${spec.environment.browser}\n- 账号：${spec.environment.accounts.join('；')}\n- 数据：${spec.environment.data.join('；')}\n- 依赖：${spec.environment.dependencies.join('；')}\n\n## 测试条件与追踪\n\n${spec.conditions.map(c => `### ${c.id} ${c.title}\n\n- 需求：${c.requirementIds.join(', ')}\n- Given：${c.given}\n- When：${c.when}\n- Then：${c.then}\n- 层级 / 执行方式 / 优先级：${c.level} / ${c.automation} / ${c.priority}\n${c.sourceRefs.map(r => '- 来源 ' + r.sourceId + '：' + r.quote).join('\n')}`).join('\n\n')}\n\n## 进入条件\n\n${bullets(spec.criteria.entry)}\n\n## 退出条件\n\n${bullets(spec.criteria.exit)}\n\n## 阻塞条件\n\n${bullets(spec.criteria.blocked)}\n\n## 风险\n\n${bullets(spec.risks)}\n\n## 冲突与处理\n\n${spec.conflicts.length ? spec.conflicts.map(c => `- ${c.id} ${c.summary}：${c.status} / ${c.resolution}\n${c.sourceRefs.map(r => `  - ${r.sourceId}：${r.quote}`).join('\n')}`).join('\n') : '未记录冲突；这是 agent 分析结果，不代表程序证明文档语义一致。'}\n\n## 未决问题\n\n${spec.openQuestions.length ? bullets(spec.openQuestions) : '无'}\n\n输入摘要：${spec.inputDigest}\n`;
}

export async function writeTestSpecMarkdown() {
  const model = await loadTestSpec();
  const markdown = renderTestSpec(model.spec, model.snapshot);
  await fs.writeFile(testSpecMarkdown, markdown);
  console.log(`Test Spec 校验通过：${model.spec.conditions.length} 条测试条件。可读规格已生成：${testSpecMarkdown}`);
  return { ...model, markdown };
}
