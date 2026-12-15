import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

export async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdt-gates-test-'));
  for (const name of ['scripts', 'demo', 'spec', 'examples', 'config']) await fs.cp(path.resolve(name), path.join(root, name), { recursive: true, filter: source => !source.endsWith('.local.json') });
  await fs.copyFile(path.resolve('tests/data/login.md'), path.join(root, 'spec/login.md'));
  await fs.mkdir(path.join(root, 'artifacts'));
  for (const name of ['requirements.json', 'cases.json', 'inputs.json', 'input-snapshot.json', 'test-spec.json']) await fs.copyFile(path.resolve('tests/data', name), path.join(root, 'artifacts', name));
  for (const name of ['package.json', 'package-lock.json']) await fs.copyFile(path.resolve(name), path.join(root, name));
  await fs.symlink(path.resolve('node_modules'), path.join(root, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  const cli = (args, env = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/sdt.mjs', ...args], { cwd: root, env: { ...process.env, ...env } });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; });
    child.stderr.on('data', data => { stderr += data; });
    child.on('error', reject);
    child.on('close', code => resolve({ code, stdout, stderr }));
  });
  const rendered = await cli(['spec']);
  if (rendered.code !== 0) throw new Error(rendered.stderr);
  const approve = async (stage, args = [], env = {}) => {
    const result = await cli(['review', stage, ...args], env);
    if (result.code !== 0) throw new Error(result.stderr);
    const state = JSON.parse(await fs.readFile(path.join(root, 'artifacts/workflow.json'), 'utf8'));
    const request = state.requests.findLast(r => r.stage === stage && r.status === 'pending');
    const confirmation = await cli(['confirm', request.token, '--reviewer', '合成测试夹具（非真实人工审批）', '--note', '仅用于隔离自动测试，不能作为项目流程审批'], env);
    if (confirmation.code !== 0) throw new Error(confirmation.stderr);
    return request;
  };
  return { root, cli, approve, cleanup: () => fs.rm(root, { recursive: true, force: true }) };
}
