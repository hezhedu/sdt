import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { renderTestSpec } from './test-spec.mjs';

// 无额外打包依赖：生成标准 ZIP（STORE），Windows 自带解压可读取。
const files = new Map();
async function collect(directory) {
  for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
    const file = path.posix.join(directory, entry.name);
    if (entry.name === 'node_modules' || entry.name === '.DS_Store' || entry.name.endsWith('.local.json')) continue;
    if (entry.isDirectory()) await collect(file);
    else if (entry.isFile()) files.set(file, await fs.readFile(file));
  }
}
for (const directory of ['scripts', 'demo', 'sdd', 'examples', 'tests', 'config', 'windows', 'docs', 'skills/spec-driven-testing', '.opencode/skills/spec-driven-testing']) await collect(directory);
for (const file of ['README.md', 'package.json', 'package-lock.json', '.gitignore']) files.set(file, await fs.readFile(file));
files.set('spec/login.md', await fs.readFile('tests/data/login.md'));
for (const file of ['requirements.json', 'cases.json', 'inputs.json', 'input-snapshot.json', 'test-spec.json']) files.set('artifacts/' + file, await fs.readFile('tests/data/' + file));
const spec = JSON.parse(files.get('artifacts/test-spec.json').toString());
spec.generatedBy = '演示草案，尚未经过本机人工确认；真实环境需重新生成。';
files.set('artifacts/test-spec.json', Buffer.from(JSON.stringify(spec, null, 2) + '\n'));
files.set('artifacts/test-spec.md', Buffer.from(renderTestSpec(spec, JSON.parse(files.get('artifacts/input-snapshot.json').toString()))));
files.set('START-HERE.txt', Buffer.from('Windows x64 intranet deployment\r\n1. Open docs/WINDOWS-INTRANET.md.\r\n2. Install Node.js 22+ x64 and Chrome locally.\r\n3. Run windows/Install.ps1 with your internal npm registry URL.\r\n4. Edit config/intranet.local.json locally; set credentials with windows/Set-Credentials.ps1.\r\n5. Run the Doctor, then follow all human confirmation stages.\r\nThis archive does not contain Node.js, Chrome, npm dependencies, real credentials, model configuration or previous approvals.\r\n'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = { target: 'Windows x64; Node.js 22+; existing Chrome; internal npm registry', includesDependencies: false, includesCredentials: false, includesApprovals: false, files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b)).map(([name, bytes]) => [name, hash(bytes)])) };
files.set('bundle-manifest.json', Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));

const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = bytes => { let crc = 0xffffffff; for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; };
const local = [], central = []; let offset = 0, centralSize = 0;
for (const [name, data] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
  const filename = Buffer.from('sdt-windows-x64/' + name);
  const crc = crc32(data);
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6); header.writeUInt16LE(0x21, 12);
  header.writeUInt32LE(crc, 14); header.writeUInt32LE(data.length, 18); header.writeUInt32LE(data.length, 22); header.writeUInt16LE(filename.length, 26);
  local.push(header, filename, data);
  const directory = Buffer.alloc(46);
  directory.writeUInt32LE(0x02014b50, 0); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6); directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(0x21, 14);
  directory.writeUInt32LE(crc, 16); directory.writeUInt32LE(data.length, 20); directory.writeUInt32LE(data.length, 24); directory.writeUInt16LE(filename.length, 28); directory.writeUInt32LE(offset, 42);
  central.push(directory, filename); centralSize += directory.length + filename.length;
  offset += header.length + filename.length + data.length;
}
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.size, 8); end.writeUInt16LE(files.size, 10); end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
const bytes = Buffer.concat([...local, ...central, end]);
await fs.mkdir('dist', { recursive: true });
const filename = 'sdt-windows-x64-intranet.zip';
await fs.writeFile('dist/' + filename, bytes);
await fs.writeFile('dist/' + filename + '.sha256', hash(bytes) + '  ' + filename + '\n');
console.log(`已生成 dist/${filename}：${files.size} 个文件，${bytes.length} 字节。无依赖、凭据、历史确认或执行记录；内网 npm 安装依赖。`);
