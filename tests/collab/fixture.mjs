import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';

export async function fixture() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'sdt-collab-'));
  for (const dir of ['scripts', 'templates', 'examples', 'config']) await fs.cp(path.resolve(dir), path.join(root, dir), { recursive: true, filter: source => !source.endsWith('.local.json') });
  await fs.cp(path.resolve('.opencode/skills'), path.join(root, '.opencode/skills'), { recursive: true });
  await fs.mkdir(path.join(root, 'artifacts')); await fs.mkdir(path.join(root, 'spec')); await fs.mkdir(path.join(root, 'tests/collab'), { recursive: true });
  await fs.copyFile('tests/data/login.md', path.join(root, 'spec/login.md'));
  await fs.copyFile('tests/data/inputs.json', path.join(root, 'artifacts/inputs.json'));
  await fs.copyFile('tests/collab/fake-cli.mjs', path.join(root, 'tests/collab/fake-cli.mjs'));
  const cli = (args, env = {}) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/sdt-collab.mjs', ...args, '--session', 'pilot'], { cwd: root, env: { ...process.env, ...env } });
    let stdout = '', stderr = '';
    child.stdout.on('data', value => { stdout += value; }); child.stderr.on('data', value => { stderr += value; });
    child.on('error', reject); child.on('close', code => resolve({ code, stdout, stderr }));
  });
  const ok = async (args, env) => { const result = await cli(args, env); if (result.code !== 0) throw new Error(result.stderr + result.stdout); return result; };
  await ok(['init']);
  const dir = path.join(root, 'sessions/pilot');
  const read = async name => JSON.parse(await fs.readFile(path.join(dir, name), 'utf8'));
  const write = async (name, value) => fs.writeFile(path.join(dir, name), JSON.stringify(value, null, 2));
  const data = JSON.parse(await fs.readFile(path.join(dir, 'input-snapshot.json'), 'utf8'));
  for (const name of ['requirements.json', 'test-spec-draft.json', 'test-spec.json', 'context.json', 'cases.json', 'data.json', 'execution-plan.json']) {
    const value = JSON.parse(await fs.readFile(path.join(root, 'examples/collab', name), 'utf8'));
    if (name.startsWith('test-spec')) value.inputDigest = data.digest;
    await write(name, value);
  }
  await fs.writeFile(path.join(root, 'config/playwright-cli.local.json'), JSON.stringify({ command: process.execPath, prefixArgs: [path.join(root, 'tests/collab/fake-cli.mjs')], baseUrl: 'http://fixture.local', sessionArgs: ['-s={session}'], secretEnv: [] }));
  const skill = async (stage, name) => {
    await ok(['skill-load', '--stage', stage, '--skill', name]);
    const uses = await read('skill-uses.json'), use = uses.at(-1);
    const refDir = path.join(root, '.opencode/skills', name, 'references');
    for (const file of await fs.readdir(refDir)) if (file.endsWith('.md')) await ok(['skill-reference', '--use', use.id, '--file', 'references/' + file]);
    return use.id;
  };
  const finish = async use => ok(['skill-finish', '--use', use, '--note', '合成测试夹具实际读取源技能，完成对应产物；不是业务审批']);
  const approve = async (stage, extra = []) => {
    await ok(['review', '--stage', stage, ...extra]); const approvals = await read('approvals.json'), token = approvals.at(-1).id;
    await ok(['confirm', '--token', token, '--by', '合成测试夹具', '--note', '仅限临时测试，不代表真实人工确认']); return token;
  };
  const complete = async (stage, name) => { const use = await skill(stage, name); await finish(use); await approve(stage); };
  return { root, dir, cli, ok, read, write, skill, finish, approve, complete, cleanup: () => fs.rm(root, { recursive: true, force: true }) };
}
