import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
const files = (await fs.readdir('tests')).filter(name => name.endsWith('.test.mjs')).sort().map(name => 'tests/' + name);
const child = spawn(process.execPath, ['--test', ...files], { stdio: 'inherit' });
child.on('error', error => { console.error(error.message); process.exitCode = 1; });
child.on('exit', code => { process.exitCode = code ?? 1; });
