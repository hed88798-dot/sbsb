// 合成视频：配音 → 每句配画面 → 拼接 → 字幕、批准文号、AI 标识 → 输出 MP4
import fs from 'node:fs';
import path from 'node:path';
import { run, duration, hasStream } from './ff.js';
import { tts } from './ai.js';
import { MEDIA, OUTPUTS, JOBS_DIR, AVATAR_DIR } from './store.js';
import { MAX_CHUNK, hashFiles } from './avatar.js';
import { MAX_PIECE, prepareBase, ENGINES, isMock as lipMock } from './lipsync.js';
import { roleKey } from './taxonomy.js';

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
    const off = len > seg.dur + 0.5 ? Math.max(0, Math.min(seg.start ?? ((i * 3.7) % (len - seg.dur)), len - seg.dur - 0.2)) : 0;
    const ss = ((m.clipStart || 0) + off).toFixed(2);
    // 素材比这句话短时：放慢（最多慢一倍），还不够就停在最后一帧，不会跑到长视频别的镜头里去
    const avail = len ? len - off : seg.dur;
    const slow = avail < seg.dur ? Math.min(2, seg.dur / Math.max(avail, 0.3)) : 1;
    const vf = `trim=duration=${Math.min(avail, seg.dur).toFixed(2)},setpts=(PTS-STARTPTS)*${slow.toFixed(3)},${fit},fps=30,tpad=stop_mode=clone:stop_duration=${seg.dur.toFixed(2)}`;
    await run(cfg.ffmpeg, ['-y', '-ss', ss, '-i', src, '-t', d, '-vf', vf, ...enc]);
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
// 分两步：先配音（要数字人的话提交数字人任务，返回 waiting，不占着队列）；数字人都好了再合成画面。
// 字幕滤镜。Windows 上字体目录默认用系统字体文件夹（微软雅黑在里面）；
// 路径里的「C:」会被 FFmpeg 当成参数分隔符，所以能用相对路径就用相对路径，不能才转义
export function subsFilter(cfg, ass, cwd) {
  let dirOpt = cfg.fontsDir || (process.platform === 'win32' ? path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts') : '');
  if (!dirOpt) return `subtitles=${ass}`;
  dirOpt = dirOpt.replace(/'/g, '');
  if (process.platform === 'win32') {
    const rel = path.relative(cwd, dirOpt);
    dirOpt = (!path.isAbsolute(rel) ? rel : dirOpt).replace(/\\/g, '/').replace(/:/g, '\\:');
  }
  return `subtitles=${ass}:fontsdir='${dirOpt}'`;
}

export async function renderJob(cfg, job, { product, materials, voice, presenter }, onStep) {
  const dir = path.join(JOBS_DIR, job.id);
  fs.mkdirSync(dir, { recursive: true });
  const n = job.segments.length;

  // 1. 配音（做过就不重做）
  if (!job.audioDone) {
    job.segAudio = [];
    if (job.audioVoice !== voice?.id) { for (const f of fs.readdirSync(dir)) if (/^a\d{3}(_raw)?\.wav$/.test(f)) fs.rmSync(path.join(dir, f), { force: true }); }
    job.audioVoice = voice?.id;
    for (let i = 0; i < n; i++) {
      onStep(`配音 ${i + 1}/${n}`, 5 + 35 * i / n);
      const raw = path.join(dir, `a${String(i).padStart(3, '0')}_raw.wav`);
      const wav = path.join(dir, `a${String(i).padStart(3, '0')}.wav`);
      // 重新合成时，已经配好的句子直接用，不重复花钱
      const done = fs.existsSync(wav) && fs.statSync(wav).size > 1000 && job.audioVoice === voice?.id;
      if (!done) {
        await tts(cfg, job.segments[i].text, voice, raw);
        await run(cfg.ffmpeg, ['-y', '-i', raw, '-af', `apad=pad_dur=${PAD}`, '-ar', '44100', '-ac', '1', '-c:a', 'pcm_s16le', wav]);
      }
      job.segAudio.push({ file: path.basename(wav), dur: await duration(cfg, wav) });
    }
    job.audioDone = true;
  }

  // 2. 数字人：按段切成不超过 18 秒的片段，提交生成，等全部好了再往下
  const avIdx = avatarSegments(job);
  if (avIdx.length && presenter && !job.avatarDone) {
    if (!job.avatar) {
      onStep('准备数字人', 42);
      job.avatar = { pieces: await planPieces(cfg, job, avIdx, dir, presenter) };
    }
    const pending = job.avatar.pieces.filter(p => p.status !== 'done');
    if (pending.length) return { waiting: true, pieces: job.avatar.pieces };
    job.avatarDone = true;
  }

  const segs = job.segments.map((s, i) => ({ ...s, material: materials.find(m => m.id === s.materialId) || null, audio: path.join(dir, job.segAudio[i].file), audioDur: job.segAudio[i].dur, dur: job.segAudio[i].dur }));
  const total = segs.reduce((a, s) => a + s.dur, 0);

  // 3. 每句配画面（数字人的句子用数字人视频）
  for (let i = 0; i < n; i++) {
    onStep(`画面 ${i + 1}/${n}`, 45 + 35 * i / n);
    segs[i].video = job.avatarDone && avIdx.includes(i) ? await avatarShot(cfg, job, i, dir) : await makeShot(cfg, segs[i], i, dir);
  }

  // 4. 拼接
  onStep('拼接', 82);
  fs.writeFileSync(path.join(dir, 'v.txt'), segs.map(s => `file '${path.basename(s.video)}'`).join('\n'));
  fs.writeFileSync(path.join(dir, 'a.txt'), segs.map(s => `file '${path.basename(s.audio)}'`).join('\n'));
  await run(cfg.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', 'v.txt', '-c', 'copy', 'video.mp4'], { cwd: dir });
  await run(cfg.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', 'a.txt', '-c', 'copy', 'voice.wav'], { cwd: dir });

  // 5. 字幕、批准文号、AI 标识，合成最终视频
  onStep('加字幕、合成', 88);
  const approval = product && job.nature !== 'kepu' ? product.approval : (product && job.showApproval ? product.approval : '');
  fs.writeFileSync(path.join(dir, 'subs.ass'), buildAss({ cfg, segments: segs, total, approval }));
  const safeTitle = (job.title || '成片').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 30);
  const outName = `${safeTitle}_${job.id}.mp4`;
  const vf = subsFilter(cfg, 'subs.ass', dir);
  await run(cfg.ffmpeg, ['-y', '-i', 'video.mp4', '-i', 'voice.wav', '-vf', vf, '-map', '0:v', '-map', '1:a',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k',
    '-movflags', '+faststart', '-shortest', path.join(OUTPUTS, outName)], { cwd: dir });
  onStep('完成', 100);
  return { output: outName, duration: Math.round(total * 10) / 10 };
}

// 哪几句用数字人：纯数字人口播 = 每一句；数字人混剪 = 分镜表里开了「数字人」的镜头（旧版的「开头和结尾」按老规则）
export function avatarSegments(job) {
  const n = job.segments.length;
  if (job.avatarMode === 'full') return job.segments.map((_, i) => i);
  if (job.avatarMode === 'mix' && job.segments.some(s => typeof s.avatar === 'boolean')) return job.segments.map((s, i) => s.avatar ? i : -1).filter(i => i >= 0);
  if (job.avatarMode === 'ends' || job.avatarMode === 'mix') return job.segments.map((s, i) => (i === 0 || i === n - 1 || /开头|结尾|下单|引导/.test(s.role || '')) ? i : -1).filter(i => i >= 0);
  return [];
}

// 给一串连续的数字人句子挑底片：分镜里指定了就用指定的；否则按句子作用挑「适合讲这个」的底片，
// 手拿产品的底片只给讲产品、用法的句子；同一条视频里尽量换着用
export function pickClip(clips, segs, used = {}) {
  if (!clips.length) return null;
  const want = segs.find(s => s.clipId)?.clipId;
  if (want) { const c = clips.find(x => x.id === want); if (c) return c; }
  const rk = roleKey(segs[0].role), roleName = segs[0].role;
  const prodish = ['product', 'usage'].includes(rk);
  const score = c => ((c.uses || []).includes(roleName) ? 6 : 0) + (c.action === '手拿产品' ? (prodish ? 5 : -8) : 0) - (used[c.id] || 0) * 3 + ((c.id.charCodeAt(c.id.length - 1) % 7) * 0.01);
  return [...clips].sort((a, b) => score(b) - score(a))[0];
}

// 连续的数字人句子拼成一段音频；每片记下它覆盖哪几句、各从哪儿到哪儿。
// 有审核过的底片：用「底片 + 改口型」，一段最长 60 秒，换底片的地方断开；没有底片：用照片让 H3 现生成，一段最长 14 秒
async function planPieces(cfg, job, avIdx, dir, presenter) {
  const clips = (presenter.clips || []).filter(c => c.status === 'ok');
  // 改口型的引擎没填 Key 时不能假装生成：有别的 Key（真要出片）就退回用照片现生成；一个 Key 都没有才是演示模式
  const lipReady = !lipMock(cfg) || (!cfg.apiKey && !cfg.autodlToken);
  const clipMode = clips.length > 0 && !!ENGINES[cfg.lipEngine || 'latentsync'] && lipReady;
  if (clips.length && !lipReady) job.notes = [...new Set([...(job.notes || []), `形象有底片，但「${ENGINES[cfg.lipEngine || 'latentsync']}」还没填 Key，这次用照片现生成`])];
  const maxLen = clipMode ? MAX_PIECE : MAX_CHUNK;
  const runs = [];
  // 连着的句子用同一段底片；指定的底片不同、或者从「讲知识」转到「讲产品、用法」（要换手拿产品的底片）时断开
  const prodish = i => ['product', 'usage'].includes(roleKey(job.segments[i].role));
  const sameRun = (a, b) => (job.segments[a].clipId || '') === (job.segments[b].clipId || '') && (!clipMode || job.segments[b].clipId || prodish(a) === prodish(b));
  for (const i of avIdx) { const r = runs[runs.length - 1]; if (r && r[r.length - 1] === i - 1 && sameRun(r[r.length - 1], i)) r.push(i); else runs.push([i]); }
  const pieces = [], used = {};
  for (const r of runs) {
    const clip = clipMode ? pickClip(clips, r.map(i => job.segments[i]), used) : null;
    if (clip) used[clip.id] = (used[clip.id] || 0) + 1;
    let cur = [], curDur = 0;
    const flush = () => { if (cur.length) pieces.push({ spans: cur, dur: curDur, clipId: clip?.id || null }); cur = []; curDur = 0; };
    for (const i of r) {
      const d = job.segAudio[i].dur;
      if (d <= maxLen) { if (curDur + d > maxLen) flush(); cur.push({ seg: i, from: 0, len: d }); curDur += d; }
      else { flush(); for (let from = 0; from < d - 0.05; from += maxLen) { const len = Math.min(maxLen, d - from); pieces.push({ spans: [{ seg: i, from, len }], dur: len, clipId: clip?.id || null }); } }
    }
    flush();
  }
  for (const [k, p] of pieces.entries()) {
    const out = path.join(dir, `av${k}.mp3`);
    const inputs = p.spans.flatMap(sp => ['-ss', sp.from.toFixed(3), '-t', sp.len.toFixed(3), '-i', path.join(dir, job.segAudio[sp.seg].file)]);
    await run(cfg.ffmpeg, ['-y', ...inputs, '-filter_complex', `${p.spans.map((_, j) => `[${j}:a]`).join('')}concat=n=${p.spans.length}:v=0:a=1[a]`, '-map', '[a]', '-ar', '24000', '-ac', '1', '-b:a', '128k', out]);
    if (p.clipId) {
      const clip = clips.find(c => c.id === p.clipId);
      const base = path.join(dir, `avb${k}.mp4`);
      await prepareBase(cfg, clip.abs, p.dur + 0.3, base);
      Object.assign(p, { mode: 'clip', audio: path.basename(out), base: path.basename(base), engine: cfg.lipEngine || 'latentsync', key: `${hashFiles(clip.abs, out)}_${cfg.lipEngine || 'latentsync'}`, status: 'new' });
    } else {
      Object.assign(p, { mode: 'photo', audio: path.basename(out), key: `${hashFiles(presenter.imageAbs, out)}_${cfg.avatarResolution || '480P'}`, status: 'new' });
    }
  }
  return pieces;
}

// 从数字人片段里截出第 i 句
async function avatarShot(cfg, job, i, dir) {
  const W = cfg.width, H = cfg.height, fit = `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=30`;
  const parts = [];
  for (const p of job.avatar.pieces) {
    let off = 0;
    for (const sp of p.spans) {
      if (sp.seg === i) {
        const f = path.join(dir, `avs${i}_${parts.length}.mp4`);
        await run(cfg.ffmpeg, ['-y', '-ss', off.toFixed(3), '-i', path.join(AVATAR_DIR, p.key + '.mp4'), '-t', sp.len.toFixed(3), '-vf', `${fit},tpad=stop_mode=clone:stop_duration=${sp.len.toFixed(3)}`, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', f]);
        parts.push(f);
      }
      off += sp.len;
    }
  }
  if (parts.length === 1) return parts[0];
  const list = path.join(dir, `avs${i}.txt`), out = path.join(dir, `avs${i}.mp4`);
  fs.writeFileSync(list, parts.map(f => `file '${path.basename(f)}'`).join('\n'));
  await run(cfg.ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out], { cwd: dir });
  return out;
}

// 素材入库时：读时长、画面方向、生成缩略图；长视频找出镜头切换点，建议切成几段
export async function probeMaterial(cfg, file) {
  const full = path.join(MEDIA, file);
  const isImage = /\.(jpe?g|png|webp|bmp)$/i.test(file);
  const base = file.replace(/\.[^.]+$/, '');
  const thumb = base + '_thumb.jpg';
  let dur = 0, cuts = [];
  const dims = (await run(cfg.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,avg_frame_rate:stream_side_data=rotation', '-of', 'csv=p=0:s=x', full])).trim().split('\n')[0];
  const parts = dims.split('x');
  let [w, h] = parts.map(Number);
  const fr = (parts[2] || '').split('/').map(Number);
  const fps = !isImage && fr[1] ? Math.round(fr[0] / fr[1]) : 0;
  if (/-?90/.test(parts.slice(3).join('x'))) [w, h] = [h, w];
  if (!isImage) {
    dur = await duration(cfg, full);
    if (!(await hasStream(cfg, full, 'video'))) throw new Error('这个文件里没有画面');
    await run(cfg.ffmpeg, ['-y', '-ss', Math.min(1, dur / 2).toFixed(2), '-i', full, '-frames:v', '1', '-vf', 'scale=360:-2', path.join(MEDIA, thumb)]);
  } else {
    await run(cfg.ffmpeg, ['-y', '-i', full, '-vf', 'scale=360:-2', path.join(MEDIA, thumb)]);
  }
  return { type: isImage ? 'image' : 'video', duration: Math.round(dur * 10) / 10, thumb, orient: w > h ? 'h' : 'v', width: w || 0, height: h || 0, fps, size: fs.statSync(full).size, cuts };
}

// 给 AI 看的几帧：视频按 15%、40%、65%、90% 截 4 张，图片就 1 张；缩到 512 宽，省钱
export async function grabFrames(cfg, m, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const src = path.join(MEDIA, m.file), out = [];
  const ts = m.type === 'video' ? [0.15, 0.4, 0.65, 0.9].map(f => (m.clipStart || 0) + (m.duration || 1) * f) : [null];
  for (const [k, t] of ts.entries()) {
    const f = path.join(dir, `${m.id}_${k}.jpg`);
    await run(cfg.ffmpeg, ['-y', ...(t === null ? [] : ['-ss', t.toFixed(2)]), '-i', src, '-frames:v', '1', '-vf', 'scale=512:-2', '-q:v', '4', f]);
    if (fs.existsSync(f)) out.push(f);
  }
  return out;
}
