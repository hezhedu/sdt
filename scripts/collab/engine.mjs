import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { read, write, sha, hashFiles, now, inside, event, nonempty } from './common.mjs';
import { scanInputs } from '../inputs.mjs';
import { validateTestSpec } from '../test-spec.mjs';
import { configuration, probe, invoke, checkTask, effects } from './cli.mjs';

export const stages = ['analysis', 'test-spec', 'context', 'cases', 'data', 'execution', 'summary'];
export const labels = { analysis: '需求分析', 'test-spec': 'Test Spec 初稿', context: '业务背景与修订规格', cases: '测试用例', data: '测试数据与执行范围', execution: '执行结果', summary: '结果汇总' };
export const stageSkills = { analysis: ['test-planning'], 'test-spec': ['test-planning'], context: ['qa-project-context'], cases: ['test-case-management'], data: ['test-data-management'], execution: ['playwright-cli'], summary: ['qa-metrics', 'qa-report-humanizer'] };
const requiredReferences = { 'test-planning': ['references/workflow-templates.md'], 'qa-project-context': ['references/examples.md'], 'test-case-management': ['references/linting.md', 'references/import-and-traceability.md'], 'test-data-management': ['references/seeding-and-synthetic.md'], 'playwright-cli': ['references/session-management.md', 'references/running-code.md'], 'qa-metrics': ['references/dashboards.md'], 'qa-report-humanizer': ['references/filler-blocklist.md'] };
const artifactFiles = { analysis: ['requirements.json'], 'test-spec': ['test-spec-draft.json'], context: ['context.json', 'test-spec.json'], cases: ['cases.json'], data: ['data.json', 'execution-plan.json'], execution: ['execution.json', 'execution.md'], summary: ['summary.json', 'summary.md'] };
const file = (s, name) => path.join(s.dir, name);
const required = (condition, message) => { if (!condition) throw new Error(message); };

export async function session(id) {
  required(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id ?? ''), 'session ID 只能使用字母、数字、下划线、横线');
  const dir = path.join('sessions', id);
  return { ...(await read(path.join(dir, 'session.json'))), dir };
}
async function saveSession(s) { const { dir, ...data } = s; await write(file(s, 'session.json'), data); }
export async function init(id, manifest = 'artifacts/inputs.json') {
  required(/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id ?? ''), '请指定有效 --session');
  const dir = path.join('sessions', id);
  try { await fs.access(dir); throw new Error('会话已存在，不覆盖历史'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  const snapshot = await scanInputs(manifest);
  await fs.mkdir(dir, { recursive: true });
  const state = { id, schemaVersion: 3, createdAt: now(), manifest, inputDigest: snapshot.digest, revisions: {}, activeRun: null };
  await write(path.join(dir, 'session.json'), state);
  await write(path.join(dir, 'input-snapshot.json'), snapshot);
  for (const [name, template] of Object.entries(await read('templates/collab/artifacts.json'))) {
    if (name === 'requirements.json') { template.source = snapshot.sources.find(s => ['requirements', 'sdd-spec'].includes(s.role)).path; template.sourceSha256 = snapshot.sources.find(s => s.path === template.source).sha256; }
    if (name === 'test-spec-draft.json') { template.inputDigest = snapshot.digest; template.id = 'TEST-SPEC-' + id; }
    await write(path.join(dir, name), template);
  }
  await write(path.join(dir, 'approvals.json'), []); await write(path.join(dir, 'interactions.json'), []); await write(path.join(dir, 'skill-uses.json'), []);
  await event(dir, '会话已建立', { id, inputs: snapshot.sources.map(s => ({ id: s.id, role: s.role, path: s.path, status: s.status })), next: '加载 test-planning 的需求分析与分解部分，先写需求分析再请求人工确认' });
  return { ...state, dir };
}

async function snapshot(s) {
  const current = await scanInputs(s.manifest);
  required(current.digest === s.inputDigest, '输入已变化。请新建会话，或明确归档后重新分析；不沿用旧确认');
  return current;
}
async function artifacts(s, stage) { return (artifactFiles[stage] ?? []).map(name => file(s, name)); }
async function stageFiles(s, stage) {
  const index = stages.indexOf(stage);
  const names = stages.slice(0, index + 1).filter(x => x !== 'execution');
  const files = [];
  for (const name of names) files.push(...await artifacts(s, name));
  if (index >= 4) {
    const plan = await read(file(s, 'execution-plan.json'));
    if (plan.cliConfig) files.push(plan.cliConfig);
    files.push(file(s, 'cli-probe.json'));
  }
  if (index >= 5) {
    required(s.activeRun, '尚未开始测试执行');
    files.push(...await artifacts(s, 'execution'));
    files.push(path.join(s.activeRun, 'run.json'));
    const run = await read(path.join(s.activeRun, 'run.json'));
    for (const call of run.calls) {
      files.push(inside(s.activeRun, call.evidence));
      for (const attachment of call.attachments ?? []) files.push(inside(s.activeRun, attachment));
    }
    for (const result of run.results) for (const evidence of result.evidence ?? []) files.push(inside(s.activeRun, evidence));
  }
  return files;
}
export async function fingerprint(s, kind, context = {}) {
  await snapshot(s);
  let stage = kind;
  if (kind === 'start' || kind === 'resume' || kind === 'manual-result') stage = 'data';
  if (kind === 'action') stage = context.purpose === 'exploration' ? 'test-spec' : 'cases';
  const files = [file(s, 'input-snapshot.json'), ...await stageFiles(s, stage)];
  if (kind === 'action') files.push(context.task, context.config, file(s, 'cli-probe.json'));
  if (kind === 'resume') files.push(path.join(s.activeRun, 'run.json'));
  if (kind === 'manual-result') {
    const value = await read(context.resultFile);
    files.push(context.resultFile, path.join(s.activeRun, 'run.json'));
    for (const evidence of value.evidence ?? []) files.push(inside(s.activeRun, evidence));
  }
  const revision = Object.fromEntries(stages.slice(0, stages.indexOf(stage) + 1).map(k => [k, s.revisions[k] ?? 0]));
  const hashes = await hashFiles(files);
  return { digest: sha(JSON.stringify({ version: 3, kind, context, revisions: revision, hashes })), hashes };
}
export async function approved(s, kind, context = {}) {
  const current = await fingerprint(s, kind, context);
  const entry = (await read(file(s, 'approvals.json'))).findLast(a => a.kind === kind && a.digest === current.digest && a.status === 'approved' && !a.consumedAt);
  required(entry, `缺少有效人工确认：${labels[kind] ?? kind}；产物变化时必须重新展示确认`);
  return entry;
}
async function preceding(s, stage) {
  for (const previous of stages.slice(0, stages.indexOf(stage))) await approved(s, previous);
}
async function noQuestions(s) {
  const pending = (await read(file(s, 'interactions.json'))).filter(i => !i.answer);
  required(!pending.length, `存在待人工回答的问题：${pending.map(i => i.id).join(', ')}。不要猜测或继续操作`);
}

export async function skillLoad(s, stage, name) {
  required(stages.includes(stage), '未知阶段');
  const allowed = [...(stageSkills[stage] ?? []), ...(stage === 'context' ? ['exploratory-testing', 'playwright-cli'] : []), ...(stage === 'data' ? ['playwright-cli'] : [])];
  required(allowed.includes(name), '该技能不在本阶段路由中');
  const root = path.join('.opencode', 'skills', name);
  const content = await fs.readFile(path.join(root, 'SKILL.md'), 'utf8');
  const uses = await read(file(s, 'skill-uses.json'));
  const entry = { id: randomUUID(), stage, skill: name, loadedAt: now(), mechanism: 'local-file-loader', instructionFile: path.join(root, 'SKILL.md'), instructionSha256: sha(content), status: 'loaded', references: [] };
  uses.push(entry); await write(file(s, 'skill-uses.json'), uses);
  console.log(`技能原文已实际读取：${name}；调用 ID ${entry.id}\n${content}\n\n请按主 SDT 的阶段边界执行此技能；不要安装工具或转入未授权的平台。必要参考文件用 skill-reference 命令加载。`);
  return entry;
}
export async function skillReference(s, id, relative) {
  const uses = await read(file(s, 'skill-uses.json')), use = uses.find(u => u.id === id && u.status === 'loaded');
  required(use, '没有对应的已加载技能');
  const root = path.dirname(use.instructionFile), target = inside(root, path.join(root, relative));
  const content = await fs.readFile(target, 'utf8');
  use.references.push({ path: target, sha256: sha(content) }); await write(file(s, 'skill-uses.json'), uses);
  console.log(content);
}
export async function skillFinish(s, id, note) {
  const uses = await read(file(s, 'skill-uses.json')), use = uses.find(u => u.id === id && u.status === 'loaded');
  required(use && nonempty(note), '提供有效调用 ID 与工作说明');
  for (const reference of requiredReferences[use.skill] ?? []) required(use.references.some(r => path.resolve(r.path) === path.resolve(path.dirname(use.instructionFile), reference)), `请先实际加载参考文件 ${reference}，不要只记录技能名称`);
  use.outputHashes = await hashFiles(await artifacts(s, use.stage));
  if (use.stage === 'execution') {
    required(s.activeRun, '先开始执行'); use.outputHashes = await hashFiles([path.join(s.activeRun, 'run.json')]);
  }
  use.note = note; use.finishedAt = now(); use.status = 'completed';
  await write(file(s, 'skill-uses.json'), uses); await event(s.dir, '技能工作已记录', { skill: use.skill, stage: use.stage, id });
}
async function requireSkills(s, stage) {
  const uses = await read(file(s, 'skill-uses.json'));
  const outputs = stage === 'execution' ? [path.join(s.activeRun, 'run.json')] : await artifacts(s, stage);
  const hashes = await hashFiles(outputs);
  for (const skill of stageSkills[stage]) {
    const use = uses.findLast(u => u.stage === stage && u.skill === skill && u.status === 'completed' && JSON.stringify(u.outputHashes) === JSON.stringify(hashes));
    required(use, `${stage} 必须实际加载并完成 ${skill}，且产物不能在完成记录之后被修改`);
    required(sha(await fs.readFile(use.instructionFile)) === use.instructionSha256, '技能文件已变化，请重新加载');
    for (const reference of use.references) required(sha(await fs.readFile(reference.path)) === reference.sha256, '技能参考文件已变化，请重新加载');
  }
}

async function validate(s, stage) {
  const input = await snapshot(s), requirements = await read(file(s, 'requirements.json'));
  if (stage === 'analysis') {
    required(requirements.requirements?.length && nonempty(requirements.objective), '需求分析必须有目标与需求');
    required(new Set(requirements.requirements.map(r => r.id)).size === requirements.requirements.length, '需求 ID 重复');
    for (const r of requirements.requirements) {
      required(['id', 'title', 'given', 'when', 'then', 'risk'].every(k => nonempty(r[k])), `${r.id}: 需求缺少字段`);
      required(r.sourceRefs?.length, `${r.id}: 缺少原文依据`);
      for (const ref of r.sourceRefs) required(input.sources.find(x => x.id === ref.sourceId)?.content.includes(ref.quote) && nonempty(ref.quote), `${r.id}: 引用不存在`);
    }
    required(!requirements.openQuestions?.length, '需求本身仍有未决问题；系统背景未知项可在 Test Spec 草稿中明确列出');
  }
  if (stage === 'test-spec' || stage === 'context') {
    const spec = await read(file(s, stage === 'test-spec' ? 'test-spec-draft.json' : 'test-spec.json'));
    const errors = validateTestSpec(spec, input, requirements, { draft: stage === 'test-spec' });
    required(!errors.length, errors.join('\n'));
    if (stage === 'context') {
      const context = await read(file(s, 'context.json'));
      required(context.facts?.length && context.journeys?.length, '需补充业务事实与操作路径');
      required(!(context.questions ?? []).some(q => !q.resolution), '背景仍有未解决的问题');
      for (const fact of context.facts) required(nonempty(fact.id) && nonempty(fact.text) && ['human', 'document', 'observation'].includes(fact.sourceType) && nonempty(fact.source), '背景事实必须有来源，观察不能冒充业务预期');
      for (const journey of context.journeys) required(nonempty(journey.id) && journey.steps?.length && journey.requirementIds?.every(id => requirements.requirements.some(r => r.id === id)), '业务路径必须有步骤和有效需求关联');
    }
  }
  if (stage === 'cases') {
    const cases = (await read(file(s, 'cases.json'))).cases, spec = await read(file(s, 'test-spec.json'));
    required(cases?.length && new Set(cases.map(c => c.id)).size === cases.length, '用例为空或 ID 重复');
    for (const c of cases) {
      required(nonempty(c.title) && nonempty(c.precondition) && c.steps?.length && c.expected?.length && c.requirements?.length && c.testConditions?.length, `${c.id}: 缺少用例结构`);
      for (const step of c.steps) required(nonempty(step.action) && nonempty(step.expected), `${c.id}: 每步需有可理解操作和可观察预期`);
      for (const id of c.testConditions) required(spec.conditions.some(x => x.id === id && x.requirementIds.every(r => c.requirements.includes(r))), `${c.id}: 条件和需求不一致`);
    }
    for (const condition of spec.conditions) required(cases.some(c => c.testConditions.includes(condition.id)), `${condition.id}: 没有用例`);
  }
  if (stage === 'data') {
    const data = await read(file(s, 'data.json')), plan = await read(file(s, 'execution-plan.json')), cases = (await read(file(s, 'cases.json'))).cases;
    required(data.readiness === 'ready' && !(data.questions ?? []).some(q => !q.resolution), '数据尚未就绪或还有问题');
    for (const c of cases) required(data.datasets?.some(d => d.caseIds?.includes(c.id) && d.state === 'ready') || data.notRequired?.some(d => d.caseId === c.id && nonempty(d.reason)), `${c.id}: 数据未就绪且未声明无需数据的理由`);
    for (const d of data.datasets ?? []) required(nonempty(d.id) && nonempty(d.owner) && ['existing', 'manual', 'ui', 'api'].includes(d.method) && nonempty(d.reference) && nonempty(d.preconditions) && d.evidence?.length && nonempty(d.cleanup?.policy) && nonempty(d.cleanup?.instructions), '数据必须说明所有者、来源、前置、证据和清理边界');
    required(Number.isInteger(plan.maxSteps) && plan.maxSteps > 0 && Number.isInteger(plan.maxCliTimeMs) && plan.maxCliTimeMs > 0 && plan.allowedEffects?.length && plan.allowedEffects.every(e => effects.includes(e)), '执行预算或操作范围无效');
    const config = await configuration(plan.cliConfig), capabilities = await read(file(s, 'cli-probe.json'));
    required(nonempty(config.baseUrl), '请在本机 CLI 配置中填写测试 baseUrl');
    required(capabilities.configDigest === config.digest, 'CLI 配置已变化，请重新探测并确认');
  }
  if (stage === 'execution') {
    const run = await read(path.join(s.activeRun, 'run.json'));
    required(run.state === 'finished', '先 finish-run 停止执行并生成结果；有未回答问题时不能结束');
    required(JSON.stringify(await read(file(s, 'execution.json'))) === JSON.stringify(await calculate(s)), '派生结果已被改写，必须与原始执行记录一致');
  }
  if (stage === 'summary') {
    const summary = await read(file(s, 'summary.json')), calculated = await calculate(s);
    required(summary.runId === calculated.runId && JSON.stringify(summary.counts) === JSON.stringify(calculated.counts) && JSON.stringify(summary.results) === JSON.stringify(calculated.results), '汇总数值与结果明细必须与执行记录一致，不能由模型改写');
    required(nonempty(summary.conclusion) && Array.isArray(summary.remainingRisks), '结论和剩余风险不可缺少');
    required(!summary.accepted || calculated.acceptable, '存在失败、阻塞、错误或未执行，不得宣称全部验收通过');
    required(nonempty(await fs.readFile(file(s, 'summary.md'), 'utf8')), '缺少可读汇总');
  }
}

export async function request(s, kind, context = {}) {
  await noQuestions(s);
  if (stages.includes(kind)) { await preceding(s, kind); await validate(s, kind); await requireSkills(s, kind); }
  else if (kind === 'start' || kind === 'resume') {
    await preceding(s, 'execution'); await validate(s, 'data');
    required(kind !== 'start' || !s.activeRun || (await read(path.join(s.activeRun, 'run.json'))).state === 'finished', '已有执行未结束，请暂停/恢复，不新开运行');
  } else if (kind === 'action') {
    required(['exploration', 'setup'].includes(context.purpose), '准备操作需指定 exploration 或 setup');
    await preceding(s, context.purpose === 'exploration' ? 'context' : 'data');
    inside(s.dir, context.task);
    const task = await read(context.task), config = await configuration(context.config), capabilities = await read(file(s, 'cli-probe.json'));
    required(config.digest === capabilities.configDigest, '配置变化，请重新 probe'); checkTask(task, config, capabilities);
  } else if (kind === 'manual-result') {
    await preceding(s, 'execution'); await manualValue(s, context.resultFile);
  } else throw new Error('未知确认类型');
  const current = await fingerprint(s, kind, context), entries = await read(file(s, 'approvals.json'));
  const entry = { id: randomUUID(), kind, context, ...current, status: 'pending', createdAt: now() };
  entries.push(entry); await write(file(s, 'approvals.json'), entries);
  if (kind === 'action') console.log(JSON.stringify(await read(context.task), null, 2));
  else if (kind === 'manual-result') console.log(JSON.stringify(await read(context.resultFile), null, 2));
  else if (stages.includes(kind)) for (const artifact of await artifacts(s, kind)) console.log(`\n--- ${artifact} ---\n${await fs.readFile(artifact, 'utf8')}`);
  else console.log(JSON.stringify(await read(file(s, 'execution-plan.json')), null, 2));
  await event(s.dir, '等待人工确认', { kind, token: entry.id, message: '仅记录待确认请求；现在停止，等待用户后续明确确认' });
  return entry;
}
export async function confirm(s, id, by, note) {
  await noQuestions(s);
  required(nonempty(by) && nonempty(note), '必须提供确认人和用户实际确认内容，不允许自审');
  const entries = await read(file(s, 'approvals.json')), entry = entries.find(a => a.id === id && a.status === 'pending');
  required(entry, '确认请求不存在或已使用');
  required((await fingerprint(s, entry.kind, entry.context)).digest === entry.digest, '内容已变化，重新展示确认');
  entry.status = 'approved'; entry.by = by; entry.note = note; entry.confirmedAt = now();
  await write(file(s, 'approvals.json'), entries); await event(s.dir, '已记录人工确认', { kind: entry.kind, by, token: id });
}
async function consume(s, entry) {
  const entries = await read(file(s, 'approvals.json')), row = entries.find(a => a.id === entry.id && !a.consumedAt);
  required(row, '单次授权已使用'); row.consumedAt = now(); await write(file(s, 'approvals.json'), entries);
}

export async function cliProbe(s, configFile) {
  const config = await configuration(configFile), result = await probe(config);
  await write(file(s, 'cli-probe.json'), result);
  await event(s.dir, '现有 CLI 探测完成', { version: result.version, commands: result.capabilities, installed: false, upgraded: false, next: '未提供的命令不会假定可用' });
  return result;
}
export async function start(s, resume = false) {
  const grant = await approved(s, resume ? 'resume' : 'start'); await noQuestions(s);
  if (resume) {
    const run = await read(path.join(s.activeRun, 'run.json'));
    required(run.state === 'paused', '当前运行未暂停');
    await consume(s, grant);
    run.state = 'running'; run.dataDigest = (await fingerprint(s, 'start')).digest;
    await write(path.join(s.activeRun, 'run.json'), run); await event(s.dir, '恢复执行', { runId: run.id }); return;
  }
  await consume(s, grant);
  const plan = await read(file(s, 'execution-plan.json')), config = await configuration(plan.cliConfig);
  const runId = randomUUID(); s.activeRun = file(s, 'runs/' + runId); await saveSession(s);
  await write(path.join(s.activeRun, 'run.json'), { id: runId, state: 'running', startedAt: now(), dataDigest: grant.digest, configDigest: config.digest, steps: 0, cliTimeMs: 0, calls: [], results: [], sessionName: 'sdt-' + s.id + '-' + runId.slice(0, 8) });
  await event(s.dir, '执行已开始', { runId, note: '尚未执行任何测试操作；按当前快照逐步调用 CLI' });
}
export async function cliTask(s, taskFile, purpose, configFile) {
  await noQuestions(s); inside(s.dir, taskFile);
  const stage = purpose === 'test' ? 'execution' : purpose === 'exploration' ? 'context' : 'data';
  required((await read(file(s, 'skill-uses.json'))).some(u => u.stage === stage && u.skill === 'playwright-cli' && u.status === 'loaded'), '先在当前阶段实际加载 playwright-cli 技能，再操作浏览器');
  const task = await read(taskFile), capabilities = await read(file(s, 'cli-probe.json'));
  let run, config, grant, destination;
  if (purpose === 'test') {
    required(s.activeRun, '先请求 start 确认并开始执行');
    run = await read(path.join(s.activeRun, 'run.json'));
    required(run.state === 'running', '执行已暂停或结束');
    required((await fingerprint(s, 'start')).digest === run.dataDigest, '执行依据已变化，暂停并重新确认后恢复');
    const plan = await read(file(s, 'execution-plan.json'));
    required(plan.allowedEffects.includes(task.effect), '此操作影响超出已确认范围，请暂停询问');
    required(run.steps < plan.maxSteps && run.cliTimeMs < plan.maxCliTimeMs, '执行预算已用完，请暂停并调整计划');
    const currentCase = (await read(file(s, 'cases.json'))).cases.find(c => c.id === task.caseId);
    required(currentCase, '测试操作必须关联真实用例');
    if (task.assertion) required(task.assertion.covers?.length && task.assertion.covers.every(i => Number.isInteger(i) && i >= 0 && i < currentCase.expected.length), '断言 covers 必须指明所验证的用例 expected 索引');
    config = await configuration(plan.cliConfig); config.timeoutMs = Math.min(config.timeoutMs, plan.maxCliTimeMs - run.cliTimeMs);
    destination = s.activeRun;
  } else {
    const context = { task: taskFile, config: configFile, purpose };
    grant = await approved(s, 'action', context); await consume(s, grant);
    config = await configuration(configFile); destination = file(s, 'preparation'); await fs.mkdir(destination, { recursive: true });
  }
  required(capabilities.configDigest === config.digest, 'CLI 配置已变化，必须重新探测');
  const id = randomUUID(), startedAt = now();
  if (run && task.operation === 'screenshot' && task.args?.length === 0 && !task.evidenceFiles?.length) {
    const filename = path.join(destination, 'evidence', id + '.png');
    await fs.mkdir(path.dirname(filename), { recursive: true });
    task.args = ['--filename=' + filename];
    task.evidenceFiles = [filename];
  }
  await event(s.dir, 'CLI 操作开始', { id, purpose, operation: task.operation, caseId: task.caseId, effect: task.effect, note: task.note ?? '' });
  let result;
  try { result = await invoke(config, capabilities, task, run?.sessionName ?? 'sdt-prepare-' + s.id); }
  catch (e) { result = { code: -1, stdout: '', stderr: e.message }; }
  const attachments = [];
  for (const attachment of task.evidenceFiles ?? []) {
    try { inside(destination, attachment); await fs.access(attachment); attachments.push(attachment); }
    catch { result.code = -1; result.stderr += '\n声明的证据文件不存在或不在本次目录中：' + attachment; }
  }
  const durationMs = Date.now() - Date.parse(startedAt), evidence = path.join(destination, 'evidence/' + id + '.json');
  await write(evidence, { id, purpose, operation: task.operation, caseId: task.caseId, startedAt, durationMs, attachments, ...result });
  if (run) {
    run.steps++; run.cliTimeMs += durationMs;
    run.calls.push({ id, caseId: task.caseId, operation: task.operation, code: result.code, evidence, attachments, ...(attachments.length && task.note ? { caption: task.note } : {}), assertion: result.assertion });
    if (result.code !== 0 || result.timedOut || result.oversized) run.state = 'paused';
    await write(path.join(s.activeRun, 'run.json'), run);
  }
  console.log(result.stdout); if (result.stderr) console.error(result.stderr);
  await event(s.dir, 'CLI 操作结束', { id, code: result.code, durationMs, assertion: result.assertion, evidence, paused: run?.state === 'paused' });
  return result;
}

export async function pause(s, questionFile) {
  const item = await read(questionFile);
  required(['route', 'rule', 'data', 'operation', 'environment'].includes(item.kind) && nonempty(item.question) && nonempty(item.resumePoint), '暂停需说明问题类别、问题与恢复位置');
  const rows = await read(file(s, 'interactions.json'));
  const id = randomUUID(); rows.push({ ...item, id, askedAt: now() }); await write(file(s, 'interactions.json'), rows);
  if (s.activeRun) { const run = await read(path.join(s.activeRun, 'run.json')); if (run.state !== 'finished') { run.state = 'paused'; await write(path.join(s.activeRun, 'run.json'), run); } }
  await event(s.dir, '等待人工补充', { id, ...item }); return id;
}
export async function answer(s, id, by, text, impact) {
  required(nonempty(by) && nonempty(text) && ['none', ...stages.slice(0, 5)].includes(impact), '回答需确认人、原始答复与影响阶段（或 none）');
  const rows = await read(file(s, 'interactions.json')), row = rows.find(r => r.id === id && !r.answer);
  required(row, '问题不存在或已回答'); row.answer = { by, text, impact, at: now() }; await write(file(s, 'interactions.json'), rows);
  if (impact !== 'none') { s.revisions[impact] = (s.revisions[impact] ?? 0) + 1; await saveSession(s); }
  await event(s.dir, '人工补充已记录', { id, impact, next: impact === 'none' ? '仍需确认恢复；不会自动继续操作' : '更新受影响产物并重新确认，不能仅改摘要' });
}
export async function record(s, resultFile) {
  required(s.activeRun, '没有当前执行');
  const run = await read(path.join(s.activeRun, 'run.json')), value = await read(resultFile);
  required(run.state === 'running', '运行必须处于执行状态');
  const currentCase = (await read(file(s, 'cases.json'))).cases.find(c => c.id === value.caseId);
  required(currentCase, '未知用例');
  const checks = (value.checkIds ?? []).map(id => run.calls.find(c => c.id === id && c.caseId === value.caseId && c.assertion));
  let status;
  if (checks.length) {
    required(checks.every(Boolean), '断言证据不属于当前用例或不存在');
    status = checks.every(c => c.code === 0 && c.assertion.passed) ? 'passed' : 'failed';
    if (status === 'passed') required(currentCase.expected.every((_, index) => checks.some(c => c.assertion.covers?.includes(index))), '尚未验证用例全部预期，不能只通过一条断言就声明整条用例通过');
  } else {
    required(['blocked', 'error'].includes(value.status) && nonempty(value.reason), '通过/失败必须有当前运行的机器断言；没有可解析证据时应标阻塞并请人核查');
    status = value.status;
  }
  const result = { caseId: value.caseId, status, source: checks.length ? 'machine' : 'agent-recorded-blocker', checkIds: value.checkIds ?? [], reason: value.reason ?? '', at: now() };
  run.results = run.results.filter(r => r.caseId !== result.caseId); run.results.push(result);
  await write(path.join(s.activeRun, 'run.json'), run); await event(s.dir, '用例结果已记录', result);
}
async function manualValue(s, resultFile) {
  required(s.activeRun, '没有当前执行'); inside(s.dir, resultFile);
  const value = await read(resultFile), run = await read(path.join(s.activeRun, 'run.json'));
  const currentCase = (await read(file(s, 'cases.json'))).cases.find(c => c.id === value.caseId);
  required(currentCase && run.state === 'running', '人工判定必须关联当前正在执行的用例');
  required(value.evidence?.length && value.comparisons?.length, '人工判定需要证据与逐项预期对照');
  for (const evidence of value.evidence) { inside(s.activeRun, evidence); await fs.access(evidence); }
  for (const c of value.comparisons) required(Number.isInteger(c.expectedIndex) && currentCase.expected[c.expectedIndex] && nonempty(c.observed) && ['passed', 'failed'].includes(c.verdict), '人工对照需包含有效预期索引、观察和判定');
  required(currentCase.expected.every((_, index) => value.comparisons.some(c => c.expectedIndex === index)), '人工判定必须对照全部预期');
  return { value, run };
}
export async function manualRecord(s, resultFile) {
  await noQuestions(s);
  const grant = await approved(s, 'manual-result', { resultFile });
  const { value, run } = await manualValue(s, resultFile);
  await consume(s, grant);
  const result = { caseId: value.caseId, status: value.comparisons.every(c => c.verdict === 'passed') ? 'passed' : 'failed', source: 'human', by: grant.by, confirmation: grant.id, comparisons: value.comparisons, evidence: value.evidence, at: now() };
  run.results = run.results.filter(r => r.caseId !== result.caseId); run.results.push(result);
  await write(path.join(s.activeRun, 'run.json'), run); await event(s.dir, '人工用例判定已记录', result);
}
export async function calculate(s) {
  const run = await read(path.join(s.activeRun, 'run.json')), cases = (await read(file(s, 'cases.json'))).cases;
  const results = cases.map(c => run.results.find(r => r.caseId === c.id) ?? { caseId: c.id, status: 'not-run' });
  const counts = Object.fromEntries(['passed', 'failed', 'blocked', 'error', 'not-run'].map(status => [status, results.filter(r => r.status === status).length]));
  return { runId: run.id, counts, results, acceptable: results.length > 0 && results.every(r => r.status === 'passed') };
}
export async function finishRun(s) {
  await noQuestions(s); const run = await read(path.join(s.activeRun, 'run.json'));
  required(run.state === 'running', '暂停状态需先确认恢复或显式处理问题，不能直接结束');
  run.state = 'finished'; run.finishedAt = now(); await write(path.join(s.activeRun, 'run.json'), run);
  const report = await calculate(s); await write(file(s, 'execution.json'), report);
  await fs.writeFile(file(s, 'execution.md'), '# 执行结果（待人工核查）\n\n' + report.results.map(r => `- ${r.caseId}: ${r.status}`).join('\n') + '\n\n' + JSON.stringify(report.counts));
  await event(s.dir, '执行已结束', { ...report, next: '完成 playwright-cli 技能记录，再请求 execution 人工确认；未执行不能算通过' });
}
