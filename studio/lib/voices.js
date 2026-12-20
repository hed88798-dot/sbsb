// 音色库：系统音色 + 自己复刻的声音。不同音色走不同的合成接口。
import fs from 'node:fs';

const BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com'; // 只在本地测试时改

// 通义千问3-TTS 的系统音色（走 multimodal-generation 接口）
// 系统音色：不用人名，按「听起来像谁」描述。只留养殖、带货用得上的；外地方言口音那些隐藏（旧视频还能用）
// engine qwen3：千问3 配音；engine speech：百炼 CosyVoice-v3-Flash（音色多，有的能切河南话、山东话）
const Q3 = (voice, name, gender, desc, group, hidden) => ({ id: 'qwen3:' + voice, kind: 'system', engine: 'qwen3', voice, name: `${name}（${gender}）`, gender, desc, group, hidden: !!hidden, tags: [gender + '声', group] });
const CV = (id, voice, name, gender, desc, group, instruction) => ({ id: 'cosy:' + id, kind: 'system', engine: 'speech', model: 'cosyvoice-v3-flash', voice, ...(instruction ? { instruction } : {}), name: `${name}（${gender}）`, gender, desc, group, tags: [gender + '声', group] });
export const SYSTEM_VOICES = [
  CV('henan-f', 'longanhuan_v3', '河南话', '女', '年轻姑娘说河南话，爽快热情', '方言', '请用河南话表达。'),
  CV('shandong-f', 'longanhuan_v3', '山东话', '女', '年轻姑娘说山东话，实在热情', '方言', '请用山东话表达。'),
  CV('laobo', 'longlaobo_v3', '老大爷', '男', '六十多岁的老人，沧桑有阅历，像村里的老把式', '接地气'),
  Q3('Arthur', '农村老大爷', '男', '朴实沧桑，像村里讲古的老人', '接地气'),
  CV('laoyi', 'longlaoyi_v3', '老阿姨', '女', '六十多岁的阿姨，烟火气足，说话从容', '接地气'),
  Q3('Vincent', '中年大叔', '男', '嗓子沙哑有力，像跑过很多养殖场的老师傅', '接地气'),
  CV('sanshu', 'longsanshu_v3', '稳重大哥', '男', '三四十岁，沉稳有质感，讲道理让人信', '接地气'),
  CV('yuan', 'longyuan_v3', '温暖大姐', '女', '三十多岁，温暖亲切，像邻居大姐', '接地气'),
  CV('anxuan', 'longanxuan_v3', '直播带货女声', '女', '三四十岁，经典直播间口吻，适合带货', '带货'),
  CV('anran', 'longanran_v3', '活泼女声', '女', '三十多岁，活泼有劲，适合开头抓人', '带货'),
  Q3('Ethan', '阳光男声', '男', '普通话带点北方口音，有活力', '普通话'),
  Q3('Andre', '稳重男声', '男', '低沉有磁性，听着踏实', '普通话'),
  Q3('Neil', '播报男声', '男', '字正腔圆，像新闻主播', '普通话'),
  Q3('Cherry', '亲切女声', '女', '阳光亲切，像邻家姑娘', '普通话'),
  Q3('Serena', '温柔女声', '女', '温柔，语速平稳', '普通话'),
  Q3('Maia', '知性女声', '女', '知性温和', '普通话'),
  Q3('Elias', '讲解女声', '女', '讲知识条理清楚，像老师', '普通话'),
  // 以前版本有、现在不在列表里显示的（旧视频、旧形象绑定的还能继续用）
  ...[['Marcus', '陕西口音', '男'], ['Eric', '四川口音', '男'], ['Sunny', '四川口音', '女'], ['Dylan', '北京口音', '男'], ['Peter', '天津口音', '男'], ['Jada', '上海口音', '女'], ['Li', '南京口音', '男'], ['Roy', '闽南口音', '男'], ['Rocky', '粤语', '男'], ['Kiki', '粤语', '女'], ['Chelsie', '女声', '女']]
    .map(([v, n, g]) => Q3(v, n, g, '', '其它', true))
];

// 旧数据里的音色是 'Cherry' 这样的名字，统一换成音色库里的 id
export const normId = v => !v ? '' : v.includes(':') ? v : 'qwen3:' + v;

export function findVoice(list, id, fallbackId) {
  const all = [...SYSTEM_VOICES, ...list];
  return all.find(v => v.id === normId(id)) || all.find(v => v.id === normId(fallbackId)) || SYSTEM_VOICES[0];
}

async function call(cfg, url, body) {
  const res = await fetch(BASE + url, {
    method: 'POST', headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(120000)
  });
  const text = await res.text();
  let j; try { j = JSON.parse(text); } catch { j = null; }
  if (!res.ok || j?.code) throw new Error(`语音接口返回错误（${res.status}）：${j?.message || j?.code || text.slice(0, 200)}`);
  return j;
}
async function download(url, out) {
  const r = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!r.ok) throw new Error(`下载配音失败（${r.status}）`);
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
}

// 合成一句话。entry 是音色库里的一条
// 百炼偶尔会临时出错（比如 500「Receive batching backend response failed」、限流 429、网络断开），等一下再试就好
const TRANSIENT = /（5\d\d）|（429）|batching|backend|Throttling|timeout|timed out|fetch failed|ECONNRESET|socket|下载配音失败/i;
// 千问3 配音的系统音色在平台停用（报模型不存在）后，自动换成设置里同性别的替补音色，这次运行期间都直接用替补
const GONE = /Model not exist|model[_ ]?not[_ ]?found|ModelNotFound|does not exist|Model access denied|Unpurchased|deprecated|已下线|不存在/i;
export const VOICE_BACKUP = { 男: 'cosy:sanshu', 女: 'cosy:yuan' };
export const ttsFallen = { on: false };
export function backupVoice(cfg, entry) {
  const id = entry.gender === '男' ? (cfg.voiceBackupMale || VOICE_BACKUP.男) : (cfg.voiceBackupFemale || VOICE_BACKUP.女);
  const v = SYSTEM_VOICES.find(x => x.id === id && x.engine !== 'qwen3');
  return v || SYSTEM_VOICES.find(x => x.engine !== 'qwen3' && x.gender === (entry.gender || '女')) || SYSTEM_VOICES.find(x => x.engine !== 'qwen3');
}
export async function synth(cfg, entry, text, outFile) {
  if (entry.engine === 'qwen3' && ttsFallen.on) entry = backupVoice(cfg, entry);
  try { return await synthRetry(cfg, entry, text, outFile); }
  catch (e) {
    if (entry.engine !== 'qwen3' || !GONE.test(e.message)) throw e;
    console.warn('这套系统音色调不通，改用替补音色：' + e.message);
    const r = await synthRetry(cfg, backupVoice(cfg, entry), text, outFile);
    ttsFallen.on = true; return r;
  }
}
async function synthRetry(cfg, entry, text, outFile) {
  const waits = [2000, 5000, 12000];
  for (let k = 0; ; k++) {
    try { return await synthOnce(cfg, entry, text, outFile); }
    catch (e) {
      if (k >= waits.length || !TRANSIENT.test(e.message)) throw k ? new Error(`${e.message}（已自动重试 ${k} 次）`) : e;
      await new Promise(r => setTimeout(r, waits[k]));
    }
  }
}
async function synthOnce(cfg, entry, text, outFile) {
  if (entry.engine === 'qwen3') {
    const r = await call(cfg, '/api/v1/services/aigc/multimodal-generation/generation', { model: cfg.ttsModel || 'qwen3-tts-flash', input: { text, voice: entry.voice, language_type: 'Chinese' } });
    const url = r?.output?.audio?.url;
    if (!url) throw new Error('配音接口没有返回音频地址');
    return download(url, outFile);
  }
  // 复刻音色和其它系统音色：非实时 SpeechSynthesizer 接口，模型必须和创建音色时的一致
  const r = await call(cfg, '/api/v1/services/audio/tts/SpeechSynthesizer', {
    model: entry.model, input: { text, voice: entry.voice, format: 'wav', sample_rate: 24000, ...(entry.instruction ? { instruction: entry.instruction } : {}) }
  });
  const url = r?.output?.audio?.url;
  if (!url) throw new Error('配音接口没有返回音频地址：' + JSON.stringify(r).slice(0, 200));
  return download(url, outFile);
}

// 复刻：上传 10–20 秒的录音，返回音色 id（创建后要等审核通过，状态变成 OK 才能用）
export async function cloneCreate(cfg, { wavFile, prefix, model }) {
  const b64 = fs.readFileSync(wavFile).toString('base64');
  const r = await call(cfg, '/api/v1/services/audio/tts/customization', {
    model: 'voice-enrollment',
    input: { action: 'create_voice', target_model: model, prefix, audio: `data:audio/wav;base64,${b64}`, language_hints: ['zh'], enable_preprocess: true, enable_volume_normalization: 'true' }
  });
  const id = r?.output?.voice_id;
  if (!id) throw new Error('复刻接口没有返回音色：' + JSON.stringify(r).slice(0, 200));
  return id;
}
// 声音设计：写一段描述生成一个新音色（不用录音），返回音色 id 和一段试听音频（base64 wav）
export const DESIGN_MODEL = 'cosyvoice-v3.5-flash';
export async function designCreate(cfg, { prompt, previewText, prefix }) {
  const r = await call(cfg, '/api/v1/services/audio/tts/customization', {
    model: 'voice-enrollment',
    input: { action: 'create_voice', target_model: DESIGN_MODEL, voice_prompt: prompt, preview_text: previewText, prefix, language_hints: ['zh'] },
    parameters: { sample_rate: 24000, response_format: 'wav' }
  });
  const id = r?.output?.voice_id;
  if (!id) throw new Error('声音设计接口没有返回音色：' + JSON.stringify(r).slice(0, 200));
  return { voiceId: id, preview: r?.output?.preview_audio?.data || '' };
}
export async function cloneStatus(cfg, voiceId) {
  const r = await call(cfg, '/api/v1/services/audio/tts/customization', { model: 'voice-enrollment', input: { action: 'query_voice', voice_id: voiceId } });
  return r?.output?.status || 'UNKNOWN';
}
export async function cloneDelete(cfg, voiceId) {
  await call(cfg, '/api/v1/services/audio/tts/customization', { model: 'voice-enrollment', input: { action: 'delete_voice', voice_id: voiceId } });
}
