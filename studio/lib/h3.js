// MiniMax H3 视频生成（通过 AutoDL.Art 的 ComfyUI 工作流 API）
// 文档：https://www.autodl.art/docs/comfyui_api/
//   提交：POST https://autodl.art/api/v1/comfyui/comfyui_workflow/{工作流ID}，Body 是这个工作流的参数
//   查询：GET  https://autodl.art/api/v1/comfyui/comfyui_workflow/result/{task_id}
//   鉴权：Authorization: <令牌>（不加 Bearer；令牌在 autodl.art「令牌管理」创建，分组选 ComfyUI）
// 各工作流的参数名不完全一样，先读工作流详情里的 input_rules，按类型把提示词、时长、分辨率、图片、音频填进对应字段
import fs from 'node:fs';
import path from 'node:path';
import { run } from './ff.js';

const BASE = process.env.AUTODL_BASE || 'https://autodl.art';
export const DEFAULT_WORKFLOWS = {
  t2v: 'minimax_h3_lightx2v_no_pic',            // H3 文生视频（1–15 秒，480p/768p）
  i2v: 'minimax_h3_lightx2v_v5_15s',            // H3 多图参考生视频 15 秒（产品图、首帧图当参考，1–15 秒）
  avatar: 'minimax_h3_image_audio_to_video'      // H3 图生视频-音频同步（自动对口型，1 张图 + 1 段音频，1–15 秒）
};
export const MAX_SEC = 15;

async function call(cfg, method, url, body) {
  if (!cfg.autodlToken) throw new Error('还没填 AutoDL 的令牌：设置 → AI 视频（MiniMax H3）');
  const res = await fetch(BASE + url, {
    method, headers: { Authorization: cfg.autodlToken.replace(/^Bearer\s+/i, ''), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(180000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  const bad = !res.ok || !j || (j.code !== undefined && !/^(success|ok|0|200)$/i.test(String(j.code)) && !j.data);
  if (bad) {
    const msg = j?.msg || j?.message || text.slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error(`AutoDL 令牌不对或没有权限（${res.status}）：令牌要在「令牌管理」里创建，分组选 ComfyUI。${msg}`);
    if (res.status === 404) throw new Error(`AutoDL 找不到这个工作流或任务（404），检查设置里的工作流 ID。${msg}`);
    throw new Error(`AutoDL 接口返回错误（${res.status}）：${msg}`);
  }
  return j.data ?? j;
}

// 读工作流的参数规则，整理成 [{name, type, options, min, max, required}]。读不到就返回空，按默认字段名提交
const ruleCache = new Map();
async function rulesOf(cfg, wf) {
  if (ruleCache.has(wf)) return ruleCache.get(wf);
  let list = [];
  try {
    const d = await call(cfg, 'GET', `/api/v1/comfyui/workflows/${encodeURIComponent(wf)}`);
    const raw = d?.input_rules ?? d?.workflow?.input_rules ?? d?.inputs ?? [];
    const arr = Array.isArray(raw) ? raw : Object.entries(raw).map(([k, v]) => ({ name: k, ...(typeof v === 'object' ? v : {}) }));
    list = arr.map(r => ({
      name: r.name ?? r.key ?? r.field ?? r.field_name ?? r.param,
      type: String(r.type ?? r.input_type ?? '').toLowerCase(),
      options: (r.options ?? r.enum ?? r.values ?? r.choices ?? []).map(o => typeof o === 'object' ? (o.value ?? o.label) : o).map(String),
      min: r.min, max: r.max, required: !!(r.required ?? r.is_required)
    })).filter(r => r.name);
  } catch { list = []; }
  ruleCache.set(wf, list);
  return list;
}
const isImg = r => r.type === 'image' || /image|frame|pic|img/i.test(r.name) && !/num|count/i.test(r.name);
const isAud = r => r.type === 'audio' || /audio/i.test(r.name) && !/duration|num|count/i.test(r.name);
// 分辨率：优先选竖屏、想要的档位（768 / 480）
function pickRes(rule, want) {
  const o = rule?.options || [];
  return o.find(x => x.includes(want) && x.includes('竖')) || o.find(x => x.includes('竖')) || o.find(x => x.includes(want)) || o[0] || `${want}p竖`;
}
const dataUrl = (file, mime) => `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;

// kind：t2v（文生视频）/ i2v（用图生成）/ avatar（数字人对口型）
export async function submit(cfg, kind, { prompt, duration, imageFile, audioFile, resolution }) {
  const wf = (cfg.h3 || {})[kind] || DEFAULT_WORKFLOWS[kind];
  const rules = await rulesOf(cfg, wf);
  const has = n => rules.some(r => r.name === n);
  const want = String(resolution || cfg.h3Resolution || '768').replace(/\D/g, '') || '768';
  const body = {};
  // 提示词
  const pr = rules.find(r => /^prompt$/i.test(r.name)) || rules.find(r => r.type === 'prompt') || rules.find(r => /prompt/i.test(r.name) && r.type !== 'image');
  body[pr ? pr.name : 'prompt'] = prompt;
  // 时长（按工作流的上下限裁一下）
  const dr = rules.find(r => /^(duration|seconds|video_duration|length)$/i.test(r.name));
  let sec = Math.round(Math.max(1, Math.min(MAX_SEC, Number(duration) || 5)));
  if (dr) { if (dr.min !== undefined) sec = Math.max(Number(dr.min), sec); if (dr.max !== undefined) sec = Math.min(Number(dr.max), sec); }
  if (!(kind === 'avatar' && dr && !dr.required && !duration)) body[dr ? dr.name : 'duration'] = sec;
  // 分辨率
  const rr = rules.find(r => /resolution|aspect_ratio/i.test(r.name));
  body[rr ? rr.name : 'resolution'] = pickRes(rr, want);
  // 图片：首帧 / 参考图
  if (imageFile) {
    const url = dataUrl(imageFile, /\.png$/i.test(imageFile) ? 'image/png' : 'image/jpeg');
    const imgs = rules.filter(isImg);
    if (has('first_frame')) { body.first_frame = url; if (rules.find(r => r.name === 'last_frame')?.required) body.last_frame = url; }
    else if (imgs.length) body[imgs[0].name] = url;
    else body.ref_image_0 = url;
  }
  // 音频（数字人）：转成 mp3 再传，体积小
  if (audioFile) {
    const mp3 = audioFile.replace(/\.\w+$/, '') + '.h3.mp3';
    await run(cfg.ffmpeg, ['-y', '-i', audioFile, '-ac', '1', '-ar', '32000', '-b:a', '96k', mp3]);
    const aud = rules.filter(isAud);
    body[aud.length ? aud[0].name : 'ref_audio_0'] = dataUrl(mp3, 'audio/mpeg');
    fs.rmSync(mp3, { force: true });
  }
  const d = await call(cfg, 'POST', `/api/v1/comfyui/comfyui_workflow/${encodeURIComponent(wf)}`, body);
  const taskId = d?.task_id || d?.taskId;
  if (!taskId) throw new Error('AutoDL 没有返回任务号：' + JSON.stringify(d).slice(0, 200));
  return { taskId: String(taskId), workflow: wf, seconds: sec };
}

// 查任务：RUNNING / SUCCEEDED（已下载到 outMp4）/ FAILED
export async function check(cfg, taskId, outMp4) {
  const d = await call(cfg, 'GET', `/api/v1/comfyui/comfyui_workflow/result/${encodeURIComponent(taskId)}`);
  const st = String(d?.status || '').toUpperCase();
  if (st === 'SUCCESS' || st === 'COMPLETED' || st === 'SUCCEEDED') {
    const res = (d.results || []).map(r => typeof r === 'string' ? { url: r } : r);
    const v = res.find(r => r.type === 'video') || res.find(r => /\.(mp4|mov|webm)(\?|$)/i.test(r.url || '')) || res[0];
    if (!v?.url) throw new Error('AutoDL 任务完成了，但没有视频地址');
    const dl = await fetch(v.url, { signal: AbortSignal.timeout(300000) });
    if (!dl.ok) throw new Error(`下载生成的视频失败（${dl.status}）`);
    fs.mkdirSync(path.dirname(outMp4), { recursive: true });
    fs.writeFileSync(outMp4, Buffer.from(await dl.arrayBuffer()));
    return { status: 'SUCCEEDED' };
  }
  if (st === 'FAILED' || st === 'ERROR' || st === 'CANCELED' || st === 'CANCELLED') return { status: 'FAILED', error: d?.message || d?.error || d?.msg || '生成失败' };
  return { status: 'RUNNING' };
}
