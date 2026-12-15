import { renderReport } from './collab/report.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { args, read, write } from './collab/common.mjs';
import * as engine from './collab/engine.mjs';

async function main() {
  const { options: o, positional: p } = args(process.argv.slice(2)), command = p[0] ?? 'status';
  if (command === 'init') { await engine.init(o.session, o.manifest); return; }
  const s = await engine.session(o.session);
  if (command === 'skill-load') { await engine.skillLoad(s, o.stage, o.skill); return; }
  if (command === 'skill-reference') { await engine.skillReference(s, o.use, o.file); return; }
  if (command === 'skill-finish') { await engine.skillFinish(s, o.use, o.note); return; }
  if (command === 'probe') { await engine.cliProbe(s, o.config ?? 'config/playwright-cli.local.json'); return; }
  if (command === 'review') {
    const context = o.stage === 'action' ? { task: o.task, config: o.config ?? 'config/playwright-cli.local.json', purpose: o.purpose } : o.stage === 'manual-result' ? { resultFile: o.file } : {};
    await engine.request(s, o.stage, context);
    if (o.stage === 'summary') await renderReport(s, await read(path.join(s.dir, 'summary.json')));
    return;
  }
  if (command === 'confirm') { await engine.confirm(s, o.token, o.by, o.note); return; }
  if (command === 'start' || command === 'resume') { await engine.start(s, command === 'resume'); return; }
  if (command === 'cli') {
    const result = await engine.cliTask(s, o.task, o.purpose ?? 'test', o.config ?? 'config/playwright-cli.local.json');
    if (result.code !== 0) process.exitCode = 2;
    return;
  }
  if (command === 'pause') { await engine.pause(s, o.file); return; }
  if (command === 'answer') { await engine.answer(s, o.question, o.by, o.text, o.impact); return; }
  if (command === 'record') { await engine.record(s, o.file); return; }
  if (command === 'manual-record') { await engine.manualRecord(s, o.file); return; }
  if (command === 'finish-run') { await engine.finishRun(s); return; }
  if (command === 'prepare-summary') {
    await engine.approved(s, 'execution');
    const calculated = await engine.calculate(s);
    const summary = { ...calculated, accepted: false, conclusion: '', remainingRisks: [] };
    await write(path.join(s.dir, 'summary.json'), summary);
    console.log(JSON.stringify(summary, null, 2)); console.log('计算结果已保存；请加载汇总技能补充证据限定的结论，不改写统计。'); return;
  }
  if (command === 'finalize') {
    const approval = await engine.approved(s, 'summary'), summary = await read(path.join(s.dir, 'summary.json'));
    await renderReport(s, summary, true);
    await write(path.join(s.dir, 'final-review.json'), { ...summary, humanConfirmation: approval });
    console.log(`最终人工结论已保存：${s.dir}/final-review.json`); return;
  }
  if (command === 'status') {
    console.log(`会话 ${s.id}，当前运行 ${s.activeRun ?? '未开始'}`);
    for (const stage of engine.stages) {
      try { const approval = await engine.approved(s, stage); console.log(`${stage}: 已确认 / ${approval.by}`); }
      catch (e) { console.log(`${stage}: 未就绪或确认失效 / ${e.message.split('\n')[0]}`); }
    }
    const questions = (await read(path.join(s.dir, 'interactions.json'))).filter(i => !i.answer);
    for (const q of questions) console.log(`待答 ${q.id}: ${q.question}；恢复点：${q.resumePoint}`);
    return;
  }
  throw new Error('命令：init、skill-load、skill-reference、skill-finish、probe、review、confirm、start、cli、pause、answer、resume、record、finish-run、prepare-summary、finalize、status');
}
main().catch(e => { console.error('已停止：' + e.message); process.exitCode = 2; });
