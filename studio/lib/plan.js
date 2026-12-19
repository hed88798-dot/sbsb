// 去重与配画面：文案相似度、镜头重合度、按账号冷却挑素材
import { DEFAULT_MAP, roleKey, roleName, animalsOf, SUB_HINTS, CATS, BLOCK_RISKS } from './taxonomy.js';
const CAT_NAMES = new Proxy({}, { get: (t, k) => CATS.find(c => c.id === k)?.name }); // 分类可以改名，每次现查
export const COOL_DAYS = 7;          // 同一账号 7 天内用过的镜头尽量不再用
export const SHOT_BUCKET = 3;        // 同一段视频素材，每 3 秒算一个不同的镜头
export const CPS = 4.5;              // 口播语速：每秒约 4.5 个字

// ---------- 文案相似度（字的二元组 Jaccard，不算用法用量段，那段本来就该一样） ----------
function bigrams(s) {
  s = String(s).replace(/[\s，。！？、,.!?：:；;“”"‘’'（）()]/g, '');
  const set = new Set();
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
export function jaccard(A, B) {
  A = A instanceof Set ? A : new Set(A); B = B instanceof Set ? B : new Set(B);
  if (!A.size || !B.size) return 0;
  let n = 0; A.forEach(x => { if (B.has(x)) n++; });
  return n / (A.size + B.size - n);
}
export const simText = paragraphs => (Array.isArray(paragraphs) ? paragraphs : [{ text: paragraphs }])
  .filter(p => !/用法|用量|休药/.test(p.role || '')).map(p => p.text).join('');
export const textSim = (a, b) => jaccard(bigrams(a), bigrams(b));
export function mostSimilar(text, pool) {
  let best = { v: 0, item: null };
  for (const it of pool) { const v = textSim(text, it.simText); if (v > best.v) best = { v, item: it }; }
  return best;
}

// ---------- 拆句 ----------
export function splitSentences(paragraphs) {
  const segs = [];
  for (const p of paragraphs) {
    const parts = String(p.text).split(/(?<=[。！？!?；;])/).map(s => s.trim()).filter(s => s.replace(/[。！？!?；;\s]/g, '').length);
    for (const s of parts) {
      const last = segs[segs.length - 1];
      if (last && last.role === p.role && s.length < 8) last.text += s; else segs.push({ role: p.role || '', text: s });
    }
  }
  return segs;
}

// ---------- 镜头 ----------
export const shotKey = seg => seg.materialId ? `${seg.materialId}@${Math.floor((seg.start || 0) / SHOT_BUCKET)}` : null;
export const shotSetOf = (segs, materials) => [...new Set(segs.filter(s => {
  const m = materials.find(x => x.id === s.materialId);
  return m && m.cat !== 'product' && !m.productId; // 产品素材本来就该反复出现，不算重合
}).map(shotKey))];

// 各镜头的使用记录：{ key: { total, byAccount: { accountId: 最近几天前用过 } } }
export function usageFrom(jobs) {
  const u = {};
  const now = Date.now();
  for (const j of jobs) {
    if (j.status === 'failed') continue;
    const days = (now - (j.createdAt || now)) / 86400000;
    for (const k of j.shotSet || []) {
      const e = u[k] = u[k] || { total: 0, byAccount: {} };
      e.total++;
      if (j.account && days < COOL_DAYS) e.byAccount[j.account] = Math.min(e.byAccount[j.account] ?? 99, days);
      if (j.account) e.recent = Math.min(e.recent ?? 99, days); // 任何账号最近一次用它是几天前（跨账号去重用）
    }
  }
  return u;
}

// ---------- 给一个镜头的候选素材打分 ----------
// 先按「这个镜头要的大类」（分镜表给的，或按段落作用对应），再看小类、可用方向、关键词、景别、画质、使用次数和账号冷却
export function usableFor(product, materials) {
  const animals = animalsOf(product);
  // 图片不直接剪进视频（只拿来当首帧生成视频），自动配画面只用视频素材
  return materials.filter(m => m.status === 'ok' && m.type !== 'image').filter(m => {
    if (m.cat === 'product' || m.productId) return product && m.productId === product.id;
    if (m.animal && animals.length && !animals.includes(m.animal)) return false;
    return true;
  });
}
export function wantOf(seg, map = DEFAULT_MAP) {
  const rk = roleKey(seg.role);
  const [d1, d2] = map[rk] || DEFAULT_MAP[rk] || ['farm', 'animal'];
  const first = seg.needProduct ? 'product' : seg.want?.cat || d1;
  const second = first === d1 ? d2 : d1;
  const subs = [...new Set([seg.want?.sub, ...SUB_HINTS.filter(([re]) => re.test(seg.text + (seg.visual || ''))).map(([, sub]) => sub)].filter(Boolean))];
  return { rk, first, second, subs };
}
export function scoreOne(m, seg, w, { usage = {}, account, inVideo = {}, prev = null, salt = 0, est }) {
  const catScore = m.cat === w.first ? 30 : m.cat === w.second ? 15 : -20;
  const st = pickStart(m, est, usage, account, salt);
  const e = usage[`${m.id}@${Math.floor(st / SHOT_BUCKET)}`] || { total: 0, byAccount: {} };
  const cooling = !!account && e.byAccount[account] !== undefined;
  // 跨账号：别的账号 3 天内刚用过同一段画面，也尽量避开（平台会把几个号的雷同视频一起压）
  const crossRecent = !!account && !cooling && (e.recent ?? 99) < 3;
  const look = seg.text + (seg.visual || '') + (seg.keywords || []).join(' ');
  const tagHits = (m.tags || []).filter(t => t && look.includes(t)).length;
  const doc = (m.name || '') + (m.desc || '') + (m.useNote || '');
  const kwHits = (seg.keywords || []).filter(k => k && doc.includes(k)).length;
  const prod = m.cat === 'product';
  const blocked = (m.risks || []).some(r => BLOCK_RISKS.includes(r));
  const score = catScore + (w.subs.includes(m.sub) ? 12 : 0) + ((m.uses || []).includes(roleName(w.rk)) ? 10 : 0) + Math.min(tagHits, 4) * 8 + Math.min(kwHits, 4) * 4
    + (seg.needProduct && !prod ? -40 : 0) + (seg.shotSize && m.shotSize === seg.shotSize ? 3 : 0) + (m.quality === '好' ? 2 : m.quality === '凑合' ? -6 : 0) - (blocked ? 60 : 0)
    - (prod ? 0 : e.total * 2) - (cooling ? 25 : 0) - (crossRecent ? 15 : 0) - (m.id === prev ? 100 : 0) - (prod ? 0 : (inVideo[m.id] || 0) * 18) + (m.orient === 'h' ? -2 : 0)
    + ((salt * 7 + m.id.charCodeAt(m.id.length - 1)) % 5) * 0.1;
  return { m, st, score, catScore, cooling, blocked, again: (inVideo[m.id] || 0) > 0 && !prod };
}
export function rankFor(seg, ctx) {
  const w = wantOf(seg, ctx.map);
  const est = Math.max(1.5, seg.text.length / CPS);
  return { w, list: ctx.usable.map(m => scoreOne(m, seg, w, { ...ctx, est })).sort((a, b) => b.score - a.score) };
}
export const weakOf = (best, w) => !best ? '素材库里没有能用的画面' : best.catScore < 15 ? `素材库里没有「${CAT_NAMES[w.first] || w.first}」类的合适画面` : best.blocked ? '只剩有风险标记的画面' : best.again ? '这条视频里已经用过这段素材' : best.cooling ? '这个账号最近用过这段素材' : '';
// 选定一个镜头后，记下用过的镜头（同一批后面的视频会避开）
export function markUsed(usage, s, m, account) {
  const k = shotKey(s);
  if (k && m && m.cat !== 'product') { const e = usage[k] = usage[k] || { total: 0, byAccount: {} }; e.total++; if (account) e.byAccount[account] = 0; }
}

// 按规则给每个镜头挑素材和起始秒数（没填 Key、或设置里选了「按规则」时用）。usage 会被就地更新
export function assign(segments, { product, materials, account, usage = {}, seed = 0, map = DEFAULT_MAP }) {
  const usable = usableFor(product, materials);
  let prev = null;
  const out = [], inVideo = {};
  for (const [i, seg] of segments.entries()) {
    const { w, list } = rankFor(seg, { usable, usage, account, inVideo, prev, salt: seed + i, map });
    const best = list[0] || null, pick = best ? best.m : null; // 宁可用不太对口的画面，也不用纯色底
    const s = { ...seg, roleKey: w.rk, materialId: pick ? pick.id : null, start: pick ? Math.round(best.st * 10) / 10 : 0, weak: weakOf(best, w), want: { cat: w.first, sub: w.subs[0] || '' }, reason: seg.reason || '' };
    markUsed(usage, s, pick, account);
    prev = pick ? pick.id : null;
    if (pick) inVideo[pick.id] = (inVideo[pick.id] || 0) + 1;
    out.push(s);
  }
  return out;
}

// 选片面板：某一个镜头的候选素材，按合适程度排好
export function candidates(seg, { product, materials, account, usage = {}, map = DEFAULT_MAP, cat }) {
  const animals = animalsOf(product);
  const w = wantOf(seg, map);
  const want = cat || w.first;
  return materials.filter(m => m.status === 'ok' && m.cat === want && m.type !== 'image')
    .filter(m => (m.cat === 'product' || m.productId) ? (product && m.productId === product.id) : true)
    .map(m => {
      const keys = Object.keys(usage).filter(k => k.startsWith(m.id + '@'));
      const total = keys.reduce((a, k) => a + usage[k].total, 0);
      const coolDays = account ? Math.min(...keys.map(k => usage[k].byAccount[account] ?? 99)) : 99;
      const animalOk = !m.animal || !animals.length || animals.includes(m.animal);
      const r = scoreOne(m, seg, w, { usage: {}, account: null, est: 3 });
      const score = r.score - total * 2 - (coolDays < COOL_DAYS ? 25 : 0) + (animalOk ? 0 : -40);
      return { id: m.id, score, used: total, coolDays: coolDays < COOL_DAYS ? Math.round(coolDays) : null, animalOk };
    }).sort((a, b) => b.score - a.score);
}

// 长视频素材里挑一段用得最少的位置
export function pickStart(m, est, usage, account, seed) {
  if (m.type !== 'video' || !(m.duration > est + 1)) return 0;
  const buckets = Math.max(1, Math.floor((m.duration - est) / SHOT_BUCKET) + 1);
  let best = 0, bestScore = Infinity;
  for (let k = 0; k < buckets; k++) {
    const b = (k + seed) % buckets;
    const e = usage[`${m.id}@${b}`];
    const score = e ? e.total + (account && e.byAccount[account] !== undefined ? 50 : 0) : 0;
    if (score < bestScore) { bestScore = score; best = b; }
  }
  return Math.min(best * SHOT_BUCKET, m.duration - est);
}

export const estSeconds = paragraphs => Math.round(paragraphs.map(p => p.text).join('').replace(/\s/g, '').length / CPS);
