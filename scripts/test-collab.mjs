import fs from 'node:fs/promises';
import { spawn } from 'node:child_process';
const files=(await fs.readdir('tests/collab')).filter(x=>x.endsWith('.test.mjs')).sort().map(x=>'tests/collab/'+x);
const child=spawn(process.execPath,['--test',...files],{stdio:'inherit'});
child.on('error',e=>{console.error(e.message);process.exitCode=1});
child.on('exit',code=>{process.exitCode=code??1});
