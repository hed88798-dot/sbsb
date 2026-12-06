// 去重与配画面：文案相似度、镜头重合度、按账号冷却挑素材
import { DEFAULT_MAP, roleKey, animalsOf, SUB_HINTS, CATS } from './taxonomy.js';
const CAT_NAMES = Object.fromEntries(CATS.map(c => [c.id, c.name]));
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
    }
  }
  return u;
}

// 给每句话挑素材和起始秒数：先按「段落 → 素材分类」对应找，再看小类、标签、动物、使用次数和账号冷却。
// usage 会被就地更新，方便同一批后面的视频避开前面用过的镜头
export function assign(segments, { product, materials, account, usage = {}, seed = 0, map = DEFAULT_MAP }) {
  const animals = animalsOf(product);
  const usable = materials.filter(m => m.status === 'ok').filter(m => {
    if (m.cat === 'product' || m.productId) return product && m.productId === product.id;
    if (m.animal && animals.length && !animals.includes(m.animal)) return false;
    return true;
  });
  let prev = null;
  const out = [], inVideo = {};
  for (const [i, seg] of segments.entries()) {
    const rk = roleKey(seg.role);
    const [first, second] = map[rk] || DEFAULT_MAP[rk] || ['farm', 'animal'];
    const hint = SUB_HINTS.filter(([re]) => re.test(seg.text)).map(([, sub]) => sub);
    const est = Math.max(1.5, seg.text.length / CPS);
    let best = null;
    for (const m of usable) {
      const catScore = m.cat === first ? 30 : m.cat === second ? 15 : -20;
      const st = pickStart(m, est, usage, account, seed + i);
      const e = usage[`${m.id}@${Math.floor(st / SHOT_BUCKET)}`] || { total: 0, byAccount: {} };
      const cooling = account && e.byAccount[account] !== undefined;
      const tagHits = (m.tags || []).filter(t => t && seg.text.includes(t)).length;
      const score = catScore + (hint.includes(m.sub) ? 12 : 0) + tagHits * 8 - (m.cat === 'product' ? 0 : e.total * 2) - (cooling ? 25 : 0)
        - (m.id === prev ? 100 : 0) - (m.cat === 'product' ? 0 : (inVideo[m.id] || 0) * 18) + (m.orient === 'h' ? -2 : 0) + ((seed * 7 + i * 3 + m.id.charCodeAt(m.id.length - 1)) % 5) * 0.1;
      if (!best || score > best.score) best = { m, st, score, catScore, cooling, again: (inVideo[m.id] || 0) > 0 && m.cat !== 'product' };
    }
    const pick = best ? best.m : null; // 宁可用不太对口的画面，也不用纯色底
    const start = pick ? best.st : 0;
    // 画面不对口：没找到素材、不是这类段落该用的分类、这个账号最近用过、或者这条视频里已经用过
    const weak = !pick ? '素材库里没有能用的画面' : best.catScore < 15 ? `素材库里没有「${CAT_NAMES[first] || first}」类的合适画面` : best.again ? '这条视频里已经用过这段素材' : best.cooling ? '这个账号最近用过这段素材' : '';
    const s = { ...seg, roleKey: rk, materialId: pick ? pick.id : null, start: Math.round(start * 10) / 10, weak, want: { cat: first, sub: hint[0] || '' } };
    const k = shotKey(s);
    if (k && pick && pick.cat !== 'product') { const e = usage[k] = usage[k] || { total: 0, byAccount: {} }; e.total++; if (account) e.byAccount[account] = 0; }
    prev = pick ? pick.id : null;
    if (pick) inVideo[pick.id] = (inVideo[pick.id] || 0) + 1;
    out.push(s);
  }
  return out;
}

// 选片面板：某一句话的候选素材，按合适程度排好
export function candidates(seg, { product, materials, account, usage = {}, map = DEFAULT_MAP, cat }) {
  const animals = animalsOf(product);
  const rk = roleKey(seg.role);
  const [first, second] = map[rk] || DEFAULT_MAP[rk];
  const hint = SUB_HINTS.filter(([re]) => re.test(seg.text)).map(([, sub]) => sub);
  const want = cat || first;
  return materials.filter(m => m.status === 'ok' && m.cat === want)
    .filter(m => (m.cat === 'product' || m.productId) ? (product && m.productId === product.id) : true)
    .map(m => {
      const keys = Object.keys(usage).filter(k => k.startsWith(m.id + '@'));
      const total = keys.reduce((a, k) => a + usage[k].total, 0);
      const coolDays = account ? Math.min(...keys.map(k => usage[k].byAccount[account] ?? 99)) : 99;
      const animalOk = !m.animal || !animals.length || animals.includes(m.animal);
      const score = (hint.includes(m.sub) ? 12 : 0) + (m.tags || []).filter(t => seg.text.includes(t)).length * 8 - total * 2 - (coolDays < COOL_DAYS ? 25 : 0) + (animalOk ? 0 : -40);
      return { id: m.id, score, used: total, coolDays: coolDays < COOL_DAYS ? Math.round(coolDays) : null, animalOk };
    }).sort((a, b) => b.score - a.score);
}

// 长视频素材里挑一段用得最少的位置
function pickStart(m, est, usage, account, seed) {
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
