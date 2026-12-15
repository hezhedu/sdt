import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';

export const now = () => new Date().toISOString();
export const sha = bytes => createHash('sha256').update(bytes).digest('hex');
export const read = async file => JSON.parse((await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, ''));
export async function write(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = file + '.tmp';
  await fs.writeFile(temp, JSON.stringify(value, null, 2) + '\n');
  await fs.rename(temp, file);
}
export const nonempty = value => typeof value === 'string' && value.trim().length > 0;
export function inside(root, file) {
  const resolved = path.resolve(file);
  if (!resolved.startsWith(path.resolve(root) + path.sep)) throw new Error(`路径必须位于 ${root} 内`);
  return resolved;
}
export async function hashFiles(files) {
  const hashes = {};
  for (const file of [...new Set(files)].sort()) hashes[file.replaceAll('\\', '/')] = sha(await fs.readFile(file));
  return hashes;
}
export async function event(dir, type, detail) {
  const record = { at: now(), type, ...detail };
  await fs.appendFile(path.join(dir, 'events.jsonl'), JSON.stringify(record) + '\n');
  console.log(`[${new Date().toLocaleTimeString('zh-CN', { timeZone: 'Asia/Shanghai' })}] ${type} ${JSON.stringify(detail)}`);
}

export function args(argv) {
  const options = {}, positional = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) { positional.push(argv[i]); continue; }
    const name = argv[i].slice(2), value = argv[++i];
    if (!value || value.startsWith('--')) throw new Error(`--${name} 缺少值`);
    options[name] = value;
  }
  return { options, positional };
}
