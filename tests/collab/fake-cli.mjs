import fs from 'node:fs/promises';
// 仅供隔离协议测试，不是浏览器，也不用于声称真实系统测试通过。
const args = process.argv.slice(2);
if (args.includes('--help')) { console.log('open goto snapshot click fill eval run-code screenshot close\n--raw --version -s=session'); process.exit(0); }
if (args.includes('--version')) { console.log('fixture-cli-unpinned'); process.exit(0); }
const operation = args.find(a => !a.startsWith('-'));
if (operation === 'screenshot') await fs.writeFile(args.find(a=>a.startsWith('--filename=')).slice(11), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64'));
else if (operation === 'eval' || operation === 'run-code') console.log(JSON.stringify({ ok: !args.includes('broken'), url: '/dashboard' }));
else console.log('snapshot fixture: Login and Dashboard');
