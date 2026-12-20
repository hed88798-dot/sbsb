// AI 模型的「主用 + 备用」：主用的模型调不通（被平台下线、没开通、不存在）时，自动换备用再试一次，之后这次运行期间都直接用备用。
// 界面上只显示「标准版 / 新版·均衡」这样的名字，不显示厂商和模型名（员工也能看到设置页）
// 平台下线安排（核对于 2026-12-21）：qwen-plus、qwen3-vl-plus、qwen3-asr-flash、qwen3-tts-flash、videoretalk 在 2027-03-01 停用
export const SLOTS = {
  text: {
    label: '写文案、出分镜、合规检查', key: 'textModel', backupKey: 'textBackup', def: 'qwen-plus', backup: 'qwen3.7-plus',
    options: [['qwen-plus', '标准版（3 月 1 日停用）'], ['qwen3.7-plus', '新版·均衡'], ['qwen3.8-flash', '新版·省钱'], ['qwen4-max', '新版·效果最好']]
  },
  vision: {
    label: '看图（挑素材、查底片字幕）', key: 'visionModel', backupKey: 'visionBackup', def: 'qwen3-vl-plus', backup: 'qwen3.7-plus',
    options: [['qwen3-vl-plus', '标准版（3 月 1 日停用）'], ['qwen3.7-plus', '新版·均衡'], ['qwen3.8-flash', '新版·省钱'], ['qwen4-max', '新版·效果最好']]
  },
  asr: {
    label: '语音转文字（参考视频提文案）', key: 'asrModel', backupKey: 'asrBackup', def: 'qwen3-asr-flash', backup: 'qwen-audio-3.1-asr-flash',
    options: [['qwen3-asr-flash', '标准版（3 月 1 日停用）'], ['qwen-audio-3.1-asr-flash', '新版']]
  }
};
const KNOWN = id => Object.values(SLOTS).some(s => s.options.some(o => o[0] === id));

// 「模型没了」一类的报错：换备用有意义；别的错（网络、额度、内容）换了也没用
export const GONE = /Model not exist|model[_ ]?not[_ ]?found|ModelNotFound|does not exist|not exist|Model access denied|Unpurchased|deprecated|offline|已下线|不存在|未开通/i;
export const isGone = (status, msg) => status === 404 || GONE.test(String(msg || ''));

// 运行中记下哪些主用模型已经调不通、正在用哪个备用（设置页显示，重启后重新试主用）
export const fallen = {};

export function backupOf(cfg, model) {
  for (const s of Object.values(SLOTS)) if ((cfg[s.key] || s.def) === model) { const b = cfg[s.backupKey] || s.backup; return b && b !== model ? b : null; }
  return null;
}

// 读设置时补齐默认值；不认识的模型名（以前手填的）保留，界面上显示成「自定义」
export function normalize(cfg) {
  for (const s of Object.values(SLOTS)) {
    if (!cfg[s.key]) cfg[s.key] = s.def;
    if (!cfg[s.backupKey] || cfg[s.backupKey] === cfg[s.key]) cfg[s.backupKey] = cfg[s.key] === s.backup ? s.options.find(o => o[0] !== cfg[s.key])[0] : s.backup;
  }
  return cfg;
}

// 给界面用：每项功能的选项（只有显示名）、当前主用备用、是否已切到备用
export function publicSlots(cfg) {
  return Object.fromEntries(Object.entries(SLOTS).map(([k, s]) => {
    const cur = cfg[s.key], bak = cfg[s.backupKey];
    const opts = s.options.map(([id, name]) => ({ id, name }));
    for (const id of [cur, bak]) if (id && !KNOWN(id)) opts.push({ id, name: '自定义' });
    return [k, { label: s.label, options: opts, main: cur, backup: bak, usingBackup: !!fallen[cur] }];
  }));
}

export function setFromBody(next, body) {
  for (const [k, s] of Object.entries(SLOTS)) {
    const b = body.slots?.[k]; if (!b) continue;
    const ok = id => typeof id === 'string' && id.trim() && (KNOWN(id) || id === next[s.key] || id === next[s.backupKey]);
    if (ok(b.main)) { if (b.main !== next[s.key]) delete fallen[next[s.key]]; next[s.key] = b.main; }
    if (ok(b.backup)) next[s.backupKey] = b.backup;
  }
  if (body.slots?.voiceMale) next.voiceBackupMale = String(body.slots.voiceMale);
  if (body.slots?.voiceFemale) next.voiceBackupFemale = String(body.slots.voiceFemale);
  return next;
}
