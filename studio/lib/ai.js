// 调用阿里云百炼：通义千问写文案、Qwen-TTS 配音。没有填 Key 时走「模拟模式」，方便先把流程跑通。
import fs from 'node:fs';
import { run } from './ff.js';
import { synth, findVoice } from './voices.js';
import { backupOf, isGone, fallen } from './models.js';

const BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com'; // 只在本地测试时改
const NATURE = {
  kepu: { name: '科普', goal: '讲养殖知识，建立专业信任，产品可以不出现或只露品牌，结尾引导关注' },
  yinliu: { name: '引流', goal: '获取客户线索，先给一半有用的答案，结尾引导私信或评论留言，产品点到为止' },
  daihuo: { name: '带货', goal: '直接成交，产品是主角，必须讲用法用量和休药期，结尾引导点下方小黄车' }
};
const BANDS = { '15-30': [15, 30], '30-60': [30, 60], '60-90': [60, 90] };

// 主用模型调不通（下线、没开通）时自动换备用再试；之后这次运行都直接用备用
export async function post(cfg, url, body) {
  const want = body?.model;
  if (want && fallen[want]) body = { ...body, model: fallen[want] };
  try { return await postOnce(cfg, url, body); }
  catch (e) {
    const b = want && !fallen[want] && backupOf(cfg, want);
    if (!b || !isGone(e.status, e.message)) throw e;
    console.warn(`模型 ${want} 调不通，改用备用 ${b}：${e.message}`);
    const r = await postOnce(cfg, url, { ...body, model: b });
    fallen[want] = b; return r;
  }
}
async function postOnce(cfg, url, body) {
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
    const e = new Error(`百炼接口返回错误（${res.status}）：${msg}`); e.status = res.status; throw e;
  }
  return json;
}

export async function chat(cfg, messages, { json = false, temperature = 0.9 } = {}) {
  const body = { model: cfg.textModel, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  const r = await post(cfg, '/compatible-mode/v1/chat/completions', body);
  return r.choices?.[0]?.message?.content || '';
}

export async function testText(cfg) {
  const t = await chat(cfg, [{ role: 'user', content: '只回复两个字：收到' }]);
  return t.trim();
}

export function parseJson(s) {
  try { return JSON.parse(s); } catch {}
  const m = s.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch {} }
  throw new Error('AI 返回的内容不是有效的格式，请再试一次');
}

// 写文案：一次返回 3 个写法不同的版本
export async function writeScripts(cfg, { product, nature, band, source, reference, count = 3, avoid = [], seed = 0, emphasis = '', hooks = [], structure = '', skeleton = null, learn = [] }) {
  const [lo, hi] = BANDS[band] || BANDS['30-60'];
  const n = NATURE[nature] || NATURE.daihuo;
  if (!cfg.apiKey) return skeleton ? mockFromSkeleton(product, nature, skeleton, count, seed) : mockScripts(product, nature, lo, hi, count, seed);
  // 一次最多让 AI 写 5 版，多了质量会下降；超过就分几次并行写
  if (count > 5) {
    const parts = [];
    for (let left = count, k = 0; left > 0; left -= 5, k++) parts.push(writeScripts(cfg, { product, nature, band, source, reference, count: Math.min(5, left), avoid, seed: seed + k, emphasis, hooks, structure, skeleton, learn }));
    return (await Promise.all(parts)).flat();
  }
  const facts = factsOf(product);
  const system = `你是畜禽兽药企业的短视频文案编辑，为抖音、快手、视频号写口播文案。必须遵守：
${RULES_PROMPT}
只输出 JSON，格式：{"versions":[{"title":"一句话说明这版的写法","paragraphs":[{"role":"这一段的作用，如开头/痛点/方案/用法/结尾","text":"这一段的口播文字"}]}]}，共 ${count} 个版本。各版本的开头方式（提问、提醒、反常识、讲故事、讲场景、列数字等）、结构和用词要明显不同，平台会把说法相近的视频判为同质化。`;
  const user = `视频性质：${n.name}（${n.goal}）
目标时长：${lo}–${hi} 秒，按每秒约 4.5 个字计算，全文约 ${Math.round(lo * 4.5)}–${Math.round(hi * 4.5)} 字。
产品资料：
${facts}
${source ? `企业原文案或卖点（参考其中的卖点和信息，但其中违反上述规则的说法不要带进来）：\n${source}` : ''}
${reference ? `参考结构：${reference}` : ''}
${structure ? `结构按这个顺序：${structure}` : ''}
${hooks.length ? `开头方式只在这几种里选，各版本轮换：${hooks.join('、')}` : ''}
${emphasis ? `这次要强调（是事实信息，可以写进去，但同样要守上面的规则）：${emphasis}` : ''}
${skeleton ? skeletonPrompt(skeleton, learn) : ''}
${avoid.length ? `下面这些开头已经发过，新文案的开头不要和它们相似：\n${avoid.slice(0, 30).map(a => '- ' + a).join('\n')}` : ''}`;
  const raw = await chat(cfg, [{ role: 'system', content: system }, { role: 'user', content: user }], { json: true });
  const data = parseJson(raw);
  const versions = (data.versions || []).filter(v => Array.isArray(v.paragraphs) && v.paragraphs.length)
    .map(v => ({ title: String(v.title || ''), paragraphs: v.paragraphs.map(p => ({ role: String(p.role || ''), text: String(p.text || '').trim() })).filter(p => p.text) }));
  if (!versions.length) throw new Error('AI 没有返回可用的文案，请再试一次');
  return versions;
}

const RULES_PROMPT = `1. 不得有疗效断言或保证（如“保证”“根治”“立竿见影”“几天见效”“无副作用”），不得说明有效率或任何百分比。
2. 不得用专家、兽医、技术员、研究机构、用户（如“养殖户都在用”“隔壁老王用了”）的名义或形象推荐、证明。
3. 不得用“最好、第一、唯一、首选”等绝对化或评比用语，不得贬低或对比同类产品。
4. 产品的功能主治不得超出说明书范围，不得提说明书以外的疾病名称。
5. 用法用量、休药期如需提到，必须与给定原文一字不差。
6. 口语化，像养殖户之间聊天，短句，适合配音朗读；不要用“本品”“该产品”。
7. 开头 3 秒要能留住人。`;

function factsOf(product) {
  return product ? [
    `产品全称：${product.name}`, `文案里的简称：${product.short}`, `产品类型：${product.type}`, `适用动物：${product.animals}`,
    `功能主治（只能在这个范围内说）：${product.indication}`, `用法用量（如提到必须一字不差照抄）：${product.usage}`,
    `休药期（如提到必须一字不差照抄）：${product.withdrawal}`, `规格：${product.spec}`, `可以讲的卖点：${product.sellingPoints || '无'}`,
    product.banned ? `企业额外禁用的词：${product.banned}` : ''
  ].filter(Boolean).join('\n') : '本条不讲具体产品。';
}

const LEARN_NAMES = { open: '开头方式', order: '段落顺序和每段的作用', syntax: '句式（反问、比例、自问自答、口诀等）', tone: '口吻和句子长短', ending: '结尾的引导方式（赠品、限时等）' };
function skeletonPrompt(sk, learn) {
  const want = (learn && learn.length ? learn : ['open', 'order', 'syntax', 'tone']).map(k => LEARN_NAMES[k]).filter(Boolean);
  return `请仿照下面这篇参考文案的骨架来写。只学「怎么说」，不学「说了什么」。
要学的方面：${want.join('、')}。没列出的方面不要刻意模仿。
骨架（每段的作用和写法）：
${(sk.segments || []).map((x, i) => `${i + 1}. ${x.role}｜作用：${x.purpose}｜写法：${x.technique}｜约 ${x.chars} 字`).join('\n')}
整体：${sk.overall || ''}
绝对不要借用参考文案里的具体内容：产品名、功效说法、数据、案例、亲身经历都不要出现；违规的写法即使骨架里有，也要换成合规的说法。产品段落一律用上面「产品资料」里的信息。
每个版本的 paragraphs 按骨架的段落来分，role 用骨架里的段落名。各版本之间用词要不同，也不要和参考文案用相同的句子。`;
}

// 把一篇参考文案拆成骨架
export async function skeleton(cfg, text) {
  if (!cfg.apiKey) return mockSkeleton(text);
  const raw = await chat(cfg, [
    { role: 'system', content: `你是短视频文案分析师。把用户给的口播文案拆成骨架，只分析「怎么说」。只输出 JSON：
{"segments":[{"role":"段落名，2–5 个字，如 开头/点出问题/亲历佐证/方法/产品/结尾","purpose":"这一段起什么作用","technique":"具体写法，引用原文里的关键句式，如“你以为……？错了！”","chars":这一段大约多少字}],
"overall":"一句话说整体口吻、节奏、平均句长、全文字数",
"avoid":[{"text":"原文里不能借用的具体内容","reason":"为什么不能借用，如：别家产品名 / 兽药广告不能说功效保证或有效率 / 不能用用户名义证明效果 / 具体经历和数据不能照搬"}]}
avoid 里要列出原文中出现的产品名、功效承诺、有效率或数字承诺、用他人名义的证明、具体案例和亲身经历。` },
    { role: 'user', content: text }
  ], { json: true });
  const d = parseJson(raw);
  if (!Array.isArray(d.segments) || !d.segments.length) throw new Error('没能拆出骨架，请检查参考文案后再试');
  return { segments: d.segments.map(x => ({ role: String(x.role || ''), purpose: String(x.purpose || ''), technique: String(x.technique || ''), chars: Number(x.chars) || 0 })), overall: String(d.overall || ''), avoid: (d.avoid || []).map(a => ({ text: String(a.text || ''), reason: String(a.reason || '') })) };
}

// 企业自己的文案：系统已经按句切好，AI 只判断每一句的作用，不改字
export async function labelRoles(cfg, sentences, product) {
  const guess = (x, i) => guessRole(x, i, product);
  if (!cfg.apiKey || !sentences.length) return sentences.map(guess);
  try {
    const raw = await chat(cfg, [
      { role: 'system', content: '你给短视频口播文案的每一句标注作用。可选：开头、痛点、知识点、产品、用法、企业实力、结尾。只输出 JSON：{"roles":["开头","痛点",...]}，数量和句子数量完全一样，顺序一致。' },
      { role: 'user', content: (product ? `（产品名：${product.short || product.name}）\n` : '') + sentences.map((x, i) => `${i + 1}. ${x}`).join('\n') }
    ], { json: true });
    const roles = parseJson(raw).roles;
    if (Array.isArray(roles) && roles.length === sentences.length) return roles.map(String);
  } catch {}
  return sentences.map(guess);
}
export function guessRole(s, i, product) {
  if (/小黄车|下单|点击|私信|关注|评论区/.test(s)) return '结尾';
  if (/用法|混饮|拌料|每\s*\d|连用|休药/.test(s)) return '用法';
  if (/工厂|车间|生产线|企业|品牌/.test(s)) return '企业实力';
  if (product && [product.short, product.name].some(n => n && s.includes(n))) return '产品';
  if (i === 0) return '开头';
  if (/第一|第二|记住|方法|办法|技巧/.test(s)) return '知识点';
  return '痛点';
}

// 合规改写：只改有问题的那几句
export async function fixSentences(cfg, items, product) {
  if (!cfg.apiKey) return items.map(x => ({ ...x, fixed: x.text.replace(/立竿见影|药到病除|保证|根治|彻底解决/g, '可以试试').replace(/[，,]?\s*(养殖户都在用|大家都说好|专家推荐|兽医推荐|好评如潮)/g, '').replace(/最好|第一|首选|唯一/g, '') }));
  const raw = await chat(cfg, [
    { role: 'system', content: `你是兽药广告合规编辑。下面每一句都有违规的说法（已注明）。只改掉违规的部分，其余字尽量不动，口吻不变。规则：\n${RULES_PROMPT}\n${product ? `用法用量原文：${product.usage}；休药期原文：${product.withdrawal}；功能主治：${product.indication}` : ''}\n只输出 JSON：{"fixed":["改后的第1句",...]}，数量与输入一致。` },
    { role: 'user', content: items.map((x, i) => `${i + 1}. ${x.text}（问题：${x.issues.join('；')}）`).join('\n') }
  ], { json: true });
  const f = parseJson(raw).fixed || [];
  return items.map((x, i) => ({ ...x, fixed: String(f[i] || x.text) }));
}

// AI 审读：关键词查不出来的换说法（比如「百分之九十都好了」「用了就不用再操心」），按法规意思再看一遍
export async function reviewCompliance(cfg, { text, product, nature }) {
  if (!cfg.apiKey) return { items: [], mock: true };
  const raw = await chat(cfg, [
    { role: 'system', content: `你是兽药广告合规审核员，按《兽药广告审查发布规定》和《广告法》逐句审读下面这条短视频文案。关键词检查已经做过了，你重点找换了说法、意思上违规的地方：变相保证疗效或安全、变相说有效率或治愈率、借养殖户/专家/机构名义推荐、绝对化或暗示最好、贬低同类、超出说明书的适应症、和说明书不一致的用法用量或休药期、诱导超量或不按疗程用药。没把握的不要报。规则：\n${RULES_PROMPT}\n${product ? `产品：${product.name}；适应症：${product.indication || ''}；用法用量：${product.usage || ''}；休药期：${product.withdrawal || ''}` : ''}\n只输出 JSON：{"items":[{"level":"red 或 amber","quote":"原文里有问题的那几个字","problem":"一句话说明问题","suggest":"建议改成的说法"}]}，没问题就输出 {"items":[]}，最多 6 条。` },
    { role: 'user', content: text }
  ], { json: true, temperature: 0.2 });
  const items = (parseJson(raw).items || []).filter(x => x && x.quote && x.problem).slice(0, 6).map(x => ({ level: x.level === 'red' ? 'red' : 'amber', quote: String(x.quote).slice(0, 40), problem: String(x.problem).slice(0, 80), suggest: String(x.suggest || '').slice(0, 80) }));
  return { items };
}

// 参考视频转文字（通义千问语音识别，最长 5 分钟、10MB）
export async function asr(cfg, audioFile) {
  if (!cfg.apiKey) throw new Error('模拟模式下不能转文字，请先在「设置」里填写 AI 服务密钥');
  const b64 = fs.readFileSync(audioFile).toString('base64');
  const r = await post(cfg, '/compatible-mode/v1/chat/completions', {
    model: cfg.asrModel || 'qwen3-asr-flash', stream: false,
    messages: [{ role: 'user', content: [{ type: 'input_audio', input_audio: { data: `data:audio/mpeg;base64,${b64}` } }] }],
    asr_options: { enable_itn: true }
  });
  const t = r.choices?.[0]?.message?.content;
  return (Array.isArray(t) ? t.map(x => x.text || '').join('') : String(t || '')).trim();
}

// 看素材的几帧画面，建议分类、标签，并检查风险
export async function looksAt(cfg, jpgFiles, { cats, hint }) {
  if (!cfg.apiKey || !jpgFiles.length) return null;
  const content = jpgFiles.slice(0, 3).map(f => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') } }));
  content.push({ type: 'text', text: `这是兽药企业短视频素材的几帧画面${hint ? `（上传时选的大类：${hint}）` : ''}。请判断：
1. 分类，从这些里选一个「大类/小类」：${cats.map(c => c.subs.map(s => `${c.name}/${s}`).join('、')).join('；')}
2. 画面里的动物：鸡、鸭、猪、牛、羊，或者没有
3. 3–6 个标签，写画面里看得到的东西（如 水线、雏鸡、料槽、技术员、瓶身）
4. 风险：画面里有没有病死或明显病态的畜禽（精神萎靡、羽毛松乱、腹泻、伤口等）、血腥、别家品牌 logo、可辨认的人脸。兽药广告不宜出现病态畜禽。
只输出 JSON：{"cat":"大类","sub":"小类","animal":"鸡","tags":["..."],"risk":true/false,"note":"有风险时用一句话说明，没有就空"}` });
  const r = await post(cfg, '/compatible-mode/v1/chat/completions', { model: cfg.visionModel || 'qwen-vl-plus', messages: [{ role: 'user', content }] });
  try { return parseJson(r.choices?.[0]?.message?.content || ''); } catch { return null; }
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

// 配音：按音色库里的音色合成一句，返回本地音频文件路径。voice 是音色库的一条
export async function tts(cfg, text, voice, outFile) {
  if (!cfg.apiKey) {
    // 模拟模式：生成与文字长度相当的静音，保证后面的合成流程能跑通
    const secs = Math.max(1.5, text.replace(/\s/g, '').length / 4.5);
    await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', secs.toFixed(2), outFile]);
    return outFile;
  }
  const entry = typeof voice === 'string' || !voice ? findVoice([], voice || cfg.voice) : voice;
  await synth(cfg, entry, text, outFile);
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

function mockSkeleton(text) {
  const sents = text.split(/(?<=[。！？!?])/).map(x => x.trim()).filter(Boolean);
  const names = ['开头', '点出问题', '展开', '方法', '产品', '结尾'];
  const per = Math.max(1, Math.ceil(sents.length / names.length));
  const segments = [];
  for (let i = 0; i < sents.length; i += per) {
    const chunk = sents.slice(i, i + per).join('');
    segments.push({ role: names[Math.min(segments.length, names.length - 1)], purpose: '（模拟模式）这一段的作用', technique: '原句：' + chunk.slice(0, 18) + (chunk.length > 18 ? '……' : ''), chars: chunk.length });
  }
  const avoid = [...new Set(text.match(/\d+\s*天见效|有效率\s*\d+%?|\d+%|立竿见影|[一-龥]{2,4}(宝|灵|素|散|液)/g) || [])].map(t => ({ text: t, reason: /宝|灵|素|散|液/.test(t) ? '别家产品名' : '兽药广告不能说功效保证或有效率' }));
  return { segments, overall: `（模拟模式）全文约 ${text.length} 字。填写 Key 后由 AI 真实拆解。`, avoid };
}
function mockFromSkeleton(p, nature, sk, count, seed) {
  const base = mockScripts(p, nature, 0, 0, count, seed);
  return base.map(v => ({ title: v.title.replace('模拟文案', '模拟仿写'), paragraphs: sk.segments.map((g, i) => ({ role: g.role, text: (v.paragraphs[Math.min(i, v.paragraphs.length - 1)] || v.paragraphs[0]).text })).filter((x, i, a) => i === 0 || x.text !== a[i - 1].text) }));
}
