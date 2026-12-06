// 企业成片工作台 · 本机服务
// 运行：node server.js，然后在浏览器打开 http://localhost:8686
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, MEDIA, OUTPUTS, load, save, newId, DEFAULT_CONFIG, DEFAULT_PRODUCTS } from './lib/store.js';
import { check } from './lib/compliance.js';
import * as ai from './lib/ai.js';
import { renderJob, probeMaterial, clipThumb } from './lib/render.js';
import { CATS, ROLES, DEFAULT_MAP, MAP_NOTES, catName, roleKey } from './lib/taxonomy.js';
import { RULES } from './lib/compliance.js';
import { version as ffVersion, run } from './lib/ff.js';
import * as plan from './lib/plan.js';
import * as scene from './lib/scene.js';

export const VERSION = '2.3.0';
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
config.map = { ...DEFAULT_MAP, ...(config.map || {}) };
config.review = config.review || { mode: 'sample', n: 2 };
// AI 场景的单价只用来估算花费，以百炼账单为准，可在设置里改
config.prices = { frame: 0.2, scenePerSec: 0.15, ...(config.prices || {}) };
let scenes = load('scenes', []);
let products = load('products', DEFAULT_PRODUCTS);
let materials = load('materials', []);
// 老版本的素材没有分类：产品素材归「产品」，其余先归「养殖场景」，可以在素材库里改
materials.forEach(m => { if (!m.cat) { m.cat = m.productId ? 'product' : 'farm'; m.sub = m.sub || ''; m.animal = m.animal || ''; m.orient = m.orient || 'v'; } if (m.status === 'disabled') m.status = 'off'; });
let jobs = load('jobs', []);
let accounts = load('accounts', [
  { id: 'a_dy1', plat: 'douyin', name: '抖音主号（示例）' },
  { id: 'a_ks1', plat: 'kuaishou', name: '快手主号（示例）' },
  { id: 'a_sph1', plat: 'shipinhao', name: '视频号（示例）' }
]);
let library = load('library', []); // 手动存进文案库的文案；出过片的文案自动算进文案库
const PLATS = { douyin: '抖音', kuaishou: '快手', shipinhao: '视频号' };
const cartable = (p, plat) => !p || !p.carts || p.carts[plat] !== false;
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

// ---------- 文案库：手动存的 + 出过片的 ----------
function libraryPool() {
  const fromJobs = jobs.filter(j => j.status !== 'failed').map(j => ({ id: j.id, kind: 'video', text: j.script, head: (j.paragraphs?.[0]?.text) || j.script.slice(0, 30), paragraphs: j.paragraphs || [{ role: '', text: j.script }], productId: j.productId, nature: j.nature, account: j.account, createdAt: j.createdAt, output: j.output, status: j.status }));
  const saved = library.map(l => ({ ...l, kind: 'saved', text: l.paragraphs.map(p => p.text).join(''), head: l.paragraphs[0]?.text || '' }));
  return [...saved, ...fromJobs].map(x => ({ ...x, simText: plan.simText(x.paragraphs) }));
}

// ---------- 文案从哪来：企业自己的 / 参考仿写 / AI 写 ----------
const sentenceIssues = t => RULES.map(r => { const m = t.match(r.re); return m ? `${r.name}：${[...new Set(m)].join('、')}` : null; }).filter(Boolean);
async function ownToVersions(scripts, product) {
  const list = (scripts || []).map(x => String(x || '').trim()).filter(Boolean);
  if (!list.length) throw new Error('还没有填企业文案');
  return Promise.all(list.map(async (text, k) => {
    const sents = text.replace(/\s*\n\s*/g, '').split(/(?<=[。！？!?；;])/).map(x => x.trim()).filter(Boolean);
    const roles = await ai.labelRoles(config, sents, product);
    return { title: `企业文案 第 ${k + 1} 篇`, own: true, paragraphs: sents.map((t, i) => ({ role: roles[i] || '痛点', text: t, issues: sentenceIssues(t) })) };
  }));
}
async function getVersions(body, { count, avoid, seed }) {
  const product = productById(body.productId), nature = body.nature || 'daihuo';
  if (body.mode === 'own') return ownToVersions(body.scripts, product);
  const common = { product, nature, band: body.band, emphasis: body.emphasis || '', count, avoid, seed };
  if (body.mode === 'ref') {
    if (!body.skeleton?.segments?.length) throw new Error('先拆解参考文案的骨架');
    const vs = await ai.writeScripts(config, { ...common, skeleton: body.skeleton, learn: body.learn });
    return vs.map(v => ({ ...v, refSim: body.refText ? plan.textSim(plan.simText(v.paragraphs), body.refText) : 0 }));
  }
  return ai.writeScripts(config, { ...common, hooks: body.hooks || [], structure: body.structure || '' });
}

// ---------- 批量：写文案、去重、分账号、配画面 ----------
function finishItem(it, { product, nature, pool, batch }) {
  const text = it.paragraphs.map(p => p.text).join('');
  const st = plan.simText(it.paragraphs);
  const others = batch.filter(o => o !== it);
  const simLib = plan.mostSimilar(st, pool);
  const simBatch = plan.mostSimilar(st, others.map((o, k) => ({ simText: plan.simText(o.paragraphs), label: '本批另一条' })));
  it.textSim = simLib.v >= simBatch.v ? { v: simLib.v, with: simLib.item ? (simLib.item.kind === 'video' ? '已出片 ' + simLib.item.head.slice(0, 12) : '文案库 ' + simLib.item.head.slice(0, 12)) : '' } : { v: simBatch.v, with: '本批另一条' };
  const checks = check(text, product, nature);
  it.paragraphs.forEach(p => { p.issues = sentenceIssues(p.text); });
  it.red = checks.filter(c => c.level === 'red').map(c => c.title);
  it.amber = checks.filter(c => c.level === 'amber').map(c => c.title);
  it.secs = plan.estSeconds(it.paragraphs);
  return it;
}
function overlapAll(items) {
  for (const it of items) {
    let best = { v: 0, with: '' };
    for (const o of items) if (o !== it) { const v = plan.jaccard(it.shotSet, o.shotSet); if (v > best.v) best = { v, with: '本批另一条' }; }
    for (const j of jobs) if (j.status !== 'failed' && j.shotSet) { const v = plan.jaccard(it.shotSet, j.shotSet); if (v > best.v) best = { v, with: '已出片「' + (j.title || '').slice(0, 10) + '」' }; }
    it.shotOverlap = best;
    if (it.keep === undefined) it.keep = !it.red.length && best.v < 0.6 && it.textSim.v < 0.6;
  }
  return items;
}
function planItem(it, { product, usage, seed }) {
  it.segments = plan.assign(plan.splitSentences(it.paragraphs.filter(p => p.text.trim())), { product, materials, account: it.account, usage, seed, map: config.map });
  it.shotSet = plan.shotSetOf(it.segments, materials);
  return it;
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

function createJob(body) {
  const segs = (body.segments || []).filter(s => String(s.text || '').trim());
  if (!segs.length) throw new Error('没有要合成的文案');
  const product = productById(body.productId);
  const segments = segs.map(s => ({ role: s.role || '', text: String(s.text).trim(), materialId: s.materialId || null, start: Number(s.start) || 0 }));
  if (body.segments.some(s => s.materialId && !materials.some(m => m.id === s.materialId && m.status === 'ok'))) throw new Error('有的画面素材已经被删除或停用了，请重新配画面');
  const paragraphs = body.paragraphs?.length ? body.paragraphs : segments.map(s => ({ role: s.role, text: s.text }));
  const script = segments.map(s => s.text).join('');
  const job = { id: newId('j'), title: String(body.title || segs[0].text.slice(0, 14)), productId: body.productId || null, nature: body.nature || 'daihuo',
    account: body.account || null, batchId: body.batchId || null, voice: body.voice || config.voice, segments, paragraphs, script,
    shotSet: plan.shotSetOf(segments, materials), status: 'queued', progress: 0, step: '排队中', createdAt: Date.now(), mock: !config.apiKey,
    checks: check(script, product, body.nature).filter(c => c.level !== 'ok').map(c => c.title), confirmedRisk: body.confirmedRisk || null,
    review: body.review || config.review.mode === 'all' ? 'pending' : null };
  jobs.push(job); save('jobs', jobs); pump(); return job;
}

// 上传后让视觉模型看几帧画面，给出分类、标签和风险建议（没有 Key 时跳过）
async function analyze(m) {
  if (!config.apiKey) return;
  const frames = [];
  const at = m.type === 'video' ? [0.2, 0.5, 0.8].map(r => r * m.duration) : [0];
  for (const [k, t] of at.entries()) {
    const f = path.join(MEDIA, `_look_${m.id}_${k}.jpg`);
    await run(config.ffmpeg, ['-y', ...(m.type === 'video' ? ['-ss', t.toFixed(2)] : []), '-i', path.join(MEDIA, m.file), '-frames:v', '1', '-vf', 'scale=512:-2', f]);
    frames.push(f);
  }
  try {
    const r = await ai.looksAt(config, frames, { cats: CATS, hint: m.ai.cat ? catName(m.ai.cat) : '' });
    if (r) {
      const c = CATS.find(x => x.name === r.cat || x.id === r.cat);
      Object.assign(m.ai, { cat: c?.id || m.ai.cat, sub: c?.subs.includes(r.sub) ? r.sub : m.ai.sub, animal: r.animal && r.animal !== '没有' ? r.animal : '', tags: [...new Set([...(m.tags || []), ...(r.tags || [])])].slice(0, 8), risk: !!r.risk, note: [r.risk ? r.note : '', m.ai.note].filter(Boolean).join('；') });
    }
  } finally {
    m.ai.pending = false; save('materials', materials);
    for (const f of frames) { try { fs.unlinkSync(f); } catch {} }
  }
}

// AI 场景：后台每 10 秒查一次在生成的视频，好了就下载进素材库
let polling = false;
async function pollScenes() {
  if (polling) return; polling = true;
  try {
    for (const sc of scenes.filter(x => x.status === 'video')) {
      const file = `${sc.id}.mp4`;
      try {
        const r = await scene.checkVideo(config, { ...sc, frameAbs: path.join(MEDIA, sc.frame) }, path.join(MEDIA, file));
        if (r.status === 'SUCCEEDED') {
          const info = await probeMaterial(config, file);
          const m = { id: newId('m'), name: `AI 场景 · ${sc.sub || catName(sc.cat)} · ${new Date().toLocaleDateString('zh-CN')}`, file, ...info, cuts: [],
            tags: [...new Set([sc.sub, sc.animal, 'AI 生成'].filter(Boolean))], cat: sc.cat, sub: sc.sub || '', animal: sc.animal || '',
            productId: sc.cat === 'product' ? sc.productId : null, source: 'AI 生成', status: 'ok', createdAt: Date.now(), sceneId: sc.id, prompt: sc.prompt, ai: null };
          materials.push(m); save('materials', materials);
          Object.assign(sc, { status: 'done', materialId: m.id, doneAt: Date.now() });
        } else if (r.error) { Object.assign(sc, { status: 'failed', error: r.error }); }
        else if (Date.now() - sc.submittedAt > 23 * 3600000) { Object.assign(sc, { status: 'failed', error: '超过 23 小时还没生成好，任务已过期' }); }
      } catch (e) { sc.lastError = e.message; }
    }
    save('scenes', scenes);
  } finally { polling = false; }
}
setInterval(() => { if (scenes.some(x => x.status === 'video')) pollScenes(); }, 10000);
function aiSpend() {
  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0);
  return Math.round(scenes.filter(x => x.createdAt >= start.getTime()).reduce((a, x) => a + (x.cost || 0), 0) * 100) / 100;
}

// 素材缺口：最近 14 天每个小类用了多少次 vs. 有几段
function gaps() {
  const since = Date.now() - 14 * 86400000, used = {};
  for (const j of jobs) if (j.createdAt > since && j.status !== 'failed') for (const sg of j.segments || []) {
    const m = materials.find(x => x.id === sg.materialId); if (!m || m.cat === 'product') continue;
    const k = `${m.cat}|${m.sub || ''}|${m.animal || ''}`; used[k] = (used[k] || 0) + 1;
  }
  const have = {};
  for (const m of materials) if (m.status === 'ok' && m.cat !== 'product') { const k = `${m.cat}|${m.sub || ''}|${m.animal || ''}`; have[k] = (have[k] || 0) + 1; }
  return Object.entries(used).map(([k, u]) => { const [cat, sub, animal] = k.split('|'); return { cat, catName: catName(cat), sub, animal, used: u, have: have[k] || 0, ratio: u / Math.max(1, have[k] || 0) }; })
    .filter(g => g.ratio >= 3).sort((a, b) => b.ratio - a.ratio).slice(0, 8);
}

// ---------- 路由 ----------
const routes = {
  'GET /api/state': async () => ({ version: VERSION, config: publicConfig(), aiSpend: aiSpend(), products, materials: materials.filter(m => m.status !== 'split'), accounts, cats: CATS, roles: ROLES.map(r => ({ key: r.key, name: r.name })), mapNotes: MAP_NOTES, gaps: gaps(), plats: PLATS, libraryCount: library.length + jobs.filter(j => j.status !== 'failed').length, jobs: jobs.slice().sort((a, b) => b.createdAt - a.createdAt) }),
  'POST /api/config': async body => {
    const next = { ...config };
    for (const k of ['textModel', 'ttsModel', 'asrModel', 'visionModel', 't2iModel', 'i2vModel', 'i2vResolution', 'voice', 'font', 'ffmpeg', 'ffprobe', 'fontsDir']) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (body.prices) next.prices = { frame: Math.max(0, Number(body.prices.frame) || 0), scenePerSec: Math.max(0, Number(body.prices.scenePerSec) || 0) };
    if (body.map) next.map = { ...next.map, ...body.map };
    if (body.review) next.review = { mode: ['all', 'sample', 'none'].includes(body.review.mode) ? body.review.mode : 'sample', n: Math.max(1, Number(body.review.n) || 2) };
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
    if (body.carts) p.carts = Object.fromEntries(Object.keys(PLATS).map(k => [k, !!body.carts[k]]));
    save('products', products); return p;
  },
  'DELETE /api/products': async (body, q) => { products = products.filter(p => p.id !== q.get('id')); save('products', products); return { ok: true }; },
  'POST /api/materials/update': async body => {
    const m = materials.find(x => x.id === body.id); if (!m) throw new Error('素材不存在');
    if (Array.isArray(body.tags)) m.tags = body.tags.map(String).filter(Boolean);
    if (body.productId !== undefined) m.productId = body.productId || null;
    for (const k of ['cat', 'sub', 'animal', 'source']) if (body[k] !== undefined) m[k] = String(body[k]);
    if (body.status !== undefined) m.status = body.status;
    save('materials', materials); return m;
  },
  'DELETE /api/materials': async (body, q) => {
    const m = materials.find(x => x.id === q.get('id'));
    materials = materials.filter(x => x.id !== q.get('id'));
    if (m) {
      // 切出来的几段共用一个原文件：最后一段删掉时才删原文件
      try { fs.unlinkSync(path.join(MEDIA, m.thumb)); } catch {}
      const parent = m.parentId && materials.find(x => x.id === m.parentId);
      const stillUsed = materials.some(x => x.file === m.file && x.status !== 'split');
      if (!stillUsed) { try { fs.unlinkSync(path.join(MEDIA, m.file)); } catch {} if (parent) materials = materials.filter(x => x !== parent); }
    }
    save('materials', materials); return { ok: true };
  },
  'POST /api/scripts': async body => {
    const avoid = libraryPool().slice(-30).map(x => x.head).filter(Boolean);
    const versions = await getVersions(body, { count: body.mode === 'own' ? 1 : (Number(body.count) || 3), avoid, seed: jobs.length });
    versions.forEach(v => v.paragraphs.forEach(p => { p.issues = sentenceIssues(p.text); }));
    return { versions, mock: !config.apiKey };
  },
  'POST /api/skeleton': async body => {
    const text = String(body.text || '').trim();
    if (text.length < 20) throw new Error('参考文案太短了，至少要二三十个字');
    return { skeleton: await ai.skeleton(config, text), mock: !config.apiKey };
  },
  'POST /api/fix': async body => {
    const items = (body.sentences || []).map(x => ({ text: String(x.text || ''), issues: x.issues?.length ? x.issues : sentenceIssues(String(x.text || '')) })).filter(x => x.issues.length);
    if (!items.length) return { fixed: [] };
    return { fixed: await ai.fixSentences(config, items, productById(body.productId)), mock: !config.apiKey };
  },
  'POST /api/candidates': async body => {
    const product = productById(body.productId);
    const usage = plan.usageFrom(jobs);
    const list = plan.candidates(body.segment || {}, { product, materials, account: body.account || null, usage, map: config.map, cat: body.cat });
    return { roleKey: roleKey(body.segment?.role), first: (config.map[roleKey(body.segment?.role)] || [])[0], list };
  },
  'POST /api/materials/confirm': async body => {
    const m = materials.find(x => x.id === body.id); if (!m) throw new Error('素材不存在');
    if (!CATS.some(c => c.id === body.cat)) throw new Error('请选择分类');
    Object.assign(m, { cat: body.cat, sub: body.sub || '', animal: body.animal || '', productId: body.productId || (body.cat === 'product' ? m.productId : null), tags: (body.tags || m.tags || []).map(String).filter(Boolean) });
    if (body.cat === 'product' && !m.productId) throw new Error('产品类素材要选是哪个产品的');
    const cuts = m.ai?.cuts || m.cuts || [];
    if (body.split && m.type === 'video' && cuts.length > 1) {
      for (let k = 0; k < cuts.length; k++) {
        const a = cuts[k], b = k + 1 < cuts.length ? cuts[k + 1] : m.duration;
        const id = newId('m'), thumb = `${id}_thumb.jpg`;
        await clipThumb(config, m.file, Math.min(a + 0.5, b - 0.1), thumb);
        materials.push({ ...m, id, parentId: m.id, name: `${m.name.replace(/\.[^.]+$/, '')} 第${k + 1}段`, clipStart: a, duration: Math.round((b - a) * 10) / 10, thumb, cuts: [], ai: null, status: 'ok', createdAt: Date.now() });
      }
      m.status = 'split';
    } else m.status = 'ok';
    save('materials', materials); return { ok: true, split: m.status === 'split' ? cuts.length : 0 };
  },
  'POST /api/materials/bulk': async body => {
    const ids = new Set(body.ids || []);
    for (const m of materials) if (ids.has(m.id)) {
      if (body.cat) { m.cat = body.cat; m.sub = body.sub || ''; }
      if (body.animal !== undefined) m.animal = body.animal;
      if (body.addTags?.length) m.tags = [...new Set([...(m.tags || []), ...body.addTags])];
      if (body.status) m.status = body.status;
    }
    save('materials', materials); return { ok: true };
  },
  // ---------- AI 场景 ----------
  'POST /api/scene/describe': async body => {
    const product = productById(body.productId), seg = body.segment || {};
    return scene.describe(config, { text: String(seg.text || ''), role: seg.role, product, catName: catName(body.cat), sub: body.sub, animal: body.animal });
  },
  'POST /api/scene/frame': async body => {
    let sc = scenes.find(x => x.id === body.id);
    if (!sc) { sc = { id: newId('s'), createdAt: Date.now(), cost: 0 }; scenes.push(sc); }
    Object.assign(sc, { text: String(body.segment?.text || sc.text || ''), role: body.segment?.role || sc.role || '', productId: body.productId || null,
      cat: body.cat || sc.cat || 'farm', sub: body.sub ?? sc.sub ?? '', animal: body.animal ?? sc.animal ?? '', prompt: String(body.prompt || ''), motion: String(body.motion || ''), status: 'framing', error: '' });
    const jpg = `${sc.id}_f${Date.now() % 100000}.jpg`, abs = path.join(MEDIA, jpg);
    try {
      if (body.fromMaterialId) {
        const m = materials.find(x => x.id === body.fromMaterialId); if (!m) throw new Error('素材不存在');
        await run(config.ffmpeg, ['-y', ...(m.type === 'video' ? ['-ss', ((m.clipStart || 0) + 0.5).toFixed(2)] : []), '-i', path.join(MEDIA, m.file), '-frames:v', '1', '-vf', 'scale=1008:1792:force_original_aspect_ratio=increase,crop=1008:1792', '-q:v', '3', abs]);
        sc.fromMaterialId = m.id;
      } else {
        if (!sc.prompt.trim()) throw new Error('画面描述是空的');
        const r = await scene.makeFrame(config, sc.prompt, abs, Date.now());
        if (!r.mock) sc.cost += config.prices.frame;
        sc.fromMaterialId = null;
      }
      if (sc.frame) { try { fs.unlinkSync(path.join(MEDIA, sc.frame)); } catch {} }
      sc.frame = jpg; sc.status = 'frame';
    } catch (e) { sc.status = 'failed'; sc.error = e.message; }
    save('scenes', scenes); return sc;
  },
  'POST /api/scene/go': async body => {
    const sc = scenes.find(x => x.id === body.id); if (!sc || !sc.frame) throw new Error('先生成首帧');
    sc.duration = Math.min(15, Math.max(2, Math.round(Number(body.duration) || 5)));
    if (body.motion) sc.motion = String(body.motion);
    const r = await scene.submitVideo(config, { frameJpg: path.join(MEDIA, sc.frame), motion: sc.motion, duration: sc.duration });
    Object.assign(sc, { taskId: r.taskId, submittedAt: Date.now(), status: 'video', error: '' });
    if (!r.mock) sc.cost += sc.duration * config.prices.scenePerSec;
    save('scenes', scenes); pollScenes(); return sc;
  },
  'GET /api/scenes': async (body, q) => {
    const ids = (q.get('ids') || '').split(',').filter(Boolean);
    return scenes.filter(x => !ids.length || ids.includes(x.id)).slice(-200);
  },
  'DELETE /api/scene': async (body, q) => {
    const sc = scenes.find(x => x.id === q.get('id'));
    if (sc && sc.status !== 'video' && sc.status !== 'done') { if (sc.frame) { try { fs.unlinkSync(path.join(MEDIA, sc.frame)); } catch {} } sc.status = 'discarded'; save('scenes', scenes); }
    return { ok: true };
  },
  'POST /api/review': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    j.review = body.result === 'returned' ? 'returned' : 'passed'; j.reviewNote = String(body.note || ''); j.reviewedAt = Date.now();
    save('jobs', jobs); return j;
  },
  'POST /api/rewrite': async body => ({ text: await ai.rewrite(config, { ...body, product: productById(body.productId) }), mock: !config.apiKey }),
  'POST /api/check': async body => {
    const items = check(String(body.text || ''), productById(body.productId), body.nature);
    const st = body.paragraphs ? plan.simText(body.paragraphs) : String(body.text || '');
    const best = plan.mostSimilar(st, libraryPool());
    return { items, sim: { v: best.v, with: best.item ? best.item.head.slice(0, 20) : '' } };
  },
  'POST /api/assign': async body => {
    const segments = plan.assign(plan.splitSentences((body.paragraphs || []).filter(p => String(p.text || '').trim())), { product: productById(body.productId), materials, account: body.account || null, usage: plan.usageFrom(jobs), seed: jobs.length, map: config.map });
    return { segments };
  },
  'POST /api/render': async body => {
    const segs = (body.segments || []).filter(s => String(s.text || '').trim());
    if (!segs.length) throw new Error('没有要合成的文案');
    return createJob(body);
  },
  'POST /api/render/batch': async body => {
    const items = (body.items || []).filter(it => it.segments?.length);
    if (!items.length) throw new Error('没有勾选要合成的视频');
    const batchId = newId('b');
    const rv = config.review, order = items.map((_, k) => k).sort(() => Math.random() - 0.5);
    const toReview = new Set(rv.mode === 'all' ? order : rv.mode === 'sample' ? order.slice(0, rv.n) : []);
    const created = items.map((it, k) => createJob({ ...it, review: toReview.has(k), confirmedRisk: it.red?.length ? { at: Date.now(), items: it.red } : null, title: body.titlePrefix ? `${body.titlePrefix}_${k + 1}` : it.title, productId: body.productId, nature: body.nature, batchId }));
    return { batchId, count: created.length };
  },
  'POST /api/batch': async body => {
    const product = productById(body.productId), nature = body.nature || 'daihuo';
    const count = Math.min(20, Math.max(1, Number(body.count) || 5));
    const accs = accounts.filter(a => (body.accountIds || []).includes(a.id));
    if (!accs.length) throw new Error('至少选一个发布账号');
    const eligible = nature === 'daihuo' ? accs.filter(a => cartable(product, a.plat)) : accs;
    if (!eligible.length) throw new Error('选中的账号所在平台都没有上架这个产品，带货视频没有账号可发。可以去「产品与事实」里改上架平台，或换成科普、引流。');
    const pool = libraryPool().filter(x => !body.productId || !x.productId || x.productId === body.productId);
    const avoid = pool.slice(-40).map(x => x.head).filter(Boolean);
    const own = body.mode === 'own';
    // AI 写的多写几条，挑和文案库最不像的；企业自己的文案一篇一条，不挑
    const extra = own ? 0 : Math.min(5, Math.ceil(count * 0.4));
    const cands = await getVersions(body, { count: count + extra, avoid, seed: jobs.length + library.length });
    const want = own ? cands.length : count;
    const heads = new Set(pool.map(x => x.head));
    const scored = cands.map(c => ({ c, v: plan.mostSimilar(plan.simText(c.paragraphs), pool).v + (heads.has(c.paragraphs[0]?.text) ? 1 : 0) }));
    const chosen = [];
    if (own) chosen.push(...cands);
    else for (const x of scored.sort((a, b) => a.v - b.v)) {
      if (chosen.length >= count) break;
      const head = x.c.paragraphs[0]?.text || '';
      if (chosen.some(o => o.paragraphs[0]?.text === head)) continue;
      chosen.push(x.c);
    }
    while (chosen.length < want && scored.length) chosen.push(scored[chosen.length % scored.length].c);
    const usage = plan.usageFrom(jobs);
    const batch = chosen.map((c, i) => ({ id: newId('i'), title: c.title, own: !!c.own, refSim: c.refSim, paragraphs: c.paragraphs, account: eligible[i % eligible.length].id, voice: body.voices?.length ? body.voices[i % body.voices.length] : config.voice }));
    batch.forEach((it, i) => planItem(it, { product, usage, seed: i * 5 + jobs.length }));
    batch.forEach(it => finishItem(it, { product, nature, pool, batch }));
    overlapAll(batch);
    const skipped = accs.filter(a => !eligible.includes(a)).map(a => `${PLATS[a.plat]} · ${a.name}`);
    const general = materials.filter(m => m.status === 'ok' && m.cat !== 'product');
    const shots = general.reduce((a, m) => a + (m.type === 'video' ? Math.max(1, Math.floor(m.duration / plan.SHOT_BUCKET)) : 1), 0);
    const need = Math.round(batch.reduce((a, it) => a + it.segments.length, 0) / batch.length);
    const gap = shots < need * 2 ? `素材库里的通用素材只能切出约 ${shots} 个不同镜头，而每条视频要 ${need} 个左右，这批视频之间画面会大量重复。建议多传一些企业实拍（鸡舍、饮水、喂料、人员操作等），每段 10 秒以上更好。` : '';
    return { items: batch, mock: !config.apiKey, skipped, gap: gap };
  },
  // 批量里改了某一条：重新配画面并重新算相似度
  'POST /api/batch/replan': async body => {
    const product = productById(body.productId), nature = body.nature || 'daihuo';
    const items = body.items || [], i = Number(body.index);
    const usage = plan.usageFrom(jobs);
    items.forEach((it, k) => { if (k !== i) for (const key of it.shotSet || []) { const e = usage[key] = usage[key] || { total: 0, byAccount: {} }; e.total++; e.byAccount[it.account] = 0; } });
    if (body.rewrite) {
      const pool = libraryPool();
      const avoid = [...pool.slice(-30).map(x => x.head), ...items.map(x => x.paragraphs[0]?.text)].filter(Boolean);
      if (body.mode === 'own') throw new Error('企业自己的文案不会被重写；要改的话直接在详情里改字，或点「合规改写」');
      const [c] = await getVersions(body, { count: 1, avoid, seed: Date.now() % 97 });
      items[i] = { ...items[i], title: c.title, paragraphs: c.paragraphs, refSim: c.refSim };
    }
    if (!body.keepShots) planItem(items[i], { product, usage, seed: Date.now() % 50 });
    else items[i].shotSet = plan.shotSetOf(items[i].segments, materials);
    const pool = libraryPool();
    items.forEach(it => { delete it.keep; finishItem(it, { product, nature, pool, batch: items }); });
    overlapAll(items);
    items.forEach((it, k) => { if (body.keeps && body.keeps[k] !== undefined && k !== i) it.keep = body.keeps[k]; });
    return { items };
  },
  'GET /api/library': async () => libraryPool().map(({ simText, ...x }) => x).sort((a, b) => b.createdAt - a.createdAt),
  'POST /api/library': async body => {
    const paragraphs = (body.paragraphs || []).filter(p => String(p.text || '').trim());
    if (!paragraphs.length) throw new Error('文案是空的');
    const item = { id: newId('l'), paragraphs, productId: body.productId || null, nature: body.nature || '', note: body.note || '', createdAt: Date.now() };
    library.push(item); save('library', library); return item;
  },
  'DELETE /api/library': async (body, q) => { library = library.filter(l => l.id !== q.get('id')); save('library', library); return { ok: true }; },
  'POST /api/accounts': async body => {
    if (!PLATS[body.plat]) throw new Error('请选择平台');
    if (!String(body.name || '').trim()) throw new Error('请填写账号名称');
    let a = accounts.find(x => x.id === body.id);
    if (!a) { a = { id: newId('a_') }; accounts.push(a); }
    a.plat = body.plat; a.name = String(body.name).trim(); a.note = String(body.note || '').trim();
    save('accounts', accounts); return a;
  },
  'DELETE /api/accounts': async (body, q) => { accounts = accounts.filter(a => a.id !== q.get('id')); save('accounts', accounts); return { ok: true }; },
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
      const q = url.searchParams, tags = (q.get('tags') || '').split(/[、,，\s]+/).filter(Boolean);
      const cat = CATS.some(c => c.id === q.get('cat')) ? q.get('cat') : '';
      const m = { id, name, file, ...info, tags, cat: cat || (q.get('productId') ? 'product' : 'farm'), sub: q.get('sub') || '', animal: q.get('animal') || '', productId: q.get('productId') || null, source: q.get('source') || '企业实拍', status: 'pending', createdAt: Date.now(),
        ai: { cat: cat || '', sub: q.get('sub') || '', tags, cuts: info.cuts, note: info.orient === 'h' ? '横屏素材，裁成竖屏会切掉两边，人物或产品在画面边上时请注意' : '', risk: false, pending: !!config.apiKey } };
      materials.push(m); save('materials', materials);
      sendJson(res, 200, m);
      analyze(m).catch(e => { m.ai.pending = false; m.ai.error = e.message; save('materials', materials); });
      return;
    }
    // 参考视频转文字
    if (req.method === 'PUT' && url.pathname === '/api/asr') {
      const ext = path.extname(url.searchParams.get('name') || '.mp4').toLowerCase() || '.mp4';
      const dir = path.join(MEDIA, '_asr'); fs.mkdirSync(dir, { recursive: true });
      const src = path.join(dir, 'ref' + Date.now() + ext), mp3 = src + '.mp3';
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(src); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try {
        await run(config.ffmpeg, ['-y', '-i', src, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '32k', '-t', '290', mp3]);
        const text = await ai.asr(config, mp3);
        return sendJson(res, 200, { text });
      } finally { for (const f of [src, mp3]) { try { fs.unlinkSync(f); } catch {} } }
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
  console.log(`\n  企业成片工作台 v${VERSION} 已启动：http://localhost:${PORT}\n  关闭这个窗口，工作台就会停止。\n`);
});
