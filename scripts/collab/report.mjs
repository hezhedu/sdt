import fs from 'node:fs/promises';
import path from 'node:path';
import { inside, read } from './common.mjs';

const esc = value => String(value ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const states = {passed:'通过',failed:'失败',blocked:'阻塞',error:'错误','not-run':'未执行'};
const sources = {machine:'机器断言',human:'人工核查','agent-recorded-blocker':'阻塞记录'};

async function image(root, filename) {
  const real = inside(root, await fs.realpath(filename));
  const data = await fs.readFile(real);
  const mime = data.subarray(0,8).toString('hex') === '89504e470d0a1a0a' ? 'png'
    : data.subarray(0,3).toString('hex') === 'ffd8ff' ? 'jpeg'
    : data.toString('ascii',0,4) === 'RIFF' && data.toString('ascii',8,12) === 'WEBP' ? 'webp' : null;
  if (!mime) throw Error('无法识别图片');
  return 'data:image/' + mime + ';base64,' + data.toString('base64');
}

export async function renderReport(s, summary, approved = false) {
  const root = await fs.realpath(inside(path.join(s.dir,'runs'), s.activeRun));
  inside(await fs.realpath(path.join(s.dir,'runs')), root);
  const run = await read(path.join(root,'run.json'));
  if (run.id !== summary.runId || run.state !== 'finished') throw Error('报告与已结束的运行不匹配');
  const {cases} = await read(path.join(s.dir,'cases.json'));
  const markdown = await fs.readFile(path.join(s.dir,'summary.md'),'utf8');
  let total = 0;
  const sections = [];
  for (const r of summary.results) {
    const item = cases.find(c => c.id === r.caseId);
    const photos = new Map();
    const calls = run.calls.filter(c => c.caseId === r.caseId);
    for (const c of calls) for (const f of c.attachments ?? []) photos.set(f, c.caption || c.operation);
    for (const f of r.evidence ?? []) photos.set(f, '人工核查证据');
    const figures = [];
    for (const [f, label] of photos) {
      if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
      const caption = esc(label) + ' · ' + esc(path.basename(f));
      try {
        const url = await image(root, f);
        figures.push(`<figure><figcaption>${caption}</figcaption><img loading="lazy" alt="${esc(r.caseId).replaceAll('"','&quot;')} 现场截图" src="${url}"></figure>`);
        total++;
      } catch { figures.push('<p>截图无法读取或格式无效 · '+caption+'</p>'); }
    }
    const checks = calls.filter(c => r.checkIds?.includes(c.id) && c.assertion).map(({assertion:a}) =>
      '<li>'+ (a.passed?'通过':'失败')+'　预期 '+esc(JSON.stringify(a.expected))+'　实际 '+esc(JSON.stringify(a.actual))+'</li>');
    for (const c of r.comparisons ?? []) checks.push('<li>'+esc(states[c.verdict])+'　'+esc(item.expected[c.expectedIndex])+'　实际 '+esc(c.observed)+'</li>');
    sections.push(`<article><h2><b class="${r.status}">${states[r.status]}</b> ${esc(r.caseId)}　${esc(item.title)}</h2>
      <p>${esc(sources[r.source])}　${esc(r.reason)}</p><ul>${checks.join('')}</ul>
      ${figures.join('') || '<p class="muted">'+(r.status==='not-run'?'未执行，无执行截图':'本用例未登记关键截图')+'</p>'}</article>`);
  }
  const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'">
<title>SDT 测试总结 · ${esc(s.id)}</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;padding:4vw;max-width:1080px;background:#f1f5f8;color:#19334a;font:16px/1.65 system-ui,'Microsoft YaHei',sans-serif;overflow-wrap:anywhere}
header,article{padding:clamp(16px,3vw,36px);background:white;margin-bottom:20px;border-radius:12px}
header{background:#102b46;color:white}h1,h2,p,figure{margin:0 0 12px}h2{font-size:20px}small{color:#bce5ed}
.stats{display:flex;flex-wrap:wrap;gap:20px;font-size:18px}b{color:#ac431e}.passed{color:#00776c}.muted,figcaption,.not-run{color:#526b7d}
img{display:block;width:auto;max-width:100%;height:auto;margin:10px auto;border:1px solid #d7e0e7}pre{white-space:pre-wrap;font:inherit}figure{break-inside:avoid}h2{break-after:avoid}
@media print{body,header{background:white;color:black;padding:0}small{color:black}article{padding:8px}img{max-height:75vh}}
</style><header><small>SDT　/　${approved?'汇总已人工确认':'待人工确认'}　/　${esc(s.id)}</small><h1>测试总结报告</h1>
<p>运行 ${esc(run.id)}　${esc(run.finishedAt)}</p><div class="stats">共 ${cases.length} 例　${Object.entries(states).map(([k,v])=>'<span>'+v+' '+summary.counts[k]+'</span>').join('')}<span>截图 ${total} 张</span></div></header>
<article><h2>测试结论</h2><p>${esc(summary.conclusion)}</p><p>验收通过　${summary.accepted===true?'是':'否'}</p>
<h2>剩余风险</h2>${summary.remainingRisks.map(x=>'<p>'+esc(x)+'</p>').join('')||'未列出'}</article>
${sections.join('')}<article><h2>汇总原文</h2><pre>${esc(markdown)}</pre></article></html>`;
  const target = path.join(s.dir,'summary.html');
  await fs.writeFile(target+'.tmp',html);
  await fs.rename(target+'.tmp',target);
  console.log('HTML 报告 '+target+'，已内嵌 '+total+' 张截图');
}
