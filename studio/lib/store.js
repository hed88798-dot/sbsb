// 本地数据存储：所有数据都是 data/ 目录下的 JSON 文件，方便备份和查看。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 用 fileURLToPath：文件夹路径里有空格或中文时，new URL().pathname 会变成 %E4%B8%AD 这种编码，导致找不到文件
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 桌面版把数据放在「文档」里（STUDIO_DATA），升级、卸载软件都不会丢；直接运行时还是放在 studio/data
export const DATA = process.env.STUDIO_DATA || path.join(ROOT, 'data');
export const MEDIA = path.join(DATA, 'media');
export const OUTPUTS = path.join(DATA, 'outputs');
export const JOBS_DIR = path.join(DATA, 'jobs');
export const AVATAR_DIR = path.join(DATA, 'avatar'); // 数字人片段和形象照片，按内容缓存，同样的照片+配音不重复生成
export const VOICE_DIR = path.join(DATA, 'voices');

for (const d of [DATA, MEDIA, OUTPUTS, JOBS_DIR, AVATAR_DIR, VOICE_DIR]) fs.mkdirSync(d, { recursive: true });

const file = name => path.join(DATA, name + '.json');

export function load(name, fallback) {
  try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); }
  catch { return structuredClone(fallback); }
}

export function save(name, value) {
  const tmp = file(name) + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file(name));
}

export const newId = prefix => prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// 默认设置
export const DEFAULT_CONFIG = {
  apiKey: '',
  textModel: 'qwen-plus',
  ttsModel: 'qwen3-tts-flash',
  voice: 'Cherry',
  font: process.platform === 'darwin' ? 'PingFang SC' : process.platform === 'win32' ? 'Microsoft YaHei' : 'Noto Sans CJK SC',
  ffmpeg: 'ffmpeg',
  ffprobe: 'ffprobe',
  width: 1080,
  height: 1920
};

// 第一次启动时放一个示例产品，方便直接试
export const DEFAULT_PRODUCTS = [{
  id: 'p_demo',
  name: '芪康 黄芪多糖口服液（示例，请替换成真实产品）',
  short: '芪康',
  type: '兽用非处方药',
  animals: '鸡、鸭',
  approval: '兽药字（示例）000000',
  ingredient: '黄芪多糖',
  indication: '用于缓解鸡群应激、增强免疫',
  usage: '混饮，每 1 升水加 1 毫升，连用 5 天',
  withdrawal: '0 天',
  spec: '500 毫升/瓶',
  sellingPoints: '口服液剂型，直接混饮，不用单独抓鸡；500 毫升一瓶',
  banned: ''
}];
