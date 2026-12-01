// 调用阿里云百炼：通义千问写文案、Qwen-TTS 配音。没有填 Key 时走「模拟模式」，方便先把流程跑通。
import fs from 'node:fs';
import { run } from './ff.js';

const BASE = 'https://dashscope.aliyuncs.com';
const NATURE = {
  kepu: { name: '科普', goal: '讲养殖知识，建立专业信任，产品可以不出现或只露品牌，结尾引导关注' },
  yinliu: { name: '引流', goal: '获取客户线索，先给一半有用的答案，结尾引导私信或评论留言，产品点到为止' },
  daihuo: { name: '带货', goal: '直接成交，产品是主角，必须讲用法用量和休药期，结尾引导点下方小黄车' }
};
const BANDS = { '15-30': [15, 30], '30-60': [30, 60], '60-90': [60, 90] };

async function post(cfg, url, body) {
  const res = await fetch(BASE + url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || json?.message || text.slice(0, 300);
    throw new Error(`百炼接口返回错误（${res.status}）：${msg}`);
  }
  return json;
}

export async function chat(cfg, messages, { json = false } = {}) {
  const body = { model: cfg.textModel, messages, temperature: 0.9 };
  if (json) body.response_format = { type: 'json_object' };
  const r = await post(cfg, '/compatible-mode/v1/chat/completions', body);
  return r.choices?.[0]?.message?.content || '';
}

export async function testText(cfg) {
  const t = await chat(cfg, [{ role: 'user', content: '只回复两个字：收到' }]);
  return t.trim();
}

function parseJson(s) {
  try { return JSON.parse(s); } catch {}
  const m = s.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  throw new Error('AI 返回的内容不是有效的格式，请再试一次');
}

// 写文案：一次返回 3 个写法不同的版本
export async function writeScripts(cfg, { product, nature, band, source, reference, count = 3, avoid = [], seed = 0 }) {
  const [lo, hi] = BANDS[band] || BANDS['30-60'];
  const n = NATURE[nature] || NATURE.daihuo;
  if (!cfg.apiKey) return mockScripts(product, nature, lo, hi, count, seed);
  // 一次最多让 AI 写 5 版，多了质量会下降；超过就分几次并行写
  if (count > 5) {
    const parts = [];
    for (let left = count, k = 0; left > 0; left -= 5, k++) parts.push(writeScripts(cfg, { product, nature, band, source, reference, count: Math.min(5, left), avoid, seed: seed + k }));
    return (await Promise.all(parts)).flat();
  }
  const facts = product ? [
    `产品全称：${product.name}`, `文案里的简称：${product.short}`, `产品类型：${product.type}`, `适用动物：${product.animals}`,
    `功能主治（只能在这个范围内说）：${product.indication}`, `用法用量（如提到必须一字不差照抄）：${product.usage}`,
    `休药期（如提到必须一字不差照抄）：${product.withdrawal}`, `规格：${product.spec}`, `可以讲的卖点：${product.sellingPoints || '无'}`,
    product.banned ? `企业额外禁用的词：${product.banned}` : ''
  ].filter(Boolean).join('\n') : '本条不讲具体产品。';
  const system = `你是畜禽兽药企业的短视频文案编辑，为抖音、快手、视频号写口播文案。必须遵守：
1. 不得有疗效断言或保证（如“保证”“根治”“立竿见影”“无副作用”），不得说明有效率或任何百分比。
2. 不得用专家、兽医、技术员、研究机构、用户（如“养殖户都在用”）的名义或形象推荐、证明。
3. 不得用“最好、第一、唯一、首选”等绝对化或评比用语，不得贬低或对比同类产品。
4. 产品的功能主治不得超出说明书范围，不得提说明书以外的疾病名称。
5. 用法用量、休药期如需提到，必须与给定原文一字不差。
6. 口语化，像养殖户之间聊天，短句，适合配音朗读；不要用“本品”“该产品”。
7. 开头 3 秒要能留住人。
只输出 JSON，格式：{"versions":[{"title":"一句话说明这版的写法","paragraphs":[{"role":"这一段的作用，如开头/痛点/方案/用法/结尾","text":"这一段的口播文字"}]}]}，共 ${count} 个版本。各版本的开头方式（提问、提醒、反常识、讲故事、讲场景、列数字等）、结构和用词要明显不同，平台会把说法相近的视频判为同质化。`;
  const user = `视频性质：${n.name}（${n.goal}）
目标时长：${lo}–${hi} 秒，按每秒约 4.5 个字计算，全文约 ${Math.round(lo * 4.5)}–${Math.round(hi * 4.5)} 字。
产品资料：
${facts}
${source ? `企业原文案或卖点（参考其中的卖点和信息，但其中违反上述规则的说法不要带进来）：\n${source}` : ''}
${reference ? `参考结构：${reference}` : ''}
${avoid.length ? `下面这些开头已经发过，新文案的开头不要和它们相似：\n${avoid.slice(0, 30).map(a => '- ' + a).join('\n')}` : ''}`;
  const raw = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content: user }], { json: true });
  const data = parseJson(raw);
  const versions = (data.versions || []).filter(v => Array.isArray(v.paragraphs) && v.paragraphs.length)
    .map(v => ({ title: String(v.title || ''), paragraphs: v.paragraphs.map(p => ({ role: String(p.role || ''), text: String(p.text || '').trim() })).filter(p => p.text) }));
  if (!versions.length) throw new Error('AI 没有返回可用的文案，请再试一次');
  return versions;
}

// 改写某一段：口语化 / 缩短 / 换说法 / 合规改写
export async function rewrite(cfg, { text, mode, product }) {
  const asks = {
    oral: '改得更口语，像养殖户之间聊天，意思不变',
    short: '缩短到原来的六成左右，意思不变',
    alt: '换一种说法，意思不变，用词和句式尽量不同',
    fix: '去掉其中违反兽药广告规定的说法（疗效保证、有效率、专家或用户推荐、绝对化用语、对比同类、超出说明书的病名），其余保持'
  };
  if (!cfg.apiKey) return text;
  const facts = product ? `用法用量原文：${product.usage}；休药期原文：${product.withdrawal}；功能主治：${product.indication}。如果原文提到用法用量或休药期，改写后必须与原文一字不差。` : '';
  const out = await chat(cfg, [
    { role: 'system', content: '你是兽药企业短视频文案编辑。只输出改写后的这一段文字，不要解释，不要加引号。' },
    { role: 'user', content: `请把下面这段${asks[mode] || asks.alt}。${facts}\n\n${text}` }
  ]);
  return out.trim().replace(/^["“]|["”]$/g, '');
}

// 配音：Qwen-TTS，返回本地音频文件路径
export async function tts(cfg, text, voice, outFile) {
  if (!cfg.apiKey) {
    // 模拟模式：生成与文字长度相当的静音，保证后面的合成流程能跑通
    const secs = Math.max(1.5, text.replace(/\s/g, '').length / 4.5);
    await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', secs.toFixed(2), outFile]);
    return outFile;
  }
  const r = await post(cfg, '/api/v1/services/aigc/multimodal-generation/generation', {
    model: cfg.ttsModel, input: { text, voice: voice || cfg.voice, language_type: 'Chinese' }
  });
  const url = r?.output?.audio?.url;
  if (!url) throw new Error('配音接口没有返回音频地址：' + JSON.stringify(r).slice(0, 200));
  const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!res.ok) throw new Error(`下载配音失败（${res.status}）`);
  fs.writeFileSync(outFile, Buffer.from(await res.arrayBuffer()));
  return outFile;
}

// ---------- 模拟模式的示例文案 ----------
function mockScripts(p, nature, lo, hi, count = 3, seed = 0) {
  const a = p && (p.animals || '').includes('猪') ? { n: '猪', g: '猪群', h: '猪舍' } : { n: '鸡', g: '鸡群', h: '鸡舍' };
  const ind = p ? p.indication : '';
  const hooks = [
    ['提问', `${a.g}一换季就吃料少、没精神，你是先找原因，还是先上药？`],
    ['提醒', `养${a.n}的注意了，这几天降温，有三件事今天就要做。`],
    ['反常识', `${a.g}出状况，很多时候不是药不够，是水没喂对。`],
    ['场景', `早上五点进${a.h}，先别急着加料，先看一眼水线。`],
    ['数字', `一个${a.h}一天要喝多少水？很多人心里没数。`],
    ['故事', `上周有个老客户打电话，说${a.g}突然不爱吃料了。`],
    ['对比', `同样的料、同样的${a.h}，为什么隔壁栏状态就是不一样？`],
    ['自问', `换季这半个月，${a.g}最怕的是什么？`]
  ];
  const pains = [
    `天气忽冷忽热，${a.g}容易应激，采食和精神都跟着往下掉。`,
    `温差一大，${a.g}状态就不稳，一栏影响一片，最让人头疼。`,
    `早晚温差拉开，${a.h}门一开一关，${a.g}就跟着起伏。`,
    `降温加上通风不好，${a.h}里闷，${a.g}吃得少、长得慢。`,
    `这个时候最容易忽略的，就是饮水和保温这两件小事。`
  ];
  const tails = { kepu: ['关注我，每周讲一个养殖管理要点。', '收藏起来，换季的时候翻出来看看。'], yinliu: ['评论区说说你家的情况，帮你看看管理上哪里能调。', '有拿不准的，私信我们聊聊。'], daihuo: ['需要的点下方小黄车，按存栏量选规格。', '点左下角小黄车，看看适合你家的规格。'] }[nature] || [''];
  const prod = p && nature !== 'kepu' ? [
    { role: '方案', text: `可以了解一下${p.short}，按说明书${ind}。` },
    { role: '用法', text: `用法：${p.usage}。休药期 ${p.withdrawal}，出栏前算好时间。` }
  ] : [{ role: '知识点', text: `第一，看饮水，水线干净、水温别太凉；第二，夜里重点保温；第三，通风要跟上，密度别太大。` }];
  const out = [];
  for (let i = 0; i < count; i++) {
    const [type, hook] = hooks[(i + seed * 3) % hooks.length];
    out.push({ title: `模拟文案：${type}式开头`, paragraphs: [{ role: '开头', text: hook }, { role: '痛点', text: pains[(i * 2 + seed) % pains.length] }, ...prod, { role: '结尾', text: tails[(i + seed) % tails.length] }] });
  }
  return out;
}
