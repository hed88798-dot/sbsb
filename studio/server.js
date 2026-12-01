// 企业成片工作台 · 第一版本机服务
// 运行：node server.js，然后在浏览器打开 http://localhost:8686
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, MEDIA, OUTPUTS, load, save, newId, DEFAULT_CONFIG, DEFAULT_PRODUCTS } from './lib/store.js';
import { check } from './lib/compliance.js';
import * as ai from './lib/ai.js';
import { renderJob, probeMaterial } from './lib/render.js';
import { version as ffVersion, run } from './lib/ff.js';

const PORT = Number(process.env.PORT || 8686);
const PUBLIC = path.join(ROOT, 'public');

let config = { ...DEFAULT_CONFIG, ...load('config', {}) };
// Homebrew 的普通 ffmpeg 不带字幕功能（libass），装了 ffmpeg-full 就自动用它
const FULL = '/opt/homebrew/opt/ffmpeg-full/bin/';
function preferFull(c) {
  if (fs.existsSync(FULL + 'ffmpeg')) {
    if (c.ffmpeg === 'ffmpeg') c.ffmpeg = FULL + 'ffmpeg';
    if (c.ffprobe === 'ffprobe') c.ffprobe = FULL + 'ffprobe';
  }
  return c;
}
preferFull(config);
let products = load('products', DEFAULT_PRODUCTS);
let materials = load('materials', []);
let jobs = load('jobs', []);
jobs.forEach(j => { if (j.status === 'running' || j.status === 'queued') { j.status = 'failed'; j.error = '程序重启，任务中断了，请重新生成'; } });
save('jobs', jobs);

const publicConfig = () => ({ ...config, apiKey: config.apiKey ? '已填写（' + config.apiKey.slice(0, 5) + '…' + config.apiKey.slice(-4) + '）' : '', hasKey: !!config.apiKey });

// ---------- 小工具 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
function sendJson(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); }
async function readJson(req) { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; }
function sendFile(req, res, file, download) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
  const size = fs.statSync(file).size, type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes' };
  if (download) headers['Content-Disposition'] = `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`;
  const range = req.headers.range && /bytes=(\d*)-(\d*)/.exec(req.headers.range);
  if (range) {
    const start = range[1] ? +range[1] : 0, end = range[2] ? +range[2] : size - 1;
    res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    return fs.createReadStream(file, { start, end }).pipe(res);
  }
  res.writeHead(200, { ...headers, 'Content-Length': size });
  fs.createReadStream(file).pipe(res);
}
const safeJoin = (base, rel) => { const p = path.join(base, decodeURIComponent(rel)); return p.startsWith(base) ? p : null; };
const productById = id => products.find(p => p.id === id) || null;

// ---------- 文案拆句、自动配素材 ----------
function splitSentences(paragraphs) {
  const segs = [];
  for (const p of paragraphs) {
    const parts = String(p.text).split(/(?<=[。！？!?；;])/).map(s => s.trim()).filter(s => s.replace(/[。！？!?；;\s]/g, '').length);
    // 太短的句子并到上一句，避免画面闪得太快
    for (const s of parts) {
      const last = segs[segs.length - 1];
      if (last && last.role === p.role && s.length < 8) last.text += s; else segs.push({ role: p.role, text: s });
    }
  }
  return segs;
}
function autoAssign(segments, product) {
  const usable = materials.filter(m => m.status !== 'disabled');
  const prodMats = usable.filter(m => product && m.productId === product.id);
  const general = usable.filter(m => !m.productId || !product || m.productId !== product.id).filter(m => !m.productId);
  const used = new Map();
  let gi = 0, pi = 0, prev = null;
  const isProductRole = r => /方案|卖点|用法|产品|下单|小黄车/.test(r || '');
  return segments.map(seg => {
    let pick = null;
    if (product && prodMats.length && (isProductRole(seg.role) || seg.text.includes(product.short))) {
      pick = prodMats[pi++ % prodMats.length];
    } else if (general.length) {
      const scored = general.map(m => ({ m, s: (m.tags || []).filter(t => t && seg.text.includes(t)).length * 10 - (used.get(m.id) || 0) * 3 - (m.id === prev ? 100 : 0) + (m.type === 'video' ? 1 : 0) }))
        .sort((a, b) => b.s - a.s);
      pick = scored[0].s > 0 ? scored[0].m : null;
      if (!pick) { for (let k = 0; k < general.length; k++) { const c = general[(gi + k) % general.length]; if (c.id !== prev) { pick = c; gi += k + 1; break; } } }
    }
    if (pick) { used.set(pick.id, (used.get(pick.id) || 0) + 1); prev = pick.id; }
    return { ...seg, materialId: pick ? pick.id : null };
  });
}

// ---------- 出片任务排队，一次做一条 ----------
let busy = false;
async function pump() {
  if (busy) return;
  const job = jobs.find(j => j.status === 'queued');
  if (!job) return;
  busy = true; job.status = 'running'; job.startedAt = Date.now(); save('jobs', jobs);
  try {
    const r = await renderJob(config, job, { product: productById(job.productId), materials }, (step, pct) => { job.step = step; job.progress = Math.round(pct); });
    Object.assign(job, r, { status: 'done', finishedAt: Date.now() });
  } catch (e) {
    job.status = 'failed'; job.error = e.message; console.error(e);
  }
  save('jobs', jobs); busy = false; pump();
}

// ---------- 路由 ----------
const routes = {
  'GET /api/state': async () => ({ config: publicConfig(), products, materials, jobs: jobs.slice().sort((a, b) => b.createdAt - a.createdAt) }),
  'POST /api/config': async body => {
    const next = { ...config };
    for (const k of ['textModel', 'ttsModel', 'voice', 'font', 'ffmpeg', 'ffprobe', 'fontsDir']) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (typeof body.apiKey === 'string' && body.apiKey.trim() && !body.apiKey.startsWith('已填写')) next.apiKey = body.apiKey.trim();
    if (body.clearKey) next.apiKey = '';
    config = preferFull(next); save('config', config); return publicConfig();
  },
  'POST /api/test/text': async () => { if (!config.apiKey) throw new Error('还没有填写 API Key'); return { reply: await ai.testText(config) }; },
  'POST /api/test/tts': async body => {
    if (!config.apiKey) throw new Error('还没有填写 API Key');
    const f = path.join(MEDIA, `_试听_${Date.now()}.wav`);
    await ai.tts(config, body.text || '你好，这是配音试听。', body.voice || config.voice, f);
    return { url: '/media/' + encodeURIComponent(path.basename(f)) };
  },
  'POST /api/test/ffmpeg': async () => {
    const v = await ffVersion(config);
    if (!v.subtitles) throw new Error('现在用的 FFmpeg 没有字幕功能。请在终端运行 brew install ffmpeg-full，装完后重新启动工作台。');
    const dir = path.join(MEDIA, '_test'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 't.ass'), `[Script Info]\nScriptType: v4.00+\nPlayResX: 540\nPlayResY: 960\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: S,${config.font},40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,5,20,20,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:02.00,S,,0,0,0,,字幕测试：中文显示正常\\N兽药字（示例）000000\n`);
    const vf = config.fontsDir ? `subtitles=t.ass:fontsdir='${config.fontsDir}'` : 'subtitles=t.ass';
    await run(config.ffmpeg, ['-y', '-f', 'lavfi', '-i', 'color=c=0x2D6A4F:s=540x960:d=1', '-vf', vf, '-frames:v', '1', 't.jpg'], { cwd: dir });
    return { ...v, image: '/media/_test/t.jpg?' + Date.now() };
  },
  'POST /api/products': async body => {
    const fields = ['name', 'short', 'type', 'animals', 'approval', 'ingredient', 'indication', 'usage', 'withdrawal', 'spec', 'sellingPoints', 'banned'];
    let p = productById(body.id);
    if (!p) { p = { id: newId('p_') }; products.push(p); }
    for (const k of fields) p[k] = String(body[k] ?? p[k] ?? '').trim();
    save('products', products); return p;
  },
  'DELETE /api/products': async (body, q) => { products = products.filter(p => p.id !== q.get('id')); save('products', products); return { ok: true }; },
  'POST /api/materials/update': async body => {
    const m = materials.find(x => x.id === body.id); if (!m) throw new Error('素材不存在');
    if (Array.isArray(body.tags)) m.tags = body.tags.map(String).filter(Boolean);
    if (body.productId !== undefined) m.productId = body.productId || null;
    if (body.status !== undefined) m.status = body.status;
    save('materials', materials); return m;
  },
  'DELETE /api/materials': async (body, q) => {
    const m = materials.find(x => x.id === q.get('id'));
    if (m) { for (const f of [m.file, m.thumb]) { try { fs.unlinkSync(path.join(MEDIA, f)); } catch {} } }
    materials = materials.filter(x => x.id !== q.get('id')); save('materials', materials); return { ok: true };
  },
  'POST /api/scripts': async body => ({ versions: await ai.writeScripts(config, { ...body, product: productById(body.productId) }), mock: !config.apiKey }),
  'POST /api/rewrite': async body => ({ text: await ai.rewrite(config, { ...body, product: productById(body.productId) }), mock: !config.apiKey }),
  'POST /api/check': async body => ({ items: check(String(body.text || ''), productById(body.productId), body.nature) }),
  'POST /api/assign': async body => ({ segments: autoAssign(splitSentences(body.paragraphs || []), productById(body.productId)) }),
  'POST /api/render': async body => {
    const segs = (body.segments || []).filter(s => String(s.text || '').trim());
    if (!segs.length) throw new Error('没有要合成的文案');
    const job = { id: newId('j'), title: String(body.title || segs[0].text.slice(0, 14)), productId: body.productId || null, nature: body.nature || 'daihuo',
      voice: body.voice || config.voice, segments: segs.map(s => ({ role: s.role || '', text: String(s.text).trim(), materialId: s.materialId || null })),
      script: segs.map(s => s.text).join(''), status: 'queued', progress: 0, step: '排队中', createdAt: Date.now(), mock: !config.apiKey, checks: check(segs.map(s => s.text).join(''), productById(body.productId), body.nature).filter(c => c.level !== 'ok').map(c => c.title), confirmedRisk: body.confirmedRisk || null };
    jobs.push(job); save('jobs', jobs); pump(); return job;
  },
  'GET /api/job': async (body, q) => jobs.find(j => j.id === q.get('id')) || null,
  'DELETE /api/jobs': async (body, q) => {
    const j = jobs.find(x => x.id === q.get('id'));
    if (j && j.output) { try { fs.unlinkSync(path.join(OUTPUTS, j.output)); } catch {} }
    jobs = jobs.filter(x => x.id !== q.get('id')); save('jobs', jobs); return { ok: true };
  }
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    // 上传素材：文件内容直接作为请求体
    if (req.method === 'PUT' && url.pathname === '/api/materials') {
      const name = (url.searchParams.get('name') || 'file').replace(/[\\/:*?"<>|]+/g, '_');
      const ext = path.extname(name).toLowerCase();
      if (!/\.(mp4|mov|m4v|avi|mkv|webm|jpe?g|png|webp)$/.test(ext)) return sendJson(res, 400, { error: '只支持视频（mp4、mov 等）和图片（jpg、png）' });
      const id = newId('m'), file = id + ext;
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(path.join(MEDIA, file)); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      let info;
      try { info = await probeMaterial(config, file); }
      catch (e) { try { fs.unlinkSync(path.join(MEDIA, file)); } catch {} throw e; }
      const tags = (url.searchParams.get('tags') || '').split(/[、,，\s]+/).filter(Boolean);
      const m = { id, name, file, ...info, tags, productId: url.searchParams.get('productId') || null, source: url.searchParams.get('source') || '', status: 'ok', createdAt: Date.now() };
      materials.push(m); save('materials', materials);
      return sendJson(res, 200, m);
    }
    const key = `${req.method} ${url.pathname}`;
    if (routes[key]) {
      const body = req.method === 'POST' ? await readJson(req) : {};
      return sendJson(res, 200, await routes[key](body, url.searchParams));
    }
    if (req.method === 'GET' && url.pathname.startsWith('/media/')) return sendFile(req, res, safeJoin(MEDIA, url.pathname.slice(7)) || '', false);
    if (req.method === 'GET' && url.pathname.startsWith('/outputs/')) return sendFile(req, res, safeJoin(OUTPUTS, url.pathname.slice(9)) || '', url.searchParams.has('dl'));
    if (req.method === 'GET') return sendFile(req, res, safeJoin(PUBLIC, url.pathname === '/' ? 'index.html' : url.pathname.slice(1)) || '', false);
    res.writeHead(404); res.end();
  } catch (e) {
    console.error(e);
    sendJson(res, 500, { error: e.message || String(e) });
  }
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') { console.error(`\n端口 ${PORT} 被占用了。可能工作台已经在运行，直接打开 http://localhost:${PORT} 即可。\n`); process.exit(1); }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  企业成片工作台已启动：http://localhost:${PORT}\n  关闭这个窗口，工作台就会停止。\n`);
});
