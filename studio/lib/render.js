// 合成视频：配音 → 每句配画面 → 拼接 → 字幕、批准文号、AI 标识 → 输出 MP4
import fs from 'node:fs';
import path from 'node:path';
import { run, duration, hasStream } from './ff.js';
import { tts } from './ai.js';
import { MEDIA, OUTPUTS, JOBS_DIR } from './store.js';

const PAD = 0.25; // 每句话后面留一点停顿（秒）

// ---------- 字幕 ----------
const assTime = t => { const h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = (t % 60).toFixed(2).padStart(5, '0'); return `${h}:${String(m).padStart(2, '0')}:${s}`; };
const assEsc = s => s.replace(/\\/g, '＼').replace(/[{}]/g, '').replace(/\n/g, ' ');

// 把一句话切成适合竖屏的一行一行（每行不超过 maxLen 个字），按字数分配时间
export function subtitleChunks(text, maxLen = 14) {
  const parts = text.replace(/\s+/g, '').split(/(?<=[，。！？；：、,.!?;:])/).filter(Boolean);
  const lines = [];
  for (let part of parts) {
    part = part.replace(/[，。！？；：、,.!?;:]+$/, '');
    if (!part) continue;
    while (part.length > maxLen) {
      const cut = Math.ceil(part.length / Math.ceil(part.length / maxLen));
      lines.push(part.slice(0, cut)); part = part.slice(cut);
    }
    const last = lines[lines.length - 1];
    if (last && (last + part).length <= maxLen && part.length <= 4) lines[lines.length - 1] = last + ' ' + part;
    else lines.push(part);
  }
  return lines.length ? lines : [text];
}

function buildAss({ cfg, segments, total, approval }) {
  const W = cfg.width, H = cfg.height, fs1 = Math.round(W * 0.063), fs2 = Math.round(W * 0.03);
  const head = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Sub,${cfg.font},${fs1},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,${Math.round(fs1 * 0.07)},1,2,60,60,${Math.round(H * 0.2)},1
Style: Tag,${cfg.font},${fs2},&H00FFFFFF,&H00FFFFFF,&H80000000,&H80000000,0,0,0,0,100,100,0,0,3,6,0,7,40,40,${Math.round(H * 0.035)},1
Style: Approval,${cfg.font},${fs2},&H00FFFFFF,&H00FFFFFF,&H80000000,&H80000000,0,0,0,0,100,100,0,0,3,6,0,1,40,40,${Math.round(H * 0.035)},1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
  const ev = [];
  ev.push(`Dialogue: 1,${assTime(0)},${assTime(total)},Tag,,0,0,0,,AI 生成`);
  if (approval) ev.push(`Dialogue: 1,${assTime(0)},${assTime(total)},Approval,,0,0,0,,${assEsc(approval)}`);
  let t = 0;
  for (const s of segments) {
    const lines = subtitleChunks(s.text);
    const chars = lines.reduce((a, l) => a + l.length, 0) || 1;
    const speak = Math.max(0.5, s.audioDur - PAD);
    let st = t;
    for (const l of lines) { const d = speak * l.length / chars; ev.push(`Dialogue: 0,${assTime(st)},${assTime(st + d)},Sub,,0,0,0,,${assEsc(l)}`); st += d; }
    t += s.dur;
  }
  return head + ev.join('\n') + '\n';
}

// ---------- 单个镜头 ----------
async function makeShot(cfg, seg, i, dir) {
  const W = cfg.width, H = cfg.height, out = path.join(dir, `v${String(i).padStart(3, '0')}.mp4`);
  const fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1`;
  const enc = ['-an', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', out];
  const d = seg.dur.toFixed(3);
  const m = seg.material;
  if (m && m.type === 'video') {
    const src = path.join(MEDIA, m.file);
    const len = m.duration || 0;
    const ss = len > seg.dur + 0.5 ? Math.max(0, Math.min(seg.start ?? ((i * 3.7) % (len - seg.dur)), len - seg.dur - 0.2)).toFixed(2) : '0';
    await run(cfg.ffmpeg, ['-y', '-ss', ss, '-stream_loop', '-1', '-i', src, '-t', d, '-vf', `${fit},fps=30`, ...enc]);
  } else if (m && m.type === 'image') {
    const src = path.join(MEDIA, m.file);
    const frames = Math.ceil(seg.dur * 30);
    await run(cfg.ffmpeg, ['-y', '-loop', '1', '-i', src, '-t', d, '-vf',
      `scale=${Math.round(W * 1.12)}:${Math.round(H * 1.12)}:force_original_aspect_ratio=increase,crop=${Math.round(W * 1.12)}:${Math.round(H * 1.12)},zoompan=z='min(1+0.08*on/${frames},1.08)':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=30,setsar=1`, ...enc]);
  } else {
    await run(cfg.ffmpeg, ['-y', '-f', 'lavfi', '-i', `color=c=0x21523C:s=${W}x${H}:r=30`, '-t', d, ...enc]);
  }
  return out;
}

// ---------- 整条视频 ----------
export async function renderJob(cfg, job, { product, materials }, onStep) {
  const dir = path.join(JOBS_DIR, job.id);
  fs.mkdirSync(dir, { recursive: true });
  const segs = job.segments.map(s => ({ ...s, material: materials.find(m => m.id === s.materialId) || null }));
  const n = segs.length;

  // 1. 配音
  for (let i = 0; i < n; i++) {
    onStep(`配音 ${i + 1}/${n}`, 5 + 40 * i / n);
    const raw = path.join(dir, `a${String(i).padStart(3, '0')}_raw`);
    const rawFile = await tts(cfg, segs[i].text, job.voice, raw + (cfg.apiKey ? '.wav' : '.wav'));
    const wav = path.join(dir, `a${String(i).padStart(3, '0')}.wav`);
    await run(cfg.ffmpeg, ['-y', '-i', rawFile, '-af', `apad=pad_dur=${PAD}`, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
    segs[i].audio = wav;
    segs[i].audioDur = await duration(cfg, wav);
    segs[i].dur = segs[i].audioDur;
  }
  const total = segs.reduce((a, s) => a + s.dur, 0);

  // 2. 每句配画面
  for (let i = 0; i < n; i++) {
    onStep(`画面 ${i + 1}/${n}`, 45 + 35 * i / n);
    segs[i].video = await makeShot(cfg, segs[i], i, dir);
  }

  // 3. 拼接
  onStep('拼接', 82);
  fs.writeFileSync(path.join(dir, 'v.txt'), segs.map(s => `file '${path.basename(s.video)}'`).join('\n'));
  fs.writeFileSync(path.join(dir, 'a.txt'), segs.map(s => `file '${path.basename(s.audio)}'`).join('\n'));
  await run(cfg.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', 'v.txt', '-c', 'copy', 'video.mp4'], { cwd: dir });
  await run(cfg.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', 'a.txt', '-c', 'copy', 'voice.wav'], { cwd: dir });

  // 4. 字幕、批准文号、AI 标识，合成最终视频
  onStep('加字幕、合成', 88);
  const approval = product && job.nature !== 'kepu' ? product.approval : (product && job.showApproval ? product.approval : '');
  fs.writeFileSync(path.join(dir, 'subs.ass'), buildAss({ cfg, segments: segs, total, approval }));
  const safeTitle = (job.title || '成片').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  const outName = `${safeTitle}_${job.id}.mp4`;
  const vf = cfg.fontsDir ? `subtitles=subs.ass:fontsdir='${cfg.fontsDir.replace(/'/g, "")}'` : 'subtitles=subs.ass';
  await run(cfg.ffmpeg, ['-y', '-i', 'video.mp4', '-i', 'voice.wav', '-vf', vf, '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart', '-shortest', path.join(OUTPUTS, outName)], { cwd: dir });
  onStep('完成', 100);
  return { output: outName, duration: Math.round(total * 10) / 10 };
}

// 素材入库时：读时长、生成缩略图
export async function probeMaterial(cfg, file) {
  const full = path.join(MEDIA, file);
  const isImage = /\.(jpe?g|png|webp|bmp)$/i.test(file);
  const thumb = file.replace(/\.[^.]+$/, '') + '_thumb.jpg';
  let dur = 0;
  if (!isImage) {
    dur = await duration(cfg, full);
    if (!(await hasStream(cfg, full, 'video'))) throw new Error('这个文件里没有画面');
    await run(cfg.ffmpeg, ['-y', '-ss', Math.min(1, dur / 2).toFixed(2), '-i', full, '-frames:v', '1', '-vf', 'scale=360:-2', path.join(MEDIA, thumb)]);
  } else {
    await run(cfg.ffmpeg, ['-y', '-i', full, '-vf', 'scale=360:-2', path.join(MEDIA, thumb)]);
  }
  return { type: isImage ? 'image' : 'video', duration: Math.round(dur * 10) / 10, thumb };
}
