// 数字人口播：一张人像照片 + 一段配音（不超过 20 秒）→ 万相 wan2.2-s2v 生成说话的视频
import fs from 'node:fs';
import crypto from 'node:crypto';
import { run } from './ff.js';
import { upload } from './oss.js';

const BASE = 'https://dashscope.aliyuncs.com';
export const MAX_CHUNK = 18; // 接口要求音频少于 20 秒，留一点余量

async function call(cfg, method, url, body, headers = {}) {
  const res = await fetch(BASE + url, {
    method, headers: { 'Authorization': `Bearer ${cfg.apiKey}`, ...(body ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || j?.code) throw new Error(`数字人接口返回错误（${res.status}）：${j?.message || j?.code || text.slice(0, 200)}`);
  return j;
}

export const hashFiles = (...files) => { const h = crypto.createHash('md5'); for (const f of files) h.update(fs.readFileSync(f)); return h.digest('hex').slice(0, 16); };

// 提交一段：照片和音频先传到临时存储，再提交任务
export async function submit(cfg, { imageFile, audioFile, resolution }) {
  if (!cfg.apiKey) return { taskId: 'mock_' + Date.now(), mock: true };
  const model = cfg.avatarModel || 'wan2.2-s2v';
  const [img, aud] = [await upload(cfg, imageFile, model), await upload(cfg, audioFile, model)];
  const r = await call(cfg, 'POST', '/api/v1/services/aigc/image2video/video-synthesis', {
    model, input: { image_url: img, audio_url: aud }, parameters: { resolution: resolution || '480P' }
  }, { 'X-DashScope-Async': 'enable', 'X-DashScope-OssResourceResolve': 'enable' });
  const taskId = r?.output?.task_id;
  if (!taskId) throw new Error('数字人接口没有返回任务号：' + JSON.stringify(r).slice(0, 200));
  return { taskId, mock: false };
}

// 查一段。完成后下载到 outMp4
export async function check(cfg, part, outMp4) {
  if (part.taskId.startsWith('mock_')) {
    if (Date.now() - part.submittedAt < 5000) return { status: 'RUNNING' };
    // 模拟：照片慢慢推近，底部叠一条声波，表示「这里是数字人在说话」
    await run(cfg.ffmpeg, ['-y', '-loop', '1', '-i', part.imageAbs, '-i', part.audioAbs, '-filter_complex',
      `[0]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,zoompan=z='1+0.0006*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=720x1280:fps=25[bg];[1]showwaves=s=720x120:mode=cline:colors=white[w];[bg][w]overlay=0:H-260,format=yuv420p[v]`,
      '-map', '[v]', '-map', '1:a', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-c:a', 'aac', outMp4]);
    return { status: 'SUCCEEDED' };
  }
  const r = await call(cfg, 'GET', `/api/v1/tasks/${part.taskId}`);
  const st = r?.output?.task_status;
  if (st === 'SUCCEEDED') {
    const url = r.output.results?.video_url || r.output.video_url;
    if (!url) throw new Error('数字人任务完成了但没有视频地址');
    const dl = await fetch(url, { signal: AbortSignal.timeout(300000) });
    if (!dl.ok) throw new Error(`下载数字人视频失败（${dl.status}）`);
    fs.writeFileSync(outMp4, Buffer.from(await dl.arrayBuffer()));
  }
  if (['FAILED', 'CANCELED', 'UNKNOWN'].includes(st)) return { status: st, error: r?.output?.message || r?.output?.code || '生成失败' };
  return { status: st };
}
