// 把员工写的中文画面描述，转成 MiniMax H3 官方格式的英文提示词（只在提交给 H3 时用，界面上始终显示中文）。
// 依据 MiniMax 官方提示词指南（huggingface.co/MiniMaxAI/MiniMax-H3 docs，ComfyUI 文档镜像）：
//   · 基础模式三段：integrated_multimodal_description / overall_soundscape / non_diegetic_music
//   · 多参考图模式六段：subject_definitions / summary / retention_analysis / detailed_description / overall_soundscape / non_diegetic_music
//   · 没有反向提示词：写「不要字幕、不说话」反而把这些概念加进去，只写想看到的
//   · 英文双引号里的字会被画到画面上；像台词的句子会被念出来、配上字幕
//   · 不想要人声时，把环境声和配乐两段都写明确
import { chat, parseJson } from './ai.js';

// 任何一句里出现这些词，整句删掉（否定写法、文字/字幕/说话类的词都会把东西招进画面）
const BAN = /\b(no|not|never|without|avoid|don'?t|doesn'?t|nobody|none|nothing)\b|subtitle|caption|text|word|letter|logo|watermark|label|sign|speak|speech|spoken|talk|voice|dialog|narrat|\bsay|said|says|lyric|sing|song|music|quote/i;
const MUSIC_OK = /^non_diegetic_music/;

function cleanSentences(s, { allowMusic = false } = {}) {
  const t = String(s || '').replace(/["“”「」『』]/g, '').replace(/[\u4e00-\u9fff]+/g, ' ').replace(/\s+/g, ' ').trim();
  return t.split(/(?<=[.!?])\s+/).filter(x => x.trim() && (allowMusic || !BAN.test(x))).join(' ').trim();
}

// kind：person（数字人底片，人正对镜头、嘴闭着）/ broll（养殖场空镜、操作镜头）
async function toEnglish(cfg, { zh, kind, product }) {
  const sys = `You convert a short Chinese shot description into English for the MiniMax H3 video model. Output JSON {"description":"...","soundscape":"..."}.
Rules for "description" (80-200 English words, one continuous static vertical shot, present tense):
- Describe only what is visible and what happens: location and background, framing, lighting, the subject's pose and small movements, camera (fixed phone on tripod, static).
- Style: realistic smartphone footage on a real Chinese livestock farm, ordinary daylight or farm-house lighting, sharp background, natural colors.
${kind === 'person' ? `- There is exactly one person. Refer to the person as "the person" (or "<Subject 1>" if asked). The person faces the camera, calm and friendly, looking into the lens, blinking naturally, giving a small nod now and then, breathing calmly. Their lips remain completely closed the whole time. Hands stay below the chin.${product ? ' The person holds the product package from the second reference image at chest height, front side facing the camera.' : ''}
- Do not describe the face shape, hairstyle or clothing in detail (the reference image defines them) unless the Chinese text asks for specific clothing.` : `- If people appear, they work quietly with lips closed.`}
- Write only positive statements. Never write negative phrasing or what should be absent. Never mention writing, characters on screen, signs, subtitles, captions, logos, speech, voices, talking, singing or music.
- Never use quotation marks.
Rules for "soundscape" (1-2 sentences): only ambient farm sounds such as distant chickens or pigs, light wind, a ventilation fan hum, footsteps on concrete. No human sounds.`;
  const out = await chat(cfg, [{ role: 'system', content: sys }, { role: 'user', content: String(zh || '').slice(0, 800) }], { json: true, temperature: 0.3 });
  const j = parseJson(out);
  return { description: cleanSentences(j.description), soundscape: cleanSentences(j.soundscape) };
}

const FALLBACK = {
  person: { description: 'A realistic smartphone video on a Chinese livestock farm. The person stands in front of a farm building in ordinary daylight, framed from the waist up in a vertical shot. The person faces the camera, calm and friendly, looking into the lens, blinking naturally and giving a small nod now and then. The camera is fixed on a tripod and stays still.', soundscape: 'Distant chickens and a light breeze, with the low hum of a ventilation fan.' },
  broll: { description: 'Realistic smartphone footage inside a clean Chinese livestock farm in ordinary daylight. The camera is fixed and steady, the background is sharp and the colors are natural.', soundscape: 'Ambient farm sounds: distant animals, a light breeze and a ventilation fan hum.' }
};

const CLOSED = 'Their lips remain completely closed the whole time.';
function ensurePerson(d) {
  let s = d;
  if (!/lips remain completely closed/i.test(s)) s += ' ' + CLOSED;
  if (!/static|fixed|tripod/i.test(s)) s += ' The camera is fixed on a tripod and stays still.';
  return s;
}

// mode：t2v（文生视频，基础三段）/ ref（多参考图，六段）/ i2v（首帧图，基础三段 + 首帧对齐句）
export async function buildH3Prompt(cfg, { zh, mode = 't2v', kind = 'person', product = false }) {
  // 已经是官方格式的（上一步转过了）原样用，不再转第二遍
  if (/^(integrated_multimodal_description:|subject_definitions:|For the target video,)/.test(String(zh || '').trim())) return String(zh).trim();
  let en;
  try { en = cfg.apiKey ? await toEnglish(cfg, { zh, kind, product }) : null; } catch { en = null; }
  if (!en || en.description.split(' ').length < 25) {
    // 没 Key 或翻译失败：保留员工写的中文画面（去掉引号和「不要…」这类句子），套进官方结构
    const zhClean = String(zh || '').replace(/["“”「」『』]/g, '').split(/[。！？；\n]/).map(x => x.trim()).filter(x => x && !/不要|没有|无字幕|不说话|字幕|文字|台词|旁白|水印/.test(x)).join('。');
    en = zhClean.length >= 6 ? { description: zhClean + '。', soundscape: FALLBACK[kind].soundscape } : { ...FALLBACK[kind] };
  }
  if (!en.soundscape) en.soundscape = FALLBACK[kind].soundscape;
  let desc = kind === 'person' ? ensurePerson(en.description) : en.description;
  if (mode === 'ref') {
    desc = desc.replace(/\bthe person\b/gi, '<Subject 1>');
    const subj = [`<Subject 1>: the person in the first reference image; follow the face, hairstyle, body shape and clothing exactly.`];
    const keep = ['<Subject 1>: fully_preserved'];
    if (product) { subj.push('<Subject 2>: the product package in the second reference image; follow its shape, colors and printed design exactly.'); keep.push('<Subject 2>: fully_preserved'); }
    return [
      `subject_definitions:\n${subj.join('\n')}`,
      `summary: [reference generation] One static vertical shot of <Subject 1> standing calmly in front of the camera${product ? ' holding <Subject 2>' : ''} on a livestock farm.`,
      `retention_analysis:\n${keep.join('\n')}`,
      `detailed_description: [Shot 1] ${desc}`,
      `overall_soundscape: ${en.soundscape}`,
      'non_diegetic_music: N/A'
    ].join('\n\n');
  }
  const body = [`integrated_multimodal_description: [Shot 1] ${desc}`, `overall_soundscape: ${en.soundscape}`, 'non_diegetic_music: N/A'].join('\n\n');
  return mode === 'i2v' ? `For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\n${body}` : body;
}
