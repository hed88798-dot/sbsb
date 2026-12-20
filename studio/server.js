// 企业成片工作台 · 本机服务
// 运行：node server.js，然后在浏览器打开 http://localhost:8686
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA, MEDIA, OUTPUTS, JOBS_DIR, AVATAR_DIR, VOICE_DIR, load, save, newId, DEFAULT_CONFIG, DEFAULT_PRODUCTS } from './lib/store.js';
import { check } from './lib/compliance.js';
import * as ai from './lib/ai.js';
import * as jy from './lib/jianying.js';
import { buildH3Prompt } from './lib/h3prompt.js';
import * as tcheck from './lib/textcheck.js';
import { renderJob, probeMaterial, grabFrames, subsFilter, suggestFlower, makeCover, coverLines, FLOWER_STYLES, subtitleChunks, flowerMarks } from './lib/render.js';
import * as director from './lib/director.js';
import * as h3 from './lib/h3.js';
import * as lipsync from './lib/lipsync.js';
import * as models from './lib/models.js';
import { plainDeep } from './lib/plain.js';
import { CATS, ROLES, DEFAULT_MAP, MAP_NOTES, PROFILE, BLOCK_RISKS, catName, roleKey, setCats, LOCKED_CATS, DEFAULT_CATS } from './lib/taxonomy.js';
import { RULES } from './lib/compliance.js';
import { version as ffVersion, run } from './lib/ff.js';
import * as plan from './lib/plan.js';
import * as scene from './lib/scene.js';
import * as review from './lib/review.js';
import { parseTable } from './lib/table.js';
import { SYSTEM_VOICES, findVoice, normId, cloneCreate, cloneStatus, cloneDelete, synth, designCreate, DESIGN_MODEL, VOICE_BACKUP, ttsFallen } from './lib/voices.js';

export const VERSION = '3.9.2';
const PORT = Number(process.env.PORT || 8686);
const PUBLIC = path.join(ROOT, 'public');

let config = { ...DEFAULT_CONFIG, ...load('config', {}) };
// Homebrew 的普通 ffmpeg 不带字幕功能（libass），装了 ffmpeg-full 就自动用它
const FULL = '/opt/homebrew/opt/ffmpeg-full/bin/';
function preferFull(c) {
  // 桌面版自带 FFmpeg（FFMPEG_PATH）：设置里还是默认值，或者是从 Mac 搬过来的路径（这台电脑上没有），就用自带的
  for (const [k, env] of [['ffmpeg', 'FFMPEG_PATH'], ['ffprobe', 'FFPROBE_PATH']]) {
    if (process.env[env] && (c[k] === k || (path.isAbsolute(c[k] || '') && !fs.existsSync(c[k])))) c[k] = process.env[env];
  }
  if (process.platform === 'win32' && /PingFang|Noto Sans CJK/.test(c.font || '')) c.font = 'Microsoft YaHei';
  if (fs.existsSync(FULL + 'ffmpeg')) {
    if (c.ffmpeg === 'ffmpeg') c.ffmpeg = FULL + 'ffmpeg';
    if (c.ffprobe === 'ffprobe') c.ffprobe = FULL + 'ffprobe';
  }
  return c;
}
preferFull(config);
config.map = { ...DEFAULT_MAP, ...(config.map || {}) };
config.review = config.review || { mode: 'sample', n: 2 };
config.storyboard = 'ai'; // 配画面一律由 AI 读全文出分镜再挑素材（没填 Key 时按规则兜底）
config.visionModel = config.visionModel && !['qwen-vl-plus', 'qwen-vl-max', 'qwen3-vl-flash'].includes(config.visionModel) ? config.visionModel : 'qwen3-vl-plus'; // 这三个已于 2026-10-10 下线
models.normalize(config);
// AI 场景的单价只用来估算花费，以百炼账单为准，可在设置里改
config.prices = { frame: 0.2, scenePerSec: 0.15, ...(config.prices || {}) };
let scenes = load('scenes', []);
config.prices.avatarPerSec = config.prices.avatarPerSec ?? 0.5;
config.prices.t2vPerSec = config.prices.t2vPerSec ?? 0.6;
// v2.7 起视频生成都用 MiniMax H3（AutoDL.Art），参考价 768p 高峰 0.04 元/秒，以 AutoDL 账单为准
if (!config.prices.h3PerSec) { config.prices.h3PerSec = 0.04; config.prices.scenePerSec = config.prices.t2vPerSec = config.prices.avatarPerSec = 0.04; }
config.h3 = { ...h3.DEFAULT_WORKFLOWS, ...(config.h3 || {}) };
config.h3Resolution = config.h3Resolution || '768';
config.autodlToken = config.autodlToken || '';
config.minimaxKey = config.minimaxKey || '';
config.frameModel = config.frameModel || 'MiniMax-H3-Image'; // 画首帧：MiniMax 官方图片模型
config.lipEngine = lipsync.engineOf(config.lipEngine); // 数字人对口型的方式（WaveSpeed 已去掉，老设置自动改成 Retalk）
delete config.wavespeedKey;
config.companyName = config.companyName || '诺邦生物';
if (config.showApproval === undefined) config.showApproval = true; // 带货视频角落显示产品批准文号（可在设置里关）
delete config.prices.lipPerSec;
config.prices.lip = Object.fromEntries(Object.entries(lipsync.ENGINES).map(([k, e]) => [k, Number.isFinite(Number(config.prices.lip?.[k])) ? Number(config.prices.lip[k]) : e.price])); // 各对口型方式的单价（元/秒），只用来估算
config.voice = normId(config.voice || 'Cherry');
let voices = load('voices', []);       // 自己复刻或手动添加的音色（系统音色写在代码里）
let presenters = load('presenters', []); // 数字人形象
let clips = load('clips', []);
clips.forEach(c => { if (c.textCheck?.pending) delete c.textCheck; }); // 上次查字幕查到一半关了程序：当没查过
let music = load('music', []);
// 声音设计的现成描述（中原地区为主），员工点一下就能用，也可以自己改
const VOICE_PRESETS = [
  { name: '河南农村大叔', gender: '男', prompt: '五十岁左右的河南农村男人，嗓音浑厚、略带沙哑，说话带明显的河南口音，语速偏慢，朴实实在，像在跟乡亲们唠家常。' },
  { name: '河南养殖户大姐', gender: '女', prompt: '四十多岁的河南农村女性，嗓门亮，说话干脆利落，带河南口音，热情实在，像养了多年猪的老养殖户。' },
  { name: '年轻技术员小伙', gender: '男', prompt: '二十七八岁的男性，普通话里带一点河南口音，声音清亮有精神，讲解条理清楚，语速适中，让人觉得靠谱。' },
  { name: '带货主播大姐', gender: '女', prompt: '三十多岁的女性，声音有感染力，语速稍快，热情但不夸张，像直播间里卖农资的主播，带一点北方口音。' },
  { name: '山东实在大哥', gender: '男', prompt: '四十岁左右的山东男人，嗓音洪亮厚实，带山东口音，说话直爽，听着可靠。' },
  { name: '河北老把式', gender: '男', prompt: '六十岁左右的河北农村老人，嗓音沧桑，语速慢，带北方口音，像经验丰富的老养殖户在传授经验。' }
];     // 背景音乐库（企业自己上传有版权/免版权的音乐）
let topics = load('topics', []);   // 选题库
const MUSIC_DIR = path.join(DATA, 'music'); fs.mkdirSync(MUSIC_DIR, { recursive: true });
{ const saved = load('cats', null); if (Array.isArray(saved) && saved.length) setCats(saved); } // 企业自己改过的素材分类           // 数字人资产库：每个形象的出镜底片（不同场景、姿势、动作）
const voiceEntry = id => findVoice(voices.filter(v => v.status === 'OK'), id, config.voice);
const voiceName = id => { const v = findVoice(voices, id, config.voice); return v ? v.name : ''; };
const presenterById = id => presenters.find(p => p.id === id) || null;
let products = load('products', DEFAULT_PRODUCTS);
let materials = load('materials', []);
// 老版本的素材没有分类：产品素材归「产品」，其余先归「养殖场景」，可以在素材库里改
materials.forEach(m => { if (!m.cat && m.status !== 'pending') { m.cat = m.productId ? 'product' : 'farm'; m.sub = m.sub || ''; m.animal = m.animal || ''; m.orient = m.orient || 'v'; } if (m.status === 'disabled') m.status = 'off'; });
let jobs = load('jobs', []);
let accounts = load('accounts', [
  { id: 'a_dy1', plat: 'douyin', name: '抖音主号（示例）' },
  { id: 'a_ks1', plat: 'kuaishou', name: '快手主号（示例）' },
  { id: 'a_sph1', plat: 'shipinhao', name: '视频号（示例）' }
]);
let library = load('library', []); // 手动存进文案库的文案；出过片的文案自动算进文案库
const PLATS = { douyin: '抖音', kuaishou: '快手', shipinhao: '视频号' };
const cartable = (p, plat) => !p || !p.carts || p.carts[plat] !== false;
jobs.forEach(j => { if (j.status === 'running') { j.status = 'failed'; j.error = '程序重启，任务中断了，请重新生成'; } });
// 排队和等数字人的任务，重启后接着做
save('jobs', jobs);

const mask = k => k ? '已填写（' + k.slice(0, 5) + '…' + k.slice(-4) + '）' : '';
const publicConfig = () => ({ ...config, apiKey: mask(config.apiKey), hasKey: !!config.apiKey, autodlToken: mask(config.autodlToken), hasAutodl: !!config.autodlToken, minimaxKey: mask(config.minimaxKey), hasMinimax: !!config.minimaxKey, showApproval: config.showApproval !== false, companyName: config.companyName, slots: models.publicSlots(config), voiceBackup: { male: config.voiceBackupMale || VOICE_BACKUP.男, female: config.voiceBackupFemale || VOICE_BACKUP.女, on: ttsFallen.on }, lipEngines: Object.fromEntries(Object.entries(lipsync.ENGINES).map(([k, e]) => [k, { name: e.name, short: e.short, kind: e.kind, keyName: e.keyName, retire: e.retire || '', price: lipsync.priceOf(config, k), ready: lipsync.hasKey(config, k) }])), h3Defaults: h3.DEFAULT_WORKFLOWS });

// ---------- 小工具 ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml' };
function sendJson(res, code, obj) { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(plainDeep(obj))); } // 提示和报错里不出现厂商、模型名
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
const IMPORTS = new Map(); // 导入中的数据表，一小时后丢掉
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
    // AI 分镜时由 AI 通读全文自己判断每句的作用，这里不再单独标；按规则配画面时才先猜一下
    const roles = useAI() ? sents.map(() => '') : await ai.labelRoles(config, sents, product);
    return { title: `企业文案 第 ${k + 1} 篇`, own: true, paragraphs: sents.map((t, i) => ({ role: roles[i] || '', text: t, issues: sentenceIssues(t) })) };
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
// 素材够不够这批用：通用素材能切出的镜头数，和这批每条要的镜头数比
function gapNote(batch) {
  if (!batch.length) return '';
  const general = materials.filter(m => m.status === 'ok' && m.cat !== 'product' && m.type !== 'image');
  const shots = general.reduce((a, m) => a + (m.type === 'video' ? Math.max(1, Math.floor(m.duration / plan.SHOT_BUCKET)) : 1), 0);
  const need = Math.round(batch.reduce((a, it) => a + (it.segments?.length || 0), 0) / batch.length);
  const gap = shots < need * 2 ? `素材库里的通用素材只能切出约 ${shots} 个不同镜头，而每条视频要 ${need} 个左右，这批视频之间画面会大量重复。建议多传一些企业实拍（鸡舍、饮水、喂料、人员操作等），每段 10 秒以上更好。` : '';
  return gap;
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
async function planItem(it, { product, nature, usage, seed }) {
  const r = await planVideo(it.paragraphs, { product, nature, account: it.account, usage, seed });
  it.segments = r.segments; it.planNote = r.note; it.planAI = r.ai;
  it.shotSet = plan.shotSetOf(it.segments, materials);
  return it;
}

// ---------- 素材档案：AI 看画面填草稿（待整理的直接填；已在库里的只补空着的） ----------
const FRAME_DIR = path.join(JOBS_DIR, '_frames');
materials.forEach(m => { if (m.ai?.state === 'running') m.ai.state = 'queued'; });
let profBusy = 0;
const blank = v => v === '' || v == null || (Array.isArray(v) && !v.length);
function applyProfile(m, d) {
  const confirmed = m.status === 'ok';
  for (const [k, v] of Object.entries(d)) {
    if (blank(v)) continue;
    if (k === 'tags') { m.tags = confirmed ? [...new Set([...(m.tags || []), ...v])] : v; continue; }
    if (confirmed && k === 'cat') continue;
    if (k === 'sub' && confirmed && d.cat !== m.cat) continue;
    const nameIsFile = k === 'name' && (!m.name || m.name === m.fileName || /\.\w{2,4}$/.test(m.name));
    if (!confirmed || blank(m[k]) || nameIsFile) m[k] = v;
  }
  if (m.cat !== 'product') m.productId = null;
}
function pumpProfiles() {
  while (profBusy < 2) {
    const m = materials.find(x => x.ai?.state === 'queued');
    if (!m) return;
    m.ai = { state: 'running' }; profBusy++;
    (async () => {
      let frames = [];
      try {
        frames = await grabFrames(config, m, FRAME_DIR);
        const d = await director.profile(config, frames, { fileName: m.fileName || m.name, duration: m.duration, isImage: m.type === 'image', products });
        const used = d._model; delete d._model;
        applyProfile(m, d);
        m.ai = { state: 'done', at: Date.now(), mock: !config.apiKey, model: used };
        if (used) save('config', config);
      } catch (e) { m.ai = { state: 'failed', error: e.message }; console.error(e); }
      frames.forEach(f => fs.rmSync(f, { force: true }));
      profBusy--; save('materials', materials); pumpProfiles();
    })();
  }
}
pumpProfiles();

// ---------- 配画面：AI 读全文出分镜表，规则先筛候选，AI 读素材档案挑一条 ----------
function libSummary(product) {
  const c = {};
  for (const m of plan.usableFor(product, materials)) { const k = `${catName(m.cat)}${m.sub ? '/' + m.sub : ''}`; c[k] = (c[k] || 0) + 1; }
  return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => `${k} ${v} 段`).join('，');
}
const useAI = () => !!config.apiKey && config.storyboard !== 'rule';
// 一条视频：先出分镜，再挑素材。opts.shots 给了就不重新出分镜（只重新挑素材）
async function planVideo(paragraphs, { product, nature, account, usage, seed, shots }) {
  const paras = paragraphs.filter(p => String(p.text || '').trim());
  let sb = shots ? { shots } : null, note = '';
  if (!sb) {
    if (useAI()) { try { sb = await director.storyboard(config, { paragraphs: paras, product, nature, map: config.map, libSummary: libSummary(product) }); note = sb.fallback || ''; } catch (e) { note = 'AI 分镜没成功（' + e.message.slice(0, 40) + '），改按句子切'; } }
    if (!sb) sb = { shots: plan.splitSentences(paras) };
  }
  const segs = sb.shots.map((x, i) => ({ ...x, role: x.role || ai.guessRole(x.text, i, product) }));
  if (!useAI()) return { segments: suggestAvatar(plan.assign(segs, { product, materials, account, usage, seed, map: config.map })), note, ai: false };
  // AI 挑：每个镜头给前 8 条候选（规则排好的），让 AI 读档案选；冲突了按规则顺延
  const usable = plan.usableFor(product, materials);
  const ranked = segs.map((sg, i) => plan.rankFor(sg, { usable, usage, account, inVideo: {}, prev: null, salt: seed + i, map: config.map }));
  const cands = ranked.map(r => r.list.filter(c => !c.blocked && c.catScore > -20).slice(0, 8));
  let picks;
  try { picks = await director.pickShots(config, segs, cands); } catch (e) { note = note || 'AI 挑素材没成功，改按规则挑'; return { segments: plan.assign(segs, { product, materials, account, usage, seed, map: config.map }), note, ai: false }; }
  const out = [], inVideo = {};
  let prev = null;
  for (const [i, sg] of segs.entries()) {
    const w = ranked[i].w, c = cands[i];
    let chosen = picks[i].pick >= 0 ? c[picks[i].pick] : null, reason = picks[i].reason;
    const bad = x => x && (x.m.id === prev || (x.m.cat !== 'product' && inVideo[x.m.id]));
    if (bad(chosen)) { const alt = c.find(x => !bad(x)); reason = alt ? `${reason}（这段本条已用过，换成相近的「${alt.m.name}」）` : reason; chosen = alt || chosen; }
    let weak = '';
    if (!chosen) { const best = plan.rankFor(sg, { usable, usage, account, inVideo, prev, salt: seed + i, map: config.map }).list[0]; chosen = best || null; weak = c.length ? 'AI 看了候选，觉得都对不上这句话' : plan.weakOf(best, w); if (best && !weak) weak = 'AI 看了候选，觉得都对不上这句话'; }
    const st = chosen ? plan.pickStart(chosen.m, Math.max(1.5, sg.text.length / plan.CPS), usage, account, seed + i) : 0;
    const s = { ...sg, roleKey: w.rk, materialId: chosen ? chosen.m.id : null, start: Math.round(st * 10) / 10, weak, want: { cat: w.first, sub: w.subs[0] || '' }, reason: chosen ? reason : '' };
    plan.markUsed(usage, s, chosen?.m, account);
    prev = chosen ? chosen.m.id : null;
    if (chosen) inVideo[chosen.m.id] = (inVideo[chosen.m.id] || 0) + 1;
    out.push(s);
  }
  return { segments: suggestAvatar(out), note, ai: true };
}
// 数字人混剪时默认哪几个镜头用数字人：开头一句、讲产品和用法的、结尾引导下单的；其余用素材（分镜表里可以逐个改）
function suggestAvatar(segs) {
  segs.forEach((s, i) => { const rk = roleKey(s.role); s.avatar = i === 0 || ['open', 'product', 'usage', 'end'].includes(rk) || /小黄车|下单|点击下方/.test(s.text); });
  return segs;
}
// 一次跑很多个，同时最多 n 个
async function limitAll(items, n, fn) {
  const out = new Array(items.length); let k = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (k < items.length) { const i = k++; out[i] = await fn(items[i], i); } }));
  return out;
}

// ---------- 出片任务排队，一次做一条 ----------
let busy = false;
async function pump() {
  if (busy) return;
  const job = jobs.find(j => j.status === 'queued');
  if (!job) return;
  busy = true; job.status = 'running'; job.startedAt = Date.now(); save('jobs', jobs);
  try {
    const pr = presenterById(job.presenterId);
    if (job.avatarMode && job.avatarMode !== 'none' && !pr) throw new Error('这条视频要用的数字人形象已经被删除了');
    if (job.pack?.musicId) { const m = music.find(x => x.id === job.pack.musicId); job.pack.musicFile = m ? path.join(MUSIC_DIR, m.file) : null; }
    if (pr && !pr.image) { job.step = '先给数字人补一张形象照'; await ensurePhoto(pr); }
    const r = await renderJob({ ...config, companyName: config.companyName }, job, { product: productById(job.productId), materials, voice: voiceEntry(job.voice), presenter: pr && { ...pr, imageAbs: pr.image ? path.join(AVATAR_DIR, pr.image) : null, clips: clips.filter(c => c.presenterId === pr.id && c.status === 'ok').map(c => ({ ...c, abs: path.join(AVATAR_DIR, c.file) })) } }, (step, pct) => { job.step = step; job.progress = Math.round(pct); });
    if (r.waiting) { Object.assign(job, { status: 'avatar', step: '数字人生成中', progress: 45 }); save('jobs', jobs); busy = false; pollAvatars(); return pump(); }
    Object.assign(job, r, { status: 'done', finishedAt: Date.now() });
    // 选题做成视频了：选题标成做过，记下是哪条
    const tp = job.topicId && topics.find(t => t.id === job.topicId);
    if (tp) { tp.status = 'done'; tp.videos = [...(tp.videos || []).filter(v => v.id !== job.id), { id: job.id, title: job.title, at: Date.now() }]; save('topics', topics); }
  } catch (e) {
    job.status = 'failed'; job.error = e.message; console.error(e);
  }
  save('jobs', jobs); busy = false; pump();
}

// 成片包装：背景音乐（不加 / 自动挑 / 指定一首）、花字、封面
function animalsOfText(text, product) { const s = (product?.animals || '') + (text || ''); return ['鸡', '鸭', '猪', '牛', '羊'].filter(a => s.includes(a)).slice(0, 2); }
function normPack(p = {}) {
  let musicId = p.music === 'auto' ? pickMusic() : music.some(m => m.id === p.music) ? p.music : null;
  const v = Number(p.musicVolume);
  const words = Array.isArray(p.flowerWords) ? [...new Set(p.flowerWords.map(w => String(w || '').trim()).filter(Boolean))].slice(0, 40) : undefined;
  const lines = Array.isArray(p.coverLines) && p.coverLines.some(x => String(x || '').trim()) ? p.coverLines.slice(0, 2).map(x => String(x || '').trim().slice(0, 12)) : undefined;
  return { musicId, musicVolume: Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.15, flower: p.flower !== false, flowerStyle: FLOWER_STYLES[p.flowerStyle] ? p.flowerStyle : 'yellow', ...(words ? { flowerWords: words } : {}), cover: p.cover !== false, ...(lines ? { coverLines: lines } : {}), ...(Number.isFinite(+p.coverAt) && p.coverAt !== '' && p.coverAt != null ? { coverAt: +p.coverAt } : {}) };
}
// 自动挑音乐：最近用得最少的那首，避免一批视频都是同一首
function pickMusic() {
  const ok = music.filter(m => m.status !== 'off'); if (!ok.length) return null;
  const used = id => jobs.filter(j => j.pack?.musicId === id && Date.now() - j.createdAt < 7 * 86400000).length;
  return ok.map(m => [m, used(m.id) + Math.random() * 0.5]).sort((a, b) => a[1] - b[1])[0][0].id;
}
// 视频自动命名：产品_类型_月日_序号（没有产品就 类型_月日_序号），单条和批量一样
const NAT_CN = { kepu: '科普', yinliu: '引流', daihuo: '带货' };
function autoTitle(product, nature) {
  const d = new Date(), md = String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
  const day0 = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const seq = jobs.filter(j => j.createdAt >= day0).length + 1;
  return [product?.short || product?.name, NAT_CN[nature] || '视频', md, String(seq).padStart(2, '0')].filter(Boolean).join('_').replace(/[\\/:*?"<>|\s]+/g, '');
}
function createJob(body) {
  const segs = (body.segments || []).filter(s => String(s.text || '').trim());
  if (!segs.length) throw new Error('没有要合成的文案');
  const product = productById(body.productId);
  const segments = segs.map(s => ({ role: s.role || '', text: String(s.text).trim(), materialId: s.materialId || null, start: Number(s.start) || 0, visual: String(s.visual || ''), reason: String(s.reason || ''), ...(typeof s.avatar === 'boolean' ? { avatar: s.avatar } : {}), ...(s.clipId && clips.some(c => c.id === s.clipId && c.status === 'ok') ? { clipId: s.clipId } : {}) }));
  if (body.segments.some(s => s.materialId && !materials.some(m => m.id === s.materialId && m.status === 'ok'))) throw new Error('有的画面素材已经被删除或停用了，请重新配画面');
  if (body.avatarMode && body.avatarMode !== 'none' && !presenterById(body.presenterId)) throw new Error('选了数字人出镜，但还没有选数字人形象');
  const paragraphs = body.paragraphs?.length ? body.paragraphs : segments.map(s => ({ role: s.role, text: s.text }));
  const script = segments.map(s => s.text).join('');
  const job = { id: newId('j'), title: String(body.title || '').trim().slice(0, 40) || autoTitle(product, body.nature || 'daihuo'), topicId: topics.some(t => t.id === body.topicId) ? body.topicId : null, productId: body.productId || null, nature: body.nature || 'daihuo',
    account: body.account || null, batchId: body.batchId || null, voice: normId(body.voice || config.voice), segments, paragraphs, script,
    mode: body.mode || null, avatarMode: ['mix', 'full', 'ends'].includes(body.avatarMode) ? body.avatarMode : 'none', presenterId: body.presenterId || null,
    lipEngine: lipsync.ENGINES[body.lipEngine] ? body.lipEngine : null,
    shotSet: plan.shotSetOf(segments, materials), status: 'queued', progress: 0, step: '排队中', createdAt: Date.now(), mock: !config.apiKey,
    checks: check(script, product, body.nature).filter(c => c.level !== 'ok').map(c => c.title), confirmedRisk: body.confirmedRisk || null,
    review: null, pack: normPack(body.pack) };
  jobs.push(job); save('jobs', jobs); pump(); return job;
}

// AI 场景：后台每 10 秒查一次在生成的视频，好了就下载进素材库
let polling = false;
async function pollScenes() {
  if (polling) return; polling = true;
  try {
    for (const sc of scenes.filter(x => x.status === 'video')) {
      const file = `${sc.id}.mp4`;
      try {
        const r = await scene.checkVideo(config, { ...sc, frameAbs: sc.frame ? path.join(MEDIA, sc.frame) : null }, path.join(MEDIA, file));
        if (r.status === 'SUCCEEDED') {
          const info = await probeMaterial(config, file);
          const m = { id: newId('m'), name: sc.title ? `AI · ${sc.title}` : `AI 场景 · ${sc.sub || catName(sc.cat)} · ${new Date().toLocaleDateString('zh-CN')}`, file, ...info, cuts: [],
            tags: [...new Set([sc.sub, sc.animal, 'AI 生成'].filter(Boolean))], cat: sc.cat || '', sub: sc.sub || '', animal: sc.animal || '',
            productId: sc.cat === 'product' ? sc.productId : null, source: 'AI 生成', status: sc.cat ? 'ok' : 'pending', createdAt: Date.now(), sceneId: sc.id, prompt: sc.prompt, ai: null,
            fromImage: materials.find(x => x.id === sc.fromMaterialId && x.type === 'image')?.id || null, genMode: sc.mode || (sc.fromMaterialId ? 'i2v' : sc.frame ? 'frame' : 't2v') };
          materials.push(m); save('materials', materials);
          Object.assign(sc, { status: 'done', materialId: m.id, doneAt: Date.now(), lastError: undefined });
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

// ---------- 数字人：后台每 15 秒推进一次，同时只跑 1 段（接口并发有限） ----------
let avBusy = false;
async function pollAvatars() {
  if (avBusy) return; avBusy = true;
  try {
    for (const job of jobs.filter(j => j.status === 'avatar')) {
      const pr = presenterById(job.presenterId);
      if (!pr) { Object.assign(job, { status: 'failed', error: '数字人形象已经被删除' }); continue; }
      const dir = path.join(JOBS_DIR, job.id);
      try {
        for (const p of job.avatar.pieces) {
          const out = path.join(AVATAR_DIR, p.key + '.mp4');
          if (p.status !== 'done' && fs.existsSync(out)) { p.status = 'done'; p.cached = true; continue; } // 同样的形象 + 同样的配音生成过，直接用
          const parts = { ...p, audioAbs: path.join(dir, p.audio), ...(p.mode === 'clip' ? { baseAbs: path.join(dir, p.base) } : { imageAbs: pr.image ? path.join(AVATAR_DIR, pr.image) : null }) };
          if (p.status === 'running') {
            const r = await lipsync.check(config, { ...parts, taskId: p.mode === 'photo' && !p.engine && !p.taskId.startsWith('mock_') ? 'h3_' + p.taskId : p.taskId }, out);
            if (r.status === 'SUCCEEDED') Object.assign(p, { status: 'done', doneAt: Date.now() });
            else if (r.error) { p.status = 'failed'; throw new Error(`数字人对口型失败（${lipsync.ENGINES[lipsync.engineOf(p.engine || 'h3_480')].short}）：${r.error}`); }
            else if (Date.now() - p.submittedAt > 23 * 3600000) throw new Error('数字人超过 23 小时没生成好');
          }
        }
        const running = jobs.some(j => j.status === 'avatar' && j.avatar.pieces.some(p => p.status === 'running'));
        const next = job.avatar.pieces.find(p => p.status === 'new');
        if (next && !running) {
          const eng = lipsync.ENGINES[next.engine] ? next.engine : next.mode === 'clip' ? 'retalk' : 'h3_480'; // 已下线的方式（LivePortrait）重试时照片段改用 H3 480p
          const r = await lipsync.submit(config, eng, next.mode === 'clip' ? { baseVideo: path.join(dir, next.base), audioFile: path.join(dir, next.audio) } : { imageFile: path.join(AVATAR_DIR, pr.image), audioFile: path.join(dir, next.audio) });
          Object.assign(next, { status: 'running', taskId: r.taskId, submittedAt: Date.now(), engine: eng, cost: r.mock ? 0 : Math.ceil(next.dur) * lipsync.priceOf(config, eng) });
          job.avatarCost = (job.avatarCost || 0) + next.cost;
        }
        const done = job.avatar.pieces.filter(p => p.status === 'done').length;
        const en = lipsync.ENGINES[lipsync.engineOf(job.avatar.pieces[0]?.engine || job.lipUsed)];
        job.step = `数字人对口型中（${en.short}，${done}/${job.avatar.pieces.length} 段，每段要几分钟）`;
        if (done === job.avatar.pieces.length) Object.assign(job, { status: 'queued', step: '数字人好了，排队合成', lipStats: lipStatsOf(job) });
      } catch (e) { Object.assign(job, { status: 'failed', error: e.message }); }
    }
    save('jobs', jobs);
  } finally { avBusy = false; }
  pump();
}
setInterval(() => { if (jobs.some(j => j.status === 'avatar')) pollAvatars(); }, config.apiKey || config.autodlToken ? 10000 : 4000);
// 对口型这一步的账：用的哪种方式、配音多少秒、每段从提交到拿到视频用了多久、一共等了多久、花了多少钱（用过的缓存不算）
function lipStatsOf(job) {
  const ps = job.avatar.pieces, run = ps.filter(p => p.submittedAt && p.doneAt);
  const engines = [...new Set(ps.map(p => lipsync.engineOf(p.engine || (p.mode === 'clip' ? 'retalk' : 'h3_480'))))];
  return { engines, secs: Math.round(ps.reduce((a, p) => a + (p.dur || 0), 0) * 10) / 10, pieces: ps.length, cached: ps.filter(p => p.cached).length,
    runSec: Math.round(run.reduce((a, p) => a + (p.doneAt - p.submittedAt), 0) / 1000),
    waitSec: run.length ? Math.round((Math.max(...run.map(p => p.doneAt)) - Math.min(...run.map(p => p.submittedAt))) / 1000) : 0,
    cost: Math.round(ps.reduce((a, p) => a + (p.cost || 0), 0) * 100) / 100, mock: ps.some(p => String(p.taskId || '').startsWith('mock_')) };
}

// ---------- 数字人资产库：AI 生成的底片要等 H3 生成好，好了进「待审核」 ----------
const CLIP_SCENES = ['养殖场', '鸡舍里', '猪舍里', '鸭舍里', '办公室', '仓库', '产品展示台', '户外田间'];
const CLIP_POSES = ['站着', '坐着', '边走边说'];
const CLIP_ACTIONS = ['讲解', '手拿产品', '指着身后的场景', '展示手机或资料'];
const CLIP_SHOTS = ['近景', '半身', '全身'];
// 形象重名时自动加序号（两个「河南技术员大哥」分不清）
function uniqueName(name) { if (!presenters.some(p => p.name === name)) return name; let k = 2; while (presenters.some(p => p.name === `${name} ${k}`)) k++; return `${name} ${k}`; }
// AI 底片做好后：抽帧查字幕；形象还没有形象照时，挑一帧干净的当形象照（都带字幕就把字幕那条抹掉）
async function qualityCheck(c) {
  const abs = path.join(AVATAR_DIR, c.file), dir = path.join(AVATAR_DIR, '_qc_' + c.id);
  try {
    const fr = await tcheck.grab(config, abs, dir, 8);
    let res = null;
    try { res = await tcheck.inspect(config, fr); } catch (e) { c.textCheck = { error: e.message, at: Date.now() }; }
    if (res) c.textCheck = { hasText: res.frames.some(f => f.text), frames: res.frames.filter(f => f.text).length, of: res.frames.length, band: res.band, at: Date.now() };
    const owner = presenterById(c.presenterId);
    if (owner && !owner.image) {
      const pick = res ? tcheck.bestFrame(res) : { t: 0.3, clean: null, band: null };
      const img = `${owner.id}.jpg`, thumb = `${owner.id}_thumb.jpg`;
      await tcheck.photoFromClip(config, abs, pick.t, path.join(AVATAR_DIR, img), pick.band);
      await run(config.ffmpeg, ['-y', '-i', path.join(AVATAR_DIR, img), '-vf', 'scale=240:-2', path.join(AVATAR_DIR, thumb)]);
      Object.assign(owner, { image: img, thumb, photoFrom: { clipId: c.id, t: pick.t, clean: pick.clean } }); save('presenters', presenters);
    }
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
// 补形象照：底片生成好了、但挑形象照那一步被打断（比如刚好关了程序）的形象，从它最新的一段底片里补一张
const photoBusy = new Set();
async function ensurePhoto(pr) {
  if (!pr || pr.image || photoBusy.has(pr.id)) return;
  const c = clips.filter(x => x.presenterId === pr.id && ['ok', 'review'].includes(x.status) && x.file && fs.existsSync(path.join(AVATAR_DIR, x.file))).sort((a, b) => (b.doneAt || b.createdAt || 0) - (a.doneAt || a.createdAt || 0))[0];
  if (!c) return;
  photoBusy.add(pr.id);
  try { await qualityCheck(c); save('clips', clips); } catch (e) { console.error('补形象照失败', pr.name, e.message); } finally { photoBusy.delete(pr.id); }
}
setTimeout(() => presenters.filter(p => !p.image).reduce((q, p) => q.then(() => ensurePhoto(p)), Promise.resolve()), 3000);
async function probeClip(file) {
  const abs = path.join(AVATAR_DIR, file), base = file.replace(/\.[^.]+$/, '');
  const dur = await (await import('./lib/ff.js')).duration(config, abs);
  const dims = (await run(config.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', abs])).trim().split('x').map(Number);
  await run(config.ffmpeg, ['-y', '-ss', Math.min(1, dur / 2).toFixed(2), '-i', abs, '-frames:v', '1', '-vf', 'scale=240:-2', path.join(AVATAR_DIR, base + '_t.jpg')]);
  return { duration: Math.round(dur * 10) / 10, width: dims[0] || 0, height: dims[1] || 0, thumb: base + '_t.jpg' };
}
let clipBusy = false;
async function pollClips() {
  if (clipBusy) return; clipBusy = true;
  try {
    for (const c of clips.filter(x => x.status === 'generating')) {
      try {
        const out = path.join(AVATAR_DIR, c.file);
        const r = await scene.checkVideo(config, { taskId: c.taskId, submittedAt: c.submittedAt, duration: c.duration || 8, frameAbs: c.t2v || !presenterById(c.presenterId)?.image ? '' : path.join(AVATAR_DIR, presenterById(c.presenterId).image) }, out);
        if (r.status === 'SUCCEEDED') {
          // 底片只要画面：去掉 H3 自己配的声音（之后会换成配音）
          const tmp = out.replace(/\.mp4$/, '_v.mp4');
          try { await run(config.ffmpeg, ['-y', '-i', out, '-an', '-c:v', 'copy', tmp]); fs.renameSync(tmp, out); } catch { fs.rmSync(tmp, { force: true }); }
          Object.assign(c, await probeClip(c.file), { status: 'review', doneAt: Date.now() });
          c.textCheck = { pending: true }; save('clips', clips);
          try { await qualityCheck(c); } catch (e) { c.textCheck = { error: e.message, at: Date.now() }; }
        }
        else if (r.error) Object.assign(c, { status: 'failed', error: r.error });
        else if (Date.now() - c.submittedAt > 23 * 3600000) Object.assign(c, { status: 'failed', error: '超过 23 小时还没生成好' });
      } catch (e) { c.lastError = e.message; }
    }
    save('clips', clips);
  } finally { clipBusy = false; }
}
setInterval(() => { if (clips.some(c => c.status === 'generating')) pollClips(); }, config.autodlToken ? 10000 : 3000);

// 复刻音色要审核，创建后每 5 秒查一次状态，直到可用或失败
async function pollVoices() {
  for (const v of voices.filter(x => (x.kind === 'clone' || x.kind === 'design') && x.status === 'DEPLOYING')) {
    try { v.status = v.mock ? (Date.now() - v.createdAt > 3000 ? 'OK' : 'DEPLOYING') : await cloneStatus(config, v.voice); } catch (e) { v.error = e.message; }
    if (Date.now() - v.createdAt > 10 * 60000 && v.status === 'DEPLOYING') { v.status = 'UNDEPLOYED'; v.error = '10 分钟还没审核完，请稍后在百炼控制台查看'; }
  }
  save('voices', voices);
}
setInterval(() => { if (voices.some(x => x.status === 'DEPLOYING')) pollVoices(); }, 5000);

// ---------- 剪映成片回流：导出到剪映的视频，剪映导出后自动收回来，替换成片（原来的留着） ----------
async function importFromJianying(job, src, { move = false } = {}) {
  const base = (job.originalOutput || job.output).replace(/\.mp4$/, ''), name = `${base}_剪映_${Date.now().toString(36)}.mp4`, dst = path.join(OUTPUTS, name);
  const meta = ['-movflags', '+faststart+use_metadata_tags', '-metadata', `AIGC=${JSON.stringify({ Label: '1', ContentProducer: config.companyName || '', ProduceID: job.id })}`, '-metadata', 'comment=本视频含人工智能生成合成内容'];
  try { await run(config.ffmpeg, ['-y', '-i', src, '-map', '0', '-c', 'copy', ...meta, dst]); } catch { fs.copyFileSync(src, dst); }
  if (move) fs.rmSync(src, { force: true });
  const dur = await (await import('./lib/ff.js')).duration(config, dst);
  if (!(dur > 0.5)) { fs.rmSync(dst, { force: true }); throw new Error('这个视频文件读不出来'); }
  if (!job.originalOutput) job.originalOutput = job.output;
  else if (job.output !== job.originalOutput) fs.rmSync(path.join(OUTPUTS, job.output), { force: true }); // 再导一次时，上一版剪映成片换掉
  job.output = name; job.duration = Math.round(dur * 10) / 10;
  job.jy = { ...(job.jy || {}), status: 'back', importedAt: Date.now(), source: move ? '手动上传' : src };
  // 封面跟着换成剪映版的画面（同一时间点、同样的字）
  if (job.cover) { try { job.cover = await makeCover(config, job, { at: job.pack?.coverAt, lines: job.pack?.coverLines }); job.coverV = Date.now(); } catch {} }
  save('jobs', jobs);
}
async function scanJianying() {
  const wait = jobs.filter(j => j.jy?.status === 'editing'); if (!wait.length) return 0;
  const hits = jy.findExports(config, wait.map(j => j.id)); let n = 0;
  for (const j of wait) { const h = hits[j.id]; if (h && h.mtime > (j.jy.at || 0)) { try { await importFromJianying(j, h.file); n++; } catch {} } }
  return n;
}
setInterval(() => { if (jobs.some(j => j.jy?.status === 'editing')) scanJianying().catch(() => {}); }, 15000);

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
  'GET /api/state': async () => ({ version: VERSION, music: music.filter(m => m.status !== 'deleted'), topics, now: Date.now(), feedbackCount: load('feedback', []).length, config: publicConfig(), aiSpend: aiSpend(), voices: [...SYSTEM_VOICES.filter(v => !v.hidden), ...voices], voicePresets: VOICE_PRESETS, presenters, clips: clips.filter(c => c.status !== 'deleted'), clipOpts: { scenes: CLIP_SCENES, poses: CLIP_POSES, actions: CLIP_ACTIONS, shots: CLIP_SHOTS }, pendingData: jobs.filter(j => j.status === 'done' && !j.metrics && Date.now() - (j.publish?.at || j.finishedAt || j.createdAt) > 2 * 86400000).length, products, materials: materials.filter(m => m.status !== 'split'), accounts, cats: CATS, profile: PROFILE, blockRisks: BLOCK_RISKS, roles: ROLES.map(r => ({ key: r.key, name: r.name })), mapNotes: MAP_NOTES, gaps: gaps(), plats: PLATS, libraryCount: library.length + jobs.filter(j => j.status !== 'failed').length, jobs: jobs.slice().sort((a, b) => b.createdAt - a.createdAt) }),
  'POST /api/config': async body => {
    const next = { ...config };
    for (const k of ['textModel', 'ttsModel', 'asrModel', 'visionModel', 't2iModel', 'i2vModel', 'i2vResolution', 't2vModel', 'avatarModel', 'avatarResolution', 'cloneModel', 'voice', 'font', 'ffmpeg', 'ffprobe', 'fontsDir']) if (body[k] !== undefined) next[k] = String(body[k]).trim();
    if (body.voice) next.voice = normId(body.voice);
    if (body.visionModel !== undefined && String(body.visionModel).trim() !== config.visionModel) next.visionWorking = '';
    if (body.prices) { const n = k => Math.max(0, Number(body.prices[k] ?? next.prices[k]) || 0); const v = n('h3PerSec'); next.prices = { frame: n('frame'), h3PerSec: v, scenePerSec: v, avatarPerSec: v, t2vPerSec: v, lip: next.prices.lip }; }
    if (body.h3) next.h3 = Object.fromEntries(Object.keys(h3.DEFAULT_WORKFLOWS).map(k => [k, String(body.h3[k] || '').trim() || h3.DEFAULT_WORKFLOWS[k]]));
    if (body.h3Resolution) next.h3Resolution = String(body.h3Resolution).replace(/\D/g, '') === '480' ? '480' : '768';
    if (typeof body.autodlToken === 'string' && body.autodlToken.trim() && !body.autodlToken.startsWith('已填写')) next.autodlToken = body.autodlToken.trim().replace(/^Bearer\s+/i, '');
    if (body.clearAutodl) next.autodlToken = '';
    if (typeof body.minimaxKey === 'string' && body.minimaxKey.trim() && !body.minimaxKey.startsWith('已填写')) next.minimaxKey = body.minimaxKey.trim().replace(/^Bearer\s+/i, '');
    if (body.clearMinimax) next.minimaxKey = '';
    if (typeof body.showApproval === 'boolean') next.showApproval = body.showApproval;
    if (typeof body.companyName === 'string' && body.companyName.trim()) next.companyName = body.companyName.trim().slice(0, 20);
    if (body.lipEngine && lipsync.ENGINES[body.lipEngine]) next.lipEngine = body.lipEngine;
    models.setFromBody(next, body);
    if (body.lipPrices && typeof body.lipPrices === 'object') next.prices = { ...next.prices, lip: Object.fromEntries(Object.keys(lipsync.ENGINES).map(k => [k, Number.isFinite(Number(body.lipPrices[k])) && body.lipPrices[k] !== '' ? Math.max(0, Number(body.lipPrices[k])) : lipsync.priceOf(next, k)])) };
    if (typeof body.jyDraftDir === 'string') next.jyDraftDir = body.jyDraftDir.trim();
    if (typeof body.jyExportDir === 'string') next.jyExportDir = body.jyExportDir.trim();
    if (body.frameModel) next.frameModel = ['MiniMax-H3-Image', 'MiniMax-H3-Image-Highspeed'].includes(body.frameModel) ? body.frameModel : 'MiniMax-H3-Image';
    if (body.map) next.map = { ...next.map, ...body.map };
    if (body.storyboard) next.storyboard = body.storyboard === 'rule' ? 'rule' : 'ai';
    if (body.review) next.review = { mode: ['all', 'sample', 'none'].includes(body.review.mode) ? body.review.mode : 'sample', n: Math.max(1, Number(body.review.n) || 2) };
    if (typeof body.apiKey === 'string' && body.apiKey.trim() && !body.apiKey.startsWith('已填写')) next.apiKey = body.apiKey.trim();
    if (body.clearKey) next.apiKey = '';
    config = preferFull(next); save('config', config); return publicConfig();
  },
  'POST /api/test/text': async () => { if (!config.apiKey) throw new Error('还没有填写 AI 服务密钥'); return { reply: await ai.testText(config) }; },
  'POST /api/test/tts': async body => {
    if (!config.apiKey) throw new Error('还没有填写 AI 服务密钥');
    const f = path.join(MEDIA, `_试听_${Date.now()}.wav`);
    await ai.tts(config, body.text || '你好，这是配音试听。', voiceEntry(body.voice || config.voice), f);
    return { url: '/media/' + encodeURIComponent(path.basename(f)) };
  },
  'POST /api/test/ffmpeg': async () => {
    const v = await ffVersion(config);
    if (!v.subtitles) throw new Error(process.platform === 'win32' ? '现在用的 FFmpeg 没有字幕功能。请到 gyan.dev 下载 full 或 essentials 版本，在启动页重新选择 ffmpeg.exe。' : '现在用的 FFmpeg 没有字幕功能。请在终端运行 brew install ffmpeg-full，装完后重新启动工作台。');
    const dir = path.join(MEDIA, '_test'); fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 't.ass'), `[Script Info]\nScriptType: v4.00+\nPlayResX: 540\nPlayResY: 960\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: S,${config.font},40,&H00FFFFFF,&H00FFFFFF,&H00000000,&H00000000,-1,0,0,0,100,100,0,0,1,3,0,5,20,20,20,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\nDialogue: 0,0:00:00.00,0:00:02.00,S,,0,0,0,,字幕测试：中文显示正常\\N兽药字（示例）000000\n`);
    const vf = subsFilter(config, 't.ass', dir);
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
  // 改一条素材的档案（每个字段人都可以改）
  'POST /api/materials/update': async body => {
    const m = materials.find(x => x.id === body.id); if (!m) throw new Error('素材不存在');
    const f = body.fields || body;
    const txt = (k, n) => { if (f[k] !== undefined) m[k] = String(f[k] ?? '').trim().slice(0, n); };
    txt('name', 40); txt('desc', 200); txt('useNote', 80); txt('riskNote', 80); txt('stage', 10); txt('license', 80); txt('source', 20);
    for (const k of ['shotSize', 'camera', 'time', 'season', 'people', 'quality']) if (f[k] !== undefined) m[k] = PROFILE[k].includes(f[k]) ? f[k] : '';
    if (f.animal !== undefined) m.animal = ['鸡', '鸭', '猪', '牛', '羊'].includes(f.animal) ? f.animal : '';
    if (f.uses !== undefined) m.uses = (f.uses || []).filter(x => ROLES.some(r => r.name === x));
    if (f.risks !== undefined) m.risks = (f.risks || []).filter(x => PROFILE.risks.includes(x));
    if (f.tags !== undefined) m.tags = [...new Set((Array.isArray(f.tags) ? f.tags : String(f.tags).split(/[、,，\s]+/)).map(t => String(t).trim()).filter(Boolean))].slice(0, 20);
    if (f.cat !== undefined) {
      if (f.cat && !CATS.some(c => c.id === f.cat)) throw new Error('分类不对');
      m.cat = f.cat || ''; m.sub = CATS.find(c => c.id === m.cat)?.subs.includes(f.sub) ? f.sub : '';
      if (!m.cat && m.status === 'ok') m.status = 'pending';
    }
    if (f.productId !== undefined) m.productId = m.cat === 'product' && productById(f.productId) ? f.productId : null;
    if (m.cat !== 'product') m.productId = null;
    if (f.status !== undefined) m.status = f.status === 'ok' && !m.cat ? 'pending' : f.status;
    m.editedAt = Date.now();
    save('materials', materials); return m;
  },
  // 「AI 帮我填」：排队看画面写档案，两条两条地做
  'POST /api/materials/profile': async body => {
    const ids = new Set(body.ids || []);
    if (!ids.size) throw new Error('先勾选素材');
    let n = 0;
    for (const m of materials) if (ids.has(m.id) && m.ai?.state !== 'running') { m.ai = { state: 'queued' }; n++; }
    save('materials', materials); pumpProfiles(); return { n, mock: !config.apiKey };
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
  // 整理：选中的素材一起打上分类、动物、产品、来源、标签，放进素材库
  // 放进素材库：每条用自己的档案（AI 填的或人改的）；下面批量栏里填了的字段会统一覆盖
  'POST /api/materials/organize': async body => {
    const ids = new Set(body.ids || []);
    if (!ids.size) throw new Error('先勾选要整理的素材');
    if (body.cat && !CATS.some(c => c.id === body.cat)) throw new Error('分类不对');
    const tags = (body.tags || []).map(String).map(t => t.trim()).filter(Boolean);
    const bad = [];
    let n = 0;
    for (const m of materials) if (ids.has(m.id)) {
      const cat = body.cat || m.cat, productId = cat === 'product' ? (body.productId || m.productId) : null;
      if (!cat) { bad.push(`「${m.name}」还没有分类`); continue; }
      if (cat === 'product' && !productById(productId)) { bad.push(`「${m.name}」是产品类，要选是哪个产品`); continue; }
      if (body.cat) { m.cat = body.cat; m.sub = body.sub || ''; }
      if (body.animal) m.animal = body.animal;
      if (body.source) m.source = body.source;
      if (tags.length) m.tags = [...new Set([...(m.tags || []), ...tags])];
      Object.assign(m, { productId, status: 'ok', confirmedAt: Date.now() });
      n++;
    }
    save('materials', materials);
    if (!n && bad.length) throw new Error(bad.slice(0, 3).join('；') + (bad.length > 3 ? ` 等 ${bad.length} 条` : ''));
    return { n, bad };
  },
  'POST /api/materials/bulk': async body => {
    const ids = new Set(body.ids || []);
    for (const m of materials) if (ids.has(m.id)) {
      if (body.cat) { m.cat = body.cat; m.sub = body.sub || ''; }
      if (body.animal !== undefined) m.animal = body.animal;
      if (body.addTags?.length) m.tags = [...new Set([...(m.tags || []), ...body.addTags])];
      if (body.source) m.source = body.source;
      if (body.productId !== undefined && m.cat === 'product') m.productId = body.productId || m.productId;
      if (body.status) m.status = body.status === 'ok' && !m.cat ? 'pending' : body.status; // 没分类的恢复时回到待整理
    }
    save('materials', materials); return { ok: true };
  },
  // ---------- AI 生成素材（独立模块） ----------
  'POST /api/gen/polish': async body => {
    if (!String(body.text || '').trim()) throw new Error('先写一下想要什么画面');
    const p = productById(body.productId);
    return scene.polish(config, { text: body.text, catName: body.cat ? catName(body.cat) : '', sub: body.sub, animal: body.animal, productName: body.cat === 'product' ? p?.short || p?.name : '' });
  },
  'POST /api/gen': async body => {
    const prompt = String(body.prompt || '').trim(), mode = body.mode || 't2v';
    if (!prompt) throw new Error('提示词是空的');
    if (body.cat && !CATS.some(c => c.id === body.cat)) throw new Error('分类不对');
    if (body.cat === 'product' && !productById(body.productId)) throw new Error('产品类素材要选是哪个产品的');
    const count = Math.min(4, Math.max(1, Number(body.count) || 1)), duration = Math.min(15, Math.max(2, Math.round(Number(body.duration) || 5)));
    const base = { origin: 'gen', mode, title: String(body.title || body.text || prompt).trim().slice(0, 24), text: String(body.text || ''), prompt, motion: prompt, duration, resolution: String(body.resolution || config.h3Resolution || '768').replace(/\D/g, '') || '768',
      cat: body.cat || '', sub: body.sub || '', animal: body.animal || '', productId: body.cat === 'product' ? body.productId : null, cost: 0, error: '' };
    const made = [];
    for (let k = 0; k < count; k++) {
      const sc = { ...base, id: newId('s'), createdAt: Date.now() + k };
      try {
        if (mode === 't2v') {
          const r = await scene.submitT2V(config, { prompt, duration, resolution: sc.resolution, seed: Date.now() + k * 7919 });
          Object.assign(sc, { taskId: r.taskId, submittedAt: Date.now(), status: 'video' });
          if (!r.mock) sc.cost = (r.seconds || duration) * config.prices.h3PerSec;
        } else {
          // 首帧：用上传的图、素材库里的图，或者先让 AI 画（画好要人看过再生成视频）
          const jpg = `${sc.id}_f.jpg`, abs = path.join(MEDIA, jpg);
          if (mode === 'frame') { const r = await scene.makeFrame(config, prompt, abs, Date.now() + k * 7919); if (!r.mock) sc.cost += config.prices.frame; }
          else if (body.image) await run(config.ffmpeg, ['-y', '-i', path.join(MEDIA, path.basename(body.image)), '-vf', 'scale=1008:1792:force_original_aspect_ratio=increase,crop=1008:1792', '-q:v', '3', abs]);
          else if (body.fromMaterialId) { const m = materials.find(x => x.id === body.fromMaterialId); if (!m) throw new Error('素材不存在'); sc.fromMaterialId = m.id; await run(config.ffmpeg, ['-y', ...(m.type === 'video' ? ['-ss', ((m.clipStart || 0) + 0.5).toFixed(2)] : []), '-i', path.join(MEDIA, m.file), '-frames:v', '1', '-vf', 'scale=1008:1792:force_original_aspect_ratio=increase,crop=1008:1792', '-q:v', '3', abs]); }
          else throw new Error('图生视频要先选一张图');
          sc.frame = jpg; sc.status = 'frame';
          if (mode === 'i2v') {
            const r = await scene.submitVideo(config, { frameJpg: abs, motion: prompt, duration, resolution: sc.resolution });
            Object.assign(sc, { taskId: r.taskId, submittedAt: Date.now(), status: 'video' });
            if (!r.mock) sc.cost += (r.seconds || duration) * config.prices.h3PerSec;
          }
        }
      } catch (e) { Object.assign(sc, { status: 'failed', error: e.message }); }
      scenes.push(sc); made.push(sc);
    }
    save('scenes', scenes); pollScenes(); return { scenes: made };
  },
  'GET /api/gen': async () => scenes.filter(x => x.origin === 'gen' && !x.hidden).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100),
  'POST /api/gen/hide': async body => { const sc = scenes.find(x => x.id === body.id); if (sc) { sc.hidden = true; save('scenes', scenes); } return { ok: true }; },
  // ---------- AI 场景 ----------
  'POST /api/scene/describe': async body => {
    const product = productById(body.productId), seg = body.segment || {};
    return scene.describe(config, { text: String(seg.text || ''), role: seg.role, product, catName: catName(body.cat), sub: body.sub, animal: body.animal, visual: String(seg.visual || '') });
  },
  'POST /api/scene/frame': async body => {
    let sc = scenes.find(x => x.id === body.id);
    if (!sc) { sc = { id: newId('s'), createdAt: Date.now(), cost: 0 }; scenes.push(sc); }
    Object.assign(sc, { text: String(body.segment?.text || sc.text || ''), role: body.segment?.role || sc.role || '', productId: body.productId || null,
      cat: body.cat || sc.cat || 'farm', sub: body.sub ?? sc.sub ?? '', animal: body.animal ?? sc.animal ?? '', prompt: String(body.prompt || ''), motion: String(body.motion || ''), status: 'framing', error: '' });
    const jpg = `${sc.id}_f${Date.now() % 100000}.jpg`, abs = path.join(MEDIA, jpg);
    try {
      if (body.image) {
        await run(config.ffmpeg, ['-y', '-i', path.join(MEDIA, path.basename(body.image)), '-vf', 'scale=1008:1792:force_original_aspect_ratio=increase,crop=1008:1792', '-q:v', '3', abs]);
        sc.fromMaterialId = null;
      } else if (body.fromMaterialId) {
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
  // 缺画面时「直接生成视频」：不画首帧，按画面描述 + 镜头运动直接文生视频
  'POST /api/scene/t2v': async body => {
    let sc = scenes.find(x => x.id === body.id);
    if (!sc) { sc = { id: newId('s'), createdAt: Date.now(), cost: 0 }; scenes.push(sc); }
    Object.assign(sc, { text: String(body.segment?.text || sc.text || ''), role: body.segment?.role || sc.role || '', productId: body.productId || null, mode: 't2v',
      cat: body.cat || sc.cat || 'farm', sub: body.sub ?? sc.sub ?? '', animal: body.animal ?? sc.animal ?? '', prompt: String(body.prompt || ''), motion: String(body.motion || ''),
      duration: Math.min(15, Math.max(2, Math.round(Number(body.duration) || 5))), error: '', frame: null, fromMaterialId: null });
    if (!sc.prompt.trim()) throw new Error('画面描述是空的');
    try {
      const r = await scene.submitT2V(config, { prompt: `${sc.prompt}${sc.motion ? '。镜头：' + sc.motion : ''}`, duration: sc.duration });
      Object.assign(sc, { taskId: r.taskId, submittedAt: Date.now(), status: 'video' });
      if (!r.mock) sc.cost += (r.seconds || sc.duration) * config.prices.h3PerSec;
    } catch (e) { sc.status = 'failed'; sc.error = e.message; }
    save('scenes', scenes); pollScenes(); return sc;
  },
  'POST /api/scene/go': async body => {
    const sc = scenes.find(x => x.id === body.id); if (!sc || !sc.frame) throw new Error('先生成首帧');
    sc.duration = Math.min(15, Math.max(2, Math.round(Number(body.duration) || 5)));
    if (body.motion) sc.motion = String(body.motion);
    const r = await scene.submitVideo(config, { frameJpg: path.join(MEDIA, sc.frame), motion: sc.motion, duration: sc.duration });
    Object.assign(sc, { taskId: r.taskId, submittedAt: Date.now(), status: 'video', error: '' });
    if (!r.mock) sc.cost += (r.seconds || sc.duration) * config.prices.h3PerSec;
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
  // ---------- 音色库 ----------
  'POST /api/voices/add': async body => {
    const model = String(body.model || '').trim(), voice = String(body.voice || '').trim();
    if (!model || !voice) throw new Error('模型和音色名都要填');
    const v = { id: `sys:${model}:${voice}`, kind: 'custom', engine: model.startsWith('qwen3-tts') ? 'qwen3' : 'speech', model, voice, name: String(body.name || voice).trim(), gender: body.gender || '', desc: String(body.desc || '').trim(), status: 'OK', createdAt: Date.now() };
    if ([...SYSTEM_VOICES, ...voices].some(x => x.id === v.id)) throw new Error('这个音色已经在音色库里了');
    voices.push(v); save('voices', voices); return v;
  },
  // 声音设计：写一段描述生成新音色，先试听；审核通过就能用（百炼每次约 1 分钱）
  'POST /api/voices/design': async body => {
    const prompt = String(body.prompt || '').trim().slice(0, 480), name = String(body.name || '').trim().slice(0, 20) || '我设计的音色';
    if (prompt.length < 8) throw new Error('把声音描述写具体一点：多大年纪、男女、嗓音什么样、什么口音、说话快慢');
    const previewText = String(body.previewText || '养殖的朋友们注意了，这几天天气变化大，有三件事今天就得做。').trim().slice(0, 190);
    const id = newId('d');
    let voiceId, mock = false, sample = '';
    if (config.apiKey) {
      const r = await designCreate(config, { prompt, previewText: previewText.length < 15 ? previewText + '，大家听听这个声音怎么样。' : previewText, prefix: 'nb' + id.slice(-6).replace(/[^a-z0-9]/gi, '') });
      voiceId = r.voiceId;
      if (r.preview) { sample = id + '_preview.wav'; fs.writeFileSync(path.join(VOICE_DIR, sample), Buffer.from(r.preview, 'base64')); }
    } else { voiceId = 'mock-' + id; mock = true; }
    const v = { id: 'design:' + voiceId, kind: 'design', engine: 'speech', model: DESIGN_MODEL, voice: voiceId, name, gender: body.gender || '', desc: prompt.slice(0, 60), prompt, sample, status: 'DEPLOYING', mock, createdAt: Date.now() };
    voices.push(v); save('voices', voices);
    return v;
  },
  'POST /api/voices/update': async body => {
    const v = voices.find(x => x.id === body.id); if (!v) throw new Error('系统音色不能改名，可以在「设置」里选默认音色');
    for (const k of ['name', 'desc', 'gender']) if (body[k] !== undefined) v[k] = String(body[k]).trim();
    save('voices', voices); return v;
  },
  'DELETE /api/voices': async (body, q) => {
    const v = voices.find(x => x.id === q.get('id')); if (!v) throw new Error('系统音色不能删除');
    if ((v.kind === 'clone' || v.kind === 'design') && !v.mock && config.apiKey) { try { await cloneDelete(config, v.voice); } catch (e) { console.error(e); } }
    if (v.sample) { try { fs.unlinkSync(path.join(VOICE_DIR, v.sample)); } catch {} }
    voices = voices.filter(x => x !== v); if (config.voice === v.id) { config.voice = SYSTEM_VOICES[0].id; save('config', config); }
    save('voices', voices); return { ok: true };
  },
  'POST /api/voices/preview': async body => {
    const v = findVoice(voices, body.id);
    if ((v.kind === 'clone' || v.kind === 'design') && v.status !== 'OK') { if (v.sample && v.kind === 'design') return { url: '/voice/' + encodeURIComponent(v.sample) }; throw new Error('这个音色还在审核，好了才能试听'); }
    if (!config.apiKey) { if (v.sample) return { url: '/voice/' + encodeURIComponent(v.sample), note: '模拟模式：播放的是你上传的原声' }; throw new Error('模拟模式下不能试听，填写 Key 后可用'); }
    const text = String(body.text || '养鸡的朋友注意了，这几天降温，有三件事今天就要做。').slice(0, 200);
    const f = `prev_${v.id.replace(/[^\w]/g, '_')}_${Buffer.from(text).toString('base64url').slice(0, 24)}.wav`, abs = path.join(VOICE_DIR, f);
    if (!fs.existsSync(abs)) await synth(config, v, text, abs);
    return { url: '/voice/' + encodeURIComponent(f) };
  },
  // ---------- 数字人形象 ----------
  // ---------- 数字人资产库 ----------
  // ---------- 素材分类：企业自己加、改名、删 ----------
  'POST /api/cats': async body => {
    const name = s => String(s || '').trim().slice(0, 12);
    const act = body.action, c = CATS.find(x => x.id === body.cat);
    if (act === 'addCat') { const n = name(body.name); if (!n) throw new Error('写一个分类名'); if (CATS.some(x => x.name === n)) throw new Error('已经有这个分类了'); CATS.push({ id: newId('k'), name: n, subs: [] }); }
    else if (!c) throw new Error('分类不存在');
    else if (act === 'renameCat') { const n = name(body.name); if (!n) throw new Error('写一个分类名'); if (CATS.some(x => x !== c && x.name === n)) throw new Error('已经有这个分类了'); c.name = n; }
    else if (act === 'delCat') {
      if (LOCKED_CATS.includes(c.id)) throw new Error('「产品」分类出片要用，不能删，可以改名');
      const n = materials.filter(m => m.cat === c.id).length;
      materials.forEach(m => { if (m.cat === c.id) { m.cat = ''; m.sub = ''; } }); save('materials', materials);
      CATS.splice(CATS.indexOf(c), 1); save('cats', CATS); return { cats: CATS, moved: n };
    }
    else if (act === 'addSub') { const n = name(body.name); if (!n) throw new Error('写一个小类名'); if (c.subs.includes(n)) throw new Error('已经有这个小类了'); c.subs.push(n); }
    else if (act === 'renameSub') { const o = String(body.sub || ''), n = name(body.name); if (!c.subs.includes(o) || !n) throw new Error('小类不对'); if (c.subs.includes(n)) throw new Error('已经有这个小类了'); c.subs[c.subs.indexOf(o)] = n; materials.forEach(m => { if (m.cat === c.id && m.sub === o) m.sub = n; }); save('materials', materials); }
    else if (act === 'delSub') { const o = String(body.sub || ''); c.subs = c.subs.filter(x => x !== o); materials.forEach(m => { if (m.cat === c.id && m.sub === o) m.sub = ''; }); save('materials', materials); }
    else if (act === 'reset') setCats(DEFAULT_CATS);
    else throw new Error('操作不对');
    save('cats', CATS); return { cats: CATS };
  },
  // ---------- 背景音乐库 ----------
  'POST /api/music/update': async body => { const m = music.find(x => x.id === body.id); if (!m) throw new Error('音乐不存在'); if (body.name !== undefined) m.name = String(body.name).trim().slice(0, 30) || m.name; if (body.mood !== undefined) m.mood = String(body.mood).slice(0, 10); if (body.status) m.status = body.status === 'off' ? 'off' : 'ok'; save('music', music); return m; },
  'DELETE /api/music': async (body, q) => { const m = music.find(x => x.id === q.get('id')); if (m) { fs.rmSync(path.join(MUSIC_DIR, m.file), { force: true }); music = music.filter(x => x !== m); save('music', music); } return { ok: true }; },
  // ---------- 发布排期 ----------
  'POST /api/schedule': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    if (body.clear) { j.schedule = null; save('jobs', jobs); return j; }
    const at = new Date(body.at).getTime(); if (!Number.isFinite(at)) throw new Error('时间不对');
    j.schedule = { ...(j.schedule || {}), at, account: body.account || j.account || null, title: String(body.title ?? j.schedule?.title ?? '').slice(0, 60), topics: String(body.topics ?? j.schedule?.topics ?? '').slice(0, 200) };
    if (body.account) j.account = body.account;
    save('jobs', jobs); return j;
  },
  // 一键排期：把一批没排的成片按账号排到之后几天，每个账号每天几条、几个时间点
  'POST /api/schedule/auto': async body => {
    const ids = new Set(body.ids || []), times = (body.times || ['12:00', '18:30']).filter(t => /^\d{1,2}:\d{2}$/.test(t)), perDay = Math.max(1, Math.min(times.length, Number(body.perDay) || times.length));
    const list = jobs.filter(j => ids.has(j.id) && j.status === 'done' && !j.publish);
    if (!list.length) throw new Error('没有可以排期的成片（要已经合成好、还没发布的）');
    const start = new Date(body.from || Date.now()); start.setHours(0, 0, 0, 0);
    const taken = new Set(jobs.filter(j => j.schedule && !j.publish).map(j => `${j.schedule.account || j.account}|${new Date(j.schedule.at).toDateString()}|${new Date(j.schedule.at).getHours()}:${new Date(j.schedule.at).getMinutes()}`));
    let n = 0;
    for (const j of list) {
      const acc = j.account || body.account || accounts[0]?.id || null;
      for (let d = 0; d < 60; d++) {
        const day = new Date(start.getTime() + d * 86400000);
        const slots = times.slice(0, perDay).map(t => { const [h, m] = t.split(':').map(Number); const x = new Date(day); x.setHours(h, m, 0, 0); return x; }).filter(x => x.getTime() > Date.now() + 10 * 60000);
        const free = slots.find(x => !taken.has(`${acc}|${x.toDateString()}|${x.getHours()}:${x.getMinutes()}`));
        if (free) { taken.add(`${acc}|${free.toDateString()}|${free.getHours()}:${free.getMinutes()}`); j.schedule = { ...(j.schedule || {}), at: free.getTime(), account: acc }; j.account = acc; n++; break; }
      }
    }
    save('jobs', jobs); return { n };
  },
  // 发布用的标题和话题：AI 按文案写（没 Key 时按产品和动物拼一个）
  'POST /api/publish/meta': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    const product = productById(j.productId), acc = accounts.find(a => a.id === (j.schedule?.account || j.account));
    const animals = animalsOfText(j.script, product);
    let title = '', tags = [];
    if (config.apiKey) {
      try {
        const out = await ai.chat(config, [{ role: 'system', content: '你是兽药企业的短视频运营。按口播文案写发布用的标题和话题。标题 15–25 个字，口语、有吸引力，不夸大疗效、不用「最」「第一」「根治」「100%」这类词，不承诺效果。话题 4–6 个，和养殖、动物、问题相关，不带 # 号。只输出 JSON：{"title":"...","topics":["..."]}' },
          { role: 'user', content: `平台：${acc ? PLATS[acc.plat] : '抖音'}\n视频类型：${{ kepu: '科普', yinliu: '引流', daihuo: '带货' }[j.nature] || ''}\n产品：${product?.name || ''}\n文案：${j.script.slice(0, 800)}` }], { temperature: 0.8 });
        const r = ai.parseJson(out); title = String(r.title || '').slice(0, 40); tags = (r.topics || []).map(t => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, 6);
      } catch (e) { console.error('publish meta', e.message); }
    }
    if (!title) { const first = (j.script || '').match(/^[^。！？!?]*/)?.[0] || ''; title = (j.title && !/_\d+$/.test(j.title) && j.title !== first.slice(0, 14) ? j.title : first).slice(0, 26); }
    if (!tags.length) tags = [...animals.map(a => `养${a}技术`), ...animals.map(a => `${a}场管理`), '养殖技术', '养殖', j.nature === 'daihuo' ? '兽药' : '养殖知识'].slice(0, 5);
    const topicsStr = tags.map(t => '#' + t).join(' ');
    j.schedule = { ...(j.schedule || {}), title, topics: topicsStr }; save('jobs', jobs);
    return { title, topics: topicsStr };
  },
  // ---------- 选题库 ----------
  'POST /api/topics': async body => {
    const t = body.id ? topics.find(x => x.id === body.id) : null;
    const f = { title: String(body.title || '').trim().slice(0, 60), angle: String(body.angle || '').trim().slice(0, 300), refText: String(body.refText || '').slice(0, 3000), animal: String(body.animal || '').slice(0, 10), nature: ['kepu', 'yinliu', 'daihuo'].includes(body.nature) ? body.nature : 'kepu', season: String(body.season || '').slice(0, 10), source: String(body.source || '自己想的').slice(0, 20), productId: productById(body.productId) ? body.productId : null };
    if (!f.title) throw new Error('写一下选题是什么');
    if (t) Object.assign(t, f); else topics.unshift({ id: newId('t'), ...f, status: 'todo', used: 0, createdAt: Date.now() });
    save('topics', topics); return t || topics[0];
  },
  'POST /api/topics/status': async body => { const t = topics.find(x => x.id === body.id); if (!t) throw new Error('选题不存在'); if (body.status) t.status = body.status === 'done' ? 'done' : 'todo'; if (body.used) { t.used = (t.used || 0) + 1; t.lastUsed = Date.now(); } save('topics', topics); return t; },
  'DELETE /api/topics': async (body, q) => { topics = topics.filter(x => x.id !== q.get('id')); save('topics', topics); return { ok: true }; },
  // AI 想选题：按产品、季节、动物，避开选题库和文案库里已有的
  'POST /api/topics/suggest': async body => {
    const product = productById(body.productId), month = new Date().getMonth() + 1;
    const nature = ['kepu', 'yinliu', 'daihuo'].includes(body.nature) ? body.nature : 'kepu';
    const n = Math.min(10, Math.max(1, Math.round(Number(body.count) || 5)));
    if (nature === 'daihuo' && !product) throw new Error('带货选题要围绕具体产品，先在「围绕哪个产品」里选一个');
    const season = month <= 2 || month === 12 ? '冬季' : month <= 5 ? '春季' : month <= 8 ? '夏季' : '秋季';
    const have = topics.map(t => t.title).slice(0, 60);
    // 不同目的，切入方向不一样
    const HOW = {
      kepu: '科普选题：讲清一个养殖户真实会遇到的问题——为什么会这样、怎么判断、怎么做。重在实用和专业感，让人觉得有收获、愿意关注。不推产品、不提药名。',
      yinliu: '引流选题：先抓住注意力——反常识的说法、扎心的损失、常见的误区、能引起争论或共鸣的话题，让人想停下来看、想评论、想私信问。只抛问题或留悬念，不直接卖货。',
      daihuo: '带货选题：从养殖户遇到的具体场景和麻烦切入（什么季节、什么症状、什么损失），自然过渡到这个产品怎么用来解决，适合挂小黄车。不夸大疗效、不承诺治愈，用法用量以说明书为准。'
    };
    let list = [];
    if (config.apiKey) {
      try {
        const out = await ai.chat(config, [{ role: 'system', content: `你是兽药企业的短视频策划，给养殖户做短视频选题，贴近当季养殖实际问题，接地气。${HOW[nature]}不以兽医专家身份推荐。只输出 JSON 数组：[{"title":"选题（15字内）","angle":"怎么讲（一句话）","animal":"鸡/鸭/猪/牛/羊"}]，正好 ${n} 个，彼此角度不要重复。` },
          { role: 'user', content: `现在是${season}（${month}月）。产品：${product ? `${product.name}，适用：${product.animals || ''}，功能：${(product.claims || product.function || '').toString().slice(0, 200)}` : '不限'}。${body.hint ? '方向：' + String(body.hint).slice(0, 100) : ''}\n已经有的选题（别重复）：${have.join('；')}` }], { temperature: 0.9 });
        list = ai.parseJson(out);
      } catch (e) { console.error('topics suggest', e.message); }
    }
    if (!Array.isArray(list) || !list.length) {
      const a = animalsOfText('', product)[0] || '猪', pn = product?.short || product?.name || '';
      list = ({
        kepu: [[`${season}${a}场最容易忽视的3件事`, '列三个常见疏忽，各说怎么做'], [`${a}不爱吃料，先查这几样`, '从饮水、温度、料槽讲起'], [`换季${a}群应激怎么减少`, '讲换季管理要点'], [`${a}场饮水怎么管`, '水线、水温、清洁'], [`${season}${a}舍通风和保温怎么兼顾`, '先说错误做法再讲对的']],
        yinliu: [[`新手养${a}常犯的错`, '反常识开头'], [`老养殖户的${season}经验`, '讲故事'], [`这个习惯一年亏好几千`, '算一笔损失账'], [`${a}场里最贵的不是饲料`, '抛问题留悬念'], [`你家${a}是不是也这样`, '说中常见症状引评论']],
        daihuo: [[`${season}${a}群应激，${pn}怎么用`, '场景切入，讲清用法用量'], [`${a}采食下降时试试${pn}`, '先讲症状再讲产品'], [`${pn}混饮的正确比例`, '讲用法用量和休药期'], [`用了${pn}之后注意这几点`, '使用注意事项'], [`为什么老养殖户备着${pn}`, '讲使用场景']]
      })[nature].map(([title, angle]) => ({ title, angle, animal: a }));
    }
    return { list: list.slice(0, n).map(x => ({ title: String(x.title || '').slice(0, 40), angle: String(x.angle || '').slice(0, 120), nature, animal: String(x.animal || '').slice(0, 6) })), season };
  },
  // ---------- 试用反馈：员工点右下角「反馈」写的意见，连同当时在哪个页面、最近的报错一起存下来 ----------
  'POST /api/feedback': async body => {
    const text = String(body.text || '').trim().slice(0, 2000);
    if (!text) throw new Error('先写一下遇到了什么问题');
    const fb = load('feedback', []);
    const item = { id: newId('f'), at: Date.now(), text, page: String(body.page || '').slice(0, 40), version: VERSION, errors: (body.errors || []).slice(-5) };
    fb.push(item); save('feedback', fb);
    const line = `【${new Date(item.at).toLocaleString('zh-CN')}】页面：${item.page}  版本：${VERSION}\n${text}\n${item.errors.map(e => `  · 报错（${e.at}）：${String(e.msg).slice(0, 300)}`).join('\n')}\n\n`;
    fs.appendFileSync(path.join(DATA, '试用反馈.txt'), line);
    return { ok: true, n: fb.length };
  },
  // 没有照片也没有视频：写几句描述，AI 直接生成底片视频，用它建形象（虚拟人，不对应真人）。第一段底片做好后取一帧当形象照
  'POST /api/presenters/polish': async body => scene.polishNewPresenter(config, { text: body.text, gender: body.gender, duration: body.duration }),
  'POST /api/presenters/genclip': async body => {
    const desc = String(body.prompt || '').trim().replace(/[「」"“”]/g, '').slice(0, 600);
    if (desc.length < 6) throw new Error('先写几句想要什么样的人、在哪儿，或者点「AI 润色描述」');
    const count = Math.min(3, Math.max(1, Number(body.count) || 1)), sec = Math.min(15, Math.max(5, Math.round(Number(body.duration) || 10)));
    const id = newId('pr');
    const pr = { id, name: uniqueName(String(body.name || '').trim().slice(0, 30) || 'AI 形象'), note: String(body.note || '').slice(0, 60), image: null, thumb: null, virtual: true, prompt: desc, consent: { at: Date.now(), text: 'AI 生成的虚拟形象，不对应真人' }, createdAt: Date.now() };
    const prompt = await buildH3Prompt(config, { zh: desc, mode: 't2v', kind: 'person' });
    presenters.push(pr);
    const made = [];
    for (let k = 0; k < count; k++) {
      const cid = newId('c'), c = { id: cid, presenterId: id, file: `c_${cid}.mp4`, name: '形象底片' + (count > 1 ? ' ' + (k + 1) : ''), scene: '', pose: '', action: '讲解', shotSize: '', productId: null,
        uses: ['开头', '痛点', '知识点', '结尾'], source: 'AI 生成', status: 'generating', createdAt: Date.now() + k, duration: sec, prompt, promptZh: desc, cost: 0, t2v: true };
      try { const r = await scene.submitT2V(config, { prompt, duration: sec }); Object.assign(c, { taskId: r.taskId, submittedAt: Date.now() }); if (!r.mock) c.cost = sec * config.prices.h3PerSec; }
      catch (e) { Object.assign(c, { status: 'failed', error: e.message }); }
      clips.push(c); made.push(c);
    }
    save('presenters', presenters); save('clips', clips); pollClips();
    if (made.every(c => c.status === 'failed')) throw new Error(made[0].error);
    return { presenter: pr, clips: made };
  },
  // 换形象照：从这个形象的任意一段底片里选一帧（选中的帧带字幕时也照样用，员工自己判断）
  'POST /api/presenters/photo': async body => {
    const pr = presenterById(body.id); if (!pr) throw new Error('形象不存在');
    const c = clips.find(x => x.id === body.clipId && x.presenterId === pr.id && fs.existsSync(path.join(AVATAR_DIR, x.file || '')));
    if (!c) throw new Error('这段底片找不到了');
    const img = `${pr.id}_${Date.now().toString(36)}.jpg`, thumb = img.replace('.jpg', '_thumb.jpg');
    await tcheck.photoFromClip(config, path.join(AVATAR_DIR, c.file), Number(body.at) || 0.3, path.join(AVATAR_DIR, img), body.eraseBand && c.textCheck?.band ? c.textCheck.band : null);
    await run(config.ffmpeg, ['-y', '-i', path.join(AVATAR_DIR, img), '-vf', 'scale=240:-2', path.join(AVATAR_DIR, thumb)]);
    for (const f of [pr.image, pr.thumb]) if (f && f.startsWith(pr.id + '_')) fs.rmSync(path.join(AVATAR_DIR, f), { force: true });
    Object.assign(pr, { image: img, thumb, photoFrom: { clipId: c.id, t: Number(body.at) || 0.3, manual: true } }); save('presenters', presenters);
    return pr;
  },
  // 手动查一段底片有没有字幕（以前生成的、上传的都能查）
  'POST /api/clips/textcheck': async body => {
    const c = clips.find(x => x.id === body.id); if (!c || !fs.existsSync(path.join(AVATAR_DIR, c.file || ''))) throw new Error('这段底片找不到了');
    if (!config.apiKey) throw new Error('要先填阿里百炼 Key，才能用看图模型查字幕');
    const dir = path.join(AVATAR_DIR, '_qc_' + c.id);
    try { const res = await tcheck.inspect(config, await tcheck.grab(config, path.join(AVATAR_DIR, c.file), dir, 8)); c.textCheck = { hasText: res.frames.some(f => f.text), frames: res.frames.filter(f => f.text).length, of: res.frames.length, band: res.band, at: Date.now() }; }
    finally { fs.rmSync(dir, { recursive: true, force: true }); }
    save('clips', clips); return c;
  },
  'POST /api/clips/polish': async body => scene.polishAvatar(config, { text: body.text, scene: body.scene, pose: body.pose, action: body.action, shot: body.shotSize, duration: body.duration }),
  'POST /api/clips/gen': async body => {
    const pr = presenterById(body.presenterId); if (!pr) throw new Error('先选数字人形象');
    if (!pr.image) throw new Error('这个形象的第一段底片还没生成好，好了以后再生成更多底片');
    const scene_ = String(body.scene || '').trim() || '养殖场', pose = String(body.pose || '站着'), action = String(body.action || '讲解'), shot = String(body.shotSize || '半身');
    const prod = action === '手拿产品' ? productById(body.productId) : null;
    if (action === '手拿产品' && !prod) throw new Error('手拿产品要先选是哪个产品');
    const prodImg = prod ? materials.find(m => m.status !== 'off' && m.cat === 'product' && m.productId === prod.id && m.type === 'image') : null;
    if (prod && !prodImg) throw new Error(`「${prod.short || prod.name}」还没有产品图。先在素材库「图片」里传一张真实产品照片，分类选产品，生成的包装才不会走样`);
    const count = Math.min(4, Math.max(1, Number(body.count) || 1)), sec = Math.min(15, Math.max(5, Math.round(Number(body.duration) || 10)));
    // 写成「分镜脚本」的样子，并明确「没有台词」：H3 会把提示词里像句子的话当台词念出来，还在画面上配字幕
    const extra = String(body.extra || '').trim().replace(/[「」"“”]/g, '');
    const desc = String(body.desc || '').trim().replace(/[「」"“”]/g, '').slice(0, 600);
    // 界面上一直是中文描述；提交给 H3 时转成官方格式的英文（只写想看到的、不写「不要」、没有引号）
    const zh = desc || `地点：${scene_}。${shot}，${pose}，${action === '手拿产品' ? '双手拿着产品放在胸前' : action === '讲解' ? '手自然放在身前' : action}。${extra}`;
    const prompt = await buildH3Prompt(config, { zh, mode: 'ref', kind: 'person', product: !!prod });
    const made = [];
    for (let k = 0; k < count; k++) {
      const id = newId('c'), c = { id, presenterId: pr.id, file: `c_${id}.mp4`, name: desc ? `${scene_}·自定义` : `${scene_}·${pose}·${action}`, scene: scene_, pose, action, shotSize: shot, productId: prod?.id || null,
        uses: action === '手拿产品' ? ['产品', '用法'] : ['开头', '痛点', '知识点', '结尾'], source: 'AI 生成', status: 'generating', createdAt: Date.now() + k, duration: sec, prompt, promptZh: zh, cost: 0 };
      try {
        const r = await scene.submitVideoRefs(config, { imageFiles: [path.join(AVATAR_DIR, pr.image), prodImg && path.join(MEDIA, prodImg.file)].filter(Boolean), prompt, duration: sec });
        Object.assign(c, { taskId: r.taskId, submittedAt: Date.now() });
        if (!r.mock) c.cost = sec * config.prices.h3PerSec;
      } catch (e) { Object.assign(c, { status: 'failed', error: e.message }); }
      clips.push(c); made.push(c);
    }
    save('clips', clips); pollClips(); return { clips: made };
  },
  'POST /api/clips/update': async body => {
    const c = clips.find(x => x.id === body.id); if (!c) throw new Error('底片不存在');
    const f = body.fields || {};
    for (const k of ['name', 'scene', 'pose', 'action', 'shotSize', 'note']) if (f[k] !== undefined) c[k] = String(f[k]).trim().slice(0, 40);
    if (f.uses !== undefined) c.uses = (f.uses || []).filter(x => ROLES.some(r => r.name === x));
    if (f.productId !== undefined) c.productId = productById(f.productId) ? f.productId : null;
    if (f.status !== undefined) { if (!['ok', 'off', 'review'].includes(f.status)) throw new Error('状态不对'); if (['generating', 'failed'].includes(c.status)) throw new Error('这段底片还没生成好'); c.status = f.status; if (f.status === 'ok') c.approvedAt = Date.now(); }
    save('clips', clips); return c;
  },
  'DELETE /api/clips': async (body, q) => { const c = clips.find(x => x.id === q.get('id')); if (c) { for (const f of [c.file, c.thumb]) if (f) fs.rmSync(path.join(AVATAR_DIR, f), { force: true }); clips = clips.filter(x => x !== c); save('clips', clips); } return { ok: true }; },
  'POST /api/presenters/update': async body => { const p = presenterById(body.id); if (!p) throw new Error('形象不存在'); for (const k of ['name', 'note']) if (body[k] !== undefined) p[k] = String(body[k]).trim(); if (body.voice !== undefined) p.voice = body.voice ? normId(body.voice) : ''; save('presenters', presenters); return p; },
  'DELETE /api/presenters': async (body, q) => { const p = presenterById(q.get('id')); if (p) { for (const f of [p.image, p.thumb]) { try { fs.unlinkSync(path.join(AVATAR_DIR, f)); } catch {} } } presenters = presenters.filter(x => x !== p); save('presenters', presenters); clips.filter(c => c.presenterId === p?.id).forEach(c => { for (const f of [c.file, c.thumb]) if (f) fs.rmSync(path.join(AVATAR_DIR, f), { force: true }); }); clips = clips.filter(c => c.presenterId !== p?.id); save('clips', clips); return { ok: true }; },
  // ---------- 发布登记、数据回流 ----------
  'POST /api/publish': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    j.publish = body.clear ? null : { account: body.account || j.account, link: String(body.link || '').trim(), itemId: String(body.itemId || '').trim(), at: body.at ? new Date(body.at).getTime() : Date.now() };
    if (body.account) j.account = body.account;
    save('jobs', jobs); return j;
  },
  'POST /api/metrics': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    const m = {}; for (const f of review.FIELDS) if (!['title', 'itemId', 'link', 'publishedAt'].includes(f.key) && body.metrics?.[f.key] !== undefined && body.metrics[f.key] !== '') m[f.key] = Number(body.metrics[f.key]);
    if (!Number.isFinite(m.plays)) throw new Error('至少要填播放量');
    j.metrics = { ...m, updatedAt: Date.now(), source: 'manual' }; save('jobs', jobs); return j;
  },
  'POST /api/data/match': async body => {
    const imp = IMPORTS.get(body.token); if (!imp) throw new Error('数据表已过期，请重新导入');
    const rows = imp.rows.slice(1).map(r => review.rowToMetrics(r, body.map || {}));
    const matches = review.matchRows(rows, jobs, body.accountId || null);
    return { rows: rows.map((r, i) => ({ ...r, match: matches[i] })) };
  },
  'POST /api/data/apply': async body => {
    const imp = IMPORTS.get(body.token); if (!imp) throw new Error('数据表已过期，请重新导入');
    let n = 0;
    for (const a of body.assign || []) {
      const j = jobs.find(x => x.id === a.jobId); if (!j) continue;
      const m = review.rowToMetrics(imp.rows[a.row + 1], body.map || {});
      if (!Number.isFinite(m.plays)) continue;
      const { title, itemId, link, publishedAt, ...metrics } = m;
      j.metricsHistory = [...(j.metricsHistory || []), ...(j.metrics ? [j.metrics] : [])].slice(-10);
      j.metrics = { ...metrics, updatedAt: Date.now(), source: 'import', file: imp.name };
      if (!j.publish) j.publish = { account: body.accountId || j.account, link: link || '', itemId: itemId || '', at: Date.parse(String(publishedAt).replace(/[年月]/g, '-').replace('日', '')) || j.createdAt };
      n++;
    }
    save('jobs', jobs); return { updated: n };
  },
  'GET /api/review': async (body, q) => {
    const nature = q.get('nature') || 'all';
    const list = jobs.filter(j => j.status === 'done' && j.metrics && (nature === 'all' || j.nature === nature))
      .map(j => ({ id: j.id, title: j.title, head: j.paragraphs?.[0]?.text || j.script.slice(0, 30), nature: j.nature, account: j.account, output: j.output, script: j.script, duration: j.duration, metrics: j.metrics, features: review.featuresOf(j, { materials, accounts, voiceName }) }));
    const avail = Object.keys(review.METRICS).filter(k => list.filter(v => { const x = review.METRICS[k].get(v.metrics); return x !== null && x !== undefined && Number.isFinite(x); }).length >= Math.min(3, list.length || 1));
    const metric = avail.includes(q.get('metric')) ? q.get('metric') : (avail.includes('finish') ? 'finish' : avail[0] || 'plays');
    const M = review.METRICS[metric];
    const ranked = list.filter(v => Number.isFinite(M.get(v.metrics))).sort((a, b) => M.get(b.metrics) - M.get(a.metrics));
    const stats = list.length ? review.groupStats(list, metric) : [];
    const avg = arr => arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : null;
    return { metric, metrics: avail.map(k => ({ key: k, name: review.METRICS[k].name })), count: list.length,
      kpis: { plays: list.reduce((a, v) => a + (v.metrics.plays || 0), 0), avg: avg(ranked.map(v => M.get(v.metrics))), finish: avg(list.map(v => v.metrics.finish).filter(Number.isFinite)) },
      top: ranked.slice(0, 5).map(v => ({ ...v, value: M.get(v.metrics) })), bottom: ranked.slice(Math.max(5, ranked.length - 5)).reverse().map(v => ({ ...v, value: M.get(v.metrics) })), // 视频少于 10 条时，最差的不和最好的重复
      stats: stats.map(f => ({ ...f, groups: f.groups.map(g => ({ ...g, ids: g.ids.slice(0, 5) })) })), suggest: review.suggest(stats),
      pending: jobs.filter(j => j.status === 'done' && !j.metrics).map(j => ({ id: j.id, title: j.title, account: j.account, publish: j.publish, finishedAt: j.finishedAt, output: j.output })) };
  },
  'POST /api/review': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('视频不存在');
    j.review = body.result === 'returned' ? 'returned' : 'passed'; j.reviewNote = String(body.note || ''); j.reviewedAt = Date.now();
    save('jobs', jobs); return j;
  },
  'POST /api/rewrite': async body => ({ text: await ai.rewrite(config, { ...body, product: productById(body.productId) }), mock: !config.apiKey }),
  'GET /api/jianying/status': async () => ({ draftRoot: jy.findDraftRoot(config), defaults: jy.defaultDraftRoots(), exportDirs: jy.exportDirs(config) }),
  'POST /api/jianying/export': async body => {
    const job = jobs.find(j => j.id === body.id); if (!job || job.status !== 'done') throw new Error('这条视频还没合成好');
    const root = jy.findDraftRoot(config);
    if (!root) throw new Error('这台电脑上没找到剪映的草稿文件夹。先安装并打开一次剪映专业版；如果在剪映里改过草稿位置，到「系统设置 → 剪映」里填一下');
    const mu = music.find(m => m.id === job.pack?.musicId);
    const r = await jy.exportDraft(config, job, { root, product: productById(job.productId), musicFile: mu ? path.join(MUSIC_DIR, mu.file) : null });
    job.jy = { draft: r.name, path: r.path, status: 'editing', at: Date.now() }; save('jobs', jobs);
    if (r.reused) return { ...r, tip: '这条已经有剪映草稿了，打开剪映接着改「' + r.name + '」就行' };
    return { ...r, tip: '打开剪映专业版，在首页草稿里找「' + r.name + '」。改好后直接导出，文件名别改，系统会自动收回来' };
  },
  'POST /api/jianying/cancel': async body => { const job = jobs.find(j => j.id === body.id); if (job?.jy) { job.jy.status = 'cancelled'; save('jobs', jobs); } return { ok: true }; },
  'POST /api/jianying/revert': async body => {
    const job = jobs.find(j => j.id === body.id); if (!job?.originalOutput) throw new Error('这条没有剪映版');
    if (job.output !== job.originalOutput) fs.rmSync(path.join(OUTPUTS, job.output), { force: true });
    job.output = job.originalOutput; delete job.originalOutput; job.duration = Math.round((await (await import('./lib/ff.js')).duration(config, path.join(OUTPUTS, job.output))) * 10) / 10;
    job.jy = { ...(job.jy || {}), status: 'reverted' };
    if (job.cover) { try { job.cover = await makeCover(config, job, { at: job.pack?.coverAt, lines: job.pack?.coverLines }); job.coverV = Date.now(); } catch {} }
    save('jobs', jobs); return { ok: true };
  },
  'POST /api/jianying/scan': async () => ({ n: await scanJianying() }),
  'POST /api/check/ai': async body => ai.reviewCompliance(config, { text: String(body.text || '').slice(0, 3000), product: productById(body.productId), nature: body.nature }),
  'POST /api/flower/suggest': async body => ({ words: suggestFlower(String(body.text || ''), productById(body.productId)), styles: Object.entries(FLOWER_STYLES).map(([k, v]) => ({ id: k, name: v.name })) }),
  // 花字预览：按成片里一样的规则切字幕行、标花字。words 不传时用推荐词
  'POST /api/flower/preview': async body => {
    const texts = (body.texts || []).map(t => String(t || '')).filter(Boolean);
    const words = Array.isArray(body.words) ? body.words.map(w => String(w || '').trim()).filter(Boolean) : suggestFlower(texts.join(''), productById(body.productId));
    return { words, lines: texts.flatMap(t => subtitleChunks(t)).map(t => ({ t, m: flowerMarks(t, words, { manual: true, all: true }) })) };
  },
  'POST /api/cover': async body => {
    const job = jobs.find(j => j.id === body.id); if (!job || job.status !== 'done') throw new Error('这条视频还没合成好');
    const lines = Array.isArray(body.lines) ? body.lines.slice(0, 2).map(x => String(x || '')) : undefined;
    job.cover = await makeCover(config, job, { at: body.at, lines });
    job.coverV = Date.now(); job.pack = { ...(job.pack || {}), cover: true, coverAt: +body.at || 0, ...(lines ? { coverLines: lines } : {}) };
    save('jobs', jobs); return { cover: job.cover, coverV: job.coverV };
  },
  'POST /api/cover/lines': async body => {
    // 有文案时按句读取前两个短句当封面两行（不在词中间断开）；没有就按标题切
    const cl = String(body.text || '').split(/[，。！？、,.!?；;：:\n]/).map(x => x.trim()).filter(x => x.length >= 2);
    if (cl.length) return { lines: [cl[0].slice(0, 12), (cl[1] || '').slice(0, 12)] };
    return { lines: coverLines(body.title) };
  },
  'POST /api/check': async body => {
    const items = check(String(body.text || ''), productById(body.productId), body.nature);
    const st = body.paragraphs ? plan.simText(body.paragraphs) : String(body.text || '');
    const best = plan.mostSimilar(st, libraryPool());
    // 跨账号：同一句话（10 个字以上）两周内在别的账号的视频里说过，提醒换个说法
    const acc = body.account || null, sents = String(body.text || '').split(/[。！？!?\n]/).map(x => x.replace(/\s/g, '')).filter(x => x.length >= 10);
    const recent = jobs.filter(j => j.status !== 'failed' && j.account && j.account !== acc && Date.now() - j.createdAt < 14 * 86400000);
    const dup = [];
    for (const t of sents) { const j = recent.find(r => (r.script || '').replace(/\s/g, '').includes(t)); if (j && dup.length < 3) dup.push(`「${t.slice(0, 16)}…」${Math.max(1, Math.round((Date.now() - j.createdAt) / 86400000))} 天前在「${accounts.find(a => a.id === j.account)?.name || '别的账号'}」说过`); }
    if (dup.length) items.push({ level: 'amber', title: '和别的账号重复', detail: dup.join('；') + '。同一句话在几个号上反复出现，容易被平台判成搬运，建议换个说法。' });
    return { items, sim: { v: best.v, with: best.item ? best.item.head.slice(0, 20) : '' } };
  },
  'POST /api/assign': async body => {
    // 纯数字人口播：画面全是数字人，不用配素材，按句子出镜头就行
    if (body.avatarMode === 'full') return { segments: plan.splitSentences((body.paragraphs || []).filter(p => String(p.text || '').trim())).map(s => ({ ...s, materialId: null })), note: '纯数字人口播：每句都是数字人出镜', ai: false, mock: !config.apiKey };
    const r = await planVideo(body.paragraphs || [], { product: productById(body.productId), nature: body.nature, account: body.account || null, usage: plan.usageFrom(jobs), seed: jobs.length, shots: body.shots });
    return { segments: r.segments, note: r.note, ai: r.ai, mock: !config.apiKey };
  },
  // 只给一个镜头重新挑素材（改了画面要求、拆开镜头之后用）。used：这条视频里其它镜头已经用了的素材
  'POST /api/pick': async body => {
    const product = productById(body.productId), sg = { ...(body.segment || {}) };
    const usage = plan.usageFrom(jobs), usable = plan.usableFor(product, materials);
    const used = new Set(body.used || []);
    const { w, list } = plan.rankFor(sg, { usable, usage, account: body.account || null, inVideo: Object.fromEntries([...used].map(id => [id, 1])), prev: null, salt: Date.now() % 97, map: config.map });
    const c = list.filter(x => !x.blocked && x.catScore > -20).slice(0, 8);
    let k = c.length ? 0 : -1, reason = '按分类、标签和可用方向匹配';
    if (useAI() && c.length) { const [p] = await director.pickShots(config, [sg], [c]); k = p.pick; reason = p.reason; }
    const ch = k >= 0 ? c[k] : list[0] || null;
    return { ...sg, roleKey: w.rk, materialId: ch ? ch.m.id : null, start: ch ? Math.round(ch.st * 10) / 10 : 0, want: { cat: w.first, sub: w.subs[0] || '' }, reason: k >= 0 ? reason : '', weak: k >= 0 ? plan.weakOf(ch, w) : (c.length ? 'AI 看了候选，觉得都对不上这句话' : plan.weakOf(ch, w)) };
  },
  'POST /api/render': async body => {
    const segs = (body.segments || []).filter(s => String(s.text || '').trim());
    if (!segs.length) throw new Error('没有要合成的文案');
    return createJob(body);
  },
  // 同一条视频换一种对口型方式再出一版，方便对比效果、用时和花费
  'POST /api/jobs/relip': async body => {
    const old = jobs.find(j => j.id === body.id); if (!old) throw new Error('这条视频已经不在了');
    if (!lipsync.ENGINES[body.engine]) throw new Error('没有这种对口型方式');
    if (!old.avatarMode || old.avatarMode === 'none') throw new Error('这条视频没有数字人出镜，不用对口型');
    const j = createJob({ ...old, title: `${old.title.replace(/（[^（）]*(最自然|标清|高清|改嘴型|照片生成|Retalk|LivePortrait|H3)[^（）]*）$/, '')}（${lipsync.ENGINES[body.engine].short}）`.slice(0, 40), lipEngine: body.engine, topicId: null, batchId: null, confirmedRisk: old.confirmedRisk });
    return j;
  },
  'POST /api/render/batch': async body => {
    const items = (body.items || []).filter(it => it.segments?.length);
    if (!items.length) throw new Error('没有勾选要合成的视频');
    const batchId = newId('b');
    const created = items.map((it, k) => createJob({ ...it, confirmedRisk: it.red?.length ? { at: Date.now(), items: it.red } : null, title: '', pack: Array.isArray(it.flowerWords) ? { ...(body.pack || {}), flowerWords: it.flowerWords } : body.pack, productId: body.productId, nature: body.nature, mode: body.mode, batchId }));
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
    let cands;
    if (!own && body.mode !== 'ref' && body.pref?.hook) {
      const nf = Math.round(count * 0.6);
      const others = ['提问', '提醒', '反常识', '场景代入', '列数字', '讲故事'].filter(h => h !== body.pref.hook);
      const [a, b] = await Promise.all([getVersions({ ...body, hooks: [body.pref.hook] }, { count: nf + 1, avoid, seed: jobs.length }), getVersions({ ...body, hooks: others }, { count: count - nf + extra, avoid, seed: jobs.length + 7 })]);
      cands = [...a.slice(0, nf), ...b];
    } else cands = await getVersions(body, { count: count + extra, avoid, seed: jobs.length + library.length });
    const want = own ? cands.length : count;
    const heads = new Set(pool.map(x => x.head));
    const scored = cands.map(c => ({ c, v: plan.mostSimilar(plan.simText(c.paragraphs), pool).v + (heads.has(c.paragraphs[0]?.text) ? 1 : 0) }));
    const chosen = [];
    if (own || body.pref?.hook) chosen.push(...cands.slice(0, own ? cands.length : count));
    else for (const x of scored.sort((a, b) => a.v - b.v)) {
      if (chosen.length >= count) break;
      const head = x.c.paragraphs[0]?.text || '';
      if (chosen.some(o => o.paragraphs[0]?.text === head)) continue;
      chosen.push(x.c);
    }
    while (chosen.length < want && scored.length) chosen.push(scored[chosen.length % scored.length].c);
    const usage = plan.usageFrom(jobs);
    // 数字人出镜：按设置分配；用数据建议时，6 成按建议，4 成继续换着试
    const pref = body.pref || null, follow = pref ? Math.round(chosen.length * 0.6) : 0;
    const avModes = body.avatarMode === 'rotate' ? ['none', 'mix', 'full'] : [['mix', 'full'].includes(body.avatarMode) ? body.avatarMode : 'none'];
    const batch = chosen.map((c, i) => {
      const f = i < follow;
      return { id: newId('i'), title: c.title, own: !!c.own, refSim: c.refSim, paragraphs: c.paragraphs, account: eligible[i % eligible.length].id,
        voice: f && pref.voice ? pref.voice : body.voices?.length ? body.voices[i % body.voices.length] : config.voice,
        avatarMode: f && pref.avatar ? ({ ends: 'mix' }[pref.avatar] || pref.avatar) : avModes[i % avModes.length], presenterId: body.presenterId || null, followsPref: f };
    });
    if (batch.some(it => it.avatarMode !== 'none') && !presenterById(body.presenterId)) throw new Error('选了数字人出镜，但还没有选数字人形象，先去「数字人资产库」里添加');
    // 用数字人的那几条，配音换成这个形象绑定的默认音色（形象和声音对得上）
    const prv = presenterById(body.presenterId)?.voice;
    if (prv) batch.forEach(it => { if (it.avatarMode !== 'none') it.voice = prv; });
    // 分两步：第一步只出文案（检查、相似度），人看过改过再第二步配画面
    const copyOnly = body.stage === 'copy';
    if (copyOnly) batch.forEach(it => { it.segments = []; it.shotSet = []; it.shotOverlap = { v: 0, with: '' }; });
    else await limitAll(batch, 4, (it, i) => planItem(it, { product, nature, usage, seed: i * 5 + jobs.length }));
    batch.forEach(it => finishItem(it, { product, nature, pool, batch }));
    if (config.apiKey) await limitAll(batch, 4, async it => { try { const r = await ai.reviewCompliance(config, { text: it.paragraphs.map(p => p.text).join(''), product, nature }); for (const x of r.items) (x.level === 'red' ? it.red : it.amber).push(`AI 审读：「${x.quote}」${x.problem}${x.suggest ? '（可改成：' + x.suggest + '）' : ''}`); } catch {} });
    const skipped = accs.filter(a => !eligible.includes(a)).map(a => `${PLATS[a.plat]} · ${a.name}`);
    if (copyOnly) { batch.forEach(it => { it.keep = !it.red.length && it.textSim.v < 0.6; }); return { items: batch, mock: !config.apiKey, skipped, gap: '', stage: 'copy' }; }
    overlapAll(batch);
    return { items: batch, mock: !config.apiKey, skipped, gap: gapNote(batch) };
  },
  // 第二步：给勾选的文案配画面
  'POST /api/batch/plan': async body => {
    const product = productById(body.productId), nature = body.nature || 'daihuo';
    const items = body.items || [], usage = plan.usageFrom(jobs), pool = libraryPool();
    const todo = items.filter(it => it.keep);
    if (!todo.length) throw new Error('先勾选要做的文案');
    await limitAll(todo, 4, (it, i) => planItem(it, { product, nature, usage, seed: i * 5 + jobs.length }));
    items.forEach(it => { if (!it.segments?.length) { it.segments = []; it.shotSet = []; } finishItem(it, { product, nature, pool, batch: items }); });
    overlapAll(items.filter(it => it.segments.length));
    return { items, gap: gapNote(todo) };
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
    if (body.copyOnly) { items[i].segments = []; items[i].shotSet = []; }
    else if (!body.keepShots) await planItem(items[i], { product, nature, usage, seed: Date.now() % 50 });
    else items[i].shotSet = plan.shotSetOf(items[i].segments, materials);
    const pool = libraryPool();
    items.forEach(it => { delete it.keep; finishItem(it, { product, nature, pool, batch: items }); });
    overlapAll(items.filter(it => it.segments?.length)); items.forEach(it => { it.shotOverlap = it.shotOverlap || { v: 0, with: '' }; if (it.keep === undefined) it.keep = !it.red.length && it.textSim.v < 0.6; });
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
  // 合成失败的重新来：已经配好的句子、生成好的数字人片段都会接着用，不重复花钱
  'POST /api/jobs/retry': async body => {
    const j = jobs.find(x => x.id === body.id); if (!j) throw new Error('这条成片不存在');
    if (j.status !== 'failed') throw new Error('只有合成失败的才能重新合成');
    if (j.avatar?.pieces) j.avatar.pieces.forEach(p => { if (p.status === 'failed') { p.status = 'new'; delete p.taskId; delete p.error; } });
    Object.assign(j, { status: 'queued', error: '', step: '排队中', progress: 0, retries: (j.retries || 0) + 1 });
    save('jobs', jobs); pump(); return j;
  },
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
      // 先传上来放进「待整理」，传完再成批打标签；企业的素材自己拍好剪好了，不用 AI 判断、也不自动切
      const m = { id, name, fileName: name, file, ...info, cuts: [], tags: [], cat: '', sub: '', animal: '', productId: null, source: url.searchParams.get('source') || '企业实拍', status: 'pending', createdAt: Date.now(), ai: null,
        desc: '', stage: '', shotSize: '', camera: '', time: '', season: '', people: '', uses: [], useNote: '', risks: [], riskNote: '', quality: '', license: '' };
      materials.push(m); save('materials', materials);
      return sendJson(res, 200, m);
    }
    // 音色复刻：上传或录一段 10–20 秒的声音
    if (req.method === 'PUT' && url.pathname === '/api/voices/clone') {
      const q = url.searchParams;
      if (q.get('consent') !== '1') return sendJson(res, 400, { error: '请先确认这段声音是本人，或已经拿到本人的书面授权' });
      const name = String(q.get('name') || '').trim() || '我的声音';
      const id = newId('v'), src = path.join(VOICE_DIR, id + '_src' + (path.extname(q.get('file') || '') || '.webm')), wav = path.join(VOICE_DIR, id + '.wav');
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(src); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try {
        await run(config.ffmpeg, ['-y', '-i', src, '-vn', '-ac', '1', '-ar', '24000', '-t', '20', '-c:a', 'pcm_s16le', wav]);
        const secs = await (await import('./lib/ff.js')).duration(config, wav);
        if (secs < 5) throw new Error(`录音只有 ${secs.toFixed(1)} 秒，至少要 10 秒左右`);
        let voiceId, mock = false;
        if (config.apiKey) voiceId = await cloneCreate(config, { wavFile: wav, prefix: 'v' + Date.now().toString(36).slice(-6), model: config.cloneModel || 'qwen-audio-3.1-tts-flash' });
        else { voiceId = 'mock-' + id; mock = true; }
        const v = { id: 'clone:' + voiceId, kind: 'clone', engine: 'speech', model: config.cloneModel || 'qwen-audio-3.1-tts-flash', voice: voiceId, name, gender: q.get('gender') || '', desc: String(q.get('desc') || ''), status: 'DEPLOYING', sample: path.basename(wav), secs: Math.round(secs), consent: { at: Date.now(), text: '已确认是本人声音或已获书面授权' }, mock, createdAt: Date.now() };
        voices.push(v); save('voices', voices);
        return sendJson(res, 200, v);
      } finally { try { fs.unlinkSync(src); } catch {} }
    }
    // 数字人形象：上传一张正面半身照
    if (req.method === 'PUT' && url.pathname === '/api/jianying/import') {
      const job = jobs.find(j => j.id === url.searchParams.get('id'));
      if (!job || job.status !== 'done') { req.resume(); return req.on('end', () => sendJson(res, 400, { error: '找不到这条成片' })); }
      const tmp = path.join(JOBS_DIR, `_jy_${Date.now()}.mp4`);
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(tmp); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try { await importFromJianying(job, tmp, { move: true }); return sendJson(res, 200, { ok: true, output: job.output }); }
      catch (e) { fs.rmSync(tmp, { force: true }); return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'PUT' && url.pathname === '/api/music') {
      const name = String(url.searchParams.get('name') || 'music.mp3'), ext = (path.extname(name) || '.mp3').toLowerCase();
      if (!['.mp3', '.m4a', '.wav', '.aac', '.flac', '.ogg'].includes(ext)) { req.resume(); return req.on('end', () => sendJson(res, 400, { error: '只能上传 mp3、m4a、wav 这类音频文件' })); }
      const id = newId('u'), file = `m_${id}${ext}`;
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(path.join(MUSIC_DIR, file)); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try {
        const dur = await (await import('./lib/ff.js')).duration(config, path.join(MUSIC_DIR, file));
        if (!(dur > 3)) throw new Error('这个音频太短或读不出来');
        const m = { id, file, name: name.replace(/\.[^.]+$/, '').slice(0, 30), mood: String(url.searchParams.get('mood') || ''), duration: Math.round(dur), status: 'ok', createdAt: Date.now() };
        music.push(m); save('music', music); return sendJson(res, 200, m);
      } catch (e) { fs.rmSync(path.join(MUSIC_DIR, file), { force: true }); return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'GET' && url.pathname.startsWith('/music/')) return sendFile(req, res, safeJoin(MUSIC_DIR, url.pathname.slice(7)) || '', false);
    if (req.method === 'PUT' && url.pathname === '/api/clips') {
      // 上传真人实拍底片：要确认视频里的人就是这个形象本人、并已授权
      const q = url.searchParams, pr = presenterById(q.get('presenterId'));
      const early = msg => { req.resume(); req.on('end', () => sendJson(res, 400, { error: msg })); }; // 先把上传的数据收完再回，浏览器才不会报「连接断开」
      if (!pr) return early('先选数字人形象');
      if (q.get('consent') !== '1') return early('请先确认视频里的人就是这个形象本人，并已书面授权');
      const id = newId('c'), ext = (path.extname(q.get('name') || '') || '.mp4').toLowerCase(), file = `c_${id}${ext}`;
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(path.join(AVATAR_DIR, file)); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try {
        const info = await probeClip(file);
        if (info.duration < 3) throw new Error('底片太短了，至少要 3 秒，建议 10–30 秒');
        if (Math.min(info.width, info.height) < 480) throw new Error('底片清晰度太低，短边至少 480 像素，建议 720p 以上');
        const c = { id, presenterId: pr.id, file, ...info, name: String(q.get('name') || '').replace(/\.[^.]+$/, '') || '实拍底片', scene: '', pose: '', action: '讲解', shotSize: '', uses: ['开头', '痛点', '知识点', '结尾'], productId: null,
          source: '真人实拍', status: 'ok', createdAt: Date.now(), consentAt: Date.now() }; // 自己拍的直接能用，AI 生成的才要审
        clips.push(c); save('clips', clips); return sendJson(res, 200, c);
      } catch (e) { fs.rmSync(path.join(AVATAR_DIR, file), { force: true }); return sendJson(res, 400, { error: e.message }); }
    }
    if (req.method === 'PUT' && url.pathname === '/api/presenters') {
      const q = url.searchParams;
      if (q.get('consent') !== '1') { req.resume(); return req.on('end', () => sendJson(res, 400, { error: '请先确认已拿到本人做数字人的书面授权' })); }
      const id = newId('pr'), src = path.join(AVATAR_DIR, id + '_src' + (path.extname(q.get('file') || '') || '.jpg')), img = `${id}.jpg`, thumb = `${id}_thumb.jpg`;
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(src); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      try {
        const dims = (await run(config.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', src])).trim().split('x').map(Number);
        if (!(dims[0] >= 400 && dims[1] >= 400)) throw new Error('照片或视频太小了，宽和高都要在 400 像素以上');
        // 直接传的是视频底片：取一帧当形象照（AI 生成更多底片时用它做参考），视频本身存成第一段底片
        const isVideo = /\.(mp4|mov|m4v|webm|avi|mkv)$/i.test(src) || /^video\//.test(String(q.get('type') || ''));
        let firstClip = null;
        if (isVideo) {
          const dur = await (await import('./lib/ff.js')).duration(config, src);
          if (dur < 3) throw new Error('底片太短了，至少要 3 秒，建议 10–30 秒');
          if (Math.min(dims[0], dims[1]) < 480) throw new Error('底片清晰度太低，短边至少 480 像素，建议 720p 以上');
          const frame = path.join(AVATAR_DIR, id + '_frame.jpg');
          await run(config.ffmpeg, ['-y', '-ss', Math.min(1, dur / 2).toFixed(2), '-i', src, '-frames:v', '1', '-q:v', '2', frame]);
          const cid = newId('c'), cfile = `c_${cid}${path.extname(src).toLowerCase()}`;
          fs.renameSync(src, path.join(AVATAR_DIR, cfile));
          const info = await probeClip(cfile);
          firstClip = { id: cid, presenterId: id, file: cfile, ...info, name: String(q.get('fname') || '').replace(/\.[^.]+$/, '') || '实拍底片', scene: '', pose: '', action: '讲解', shotSize: '', uses: ['开头', '痛点', '知识点', '结尾'], source: '真人实拍', status: 'ok', createdAt: Date.now(), consentAt: Date.now() };
          await run(config.ffmpeg, ['-y', '-i', frame, '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280', '-q:v', '2', path.join(AVATAR_DIR, img)]);
          fs.rmSync(frame, { force: true });
        } else
        // 统一成竖屏 720×1280，人物居中，生成的数字人视频也是竖屏
        await run(config.ffmpeg, ['-y', '-i', src, '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280', '-q:v', '2', path.join(AVATAR_DIR, img)]);
        await run(config.ffmpeg, ['-y', '-i', path.join(AVATAR_DIR, img), '-vf', 'scale=240:-2', path.join(AVATAR_DIR, thumb)]);
        const p = { id, name: uniqueName(String(q.get('name') || '').trim() || '数字人'), note: String(q.get('note') || ''), image: img, thumb, consent: { at: Date.now(), text: '已确认获得本人书面授权' }, createdAt: Date.now(), wasLandscape: dims[0] > dims[1] };
        presenters.push(p); save('presenters', presenters);
        if (firstClip) { clips.push(firstClip); save('clips', clips); }
        return sendJson(res, 200, p);
      } finally { try { fs.unlinkSync(src); } catch {} }
    }
    // AI 生成素材：上传一张图做首帧
    if (req.method === 'PUT' && url.pathname === '/api/gen/image') {
      const ext = (path.extname(url.searchParams.get('name') || '.jpg').toLowerCase().match(/\.(jpe?g|png|webp|bmp)$/) || ['.jpg'])[0];
      const file = `genimg_${Date.now()}${ext}`;
      await new Promise((resolve, reject) => { const w = fs.createWriteStream(path.join(MEDIA, file)); req.pipe(w); w.on('finish', resolve); w.on('error', reject); });
      const thumb = file.replace(/\.[^.]+$/, '_thumb.jpg');
      await run(config.ffmpeg, ['-y', '-i', path.join(MEDIA, file), '-vf', 'scale=360:-2', path.join(MEDIA, thumb)]);
      return sendJson(res, 200, { image: file, thumb });
    }
    // 导入平台数据表
    if (req.method === 'PUT' && url.pathname === '/api/data/import') {
      const chunks = []; for await (const c of req) chunks.push(c);
      const buf = Buffer.concat(chunks), name = url.searchParams.get('name') || 'data.csv';
      const rows = parseTable(buf, name);
      if (rows.length < 2) return sendJson(res, 400, { error: '表里没有数据行' });
      // 有的平台导出的表前面有几行说明，找第一行像表头的（包含「播放」）
      const h = Math.max(0, rows.findIndex(r => r.some(c => /播放|观看/.test(String(c)))));
      const table = rows.slice(h), token = newId('t');
      IMPORTS.set(token, { name, rows: table }); setTimeout(() => IMPORTS.delete(token), 3600000);
      return sendJson(res, 200, { token, header: table[0].map(String), rowCount: table.length - 1, sample: table.slice(1, 4), map: review.guessColumns(table[0]) });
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
    if (req.method === 'GET' && url.pathname === '/api/feedback/export') {
      const f = path.join(DATA, '试用反馈.txt');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('试用反馈.txt')}` });
      return res.end(fs.existsSync(f) ? fs.readFileSync(f) : '还没有反馈。');
    }
    if (req.method === 'GET' && url.pathname.startsWith('/media/')) return sendFile(req, res, safeJoin(MEDIA, url.pathname.slice(7)) || '', false);
    if (req.method === 'GET' && url.pathname.startsWith('/voice/')) return sendFile(req, res, safeJoin(VOICE_DIR, url.pathname.slice(7)) || '', false);
    if (req.method === 'GET' && url.pathname.startsWith('/avatar/')) return sendFile(req, res, safeJoin(AVATAR_DIR, url.pathname.slice(8)) || '', false);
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
  pump(); // 上次没做完的排队任务、等数字人的任务，接着做
  console.log(`\n  企业成片工作台 v${VERSION} 已启动：http://localhost:${PORT}\n  关闭这个窗口，工作台就会停止。\n`);
});
