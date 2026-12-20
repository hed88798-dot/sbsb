// 数字人口播：一张人像照片 + 一段配音（不超过 15 秒）→ MiniMax H3「图生视频-音频同步」（AutoDL.Art）生成对口型的说话视频
import fs from 'node:fs';
import crypto from 'node:crypto';
import { run, duration as mediaDuration } from './ff.js';
import * as h3 from './h3.js';

export const MAX_CHUNK = 14; // H3 一次最长 15 秒，留一点余量

export const hashFiles = (...files) => { const h = crypto.createHash('md5'); for (const f of files) h.update(fs.readFileSync(f)); return h.digest('hex').slice(0, 16); };

// 提交一段：照片和音频直接随请求传过去
export async function submit(cfg, { imageFile, audioFile, resolution }) {
  if (!cfg.autodlToken) return { taskId: 'mock_' + Date.now(), mock: true };
  const sec = Math.ceil(await mediaDuration(cfg, audioFile));
  const r = await h3.submit(cfg, 'avatar', {
    prompt: '画面里的人正对镜头自然地讲话，口型和声音同步，表情自然，有轻微点头和手势，镜头固定，背景不变，不要出现文字和字幕',
    duration: sec, imageFile, audioFile, resolution: resolution || '480'
  });
  return { taskId: r.taskId, mock: false };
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
  return h3.check(cfg, part.taskId, outMp4);
}
