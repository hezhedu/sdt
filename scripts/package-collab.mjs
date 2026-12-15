import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const files=new Map();
async function collect(directory){for(const e of await fs.readdir(directory,{withFileTypes:true})){const file=path.posix.join(directory,e.name);if(e.name==='node_modules'||e.name.endsWith('.local.json')||e.name==='.DS_Store')continue;if(e.isDirectory())await collect(file);else if(e.isFile())files.set(file,await fs.readFile(file));}}
for(const dir of ['scripts/collab','templates/collab','examples/collab','tests/collab','sdd/login'])await collect(dir);
for(const name of ['scripts/sdt-collab.mjs','scripts/inputs.mjs','scripts/model.mjs','scripts/test-spec.mjs','scripts/test-collab.mjs','scripts/package-collab.mjs','demo/server.mjs','windows/Prepare-Cli.ps1','windows/Set-Credentials.ps1','config/playwright-cli.example.json','docs/WINDOWS-INTRANET-V3.md','README.md','.gitignore','package-lock.json','skills/third-party-sources.json','tests/data/login.md','tests/data/inputs.json'])files.set(name,await fs.readFile(name));
const sources=JSON.parse(await fs.readFile('skills/third-party-sources.json','utf8'));
for(const name of ['spec-driven-testing',...sources.sources.map(s=>s.name)]){await collect('skills/'+name);await collect('.opencode/skills/'+name);}
files.set('spec/login.md',await fs.readFile('tests/data/login.md'));files.set('artifacts/inputs.json',await fs.readFile('tests/data/inputs.json'));
const pkg=JSON.parse(await fs.readFile('package.json','utf8'));for(const key of Object.keys(pkg.scripts))if(key.includes('legacy'))delete pkg.scripts[key];if(pkg.dependencies||pkg.devDependencies)throw Error('CLI-only package must not require npm dependencies');files.set('package.json',Buffer.from(JSON.stringify(pkg,null,2)+'\n'));
files.set('START-HERE.txt',Buffer.from('SDT V3 - Existing CLI / seven-stage human collaboration\r\nRead docs/WINDOWS-INTRANET-V3.md.\r\nNo npm install, Playwright SDK, browser download, tool upgrade or CLI version pin.\r\nOpen this folder in OpenCode and load spec-driven-testing.\r\nConfigure your existing CLI locally and follow each human confirmation.\r\n'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const manifest={edition:'V3 existing-CLI collaboration',runtimeDependencies:[],cliVersionPinned:false,containsCredentials:false,containsApprovals:false,skills:sources.sources.map(s=>({name:s.name,license:s.license,repository:s.repository})),files:Object.fromEntries([...files].sort(([a],[b])=>a.localeCompare(b)).map(([name,bytes])=>[name,hash(bytes)]))};
files.set('bundle-manifest.json',Buffer.from(JSON.stringify(manifest,null,2)+'\n'));
const table = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
const crc32 = bytes => { let crc = 0xffffffff; for (const byte of bytes) crc = table[(crc ^ byte) & 255] ^ (crc >>> 8); return (crc ^ 0xffffffff) >>> 0; };
const local = [], central = []; let offset = 0, centralSize = 0;
for (const [name, data] of [...files].sort(([a], [b]) => a.localeCompare(b))) {
  const filename = Buffer.from('sdt-cli-collab/' + name);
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
const filename = 'sdt-v3-cli-collab-intranet.zip';
await fs.writeFile('dist/' + filename, bytes);
await fs.writeFile('dist/' + filename + '.sha256', hash(bytes) + '  ' + filename + '\n');
console.log(`已生成 dist/${filename}：${files.size} 个文件，${bytes.length} 字节。无依赖、凭据、历史确认或执行记录；使用内网现有 CLI，无需 npm 安装。`);
