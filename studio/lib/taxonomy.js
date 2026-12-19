// 素材分类、文案段落类型，以及「段落 → 先找哪类素材」的默认对应
export const CATS = [
  { id: 'farm', name: '养殖场景', subs: ['舍内全景', '饮水', '喂料', '保温通风', '巡栏观察', '清洁消毒', '出栏装车'] },
  { id: 'animal', name: '动物特写', subs: ['雏鸡', '肉鸡', '蛋鸡', '鸭', '仔猪', '育肥猪', '母猪', '肉牛', '奶牛', '犊牛', '肉羊', '羔羊'] },
  { id: 'product', name: '产品', subs: ['外观包装', '标签与批准文号', '兑水拌料', '使用演示', '仓储发货'] },
  { id: 'people', name: '人员出镜', subs: ['技术员讲解', '养殖户操作'] },
  { id: 'brand', name: '企业与品牌', subs: ['厂区外景', '生产车间', '质检化验', '片头 logo'] },
  { id: 'misc', name: '空镜与转场', subs: ['天气季节', '乡村道路', '转场'] }
];
// 默认分类只是起点：企业可以在素材库里自己加、改名、删（存到 data/cats.json，启动时读进来，原地替换上面这个数组）
export const DEFAULT_CATS = structuredClone(CATS);
export const LOCKED_CATS = ['product']; // 「产品」类出片逻辑要用（讲产品只配这个产品的素材），只能改名不能删
export function setCats(list) { CATS.length = 0; for (const c of list) CATS.push({ id: c.id, name: c.name, subs: [...(c.subs || [])] }); }
export const catName = id => CATS.find(c => c.id === id)?.name || '未分类';

// 文案段落的类型（AI 或规则给每一句标上其中一种）
export const ROLES = [
  { key: 'open', name: '开头', words: /开头|钩子|开场/ },
  { key: 'pain', name: '痛点', words: /痛点|问题|原因|冲突|现象|误区/ },
  { key: 'know', name: '知识点', words: /知识|方法|要点|技巧|办法|建议|口诀/ },
  { key: 'product', name: '产品', words: /方案|产品|卖点|成分|功能/ },
  { key: 'usage', name: '用法', words: /用法|用量|休药|使用/ },
  { key: 'brand', name: '企业实力', words: /实力|品牌|工厂|企业|生产/ },
  { key: 'end', name: '结尾', words: /结尾|下单|引导|小黄车|关注|私信|促单/ }
];
export function roleKey(role) {
  const r = ROLES.find(x => x.key === role || x.name === role) || ROLES.find(x => x.words.test(role || ''));
  return r ? r.key : 'pain';
}
export const roleName = key => ROLES.find(r => r.key === key)?.name || key;

export const DEFAULT_MAP = {
  open: ['farm', 'animal'],
  pain: ['farm', 'animal'],
  know: ['farm', 'people'],
  product: ['product', 'brand'],
  usage: ['product', 'farm'],
  brand: ['brand', 'misc'],
  end: ['product', 'brand']
};
export const MAP_NOTES = {
  open: '开头最好是有动静的真实场景',
  pain: '只用正常状态的画面，不用病态、症状画面',
  know: '讲到饮水就配饮水，讲到保温就配保温通风（按标签和小类）',
  product: '只用这个产品自己的素材',
  usage: '优先「兑水拌料」「使用演示」',
  brand: '不能用专家、技术员的名义推荐产品',
  end: '优先「外观包装」'
};

// 产品资料里的「适用动物」→ 鸡 / 鸭 / 猪
export function animalsOf(product) {
  const s = product?.animals || '';
  return ['鸡', '鸭', '猪', '牛', '羊'].filter(a => s.includes(a));
}

// 句子里出现这些词，就优先找对应小类
export const SUB_HINTS = [
  [/饮水|喝水|水线|水温/, '饮水'], [/喂料|吃料|采食|料槽/, '喂料'], [/保温|降温|温差|通风|天冷|寒/, '保温通风'],
  [/巡栏|观察|看一眼|进鸡舍|进猪舍/, '巡栏观察'], [/消毒|清洁|冲洗/, '清洁消毒'], [/出栏|装车/, '出栏装车'],
  [/兑水|混饮|拌料|加到水|每\s*1\s*升/, '兑水拌料'], [/规格|毫升|一瓶|包装/, '外观包装'], [/批准文号/, '标签与批准文号'],
  [/雏鸡|小鸡/, '雏鸡'], [/仔猪/, '仔猪'], [/育肥/, '育肥猪'], [/母猪/, '母猪'], [/犊牛|小牛/, '犊牛'], [/奶牛/, '奶牛'], [/肉牛/, '肉牛'], [/羔羊|小羊/, '羔羊'], [/肉羊/, '肉羊']
];

// ---------- 素材档案的选项（参考光厂、摄图网的镜头属性，加上兽药行业要看的风险） ----------
export const PROFILE = {
  shotSize: ['远景', '全景', '中景', '近景', '特写'],
  camera: ['固定', '推', '拉', '摇', '移', '跟拍', '手持', '航拍', '延时', '慢动作'],
  time: ['白天', '清晨', '傍晚', '夜间', '室内灯光'],
  season: ['春', '夏', '秋', '冬', '看不出'],
  people: ['无人', '有人不露脸', '有人脸'],
  quality: ['好', '可用', '凑合'],
  risks: ['病态或死亡畜禽', '血腥或伤口', '别家品牌或 logo', '人脸未授权', '不规范操作', '画面有字或水印', '画质差']
};
// 这些风险的素材不会被自动配进成片（自己在选片面板里选还可以用）
export const BLOCK_RISKS = ['病态或死亡畜禽', '血腥或伤口', '别家品牌或 logo', '人脸未授权'];
