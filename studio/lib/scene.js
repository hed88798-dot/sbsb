// AI 场景：写画面描述 → 万相文生图出首帧 → 万相图生视频。没有 Key 时用本地画面模拟，流程照样能跑通。
import fs from 'node:fs';
import { run } from './ff.js';
import { chat } from './ai.js';

const BASE = 'https://dashscope.aliyuncs.com';
export const FRAME_SIZE = '1008*1792'; // 竖屏 9:16，总像素在 wan2.6 文生图允许的范围内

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
要求：写实摄影风格，像手机实拍的养殖场；光线自然；画面里不要出现文字、字幕、logo、品牌包装、人脸特写；动物必须健康、精神好，绝对不要出现病态、死亡、伤口、粪便、血迹；不要出现兽医、专家、白大褂；不要出现药瓶药盒（产品画面另有素材）。
只输出 JSON：{"prompt":"给文生图的中文描述，60–120 字，写清楚场景、主体、景别、光线、竖构图","motion":"给图生视频的镜头运动，20–40 字，如 镜头缓慢向前推进，鸡群低头喝水，水线微微晃动"}` },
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
    prompt: `写实摄影，竖构图，${place}，${sub || catName || '养殖场景'}，健康的${a === '猪' ? '育肥猪' : '肉鸡'}，自然光从窗户照进来，中景，画面干净，没有文字和标志。（模拟模式：填 Key 后由 AI 按这句话写：${text.slice(0, 20)}）`,
    motion: '镜头缓慢向前推进，动物自然走动，光影轻微变化'
  };
}

// AI 生成素材：把企业随手写的描述润色成一段给视频模型的提示词（画面 + 镜头运动）
export const NEGATIVE = '文字，字幕，水印，logo，品牌标志，病死动物，病态，伤口，血迹，粪便，白大褂，药瓶特写，模糊，变形，画面闪烁';
export async function polish(cfg, { text, catName, sub, animal, productName }) {
  const raw = String(text || '').trim();
  const fallback = `写实风格，竖构图，手机实拍质感。${raw}。${animal ? '画面中的' + animal + '健康、精神好。' : ''}自然光，画面干净，没有文字和标志。镜头缓慢推进，主体有自然的小动作。`;
  if (!cfg.apiKey) return { prompt: fallback + '（模拟模式：填 Key 后由 AI 润色）', mock: true };
  const out = await chat(cfg, [
    { role: 'system', content: `你是短视频 B-roll 素材的提示词编辑。把用户对画面的简单描述，润色成一段给 AI 视频模型的中文提示词，用于畜禽养殖、兽药企业的竖屏短视频。
要求：80–200 字；写清楚 场景、主体、动作、景别、光线、镜头运动（如 缓慢推进、横移、跟拍、固定机位），写实摄影风格、竖构图；动物必须健康、精神好；不要出现文字、字幕、logo、品牌包装、人脸特写、兽医或专家形象、白大褂、病态或死亡的动物、伤口血迹；保留用户描述里的关键要素，不要加用户没提的产品名。
只输出润色后的提示词本身，不要解释，不要加引号。` },
    { role: 'user', content: `用户描述：${raw}${catName ? `\n素材分类：${catName}${sub ? ' / ' + sub : ''}` : ''}${animal ? `\n动物：${animal}` : ''}${productName ? `\n（这是「${productName}」的产品素材，产品外观以用户描述为准）` : ''}` }
  ]);
  return { prompt: out.trim().replace(/^["“]|["”]$/g, ''), mock: false };
}

// 文生视频：直接按提示词生成（异步任务）。wan2.7 用 resolution + ratio，更早的模型用 size
export async function submitT2V(cfg, { prompt, duration, resolution, seed }) {
  if (!cfg.apiKey) return { taskId: 'mock_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), mock: true };
  const model = cfg.t2vModel || 'wan2.7-t2v', res = resolution || '720P';
  const size = res === '1080P' ? '1080*1920' : res === '480P' ? '480*832' : '720*1280';
  const parameters = model.startsWith('wan2.7') ? { resolution: res, ratio: '9:16' } : { size };
  const r = await call(cfg, 'POST', '/api/v1/services/aigc/video-generation/video-synthesis', {
    model, input: { prompt, negative_prompt: NEGATIVE },
    parameters: { ...parameters, duration, prompt_extend: true, watermark: false, ...(seed ? { seed: seed % 2147483647 } : {}) }
  }, { 'X-DashScope-Async': 'enable' });
  const taskId = r?.output?.task_id;
  if (!taskId) throw new Error('文生视频没有返回任务号：' + JSON.stringify(r).slice(0, 200));
  return { taskId, mock: false };
}

// 2. 文生图出首帧（wan2.6-t2i 同步调用），存成 jpg
export async function makeFrame(cfg, prompt, outJpg, seed = 0) {
  if (!cfg.apiKey) {
    await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', `gradients=s=1008x1792:n=3:seed=${seed % 100000}:speed=0.01`, '-frames:v', '1', outJpg]);
    return { mock: true };
  }
  const r = await call(cfg, 'POST', '/api/v1/services/aigc/multimodal-generation/generation', {
    model: cfg.t2iModel || 'wan2.6-t2i',
    input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
    parameters: { size: FRAME_SIZE, n: 1, prompt_extend: true, watermark: false, seed: seed % 2147483647 }
  });
  const url = r?.output?.choices?.[0]?.message?.content?.find(c => c.image)?.image || r?.output?.results?.[0]?.url;
  if (!url) throw new Error('文生图没有返回图片：' + JSON.stringify(r).slice(0, 200));
  const tmp = outJpg + '.src';
  await download(url, tmp);
  await run(cfg.ffmpeg, ['-y', '-i', tmp, '-q:v', '3', outJpg]);
  fs.unlinkSync(tmp);
  return { mock: false };
}

// 3. 提交图生视频任务（异步），返回任务号
export async function submitVideo(cfg, { frameJpg, motion, duration }) {
  if (!cfg.apiKey) return { taskId: 'mock_' + Date.now(), mock: true };
  const b64 = fs.readFileSync(frameJpg).toString('base64');
  const r = await call(cfg, 'POST', '/api/v1/services/aigc/video-generation/video-synthesis', {
    model: cfg.i2vModel || 'wan2.6-i2v-flash',
    input: { img_url: `data:image/jpeg;base64,${b64}`, prompt: motion },
    parameters: { resolution: cfg.i2vResolution || '720P', duration, audio: false, prompt_extend: true, watermark: false }
  }, { 'X-DashScope-Async': 'enable' });
  const taskId = r?.output?.task_id;
  if (!taskId) throw new Error('图生视频没有返回任务号：' + JSON.stringify(r).slice(0, 200));
  return { taskId, mock: false };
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
  const r = await call(cfg, 'GET', `/api/v1/tasks/${scene.taskId}`);
  const st = r?.output?.task_status;
  if (st === 'SUCCEEDED') {
    const url = r.output.video_url;
    if (!url) throw new Error('任务完成了但没有视频地址');
    await download(url, outMp4);
  }
  if (st === 'FAILED' || st === 'CANCELED' || st === 'UNKNOWN') return { status: st, error: r?.output?.message || r?.output?.code || '生成失败' };
  return { status: st };
}
