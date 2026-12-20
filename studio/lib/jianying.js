// 剪映草稿：把一条已经合成好的视频，按镜头拆成剪映能打开的草稿（画面、配音、背景音乐、字幕各一条轨道），
// 员工在剪映里加特效、调细节，再从剪映导出；导出的成片由 findExports 找回来，接回成片管理和发布排期。
// 草稿格式参考开源项目 pyJianYingDraft（Apache-2.0），见 lib/jy/NOTICE.txt。剪映不提供官方接口，升级后可能要跟着改。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { duration } from './ff.js';
import { subtitleChunks, flowerMarks, FLOWER_TERMS, PAD } from './render.js';
import { JOBS_DIR } from './store.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TPL = JSON.parse(fs.readFileSync(path.join(HERE, 'jy', 'draft_content_template.json'), 'utf8'));
const META = JSON.parse(fs.readFileSync(path.join(HERE, 'jy', 'draft_meta_info.json'), 'utf8'));
const hex = () => crypto.randomUUID().replace(/-/g, '');
const US = s => Math.round(s * 1e6); // 剪映的时间单位是微秒

// 剪映草稿文件夹的默认位置（用户在剪映「全局设置 → 草稿位置」里改过的话，要在系统设置里填）
export function defaultDraftRoots() {
  const h = os.homedir(), local = process.env.LOCALAPPDATA || path.join(h, 'AppData', 'Local');
  return process.platform === 'win32'
    ? [path.join(local, 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft')]
    : [path.join(h, 'Movies', 'JianyingPro', 'User Data', 'Projects', 'com.lveditor.draft')];
}
export function findDraftRoot(cfg) {
  const list = [cfg.jyDraftDir, ...defaultDraftRoots()].filter(Boolean);
  return list.find(d => { try { return fs.statSync(d).isDirectory(); } catch { return false; } }) || null;
}
// 剪映导出的视频可能放的地方：设置里填的 + 常见的几个文件夹
export function exportDirs(cfg) {
  const h = os.homedir();
  return [...new Set([cfg.jyExportDir, path.join(h, 'Movies'), path.join(h, 'Videos'), path.join(h, 'Desktop'), path.join(h, 'Documents'), path.join(h, 'Downloads'), path.join(h, 'Movies', 'JianyingPro'), path.join(h, 'Videos', 'JianyingPro')].filter(Boolean))];
}

const FLOWER_RGB = { yellow: [1, 0.824, 0], red: [1, 0.235, 0.235], green: [0.416, 0.682, 0.165], box: [1, 0.882, 0] };

function speed() { return { curve_speed: null, id: hex(), mode: 0, speed: 1.0, type: 'speed' }; }
function seg(materialId, start, dur, { source = null, volume = 1.0, refs = [], clip = null, renderIndex = 0 }) {
  return {
    enable_adjust: true, enable_color_correct_adjust: false, enable_color_curves: true, enable_color_match_adjust: false, enable_color_wheels: true, enable_lut: true, enable_smart_color_adjust: false,
    last_nonzero_volume: 1.0, reverse: false, track_attribute: 0, track_render_index: 0, visible: true,
    id: hex(), material_id: materialId, target_timerange: { start: US(start), duration: US(dur) }, common_keyframes: [], keyframe_refs: [],
    source_timerange: source, speed: 1.0, volume, extra_material_refs: refs, is_tone_modify: false,
    clip: clip ? { alpha: 1.0, flip: { horizontal: false, vertical: false }, rotation: 0.0, scale: { x: 1.0, y: 1.0 }, transform: { x: clip.x || 0, y: clip.y || 0 } } : null,
    ...(clip ? { uniform_scale: { on: true, value: 1.0 } } : {}),
    hdr_settings: clip && clip.video ? { intensity: 1.0, mode: 1, nits: 1000 } : null,
    render_index: renderIndex
  };
}
function track(type, name, segments) { return { attribute: 0, flag: 0, id: hex(), is_default_name: false, name, segments, type }; }
function textMaterial(text, { size, color = [1, 1, 1], marks = [], markColor, markSize, bold = true, border = true }) {
  const base = (range, c, sz) => ({ fill: { alpha: 1.0, content: { render_type: 'solid', solid: { alpha: 1.0, color: c } } }, range, size: sz, bold, italic: false, underline: false, strokes: border ? [{ content: { solid: { alpha: 1.0, color: [0, 0, 0] } }, width: 0.08 }] : [] });
  const styles = []; let p = 0;
  for (const m of marks) {
    if (m.i > p) styles.push(base([p, m.i], color, size));
    styles.push(base([m.i, m.i + m.len], markColor, markSize)); p = m.i + m.len;
  }
  if (p < text.length || !styles.length) styles.push(base([p, text.length], color, size));
  return { id: hex(), content: JSON.stringify({ styles, text }), typesetting: 0, alignment: 1, letter_spacing: 0.0, line_spacing: 0.02, line_feed: 1, line_max_width: 0.82, force_apply_line_max_width: false, check_flag: border ? 15 : 7, type: 'text', global_alpha: 1.0 };
}
function audioMaterial(file, dur) { const id = hex(); return { app_id: 0, category_id: '', category_name: 'local', check_flag: 3, copyright_limit_type: 'none', duration: US(dur), effect_id: '', formula_id: '', id, local_material_id: id, music_id: id, name: path.basename(file), path: file, source_platform: 0, type: 'extract_music', wave_points: [] }; }
function videoMaterial(file, dur, w, h) { const id = hex(); return { audio_fade: null, category_id: '', category_name: 'local', check_flag: 63487, crop: { upper_left_x: 0.0, upper_left_y: 0.0, upper_right_x: 1.0, upper_right_y: 0.0, lower_left_x: 0.0, lower_left_y: 1.0, lower_right_x: 1.0, lower_right_y: 1.0 }, crop_ratio: 'free', crop_scale: 1.0, duration: US(dur), height: h, id, local_material_id: '', material_id: id, material_name: path.basename(file), media_path: '', path: file, type: 'video', width: w }; }

export const draftNameOf = job => `${String(job.title || "成片").replace(/[\\/:*?"<>|\s，。！？、：；,.!?;:]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 20)}_${job.id}`;

// 生成草稿。用的是合成时留下的中间文件（每个镜头的画面、每句配音），所以只能给合成好的视频做
export async function exportDraft(cfg, job, { root, product, musicFile }) {
  const dir = path.join(JOBS_DIR, job.id);
  const list = f => { try { return fs.readFileSync(path.join(dir, f), 'utf8').split('\n').map(l => l.match(/^file '(.+)'$/)?.[1]).filter(Boolean).map(x => path.join(dir, x)); } catch { return []; } };
  const vids = list('v.txt'), auds = list('a.txt');
  if (!vids.length || vids.length !== auds.length || !vids.every(f => fs.existsSync(f))) throw new Error('这条视频的中间文件不全（可能是旧版本做的或已经清理），重新合成一次再导出到剪映');
  const name = draftNameOf(job), out = path.join(root, name), media = path.join(out, 'materials');
  // 已经生成过新版草稿（带素材文件夹）就不重做，免得冲掉员工在剪映里的修改
  if (fs.existsSync(path.join(media, '.ok')) && fs.existsSync(path.join(out, 'draft_content.json'))) return { name, path: out, reused: true };
  fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(media, { recursive: true });
  // 素材复制进剪映自己的草稿文件夹：Mac 版剪映有沙盒，读不了别的文件夹里的文件（会显示「暂无访问权限」）
  const place = src => { const dst = path.join(media, path.basename(src)); if (!fs.existsSync(dst)) fs.copyFileSync(src, dst, fs.constants.COPYFILE_FICLONE); return dst; };
  const W = cfg.width, H = cfg.height;
  const d = JSON.parse(JSON.stringify(TPL));
  d.id = crypto.randomUUID().toUpperCase(); d.canvas_config = { width: W, height: H, ratio: 'original' }; d.fps = 30;
  const M = d.materials, vSegs = [], aSegs = [], tSegs = [], bSegs = [], appr = [];
  let t = 0;
  const pack = job.pack || {};
  const manual = Array.isArray(pack.flowerWords);
  const keys = pack.flower === false ? null : manual ? pack.flowerWords : [product?.short, product?.name, ...FLOWER_TERMS].filter(Boolean);
  const mColor = FLOWER_RGB[pack.flowerStyle] || FLOWER_RGB.yellow;
  for (let i = 0; i < vids.length; i++) {
    const ad = await duration(cfg, auds[i]), vd = await duration(cfg, vids[i]);
    const dur = Math.min(ad, vd || ad);
    const vm = videoMaterial(place(vids[i]), vd || dur, W, H), sv = speed(); M.videos.push(vm); M.speeds.push(sv);
    vSegs.push(seg(vm.id, t, dur, { source: { start: 0, duration: US(dur) }, refs: [sv.id], clip: { video: true }, renderIndex: 0 }));
    const am = audioMaterial(place(auds[i]), ad), sa = speed(); M.audios.push(am); M.speeds.push(sa);
    aSegs.push(seg(am.id, t, dur, { source: { start: 0, duration: US(dur) }, refs: [sa.id], renderIndex: 1 }));
    // 字幕：和成片一样按 14 个字一行切，按字数分配时间；花字词换颜色、放大一点
    const text = job.segments[i]?.text || '', lines = subtitleChunks(text);
    const chars = lines.reduce((a, l) => a + l.length, 0) || 1, speak = Math.max(0.5, ad - PAD);
    let st = t;
    for (const l of lines) {
      const ld = speak * l.length / chars;
      const tm = textMaterial(l, { size: 9, marks: keys ? flowerMarks(l, keys, { manual }) : [], markColor: mColor, markSize: 10.5 }), stx = speed();
      M.texts.push(tm); M.speeds.push(stx);
      tSegs.push(seg(tm.id, st, ld, { refs: [stx.id], clip: { y: -0.55 }, renderIndex: 3 }));
      st += ld;
    }
    t += dur;
  }
  // 背景音乐：不够长就接着放，最后 1.5 秒淡出；音量就是系统里选的百分比
  if (musicFile && fs.existsSync(musicFile)) {
    const md = await duration(cfg, musicFile); const vol = Math.min(1, Math.max(0, Number(pack.musicVolume ?? 0.15)));
    if (md > 0.5) {
      let at = 0; const mm = audioMaterial(place(musicFile), md); M.audios.push(mm);
      while (at < t - 0.05) {
        const len = Math.min(md, t - at), sp = speed(); M.speeds.push(sp); const refs = [sp.id];
        if (at + len >= t - 0.05) { const f = { id: hex(), fade_in_duration: 0, fade_out_duration: US(Math.min(1.5, len)), fade_type: 0, type: 'audio_fade' }; M.audio_fades.push(f); refs.push(f.id); }
        bSegs.push(seg(mm.id, at, len, { source: { start: 0, duration: US(len) }, volume: vol, refs, renderIndex: 2 })); at += len;
      }
    }
  }
  // 批准文号：左下角小字，整条都在
  if (job.approvalText) {
    const tm = textMaterial(job.approvalText, { size: 4.5, bold: false, border: true }), sp = speed(); M.texts.push(tm); M.speeds.push(sp);
    appr.push(seg(tm.id, 0, t, { refs: [sp.id], clip: { x: -0.5, y: -0.9 }, renderIndex: 4 }));
  }
  d.duration = US(t);
  d.tracks = [track('video', '画面', vSegs), track('audio', '配音', aSegs), ...(bSegs.length ? [track('audio', '背景音乐', bSegs)] : []), track('text', '字幕', tSegs), ...(appr.length ? [track('text', '批准文号', appr)] : [])];

  const json = JSON.stringify(d);
  fs.writeFileSync(path.join(out, 'draft_content.json'), json);
  fs.writeFileSync(path.join(out, 'draft_info.json'), json); // 有的剪映版本读这个名字
  const meta = { ...META, draft_id: crypto.randomUUID().toUpperCase(), draft_name: name, draft_fold_path: out.replace(/\\/g, '/'), draft_root_path: root.replace(/\\/g, '/'), tm_duration: US(t) };
  fs.writeFileSync(path.join(out, 'draft_meta_info.json'), JSON.stringify(meta));
  fs.writeFileSync(path.join(media, '.ok'), '');
  return { name, path: out, duration: t, shots: vSegs.length };
}

// 找剪映导出的成片：文件名里带这条视频的编号（剪映默认用草稿名当文件名）
export function findExports(cfg, ids) {
  const hits = {};
  for (const d of exportDirs(cfg)) {
    let names = []; try { names = fs.readdirSync(d); } catch { continue; }
    for (const n of names) {
      if (!/\.(mp4|mov)$/i.test(n)) continue;
      const id = ids.find(x => n.includes(x)); if (!id) continue;
      const f = path.join(d, n); let st; try { st = fs.statSync(f); } catch { continue; }
      if (st.size < 50 * 1024 || Date.now() - st.mtimeMs < 8000) continue; // 太小或刚写完几秒（剪映可能还在导出）先不收
      if (!hits[id] || st.mtimeMs > hits[id].mtime) hits[id] = { file: f, mtime: st.mtimeMs, size: st.size };
    }
  }
  return hits;
}
