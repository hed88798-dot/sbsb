// 给数字人底片「改口型」：底片（一段人对着镜头的视频）+ 新配音 → 口型对上配音的新视频
// 引擎可选：
//   latentsync：开源 LatentSync，走 WaveSpeed 的接口（要 WaveSpeed Key；先上传文件拿链接，再提交任务）
//   retalk：阿里百炼 VideoRetalk（用百炼 Key；文件先传百炼临时存储）
// 底片比配音短时，先把底片「正放、倒放」来回接到和配音一样长，看不出接缝
import fs from 'node:fs';
import path from 'node:path';
import { run, duration as mediaDuration } from './ff.js';
import { upload as ossUpload } from './oss.js';

const WS_BASE = process.env.WAVESPEED_BASE || 'https://api.wavespeed.ai';
const DS_BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com';
export const ENGINES = { latentsync: '开源 LatentSync（WaveSpeed）', retalk: '阿里百炼 VideoRetalk' };
export const MAX_PIECE = 60; // 一次改口型最长 60 秒，再长就分段

export const isMock = cfg => cfg.lipEngine === 'retalk' ? !cfg.apiKey : !cfg.wavespeedKey;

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

async function wsCall(cfg, method, url, body, isForm) {
  if (!cfg.wavespeedKey) throw new Error('还没填 WaveSpeed 的 Key：设置 → 数字人 → 口型引擎');
  const res = await fetch(WS_BASE + url, {
    method, headers: { Authorization: `Bearer ${cfg.wavespeedKey.replace(/^Bearer\s+/i, '')}`, ...(isForm || !body ? {} : { 'Content-Type': 'application/json' }) },
    body: isForm ? body : body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(300000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || (j?.code && Number(j.code) !== 200 && j.code !== 0)) {
    const msg = j?.message || j?.msg || text.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error(`WaveSpeed Key 不对或没有权限（${res.status}）：${msg}`);
    throw new Error(`WaveSpeed 接口返回错误（${res.status}）：${msg}`);
  }
  return j?.data ?? j;
}
async function wsUpload(cfg, file) {
  const fd = new FormData();
  fd.append('file', new Blob([fs.readFileSync(file)]), path.basename(file));
  const d = await wsCall(cfg, 'POST', '/api/v3/media/upload/binary', fd, true);
  const url = d?.download_url || d?.url;
  if (!url) throw new Error('WaveSpeed 上传文件后没有返回地址');
  return url;
}
async function dsCall(cfg, method, url, body, headers = {}) {
  const res = await fetch(DS_BASE + url, {
    method, headers: { Authorization: `Bearer ${cfg.apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || j?.code) throw new Error(`百炼 VideoRetalk 返回错误（${res.status}）：${j?.message || j?.code || text.slice(0, 200)}`);
  return j;
}

// 提交一段：baseVideo 已经接到和 audio 一样长
export async function submit(cfg, { baseVideo, audioFile }) {
  if (isMock(cfg)) return { taskId: 'mock_' + Date.now(), mock: true };
  if (cfg.lipEngine === 'retalk') {
    const [v, a] = [await ossUpload(cfg, baseVideo, 'videoretalk'), await ossUpload(cfg, audioFile, 'videoretalk')];
    const r = await dsCall(cfg, 'POST', '/api/v1/services/aigc/image2video/video-synthesis', { model: 'videoretalk', input: { video_url: v, audio_url: a }, parameters: { video_extension: true } },
      { 'X-DashScope-Async': 'enable', 'X-DashScope-OssResourceResolve': 'enable' });
    const taskId = r?.output?.task_id;
    if (!taskId) throw new Error('VideoRetalk 没有返回任务号');
    return { taskId: 'rt_' + taskId, mock: false };
  }
  const [v, a] = [await wsUpload(cfg, baseVideo), await wsUpload(cfg, audioFile)];
  const d = await wsCall(cfg, 'POST', '/api/v3/wavespeed-ai/latentsync', { video: v, audio: a });
  const id = d?.id;
  if (!id) throw new Error('WaveSpeed 没有返回任务号：' + JSON.stringify(d).slice(0, 200));
  return { taskId: 'ws_' + id, mock: false };
}

async function download(url, out) {
  const dl = await fetch(url, { signal: AbortSignal.timeout(300000) });
  if (!dl.ok) throw new Error(`下载改好口型的视频失败（${dl.status}）`);
  fs.writeFileSync(out, Buffer.from(await dl.arrayBuffer()));
}
// 查一段：RUNNING / SUCCEEDED（已下载到 out）/ FAILED
export async function check(cfg, part, out) {
  if (part.taskId.startsWith('mock_')) {
    if (Date.now() - part.submittedAt < 4000) return { status: 'RUNNING' };
    // 模拟：底片 + 底部一条声波，表示「这里在说话」
    await run(cfg.ffmpeg, ['-y', '-i', part.baseAbs, '-i', part.audioAbs, '-filter_complex',
      `[0:v]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1[bg];[1:a]showwaves=s=720x120:mode=cline:colors=white[w];[bg][w]overlay=0:H-260,format=yuv420p[v]`,
      '-map', '[v]', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', out]);
    return { status: 'SUCCEEDED' };
  }
  if (part.taskId.startsWith('rt_')) {
    const r = await dsCall(cfg, 'GET', `/api/v1/tasks/${part.taskId.slice(3)}`);
    const st = r?.output?.task_status;
    if (st === 'SUCCEEDED') { await download(r.output.video_url, out); return { status: 'SUCCEEDED' }; }
    if (['FAILED', 'CANCELED', 'UNKNOWN'].includes(st)) return { status: 'FAILED', error: r?.output?.message || r?.output?.code || '改口型失败' };
    return { status: 'RUNNING' };
  }
  const d = await wsCall(cfg, 'GET', `/api/v3/predictions/${part.taskId.slice(3)}/result`);
  const st = String(d?.status || '');
  if (st === 'completed') {
    const o = (d.outputs || [])[0]; const url = typeof o === 'string' ? o : o?.url;
    if (!url) throw new Error('WaveSpeed 任务完成了，但没有视频地址');
    await download(url, out); return { status: 'SUCCEEDED' };
  }
  if (['failed', 'cancelled', 'timeout', 'deleted'].includes(st)) return { status: 'FAILED', error: d?.error || st };
  return { status: 'RUNNING' };
}
