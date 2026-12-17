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
  avatar: 'minimax_h3_image_audio_to_video',     // H3 图生视频-音频同步（自动对口型，1 张图 + 1 段音频，1–15 秒）
  clip: 'minimax_h3_801'                          // H3 九图 15 秒（无字幕版）：生成数字人底片。H3 会把提示词当台词念出来并配上字幕，这版专门压字幕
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

// 读工作流的参数规则：先在线读官方详情（GET www.autodl.art/api/v1/comfyui/workflows/{id}，规则在 data.input_rules，键就是字段名），
// 读不到就用内置的规则表（lib/h3-workflows.json）。只往请求里放工作流真的有的字段，多一个都会被拒（「存在未定义的参数」）
const BUILTIN = JSON.parse(fs.readFileSync(new URL('./h3-workflows.json', import.meta.url), 'utf8')).workflows;
const DETAIL_BASE = process.env.AUTODL_BASE || 'https://www.autodl.art';
const ruleCache = new Map();
function normRules(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const entries = Array.isArray(raw) ? raw.map(r => [r.name ?? r.key ?? r.field_name, r]) : Object.entries(raw);
  const out = {};
  for (const [k, r] of entries) {
    if (!k || typeof r !== 'object') continue;
    out[k] = { type: String(r.type || '').toLowerCase(), required: !!r.required, min: r.min, max: r.max,
      options: (r.options || []).map(o => typeof o === 'object' ? (o.label ?? o.value) : o).map(String), default: r.default };
  }
  return Object.keys(out).length ? out : null;
}
async function rulesOf(cfg, wf) {
  if (ruleCache.has(wf)) return ruleCache.get(wf);
  let rules = null, from = 'builtin';
  try {
    const res = await fetch(`${DETAIL_BASE}/api/v1/comfyui/workflows/${encodeURIComponent(wf)}`, { headers: { 'Content-Type': 'application/json', ...(cfg.autodlToken ? { Authorization: cfg.autodlToken } : {}) }, signal: AbortSignal.timeout(20000) });
    const j = await res.json();
    rules = normRules(j?.data?.input_rules ?? j?.data?.rules);
    if (rules) from = 'online';
  } catch {}
  if (!rules) rules = BUILTIN[wf] ? normRules(BUILTIN[wf].rules) : null;
  const r = { rules, from };
  if (rules) ruleCache.set(wf, r);
  return r;
}
// 分辨率：在工作流给的选项里，优先选竖屏、想要的档位（768 / 480）
function pickRes(rule, want) {
  const o = rule?.options || [];
  return o.find(x => x.startsWith(want) && x.includes('竖')) || o.find(x => x.includes('竖')) || rule?.default || o[0] || `${want}p竖`;
}
const dataUrl = (file, mime) => `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
const ORDER = k => (k === 'first_frame' ? -2 : k === 'last_frame' ? -1 : Number((k.match(/(\d+)$/) || [0, 99])[1]));

// kind：t2v（文生视频）/ i2v（用图生成）/ avatar（数字人对口型）
export async function submit(cfg, kind, { prompt, duration, imageFile, imageFiles, audioFile, resolution }) {
  const wf = (cfg.h3 || {})[kind] || DEFAULT_WORKFLOWS[kind];
  const pics = (imageFiles || (imageFile ? [imageFile] : [])).filter(Boolean);
  const mime = f => /\.png$/i.test(f) ? 'image/png' : 'image/jpeg';
  const { rules } = await rulesOf(cfg, wf);
  const want = String(resolution || cfg.h3Resolution || '768').replace(/\D/g, '') || '768';
  const body = {};
  let sec = Math.round(Math.max(1, Math.min(MAX_SEC, Number(duration) || 5)));
  if (!rules) {
    // 不认识的工作流、又读不到规则：按最常见的字段名猜
    if (prompt) body.prompt = prompt;
    body.duration = sec; body.resolution = `${want}p竖`;
    pics.forEach((f, k) => { body[`ref_image_${k}`] = dataUrl(f, mime(f)); });
  } else {
    const has = k => k in rules;
    // 提示词：有的工作流（比如对口型）根本没有提示词字段，就不传
    const pk = has('prompt') ? 'prompt' : Object.keys(rules).find(k => rules[k].type === 'prompt');
    if (pk && prompt) body[pk] = prompt;
    // 时长：duration 或 audio_duration，按上下限裁
    const dk = has('duration') ? 'duration' : has('audio_duration') ? 'audio_duration' : null;
    if (dk) { const r = rules[dk]; if (r.min !== undefined) sec = Math.max(Number(r.min), sec); if (r.max !== undefined) sec = Math.min(Number(r.max), sec); body[dk] = sec; }
    if (has('resolution')) body.resolution = pickRes(rules.resolution, want);
    // 图片：有首帧字段放首帧（尾帧必填时放同一张），否则放第一个图片字段
    const imgs = Object.keys(rules).filter(k => rules[k].type === 'image').sort((a, b) => ORDER(a) - ORDER(b));
    const auds = Object.keys(rules).filter(k => rules[k].type === 'audio').sort((a, b) => ORDER(a) - ORDER(b));
    if (pics.length) {
      if (!imgs.length) throw new Error(`工作流 ${wf} 不收图片，换一个能用图生成的工作流`);
      if (has('first_frame')) { const url = dataUrl(pics[0], mime(pics[0])); body.first_frame = url; if (rules.last_frame?.required) body.last_frame = url; }
      else { const slots = imgs.filter(k => k !== 'first_frame' && k !== 'last_frame'); pics.slice(0, slots.length).forEach((f, k) => { body[slots[k]] = dataUrl(f, mime(f)); }); }
    } else if (imgs.some(k => rules[k].required)) throw new Error(`工作流 ${wf} 必须要一张图片`);
    if (audioFile) {
      if (!auds.length) throw new Error(`工作流 ${wf} 不收音频，数字人要用「图生视频-音频同步」类的工作流`);
      const mp3 = audioFile.replace(/\.\w+$/, '') + '.h3.mp3';
      await run(cfg.ffmpeg, ['-y', '-i', audioFile, '-ac', '1', '-ar', '32000', '-b:a', '96k', mp3]);
      body[auds[0]] = dataUrl(mp3, 'audio/mpeg');
      fs.rmSync(mp3, { force: true });
    }
  }
  let d;
  try { d = await call(cfg, 'POST', `/api/v1/comfyui/comfyui_workflow/${encodeURIComponent(wf)}`, body); }
  catch (e) { throw new Error(`${e.message}（工作流 ${wf}，传了这些字段：${Object.keys(body).join('、')}）`); }
  const taskId = d?.task_id || d?.taskId;
  if (!taskId) throw new Error('AutoDL 没有返回任务号：' + JSON.stringify(d).slice(0, 200));
  return { taskId: String(taskId), workflow: wf, seconds: sec, fields: Object.keys(body) };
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
