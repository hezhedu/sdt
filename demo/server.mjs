import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';

const email = 'tester@example.com';
const password = 'Correct123!';
const layout = body => `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>SDT 登录演示</title><style>body{font:18px system-ui;background:#f3f6fa;color:#152438;max-width:520px;margin:80px auto;padding:32px}main{background:white;padding:32px;border-radius:16px}label{display:block;margin:18px 0}input{display:block;padding:12px;width:90%;margin-top:8px}button{padding:12px 24px;background:#155eef;color:white;border:0;border-radius:6px}[role=alert]{color:#b42318;min-height:24px}</style><main>${body}</main></html>`;

export async function startDemo(mode = 'fixed', port = 0) {
  if (!['fixed', 'buggy'].includes(mode)) throw new Error('未知演示版本');
  const sessions = new Set();
  const server = http.createServer(async (req, res) => {
    const session = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
    const redirect = to => { res.writeHead(303, { location: to }); res.end(); };
    if (req.url === '/health') { res.end(JSON.stringify({ mode })); return; }
    if (req.url === '/logout') {
      sessions.delete(session); res.setHeader('set-cookie', 'session=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax'); redirect('/login'); return;
    }
    if (req.url === '/dashboard') {
      if (!sessions.has(session)) { redirect('/login'); return; }
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(layout(`<h1>欢迎回来</h1><p>${email}</p><a href="/logout">退出登录</a>`)); return;
    }
    if (req.url === '/api/login' && req.method === 'POST') {
      let body = ''; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body);
      const ok = data.email === email && (mode === 'buggy' || data.password === password);
      res.setHeader('content-type', 'application/json');
      if (ok) { const token = randomUUID(); sessions.add(token); res.setHeader('set-cookie', `session=${token}; Path=/; HttpOnly; SameSite=Lax`); }
      res.end(JSON.stringify({ ok })); return;
    }
    if (!['/', '/login'].includes(req.url)) { res.writeHead(404); res.end(); return; }
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end(layout(`<h1>登录</h1><form novalidate><label>邮箱<input name="email" type="email"></label><label>密码<input name="password" type="password"></label><p role="alert"></p><button>登录</button></form><script>
      document.querySelector('form').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);const email=f.get('email'),password=f.get('password');const alert=document.querySelector('[role=alert]');if(!email){alert.textContent='请输入邮箱';return}if(!password){alert.textContent='请输入密码';return}const r=await fetch('/api/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password})});const data=await r.json();if(data.ok)location.href='/dashboard';else alert.textContent='邮箱或密码错误';};
    </script>`));
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(resolve => server.close(resolve)) };
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const app = await startDemo(process.env.DEMO_MODE ?? 'fixed', Number(process.env.PORT ?? 4173));
  console.log(`SDT 演示应用：${app.url}`);
}
