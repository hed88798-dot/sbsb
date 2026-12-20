// 底片质检：从视频里均匀取几帧，让看图模型逐帧判断——画面上有没有叠加的字幕/文字、脸是不是正对镜头、嘴是不是闭着。
// 用途：① 生成好的 AI 底片自动查字幕，带字幕的标红；② 给形象挑一帧干净的当形象照。
import fs from 'node:fs';
import path from 'node:path';
import { run, duration } from './ff.js';
import { post, parseJson } from './ai.js';
import { VISION_FALLBACK } from './director.js';

export async function grab(cfg, video, dir, n = 8) {
  fs.mkdirSync(dir, { recursive: true });
  const dur = await duration(cfg, video), out = [];
  for (let k = 0; k < n; k++) {
    const t = Math.max(0.1, Math.min(dur - 0.15, (dur * (k + 0.5)) / n));
    const f = path.join(dir, `f${k}.jpg`);
    await run(cfg.ffmpeg, ['-y', '-ss', t.toFixed(2), '-i', video, '-frames:v', '1', '-vf', 'scale=360:-2', '-q:v', '4', f]);
    out.push({ file: f, t });
  }
  return out;
}

// 返回 { frames: [{ t, text, front, closed }], band: [y0, y1] | null, model }；没 Key 返回 null
export async function inspect(cfg, frames) {
  if (!cfg.apiKey) return null;
  const content = [
    ...frames.map(f => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + fs.readFileSync(f.file).toString('base64') } })),
    { type: 'text', text: `上面是同一段竖屏视频按时间顺序取的 ${frames.length} 帧，编号 0 到 ${frames.length - 1}。逐帧判断：
text：画面上有没有后期叠加的字幕或文字（一行行的字幕、标题字、贴纸字都算；衣服上的小标志、产品包装上印的字、墙上原本就有的字不算）；
front：人脸是不是基本正对镜头、清楚可见；
closed：人的嘴是不是闭着。
另外给出字幕所在的纵向范围 band（0 是画面顶端，1 是底端，例如 [0.72, 0.8]），所有帧都没字幕就写 null。
只输出 JSON：{"frames":[{"i":0,"text":false,"front":true,"closed":true}],"band":null}` }
  ];
  const models = [...new Set([cfg.visionWorking, cfg.visionModel, cfg.visionBackup, ...VISION_FALLBACK].filter(Boolean))];
  for (const model of models) {
    try {
      const r = await post(cfg, '/compatible-mode/v1/chat/completions', { model, messages: [{ role: 'user', content }], temperature: 0.1 });
      cfg.visionWorking = model;
      const j = parseJson(r.choices?.[0]?.message?.content || '');
      const fr = frames.map((f, i) => { const x = (j.frames || []).find(y => Number(y.i) === i) || {}; return { t: f.t, text: !!x.text, front: x.front !== false, closed: x.closed !== false }; });
      const band = Array.isArray(j.band) && j.band.length === 2 && j.band.every(v => v >= 0 && v <= 1) && j.band[1] > j.band[0] ? j.band : null;
      return { frames: fr, band, model };
    } catch (e) {
      if (!/403|404|access denied|not exist|does not exist|model_not_found|Model not|InvalidModel|not supported|unsupported/i.test(e.message)) throw e;
    }
  }
  throw new Error('看画面的模型用不了，没法检查字幕');
}

// 挑最适合当形象照的一帧：没字幕 > 正脸 > 闭嘴；都有字幕时返回最好的一帧和字幕位置，调用方去掉字幕那一条
export function bestFrame(res) {
  const score = f => (f.text ? 0 : 100) + (f.front ? 10 : 0) + (f.closed ? 5 : 0);
  const best = [...res.frames].sort((a, b) => score(b) - score(a))[0];
  return { t: best.t, clean: !best.text, band: best.text ? res.band : null };
}

// 用一帧做形象照（720×1280）。这一帧带字幕时，用 delogo 把字幕那一条抹掉（参考图上留字，H3 会照着画字幕）
export async function photoFromClip(cfg, video, t, outJpg, band = null) {
  const crop = 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280';
  let vf = crop;
  if (band) {
    const y0 = Math.max(1, Math.floor(band[0] * 1280) - 12), y1 = Math.min(1278, Math.ceil(band[1] * 1280) + 12);
    vf = `${crop},delogo=x=1:y=${y0}:w=718:h=${Math.max(8, y1 - y0)}`;
  }
  await run(cfg.ffmpeg, ['-y', '-ss', Number(t || 0.3).toFixed(2), '-i', video, '-frames:v', '1', '-vf', vf, '-q:v', '2', outJpg]);
}
