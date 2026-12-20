// 数字人对口型：配音 → 口型对上配音的说话视频。三种做法可选（设置里选默认，出片时也能单条改）：
//   retalk       阿里百炼 VideoRetalk：拿形象的「底片」（一段人对着镜头的视频）只改嘴，画面最自然。用百炼 Key，0.08 元/秒
//   pixverse     阿里百炼上的爱诗 PixVerse 对口型：同样是底片只改嘴，作 Retalk 下线后的备用线路。用百炼 Key，0.12 元/秒，不加水印
//   （阿里 LivePortrait 已在 2026-10-10 被百炼下线，调用会报 Model not exist，所以去掉了；老设置里选了它的自动改回默认）
//   h3_480/768   AutoDL 上的 MiniMax H3「图生视频-音频同步」：拿形象照重新生成整段说话视频。用 AutoDL 令牌，480p 约 0.04、768p 约 0.06 元/秒
// 底片比配音短时，先把底片「正放、倒放」来回接到和配音一样长，看不出接缝
import fs from 'node:fs';
import path from 'node:path';
import { run, duration as mediaDuration } from './ff.js';
import { upload as ossUpload } from './oss.js';
import * as avatar from './avatar.js';

const DS_BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com';

// kind：clip 用底片改嘴 / photo 用形象照生成。max：一段最长几秒，再长就分段
export const ENGINES = {
// 界面上只用 name / short（按效果命名，不出现厂商和模型名）
  retalk: { name: '改嘴型（用底片，画面最自然）', short: '改嘴型', kind: 'clip', key: 'apiKey', price: 0.08, max: 60, keyName: 'AI 服务密钥', retire: '3 月 1 日停用' },
  pixverse: { name: '改嘴型·备用线路（用底片）', short: '改嘴型·备用', kind: 'clip', key: 'apiKey', price: 0.12, max: 60, keyName: 'AI 服务密钥' },
  h3_480: { name: '照片生成·标清', short: '照片生成·标清', kind: 'photo', key: 'autodlToken', price: 0.04, max: 14, res: '480', keyName: '视频服务令牌' },
  h3_768: { name: '照片生成·高清', short: '照片生成·高清', kind: 'photo', key: 'autodlToken', price: 0.06, max: 14, res: '768', keyName: '视频服务令牌' }
};
export const DEFAULT_ENGINE = 'retalk';
export const MAX_PIECE = 60;
export const engineOf = id => ENGINES[id] ? id : DEFAULT_ENGINE; // 老设置里的 latentsync（WaveSpeed）、liveportrait（已下线）都改回默认
export const hasKey = (cfg, id) => !!cfg[ENGINES[engineOf(id)].key];
export const priceOf = (cfg, id) => { const v = Number(cfg.prices?.lip?.[engineOf(id)]); return Number.isFinite(v) && v >= 0 ? v : ENGINES[engineOf(id)].price; };

// 底片接到 sec 秒：正放 + 倒放来回接；顺便缩到 720 宽、25 帧、去掉原声
export async function prepareBase(cfg, clipFile, sec, out) {
  const len = await mediaDuration(cfg, clipFile);
  const dir = path.dirname(out), base = path.basename(out, '.mp4');
  const pp = path.join(dir, base + '_pp.mp4');
  if (len >= sec) { // 底片够长：直接截一段，不用倒放
    await run(cfg.ffmpeg, ['-y', '-t', sec.toFixed(2), '-i', clipFile, '-vf', "scale='min(720,iw)':-2,fps=25,setsar=1", '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', out]);
    return out;
  }
  const use = Math.min(len, 10); // 倒放要把画面读进内存，只取前 10 秒来回放
  await run(cfg.ffmpeg, ['-y', '-t', use.toFixed(2), '-i', clipFile, '-filter_complex',
    `[0:v]scale='min(720,iw)':-2,fps=25,setsar=1,split[a][b];[b]reverse[r];[a][r]concat=n=2:v=1:a=0[v]`, '-map', '[v]', '-an',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', pp]);
  await run(cfg.ffmpeg, ['-y', '-stream_loop', '-1', '-i', pp, '-t', sec.toFixed(2), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-an', out]);
  fs.rmSync(pp, { force: true });
  return out;
}

// 爱诗对口型官方文档写的是「业务空间」地址；设置里填了工作空间 ID 就走它，没填先试通用地址
const PX_MODEL = 'pixverse/pixverse-lipsync';
const pxBase = cfg => process.env.DASHSCOPE_BASE || (cfg.workspaceId ? `https://${cfg.workspaceId}.cn-beijing.maas.aliyuncs.com` : DS_BASE);
async function dsCall(cfg, method, url, body, headers = {}, who = '百炼', base = DS_BASE) {
  const res = await fetch(base + url, {
    method, headers: { Authorization: `Bearer ${cfg.apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || j?.code) {
    const msg = j?.message || j?.code || text.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error(`${who}：百炼 Key 不对，或者这个模型还没开通（${res.status}）：${msg}`);
    throw new Error(`${who} 返回错误（${res.status}）：${msg}`);
  }
  return j;
}
const ASYNC = { 'X-DashScope-Async': 'enable', 'X-DashScope-OssResourceResolve': 'enable' };

// 提交一段。clip 类要 baseVideo（已经接到和配音一样长），photo 类要 imageFile
export async function submit(cfg, engine, { baseVideo, imageFile, audioFile }) {
  const id = engineOf(engine), e = ENGINES[id];
  if (!hasKey(cfg, id)) return { taskId: 'mock_' + Date.now(), mock: true };
  if (id === 'retalk') {
    const [v, a] = [await ossUpload(cfg, baseVideo, 'videoretalk'), await ossUpload(cfg, audioFile, 'videoretalk')];
    const r = await dsCall(cfg, 'POST', '/api/v1/services/aigc/image2video/video-synthesis', { model: 'videoretalk', input: { video_url: v, audio_url: a }, parameters: { video_extension: true } }, ASYNC, 'Retalk');
    const taskId = r?.output?.task_id;
    if (!taskId) throw new Error('Retalk 没有返回任务号');
    return { taskId: 'rt_' + taskId, mock: false };
  }
  if (id === 'pixverse') {
    const [v, a] = [await ossUpload(cfg, baseVideo, PX_MODEL), await ossUpload(cfg, audioFile, PX_MODEL)];
    const r = await dsCall(cfg, 'POST', '/api/v1/services/aigc/video-generation/video-synthesis', {
      model: PX_MODEL, input: { media: [{ type: 'video_url', url: v }, { type: 'audio_url', url: a }] }, parameters: { watermark: false }
    }, ASYNC, '改嘴型备用线路', pxBase(cfg));
    const taskId = r?.output?.task_id;
    if (!taskId) throw new Error('改嘴型备用线路没有返回任务号');
    return { taskId: 'px_' + taskId, mock: false };
  }
  const r = await avatar.submit(cfg, { imageFile, audioFile, resolution: e.res });
  return { taskId: 'h3_' + r.taskId, mock: false };
}

async function download(url, out) {
  const dl = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!dl.ok) throw new Error(`下载对好口型的视频失败（${dl.status}）`);
  fs.writeFileSync(out, Buffer.from(await dl.arrayBuffer()));
}
// 查一段：RUNNING / SUCCEEDED（已下载到 out）/ FAILED。part 里 clip 类有 baseAbs，photo 类有 imageAbs
export async function check(cfg, part, out) {
  const t = part.taskId;
  if (t.startsWith('mock_')) {
    if (Date.now() - part.submittedAt < 4000) return { status: 'RUNNING' };
    if (part.imageAbs && !part.baseAbs) return avatar.check(cfg, part, out);
    // 模拟：底片 + 底部一条声波，表示「这里在说话」
    await run(cfg.ffmpeg, ['-y', '-i', part.baseAbs, '-i', part.audioAbs, '-filter_complex',
      `[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1[bg];[1:a]showwaves=s=720x120:mode=cline:colors=white[w];[bg][w]overlay=0:H-260,format=yuv420p[v]`,
      '-map', '[v]', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', out]);
    return { status: 'SUCCEEDED' };
  }
  if (t.startsWith('ws_')) return { status: 'FAILED', error: 'WaveSpeed 对口型已经去掉了，删掉这条重新出片就行' };
  if (t.startsWith('lp_')) return { status: 'FAILED', error: '阿里 LivePortrait 已经被百炼下线了，换一种对口型方式再出一版' };
  if (t.startsWith('rt_') || t.startsWith('px_')) {
    const who = t.startsWith('rt_') ? 'Retalk' : '改嘴型备用线路';
    const r = await dsCall(cfg, 'GET', `/api/v1/tasks/${t.slice(3)}`, null, {}, who, t.startsWith('px_') ? pxBase(cfg) : DS_BASE);
    const o = r?.output || {}, st = o.task_status;
    if (st === 'SUCCEEDED') {
      const url = o.video_url || o.results?.video_url || o.result?.video_url;
      if (!url) throw new Error(`${who} 任务完成了，但没有视频地址`);
      await download(url, out); return { status: 'SUCCEEDED' };
    }
    if (['FAILED', 'CANCELED', 'UNKNOWN'].includes(st)) return { status: 'FAILED', error: o.message || o.code || '对口型失败' };
    return { status: 'RUNNING' };
  }
  return avatar.check(cfg, { ...part, taskId: t.startsWith('h3_') ? t.slice(3) : t }, out); // 老任务没有前缀，也是 H3
}
