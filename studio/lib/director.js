// AI 导演：给素材写档案、读整篇文案出分镜表、从候选素材里挑镜头。没有 Key 时走模拟模式。
import fs from 'node:fs';
import { post, chat, parseJson, guessRole } from './ai.js';
import { CATS, ROLES, PROFILE, roleKey, roleName, SUB_HINTS } from './taxonomy.js';

export const VISION_FALLBACK = ['qwen3-vl-plus', 'qwen3.7-plus', 'qwen3.8-flash']; // qwen3-vl-flash、qwen-vl-max、qwen-vl-plus 已于 2026-10-10 下线
const pickOne = (v, list, dflt = '') => list.includes(v) ? v : dflt;
const pickMany = (v, list) => [...new Set((Array.isArray(v) ? v : []).map(String).filter(x => list.includes(x)))];
const ROLE_NAMES = ROLES.map(r => r.name);
const strip = s => String(s || '').replace(/\s+/g, '');

/* =========================================================
   素材档案：看几帧画面，填名称、简介、分类、镜头属性、可用方向、关键词、风险
   ========================================================= */
export function cleanProfile(d, { products = [] } = {}) {
  const cat = CATS.find(c => c.id === d.cat || c.name === d.cat);
  const sub = cat && cat.subs.includes(d.sub) ? d.sub : '';
  const prod = products.find(p => p.id === d.productId || p.name === d.product || p.short === d.product);
  return {
    name: String(d.name || '').slice(0, 40), desc: String(d.desc || '').slice(0, 200),
    cat: cat ? cat.id : '', sub, animal: pickOne(d.animal, ['鸡', '鸭', '猪', '牛', '羊'], ''), stage: String(d.stage || '').slice(0, 10),
    productId: cat?.id === 'product' && prod ? prod.id : null,
    shotSize: pickOne(d.shotSize, PROFILE.shotSize), camera: pickOne(d.camera, PROFILE.camera), time: pickOne(d.time, PROFILE.time),
    season: pickOne(d.season, PROFILE.season), people: pickOne(d.people, PROFILE.people),
    uses: pickMany(d.uses, ROLE_NAMES), useNote: String(d.useNote || '').slice(0, 80),
    tags: [...new Set((Array.isArray(d.tags) ? d.tags : String(d.tags || '').split(/[、,，\s]+/)).map(t => String(t).trim()).filter(Boolean))].slice(0, 15),
    risks: pickMany(d.risks, PROFILE.risks), riskNote: String(d.riskNote || '').slice(0, 80), quality: pickOne(d.quality, PROFILE.quality, '可用')
  };
}

export async function profile(cfg, jpgFiles, { fileName, duration, isImage, products = [] }) {
  if (!cfg.apiKey) return mockProfile({ fileName, duration, isImage, products });
  const content = jpgFiles.slice(0, 4).map(f => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(f).toString('base64') } }));
  content.push({ type: 'text', text: `这是兽药企业做短视频用的一段${isImage ? '图片' : `视频素材（${duration} 秒，上面是按时间顺序截的几帧）`}，文件名「${fileName}」。请给它写素材档案，供以后按文案自动配画面。
要求：
- name：按「动物·场景·动作·景别」命名，10–20 字，例如「肉鸡·水线饮水·近景」「产品·瓶身旋转·特写」
- desc：一两句话写画面里实际看得到的内容（主体、动作、环境、光线），不要猜看不到的东西
- cat / sub：从这些「大类/小类」里选：${CATS.map(c => `${c.id}=${c.name}（${c.subs.join('、')}）`).join('；')}
- animal：鸡、鸭、猪、牛、羊，没有就空；stage：生长阶段，如 雏鸡、肉鸡、蛋鸡、仔猪、育肥猪、母猪，看不出就空
- product：如果是产品包装或使用画面，并且能对上这些产品之一，就写产品名：${products.map(p => p.name).join('、') || '（无）'}；对不上就空
- shotSize：${PROFILE.shotSize.join('/')}；camera：${PROFILE.camera.join('/')}；time：${PROFILE.time.join('/')}；season：${PROFILE.season.join('/')}；people：${PROFILE.people.join('/')}
- uses：适合配哪类文案句子，可多选：${ROLE_NAMES.join('、')}（讲产品、用法的只适合产品画面；痛点只能配正常状态的画面）
- useNote：一句话写适合讲什么内容，如「讲饮水管理、水温、水线清洁」
- tags：5–12 个关键词，写画面里看得到的东西和能搜到它的词
- risks：从这些里选出画面里确实存在的：${PROFILE.risks.join('、')}；兽药广告不宜出现病态畜禽；riskNote 用一句话说明，没有就空
- quality：${PROFILE.quality.join('/')}（清晰稳定=好，有轻微抖动或模糊=可用，明显问题=凑合）
只输出 JSON：{"name":"","desc":"","cat":"","sub":"","animal":"","stage":"","product":"","shotSize":"","camera":"","time":"","season":"","people":"","uses":[],"useNote":"","tags":[],"risks":[],"riskNote":"","quality":""}` });
  // 业务空间 Key 不一定开通了每个视觉模型：设置里的模型没权限时，自动换下一个试，用通的记住
  const models = [...new Set([cfg.visionWorking, cfg.visionModel, cfg.visionBackup, ...VISION_FALLBACK].filter(Boolean))];
  const denied = [];
  for (const model of models) {
    try {
      const r = await post(cfg, '/compatible-mode/v1/chat/completions', { model, messages: [{ role: 'user', content }], temperature: 0.3 });
      cfg.visionWorking = model;
      return { ...cleanProfile(parseJson(r.choices?.[0]?.message?.content || ''), { products }), _model: model };
    } catch (e) {
      if (!/403|404|access denied|not exist|does not exist|model_not_found|Model not|InvalidModel|not supported|unsupported/i.test(e.message)) throw e;
      denied.push(model);
    }
  }
  throw new Error(`看画面的模型都用不了（试了 ${denied.join('、')}）。你的百炼 Key 是「业务空间」的 Key 时，要在百炼控制台 → 业务空间 → 模型授权里，把其中一个视觉模型（推荐 qwen3-vl-plus）加进这个空间；或者换成主账号的 Key。`);
}

function mockProfile({ fileName, duration, isImage, products }) {
  const n = fileName.replace(/\.[^.]+$/, '');
  const prod = products.find(p => n.includes(p.short || '##') || /产品|瓶|包装|product/i.test(n));
  const hit = SUB_HINTS.find(([re]) => re.test(n));
  const cat = prod ? 'product' : hit ? (CATS.find(c => c.subs.includes(hit[1]))?.id || 'farm') : 'farm';
  const sub = prod ? '外观包装' : hit ? hit[1] : '舍内全景';
  return cleanProfile({
    name: `${prod ? '产品' : '鸡'}·${sub}·${isImage ? '图片' : '中景'}`, desc: `（模拟模式，填 Key 后由 AI 看画面写）文件「${n}」，${isImage ? '一张图片' : `${duration} 秒的视频`}。`,
    cat, sub, animal: prod ? '' : '鸡', product: prod?.name, shotSize: '中景', camera: isImage ? '固定' : '手持', time: '白天', season: '看不出', people: '无人',
    uses: prod ? ['产品', '用法', '结尾'] : ['开头', '痛点', '知识点'], useNote: prod ? '讲产品、用法用量' : `讲${sub}相关的养殖管理`,
    tags: [sub, prod ? '包装' : '鸡舍', '实拍'], risks: [], quality: '可用'
  }, { products });
}

/* =========================================================
   分镜表：读整篇文案，按意思切成镜头，每个镜头写清要什么画面
   ========================================================= */
export async function storyboard(cfg, { paragraphs, product, nature, map, libSummary }) {
  const full = paragraphs.map(p => p.text).join('');
  if (!cfg.apiKey) return mockStoryboard(paragraphs, false, product);
  const sys = `你是兽药企业短视频的分镜师。先通读整篇口播文案，理解它在讲什么、每一句起什么作用，再把它切成镜头，并写出每个镜头需要什么画面。
切镜头的规则：
1. 按意思切，不死按标点：每个镜头约 2–6 秒（口播每秒约 4.5 个字，就是 9–27 个字）。太长的句子在逗号处拆成两个镜头；很短、意思连着的两句可以合成一个镜头。
2. 所有镜头的 text 按顺序拼起来，必须和原文一字不差（标点也算），不能增删改任何字。
3. role 是这个镜头在整篇里起的作用，你自己通读全文后判断，从这些里选：${ROLE_NAMES.join('、')}。文案前面如果有【】标签，那只是写文案时的参考，以你的判断为准。
4. cat/sub 是这个镜头最该用的素材「大类/小类」：${CATS.map(c => `${c.id}=${c.name}（${c.subs.join('、')}）`).join('；')}。企业设定的「段落作用→先找的大类」：${Object.entries(map || {}).map(([k, v]) => `${roleName(k)}→${CATS.find(c => c.id === v[0])?.name}`).join('，')}。一般按这个来，画面意思明显需要别的类可以换。
5. visual：用一句话写这个镜头要看到什么（主体、动作、环境），20–40 字，要具体到能拍出来或能生成出来；按真实养殖场实拍来写，只写看得到的东西，不要写光影、氛围、虚化、电影感这类修饰。
6. needProduct：讲产品本身、包装、用法用量、兑水拌料的镜头写 true，这类镜头只能用真实产品画面。
7. 不能要病态、死亡、伤口画面（讲问题时用正常状态的画面，比如巡栏观察、饮水管理）；不能用专家、兽医形象做推荐。
8. keywords：3–6 个用来在素材库里搜画面的词。
${libSummary ? `素材库现在有：${libSummary}。画面要求尽量落在库里有的东西上，确实需要的也可以写库里没有的。\n` : ''}只输出 JSON：{"shots":[{"text":"","role":"","cat":"","sub":"","visual":"","shotSize":"近景","needProduct":false,"keywords":[]}]}`;
  const user = `${product ? `产品：${product.name}；适用动物：${product.animals || ''}；功能主治：${product.indication || ''}\n` : ''}视频性质：${{ kepu: '科普', yinliu: '引流', daihuo: '带货' }[nature] || '带货'}\n文案：\n${paragraphs.map(p => (p.role ? `【${p.role}】` : '') + p.text).join('\n')}`;
  const raw = await chat(cfg, [{ role: 'system', content: sys }, { role: 'user', content: user }], { json: true, temperature: 0.3 });
  const shots = (parseJson(raw).shots || []).filter(x => strip(x.text));
  if (!shots.length || strip(shots.map(x => x.text).join('')) !== strip(full)) return { ...mockStoryboard(paragraphs, true, product), fallback: 'AI 切的镜头和原文对不上，改按句子切' };
  return { shots: shots.map(x => cleanShot(x)) };
}
function cleanShot(x) {
  const cat = CATS.find(c => c.id === x.cat || c.name === x.cat);
  return { text: String(x.text).trim(), role: ROLE_NAMES.includes(x.role) ? x.role : roleName(roleKey(x.role)), visual: String(x.visual || '').slice(0, 80),
    want: { cat: cat ? cat.id : '', sub: cat && cat.subs.includes(x.sub) ? x.sub : '' }, shotSize: pickOne(x.shotSize, PROFILE.shotSize), needProduct: !!x.needProduct,
    keywords: (Array.isArray(x.keywords) ? x.keywords : []).map(String).filter(Boolean).slice(0, 8) };
}
// 模拟模式（或 AI 切错时）：按句子切，画面要求按关键词猜
function mockStoryboard(paragraphs, quiet, product) {
  const shots = [];
  let n = 0;
  for (const p of paragraphs) for (const s of String(p.text).split(/(?<=[。！？!?；;])/).map(x => x.trim()).filter(Boolean)) {
    const last = shots[shots.length - 1];
    const role = p.role || guessRole(s, n++, product);
    if (last && last.role === role && strip(s).length < 8) { last.text += s; continue; }
    const hint = SUB_HINTS.find(([re]) => re.test(s));
    const rk = roleKey(role), prodish = rk === 'product' || rk === 'usage';
    shots.push({ text: s, role, visual: quiet ? '' : `（模拟）${prodish ? '产品包装或使用演示' : hint ? hint[1] + '相关的养殖画面' : '正常状态的养殖场景'}`,
      want: { cat: '', sub: hint ? hint[1] : '' }, shotSize: '', needProduct: prodish, keywords: hint ? [hint[1]] : [] });
  }
  return { shots, mock: !quiet };
}

/* =========================================================
   挑镜头：每个镜头给几条候选素材的档案，让 AI 选最合适的一条并说明理由
   ========================================================= */
const card = (m, k) => `${k}｜${m.name}｜${m.desc || ''}｜${CATS.find(c => c.id === m.cat)?.name || ''}${m.sub ? '/' + m.sub : ''}｜${m.shotSize || ''}${m.camera ? '·' + m.camera : ''}｜适合：${(m.uses || []).join('、')}${m.useNote ? '（' + m.useNote + '）' : ''}｜${(m.tags || []).slice(0, 8).join(' ')}｜${m.type === 'video' ? m.duration + '秒' : '图片'}`;
export async function pickShots(cfg, shots, cands) {
  if (!cfg.apiKey) return shots.map((s, i) => cands[i].length ? { pick: 0, reason: '按分类、标签和可用方向匹配（模拟模式，填 Key 后由 AI 读素材档案来挑）' } : { pick: -1, reason: '' });
  const blocks = shots.map((s, i) => `镜头${i + 1}【${s.role}】${s.text}\n画面要求：${s.visual || '（无）'}${s.needProduct ? '（必须是真实产品画面）' : ''}\n候选：\n${cands[i].map((c, k) => card(c.m, String.fromCharCode(65 + k))).join('\n') || '（没有候选）'}`).join('\n\n');
  const raw = await chat(cfg, [
    { role: 'system', content: `你是短视频剪辑师。下面每个镜头都给了口播文字、画面要求和几条候选素材（编号｜名称｜简介｜分类｜景别运镜｜适合配什么｜关键词｜时长）。为每个镜头选一条画面最贴合口播意思的素材。
规则：画面要和这句话讲的内容对得上，其次看画面要求；相邻镜头尽量不要选同一条素材；整条视频里同一条素材尽量只用一次（产品素材除外）；候选里没有一条对得上的，pick 写 "无"。
reason 用一句话写为什么选它（如「讲水温，选水线饮水近景」），没选写为什么都不合适。
只输出 JSON：{"picks":[{"shot":1,"pick":"A","reason":""}]}` },
    { role: 'user', content: blocks }
  ], { json: true, temperature: 0.2 });
  const picks = parseJson(raw).picks || [];
  return shots.map((s, i) => {
    const p = picks.find(x => Number(x.shot) === i + 1) || picks[i] || {};
    const code = String(p.pick || '').trim().toUpperCase();
    const k = /^[A-Z]$/.test(code) ? code.charCodeAt(0) - 65 : -1;
    return { pick: k >= 0 && k < cands[i].length ? k : -1, reason: String(p.reason || '').slice(0, 60) };
  });
}
