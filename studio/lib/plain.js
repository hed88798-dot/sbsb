// 员工能看到的提示和报错里，不出现厂商、平台和模型名：统一换成「AI 服务」「视频服务」「改嘴型」这样的说法
// 只改 error / notes / step 这类提示字段，不碰文案、标题和设置里的模型 ID
const RULES = [
  [/阿里云?百炼\s*(API\s*)?Key/gi, 'AI 服务密钥'], [/百炼\s*(API\s*)?Key/gi, 'AI 服务密钥'],
  [/AutoDL(\.Art)?\s*的?\s*令牌/gi, '视频服务令牌'], [/MiniMax\s*的?\s*Key/gi, '画图服务密钥'],
  [/MiniMax[-\s]?H3[-\s]?Image(-Highspeed)?/gi, '画图模型'], [/MiniMax\s*H3/gi, '视频模型'],
  [/H3\s*480p/gi, '照片生成·标清'], [/H3\s*768p/gi, '照片生成·高清'],
  [/(Video)?Retalk/gi, '改嘴型'], [/LivePortrait/gi, '照片说话'], [/PixVerse|爱诗/gi, '改嘴型备用线路'], [/WaveSpeed|LatentSync/gi, '旧的对口型服务'],
  [/autodl\.art|bailian\.console\.aliyun\.com|platform\.minimax\.cn|[\w.-]*aliyuncs\.com/gi, '服务后台'],
  [/minimax_h3\w*/gi, '视频工作流'], [/ComfyUI\s*/gi, ''],
  [/pixverse\/[\w-]+|qwen[\w.\-]*|cosyvoice[\w.\-]*|videoretalk|liveportrait[\w-]*/gi, 'AI 模型'],
  [/阿里云百炼|阿里云|阿里|百炼|DashScope|通义千问|通义|千问/g, 'AI 服务'],
  [/AutoDL(\.Art)?/gi, '视频服务'], [/MiniMax/gi, '画图服务'], [/\bH3\b/g, '视频模型']
];
export const plain = s => typeof s !== 'string' ? s : RULES.reduce((a, [re, to]) => a.replace(re, to), s);
const KEYS = new Set(['error', 'notes', 'step', 'note', 'msg', 'message', 'warn', 'gapNote']);
// 递归改对象里的提示字段；config（设置）整块跳过
export function plainDeep(o, key) {
  if (key === 'config') return o;
  if (typeof o === 'string') return KEYS.has(key) ? plain(o) : o;
  if (Array.isArray(o)) return o.map(x => plainDeep(x, key));
  if (o && typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) r[k] = plainDeep(v, k); return r; }
  return o;
}
