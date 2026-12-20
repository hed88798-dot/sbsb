// AI 场景：写画面描述 → 万相文生图出首帧 → 万相图生视频。没有 Key 时用本地画面模拟，流程照样能跑通。
import fs from 'node:fs';
import { run } from './ff.js';
import * as h3 from './h3.js';
import { chat } from './ai.js';
import { buildH3Prompt } from './h3prompt.js';

const BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com'; // 只在本地测试时改
export const FRAME_SIZE = '1008*1792'; // 首帧统一裁成竖屏 9:16

async function call(cfg, method, url, body, headers = {}) {
  const res = await fetch(BASE + url, {
    method, headers: { 'Authorization': `Bearer ${cfg.apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || j?.code) throw new Error(`万相接口返回错误（${res.status}）：${j?.message || j?.code || text.slice(0, 200)}`);
  return j;
}
async function download(url, out) {
  const r = await fetch(url, { signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error(`下载失败（${r.status}）`);
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
}

// 1. 根据这一句文案写画面描述（给文生图）和镜头运动（给图生视频）
export async function describe(cfg, { text, role, product, catName, sub, animal, visual }) {
  const fallback = mockDescribe({ text, catName, sub, animal });
  if (!cfg.apiKey) return fallback;
  try {
    const raw = await chat(cfg, [
      { role: 'system', content: `你给兽药企业的竖屏短视频写 B-roll 画面描述。根据口播的一句话，设计一个真实、干净、能配这句话的画面。
要求：${DOC_STYLE}；描述里只写看得到的东西，不要写「柔光」「光影」「氛围」「虚化」「质感」这类摄影修饰词；画面里不要出现文字、字幕、logo、品牌包装、人脸特写；动物必须健康、精神好，绝对不要出现病态、死亡、伤口、粪便、血迹；不要出现兽医、专家、白大褂；不要出现药瓶药盒（产品画面另有素材）。
只输出 JSON：{"prompt":"给文生图的中文描述，60–120 字，写清楚场景、主体、动作、景别、竖构图，末尾加上：手机实拍，纪实风格","motion":"给图生视频的镜头运动，20–40 字，如 镜头缓慢向前推进，鸡群低头喝水，水线微微晃动"}` },
      { role: 'user', content: `口播这一句：${text}\n段落作用：${role || ''}\n${visual ? `分镜表里这个镜头的画面要求：${visual}（按这个来写）\n` : ''}希望的素材分类：${catName}${sub ? ' / ' + sub : ''}\n动物：${animal || (product?.animals || '不限')}` }
    ], { json: true });
    const d = JSON.parse(raw.match(/\{[\s\S]*\}/)?.[0] || raw);
    return { prompt: String(d.prompt || fallback.prompt), motion: String(d.motion || fallback.motion) };
  } catch { return fallback; }
}
function mockDescribe({ text, catName, sub, animal }) {
  const a = animal || '鸡';
  const place = a === '猪' ? '干净明亮的猪舍' : '干净明亮的鸡舍';
  return {
    prompt: `手机实拍，纪实风格，竖构图，${place.replace('干净明亮的', '普通的')}，${sub || catName || '养殖场景'}，健康的${a === '猪' ? '育肥猪' : '肉鸡'}，舍内日常光线，中景，背景清楚，没有文字和标志。（模拟模式：填 Key 后由 AI 按这句话写：${text.slice(0, 20)}）`,
    motion: '固定机位，动物自然走动、低头喝水吃料'
  };
}

// AI 生成素材：把企业随手写的描述润色成一段给视频模型的提示词（画面 + 镜头运动）
export const NEGATIVE = '文字，字幕，水印，logo，品牌标志，病死动物，病态，伤口，血迹，粪便，白大褂，药瓶特写，模糊，变形，画面闪烁，电影感，广告大片，艺术滤镜，背景虚化，光斑，丁达尔光，过度调色';
// 兽药电商视频最要紧的是真实：所有画面都按「养殖场里随手实拍」来写
// H3 是「声音画面一起生成」的模型：提示词里像句子的话，画面里有人时会被人念出来、还配上字幕。每个视频提示词都要说清楚没人说话
export const QUIET = '全片没有台词、没有旁白，画面里的人不开口说话，只有现场环境声';
export const DOC_STYLE = '纪实实拍：像养殖户或技术员用手机、固定机位在真实养殖场里随手拍的视频；普通日常光线（舍内灯光或阴天自然光），不打光、不逆光、不要光斑和光束；正常景深，背景清楚不虚化；不调色，不要电影感、广告大片感；场景和物品就是普通养殖场里真实的样子，可以有点杂乱，不摆拍';
export async function polish(cfg, { text, catName, sub, animal, productName }) {
  const raw = String(text || '').trim();
  const fallback = `手机实拍，纪实风格，竖构图。${raw}。${animal ? '画面中的' + animal + '健康、精神好。' : ''}养殖场日常光线，背景清楚不虚化，没有文字和标志。固定机位或手持轻微晃动，主体有自然的小动作。`;
  if (!cfg.apiKey) return { prompt: fallback + '（模拟模式：填 Key 后由 AI 润色）', mock: true };
  const out = await chat(cfg, [
    { role: 'system', content: `你是短视频 B-roll 素材的提示词编辑。把用户对画面的简单描述，润色成一段给 AI 视频模型的中文提示词，用于畜禽养殖、兽药企业的竖屏短视频。
要求：80–200 字；写清楚 场景、主体、动作、景别、镜头运动（优先 固定机位、手持跟拍、缓慢推进），竖构图；风格必须是${DOC_STYLE}；不要写「柔光」「光影」「氛围」「虚化」「电影感」「质感」这类修饰词；动物必须健康、精神好；不要出现文字、字幕、logo、品牌包装、人脸特写、兽医或专家形象、白大褂、病态或死亡的动物、伤口血迹；保留用户描述里的关键要素，不要加用户没提的产品名。
只输出润色后的提示词本身，不要解释，不要加引号。` },
    { role: 'user', content: `用户描述：${raw}${catName ? `\n素材分类：${catName}${sub ? ' / ' + sub : ''}` : ''}${animal ? `\n动物：${animal}` : ''}${productName ? `\n（这是「${productName}」的产品素材，产品外观以用户描述为准）` : ''}` }
  ]);
  return { prompt: out.trim().replace(/^["“]|["”]$/g, ''), mock: false };
}

// 数字人底片的画面描述润色：人要正对镜头、嘴不被挡、不说话、动作小，后面才能对口型
export async function polishAvatar(cfg, { text, scene, pose, action, shot, duration }) {
  const raw = String(text || '').trim() || `${scene || '养殖场'}，${pose || '站着'}，${action || '讲解'}，${shot || '半身'}`;
  const fallback = `${shot || '半身'}，固定机位。地点：${scene || '养殖场'}，日常光线，背景清楚。人物${pose || '站着'}，正对镜头，${raw}。动作幅度小，安静看着镜头，偶尔点头眨眼。`;
  if (!cfg.apiKey) return { prompt: fallback + '（模拟模式：填 Key 后由 AI 润色）', mock: true };
  const out = await chat(cfg, [
    { role: 'system', content: `你是数字人底片的提示词编辑。底片是一段${duration || 10}秒的竖屏真人视频，之后会把人的嘴型换成配音，所以：人物必须正对或接近正对镜头、脸和嘴始终清楚没遮挡、不说话、动作幅度小、镜头固定或极慢推进，不能转身、走出画面、低头太久。
把用户的简单描述润色成一段 60–160 字的中文画面描述，写清楚：地点和背景、景别、人物姿势和手上动作、光线（日常自然光）、镜头怎么拍。风格是手机实拍、纪实。不要写人物长相和衣服（参考照片会定），不要写台词，不要出现引号，不要写「柔光」「电影感」之类的词。只输出描述本身。` },
    { role: 'user', content: `用户描述：${raw}${scene ? `\n地点：${scene}` : ''}${pose ? `\n姿势：${pose}` : ''}${action ? `\n在做什么：${action}` : ''}${shot ? `\n景别：${shot}` : ''}` }
  ]);
  return { prompt: out.trim().replace(/^["“]|["”]$/g, ''), mock: false };
}

// 用描述直接生成数字人底片：把简单描述润色成「人 + 场景 + 机位」的画面描述（不说话、正对镜头，后面要对口型）
export async function polishNewPresenter(cfg, { text, gender, duration }) {
  const raw = String(text || '').trim() || (gender === '女' ? '四十岁左右的河南养殖户大姐，在鸡舍门口' : '四十多岁的河南农村技术员大哥，在猪场门口');
  const fallback = `${raw}。中国人，朴实亲切，穿日常工作服，半身，正对镜头，脸和嘴清楚没遮挡。背景是养殖场，日常自然光，背景清楚。固定机位，人物安静站着看镜头，偶尔点头眨眼，动作幅度小。`;
  if (!cfg.apiKey) return { prompt: fallback + '（模拟模式：填 Key 后由 AI 润色）', mock: true };
  const out = await chat(cfg, [
    { role: 'system', content: `你是数字人底片的提示词编辑。要直接用 AI 生成一段${duration || 10}秒的竖屏视频，里面这个人就是兽药企业短视频的出镜人物，面向中原地区养殖户，要接地气、可信，不像明星或广告模特。之后会把嘴型换成配音，所以：人物正对或接近正对镜头、脸和嘴始终清楚没遮挡、不说话、动作幅度小、镜头固定。
把用户的简单描述润色成一段 100–180 字的中文画面描述，写清楚：年龄、性别、长相气质（朴实、亲切）、发型、穿着（日常工作服、夹克、马甲之类，不要白大褂、不要医生护士装扮、不要西装领带）、景别（半身或中近景）、地点和背景（养殖场、鸡舍、猪舍门口、农村院子等，背景清楚）、光线（日常自然光）、手上姿势、机位（固定）。手机实拍、纪实质感。不要写台词，不要出现引号和文字标志。只输出描述本身。` },
    { role: 'user', content: `用户描述：${raw}${gender ? `\n性别：${gender}` : ''}` }
  ]);
  return { prompt: out.trim().replace(/^["“]|["”]$/g, ''), mock: false };
}

// 文生视频：MiniMax H3（AutoDL.Art）直接按提示词生成。都没填（既没百炼 Key 也没 AutoDL 令牌）时走模拟
const videoMock = cfg => !cfg.autodlToken && !cfg.apiKey;
export async function submitT2V(cfg, { prompt, duration, resolution }) {
  if (videoMock(cfg)) return { taskId: 'mock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), mock: true };
  // 中文描述转成 H3 官方格式的英文再提交（只写想看到的，不写「不要」）
  const r = await h3.submit(cfg, 't2v', { prompt: await buildH3Prompt(cfg, { zh: prompt, mode: 't2v', kind: 'broll' }), duration, resolution });
  return { taskId: r.taskId, mock: false, seconds: r.seconds };
}

// 2. 画首帧：MiniMax-H3-Image（MiniMax 官方接口，同步返回图片地址），存成 1008×1792 的 jpg
// 文档：https://platform.minimax.cn/docs/api-reference/image-generation-h3-generations
const MINIMAX_BASE = process.env.MINIMAX_BASE || 'https://api.minimax.cn';
export async function makeFrame(cfg, prompt, outJpg, seed = 0) {
  if (!cfg.minimaxKey) {
    if (cfg.apiKey || cfg.autodlToken) throw new Error('还没填 MiniMax 的 Key：设置 → AI 视频 → MiniMax Key（画首帧用）');
    await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', `gradients=s=1008x1792:n=3:seed=${seed % 100000}:speed=0.01`, '-frames:v', '1', outJpg]);
    return { mock: true };
  }
  const res = await fetch(MINIMAX_BASE + '/v1/images/generations', {
    method: 'POST', headers: { Authorization: `Bearer ${cfg.minimaxKey.replace(/^Bearer\s+/i, '')}`, 'Content-Type': 'application/json' },
    // 关掉 MiniMax 自带的提示词增强（它会把描述扩写成广告大片）；1K 档就够当首帧，比 1080×1920 省钱
    body: JSON.stringify({ model: cfg.frameModel || 'MiniMax-H3-Image', prompt: `${prompt}\n${DOC_STYLE}。竖屏构图。画面里不要出现：${NEGATIVE}`, disable_prompt_enhanced: true, aspect_ratio: '9:16', area: '1K', n: 1, response_format: 'url', output_format: 'jpeg' }),
    signal: AbortSignal.timeout(600000) // 官方建议客户端至少等 600 秒；接口不幂等，不自动重试
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  const item = j?.data?.[0];
  if (!res.ok || !item?.url) {
    const msg = item?.error?.message || j?.error?.message || j?.base_resp?.status_msg || j?.message || text.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error(`MiniMax Key 不对或没有权限（${res.status}）：${msg}`);
    throw new Error(`MiniMax 画首帧失败（${res.status}）：${msg}`);
  }
  const tmp = outJpg + '.src';
  await download(item.url, tmp);
  await run(cfg.ffmpeg, ['-y', '-i', tmp, '-vf', 'scale=1008:1792:force_original_aspect_ratio=increase,crop=1008:1792', '-q:v', '3', outJpg]);
  fs.unlinkSync(tmp);
  return { mock: false };
}

// 3. 用一张图（首帧或产品图）生成视频：MiniMax H3（AutoDL.Art）
export async function submitVideo(cfg, { frameJpg, motion, duration, resolution }) {
  if (videoMock(cfg)) return { taskId: 'mock_' + Date.now(), mock: true };
  const r = await h3.submit(cfg, 'i2v', { prompt: await buildH3Prompt(cfg, { zh: `画面就是参考图里的场景，在它的基础上：${motion}`, mode: 'i2v', kind: 'broll' }), duration, imageFile: frameJpg, resolution });
  return { taskId: r.taskId, mock: false, seconds: r.seconds };
}

// 数字人底片：人物照（+ 产品图）当参考图，按写好的提示词生成一段人对着镜头的视频
export async function submitVideoRefs(cfg, { imageFiles, prompt, duration, resolution }) {
  if (videoMock(cfg)) return { taskId: 'mock_' + Date.now() + Math.random().toString(36).slice(2, 5), mock: true };
  const r = await h3.submit(cfg, 'clip', { prompt, duration, imageFiles, resolution });
  return { taskId: r.taskId, mock: false, seconds: r.seconds };
}

// 4. 查任务。完成后把视频下载到本地
export async function checkVideo(cfg, scene, outMp4) {
  if (scene.taskId.startsWith('mock_')) {
    if (Date.now() - scene.submittedAt < 6000) return { status: 'RUNNING' };
    if (!scene.frameAbs || !fs.existsSync(scene.frameAbs)) {
      // 模拟文生视频：一段流动的色块
      await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', `gradients=s=720x1280:n=4:seed=${Date.now() % 100000}:speed=0.02:r=30`, '-t', String(scene.duration), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', outMp4]);
      return { status: 'SUCCEEDED' };
    }
    const frames = Math.round(scene.duration * 30);
    await run(cfg.ffmpeg, ['-y', '-loop', '1', '-i', scene.frameAbs, '-t', String(scene.duration), '-vf',
      `scale=1134:2016,zoompan=z='min(1+0.1*on/${frames},1.1)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=720x1280:fps=30`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', outMp4]);
    return { status: 'SUCCEEDED' };
  }
  return h3.check(cfg, scene.taskId, outMp4);
}
