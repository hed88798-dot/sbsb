// 发布前检查：按《兽药广告审查发布规定》和产品说明书核对文案。只提醒，不拦截。
export const RULES = [
  { level: 'red', name: '疗效断言或保证', re: /保证|包治|根治|痊愈|药到病除|立竿见影|无副作用|零风险|无效退款|一用就好|彻底解决/g, law: '兽药广告不得含有表示功效、安全性的断言或者保证' },
  { level: 'red', name: '说明有效率', re: /有效率|治愈率|\d+(?:\.\d+)?\s*%/g, law: '兽药广告不得说明有效率' },
  { level: 'red', name: '以专家或用户名义推荐', re: /专家推荐|兽医推荐|教授推荐|研究所推荐|院士|养殖户都在用|场长都在用|大家都说好|好评如潮/g, law: '不得利用专业人士、用户的名义或者形象作推荐、证明' },
  { level: 'red', name: '绝对化或评比用语', re: /最好|最强|最佳|销量第一|行业第一|全国第一|排名第一|第一品牌|顶级|唯一|首选|销量冠军|金奖|指定用药/g, law: '不得含有绝对化表示和评比、排序、推荐、获奖等内容' },
  { level: 'amber', name: '与同类产品对比', re: /比别家|比其他|别的药|其他厂家|同类产品都/g, law: '不得贬低同类产品，不得进行功效和安全性对比' }
];

export const DISEASES = ['新城疫', '禽流感', '非洲猪瘟', '猪瘟', '蓝耳', '圆环', '大肠杆菌', '球虫', '支原体', '腹泻', '咳喘', '呼吸道', '感冒'];

export function check(text, product, nature) {
  const out = [];
  const p = product || null;
  if (p) {
    const usageMention = /混饮|混饲|每\s*\d|连用/.test(text);
    if (p.usage && text.includes(p.usage)) out.push({ level: 'ok', title: '用法用量与说明书一致', detail: p.usage });
    else if (usageMention) out.push({ level: 'red', title: '用法用量与说明书不一致', detail: `应为「${p.usage}」` });
    else if (nature === 'daihuo') out.push({ level: 'amber', title: '带货文案没有讲用法用量', detail: `如需提到，必须写成「${p.usage}」` });
    if (text.includes('休药期')) out.push(text.includes(p.withdrawal) ? { level: 'ok', title: '休药期与说明书一致', detail: p.withdrawal } : { level: 'red', title: '休药期与说明书不一致', detail: `应为「${p.withdrawal}」` });
    else if (nature === 'daihuo') out.push({ level: 'amber', title: '建议提到休药期', detail: `休药期 ${p.withdrawal}` });
    const off = DISEASES.filter(w => text.includes(w) && !(p.indication || '').includes(w));
    if (off.length) out.push({ level: 'amber', title: `提到说明书以外的病：${off.join('、')}`, detail: `说明书：${p.indication}`, law: '兽药广告中兽药的使用范围不得超出国家兽药标准的规定' });
    const extra = (p.banned || '').split(/[、,，\s]+/).filter(Boolean).filter(w => text.includes(w));
    if (extra.length) out.push({ level: 'red', title: `出现产品禁用词：${extra.join('、')}`, detail: '这些词是在产品资料里设置的' });
  }
  let hit = false;
  for (const r of RULES) {
    const m = text.match(r.re);
    if (m) { hit = true; out.push({ level: r.level, title: `${r.name}：${[...new Set(m)].join('、')}`, detail: '请删除或改写', law: r.law }); }
  }
  if (!hit) out.push({ level: 'ok', title: '没有发现断言、有效率、专家推荐、绝对化用语', detail: '按《兽药广告审查发布规定》检查' });
  const order = { red: 0, amber: 1, ok: 2 };
  return out.sort((a, b) => order[a.level] - order[b.level]);
}
