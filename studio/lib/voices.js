// 音色库：系统音色 + 自己复刻的声音。不同音色走不同的合成接口。
import fs from 'node:fs';

const BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com'; // 只在本地测试时改

// 通义千问3-TTS 的系统音色（走 multimodal-generation 接口）
// 系统音色：不用人名，按「听起来像谁」描述。group：接地气 / 方言口音 / 标准普通话
export const SYSTEM_VOICES = [
  ['Arthur', '农村老大爷', '男', '朴实沧桑，像村里讲古的老人', '接地气'],
  ['Vincent', '中年大叔', '男', '嗓子沙哑有力，像跑过很多养殖场的老师傅', '接地气'],
  ['Marcus', '陕西口音', '男', '陕西汉子，朴实厚重', '方言口音'],
  ['Eric', '四川口音', '男', '四川大哥，爽快随性', '方言口音'],
  ['Sunny', '四川口音', '女', '四川妹子，声音甜', '方言口音'],
  ['Dylan', '北京口音', '男', '北京胡同小伙', '方言口音'],
  ['Peter', '天津口音', '男', '天津腔，有点相声味', '方言口音'],
  ['Jada', '上海口音', '女', '上海大姐，热情爽利', '方言口音'],
  ['Li', '南京口音', '男', '说话慢，有耐心', '方言口音'],
  ['Roy', '闽南口音', '男', '闽南腔，诙谐活泼', '方言口音'],
  ['Rocky', '粤语', '男', '粤语大哥，幽默', '方言口音'],
  ['Kiki', '粤语', '女', '粤语女声，甜', '方言口音'],
  ['Ethan', '阳光男声', '男', '普通话带点北方口音，有活力', '标准普通话'],
  ['Andre', '稳重男声', '男', '低沉有磁性，听着踏实', '标准普通话'],
  ['Neil', '播报男声', '男', '字正腔圆，像新闻主播', '标准普通话'],
  ['Cherry', '亲切女声', '女', '阳光亲切，像邻家姑娘', '标准普通话'],
  ['Serena', '温柔女声', '女', '温柔，语速平稳', '标准普通话'],
  ['Maia', '知性女声', '女', '知性温和', '标准普通话'],
  ['Elias', '讲解女声', '女', '讲知识条理清楚，像老师', '标准普通话']
].map(([voice, name, gender, desc, group]) => ({ id: 'qwen3:' + voice, kind: 'system', engine: 'qwen3', voice, name: `${name}（${gender}）`, gender, desc, group, tags: [gender + '声', group] }));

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
export async function synth(cfg, entry, text, outFile) {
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
export async function cloneStatus(cfg, voiceId) {
  const r = await call(cfg, '/api/v1/services/audio/tts/customization', { model: 'voice-enrollment', input: { action: 'query_voice', voice_id: voiceId } });
  return r?.output?.status || 'UNKNOWN';
}
export async function cloneDelete(cfg, voiceId) {
  await call(cfg, '/api/v1/services/audio/tts/customization', { model: 'voice-enrollment', input: { action: 'delete_voice', voice_id: voiceId } });
}
