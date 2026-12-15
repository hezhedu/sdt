import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { sha, readJson } from './model.mjs';
import { loadSnapshot, manifestFile, snapshotFile } from './inputs.mjs';

export const stages = ['inputs', 'test-spec', 'cases', 'plan', 'execution', 'conclusion'];
export const labels = { inputs: '输入与范围', 'test-spec': 'Test Spec', cases: '测试用例', plan: '执行计划', execution: '执行结果', conclusion: '最终结论' };
const file = 'artifacts/workflow.json';
const now = () => new Date().toISOString();

export async function readWorkflow() {
  try { return await readJson(file); }
  catch (e) { if (e.code === 'ENOENT') return { version: 2, requests: [] }; throw e; }
}
const save = async state => fs.writeFile(file, JSON.stringify({ ...state, version: 2 }, null, 2) + '\n');

export async function fingerprint(stage, context = {}) {
  if (!stages.includes(stage)) throw new Error('未知确认阶段；新版从 inputs → test-spec 开始，历史 requirements 确认仅供保留');
  const snapshot = await loadSnapshot();
  const files = [manifestFile, snapshotFile, ...snapshot.sources.map(s => s.path)];
  if (stage !== 'inputs') files.push('artifacts/requirements.json', 'artifacts/test-spec.json', 'artifacts/test-spec.md');
  if (stages.indexOf(stage) >= 2) files.push('artifacts/cases.json');
  if (stages.indexOf(stage) >= 3) files.push('scripts/sdt.mjs', 'scripts/model.mjs', 'scripts/workflow.mjs', 'scripts/progress.mjs', 'scripts/inputs.mjs', 'scripts/test-spec.mjs', 'scripts/environment.mjs', 'demo/server.mjs', 'package-lock.json');
  if (stage === 'plan' && context.environmentFile) files.push(context.environmentFile);
  if (['execution', 'conclusion'].includes(stage)) {
    if (!context.runDir || !path.resolve(context.runDir).startsWith(path.resolve('outputs') + path.sep)) throw new Error('结果确认必须指定 outputs 内的运行目录');
    files.push(...['run.json', 'progress.log', 'events.jsonl', 'test-spec.json', 'test-spec.md', 'input-snapshot.json'].map(name => path.join(context.runDir, name)));
    const run = await readJson(path.join(context.runDir, 'run.json'));
    if (run.planApproval?.context.environmentFile) files.push(run.planApproval.context.environmentFile);
    for (const result of run.results) for (const evidence of Object.values(result.evidence ?? {})) {
      const evidencePath = path.resolve(context.runDir, evidence);
      if (!evidencePath.startsWith(path.resolve(context.runDir) + path.sep)) throw new Error('证据路径超出运行目录');
      files.push(path.join(context.runDir, evidence));
    }
  }
  const hashes = {};
  for (const name of files) hashes[name] = sha(await fs.readFile(name));
  return { digest: sha(JSON.stringify({ workflowVersion: 2, stage, context, hashes })), hashes };
}

export async function requireApproval(stage, context = {}) {
  const state = await readWorkflow();
  const { digest } = await fingerprint(stage, context);
  const approved = state.requests.findLast(r => r.stage === stage && r.digest === digest && r.status === 'approved' && !r.consumedAt);
  if (!approved) throw new Error(`尚未人工确认「${labels[stage]}」，或确认后内容已改变。先运行 npm run sdt:review -- ${stage}${context.runDir ? ` --run ${context.runDir}` : ''}，展示内容并等待用户明确确认。`);
  return approved;
}

export async function requestApproval(stage, context, summary) {
  if (!stages.includes(stage)) throw new Error('未知确认阶段');
  const { digest, hashes } = await fingerprint(stage, context);
  const state = await readWorkflow();
  let request = state.requests.findLast(r => r.stage === stage && r.digest === digest && r.status === 'pending');
  if (!request) {
    request = { token: randomUUID(), stage, context, digest, hashes, summary, status: 'pending', requestedAt: now() };
    state.requests.push(request); await save(state);
  }
  console.log(`\n========== 等待人工确认：${labels[stage]} ==========\n${summary}\n`);
  console.log(`确认令牌：${request.token}\n请先阅读以上内容，再由本人在终端确认，或在聊天中明确回复确认，由 agent 代录。\n确认命令：npm run sdt:confirm -- ${request.token} --reviewer "你的姓名" --note "确认内容及依据"\n当前命令已停止，不会自动进入下一阶段。`);
  return request;
}

export async function confirmRequest(token, reviewer, note) {
  if (!reviewer?.trim() || !note?.trim()) throw new Error('必须提供 --reviewer 和 --note；agent 代录时必须引用用户实际确认内容');
  const state = await readWorkflow();
  const request = state.requests.find(r => r.token === token);
  if (!request || request.status !== 'pending') throw new Error('确认令牌不存在或已使用');
  const { digest } = await fingerprint(request.stage, request.context);
  if (digest !== request.digest) throw new Error('待确认内容已改变，请重新生成确认请求');
  request.status = 'approved'; request.reviewer = reviewer; request.note = note; request.confirmedAt = now();
  await save(state);
  console.log(`已记录「${labels[request.stage]}」人工确认：${reviewer}。请显式执行下一阶段命令。`);
  return request;
}

export async function consumePlan(token, runId) {
  const state = await readWorkflow();
  const request = state.requests.find(r => r.token === token && r.status === 'approved' && !r.consumedAt);
  if (!request) throw new Error('执行计划授权已失效');
  request.consumedAt = now(); request.runId = runId;
  await save(state);
}

export async function requireCurrentExecution(runDir) {
  const run = await readJson(path.join(runDir, 'run.json'));
  if (!run.planApproval) throw new Error('历史运行没有新版人工执行授权，不能复用为本轮结果');
  const { digest } = await fingerprint('plan', run.planApproval.context);
  if (digest !== run.planApproval.digest) throw new Error('本次执行后输入、执行器或计划发生改变，请重新执行再确认');
  return run;
}
