// 数据复盘：平台数据表的列怎么对应、每行对哪条视频、按视频特征对比、给下一批的建议
import { num } from './table.js';

// 平台数据表里的列名 → 我们的字段。按顺序找第一个匹配的列
export const FIELDS = [
  { key: 'title', name: '作品标题/描述', re: /标题|作品名称|作品描述|视频描述|描述|视频名称|内容/ },
  { key: 'itemId', name: '作品 ID', re: /作品\s*id|视频\s*id|item.?id|^id$/i },
  { key: 'link', name: '作品链接', re: /链接|url/i },
  { key: 'publishedAt', name: '发布时间', re: /发布时间|发布日期|发表时间|创建时间|日期/ },
  { key: 'plays', name: '播放量', re: /播放量|播放次数|播放数|观看次数|观看量|浏览量/ },
  { key: 'finish', name: '完播率（%）', re: /完播率/ },
  { key: 'avgWatch', name: '平均播放时长（秒）', re: /平均(播放|观看)时长/ },
  { key: 'likes', name: '点赞', re: /点赞/ },
  { key: 'comments', name: '评论', re: /评论/ },
  { key: 'shares', name: '分享', re: /分享|转发/ },
  { key: 'follows', name: '涨粉', re: /涨粉|新增粉丝|新增关注|粉丝增量/ },
  { key: 'leads', name: '私信/线索', re: /私信|线索|留资|咨询/ },
  { key: 'clicks', name: '商品点击', re: /商品点击|购物车点击|小黄车点击|商品卡点击/ },
  { key: 'orders', name: '成交订单', re: /成交订单|订单数|成交单数|支付订单|成交件数/ },
  { key: 'gmv', name: '成交金额（元）', re: /成交金额|gmv|销售额|支付金额/i }
];
export function guessColumns(header) {
  const used = new Set(), map = {};
  for (const f of FIELDS) {
    const i = header.findIndex((h, k) => !used.has(k) && f.re.test(String(h).trim()));
    if (i >= 0) { map[f.key] = i; used.add(i); }
  }
  return map;
}
export function rowToMetrics(row, map) {
  const out = {};
  for (const f of FIELDS) {
    if (map[f.key] === undefined || map[f.key] === '' || map[f.key] === null) continue;
    const v = row[map[f.key]];
    out[f.key] = ['title', 'itemId', 'link', 'publishedAt'].includes(f.key) ? String(v ?? '').trim() : num(v);
  }
  if (out.finish !== null && out.finish !== undefined && out.finish <= 1 && out.finish > 0) out.finish = Math.round(out.finish * 1000) / 10; // 0.235 → 23.5%
  return out;
}

// ---------- 每行对哪条视频 ----------
const bigr = s => { s = String(s || '').replace(/[\s#@，。！？、,.!?：:；;“”"'（）()\-—_]/g, ''); const set = new Set(); for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2)); return set; };
const jac = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; a.forEach(x => { if (b.has(x)) n++; }); return n / Math.min(a.size, b.size); };
const parseDate = s => { const m = String(s || '').match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/); return m ? new Date(+m[1], +m[2] - 1, +m[3]).getTime() : null; };
export function matchRows(rows, jobs, accountId) {
  const cands = jobs.filter(j => j.status === 'done' && (!accountId || !j.account || j.account === accountId));
  return rows.map(r => {
    let best = null, why = '';
    for (const j of cands) {
      const pub = j.publish || {};
      let score = 0;
      if (r.itemId && pub.itemId && String(pub.itemId) === r.itemId) { score = 1; why = '作品 ID 一致'; }
      else if (r.link && pub.link && (r.link.includes(pub.link) || pub.link.includes(r.link))) { score = 1; why = '链接一致'; }
      else {
        const t = Math.max(jac(bigr(r.title), bigr((j.paragraphs?.[0]?.text || '') + (j.paragraphs?.[1]?.text || ''))), jac(bigr(r.title), bigr(j.title)), jac(bigr(r.title).size > 30 ? bigr(r.title) : new Set(), bigr(j.script)) * 0.9);
        const d = parseDate(r.publishedAt), ref = pub.at || j.createdAt;
        const dateBonus = d && ref ? (Math.abs(d - ref) < 4 * 86400000 ? 0.1 : -0.15) : 0;
        score = t + dateBonus + (accountId && j.account === accountId ? 0.05 : 0);
        if (score > (best?.score || 0)) why = `标题相似 ${Math.round(t * 100)}%`;
      }
      if (!best || score > best.score) best = { jobId: j.id, score, why };
    }
    return best && best.score >= 0.4 ? { jobId: best.jobId, score: Math.min(1, best.score), why: best.why } : { jobId: null, score: best?.score || 0, why: '没有对上' };
  });
}

// ---------- 视频特征 ----------
export function hookType(text) {
  const t = String(text || '');
  if (/你以为|其实|不是.{0,8}是|错了|很多人都不知道|别再/.test(t)) return '反常识';
  if (/上周|那天|有个|有一次|老客户|一位/.test(t)) return '讲故事';
  if (/注意|提醒|赶紧|今天就要|千万/.test(t)) return '提醒';
  if (/[？?]/.test(t)) return '提问';
  if (/\d|一|二|三|几/.test(t.slice(0, 12)) && /件|个|招|步|点/.test(t.slice(0, 16))) return '列数字';
  if (/早上|晚上|进鸡舍|进猪舍|这几天|换季|降温/.test(t)) return '场景代入';
  return '直接陈述';
}
const band = d => !d ? '' : d < 30 ? '15–30 秒' : d < 60 ? '30–60 秒' : '60 秒以上';
export function featuresOf(j, { materials, accounts, voiceName }) {
  const m0 = materials.find(m => m.id === j.segments?.[0]?.materialId);
  const acc = accounts.find(a => a.id === j.account);
  return {
    '视频性质': { kepu: '科普', yinliu: '引流', daihuo: '带货' }[j.nature] || '—',
    '文案来源': { own: '企业自己的', ref: '仿写', ai: 'AI 写' }[j.mode] || '未记录',
    '开头方式': hookType(j.paragraphs?.[0]?.text || j.script),
    '开头画面': j.avatarMode && j.avatarMode !== 'none' ? '数字人' : !m0 ? '纯色底' : m0.source === 'AI 生成' ? 'AI 场景' : ({ farm: '养殖场景', animal: '动物特写', product: '产品', people: '人员出镜', brand: '企业与品牌', misc: '空镜' }[m0.cat] || '其他'),
    '数字人': { full: '纯数字人口播', ends: '数字人混剪', mix: '数字人混剪' }[j.avatarMode] || '素材混剪',
    '音色': voiceName(j.voice) || '—',
    '时长': band(j.duration),
    '平台': acc ? { douyin: '抖音', kuaishou: '快手', shipinhao: '视频号' }[acc.plat] : '未指定'
  };
}

// 指标：都换算成比率，不同播放量的视频才能放在一起比
export const METRICS = {
  finish: { name: '完播率', unit: '%', get: m => m.finish, fmt: v => v.toFixed(1) + '%' },
  interact: { name: '互动率', unit: '%', get: m => m.plays ? ((m.likes || 0) + (m.comments || 0) + (m.shares || 0)) / m.plays * 100 : null, fmt: v => v.toFixed(2) + '%' },
  follows1k: { name: '千次播放涨粉', unit: '', get: m => m.plays && m.follows !== undefined && m.follows !== null ? m.follows / m.plays * 1000 : null, fmt: v => v.toFixed(2) },
  leads1k: { name: '千次播放线索', unit: '', get: m => m.plays && m.leads !== undefined && m.leads !== null ? m.leads / m.plays * 1000 : null, fmt: v => v.toFixed(2) },
  clicks1k: { name: '千次播放商品点击', unit: '', get: m => m.plays && m.clicks !== undefined && m.clicks !== null ? m.clicks / m.plays * 1000 : null, fmt: v => v.toFixed(1) },
  orders1k: { name: '千次播放成交', unit: '', get: m => m.plays && m.orders !== undefined && m.orders !== null ? m.orders / m.plays * 1000 : null, fmt: v => v.toFixed(2) },
  plays: { name: '播放量', unit: '', get: m => m.plays, fmt: v => v >= 10000 ? (v / 10000).toFixed(1) + ' 万' : String(Math.round(v)) }
};

// 按特征分组对比；样本少于 4 条的组只展示，不下结论
export function groupStats(list, metricKey) {
  const M = METRICS[metricKey], out = [];
  const names = list.length ? Object.keys(list[0].features) : [];
  for (const name of names) {
    const g = {};
    for (const v of list) { const val = M.get(v.metrics); if (val === null || val === undefined || !Number.isFinite(val)) continue; const k = v.features[name]; (g[k] = g[k] || { k, vals: [], ids: [] }).vals.push(val); g[k].ids.push(v.id); }
    const groups = Object.values(g).map(x => ({ k: x.k, n: x.vals.length, avg: x.vals.reduce((a, b) => a + b, 0) / x.vals.length, ids: x.ids })).sort((a, b) => b.avg - a.avg);
    if (groups.length < 2) continue;
    const solid = groups.filter(x => x.n >= 4);
    out.push({ name, groups, solid, spread: solid.length >= 2 ? solid[0].avg - solid[solid.length - 1].avg : 0 });
  }
  return out;
}

// 下一批建议：差别要够大（最好的比最差的高 12% 以上），且两边各至少 4 条
export function suggest(stats) {
  const pick = name => {
    const f = stats.find(x => x.name === name);
    if (!f || f.solid.length < 2) return null;
    const hi = f.solid[0], lo = f.solid[f.solid.length - 1];
    return (hi.avg - lo.avg) / (Math.abs(hi.avg) || 1) >= 0.12 ? { value: hi.k, hi, lo } : null;
  };
  return { hook: pick('开头方式'), open: pick('开头画面'), avatar: pick('数字人'), voice: pick('音色'), band: pick('时长') };
}
