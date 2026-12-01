// 去重与配画面：文案相似度、镜头重合度、按账号冷却挑素材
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
  return m && !m.productId; // 产品图、产品视频本来就该反复出现，不算重合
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

const isProductRole = r => /方案|卖点|用法|产品|下单|小黄车|成交|购买/.test(r || '');

// 给每句话挑素材和起始秒数。usage 会被就地更新，方便同一批后面的视频避开前面用过的镜头
export function assign(segments, { product, materials, account, usage = {}, seed = 0 }) {
  const usable = materials.filter(m => m.status === 'ok');
  const prodMats = product ? usable.filter(m => m.productId === product.id) : [];
  const general = usable.filter(m => !m.productId);
  let pi = seed, prev = null;
  const out = [];
  for (const [i, seg] of segments.entries()) {
    const est = Math.max(1.5, seg.text.length / CPS);
    let pick = null, start = 0;
    if (prodMats.length && (isProductRole(seg.role) || (product.short && seg.text.includes(product.short)))) {
      pick = prodMats[pi++ % prodMats.length];
      if (pick.id === prev && prodMats.length > 1) pick = prodMats[pi++ % prodMats.length];
      start = pickStart(pick, est, usage, account, (seed + i) * 2);
    } else if (general.length) {
      let best = null;
      for (const m of general) {
        const st = pickStart(m, est, usage, account, seed + i);
        const e = usage[`${m.id}@${Math.floor(st / SHOT_BUCKET)}`] || { total: 0, byAccount: {} };
        const tagHits = (m.tags || []).filter(t => t && seg.text.includes(t)).length;
        const cooling = account && e.byAccount[account] !== undefined;
        const score = tagHits * 10 - e.total * 2 - (cooling ? 25 : 0) - (m.id === prev ? 100 : 0) + (m.type === 'video' ? 1 : 0) + ((seed * 7 + i * 3 + m.id.length) % 5) * 0.1;
        if (!best || score > best.score) best = { m, st, score };
      }
      pick = best.m; start = best.st;
    }
    const s = { ...seg, materialId: pick ? pick.id : null, start: Math.round(start * 10) / 10 };
    const k = shotKey(s);
    if (k && pick && !pick.productId) { const e = usage[k] = usage[k] || { total: 0, byAccount: {} }; e.total++; if (account) e.byAccount[account] = 0; }
    prev = pick ? pick.id : null;
    out.push(s);
  }
  return out;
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
