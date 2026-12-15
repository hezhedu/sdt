import fs from 'node:fs/promises';
import { readJson, sha } from './model.mjs';

export const manifestFile = 'artifacts/inputs.json';
export const snapshotFile = 'artifacts/input-snapshot.json';
const roles = ['requirements', 'sdd-spec', 'sdd-plan', 'sdd-todo', 'reference'];
export const normativeRoles = ['requirements', 'sdd-spec'];

export async function scanInputs(inputManifest = manifestFile) {
  const bytes = await fs.readFile(inputManifest);
  const manifest = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  const errors = [], warnings = [], sources = [], missing = [];
  if (!Array.isArray(manifest.sources) || !manifest.sources.length) throw new Error('输入清单 sources 不能为空');
  const seen = new Set();
  for (const source of manifest.sources) {
    if (!source.id || seen.has(source.id)) errors.push(`输入 ID 缺失或重复：${source.id}`);
    seen.add(source.id);
    if (!roles.includes(source.role)) errors.push(`${source.id}: 未知输入类型 ${source.role}`);
    if (typeof source.path !== 'string' || !source.path.trim()) { errors.push(`${source.id}: 缺少文件路径`); continue; }
    if (source.optional !== undefined && typeof source.optional !== 'boolean') errors.push(`${source.id}: optional 必须为布尔值`);
    if (!['approved', 'draft', 'unknown'].includes(source.status ?? 'unknown')) errors.push(`${source.id}: 未知文档状态`);
    try {
      const content = await fs.readFile(source.path, 'utf8');
      if (!content.trim()) errors.push(`${source.id}: 输入文件为空`);
      const entry = { ...source, status: source.status ?? 'unknown', sha256: sha(content), content };
      sources.push(entry);
      if (entry.status !== 'approved') warnings.push(`${source.id}: 文档状态为 ${entry.status}，不能自动视为已批准的规格`);
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      if (!source.optional) errors.push(`${source.id}: 必需输入不存在：${source.path}`);
      else { missing.push(source); warnings.push(`${source.id}: 可选输入不存在，已跳过：${source.path}`); }
    }
  }
  if (!sources.some(s => normativeRoles.includes(s.role))) errors.push('至少提供一份需求或 SDD 行为规格；plan/todo 不能单独作为验收依据');
  if (errors.length) throw new Error(errors.join('\n'));
  const manifestSha256 = sha(bytes);
  const digest = sha(JSON.stringify({ manifestSha256, sources: sources.map(({ id, role, path, sha256 }) => ({ id, role, path, sha256 })), missing }));
  return { version: 1, manifest: inputManifest, manifestSha256, digest, sources, missing, warnings };
}

export async function collectInputs() {
  const snapshot = await scanInputs();
  await fs.writeFile(snapshotFile, JSON.stringify(snapshot, null, 2) + '\n');
  console.log(`输入收集完成：${snapshot.sources.length} 份，缺失可选项 ${snapshot.missing.length} 份。`);
  console.log(inputSummary(snapshot));
  console.log('原文已保存到 ' + snapshotFile + '。这不是语义分析或人工确认；下一步 review inputs。');
  return snapshot;
}

export async function loadSnapshot() {
  const snapshot = await readJson(snapshotFile);
  const current = await scanInputs();
  if (snapshot.digest !== current.digest || sha(JSON.stringify(snapshot.sources)) !== sha(JSON.stringify(current.sources)) || snapshot.manifestSha256 !== current.manifestSha256) {
    throw new Error('输入或快照已变化，请先运行 npm run sdt:inputs，并重新分析 Test Spec 与确认');
  }
  return snapshot;
}

export function inputSummary(snapshot) {
  return snapshot.sources.map(s => `${s.id} [${s.role}] ${s.path} / ${s.version ?? '版本未注明'} / ${s.status}\n  SHA-256 ${s.sha256}`).join('\n') +
    `\n缺失可选输入：${snapshot.missing.map(s => s.id).join(', ') || '无'}\n提醒：${snapshot.warnings.join('；') || '无'}\nplan/todo 只辅助测试策略和风险分析，任务完成不等于验收通过。`;
}
