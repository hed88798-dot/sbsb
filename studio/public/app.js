/* 企业成片工作台 · 前端 */
const APP_VERSION = '3.9.3';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = v => Math.round((v || 0) * 100) + '%';
const lvl = v => v >= 0.6 ? 'r' : v >= 0.4 ? 'a' : 'g';
const okVoices = () => S.voices.filter(v => v.status === undefined || v.status === 'OK');
const voiceLabel = v => v.kind === 'system' ? `${v.name} · ${v.desc}` : `${v.name}${v.gender ? '（' + v.gender + (v.desc ? '·' + v.desc : '') + '）' : v.desc ? '（' + v.desc + '）' : ''}${v.kind === 'clone' ? ' · 复刻' : ''}`;
const voiceOpts = () => okVoices().map(v => `<option value="${v.id}">${esc(voiceLabel(v))}</option>`).join('');
const voiceById = id => S.voices.find(v => v.id === id);
const AVATAR = { none: '素材混剪', mix: '数字人混剪', full: '纯数字人口播', ends: '数字人混剪', rotate: '三种轮换' };
// 这个镜头是不是数字人出镜
const isAv = (s, mode) => mode === 'full' || ((mode === 'mix' || mode === 'ends') && !!s.avatar);
const segSecs = s => String(s.text).replace(/\s/g, '').length / 4.5 + 0.25;
const NATURES = { kepu: ['科普', '讲养殖知识，建立信任'], yinliu: ['引流', '引导私信、留言'], daihuo: ['带货', '挂小黄车直接卖'] };
const PAGES = {
  data: ['数据', ''],
  topics: ['选题库', ''],
  music: ['背景音乐', ''],
  gen: ['AI 生成素材', ''],
  voices: ['音色', ''],
  people: ['数字人', ''],
  batch: ['批量制作', ''],
  studio: ['制作视频', ''],
  videos: ['成片管理', ''],
  library: ['文案库', ''],
  products: ['产品库', ''],
  assets: ['素材库', ''],
  accounts: ['发布账号', ''],
  settings: ['系统设置', '']
};
let S = { config: {}, products: [], materials: [], jobs: [], accounts: [], cats: [], roles: [], plats: {}, mapNotes: {}, gaps: [] };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '请求失败');
  return j;
}
// ---------- 报错说人话：技术细节记下来（反馈时自动带上），界面上只说怎么办 ----------
const RECENT_ERR = [];
const TECH = /（\d{3}）|\(\d{3}\)|接口|工作流|令牌|Key|key|HTTP|fetch failed|ECONN|socket|timeout|Bearer|AutoDL|百炼|MiniMax|VideoRetalk|Retalk|LivePortrait|DashScope|qwen|InvalidParameter|Workspace|ffmpeg|FFmpeg|Error:/;
// 提示和报错里不出现厂商、平台和模型名（后台已经换过一遍，这里再兜底一次）
const PLAIN = [[/阿里云?百炼\s*(API\s*)?Key|百炼\s*(API\s*)?Key/gi, 'AI 服务密钥'], [/AutoDL(\.Art)?\s*的?\s*令牌/gi, '视频服务令牌'], [/MiniMax\s*的?\s*Key/gi, '画图服务密钥'],
  [/MiniMax[-\s]?H3[-\s]?Image(-Highspeed)?/gi, '画图模型'], [/MiniMax\s*H3/gi, '视频模型'], [/H3\s*480p/gi, '照片生成·标清'], [/H3\s*768p/gi, '照片生成·高清'],
  [/(Video)?Retalk/gi, '改嘴型'], [/LivePortrait/gi, '照片说话'], [/PixVerse|爱诗/gi, '改嘴型备用线路'], [/WaveSpeed|LatentSync/gi, '旧的对口型服务'],
  [/autodl\.art|bailian\.console\.aliyun\.com|platform\.minimax\.cn|[\w.-]*aliyuncs\.com/gi, '服务后台'], [/minimax_h3\w*/gi, '视频工作流'], [/ComfyUI\s*/gi, ''],
  [/pixverse\/[\w-]+|qwen[\w.\-]*|cosyvoice[\w.\-]*|videoretalk|liveportrait[\w-]*/gi, 'AI 模型'], [/阿里云百炼|阿里云|阿里|百炼|DashScope|通义千问|通义|千问/g, 'AI 服务'],
  [/AutoDL(\.Art)?/gi, '视频服务'], [/MiniMax/gi, '画图服务'], [/\bH3\b/g, '视频模型']];
const plain = s => PLAIN.reduce((a, [re, to]) => a.replace(re, to), String(s ?? ''));
function friendly(msg) {
  const m = String(msg || '');
  if (!TECH.test(m)) return m;
  RECENT_ERR.push({ at: new Date().toLocaleString('zh-CN'), page: document.querySelector('.page.active')?.id, msg: m.slice(0, 600) }); if (RECENT_ERR.length > 10) RECENT_ERR.shift();
  if (/还没填 (AutoDL 的令牌|视频服务令牌)/.test(m)) return '提交时系统设置里还没填视频服务令牌，这次没发出去、也没扣费。填好令牌后删掉重新生成';
  if (/还没填(的)? ?(MiniMax|画图服务)/.test(m)) return '系统设置里还没填画图服务密钥，这一步没法做';
  if (/要先填(阿里百炼 Key|AI 服务密钥)/.test(m)) return plain(m);
  if (/(LivePortrait|照片说话) 已经被|对口型用「.*」，但系统设置里还没填|对口型已经去掉了/.test(m)) return plain(m.replace(/^数字人对口型失败（[^）]*）：/, ''));
  if (/（40[13]）|\(40[13]\)|Key|令牌|权限|access denied|Unauthorized|Invalid API/i.test(m)) return 'AI 服务的账号或权限有问题，请联系管理员检查系统设置';
  if (/（429）|Throttling|余额|欠费|quota|Arrearage|insufficient/i.test(m)) return 'AI 服务繁忙或额度不够了，请稍后再试；一直这样请联系管理员';
  if (/timeout|fetch failed|ECONN|socket|网络/i.test(m)) return '网络不稳定，请检查网络后重试';
  if (/ffmpeg|FFmpeg/.test(m)) return '视频合成出错了，请重试；一直这样请点左下角「意见反馈」';
  return 'AI 服务暂时出错了，请稍后重试；一直这样请点左下角「意见反馈」';
}
// 卡片上的报错：通俗的一句 + 可展开的详情（方便截图给技术支持）
const errHtml = msg => { const f = friendly(msg); return f === String(msg || '') ? esc(f) : `${esc(f)}<details class="errdetail"><summary>查看详情</summary>${esc(plain(msg))}</details>`; };
function toast(m, ms = 2800) { const t = $('#toast'); m = document.querySelector('#page-settings.active') ? plain(m) : friendly(m); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
const segVal = id => ($(`#${id} button[aria-pressed="true"]`) || $(`#${id} button`)).dataset.v;
document.addEventListener('click', e => { const b = e.target.closest('.seg-group button'); if (!b || !b.dataset.v) return; b.parentElement.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b)); b.parentElement.dispatchEvent(new Event('segchange')); });
const catName = id => S.cats.find(c => c.id === id)?.name || '未分类';
const mat = id => S.materials.find(m => m.id === id);
const thumbUrl = m => m && m.thumb ? `/media/${encodeURIComponent(m.thumb)}` : '';
const accName = id => { const a = S.accounts.find(x => x.id === id); return a ? `${S.plats[a.plat]} · ${a.name}` : ''; };
const roleOpts = sel => S.roles.map(r => `<option ${r.name === sel ? 'selected' : ''}>${r.name}</option>`).join('') + (S.roles.some(r => r.name === sel) || !sel ? '' : `<option selected>${esc(sel)}</option>`);
const catOptions = (cat, sub) => S.cats.map(c => `<optgroup label="${c.name}">${c.subs.map(s => `<option value="${c.id}|${s}" ${c.id === cat && s === sub ? 'selected' : ''}>${c.name} / ${s}</option>`).join('')}<option value="${c.id}|" ${c.id === cat && !sub ? 'selected' : ''}>${c.name}（不分小类）</option></optgroup>`).join('');

/* ---------- 导航 ---------- */
function go(p) {
  const navP = p === 'gen' ? 'assets' : p; // AI 生成素材是素材库里的功能
  $$('.nav button').forEach(b => b.setAttribute('aria-current', b.dataset.page === navP ? 'page' : 'false'));
  $$('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + p));
  $('#pageTitle').textContent = PAGES[p][0]; $('#pageSub').textContent = PAGES[p][1];
  if (p === 'library') renderLibrary();
  if (p === 'data') renderData();
  if (p === 'gen') renderGen();
  if (p === 'videos' && segVal('vTab') === 'plan') renderPlan();
  if (p === 'topics') renderTopics();
  if (p === 'music') renderMusic();
  window.scrollTo(0, 0);
  $('#pageBack')?.classList.toggle('hide', p !== 'gen');
}
$$('.nav button').forEach(b => b.onclick = () => go(b.dataset.page));
document.addEventListener('click', e => { const g = e.target.closest('[data-goto]'); if (g && PAGES[g.dataset.goto]) go(g.dataset.goto); });
$('#keyChip').onclick = () => go('settings');

async function refresh() {
  const st = await api('GET', '/api/state');
  // 前端和后台版本对不上（通常是旧版本的工作台窗口还开着），直接说清楚怎么办，别让页面带着错数据运行
  if (st.version !== APP_VERSION) { showVersionError(st.version); throw new Error('版本不一致'); }
  S = st; renderAll();
}
function showVersionError(v) {
  document.querySelector('main').innerHTML = `<div class="page active"><div class="panel" style="max-width:680px;border-color:var(--seal)"><h3 style="color:var(--seal)">工作台的前后台版本对不上</h3>
    <p>页面是 v${APP_VERSION}，但在运行的后台是 ${v ? 'v' + esc(v) : '旧版本（v2.1 或更早）'}。通常是旧版本的黑色终端窗口还开着。数据没有丢。</p>
    <p><b>这样处理：</b></p><ol><li>把所有「企业成片工作台」的黑色终端窗口都关掉（或者在终端里按 Control + C）。</li><li>重新双击新的 <code>studio</code> 文件夹里的 <code>start.command</code>。</li><li>刷新这个页面。</li></ol>
    <p class="small muted">新的 start.command 会自动停掉还在运行的旧版本，以后不会再出现这个问题。</p></div></div>`;
}
function renderAll() {
  const c = S.config;
  $('#keyChip').className = 'chip link ' + (c.hasKey ? 'ok' : 'warn');
  $('#keyChip span:last-child').textContent = '系统还没配置好，生成的都是示例'; $('#keyChip').classList.toggle('hide', !!c.hasKey);
  $('#nVideos').textContent = S.jobs.length || '';
  $('#nTopics').textContent = (S.topics || []).filter(t => t.status !== 'done').length || '';
  updateDue(); if ($('#page-videos.active') && segVal('vTab') === 'plan') renderPlan(); if ($('#page-topics.active')) renderTopics(); if ($('#page-music.active')) renderMusic();
  $('#nLib').textContent = S.libraryCount || '';
  $('#nAssets').textContent = S.materials.filter(m => m.status === 'ok').length || '';
  const prodOpts = S.products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  for (const id of ['bProduct', 'sProduct']) { const el = $('#' + id), keep = el.value; el.innerHTML = prodOpts + '<option value="">不讲具体产品（科普）</option>'; if (el.dataset.init && (keep === '' || S.products.some(p => p.id === keep))) el.value = keep; el.dataset.init = 1; }
  const accOpts = S.accounts.map(a => `<option value="${a.id}">${esc(accName(a.id))}</option>`).join('');
  const sa = $('#sAccount').value; $('#sAccount').innerHTML = '<option value="">请选择账号</option>' + accOpts; $('#sAccount').value = sa;
  const va = $('#vAccount').value; $('#vAccount').innerHTML = '<option value="">全部账号</option>' + accOpts; $('#vAccount').value = va;
  const fp = $('#fProduct').value; $('#fProduct').innerHTML = '<option value="">全部产品</option>' + S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join(''); $('#fProduct').value = fp;
  const vo = voiceOpts();
  for (const id of ['sVoice', 'setVoice', 'vDefault']) { const el = $('#' + id), keep = el.value; el.innerHTML = vo; el.value = (id === 'sVoice' && keep && voiceById(keep)) ? keep : c.voice; }
  const po = S.presenters.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('') || '<option value="">还没有形象，先去「数字人」添加</option>';
  for (const id of ['bPresenter', 'sPresenter']) { const el = $('#' + id), keep = el.value; el.innerHTML = po; if (keep && S.presenters.some(p => p.id === keep)) el.value = keep; }
  $('#nPend').textContent = S.pendingData || '';
  renderVoices(); renderPeople(); renderLipSelect(); renderAvatarNote();
  $('#accPlat').innerHTML = Object.entries(S.plats).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  renderPackOpts(); renderDesignPresets(); renderBatchCfg(); renderVideos(); renderProducts(); renderAccounts(); renderAssets(); renderSettings();
}

/* =========================================================
   文案从哪来（批量和单条共用）
   ========================================================= */
const LEARN = [['open', '开头方式'], ['order', '段落顺序和每段的作用'], ['syntax', '句式（反问、比例、自问自答、口诀）'], ['tone', '口吻和句子长短'], ['ending', '结尾的引导方式（赠品、限时）']];
const HOOKS = ['提问', '提醒', '反常识', '场景代入', '列数字', '讲故事'];
// 文案结构跟着「这条视频要干什么」走：科普不出现「下单」，带货才有
const STRUCTS_BY = {
  daihuo: ['痛点 → 原因 → 方案 → 用法 → 下单', '场景 → 问题 → 方案 → 用法 → 下单', '知识点 1/2/3 → 产品 → 用法 → 下单'],
  yinliu: ['痛点 → 原因 → 留个悬念 → 私信领方案', '知识点 → 常见误区 → 评论区留言', '提问 → 误区 → 正确做法 → 关注'],
  kepu: ['提问 → 误区 → 正确做法 → 关注', '知识点 1/2/3 → 总结', '场景 → 原因 → 怎么预防']
};
const NATURE_NOTE = { daihuo: '结尾引导挂车下单，只分到产品已上架的平台', yinliu: '结尾引导私信、留言，不直接卖货', kepu: '只讲养殖知识，不推销产品、不引导下单' };
const newCopy = () => ({ mode: 'own', scripts: [''], refText: '', skeleton: null, learn: ['open', 'order', 'syntax', 'tone'], hooks: [], structure: '', emphasis: '', paste: false });
const CB = newCopy(), CSg = newCopy();
CSg.mode = 'ai';

function renderCopy(el, C, single) {
  const nat = single ? segVal('sNature') : ($('#bNature [aria-pressed="true"]')?.dataset.n || 'daihuo');
  const STRUCTS = ['', ...STRUCTS_BY[nat]]; if (C.structure && !STRUCTS.includes(C.structure)) C.structure = '';
  const cfgNode = el.dataset.cfg && document.getElementById(el.dataset.cfg); if (cfgNode) cfgNode.remove();
  const n = C.scripts.filter(x => x.trim()).length;
  const modeBtn = (k, t, d) => `<button class="mode" data-mode="${k}" aria-pressed="${C.mode === k}"><b>${t}</b><small>${d}</small></button>`;
  let body = '';
  if (C.mode === 'own') {
    body = single
      ? `<div class="panel"><h3>企业文案</h3><p class="hint">贴一篇完整的口播文案。不改一个字，只分段、配画面、配音，照样做合规检查。</p><textarea class="plain" rows="6" data-own="0">${esc(C.scripts[0] || '')}</textarea></div>`
      : `<div class="panel"><div class="spread"><div><h3>企业文案（${n} 篇 → 出 ${n} 条视频）</h3><p class="hint" style="margin:0">一篇出一条。文案不改字，只分段、配画面、配音，照样做合规检查。</p></div>
          <div class="row"><button class="btn" data-act="paste">一次粘贴多篇</button><button class="btn" data-act="addown">再加一篇</button></div></div>
          ${C.paste ? `<div class="script-box" style="margin-top:12px"><div class="hd"><span>把多篇文案一起粘贴进来，篇与篇之间空一行，或者单独一行写 ---</span></div><textarea class="plain" rows="6" id="pasteBox"></textarea><div class="row" style="margin-top:8px"><button class="btn primary tiny" data-act="dopaste">拆开加进去</button><button class="btn tiny" data-act="paste">取消</button></div></div>` : ''}
          <div style="margin-top:12px">${C.scripts.map((t, i) => `<div class="script-box"><div class="hd"><span>第 ${i + 1} 篇 · ${t.replace(/\s/g, '').length} 字，约 ${Math.round(t.replace(/\s/g, '').length / 4.5)} 秒</span>${C.scripts.length > 1 ? `<button class="btn tiny" data-delown="${i}">删除</button>` : ''}</div><textarea class="plain" rows="3" data-own="${i}" placeholder="贴一篇企业文案">${esc(t)}</textarea></div>`).join('')}</div></div>`;
  } else if (C.mode === 'ref') {
    const sk = C.skeleton;
    body = `<div class="panel"><h3>参考文案</h3><p class="hint">贴文字，或者上传那条视频，自动把口播转成文字（最长 5 分钟）。可以是别家产品的爆款，只学它怎么说。</p>
      <textarea class="plain" rows="5" data-ref placeholder="把参考文案贴在这里">${esc(C.refText)}</textarea>
      <div class="step-foot" style="margin-top:10px"><button class="btn" data-act="refvideo">上传参考视频，自动转文字</button><button class="btn primary" data-act="skeleton">${sk ? '重新拆解' : '拆解骨架'}</button></div></div>
      ${sk ? `<div class="panel" style="margin-top:16px"><h3>拆出来的骨架</h3><p class="hint">AI 只学「怎么说」，不学「说了什么」。不想学的取消勾选。</p>
        <div class="skel"><table><thead><tr><th style="width:110px">段落</th><th>作用</th><th>写法</th><th style="width:70px">字数</th></tr></thead><tbody>${sk.segments.map(s => `<tr><td><span class="role">${esc(s.role)}</span></td><td>${esc(s.purpose)}</td><td>${esc(s.technique)}</td><td>约 ${s.chars}</td></tr>`).join('')}</tbody></table></div>
        <div style="margin-top:10px;font-size:13px;color:var(--muted)">整体：${esc(sk.overall)}</div>
        <div class="q" style="margin-top:14px">学哪些</div>
        <div class="learn">${LEARN.map(([k, t]) => `<label><input type="checkbox" data-learn="${k}" ${C.learn.includes(k) ? 'checked' : ''}>${t}</label>`).join('')}</div>
        ${sk.avoid?.length ? `<div class="notbor"><b>不会借用，也不会出现在新文案里：</b>${sk.avoid.map(a => `「${esc(a.text)}」（${esc(a.reason)}）`).join('；')}。产品段落一律用「产品库」里的资料。</div>` : ''}</div>` : ''}`;
  } else {
    body = `<div class="panel"><h3>AI 按产品资料写</h3><p class="hint">AI 只用「产品库」里的资料，并避开文案库里说过的话。开头方式和结构可以指定，不指定就轮换。</p>
      <div class="two"><div><div class="q">开头方式（可多选）</div><div class="learn" style="margin:0">${HOOKS.map(h => `<label><input type="checkbox" data-hook="${h}" ${C.hooks.includes(h) ? 'checked' : ''}>${h}</label>`).join('')}</div></div>
      <label class="field" style="margin:0"><span>结构</span><select data-struct>${STRUCTS.map(s => `<option value="${s}" ${C.structure === s ? 'selected' : ''}>${s || '不指定，轮换'}</option>`).join('')}</select></label></div></div>`;
  }
  const emph = C.mode === 'own' ? '' : `<div class="panel" style="margin-top:16px"><h3>这次要强调的（可不填）</h3><p class="hint">本月活动、新规格、季节提醒之类的临时信息。长期不变的卖点请写在「产品库」里。</p><textarea class="plain" rows="2" data-emph placeholder="例如：12 月起有 1000 毫升新规格；入冬降温，提醒注意保温">${esc(C.emphasis)}</textarea></div>`;
  el.innerHTML = `<div class="modes">${modeBtn('own', '用企业自己的文案', single ? '贴一篇，不改字，只分段、配画面、配音，照样做合规检查。' : '贴几篇就出几条。不改字，只分段、配画面、配音，照样做合规检查。')}${modeBtn('ref', '参考一篇文案仿写', '可以是别家的爆款。先拆出骨架给你看，再按骨架给这个产品写新的。')}${modeBtn('ai', 'AI 按产品资料写', '只用产品资料，开头和结构轮换，避开文案库里说过的。')}</div>${body}${emph}`;
  if (cfgNode) { if (el.dataset.cfgPos === 'end') el.appendChild(cfgNode); else el.querySelector('.modes').after(cfgNode); } // 批量：文案贴完再设置；单条：先定方向再写/贴
  if (!el._bound) bindCopy(el, C, single);
  if (single) renderStudioCfg();
}
function bindCopy(el, C, single) {
  el._bound = true;
  const rerender = () => { renderCopy(el, C, single); if (!single) renderBatchCfg(); else $('#sGo').textContent = C.mode === 'own' ? '分段并检查' : '写 3 版文案'; };
  el.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.own !== undefined) { C.scripts[+t.dataset.own] = t.value; if (!single) { const hd = t.closest('.script-box').querySelector('.hd span'); const n = t.value.replace(/\s/g, '').length; hd.textContent = `第 ${+t.dataset.own + 1} 篇 · ${n} 字，约 ${Math.round(n / 4.5)} 秒`; renderBatchCfg(); } }
    if (t.dataset.ref !== undefined) C.refText = t.value;
    if (t.dataset.emph !== undefined) C.emphasis = t.value;
  });
  el.addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.learn) C.learn = $$('[data-learn]').filter(x => el.contains(x) && x.checked).map(x => x.dataset.learn);
    if (t.dataset.hook) C.hooks = $$('[data-hook]').filter(x => el.contains(x) && x.checked).map(x => x.dataset.hook);
    if (t.dataset.struct !== undefined) C.structure = t.value;
  });
  el.addEventListener('click', async e => {
    const m = e.target.closest('.mode'); if (m) { C.mode = m.dataset.mode; return rerender(); }
    const d = e.target.closest('[data-delown]'); if (d) { C.scripts.splice(+d.dataset.delown, 1); return rerender(); }
    const a = e.target.closest('[data-act]'); if (!a) return;
    const act = a.dataset.act;
    if (act === 'addown') { C.scripts.push(''); rerender(); el.querySelectorAll('[data-own]')[C.scripts.length - 1]?.focus(); }
    if (act === 'paste') { C.paste = !C.paste; rerender(); }
    if (act === 'dopaste') {
      const parts = $('#pasteBox').value.split(/\n\s*\n|^\s*-{3,}\s*$/m).map(x => x.trim()).filter(Boolean);
      if (!parts.length) return toast('没有内容');
      C.scripts = C.scripts.filter(x => x.trim()).concat(parts); C.paste = false; rerender(); toast(`拆成了 ${parts.length} 篇`);
    }
    if (act === 'refvideo') { $('#refFile').onchange = async ev => { const f = ev.target.files[0]; ev.target.value = ''; if (!f) return; a.disabled = true; a.textContent = '正在转文字…'; try { const r = await fetch('/api/asr?name=' + encodeURIComponent(f.name), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); C.refText = j.text; C.skeleton = null; rerender(); toast('已转成文字，可以先改一改再拆解'); } catch (err) { toast(err.message, 6000); a.disabled = false; a.textContent = '上传参考视频，自动转文字'; } }; $('#refFile').click(); }
    if (act === 'skeleton') {
      a.disabled = true; a.textContent = '正在拆解…';
      try { const r = await api('POST', '/api/skeleton', { text: C.refText }); C.skeleton = r.skeleton; rerender(); if (r.mock) toast('系统还没配置好，骨架是按句子粗分的，填 Key 后由 AI 真实拆解', 4000); }
      catch (err) { toast(err.message, 5000); a.disabled = false; a.textContent = '拆解骨架'; }
    }
  });
}
const copyBody = C => ({ mode: C.mode, scripts: C.scripts, refText: C.refText, skeleton: C.skeleton, learn: C.learn, hooks: C.hooks, structure: C.structure, emphasis: C.emphasis });

/* =========================================================
   批量生产
   ========================================================= */
let BT = { items: [], params: null, open: -1 };
function renderBatchCfg() {
  const p = S.products.find(x => x.id === $('#bProduct').value);
  const nature = $('#bNature [aria-pressed="true"]')?.dataset.n || 'daihuo';
  if (!$('#bNature').innerHTML) $('#bNature').innerHTML = Object.entries(NATURES).map(([k, [n, d]]) => `<button class="pick" data-n="${k}" aria-pressed="${k === 'daihuo'}"><span><b>${n}</b><small>${d}</small></span></button>`).join('');
  const keep = new Set($$('[data-bacc]:checked').map(c => c.dataset.bacc)), first = !$('#bAccs').dataset.init;
  $('#bAccs').innerHTML = S.accounts.map(a => { const off = nature === 'daihuo' && p && p.carts && p.carts[a.plat] === false; return `<label title="${off ? '这个产品没在' + S.plats[a.plat] + '上架，带货视频不会分到这里' : ''}"><input type="checkbox" data-bacc="${a.id}" ${(first || keep.has(a.id)) ? 'checked' : ''}>${esc(accName(a.id))}${off ? ' <span class="flag n">未上架</span>' : ''}</label>`; }).join('') || '<span class="small muted">还没有账号，先去「发布账号」添加。</span>';
  $('#bAccs').dataset.init = 1;
  $('#bPstat').innerHTML = p ? Object.entries(S.plats).map(([k, v]) => `<span class="flag ${!p.carts || p.carts[k] !== false ? 'g' : 'n'}">${v} ${!p.carts || p.carts[k] !== false ? '已上架' : '未上架'}</span>`).join(' ') : '';
  const own = CB.mode === 'own', n = CB.scripts.filter(x => x.trim()).length;
  $('#bCountWrap').classList.toggle('hide', own); $('#bCountOwn').classList.toggle('hide', !own);
  $('#bCountQ').textContent = own ? '做多少条' : '做多少条、多长';
  $('#bCountOwn').textContent = `贴了 ${n} 篇文案，就出 ${n} 条，时长跟着文案走`;
  $('#bPstat').classList.toggle('hide', nature !== 'daihuo'); // 上架情况只对带货有用
  $('#bProductLbl').textContent = nature === 'kepu' ? '跟哪个产品相关' : '讲哪个产品';
  const count = own ? n : +segVal('bCount');
  $('#bEst').textContent = `${count} 条 · 分配到 ${$$('[data-bacc]:checked').length} 个账号`;
  if (!$('#bCopy').innerHTML) renderCopy($('#bCopy'), CB, false);
  const vk = new Set($$('[data-bvoice]:checked').map(c => c.dataset.bvoice)), vFirst = !$('#bVoices').dataset.init;
  $('#bVoices').innerHTML = okVoices().map(v => `<label><input type="checkbox" data-bvoice="${v.id}" ${(vFirst ? v.id === S.config.voice : vk.has(v.id)) ? 'checked' : ''}>${esc(voiceLabel(v))}</label>`).join('');
  $('#bVoices').dataset.init = 1;
  $('#bPresenterWrap').classList.toggle('hide', segVal('bAvatar') === 'none');
  renderPref();
}
$('#bProduct').onchange = renderBatchCfg;
$('#bNature').addEventListener('click', e => { const b = e.target.closest('.pick'); if (!b) return; $$('#bNature .pick').forEach(x => x.setAttribute('aria-pressed', x === b)); renderBatchCfg(); renderCopy($('#bCopy'), CB, false); });
$('#bAccs').addEventListener('change', renderBatchCfg);
$('#bCount').addEventListener('segchange', renderBatchCfg);
$('#bAvatar').addEventListener('segchange', renderBatchCfg);
$('#sAvatar').addEventListener('segchange', () => { renderAvatarNote(); if (SD.segments.length) { if (segVal('sAvatar') === 'full' || SD.planNote?.startsWith('纯数字人')) assignShots(); else renderShots(); } });
// 换了数字人形象：配音换成这个形象绑定的默认音色
$('#sLip').onchange = () => { renderAvatarNote(); if (SD.segments.length) renderShots(); };
$('#sPresenter').onchange = () => { const pr = S.presenters.find(p => p.id === $('#sPresenter').value); if (pr?.voice && segVal('sAvatar') !== 'none' && voiceById(pr.voice)) { $('#sVoice').value = pr.voice; toast(`配音换成了这个形象的默认音色：${voiceById(pr.voice).name}`); } renderAvatarNote(); if (SD.segments.length) renderShots(); };
const avatarSecs = () => { const m = segVal('sAvatar'); return Math.round(SD.segments.filter(s => isAv(s, m)).reduce((a, s) => a + segSecs(s), 0)); };
// 对口型方式：出片页的选择（空 = 按系统设置）
const lipPick = () => $('#sLip')?.value || S.config.lipEngine;
function renderLipSelect() {
  const sel = $('#sLip'); if (!sel) return; const cur = sel.value, E = S.config.lipEngines || {};
  sel.innerHTML = `<option value="">按系统设置（${esc(E[S.config.lipEngine]?.short || '')}）</option>` + Object.entries(E).map(([k, e]) => `<option value="${k}">${esc(e.name)} · ${e.price} 元/秒${e.ready ? '' : '（暂时用不了）'}</option>`).join('');
  sel.value = E[cur] ? cur : '';
}
// 数字人这部分要花多少钱、等多久：Retalk 要形象有审核过的底片，没有就改用照片生成
function avatarCost(pid, secs) {
  const E = S.config.lipEngines || {}; let id = lipPick();
  let fb = '';
  if (E[id]?.kind === 'clip' && !(pid && presenterClips(pid, 'ok').length)) { const to = 'h3_480'; fb = `（这个形象没有审核过的底片，用不了「${E[id].short}」，会改用「${E[to]?.short}」）`; id = to; }
  const e = E[id] || {}, money = (secs * (e.price || 0)).toFixed(2);
  const wait = id.startsWith('h3_') ? `要等 ${Math.ceil(secs / 14) * 2}–${Math.ceil(secs / 14) * 6} 分钟` : '一般要几分钟';
  return `数字人出镜约 ${secs} 秒，对口型「${esc(e.short || '')}」约 ${money} 元，${wait}${fb}`;
}
function renderAvatarNote() {
  const m = segVal('sAvatar'), secs = avatarSecs();
  $('#sPresenterWrap').classList.toggle('hide', m === 'none');
  const how = { none: '', mix: '在分镜表里可以逐个镜头切换「数字人 / 素材」。', full: '每一句都由数字人出镜讲。' }[m];
  const pr = S.presenters.find(p => p.id === $('#sPresenter').value);
  $('#sAvatarNote').textContent = m === 'none' ? '' : !S.presenters.length ? '还没有数字人形象，先去「数字人」里添加。' : SD.segments.length ? `${how}${avatarCost(pr?.id, secs)}。` : how;
}

$('#bGen').onclick = async () => {
  const accountIds = $$('[data-bacc]:checked').map(c => c.dataset.bacc);
  if (!accountIds.length) return toast('至少选一个发布账号');
  if (CB.mode === 'own' && !CB.scripts.some(x => x.trim())) return toast('先贴企业文案');
  if (CB.mode === 'ref' && !CB.skeleton) return toast('先拆解参考文案的骨架');
  const params = { ...copyBody(CB), productId: $('#bProduct').value, nature: $('#bNature [aria-pressed="true"]').dataset.n, band: segVal('bBand'), count: +segVal('bCount'), accountIds,
    voices: $$('[data-bvoice]:checked').map(c => c.dataset.bvoice), avatarMode: segVal('bAvatar'), presenterId: $('#bPresenter').value, pref: BPREF ? { hook: BPREF.hook, avatar: BPREF.avatar, voice: BPREF.voice } : null };
  if (!params.voices.length) params.voices = [S.config.voice];
  if (params.avatarMode !== 'none' && !S.presenters.length) return toast('还没有数字人形象，先去「数字人」里添加');
  const b = $('#bGen'); b.disabled = true; const old = b.textContent; b.textContent = CB.mode === 'own' ? '正在分段、检查…' : 'AI 正在写文案…';
  try {
    const r = await api('POST', '/api/batch', { ...params, stage: 'copy' });
    BT = { items: r.items, params, open: -1, stage: 'copy' };
    $('#bGap').textContent = r.gap; $('#bGap').classList.toggle('hide', !r.gap);
    if (r.skipped.length) toast(`没上架这个产品的账号没有分到：${r.skipped.join('、')}`, 5000); else if (r.mock && CB.mode !== 'own') toast('系统还没配置好，文案是示例');
    renderBatchResult(); $('#bResult').scrollIntoView({ behavior: 'smooth' });
    b.textContent = '重新生成这一批';
  } catch (e) { toast(e.message, 6000); b.textContent = old; }
  b.disabled = false;
};

/* ---------- 分镜表的一行（批量详情和单条精做共用） ---------- */
const shotNote = (ai, note) => `<div class="small muted" style="margin-bottom:8px">${ai ? 'AI 先读了整篇文案，按意思切成镜头、写了每个镜头要什么画面，再读素材档案挑的素材。' : S.config.hasKey ? '按规则配的画面（设置里选了「按规则」）。' : '系统还没配置好，按句子切镜头、按分类和关键词配画面；填 Key 后由 AI 读全文出分镜、读素材档案挑素材。'}${note ? `<span style="color:var(--amber)"> ${esc(note)}</span>` : ''}</div>`;
function shotRow(s, key, k, n, mode = 'none', presenterId = '') {
  const av = isAv(s, mode), pr = S.presenters.find(p => p.id === presenterId), m = mat(s.materialId);
  const okClips = pr ? presenterClips(pr.id, 'ok') : [], clip = okClips.find(c => c.id === s.clipId);
  const thumb = av && pr ? `background-image:url('/avatar/${encodeURIComponent(clip ? clip.thumb : pr.thumb)}')` : m ? `background-image:url('${thumbUrl(m)}')` : '';
  const clipSel = av && pr ? (okClips.length ? `<label class="small" style="display:block;margin-top:4px">用哪段底片 <select data-shotclip style="font-size:12px;padding:2px 6px;width:auto"><option value="">自动挑（按这句讲什么）</option>${okClips.map(c => `<option value="${c.id}" ${c.id === s.clipId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select></label>` : `<div class="small" style="color:var(--amber);margin-top:4px">这个形象还没有能用的底片，会用照片现生成（慢一些）。可以去「数字人」加底片。</div>`) : '';
  const avBtn = mode === 'mix' || mode === 'ends' ? `<button class="btn tiny ${av ? 'primary' : ''}" data-sa="av">${av ? '数字人 ✓' : '改用数字人'}</button>` : '';
  if (av) return `<div class="srow av" data-shot="${key}"><div class="sth" style="${thumb}">${pr ? '' : '数字人'}</div>
    <div><span class="role">${esc(s.role)}</span>${esc(s.text)}<span class="avtag">数字人出镜</span><span class="small muted"> · 约 ${Math.max(1, Math.round(s.text.length / 4.5))} 秒</span>
      <div class="shot-meta"><div class="muted">${pr ? `${esc(pr.name)} 对着镜头讲这句` : '还没选数字人形象'}${mode === 'mix' || mode === 'ends' ? '，不用素材画面。想换回素材画面，点右边的按钮。' : '（纯数字人口播）'}</div>${clipSel}</div></div>
    <div class="row" style="flex-wrap:wrap;justify-content:flex-end;align-content:flex-start;max-width:200px">${mode === 'mix' || mode === 'ends' ? '<button class="btn tiny" data-sa="av">改用素材</button>' : ''}${s.text.length >= 10 ? '<button class="btn tiny" data-sa="split">拆成两个</button>' : ''}${k < n - 1 ? '<button class="btn tiny" data-sa="merge">和下一个合并</button>' : ''}</div></div>`;
  return `<div class="srow" data-shot="${key}"><div class="sth" style="${thumb}">${m ? '' : '纯色底'}</div>
    <div><span class="role">${esc(s.role)}</span>${esc(s.text)}<span class="small muted"> · 约 ${Math.max(1, Math.round(s.text.length / 4.5))} 秒</span>
      <div class="shot-meta">${s.visual ? `<div class="vis">画面要求：${esc(s.visual)}</div>` : ''}<div class="muted">${m ? `用的素材：${catName(m.cat)}${m.sub ? ' / ' + esc(m.sub) : ''} · ${esc(m.name)}` : '没找到合适的素材，用纯色底'}</div>${s.reason ? `<div class="why">理由：${esc(s.reason)}</div>` : ''}${s.weak ? `<div style="color:var(--amber)">画面不对口：${esc(s.weak)}</div>` : ''}</div>
      <div class="shot-edit hide"><input type="text" value="${esc(s.visual || '')}" placeholder="写这个镜头要看到什么，如：技术员往水桶里倒药液，近景"><button class="btn tiny primary" data-sa="vis">按这个重新配</button></div></div>
    <div class="row" style="flex-wrap:wrap;justify-content:flex-end;align-content:flex-start;max-width:200px">${avBtn}<button class="btn tiny" data-sa="pick">换画面</button><button class="btn tiny" data-sa="edit">改画面要求</button>${s.text.length >= 10 ? '<button class="btn tiny" data-sa="split">拆成两个</button>' : ''}${k < n - 1 ? '<button class="btn tiny" data-sa="merge">和下一个合并</button>' : ''}${s.weak ? '<button class="btn tiny" data-sa="ai">AI 生成</button>' : ''}</div></div>`;
}
// 一句话在中间附近的逗号处拆开；没有逗号就从中间拆
function splitText(t) {
  const mid = t.length / 2; let best = -1;
  for (let i = 2; i < t.length - 2; i++) if ('，,、；;：:'.includes(t[i]) && (best < 0 || Math.abs(i + 1 - mid) < Math.abs(best - mid))) best = i + 1;
  if (best < 0) best = Math.round(mid);
  return [t.slice(0, best), t.slice(best)];
}
// 选拆分位置：点哪个字，就从这个字后面断开。默认标出靠中间的逗号
function askCut(text) {
  return new Promise(resolve => {
    const def = splitText(text)[0].length, w = document.createElement('div'); let at = def;
    w.className = 'askmask';
    w.innerHTML = `<div class="askbox cutbox" role="dialog" aria-modal="true"><label>点一个字，从它后面拆开</label>
      <div class="cuttext">${[...text].map((ch, i) => `<span data-c="${i + 1}">${esc(ch)}</span>`).join('')}</div>
      <div class="small muted cutprev"></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-a="0">取消</button><button class="btn primary" data-a="1">拆开</button></div></div>`;
    document.body.appendChild(w);
    const show = () => { w.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('cut', +x.dataset.c === at)); w.querySelector('.cutprev').textContent = `前：${text.slice(0, at)}　｜　后：${text.slice(at)}`; };
    show();
    w.addEventListener('click', e => {
      const c = e.target.closest('[data-c]'); if (c) { if (+c.dataset.c < text.length) { at = +c.dataset.c; show(); } return; }
      const btn = e.target.closest('[data-a]'); if (btn) { w.remove(); resolve(btn.dataset.a === '1' ? at : null); } else if (e.target === w) { w.remove(); resolve(null); }
    });
  });
}
function shotCtx(key) {
  const p = key.split(':');
  if (p[0] === 'b') { const i = +p[1], it = BT.items[i], k = +p[2]; return { segs: it.segments, k, productId: BT.params.productId, account: it.account, done: () => replan(i, { keepShots: true }), redraw: () => renderBatchResult(), gap: () => batchGap(it, k) }; }
  const k = +p[1]; return { segs: SD.segments, k, productId: $('#sProduct').value, account: $('#sAccount').value, done: async () => renderShots(), redraw: () => renderShots(), gap: () => singleGap(k) };
}
document.addEventListener('change', e => {
  const t = e.target.closest('[data-shotclip]'); if (!t) return;
  const c = shotCtx(t.closest('[data-shot]').dataset.shot); c.segs[c.k].clipId = t.value || null; c.redraw();
});
function presenterClips(pid, status) { return (S.clips || []).filter(c => c.presenterId === pid && (!status || c.status === status)); }
// 页面内的输入框（桌面版不支持浏览器自带的 prompt）：返回输入的文字，点取消返回 null
function askText(title, def = '') {
  return new Promise(resolve => {
    const w = document.createElement('div'); w.className = 'askmask';
    w.innerHTML = `<div class="askbox" role="dialog" aria-modal="true"><label>${esc(title)}</label><input type="text"><div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-a="0">取消</button><button class="btn primary" data-a="1">确定</button></div></div>`;
    document.body.appendChild(w);
    const inp = w.querySelector('input'); inp.value = def; inp.focus(); inp.select();
    const done = ok => { w.remove(); resolve(ok ? inp.value.trim() : null); };
    w.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) done(b.dataset.a === '1'); else if (e.target === w) done(false); });
    inp.addEventListener('keydown', e => { if (e.key === 'Enter') done(true); if (e.key === 'Escape') done(false); });
  });
}
async function onShotAction(e) {
  const b = e.target.closest('[data-sa]'), host = b.closest('[data-shot]'), c = shotCtx(host.dataset.shot), s = c.segs[c.k], act = b.dataset.sa;
  const repick = (seg, j) => api('POST', '/api/pick', { segment: seg, productId: c.productId, account: c.account, used: c.segs.filter((x, q) => q !== j && x.materialId).map(x => x.materialId) });
  if (act === 'pick') return openPicker({ seg: s, productId: c.productId, account: c.account, onPick: id => { Object.assign(s, { materialId: id, start: 0, weak: '', reason: id ? '你自己选的' : '' }); c.done(); } });
  if (act === 'ai') return openScenes([c.gap()]);
  if (act === 'av') { s.avatar = !s.avatar; return c.redraw(); }
  if (act === 'edit') { host.querySelector('.shot-edit').classList.toggle('hide'); return host.querySelector('.shot-edit input').focus(); }
  b.disabled = true;
  try {
    if (act === 'vis') {
      const v = host.querySelector('.shot-edit input').value.trim();
      const seg = { ...s, visual: v, want: v === s.visual ? s.want : { cat: '', sub: '' }, keywords: v === s.visual ? s.keywords : [] };
      c.segs[c.k] = { ...seg, ...(await repick(seg, c.k)), visual: v }; toast('按新的画面要求重新配了');
    }
    if (act === 'split') {
      const at = await askCut(s.text); if (at == null) { b.disabled = false; return; }
      const x = s.text.slice(0, at), y = s.text.slice(at);
      c.segs.splice(c.k, 1, { ...s, text: x }, { ...s, text: y, materialId: null, reason: '' });
      c.segs[c.k + 1] = { ...c.segs[c.k + 1], ...(await repick(c.segs[c.k + 1], c.k + 1)) }; toast('拆成了两个镜头，后一个重新配了画面');
    }
    if (act === 'merge') { const nx = c.segs[c.k + 1]; c.segs.splice(c.k, 2, { ...s, text: s.text + nx.text, visual: [s.visual, nx.visual].filter(Boolean).join('；') }); toast('已合并，用前一个镜头的画面'); }
    await c.done();
  } catch (err) { toast(err.message, 5000); b.disabled = false; }
}
function issuesHtml(p) { return p.issues?.length ? `<div class="small" style="color:var(--seal);margin-top:2px">${p.issues.map(esc).join('；')}</div>` : ''; }
function renderBatchResult() {
  const box = $('#bResult');
  if (!BT.items.length) { box.innerHTML = ''; return; }
  const ref = BT.params.mode === 'ref', own = BT.params.mode === 'own', copyStage = BT.stage === 'copy';
  const accOpts = sel => S.accounts.filter(a => BT.params.accountIds.includes(a.id)).map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(accName(a.id))}</option>`).join('');
  const rows = BT.items.map((it, i) => {
    const check = it.red.length ? `<span class="ov r" title="${esc(it.red.join('；'))}">${it.red.length} 处高风险</span>` : it.amber.length ? `<span class="ov a" title="${esc(it.amber.join('；'))}">${it.amber.length} 处提醒</span>` : '<span class="ov g">通过</span>';
    const strip = `<div class="strip2">${it.segments.map(s => { const m = mat(s.materialId); return `<i ${m ? `style="background-image:url('${thumbUrl(m)}')"` : ''} title="${esc(s.text)}"></i>`; }).join('')}</div>`;
    const row = `<tr><td><input type="checkbox" data-keep="${i}" ${it.keep ? 'checked' : ''} aria-label="保留第 ${i + 1} 条"></td><td class="num">${i + 1}</td>
      <td class="headcell">${esc(it.paragraphs[0]?.text || '')}<div class="small muted">${esc(it.title || '')}</div></td>
      <td><select data-bacc2="${i}" style="width:auto;font-size:12px;padding:3px 6px">${accOpts(it.account)}</select><div class="small muted" style="margin-top:3px">${esc(voiceById(it.voice)?.name || '')}${it.avatarMode && it.avatarMode !== 'none' ? ' · ' + AVATAR[it.avatarMode] : ''}${it.followsPref ? ' · <span style="color:var(--pine)">按建议</span>' : ''}</div></td>
      <td class="num">${it.secs} 秒</td>${copyStage ? '' : `<td>${it.segments.length ? strip : '<span class="small muted">勾上后配画面</span>'}</td>
      <td>${it.segments.length ? `<span class="ov ${lvl(it.shotOverlap.v)}" title="和${esc(it.shotOverlap.with)}最像">${pct(it.shotOverlap.v)}</span>` : ''}</td>`}
      <td><span class="ov ${lvl(it.textSim.v)}" title="和${esc(it.textSim.with)}最像">${pct(it.textSim.v)}</span></td>
      ${ref ? `<td><span class="ov ${it.refSim >= 0.4 ? 'a' : 'g'}">${pct(it.refSim)}</span></td>` : ''}
      <td>${check}</td>
      <td class="nw"><button class="btn tiny" data-open="${i}">${BT.open === i ? '收起' : '详情'}</button> ${own ? '' : `<button class="btn tiny" data-rewrite="${i}">重写</button> `}${copyStage ? '' : `<button class="btn tiny" data-reshot="${i}">换一组画面</button>`}</td></tr>`;
    if (BT.open !== i) return row;
    const hasIssue = it.paragraphs.some(p => p.issues?.length);
    return row + `<tr class="detail"><td></td><td colspan="${ref ? 10 : 9}">
      <div class="row" style="margin-bottom:10px"><label class="row small">配音 <select data-bvo="${i}" style="width:auto;font-size:12px;padding:3px 6px">${okVoices().map(v => `<option value="${v.id}" ${v.id === it.voice ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select></label>
        <label class="row small">出片方式 <select data-bav="${i}" style="width:auto;font-size:12px;padding:3px 6px">${['none', 'mix', 'full'].map(k => `<option value="${k}" ${k === ({ ends: 'mix' }[it.avatarMode] || it.avatarMode || 'none') ? 'selected' : ''}>${AVATAR[k]}</option>`).join('')}</select></label></div>
      <div class="small muted" style="margin-bottom:8px">${own ? '企业文案，可以直接改字。' : ''}改完文案点「保存修改」，会重新出分镜、配画面、检查。下面的分镜表可以直接改：换画面、改画面要求、拆开或合并镜头。</div>
      ${it.paragraphs.map((p, k) => `<div class="pe" style="grid-template-columns:1fr"><div><textarea class="plain ${p.issues?.length ? 'bad' : ''}" rows="2" data-bp="${i}:${k}">${esc(p.text)}</textarea>${issuesHtml(p)}</div></div>`).join('')}
      <div class="row" style="margin:6px 0 12px">${hasIssue ? `<button class="btn tiny" data-fixi="${i}">合规改写（只改标红的句子）</button>` : ''}<button class="btn tiny primary" data-savei="${i}">保存修改</button></div>
      ${$('#bPack [data-pk="flower"]').checked ? `<h4 style="margin:4px 0 6px">字幕花字</h4><div class="fwords" data-bfl="${i}"></div>` : ''}
      ${copyStage || !it.segments.length ? '' : `<h4 style="margin:4px 0 6px">分镜表（${it.segments.length} 个镜头）</h4>${shotNote(it.planAI, it.planNote)}
      ${it.segments.map((s, k) => shotRow(s, `b:${i}:${k}`, k, it.segments.length, it.avatarMode, it.presenterId || $('#bPresenter').value)).join('')}`}
    </td></tr>`;
  }).join('');
  const kept = BT.items.filter(x => x.keep);
  const weak = copyStage ? [] : BT.items.flatMap((it, i) => it.keep ? it.segments.map((s, k) => ({ it, i, k, s })).filter(x => x.s.weak && !isAv(x.s, it.avatarMode)) : []);
  const avSecs = Math.round(kept.reduce((a, x) => a + x.segments.filter(s => isAv(s, x.avatarMode)).reduce((b, s) => b + segSecs(s), 0), 0));
  const secs = kept.reduce((a, x) => a + x.secs, 0), chars = kept.reduce((a, x) => a + x.paragraphs.map(p => p.text).join('').length, 0);
  box.innerHTML = (weak.length ? `<div class="banner" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:12px"><span>勾选的视频里有 <b>${weak.length}</b> 句画面不对口（素材库里没有合适的，先用别的画面顶上了）。可以用 AI 补，先看首帧再决定。</span><button class="btn primary" id="bAiGaps">AI 补这 ${weak.length} 句的画面</button></div>` : '') + `<div class="batch-head"><div><h3>这一批：${BT.items.length} 条</h3><div class="small muted">${copyStage ? '' : '镜头重合：和本批其它视频、已出片视频比，用了多少相同的镜头（产品素材不算）。'}文案相似：和文案库、本批其它文案比。${ref ? '参考相似：和参考文案比，超过 40% 就像搬运了。' : ''}超过 60% 或有高风险的默认不勾选，你可以自己决定。</div></div></div>
    ${copyStage ? '<div class="banner" style="margin-bottom:12px">第一步：先看文案。不满意的点「重写」或在「详情」里改字，勾上要做的，再点下面「给勾选的配画面」。</div>' : ''}<table class="batch"><thead><tr><th></th><th>#</th><th>开头</th><th>发到</th><th>约</th>${copyStage ? '' : '<th>画面</th><th>镜头重合</th>'}<th>文案相似</th>${ref ? '<th>参考相似</th>' : ''}<th>检查</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sticky-foot"><div class="nums"><div><small>已勾选</small><b>${kept.length} 条</b></div><div><small>总时长约</small><b>${Math.floor(secs / 60)} 分 ${secs % 60} 秒</b></div>${avSecs ? `<div><small>数字人出镜</small><b>约 ${avSecs} 秒</b></div>` : ''}</div>
    ${copyStage ? `<button class="btn primary" id="bPlan" ${kept.length ? '' : 'disabled'}>下一步：给勾选的 ${kept.length} 条配画面</button>` : `<div class="row"><button class="btn" id="bBack">回去改文案</button><button class="btn primary" id="bRender" ${kept.length ? '' : 'disabled'}>合成勾选的 ${kept.length} 条</button></div>`}</div>`;
  const fh = box.querySelector('[data-bfl]');
  if (fh) { const it = BT.items[+fh.dataset.bfl]; it.fl = it.fl || {}; const texts = () => (it.segments.length ? it.segments : it.paragraphs).map(x => x.text).filter(Boolean);
    flowerLoad(it.fl, texts(), BT.params.productId).then(() => { it.flowerWords = [...it.fl.on]; return flowerMount(fh, it.fl, texts, () => $('#bPack [data-pk="fstyle"]').value, () => { it.flowerWords = [...it.fl.on]; }); }).catch(() => {}); }
}
async function replan(i, opts = {}) {
  const keeps = BT.items.map(x => x.keep);
  const r = await api('POST', '/api/batch/replan', { ...BT.params, items: BT.items, index: i, keeps, ...(BT.stage === 'copy' ? { copyOnly: true } : {}), ...opts });
  BT.items = r.items; renderBatchResult();
}
$('#bResult').addEventListener('change', e => {
  const k = e.target.closest('[data-keep]'); if (k) { const i = +k.dataset.keep; BT.items[i].keep = k.checked; if (k.checked && BT.stage !== 'copy' && !BT.items[i].segments.length) { toast('正在给这条配画面…'); replan(i).catch(err => toast(err.message, 5000)); } return renderBatchResult(); }
  const a = e.target.closest('[data-bacc2]'); if (a) { BT.items[+a.dataset.bacc2].account = a.value; return; }
  const bv = e.target.closest('[data-bvo]'); if (bv) { BT.items[+bv.dataset.bvo].voice = bv.value; return renderBatchResult(); }
  const ba = e.target.closest('[data-bav]'); if (ba) { const it = BT.items[+ba.dataset.bav]; if (ba.value !== 'none' && !S.presenters.length) { toast('还没有数字人形象'); ba.value = 'none'; return; } it.avatarMode = ba.value; it.presenterId = it.presenterId || $('#bPresenter').value || S.presenters[0]?.id; if (ba.value === 'mix' && !it.segments.some(s => typeof s.avatar === 'boolean')) it.segments.forEach((s, k) => { s.avatar = k === 0 || /开头|产品|用法|结尾/.test(s.role || ''); }); const pv = S.presenters.find(p => p.id === it.presenterId)?.voice; if (ba.value !== 'none' && pv) it.voice = pv; return renderBatchResult(); }
});
$('#bResult').addEventListener('input', e => { const t = e.target.closest('[data-bp]'); if (t) { const [i, k] = t.dataset.bp.split(':').map(Number); BT.items[i].paragraphs[k].text = t.value; } });
$('#bResult').addEventListener('click', async e => {
  const o = e.target.closest('[data-open]'); if (o) { BT.open = BT.open === +o.dataset.open ? -1 : +o.dataset.open; return renderBatchResult(); }
  if (e.target.closest('[data-sa]')) return onShotAction(e);
  if (e.target.closest('#bAiGaps')) return openScenes(BT.items.flatMap(it => it.keep ? it.segments.map((s, k) => s.weak && !isAv(s, it.avatarMode) ? batchGap(it, k) : null).filter(Boolean) : []));
  const fx = e.target.closest('[data-fixi]');
  if (fx) {
    const it = BT.items[+fx.dataset.fixi]; fx.disabled = true;
    try { await fixParagraphs(it.paragraphs, BT.params.productId); await replan(+fx.dataset.fixi, { keepShots: false }); toast('已改写标红的句子'); } catch (err) { toast(err.message, 5000); fx.disabled = false; }
    return;
  }
  const btn = e.target.closest('[data-rewrite],[data-reshot],[data-savei]');
  if (btn) {
    btn.disabled = true;
    try {
      if (btn.dataset.rewrite) { await replan(+btn.dataset.rewrite, { rewrite: true }); toast(`第 ${+btn.dataset.rewrite + 1} 条已重写`); }
      else if (btn.dataset.reshot) { await replan(+btn.dataset.reshot); toast(`第 ${+btn.dataset.reshot + 1} 条换了一组画面`); }
      else { await replan(+btn.dataset.savei); toast(BT.stage === 'copy' ? '已保存，重新检查了' : '已保存，重新配了画面'); }
    } catch (err) { toast(err.message, 5000); btn.disabled = false; }
    return;
  }
  if (e.target.closest('#bPlan')) {
    const b = e.target.closest('#bPlan'); b.disabled = true; b.textContent = 'AI 正在配画面…';
    try { const r = await api('POST', '/api/batch/plan', { ...BT.params, items: BT.items }); BT.items = r.items; BT.stage = 'shots'; BT.open = -1; $('#bGap').textContent = r.gap; $('#bGap').classList.toggle('hide', !r.gap); renderBatchResult(); $('#bResult').scrollIntoView({ behavior: 'smooth' }); }
    catch (err) { toast(err.message, 5000); b.disabled = false; b.textContent = '下一步：给勾选的配画面'; }
    return;
  }
  if (e.target.closest('#bBack')) {
    if (!confirm('回去改文案，已经配好的画面会清掉，改完重新配。继续吗？')) return;
    BT.items.forEach(it => { it.segments = []; it.shotSet = []; }); BT.stage = 'copy'; BT.open = -1; $('#bGap').classList.add('hide'); return renderBatchResult();
  }
  if (e.target.closest('#bRender')) {
    const kept = BT.items.filter(x => x.keep), risky = kept.filter(x => x.red.length);
    if (risky.length && !confirm(`勾选的视频里有 ${risky.length} 条有高风险提醒：\n\n${risky.map(x => '· ' + (x.paragraphs[0]?.text || '').slice(0, 16) + '…：' + x.red.join('；')).join('\n')}\n\n确认仍然合成吗？会记录这次确认。`)) return;
    try {
      const r = await api('POST', '/api/render/batch', { pack: packOf('#bPack'), productId: BT.params.productId, nature: BT.params.nature, items: kept });
      toast(`${r.count} 条已开始合成`); BT = { items: [], params: null, open: -1 }; renderBatchResult(); $('#bGap').classList.add('hide');
      await refresh(); go('videos');
    } catch (err) { toast(err.message, 5000); }
  }
});
function batchGap(it, k) {
  const itemId = it.id, productId = BT.params.productId;
  return { seg: it.segments[k], productId, onDone: mid => {
    const i = BT.items.findIndex(x => x.id === itemId); if (i < 0) return;
    Object.assign(BT.items[i].segments[k], { materialId: mid, start: 0, weak: '' });
    replan(i, { keepShots: true }).catch(err => toast(err.message, 5000));
  } };
}
// 合规改写：只改有问题的句子，改过的标出来
async function fixParagraphs(paras, productId) {
  const bad = paras.map((p, k) => ({ k, text: p.text, issues: p.issues || [] })).filter(x => x.issues.length);
  if (!bad.length) return 0;
  const r = await api('POST', '/api/fix', { sentences: bad, productId });
  r.fixed.forEach((f, n) => { const p = paras[bad[n].k]; p.before = p.text; p.text = f.fixed; p.issues = []; p.changed = true; });
  if (r.mock) toast('系统还没配置好，只是把违规词删掉或替换，填 Key 后由 AI 改写', 4000);
  return bad.length;
}

/* =========================================================
   换画面：选片面板
   ========================================================= */
async function openPicker({ seg, productId, account, onPick }) {
  SC.open = false;
  let tab = null, sub = '', list = [];
  const load = async cat => { const r = await api('POST', '/api/candidates', { segment: seg, productId, account, cat }); tab = tab || r.first; list = r.list; return r; };
  USAGE = usageOf();
  const first = await load(); tab = first.first;
  const draw = () => {
    const shown = list.filter(c => !sub || mat(c.id)?.sub === sub);
    const cat = S.cats.find(c => c.id === tab);
    $('#drawer').innerHTML = `<div class="dh"><div class="spread"><b>换画面</b><button class="btn tiny" id="dClose">关闭</button></div>
      <div style="margin-top:8px;font-size:14px"><span class="role">${esc(seg.role)}</span>${esc(seg.text)}</div>
      <div class="small muted" style="margin-top:4px">按「段落和素材分类的对应」，这一句先在「${catName(first.first)}」里找。没在冷却、用得少、和这句话对得上的排在前面。鼠标放在画面上可以预览。</div></div>
      <div class="db"><div class="tabs2">${S.cats.map(c => `<button data-tab="${c.id}" aria-pressed="${c.id === tab}">${c.name}</button>`).join('')}</div>
      <div class="tabs2"><button data-sub="" aria-pressed="${!sub}">全部</button>${cat.subs.map(s => `<button data-sub="${s}" aria-pressed="${sub === s}">${s}</button>`).join('')}</div>
      <div class="mgrid">${shown.map(c => { const m = mat(c.id); return m ? assetCard(m, { pick: true, info: c }) : ''; }).join('') || `<div class="empty" style="grid-column:1/-1">这个分类里没有${sub ? '「' + sub + '」' : ''}素材。可以换个分类，或者去素材库补拍、上传。</div>`}</div>
      <div class="row" style="margin-top:14px"><button class="btn tiny primary" id="pkAi">都不合适，AI 生成一段</button><button class="btn tiny" data-use="">不要画面，用纯色底</button></div></div>`;
  };
  draw(); $('#drawer').classList.add('on'); $('#dBg').classList.add('on');
  $('#drawer').onclick = async e => {
    const t = e.target.closest('[data-tab]'); if (t) { tab = t.dataset.tab; sub = ''; await load(tab); return draw(); }
    const s = e.target.closest('[data-sub]'); if (s) { sub = s.dataset.sub; return draw(); }
    const u = e.target.closest('[data-use]'); if (u) { closeDrawer(); onPick(u.dataset.use || null); toast(u.dataset.use ? '已换成这段' : '这一句改用纯色底'); return; }
    if (e.target.closest('#dClose')) closeDrawer();
    if (e.target.closest('#pkAi')) { closeDrawer(); openScenes([{ seg: { ...seg, want: seg.want || { cat: tab, sub } }, productId, onDone: onPick }]); }
  };
}
function closeDrawer() { SC.open = false; $('#drawer').classList.remove('on'); $('#dBg').classList.remove('on'); }
$('#dBg').onclick = closeDrawer;
document.addEventListener('mouseover', e => { const p = e.target.closest('.mcard .pic[data-vid]'); if (p && !p.querySelector('video')) { const v = document.createElement('video'); v.muted = true; v.autoplay = true; v.playsInline = true; v.src = p.dataset.vid; const [a, z] = (p.dataset.vid.split('#t=')[1] || '0,0').split(',').map(Number); v.ontimeupdate = () => { if (z && v.currentTime >= z - 0.05) v.currentTime = a; }; v.onended = () => { v.currentTime = a; v.play(); }; v.onloadedmetadata = () => { if (v.currentTime < a) v.currentTime = a; }; p.prepend(v); } });
document.addEventListener('mouseout', e => { const p = e.target.closest('.mcard .pic[data-vid]'); if (p && !p.contains(e.relatedTarget)) p.querySelector('video')?.remove(); });

/* =========================================================
   单条精做
   ========================================================= */
const SD = { versions: [], pick: 0, paragraphs: [], segments: [], checks: [], step: 1, max: 1, jobId: null };
function goStep(n) { SD.step = n; SD.max = Math.max(SD.max, n); $$('#stepper button').forEach(b => { const k = +b.dataset.step; b.setAttribute('aria-current', k === n ? 'step' : 'false'); b.classList.toggle('done', k < n); }); $$('.step').forEach(s => s.classList.toggle('active', s.id === 'step' + n)); window.scrollTo(0, 0); if (n === 4) renderSummary(); }
$('#stepper').onclick = e => { const b = e.target.closest('button'); if (b && +b.dataset.step <= SD.max) goStep(+b.dataset.step); };
$$('[data-back]').forEach(b => b.onclick = () => goStep(+b.dataset.back));
const sNature = () => segVal('sNature');
renderCopy($('#sCopy'), CSg, true); $('#sGo').textContent = '写 3 版文案';
function renderStudioCfg() {
  const nat = segVal('sNature'), own = CSg.mode === 'own';
  $('#sBandWrap').classList.toggle('hide', own); // 用自己的文案：时长就是文案的长度，不用选
  $('#sNatureNote').textContent = NATURE_NOTE[nat];
  $('#sProductLbl').textContent = nat === 'kepu' ? '跟哪个产品相关（科普不会推销它，只用来查合规）' : '讲哪个产品';
}
$('#sNature').addEventListener('segchange', () => renderCopy($('#sCopy'), CSg, true));
$('#sGo').onclick = async () => {
  if (!$('#sAccount').value && S.accounts.length) { $('#sAccount').focus(); return toast('先选发到哪个账号（同一账号近期用过的画面会自动避开）'); }
  if (CSg.mode === 'own' && !CSg.scripts[0]?.trim()) return toast('先贴企业文案');
  if (CSg.mode === 'ref' && !CSg.skeleton) return toast('先拆解参考文案的骨架');
  const b = $('#sGo'), old = b.textContent; b.disabled = true; b.textContent = CSg.mode === 'own' ? '正在分段、检查…' : 'AI 正在写…';
  try {
    const r = await api('POST', '/api/scripts', { ...copyBody(CSg), productId: $('#sProduct').value, nature: sNature(), band: segVal('sBand'), count: 3 });
    SD.versions = r.versions; pickVersion(0); $('#sEdit').classList.remove('hide'); $('#sEdit').scrollIntoView({ behavior: 'smooth' });
    if (r.mock && CSg.mode !== 'own') toast('系统还没配置好，文案是示例');
  } catch (e) { toast(e.message, 5000); }
  b.disabled = false; b.textContent = old;
};
function pickVersion(i) { SD.pick = i; SD.paragraphs = SD.versions[i].paragraphs.map(p => ({ ...p })); renderVersions(); renderParas(); }
function renderVersions() {
  $('#sVers').innerHTML = SD.versions.length > 1 ? `<div class="versions">${SD.versions.map((v, i) => `<button class="ver" data-ver="${i}" aria-pressed="${i === SD.pick}"><b>版本 ${i + 1}</b><span class="small muted">${esc(v.title)}${v.refSim !== undefined ? ` · 和参考相似 ${pct(v.refSim)}` : ''}</span><p class="small" style="margin:4px 0 0">${esc(v.paragraphs.map(p => p.text).join('').slice(0, 70))}…</p></button>`).join('')}</div>` : '';
}
$('#sVers').onclick = e => { const v = e.target.closest('[data-ver]'); if (v) pickVersion(+v.dataset.ver); };
function renderParas() {
  const anyIssue = SD.paragraphs.some(p => p.issues?.length);
  $('#sParas').innerHTML = SD.paragraphs.map((p, i) => `<div class="pe" style="grid-template-columns:1fr auto">
    <div><textarea class="plain ${p.issues?.length ? 'bad' : ''}" rows="2" data-sp="${i}">${esc(p.text)}</textarea>${issuesHtml(p)}${p.changed ? `<div class="small" style="color:var(--pine)">已合规改写，原文：${esc(p.before)}</div>` : ''}</div>
    <div class="tools"><button class="btn tiny" data-rw="oral" data-i="${i}">更口语</button><button class="btn tiny" data-rw="short" data-i="${i}">缩短</button><button class="btn tiny" data-rw="alt" data-i="${i}">换说法</button><button class="btn tiny" data-del="${i}">删除</button></div></div>`).join('') +
    (anyIssue ? `<div class="row"><button class="btn" id="sFixAll">合规改写（只改标红的句子）</button></div>` : '');
  scheduleCheck();
}
$('#sParas').addEventListener('input', e => { const t = e.target.closest('[data-sp]'); if (t) { SD.paragraphs[+t.dataset.sp].text = t.value; scheduleCheck(); } });
$('#sParas').addEventListener('click', async e => {
  const d = e.target.closest('[data-del]'); if (d) { SD.paragraphs.splice(+d.dataset.del, 1); return renderParas(); }
  if (e.target.closest('#sFixAll')) { try { const n = await fixParagraphs(SD.paragraphs, $('#sProduct').value); renderParas(); toast(`改写了 ${n} 句，绿字是原文`); } catch (err) { toast(err.message, 5000); } return; }
  const rw = e.target.closest('[data-rw]');
  if (rw) { rw.disabled = true; const i = +rw.dataset.i; try { const r = await api('POST', '/api/rewrite', { text: SD.paragraphs[i].text, mode: rw.dataset.rw, productId: $('#sProduct').value }); if (r.mock) toast('模拟模式下不会改写，填写 Key 后可用'); SD.paragraphs[i].text = r.text; renderParas(); } catch (err) { toast(err.message, 5000); rw.disabled = false; } }
});
// 文案段落：光标处按回车拆成两段，段首按退格和上一段合并（输入法打字时不触发）
function paraKeys(host, attr, locate, rerender) {
  host.addEventListener('keydown', e => {
    const t = e.target.closest(`[${attr}]`); if (!t || e.isComposing || e.keyCode === 229) return;
    const { list, k, sel } = locate(t.getAttribute(attr)), p = list[k];
    const a = t.selectionStart, b = t.selectionEnd;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const head = t.value.slice(0, a).trim(), tail = t.value.slice(b).trim();
      if (!head || !tail) return toast('把光标放在要断开的字后面，再按回车');
      p.text = head; list.splice(k + 1, 0, { ...p, text: tail, issues: [], changed: false });
      rerender(); const n = host.querySelector(sel(k + 1)); if (n) { n.focus(); n.setSelectionRange(0, 0); }
    } else if (e.key === 'Backspace' && a === 0 && b === 0 && k > 0) {
      e.preventDefault();
      const prev = list[k - 1], at = prev.text.length; prev.text += t.value; list.splice(k, 1);
      rerender(); const n = host.querySelector(sel(k - 1)); if (n) { n.focus(); n.setSelectionRange(at, at); }
    }
  });
}
paraKeys($('#sParas'), 'data-sp', v => ({ list: SD.paragraphs, k: +v, sel: i => `[data-sp="${i}"]` }), renderParas);
paraKeys($('#bResult'), 'data-bp', v => { const [i, k] = v.split(':').map(Number); return { list: BT.items[i].paragraphs, k, sel: j => `[data-bp="${i}:${j}"]` }; }, () => renderBatchResult());
$('#sAddPara').onclick = () => { SD.paragraphs.push({ role: '痛点', text: '' }); renderParas(); };
$('#sSaveLib').onclick = async () => { try { await api('POST', '/api/library', { paragraphs: SD.paragraphs, productId: $('#sProduct').value, nature: sNature() }); toast('已存进文案库'); refresh(); } catch (e) { toast(e.message); } };
let ckT; function scheduleCheck() { clearTimeout(ckT); ckT = setTimeout(runCheck, 350); }
async function runCheck() {
  const text = SD.paragraphs.map(p => p.text).join('');
  const r = await api('POST', '/api/check', { text, paragraphs: SD.paragraphs, productId: $('#sProduct').value, nature: sNature(), account: $('#sAccount').value });
  SD.checks = r.items;
  const n = text.replace(/\s/g, '').length, sv = r.sim.v;
  $('#sChecks').innerHTML = `<li class="ok">全文 ${n} 字，配音约 ${Math.round(n / 4.5)} 秒</li>` +
    (sv >= 0.6 ? `<li class="amber">和文案库里的一条很像（${pct(sv)}）<small>「${esc(r.sim.with)}…」平台可能判为同质化，建议换个开头或说法</small></li>` : `<li class="ok">和文案库最像的一条相似度 ${pct(sv)}</li>`) +
    r.items.map(c => `<li class="${c.level}">${esc(c.title)}<small>${esc(c.detail || '')}${c.law ? '　依据：' + esc(c.law) : ''}</small></li>`).join('');
  renderAiReview();
}
// AI 审读：结果挂在这段文案上，文案改了就作废
async function aiReview(btn) {
  const text = SD.paragraphs.map(p => p.text).join('');
  if (SD.aiReview && SD.aiReview.text === text) return renderAiReview();
  if (btn) { btn.disabled = true; btn.textContent = 'AI 正在审…'; }
  try { const r = await api('POST', '/api/check/ai', { text, productId: $('#sProduct').value, nature: sNature() }); SD.aiReview = { text, ...r }; renderAiReview(); }
  catch (err) { toast(err.message, 5000); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'AI 按法规再审一遍'; } }
}
function renderAiReview() {
  const r = SD.aiReview, text = SD.paragraphs.map(p => p.text).join('');
  $('#sAiChecks').innerHTML = !r || r.text !== text ? '' : r.mock ? '<li class="amber">还没填 AI 服务密钥，AI 审读用不了<small>关键词检查照常有效</small></li>'
    : r.items.length ? r.items.map(x => `<li class="${x.level}">AI 审读：「${esc(x.quote)}」${esc(x.problem)}<small>${x.suggest ? '可以改成：' + esc(x.suggest) : ''}</small></li>`).join('') : '<li class="ok">AI 审读：按法规意思没发现问题</li>';
}
$('#sAiCheck').onclick = e => aiReview(e.target);
$('#toStep2').onclick = async () => { if (!SD.paragraphs.some(p => p.text.trim())) return toast('先写点文案'); await assignShots(); goStep(2); };
$('#sReassign').onclick = assignShots;
async function assignShots() {
  const b = $('#toStep2'), old = b.textContent; b.disabled = true; b.textContent = S.config.hasKey && S.config.storyboard !== 'rule' ? 'AI 正在读全文、出分镜…' : '正在配画面…';
  try { const r = await api('POST', '/api/assign', { paragraphs: SD.paragraphs.filter(p => p.text.trim()), productId: $('#sProduct').value, account: $('#sAccount').value, nature: sNature(), avatarMode: segVal('sAvatar') }); SD.segments = r.segments; SD.planAI = r.ai; SD.planNote = r.note; renderShots(); }
  finally { b.disabled = false; b.textContent = old; }
}
function renderShots() {
  const m = segVal('sAvatar');
  $('#sShots').innerHTML = shotNote(SD.planAI, SD.planNote) + SD.segments.map((s, k) => shotRow(s, `s:${k}`, k, SD.segments.length, m, $('#sPresenter').value)).join('');
  renderAvatarNote();
  const n = SD.segments.filter(s => s.weak && !isAv(s, m)).length;
  $('#sAiAll').classList.toggle('hide', !n); $('#sAiAll').textContent = `AI 补没对口的 ${n} 句`;
}
const singleGap = k => ({ seg: SD.segments[k], productId: $('#sProduct').value, onDone: mid => { if (SD.segments[k]) { Object.assign(SD.segments[k], { materialId: mid, start: 0, weak: '' }); renderShots(); } } });
$('#sAiAll').onclick = () => openScenes(SD.segments.map((s, k) => s.weak && !isAv(s, segVal('sAvatar')) ? singleGap(k) : null).filter(Boolean));
$('#sShots').onclick = e => { if (e.target.closest('[data-sa]')) onShotAction(e); };
$('#toStep3').onclick = () => goStep(3);
$('#toStep4').onclick = () => goStep(4);
$('#sListen').onclick = async () => { $('#sListenMsg').textContent = '生成中…'; try { const r = await api('POST', '/api/voices/preview', { text: SD.segments[0]?.text || SD.paragraphs[0]?.text || '你好', id: $('#sVoice').value }); if (r.note) toast(r.note); $('#sAudio').src = r.url; $('#sAudio').classList.remove('hide'); $('#sAudio').play(); $('#sListenMsg').textContent = ''; } catch (e) { $('#sListenMsg').textContent = e.message; } };
function renderSummary() {
  const text = SD.paragraphs.map(p => p.text).join(''), n = text.replace(/\s/g, '').length;
  const am = segVal('sAvatar'), nAv = SD.segments.filter(s => isAv(s, am)).length, withM = SD.segments.filter(s => !isAv(s, am) && s.materialId).length, reds = allReds();
  $('#sSummary').innerHTML = `<table class="plain"><tbody><tr><td>时长约</td><td>${Math.round(n / 4.5)} 秒，${SD.segments.length} 个镜头（${nAv ? `数字人 ${nAv} 个，` : ''}素材 ${withM} 个${SD.segments.length - nAv - withM ? `，纯色底 ${SD.segments.length - nAv - withM} 个` : ''}）</td></tr><tr><td>发到</td><td>${esc(accName($('#sAccount').value)) || '暂不指定'}</td></tr><tr><td>配音</td><td>${esc(voiceById($('#sVoice').value)?.name || '')}</td></tr>${segVal('sAvatar') !== 'none' ? `<tr><td>数字人</td><td>${esc(S.presenters.find(p => p.id === $('#sPresenter').value)?.name || '未选')} · ${AVATAR[segVal('sAvatar')]}，约 ${avatarSecs()} 秒，${avatarCost($('#sPresenter').value, avatarSecs())}</td></tr>` : ''}</tbody></table>` +
    (reds.length ? `<ul class="ck-list" style="margin-top:10px">${reds.map(c => `<li class="red">${esc(c.title)}</li>`).join('')}</ul><label class="row small" style="margin-top:6px"><input type="checkbox" id="sRiskOk" style="width:auto">我知道有上面这些风险，仍然出片（会记录这次确认）</label>` : '<div class="small" style="color:var(--pine);margin-top:8px">发布前检查没有高风险。</div>');
  prepFlower(); prepCover();
  if (S.config.hasKey && SD.aiTried !== text) { SD.aiTried = text; aiReview().then(() => { if (SD.step === 4 && SD.aiReview?.text === text) renderSummary(); }); }
}
const allReds = () => { const t = SD.paragraphs.map(p => p.text).join(''); return [...SD.checks.filter(c => c.level === 'red'), ...(SD.aiReview?.text === t ? SD.aiReview.items.filter(x => x.level === 'red').map(x => ({ level: 'red', title: `AI 审读：「${x.quote}」${x.problem}` })) : [])]; };
$('#sRender').onclick = async () => {
  const reds = allReds();
  if (reds.length && !$('#sRiskOk')?.checked) return toast('有高风险提醒，请先勾选确认，或回到第 1 步改文案');
  try {
    const j = await api('POST', '/api/render', { pack: packOf('#sPack'), title: $('#sTitle').value, topicId: SD.topicId || null, productId: $('#sProduct').value, nature: sNature(), voice: $('#sVoice').value, account: $('#sAccount').value, avatarMode: segVal('sAvatar'), presenterId: $('#sPresenter').value, lipEngine: segVal('sAvatar') !== 'none' ? $('#sLip').value || null : null, mode: CSg.mode, paragraphs: SD.paragraphs.filter(p => p.text.trim()), segments: SD.segments, confirmedRisk: reds.length ? { at: Date.now(), items: reds.map(c => c.title) } : null });
    SD.jobId = j.id; toast('已开始合成'); pollSingle();
  } catch (e) { toast(e.message, 5000); }
};
async function pollSingle() {
  const j = await api('GET', '/api/job?id=' + SD.jobId);
  if (!j) return;
  $('#sPreview').innerHTML = j.status === 'done' ? `<video src="/outputs/${encodeURIComponent(j.output)}" controls playsinline style="width:100%;max-width:320px;aspect-ratio:9/16;background:#000;border-radius:8px"></video><div class="row" style="margin-top:8px"><a class="btn" href="/outputs/${encodeURIComponent(j.output)}?dl=1">下载</a>${j.cover ? `<a class="btn tiny" href="/outputs/${encodeURIComponent(j.cover)}?dl=1">封面</a>` : ''}<button class="btn tiny" data-coveredit="${j.id}">换封面</button><button class="btn tiny" data-jy="${j.id}">到剪映精修</button><button class="btn" onclick="go('videos')">去成片页</button></div>`
    : j.status === 'failed' ? `<div class="err">${errHtml(j.error)}</div><button class="btn primary" style="margin-top:10px" data-retry="${j.id}">重新合成</button><div class="small muted" style="margin-top:4px">已经配好的句子、生成好的数字人片段会接着用，不重复花钱</div>` : `<div>${esc(j.step || '排队中')}</div><div class="pbar" style="width:100%;background:var(--pine-soft);margin-top:8px"><i style="width:${j.progress || 0}%"></i></div>`;
  if (j.status === 'queued' || j.status === 'running') setTimeout(pollSingle, 1500); else refresh();
}
$('#sNew').onclick = () => { Object.assign(SD, { versions: [], paragraphs: [], segments: [], checks: [], max: 1, jobId: null, flower: null, topicId: null }); $('#sTitle').value = ''; renderTopicTag(); $('#sPack [data-pk="c1"]').value = ''; $('#sPack [data-pk="c2"]').value = ''; $('#sEdit').classList.add('hide'); $('#sTitle').value = ''; $('#sPreview').textContent = '合成后在这里播放。'; goStep(1); };

/* =========================================================
   成片与审看
   ========================================================= */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-retry]'); if (!b) return;
  b.disabled = true;
  try { await api('POST', '/api/jobs/retry', { id: b.dataset.retry }); toast('已重新排队合成'); await refresh(); if (SD.jobId === b.dataset.retry) pollSingle(); }
  catch (err) { toast(err.message, 5000); b.disabled = false; }
});
function renderVideos() {
  const fa = $('#vAccount').value, list = S.jobs.filter(j => !fa || j.account === fa);
  $('#vCount').textContent = `${list.length} 条`;
  $('#vGrid').innerHTML = list.length ? list.map(j => {
    const media = j.status === 'done' ? `<video src="/outputs/${encodeURIComponent(j.output)}" controls preload="metadata" playsinline></video>`
      : `<div class="ph">${j.status === 'failed' ? `<span>合成失败</span><span class="small" style="padding:0 10px;text-align:center">${esc(friendly(j.error))}</span><button class="btn tiny primary" data-retry="${j.id}">重新合成</button>` : `<span>${esc(j.step || '排队中')}</span><div class="pbar"><i style="width:${j.progress || 0}%"></i></div>${j.status === 'avatar' ? '<span class="small">可以关掉页面，好了会自动合成</span>' : ''}`}</div>`;
    const rvTag = '';
    return `<div class="vcard">${media}<b title="${esc(j.title)}">${esc(j.title)}</b><div class="small muted">${new Date(j.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${j.duration ? ' · ' + j.duration + ' 秒' : ''}${j.mock ? ' · 模拟' : ''}</div>${j.account ? `<div class="small muted">${esc(accName(j.account))}</div>` : ''}${rvTag}${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}${(j.notes || []).map(n => `<div class="small" style="color:var(--amber)">${esc(n)}</div>`).join('')}
      ${j.status === 'done' ? videoExtra(j) + jyHtml(j) : ''}
      ${j.status === 'done' ? `<div class="vacts"><a class="btn tiny" href="/outputs/${encodeURIComponent(j.output)}?dl=1">下载</a>${j.publish ? `<button class="btn tiny" data-pub="${j.id}">改发布信息</button>` : `<button class="btn tiny primary" data-goplan="${j.id}">${j.schedule ? '看排期' : '排期发布'}</button>`}
        <details class="more"><summary class="btn tiny">更多</summary><div class="morebox">${j.cover ? `<a href="/outputs/${encodeURIComponent(j.cover)}?dl=1">下载封面</a>` : ''}<button data-coveredit="${j.id}">换封面</button>${!j.jy?.status || ['cancelled', 'reverted'].includes(j.jy.status) ? `<button data-jy="${j.id}">到剪映精修</button>` : ''}<button data-met="${j.id}">${j.metrics ? '改数据' : '填数据'}</button>${j.avatarMode && j.avatarMode !== 'none' ? `<button data-lipopen="${j.id}">换对口型方式再出一版</button>` : ''}<button class="danger" data-deljob="${j.id}">删除</button></div></details></div>`
      : `<div class="vacts"><button class="btn tiny" data-deljob="${j.id}">删除</button></div>`}</div>`;
  }).join('') : '<div class="empty" style="grid-column:1/-1">还没有成片。去「批量制作」或「制作视频」出第一条。</div>';
  if (S.jobs.some(j => ['queued', 'running', 'avatar'].includes(j.status)) && !VOPEN.id) { clearTimeout(renderVideos._t); renderVideos._t = setTimeout(async () => { const s = await api('GET', '/api/state'); S.jobs = s.jobs; renderVideos(); }, 1500); }
}
document.addEventListener('click', e => { if (e.target.closest('.morebox button, .morebox a')) e.target.closest('details')?.removeAttribute('open'); else if (!e.target.closest('details.more')) $$('details.more[open]').forEach(d => d.removeAttribute('open')); });
// 剪映精修：导出草稿 → 剪映里改 → 剪映导出后自动收回来
function jyHtml(j) {
  const st = j.jy?.status;
  if (st === 'editing') return `<div class="jybox"><span class="flag a">剪映精修中</span><span class="small muted">在剪映里导出后自动换上</span><div class="row" style="margin-top:6px"><button class="btn tiny" data-jyup="${j.id}">手动导入剪映成片</button><button class="btn tiny" data-jycancel="${j.id}">不改了</button></div></div>`;
  if (st === 'back' && j.originalOutput) return `<div class="jybox"><span class="flag g">已换成剪映版</span><div class="row" style="margin-top:6px"><button class="btn tiny" data-jy="${j.id}">再进剪映改</button><button class="btn tiny" data-jyrevert="${j.id}">用回原片</button></div></div>`;
  return '';
}
const jyFile = Object.assign(document.createElement('input'), { type: 'file', accept: 'video/mp4,video/quicktime,.mp4,.mov' });
let jyTarget = null;
jyFile.onchange = async () => {
  const f = jyFile.files[0]; jyFile.value = ''; if (!f || !jyTarget) return;
  toast('正在导入…');
  try { const r = await fetch('/api/jianying/import?id=' + encodeURIComponent(jyTarget), { method: 'PUT', body: f }); const d = await r.json(); if (!r.ok) throw new Error(d.error || '导入失败'); toast('剪映成片已换上，排期和数据都用新的这条'); refresh(); }
  catch (err) { toast(err.message, 5000); }
};
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-jy],[data-jyup],[data-jycancel],[data-jyrevert]'); if (!b) return;
  try {
    if (b.dataset.jy) {
      b.disabled = true; b.textContent = '正在生成草稿…';
      const r = await api('POST', '/api/jianying/export', { id: b.dataset.jy });
      jyDone(r); refresh();
    }
    if (b.dataset.jyup) { jyTarget = b.dataset.jyup; jyFile.click(); }
    if (b.dataset.jycancel) { await api('POST', '/api/jianying/cancel', { id: b.dataset.jycancel }); refresh(); }
    if (b.dataset.jyrevert && confirm('换回系统合成的原片？剪映版会删掉。')) { await api('POST', '/api/jianying/revert', { id: b.dataset.jyrevert }); toast('已用回原片'); refresh(); }
  } catch (err) { toast(err.message, 7000); b.disabled = false; if (b.dataset.jy) b.textContent = '到剪映精修'; }
});
function jyDone(r) {
  const w = document.createElement('div'); w.className = 'askmask';
  w.innerHTML = `<div class="askbox" role="dialog" aria-modal="true" style="max-width:520px"><label>草稿已经放进剪映了</label>
    <ol class="jysteps"><li>打开<b>剪映专业版</b>（已经开着的，回到首页刷新一下草稿列表）</li><li>在首页草稿里找到 <b>${esc(r.name)}</b>，点开</li><li>画面、配音、背景音乐、字幕都分好轨道了，加特效、调花字、改字幕都行</li><li>改好点<b>导出</b>，<b>文件名不要改</b>，导出位置用剪映默认的或系统设置里填的那个文件夹</li><li>导出完一会儿，成片管理里这条会自动换成剪映版，排期和数据跟着走</li></ol>
    <div class="small muted">没自动换上的话，点这条视频下面的「手动导入剪映成片」，选剪映导出的文件。</div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn primary" data-a="1">知道了</button></div></div>`;
  document.body.appendChild(w); w.addEventListener('click', e => { if (e.target.closest('[data-a]') || e.target === w) w.remove(); });
}
$('#vAccount').onchange = renderVideos;
async function renderJySettings() {
  $('#setJyDraft').value = S.config.jyDraftDir || ''; $('#setJyExport').value = S.config.jyExportDir || '';
  try {
    const r = await api('GET', '/api/jianying/status');
    $('#setJyDraft').placeholder = r.defaults[0] || '';
    $('#jyStatus').innerHTML = r.draftRoot ? `<span class="flag g">找到了</span> 草稿会放进：${esc(r.draftRoot)}` : '<span class="flag a">没找到</span> 这台电脑上没找到剪映的草稿文件夹：先装好剪映专业版并打开一次；改过草稿位置的话把路径填在上面';
  } catch {}
}
$('#setJySave').onclick = async () => { try { await api('POST', '/api/config', { jyDraftDir: $('#setJyDraft').value, jyExportDir: $('#setJyExport').value }); toast('已保存'); await refresh(); renderJySettings(); } catch (err) { toast(err.message); } };
$('#setJyScan').onclick = async () => { try { const r = await api('POST', '/api/jianying/scan'); toast(r.n ? `收回了 ${r.n} 条剪映成片` : '没找到新的剪映成片（只找「剪映精修中」的那几条）'); if (r.n) refresh(); } catch (err) { toast(err.message); } };
$('#page-videos').addEventListener('click', async e => {
  const r = e.target.closest('[data-rv]'); if (r) { let note = ''; if (r.dataset.rv === 'returned') { note = (await askText('退回原因（可不填）：')) ?? ''; } await api('POST', '/api/review', { id: r.dataset.id, result: r.dataset.rv, note }); toast(r.dataset.rv === 'passed' ? '已通过' : '已退回'); return refresh(); }
  const d = e.target.closest('[data-deljob]'); if (d && confirm('删除这条成片？')) { await api('DELETE', '/api/jobs?id=' + d.dataset.deljob); refresh(); }
});

/* =========================================================
   文案库、产品、账号
   ========================================================= */
let LIB = [];
async function renderLibrary() {
  LIB = await api('GET', '/api/library');
  const q = $('#libSearch').value.trim(), list = LIB.filter(x => !q || x.text.includes(q));
  $('#libCount').textContent = `共 ${LIB.length} 条`;
  $('#libRows').innerHTML = list.map(x => `<tr><td style="max-width:560px">${esc(x.head)}<div class="small muted">${esc(x.text.slice(x.head.length, x.head.length + 110))}${x.text.length > x.head.length + 110 ? '…' : ''}</div></td>
    <td>${NATURES[x.nature]?.[0] || ''}</td><td>${x.kind === 'video' ? (x.output ? `<a href="/outputs/${encodeURIComponent(x.output)}" target="_blank">已出片</a>` : '出片中') : '手动存的'}</td>
    <td class="nw">${new Date(x.createdAt).toLocaleDateString('zh-CN')}</td>
    <td class="nw"><button class="btn tiny" data-touse="${x.id}">放进单条精做</button>${x.kind === 'saved' ? ` <button class="btn tiny" data-dellib="${x.id}">删除</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">还没有文案。出过片的文案，和在单条精做里「存进文案库」的，会出现在这里。</td></tr>';
}
$('#libSearch').oninput = renderLibrary;
$('#libRows').addEventListener('click', async e => {
  const u = e.target.closest('[data-touse]');
  if (u) { const x = LIB.find(l => l.id === u.dataset.touse); if (x.productId) $('#sProduct').value = x.productId; SD.versions = [{ title: '来自文案库', paragraphs: x.paragraphs }]; pickVersion(0); $('#sEdit').classList.remove('hide'); go('studio'); goStep(1); toast('已放进单条精做'); }
  const d = e.target.closest('[data-dellib]'); if (d && confirm('从文案库删除这条？')) { await api('DELETE', '/api/library?id=' + d.dataset.dellib); renderLibrary(); }
});
const PF = [['name', '产品全称', 1], ['short', '文案里的简称'], ['type', '类型'], ['animals', '适用动物（如：鸡、鸭）'], ['approval', '批准文号'], ['ingredient', '主要成分'], ['indication', '功能主治（按说明书）', 1], ['usage', '用法用量（按说明书原文）', 1], ['withdrawal', '休药期'], ['spec', '规格'], ['sellingPoints', '可以讲的卖点', 1], ['banned', '企业额外禁用的词（顿号分开）', 1]];
let editing = null;
function renderProducts() {
  $('#prodRows').innerHTML = S.products.map(p => `<tr><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.animals)} · ${esc(p.spec)}</div></td><td>${esc(p.approval)}</td><td>${esc(p.usage)}</td><td>${esc(p.withdrawal)}</td><td>${Object.entries(S.plats).map(([k, v]) => `<span class="flag ${!p.carts || p.carts[k] !== false ? 'g' : 'n'}">${v}</span>`).join(' ')}</td><td class="nw"><button class="btn tiny" data-edit="${p.id}">编辑</button> <button class="btn tiny" data-delp="${p.id}">删除</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">还没有产品。</td></tr>';
}
$('#prodRows').addEventListener('click', async e => { const ed = e.target.closest('[data-edit]'); if (ed) openProd(S.products.find(p => p.id === ed.dataset.edit)); const d = e.target.closest('[data-delp]'); if (d && confirm('删除这个产品？')) { await api('DELETE', '/api/products?id=' + d.dataset.delp); refresh(); } });
function openProd(p) {
  editing = p || {};
  $('#prodFormTitle').textContent = p ? '编辑产品' : '新增产品';
  $('#prodFields').innerHTML = `<div style="grid-column:1/-1"><div class="q">在哪些平台上架了（能挂小黄车）</div><div class="learn" style="margin:0">${Object.entries(S.plats).map(([k, v]) => `<label><input type="checkbox" data-cart="${k}" ${!editing.carts || editing.carts[k] !== false ? 'checked' : ''}>${v}</label>`).join('')}</div></div>` +
    PF.map(([k, n, wide]) => `<label class="field" style="margin:0;${wide ? 'grid-column:1/-1' : ''}"><span>${n}</span>${wide ? `<textarea id="pf_${k}" rows="2">${esc(editing[k])}</textarea>` : `<input type="text" id="pf_${k}" value="${esc(editing[k])}">`}</label>`).join('');
  $('#prodForm').classList.remove('hide'); $('#prodForm').scrollIntoView({ behavior: 'smooth' });
}
$('#btnNewProd').onclick = () => openProd(null);
$('#btnCancelProd').onclick = () => $('#prodForm').classList.add('hide');
$('#btnSaveProd').onclick = async () => {
  const body = { id: editing.id, carts: {} }; PF.forEach(([k]) => body[k] = $('#pf_' + k).value);
  $$('[data-cart]').forEach(c => body.carts[c.dataset.cart] = c.checked);
  if (!body.name.trim()) return toast('请填写产品名称'); if (!body.short.trim()) body.short = body.name;
  await api('POST', '/api/products', body); $('#prodForm').classList.add('hide'); toast('已保存'); refresh();
};
function renderAccounts() {
  $('#accRows').innerHTML = S.accounts.map(a => `<tr><td>${S.plats[a.plat]}</td><td>${esc(a.name)}</td><td class="muted">${esc(a.note || '')}</td><td>${S.jobs.filter(j => j.account === a.id && j.status === 'done').length} 条</td><td><button class="btn tiny" data-delacc="${a.id}">删除</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">还没有账号。</td></tr>';
}
$('#accRows').addEventListener('click', async e => { const d = e.target.closest('[data-delacc]'); if (d && confirm('删除这个账号？已出的片不受影响。')) { await api('DELETE', '/api/accounts?id=' + d.dataset.delacc); refresh(); } });
$('#btnAddAcc').onclick = async () => { try { await api('POST', '/api/accounts', { plat: $('#accPlat').value, name: $('#accName').value, note: $('#accNote').value }); $('#accName').value = ''; $('#accNote').value = ''; toast('已添加'); refresh(); } catch (e) { toast(e.message); } };

/* =========================================================
   素材库
   ========================================================= */
let cur = { cat: 'all', sub: '' }, sel = new Set();
function usageOf() {
  const u = {}, now = Date.now();
  for (const j of S.jobs) if (j.status !== 'failed') for (const s of j.segments || []) if (s.materialId) { const e = u[s.materialId] = u[s.materialId] || { n: 0, days: 99 }; e.n++; e.days = Math.min(e.days, (now - j.createdAt) / 86400000); }
  return u;
}
let USAGE = {};
function assetCard(m, { pick, info, selAttr = 'data-sel', checked } = {}) {
  checked = checked ?? sel.has(m.id);
  const u = USAGE[m.id] || { n: 0, days: 99 };
  const vid = m.type === 'video' ? `/media/${encodeURIComponent(m.file)}#t=${(m.clipStart || 0).toFixed(1)},${((m.clipStart || 0) + (m.duration || 0)).toFixed(1)}` : '';
  const cool = info ? info.coolDays !== null && info.coolDays !== undefined : u.days < 7;
  const ago = d => d < 1 ? '今天' : `${Math.round(d)} 天前`;
  const coolText = info ? (info.coolDays !== null && info.coolDays !== undefined ? `这个账号${ago(info.coolDays)}用过` : '') : (u.days < 7 ? `${ago(u.days)}用过` : '');
  return `<div class="mcard ${checked ? 'sel' : ''}" ${pick ? '' : `data-mopen="${m.id}"`}><div class="pic" ${vid ? `data-vid="${vid}"` : ''} style="background-image:url('${thumbUrl(m)}')">${pick ? '' : `<input type="checkbox" ${selAttr}="${m.id}" ${checked ? 'checked' : ''} aria-label="选择">`}${cool ? `<span class="cool" title="${esc(coolText)}">冷却中</span>` : ''}<span class="ori">${m.orient === 'h' ? '横屏' : '竖屏'}</span><span class="dur">${m.type === 'video' ? m.duration + ' 秒' : '图片'}</span></div>
    <div class="in"><div class="path">${catName(m.cat)}${m.sub ? ' / ' + esc(m.sub) : ''}${m.animal ? ' · ' + esc(m.animal) : ''}${m.productId ? ' · ' + esc(S.products.find(p => p.id === m.productId)?.short || '') : ''}</div>
      <div title="${esc(m.name)}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.name)}</div>
      <div>${esc(m.source || '')} · 用过 ${info ? info.used : u.n} 次</div>${(m.tags || []).length ? `<div>${m.tags.slice(0, 4).map(t => `<span class="tg">${esc(t)}</span>`).join('')}</div>` : ''}
      ${coolText ? `<div style="color:var(--amber)">${esc(coolText)}</div>` : ''}${info && !info.animalOk ? '<div style="color:var(--seal)">动物和产品不符</div>' : ''}
      ${pick ? `<button class="btn tiny primary" style="margin-top:6px" data-use="${m.id}">用这段</button>` : ''}</div></div>`;
}
// 素材库分两类：视频素材（混剪出片用）、图片（企业的真实照片，主要当首帧生成视频）
let LT = 'video';
const ofType = m => (m.type === 'image') === (LT === 'image');
const UNIT = () => LT === 'image' ? '张' : '段';
function renderAssets() {
  USAGE = usageOf();
  $$('#libType button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === LT));
  $('#libTypeHint').textContent = '';
  $('#btnUpload').textContent = LT === 'image' ? '上传图片' : '上传视频';
  const ok = S.materials.filter(m => m.status === 'ok' && ofType(m)), pend = S.materials.filter(m => m.status === 'pending' && ofType(m)), u = USAGE;
  const gap = S.gaps[0];
  $('#aKpis').innerHTML = LT === 'image' ? `<div class="kpi"><small>可用图片</small><b>${ok.length} 张</b><span class="small muted">已分好类，可以当首帧</span></div>
    <div class="kpi"><small>待整理</small><b style="color:${pend.length ? 'var(--amber)' : 'inherit'}">${pend.length} 张</b><span class="small muted">打好分类才会出现在选图里</span></div>
    <div class="kpi"><small>产品图</small><b>${ok.filter(m => m.cat === 'product').length} 张</b><span class="small muted">讲产品、用法的镜头默认用它当首帧</span></div>
    <div class="kpi"><small>当过首帧</small><b>${ok.filter(m => S.materials.some(x => x.fromImage === m.id)).length} 张</b><span class="small muted">生成过视频的图片</span></div>` : `<div class="kpi"><small>可用视频</small><b>${ok.length} 段</b><span class="small muted">已分好类、出片时会用到</span></div>
    <div class="kpi"><small>待整理</small><b style="color:${pend.length ? 'var(--amber)' : 'inherit'}">${pend.length} 段</b><span class="small muted">打好分类才会被用来出片</span></div>
    <div class="kpi"><small>最缺的</small><b>${gap ? esc(gap.sub || gap.catName) + (gap.animal ? ' · ' + gap.animal : '') : ok.length < 20 ? '什么都缺' : '暂时不缺'}</b><span class="small muted">${gap ? `近 14 天用了 ${gap.used} 次，只有 ${gap.have} 段` : ok.length < 20 ? `只有 ${ok.length} 段能用的视频，建议每个常用分类至少 5 段` : '按最近 14 天的使用情况算'}</span></div>
    <div class="kpi"><small>近 7 天用过</small><b>${ok.filter(m => (u[m.id]?.days ?? 99) < 7).length} 段</b><span class="small muted">同一账号会尽量避开</span></div>`;
  if (LT === 'image') $('#aKpis').innerHTML = $('#aKpis').innerHTML.split('<div class="kpi"><small>最缺的</small>')[0];
  const cnt = (c, s) => ok.filter(m => m.cat === c && (s === undefined || m.sub === s)).length;
  $('#tree').innerHTML = `<button data-c="all" aria-current="${cur.cat === 'all'}">全部 <span>${ok.length}</span></button><button data-c="pending" class="pend" aria-current="${cur.cat === 'pending'}">待整理 <span class="pend">${pend.length}</span></button><hr>` +
    S.cats.map(c => `<button data-c="${c.id}" aria-current="${cur.cat === c.id && !cur.sub}">${c.name} <span>${cnt(c.id)}</span></button>` + (cur.cat === c.id ? [...c.subs, ''].map(s => (s || cnt(c.id, '')) ? `<button class="sub" data-c="${c.id}" data-s="${s || '_none'}" aria-current="${cur.sub === (s || '_none')}">${s || '未分小类'} <span>${cnt(c.id, s)}</span></button>` : '').join('') : '')).join('') +
    (ok.some(m => !m.cat) ? `<button data-c="none" aria-current="${cur.cat === 'none'}">未分类 <span>${ok.filter(m => !m.cat).length}</span></button>` : '') +
    `<hr><button data-c="off" aria-current="${cur.cat === 'off'}">已停用 <span>${S.materials.filter(m => m.status === 'off' && ofType(m)).length}</span></button><button class="catmgr" data-catmgr>管理分类</button>`;
  if (cur.cat === 'pending') return renderPending();
  const fsz = $('#fShot').value, fa = $('#fAnimal').value, fp = $('#fProduct').value, fs = $('#fSource').value, fo = $('#fOri').value, q = $('#fSearch').value.trim(), sort = $('#fSort').value;
  const list = S.materials.filter(ofType).filter(m => cur.cat === 'off' ? m.status === 'off' : m.status === 'ok' && (cur.cat === 'all' || (cur.cat === 'none' ? !m.cat : m.cat === cur.cat)) && (!cur.sub || (cur.sub === '_none' ? !m.sub : m.sub === cur.sub)))
    .filter(m => (!fa || m.animal === fa) && (!fp || m.productId === fp) && (!fs || m.source === fs) && (!fo || m.orient === fo) && (!fsz || m.shotSize === fsz) && (!q || [m.name, m.desc, m.useNote, m.fileName, ...(m.tags || [])].some(t => (t || '').includes(q))))
    .sort((a, b) => sort === 'least' ? (u[a.id]?.n || 0) - (u[b.id]?.n || 0) : sort === 'most' ? (u[b.id]?.n || 0) - (u[a.id]?.n || 0) : b.createdAt - a.createdAt);
  const title = cur.cat === 'all' ? (LT === 'image' ? '全部图片' : '全部视频素材') : cur.cat === 'off' ? '已停用（不会被用来出片）' : cur.cat === 'none' ? '未分类' : catName(cur.cat) + (cur.sub ? ' / ' + (cur.sub === '_none' ? '未分小类' : cur.sub) : '');
  const prodOpt = '<option value="">不属于某个产品</option>' + S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join('');
  $('#libMain').innerHTML = `<div class="spread" style="margin-bottom:10px"><b>${title}</b><span class="small muted">${list.length} ${UNIT()}${LT === 'image' ? ' · 点图片可以看大图、改档案' : ' · 鼠标放在画面上可以预览'}</span></div>` +
    (list.length ? `<div class="mgrid">${list.map(m => assetCard(m)).join('')}</div>` : `<div class="empty">${S.materials.length ? (LT === 'image' ? '这里还没有图片。' : '这里还没有素材。') : (LT === 'image' ? '还没有图片。点右上角「上传图片」，传几张鸡舍、猪舍实拍照片和产品图。' : '素材库是空的。点右上角「上传视频」，先传几段企业实拍。')}</div>`) +
    (sel.size ? `<div class="bulk"><span>已选 ${sel.size} 段</span><select id="bkCat">${catOptions('', '')}</select><button class="btn" id="bkMove">改分类</button><select id="bkAnimal"><option value="">动物不限</option><option>鸡</option><option>鸭</option><option>猪</option></select><button class="btn" id="bkAni">改动物</button><input type="text" id="bkTag" placeholder="加标签"><button class="btn" id="bkAddTag">加</button>${cur.cat === 'off' ? '<button class="btn" id="bkOn">恢复可用</button>' : '<button class="btn" id="bkOff">停用</button>'}<button class="btn" id="bkDel">删除</button><span style="flex:1"></span><button class="btn" id="bkClear">取消选择</button></div>` : '');
  void prodOpt;
}
$('#libType').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (!b || b.dataset.v === LT) return; LT = b.dataset.v; cur = { cat: 'all', sub: '' }; sel.clear(); PSEL.clear?.(); renderAssets(); });
$('#tree').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cur = { cat: b.dataset.c, sub: b.dataset.s || '' }; sel.clear(); renderAssets(); });
['#fAnimal', '#fProduct', '#fSource', '#fOri', '#fSort', '#fShot'].forEach(s => $(s).onchange = renderAssets);
// 点素材卡片（不是勾选框）打开详情
$('#libMain').addEventListener('click', e => { if (e.target.closest('input,button,select,textarea,.bulk')) return; const c = e.target.closest('[data-mopen]'); if (c && cur.cat !== 'pending') openMaterial(c.dataset.mopen); }); $('#fSearch').oninput = renderAssets;
$('#libMain').addEventListener('change', e => { const c = e.target.closest('[data-sel]'); if (c) { c.checked ? sel.add(c.dataset.sel) : sel.delete(c.dataset.sel); renderAssets(); } });
$('#libMain').addEventListener('click', async e => {
  const ids = [...sel], t = e.target.closest('button'); if (!t) return;
  try {
    if (t.id === 'bkClear') { sel.clear(); return renderAssets(); }
    if (t.id === 'bkMove') { const [cat, sub] = $('#bkCat').value.split('|'); await api('POST', '/api/materials/bulk', { ids, cat, sub }); toast(`已把 ${ids.length} 段改到 ${catName(cat)}${sub ? ' / ' + sub : ''}`); }
    else if (t.id === 'bkAni') { await api('POST', '/api/materials/bulk', { ids, animal: $('#bkAnimal').value }); toast('已改'); }
    else if (t.id === 'bkAddTag') { const tags = $('#bkTag').value.split(/[、,，\s]+/).filter(Boolean); if (!tags.length) return; await api('POST', '/api/materials/bulk', { ids, addTags: tags }); toast('已加标签'); }
    else if (t.id === 'bkOff' || t.id === 'bkOn') { await api('POST', '/api/materials/bulk', { ids, status: t.id === 'bkOff' ? 'off' : 'ok' }); toast(t.id === 'bkOff' ? '已停用，不会再被用来出片' : '已恢复'); }
    else if (t.id === 'bkDel') { if (!confirm(`删除这 ${ids.length} 段素材？用过它们的成片不受影响。`)) return; for (const id of ids) await api('DELETE', '/api/materials?id=' + id); toast('已删除'); }
    else return;
    sel.clear(); refresh();
  } catch (err) { toast(err.message, 5000); }
});
// ---------- 素材档案：表单（待整理列表和详情抽屉共用；改了就存） ----------
const PF_SEL = [['shotSize', '景别'], ['camera', '运镜'], ['time', '时段光线'], ['season', '季节'], ['people', '人物'], ['quality', '画质']];
const chips = (k, all, on) => `<div class="chips" data-chips="${k}">${all.map(x => `<button type="button" data-chip="${esc(x)}" aria-pressed="${(on || []).includes(x)}">${esc(x)}</button>`).join('')}</div>`;
const optList = (all, v, blank = '未填') => `<option value="">${blank}</option>` + all.map(x => `<option ${x === v ? 'selected' : ''}>${esc(x)}</option>`).join('');
function aiBadge(m) {
  const a = m.ai || {};
  if (a.state === 'queued') return '<span class="flag n">排队等 AI 看画面</span>';
  if (a.state === 'running') return '<span class="flag a">AI 正在看画面…</span>';
  if (a.state === 'failed') return `<span class="flag r">AI 没填成功，可以手填或再试</span><div class="small" style="color:var(--seal,#b0413e);margin-top:4px;line-height:1.5">原因：${errHtml(a.error)}</div>`;
  if (a.state === 'done') return m.status === 'ok' ? '<span class="flag g">AI 填过 · 已确认</span>' : `<span class="flag a">AI 已填草稿${a.mock ? '（示例）' : ''}，请核对</span>`;
  return m.status === 'ok' ? '' : '<span class="flag n">还没填</span>';
}
function profileFields(m, wide) {
  const prodOpt = '<option value="">选是哪个产品</option>' + S.products.map(p => `<option value="${p.id}" ${p.id === m.productId ? 'selected' : ''}>${esc(p.short || p.name)}</option>`).join('');
  const P = S.profile;
  return `<div class="pf ${wide ? 'wide' : ''}">
    <label class="f2"><span>名称</span><input type="text" data-f="name" value="${esc(m.name)}" placeholder="动物·场景·动作·景别"></label>
    <label><span>分类</span><select data-f="cat"><option value="|">未分类</option>${catOptions(m.cat, m.sub)}</select></label>
    <label><span>动物 / 阶段</span><span class="pair"><select data-f="animal">${optList(['鸡', '鸭', '猪', '牛', '羊'], m.animal, '无')}</select><input type="text" data-f="stage" value="${esc(m.stage || '')}" placeholder="如 雏鸡"></span></label>
    ${m.cat === 'product' ? `<label><span>哪个产品</span><select data-f="productId">${prodOpt}</select></label>` : ''}
    <label class="full"><span>内容简介（画面里看得到什么）</span><textarea data-f="desc" rows="2">${esc(m.desc || '')}</textarea></label>
    <div class="full sels">${PF_SEL.map(([k, n]) => `<label><span>${n}</span><select data-f="${k}">${optList(P[k], m[k])}</select></label>`).join('')}</div>
    <div class="full"><span class="lb">可用方向：适合配哪类句子（可多选）</span>${chips('uses', S.roles.map(r => r.name), m.uses)}</div>
    <label class="f2"><span>适合讲什么</span><input type="text" data-f="useNote" value="${esc(m.useNote || '')}" placeholder="如 讲饮水管理、水温、水线清洁"></label>
    <label class="f2"><span>关键词（空格分开，搜索和配画面都会用）</span><input type="text" data-f="tags" value="${esc((m.tags || []).join(' '))}"></label>
    <div class="full"><span class="lb">风险（标了前四项的不会被自动配进成片）</span>${chips('risks', P.risks, m.risks)}</div>
    <label class="f2"><span>风险说明</span><input type="text" data-f="riskNote" value="${esc(m.riskNote || '')}"></label>
    <label><span>来源</span><select data-f="source">${optList(['企业实拍', '网上找的', 'AI 生成', '其他'], m.source, '未填')}</select></label>
    <label><span>授权说明</span><input type="text" data-f="license" value="${esc(m.license || '')}" placeholder="如 出镜人已签授权"></label>
  </div>`;
}
const fileInfo = m => [m.type === 'video' ? `${m.duration} 秒` : '图片', m.width ? `${m.width}×${m.height}` : '', m.fps ? `${m.fps} 帧` : '', m.size ? `${(m.size / 1048576).toFixed(1)} MB` : '', m.width && m.height && Math.abs(m.width - m.height) / Math.max(m.width, m.height) < 0.1 ? '方形' : m.orient === 'h' ? (m.type === 'video' ? '横屏（出片会裁成竖屏）' : '横图') : (m.type === 'video' ? '竖屏' : '竖图')].filter(Boolean).join(' · ');
const thumbBox = m => { const vid = m.type === 'video' ? `/media/${encodeURIComponent(m.file)}#t=${(m.clipStart || 0).toFixed(1)},${((m.clipStart || 0) + (m.duration || 0)).toFixed(1)}` : ''; return `<div class="mcard mini"><div class="pic" ${vid ? `data-vid="${vid}"` : ''} style="background-image:url('${thumbUrl(m)}')"></div></div>`; };
// 改一个字段就存一次
async function saveField(id, el) {
  const k = el.dataset.f; let v = el.value, fields = {};
  if (k === 'cat') { const [c, sb] = v.split('|'); fields = { cat: c, sub: sb }; } else fields[k] = v;
  try { const m = await api('POST', '/api/materials/update', { id, fields }); const i = S.materials.findIndex(x => x.id === id); if (i >= 0) S.materials[i] = m; return m; }
  catch (e) { toast(e.message, 4000); }
}
async function saveChips(id, box) { const k = box.dataset.chips; const v = [...box.querySelectorAll('[aria-pressed="true"]')].map(b => b.dataset.chip); const m = await api('POST', '/api/materials/update', { id, fields: { [k]: v } }); const i = S.materials.findIndex(x => x.id === id); if (i >= 0) S.materials[i] = m; return m; }
function bindProfile(root, redraw) {
  root.addEventListener('change', async e => { const el = e.target.closest('[data-f]'); const host = e.target.closest('[data-mid]'); if (!el || !host) return; const m = await saveField(host.dataset.mid, el); if (m && (el.dataset.f === 'cat')) redraw(m); });
  root.addEventListener('click', async e => { const c = e.target.closest('[data-chip]'); const host = e.target.closest('[data-mid]'); if (!c || !host) return; c.setAttribute('aria-pressed', c.getAttribute('aria-pressed') !== 'true'); await saveChips(host.dataset.mid, c.closest('[data-chips]')); });
}

// 待整理：刚传上来的素材。勾选一批点「AI 帮我填」，逐条核对改好，再放进素材库
let PSEL = new Set();
const prow = m => `<div class="prow ${PSEL.has(m.id) ? 'sel' : ''}" data-mid="${m.id}"><div class="pl"><label class="pchk"><input type="checkbox" data-psel="${m.id}" ${PSEL.has(m.id) ? 'checked' : ''}> 选</label>${thumbBox(m)}<div class="small muted">${fileInfo(m)}</div><div class="small muted" title="${esc(m.fileName || '')}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.fileName || '')}</div><div style="margin-top:4px">${aiBadge(m)}</div></div>${profileFields(m)}</div>`;
function renderPending() {
  const l = S.materials.filter(m => m.status === 'pending' && ofType(m));
  PSEL = new Set([...PSEL].filter(id => l.some(m => m.id === id)));
  const busy = l.filter(m => ['queued', 'running'].includes(m.ai?.state)).length;
  $('#libMain').innerHTML = `<div class="panel"><div class="spread"><div><h3>待整理的${LT === 'image' ? '图片' : '视频'}（${l.length}）</h3><p class="hint" style="margin:0">步骤：勾选 → 「AI 帮我填」写好档案草稿 → 逐条核对、直接改（改了自动保存）→ 「放进素材库」。整理好的才会被用来出片。</p></div>
      ${l.length ? `<button class="btn" id="pAll">${PSEL.size === l.length ? '全不选' : '全选'}</button>` : ''}</div>
    ${busy ? `<div class="banner" style="margin-top:10px">AI 正在看 ${busy} 段素材的画面，好了会自动填进来。可以先核对已经填好的。</div>` : ''}
    ${l.length ? `<div class="plist">${l.map(prow).join('')}</div>` : `<div class="empty">没有待整理的${LT === 'image' ? '图片' : '视频'}。点右上角「${LT === 'image' ? '上传图片' : '上传视频'}」，可以一次选很多个文件，也可以直接把文件拖到这里。</div>`}
    ${l.length ? `<div class="bulk" style="flex-wrap:wrap"><span id="pCount">已选 ${PSEL.size} ${UNIT()}</span>
      <button class="btn" id="pkAi">AI 帮我填</button>
      <span class="small" style="color:#c9d6cf">统一改：</span><select id="pkCat"><option value="">分类不变</option>${catOptions('', '')}</select>
      <select id="pkAnimal"><option value="">动物不变</option><option>鸡</option><option>鸭</option><option>猪</option></select>
      <select id="pkProd" class="hide"><option value="">选产品</option>${S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join('')}</select>
      <select id="pkSrc"><option value="">来源不变</option><option>企业实拍</option><option>网上找的</option><option>AI 生成</option><option>其他</option></select>
      <input type="text" id="pkTags" placeholder="加关键词">
      <button class="btn" id="pkGo" style="background:var(--pine);color:#fff;border-color:var(--pine)">放进素材库</button><button class="btn" id="pkDel">删除</button></div>` : ''}</div>`;
  if (busy) pollProfiles();
}
// AI 填写中：每 2 秒看一次，只替换状态变了的那几条，不打断正在改的
let pollT;
function pollProfiles() {
  clearTimeout(pollT);
  pollT = setTimeout(async () => {
    const st = await api('GET', '/api/state'); let still = 0;
    for (const m of st.materials) {
      const old = mat(m.id);
      if (['queued', 'running'].includes(m.ai?.state)) still++;
      if (old && JSON.stringify(old.ai) !== JSON.stringify(m.ai)) {
        Object.assign(old, m);
        const row = $(`#libMain .prow[data-mid="${m.id}"]`);
        if (row && !row.contains(document.activeElement)) row.outerHTML = prow(m);
        const dr = $(`#drawer [data-mid="${m.id}"]`); if (dr && !dr.contains(document.activeElement)) openMaterial(m.id);
      }
    }
    const b = $('#libMain .banner'); if (b && !still) b.remove(); else if (b) b.textContent = `AI 正在看 ${still} 段素材的画面，好了会自动填进来。可以先核对已经填好的。`;
    if (still) pollProfiles(); else { const bad = st.materials.filter(m => m.ai?.state === 'failed' && m.ai.at === undefined); if (bad.length) toast(`${bad.length} 段 AI 没填成功，原因写在每段素材下面`, 6000); refresh(); }
  }, 2000);
}
bindProfile($('#libMain'), m => { const row = $(`#libMain .prow[data-mid="${m.id}"]`); if (row) row.outerHTML = prow(m); });
$('#libMain').addEventListener('change', e => {
  const c = e.target.closest('[data-psel]'); if (c) { c.checked ? PSEL.add(c.dataset.psel) : PSEL.delete(c.dataset.psel); c.closest('.prow').classList.toggle('sel', c.checked); const sp = $('#pCount'); if (sp) sp.textContent = `已选 ${PSEL.size} ${UNIT()}`; const all = $('#pAll'); if (all) all.textContent = PSEL.size === S.materials.filter(m => m.status === 'pending' && ofType(m)).length ? '全不选' : '全选'; }
  if (e.target.id === 'pkCat') $('#pkProd').classList.toggle('hide', !e.target.value.startsWith('product|'));
});
$('#libMain').addEventListener('click', async e => {
  const t = e.target.closest('button'); if (!t) return;
  if (t.id === 'pAll') { const l = S.materials.filter(m => m.status === 'pending' && ofType(m)); PSEL = PSEL.size === l.length ? new Set() : new Set(l.map(m => m.id)); return renderPending(); }
  if (t.id === 'pkAi') {
    if (!PSEL.size) return toast('先勾选要 AI 填写的素材');
    try { const r = await api('POST', '/api/materials/profile', { ids: [...PSEL] }); toast(r.mock ? `系统还没配置好，${r.n} 段会按文件名填个示例，填 Key 后由 AI 看画面写` : `已交给 AI：${r.n} 段，每段十几秒`, 4000); await refresh(); } catch (err) { toast(err.message, 5000); }
  }
  if (t.id === 'pkGo') {
    if (!PSEL.size) return toast('先勾选要放进素材库的素材');
    const [cat, sub] = ($('#pkCat').value || '|').split('|');
    try {
      const r = await api('POST', '/api/materials/organize', { ids: [...PSEL], cat, sub, animal: $('#pkAnimal').value, productId: $('#pkProd').value, source: $('#pkSrc').value, tags: $('#pkTags').value.split(/[、,，\s]+/).filter(Boolean) });
      toast(`${r.n} 段已放进素材库${r.bad.length ? `；${r.bad.length} 段没放：${r.bad[0]}${r.bad.length > 1 ? ' 等' : ''}` : ''}`, r.bad.length ? 6000 : 3000); PSEL.clear(); refresh();
    } catch (err) { toast(err.message, 6000); }
  }
  if (t.id === 'pkDel') { if (!PSEL.size) return toast('先勾选要删除的素材'); if (!confirm(`删除这 ${PSEL.size} 段素材？`)) return; for (const id of PSEL) await api('DELETE', '/api/materials?id=' + id); PSEL.clear(); toast('已删除'); refresh(); }
});

// 素材详情：素材库里点一条素材，看大图、改全部档案、停用或删除
function openMaterial(id) {
  const m = mat(id); if (!m) return;
  const u = usageOf()[m.id] || { n: 0, days: 99 };
  $('#drawer').innerHTML = `<div class="dh"><div class="spread"><b>素材详情</b><button class="btn tiny" id="dClose">关闭</button></div></div>
    <div class="db" data-mid="${m.id}"><div class="mdetail"><div>${m.type === 'video' ? `<video src="/media/${encodeURIComponent(m.file)}" controls muted playsinline></video>` : `<img src="/media/${encodeURIComponent(m.file)}" alt="">`}
      <div class="small muted" style="margin-top:8px">${fileInfo(m)}</div><div class="small muted">原文件：${esc(m.fileName || m.name)}</div><div class="small muted">用过 ${u.n} 次${u.days < 99 ? `，最近一次 ${u.days < 1 ? '今天' : Math.round(u.days) + ' 天前'}` : ''}</div>
      <div style="margin:8px 0">${aiBadge(m)}</div>
      <div class="row" style="flex-wrap:wrap"><button class="btn tiny" data-mact="ai">AI 重新看一遍</button>${m.status === 'off' ? '<button class="btn tiny" data-mact="on">恢复可用</button>' : '<button class="btn tiny" data-mact="off">停用</button>'}<button class="btn tiny" data-mact="del">删除</button></div>
      <p class="small muted">AI 重新看时，只会补上空着的字段，你改过的不会被覆盖。</p></div>
      ${profileFields(m, true)}</div></div>`;
  $('#drawer').classList.add('on'); $('#dBg').classList.add('on');
  $('#drawer').onclick = async e => {
    if (e.target.closest('#dClose')) { closeDrawer(); return renderAssets(); }
    const b = e.target.closest('[data-mact]'); if (!b) return;
    try {
      if (b.dataset.mact === 'ai') { await api('POST', '/api/materials/profile', { ids: [m.id] }); toast('已交给 AI'); await refresh(); openMaterial(m.id); pollProfiles(); }
      if (b.dataset.mact === 'off' || b.dataset.mact === 'on') { await api('POST', '/api/materials/bulk', { ids: [m.id], status: b.dataset.mact === 'off' ? 'off' : 'ok' }); toast(b.dataset.mact === 'off' ? '已停用，不会再被用来出片' : '已恢复'); closeDrawer(); refresh(); }
      if (b.dataset.mact === 'del') { if (!confirm('删除这段素材？用过它的成片不受影响。')) return; await api('DELETE', '/api/materials?id=' + m.id); closeDrawer(); toast('已删除'); refresh(); }
    } catch (err) { toast(err.message, 5000); }
  };
}
bindProfile($('#drawer'), m => openMaterial(m.id));

// 上传：直接选很多个文件（或拖进来），先传上来，再整理
$('#btnUpload').onclick = () => { $('#fileInput').accept = LT === 'image' ? 'image/*' : 'video/*'; $('#fileInput').click(); };
$('#fileInput').onchange = e => { const files = [...e.target.files]; e.target.value = ''; uploadMany(files); };
['dragover', 'drop'].forEach(ev => $('#page-assets').addEventListener(ev, e => { e.preventDefault(); if (ev === 'drop') uploadMany([...e.dataTransfer.files].filter(f => /^(video|image)\//.test(f.type))); }));
async function uploadMany(files) {
  if (!files.length) return;
  LT = files.filter(f => f.type.startsWith('image/')).length > files.length / 2 ? 'image' : 'video';
  cur = { cat: 'pending', sub: '' }; renderAssets();
  const bar = document.createElement('div'); bar.className = 'banner'; bar.style.marginBottom = '12px'; $('#libMain').prepend(bar);
  let ok = 0; const ids = [];
  for (const [i, f] of files.entries()) {
    bar.textContent = `正在上传 ${i + 1}/${files.length}：${f.name}（可以先去做别的，别关这个页面）`;
    try { const r = await fetch('/api/materials?' + new URLSearchParams({ name: f.name }), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); ok++; ids.push(j.id); } catch (err) { toast(`${f.name}：${err.message}`, 5000); }
  }
  PSEL = new Set(ids);
  toast(`上传完成 ${ok}/${files.length}${files.some(f => f.type.startsWith('image/')) && files.some(f => f.type.startsWith('video/')) ? '（视频和图片分别在两个标签里）' : ''}，已帮你勾选好，点下面的「AI 帮我填」写档案`, 5000); await refresh(); go('assets');
}

/* =========================================================
   设置
   ========================================================= */
function renderSettings() {
  renderJySettings();
  const c = S.config;
  $('#setKey').placeholder = c.hasKey ? c.apiKey : '粘贴密钥'; $('#setKey').value = '';
  // 模型与备用：只显示功能名和「标准版 / 新版·均衡」这样的名字
  $('#setSlots').innerHTML = Object.entries(c.slots || {}).map(([k, sl]) => {
    const opt = cur => sl.options.map(o => `<option value="${esc(o.id)}" ${o.id === cur ? 'selected' : ''}>${esc(o.name)}</option>`).join('');
    return `<tr><td>${esc(sl.label)}</td><td><select data-slot="${k}" data-part="main">${opt(sl.main)}</select></td><td><select data-slot="${k}" data-part="backup">${opt(sl.backup)}</select></td><td class="small">${sl.usingBackup ? '<span class="flag a">主用调不通，正在用备用</span>' : '<span class="flag g">正常</span>'}</td></tr>`;
  }).join('');
  const sysV = g => S.voices.filter(v => v.kind === 'system' && !v.hidden && !v.id.startsWith('qwen3:') && v.gender === g);
  $('#setVbM').innerHTML = sysV('男').map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join(''); $('#setVbM').value = c.voiceBackup?.male || '';
  $('#setVbF').innerHTML = sysV('女').map(v => `<option value="${v.id}">${esc(v.name)}</option>`).join(''); $('#setVbF').value = c.voiceBackup?.female || '';
  $('#vbState').textContent = c.voiceBackup?.on ? '有一部分系统音色已经调不通，配音正在自动用上面选的替补音色。' : '';
  $('#setFont').value = c.font; $('#setFontsDir').value = c.fontsDir || ''; $('#setFfmpeg').value = c.ffmpeg; $('#setFfprobe').value = c.ffprobe;
  $('#setAutodl').value = ''; $('#setAutodl').placeholder = c.hasAutodl ? c.autodlToken : '粘贴令牌';
  $('#setH3Res').value = c.h3Resolution || '768'; $('#setPH3').value = c.prices.h3PerSec;
  $('#setFrameModel').value = c.frameModel || 'MiniMax-H3-Image'; $('#setPFrame').value = c.prices.frame;
  $('#setLipRows').innerHTML = Object.entries(c.lipEngines || {}).map(([k, e]) => `<tr><td><input type="radio" name="setLip" value="${k}" ${k === c.lipEngine ? 'checked' : ''} aria-label="设为默认"></td><td><b>${esc(e.short)}</b></td><td><input type="number" step="0.001" min="0" data-lipprice="${k}" value="${e.price}" style="width:90px"></td></tr>`).join('');
  $('#setMinimax').value = ''; $('#setMinimax').placeholder = c.hasMinimax ? c.minimaxKey : '粘贴密钥';
  $('#fbCount').textContent = S.feedbackCount ? `员工一共提了 ${S.feedbackCount} 条` : '还没有反馈';
  $('#aiSpend').textContent = `本月 AI 场景花费（估算）：¥${(S.aiSpend || 0).toFixed(2)}`;
}
async function saveCfg() {
  const slots = {}; $$('[data-slot]').forEach(x => { (slots[x.dataset.slot] ||= {})[x.dataset.part] = x.value; });
  slots.voiceMale = $('#setVbM').value; slots.voiceFemale = $('#setVbF').value;
  await api('POST', '/api/config', { apiKey: $('#setKey').value, voice: $('#setVoice').value, slots, frameModel: $('#setFrameModel').value, minimaxKey: $('#setMinimax').value, prices: { frame: $('#setPFrame').value, h3PerSec: $('#setPH3').value }, lipEngine: $('[name=setLip]:checked')?.value, lipPrices: Object.fromEntries($$('[data-lipprice]').map(i => [i.dataset.lipprice, i.value])), autodlToken: $('#setAutodl').value, h3Resolution: $('#setH3Res').value, font: $('#setFont').value, fontsDir: $('#setFontsDir').value, ffmpeg: $('#setFfmpeg').value, ffprobe: $('#setFfprobe').value });
  toast('已保存'); await refresh();
}
$$('[data-savecfg]').forEach(b => b.onclick = saveCfg);
$('#btnClearKey').onclick = async () => { if (!confirm('清除 AI 服务密钥？')) return; await api('POST', '/api/config', { clearKey: true }); refresh(); };
$('#btnClearMinimax').onclick = async () => { if (!confirm('清除画图服务密钥？')) return; await api('POST', '/api/config', { clearMinimax: true }); refresh(); };
$('#btnClearAutodl').onclick = async () => { if (!confirm('清除视频服务令牌？')) return; await api('POST', '/api/config', { clearAutodl: true }); refresh(); };
$('#btnTestText').onclick = async () => { $('#testOut').textContent = '测试中…'; try { if ($('#setKey').value) await saveCfg(); const r = await api('POST', '/api/test/text'); $('#testOut').textContent = '文案正常，AI 回复：' + r.reply; } catch (e) { $('#testOut').textContent = e.message; } };
$('#btnTestTts').onclick = async () => { $('#testOut').textContent = '生成试听中…'; try { if ($('#setKey').value) await saveCfg(); const r = await api('POST', '/api/test/tts', { text: '养鸡的朋友注意了，这几天降温，有三件事今天就要做。', voice: $('#setVoice').value }); const a = $('#ttsAudio'); a.src = r.url; a.classList.remove('hide'); a.play(); $('#testOut').textContent = '配音正常'; } catch (e) { $('#testOut').textContent = e.message; } };
$('#btnTestFf').onclick = async () => { $('#ffOut').textContent = '测试中…'; try { await saveCfg(); const r = await api('POST', '/api/test/ffmpeg'); $('#ffOut').textContent = `${r.version}　字幕功能：${r.subtitles ? '有' : '没有'}　看下面的图，中文能正常显示就没问题：`; $('#ffImg').src = r.image; $('#ffImg').classList.remove('hide'); } catch (e) { $('#ffOut').textContent = e.message; } };

go('batch');
refresh().catch(e => { if (e.message !== '版本不一致') toast('连接不上后台：' + e.message, 8000); });

/* =========================================================
   AI 场景：素材库没有合适画面时，先出首帧，确认后生成视频
   ========================================================= */
const SCENE_WAIT = {}; // sceneId → 完成后要做的事（关掉面板也会继续等）
let sceneTimer = null;
function watchScenes() {
  clearTimeout(sceneTimer);
  const ids = Object.keys(SCENE_WAIT); if (!ids.length) return;
  sceneTimer = setTimeout(async () => {
    try {
      const list = await api('GET', '/api/scenes?ids=' + ids.join(','));
      let changed = false;
      for (const sc of list) {
        const w = SCENE_WAIT[sc.id]; if (!w) continue;
        if (sc.status === 'done' || sc.status === 'failed') { delete SCENE_WAIT[sc.id]; changed = true; if (sc.status === 'done') { await refresh(); w(sc.materialId); toast('AI 场景生成好了，已放进素材库并换到对应的句子'); } else toast('AI 场景生成失败：' + sc.error, 6000); }
      }
      if (SC.open) { SC.scenes = Object.fromEntries((await api('GET', '/api/scenes?ids=' + SC.gaps.map(g => g.sceneId).filter(Boolean).join(','))).map(s => [s.id, s])); drawScenes(); }
      void changed;
    } catch {}
    watchScenes();
  }, 5000);
}
const SC = { open: false, gaps: [], scenes: {} };
// 用同一张素材图做首帧、分类也一样的几段，只生成一段视频大家共用，不重复花钱
function regroup() {
  const lead = {};
  for (const g of SC.gaps) {
    g.shareWith = null;
    if (g.skip || g.alone || g.from !== 'image' || !g.fromMaterialId || g.sceneId) continue;
    const key = `${g.cat}|${g.sub}|${g.fromMaterialId}`;
    if (lead[key] !== undefined) g.shareWith = lead[key]; else lead[key] = g.i;
  }
}
const isFollower = g => g.shareWith !== null && g.shareWith !== undefined;
const estSecs = t => Math.min(10, Math.max(3, Math.ceil(String(t).replace(/\s/g, '').length / 4.5) + 1));
// gaps: [{ seg, productId, onDone(materialId) }]
// 缺画面时怎么生成：① 直接生成视频（默认）② 真实图片当首帧（讲产品、用法默认）③ AI 画首帧（兜底）
const GEN_WAYS = { t2v: '① 直接生成视频（推荐，便宜）', image: '② 用真实图片当首帧（最真实）', frame: '③ AI 画首帧（兜底，贵、偏艺术感）' };
// 可以当首帧的：素材库里的图片（已整理和待整理的都行），以及这个产品的实拍视频
const frameSources = g => S.materials.filter(m => m.status !== 'off' && m.status !== 'split' && (m.type === 'image' ? (m.cat === 'product' ? m.productId === g.productId : true) : m.status === 'ok' && m.cat === 'product' && m.productId === g.productId))
  .sort((a, b) => (b.cat === 'product') - (a.cat === 'product') || (b.status === 'ok') - (a.status === 'ok'));
async function openScenes(gaps) {
  SC.open = true; SC.scenes = {};
  SC.gaps = gaps.map((g, i) => {
    const p = S.products.find(x => x.id === g.productId), ani = (p?.animals || '').match(/鸡|鸭|猪/)?.[0] || '';
    const cat = g.seg.needProduct ? 'product' : g.seg.want?.cat || 'farm';
    const x = { ...g, i, cat, sub: g.seg.want?.sub || '', animal: cat === 'product' ? '' : ani, prompt: '', motion: '', duration: estSecs(g.seg.text), state: 'describing', sceneId: null, skip: false };
    const src = frameSources(x).filter(m => cat !== 'product' || m.cat === 'product');
    x.from = cat === 'product' && src.length ? 'image' : 't2v';
    x.fromMaterialId = x.from === 'image' ? src[0].id : '';
    return x;
  });
  regroup();
  $('#drawer').classList.add('on'); $('#dBg').classList.add('on'); drawScenes();
  await Promise.all(SC.gaps.map(async g => {
    try { const d = await api('POST', '/api/scene/describe', { segment: g.seg, productId: g.productId, cat: g.cat, sub: g.sub, animal: g.animal }); g.prompt = d.prompt; g.motion = d.motion; } catch (e) { g.prompt = g.seg.visual || ''; g.motion = '固定机位，主体有自然的小动作'; }
    g.state = 'ready'; drawScenes();
  }));
}
function drawScenes() {
  if (!SC.open) return;
  const pr = S.config.prices || { frame: 0.2, h3PerSec: 0.04 }, mock = !S.config.hasKey && !S.config.hasAutodl && !S.config.hasMinimax;
  const live = SC.gaps.filter(g => !g.skip && !isFollower(g)), sc = g => g.sceneId ? SC.scenes[g.sceneId] : null;
  const notStarted = g => !sc(g) || (sc(g).status === 'failed' && !sc(g).frame);
  const todo = live.filter(g => g.state !== 'describing' && notStarted(g));
  const ready = live.filter(g => sc(g)?.status === 'frame' && g.from === 'frame');
  const est = todo.reduce((a, g) => a + (g.from === 'frame' ? pr.frame : g.duration * pr.h3PerSec), 0), secs = ready.reduce((a, g) => a + g.duration, 0);
  const card = g => {
    if (isFollower(g)) return `<div class="gen-item" style="display:flex;justify-content:space-between;gap:12px;align-items:center"><div><span class="role">${esc(g.seg.role)}</span>${esc(g.seg.text)}<div class="small muted">和第 ${g.shareWith + 1} 段用同一张图、同一类画面，共用那段视频，不重复生成</div></div><button class="btn tiny" data-alone="${g.i}">单独生成</button></div>`;
    const s = sc(g), st = s?.status, src = frameSources(g), pick = S.materials.find(m => m.id === g.fromMaterialId);
    const left = st === 'done' && s.materialId ? `<video src="/media/${encodeURIComponent(S.materials.find(m => m.id === s.materialId)?.file || '')}" controls muted playsinline style="width:100%;border-radius:6px"></video>`
      : s?.frame ? `<img src="/media/${encodeURIComponent(s.frame)}?${s.frame}" alt="首帧" style="width:100%;border-radius:6px;display:block">`
      : g.from === 'image' && pick ? `<img src="${thumbUrl(pick)}" alt="首帧" style="width:100%;border-radius:6px;display:block;aspect-ratio:9/16;object-fit:cover">`
      : `<div class="sth" style="width:100%;height:auto;aspect-ratio:9/16">${g.state === 'describing' ? 'AI 正在写画面描述…' : st === 'framing' ? '正在准备首帧…' : st === 'video' ? '视频生成中…' : g.from === 't2v' ? '直接生成，不用首帧' : '还没有首帧'}</div>`;
    const followers = SC.gaps.filter(x => x.shareWith === g.i).length;
    const badge = `<span class="flag n">第 ${g.i + 1} 段${followers ? ` · 还有 ${followers} 句共用` : ''}</span>` + (g.skip ? '<span class="flag n">不要了</span>' : st === 'video' ? `<span class="flag a">视频生成中，已等 ${Math.round((Date.now() - s.submittedAt) / 60000)} 分钟（一般几分钟）</span>` : st === 'done' ? '<span class="flag g">已生成，进了素材库</span>' : st === 'failed' ? `<span class="flag r">失败：${esc(s.error)}</span>` : st === 'frame' ? '<span class="flag g">AI 首帧画好了，满意就生成视频</span>' : '');
    const locked = st === 'video' || st === 'done' || st === 'framing';
    const dis = locked ? 'disabled' : '';
    return `<div class="gen-item" style="display:grid;grid-template-columns:150px 1fr;gap:14px;${g.skip ? 'opacity:.5' : ''}"><div>${left}</div><div>
      <div class="meta"><span class="role">${esc(g.seg.role)}</span>${badge}</div><div style="font-size:14px;margin-bottom:8px">${esc(g.seg.text)}</div>
      ${g.seg.weak ? `<div class="small muted" style="margin-bottom:6px">为什么要补：${esc(g.seg.weak)}</div>` : ''}
      <div class="ways">${Object.entries(GEN_WAYS).map(([k, n]) => `<label><input type="radio" name="way${g.i}" data-g="${g.i}" data-k="from" value="${k}" ${g.from === k ? 'checked' : ''} ${dis}> ${n}</label>`).join('')}</div>
      <div class="grid2f" style="gap:8px;margin-top:8px">
        <select data-g="${g.i}" data-k="cat" ${dis}>${catOptions(g.cat, g.sub)}</select>
        <select data-g="${g.i}" data-k="animal" ${dis}><option value="">动物：不限</option>${['鸡', '鸭', '猪'].map(a => `<option ${a === g.animal ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <select data-g="${g.i}" data-k="duration" ${dis}>${[3, 5, 8, 10].map(d => `<option value="${d}" ${d === g.duration ? 'selected' : ''}>视频 ${d} 秒</option>`).join('')}</select>
      </div>
      ${g.from === 'image' ? `<div class="row" style="margin-top:8px"><select data-g="${g.i}" data-k="fromMaterialId" style="flex:1" ${dis}>${src.map(m => `<option value="${m.id}" ${m.id === g.fromMaterialId ? 'selected' : ''}>${m.type === 'image' ? '图片' : '视频截图'} · ${esc(catName(m.cat) || '未分类')} · ${esc(m.name)}${m.status === 'pending' ? '（待整理）' : ''}</option>`).join('') || '<option value="">素材库里还没有能用的图片</option>'}</select><button class="btn tiny" data-upimg="${g.i}" ${dis}>上传一张</button></div>
        ${g.cat === 'product' && !src.some(m => m.cat === 'product') ? '<div class="small" style="color:var(--amber);margin-top:4px">这个产品还没有产品图。上传一张真实的产品照片，生成的包装才不会走样。</div>' : ''}`
        : `<label class="field" style="margin:8px 0 0"><span>${g.from === 't2v' ? '画面描述（给 AI 生成视频，可以改）' : '画面描述（给 AI 画首帧，可以改）'}</span><textarea class="plain" rows="3" data-g="${g.i}" data-k="prompt" ${dis}>${esc(g.prompt)}</textarea></label>`}
      <label class="field" style="margin:8px 0 0"><span>镜头怎么动</span><input type="text" data-g="${g.i}" data-k="motion" value="${esc(g.motion)}" ${dis}></label>
      <div class="row" style="margin-top:8px">${locked ? '' : g.from === 'frame' ? `<button class="btn tiny" data-frame="${g.i}" ${g.state === 'describing' || g.skip ? 'disabled' : ''}>${s?.frame ? '重画首帧' : '画首帧'}</button>${st === 'frame' && !g.skip ? `<button class="btn tiny primary" data-go="${g.i}">满意，生成视频</button>` : ''}` : `<button class="btn tiny primary" data-start="${g.i}" ${g.state === 'describing' || g.skip ? 'disabled' : ''}>${st === 'failed' ? '重新生成' : '生成视频'}</button>`}${locked ? '' : `<button class="btn tiny" data-skip="${g.i}">${g.skip ? '还是要' : '不要这段'}</button>`}</div>
    </div></div>`;
  };
  $('#drawer').innerHTML = `<div class="dh"><div class="spread"><b>AI 补画面（${live.length} 段）</b><button class="btn tiny" id="scClose">关闭（生成中的会继续）</button></div>
        <div class="row" style="margin-top:10px"><button class="btn primary" id="scAllStart" ${todo.length ? '' : 'disabled'}>全部开始（${todo.length} 段）</button>
    ${ready.length ? `<button class="btn" id="scAllGo">AI 首帧都看过了，生成 ${ready.length} 段视频（${secs} 秒）</button>` : ''}</div>
    <div class="small muted" style="margin-top:6px">「全部开始」：①②直接出视频；③先画首帧给你看，看过再点生成视频。</div></div>
    <div class="db">${SC.gaps.map(card).join('')}
    <input type="file" id="scImgFile" accept="image/*" class="hide"></div>`;
}
$('#drawer').addEventListener('input', e => { const t = e.target.closest('[data-g]'); if (t && SC.open && (t.dataset.k === 'prompt' || t.dataset.k === 'motion')) SC.gaps[+t.dataset.g][t.dataset.k] = t.value; });
$('#drawer').addEventListener('change', async e => {
  if (e.target.id === 'scImgFile' && SC.open) {
    const f = e.target.files[0], g = SC.gaps[+e.target.dataset.g]; e.target.value = ''; if (!f || !g) return;
    try {
      // 上传的照片存进素材库「图片 · 待整理」，以后也能用
      const r = await fetch('/api/materials?' + new URLSearchParams({ name: f.name }), { method: 'PUT', body: f }); const m = await r.json(); if (!r.ok) throw new Error(m.error);
      if (g.cat === 'product') await api('POST', '/api/materials/update', { id: m.id, fields: { cat: 'product', sub: '外观包装', productId: g.productId } }).catch(() => {});
      await refresh(); g.from = 'image'; g.fromMaterialId = m.id; regroup(); drawScenes(); toast('照片已上传，也存进了素材库的「图片 · 待整理」');
    } catch (err) { toast(err.message, 5000); }
    return;
  }
  const t = e.target.closest('[data-g]'); if (!t || !SC.open) return;
  const g = SC.gaps[+t.dataset.g], k = t.dataset.k;
  if (k === 'cat') { [g.cat, g.sub] = t.value.split('|'); }
  else if (k === 'duration') g.duration = +t.value;
  else if (k === 'from') { g.from = t.value; if (g.from === 'image' && !g.fromMaterialId) g.fromMaterialId = frameSources(g)[0]?.id || ''; }
  else g[k] = t.value;
  if (['cat', 'fromMaterialId', 'from'].includes(k)) { regroup(); drawScenes(); }
});
const sceneBody = g => ({ id: g.sceneId, segment: g.seg, productId: g.productId, cat: g.cat, sub: g.sub, animal: g.animal, prompt: g.prompt, motion: g.motion, duration: g.duration });
function waitFor(g, s) { SC.scenes[s.id] = s; g.sceneId = s.id; const all = [g, ...SC.gaps.filter(x => x.shareWith === g.i && !x.skip)]; SCENE_WAIT[s.id] = mid => all.forEach(x => x.onDone(mid)); watchScenes(); drawScenes(); }
async function makeFrame(g) {
  const body = sceneBody(g);
  if (g.from === 'image') { if (!g.fromMaterialId) throw new Error('先选一张图片，或者上传一张'); body.fromMaterialId = g.fromMaterialId; }
  SC.scenes[g.sceneId || '_tmp'] = { ...(SC.scenes[g.sceneId] || {}), status: 'framing', frame: null }; drawScenes();
  const s = await api('POST', '/api/scene/frame', body); g.sceneId = s.id; SC.scenes[s.id] = s; drawScenes();
  if (s.status === 'failed') throw new Error((g.from === 'frame' ? 'AI 首帧没画成：' : '首帧没准备好：') + s.error);
  return s;
}
async function goVideo(g) { waitFor(g, await api('POST', '/api/scene/go', { id: g.sceneId, duration: g.duration, motion: g.motion })); }
// 开始一段：①直接出视频；②图片当首帧后直接出视频；③只画首帧，等人看
async function startGap(g) {
  if (g.from === 't2v') { if (!g.prompt.trim()) throw new Error('画面描述是空的'); const s = await api('POST', '/api/scene/t2v', sceneBody(g)); if (s.status === 'failed') { SC.scenes[s.id] = s; g.sceneId = s.id; drawScenes(); throw new Error(s.error); } return waitFor(g, s); }
  await makeFrame(g);
  if (g.from === 'image') await goVideo(g);
}
$('#drawer').addEventListener('click', async e => {
  if (!SC.open) return;
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 'scClose') { SC.open = false; closeDrawer(); return; }
    if (b.dataset.skip !== undefined) { const g = SC.gaps[+b.dataset.skip]; g.skip = !g.skip; regroup(); return drawScenes(); }
    if (b.dataset.alone !== undefined) { SC.gaps[+b.dataset.alone].alone = true; regroup(); return drawScenes(); }
    if (b.dataset.upimg !== undefined) { const fi = $('#scImgFile'); fi.dataset.g = b.dataset.upimg; return fi.click(); }
    if (b.dataset.start !== undefined) { b.disabled = true; return await startGap(SC.gaps[+b.dataset.start]); }
    if (b.dataset.frame !== undefined) { b.disabled = true; return await makeFrame(SC.gaps[+b.dataset.frame]); }
    if (b.dataset.go !== undefined) { b.disabled = true; return await goVideo(SC.gaps[+b.dataset.go]); }
    if (b.id === 'scAllStart') {
      b.disabled = true;
      const todo = SC.gaps.filter(g => !g.skip && !isFollower(g) && g.state !== 'describing' && (!g.sceneId || (SC.scenes[g.sceneId]?.status === 'failed' && !SC.scenes[g.sceneId]?.frame)));
      const errs = [];
      for (let k = 0; k < todo.length; k += 3) await Promise.all(todo.slice(k, k + 3).map(g => startGap(g).catch(err => errs.push(`第 ${g.i + 1} 段：${err.message}`))));
      drawScenes();
      return toast(errs.length ? errs[0] + (errs.length > 1 ? ` 等 ${errs.length} 段没成功` : '') : '已开始。①②生成好会自动换上；③的首帧画好了请看一眼再生成视频', 6000);
    }
    if (b.id === 'scAllGo') { b.disabled = true; for (const g of SC.gaps.filter(g => !g.skip && !isFollower(g) && g.from === 'frame' && SC.scenes[g.sceneId]?.status === 'frame')) await goVideo(g); toast('已提交，生成好会自动换上。可以关掉这个面板，接着做别的'); }
  } catch (err) { toast(err.message, 6000); drawScenes(); }
});


/* =========================================================
   数据建议喂回批量生产
   ========================================================= */
let BPREF = null;
function renderPref() {
  const el = $('#bPref'); if (!el) return;
  if (!BPREF) { el.innerHTML = ''; return; }
  const parts = [BPREF.hook && `用<b>${esc(BPREF.hook)}</b>式开头`, BPREF.avatar && `数字人<b>${AVATAR[BPREF.avatar]}</b>`, BPREF.voice && `配音用<b>${esc(voiceById(BPREF.voice)?.name || '')}</b>`].filter(Boolean);
  el.innerHTML = `<div class="banner" style="display:flex;justify-content:space-between;gap:12px;align-items:center"><span>按数据复盘的建议：这一批约 6 成${parts.join('、')}，4 成继续换着试，方便下一轮对照。${BPREF.hook && CB.mode !== 'ai' ? '（开头方式只在「AI 按产品资料写」时生效）' : ''}</span><button class="btn tiny" id="bPrefOff">不按建议</button></div>`;
}
document.addEventListener('click', e => { if (e.target.closest('#bPrefOff')) { BPREF = null; renderPref(); } });

/* =========================================================
   成片：登记发布、手动填数据
   ========================================================= */
const MFIELDS = [['plays', '播放量'], ['finish', '完播率 %'], ['likes', '点赞'], ['comments', '评论'], ['shares', '分享'], ['follows', '涨粉'], ['leads', '私信/线索'], ['clicks', '商品点击'], ['orders', '成交订单']];
let VOPEN = { id: null, kind: null };
const mmss = s => s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`;
// 对口型这一步的账：方式、数字人秒数、等了多久、花了多少
function lipLine(j) {
  const L = j.lipStats; if (!L) return '';
  const names = L.engines.map(k => S.config.lipEngines?.[k]?.short || k).join(' + ');
  const parts = [`数字人 ${L.secs} 秒`];
  if (L.waitSec) parts.push(`等了 ${mmss(L.waitSec)}${L.pieces > 1 ? `（${L.pieces} 段）` : ''}`);
  if (L.cached === L.pieces) parts.push('用的之前生成过的，没花钱');
  else if (!L.mock) parts.push(`约 ${L.cost.toFixed(2)} 元`);
  return `<div class="small muted">对口型：${esc(names)} · ${parts.join(' · ')}</div>`;
}
function videoExtra(j) {
  const pub = j.publish ? `<div class="small" style="color:var(--pine)">已发布 ${new Date(j.publish.at).toLocaleDateString('zh-CN')}${j.publish.link || j.publish.itemId ? ' · 已登记链接' : ''}</div>`
    : j.schedule ? `<div class="small" style="color:${j.schedule.at <= Date.now() ? 'var(--seal)' : 'var(--muted)'}">${j.schedule.at <= Date.now() ? '到点该发了' : '排在 ' + dayLabel(j.schedule.at) + ' ' + new Date(j.schedule.at).toTimeString().slice(0, 5)} · ${esc(accName(j.schedule.account || j.account))}</div>` : '';
  const tp = j.topicId && (S.topics || []).find(t => t.id === j.topicId);
  const topicLine = tp ? `<div class="small muted">选题：${esc(tp.title)}</div>` : '';
  const met = j.metrics ? `<div class="small muted">播放 ${j.metrics.plays}${Number.isFinite(j.metrics.finish) ? ' · 完播 ' + j.metrics.finish + '%' : ''}</div>` : '';
  let form = '';
  if (VOPEN.id === j.id && VOPEN.kind === 'pub') form = `<div class="script-box" style="margin-top:8px"><label class="field" style="margin:0 0 6px"><span>发到哪个账号</span><select data-pacc>${S.accounts.map(a => `<option value="${a.id}" ${a.id === (j.publish?.account || j.account) ? 'selected' : ''}>${esc(accName(a.id))}</option>`).join('')}</select></label>
    <label class="field" style="margin:0 0 6px"><span>作品链接或作品 ID（可不填，填了导数据时对得更准）</span><input type="text" data-plink value="${esc(j.publish?.link || j.publish?.itemId || '')}"></label>
    <label class="field" style="margin:0 0 6px"><span>发布日期</span><input type="date" data-pat value="${new Date(j.publish?.at || Date.now()).toISOString().slice(0, 10)}"></label>
    <div class="row"><button class="btn tiny primary" data-psave="${j.id}">保存</button>${j.publish ? `<button class="btn tiny" data-pclear="${j.id}">取消登记</button>` : ''}</div></div>`;
  if (VOPEN.id === j.id && VOPEN.kind === 'met') form = `<div class="script-box" style="margin-top:8px"><div class="grid2f" style="gap:6px">${MFIELDS.map(([k, n]) => `<label class="field" style="margin:0"><span>${n}</span><input type="number" data-mk="${k}" value="${j.metrics?.[k] ?? ''}" min="0" step="any"></label>`).join('')}</div><div class="row" style="margin-top:8px"><button class="btn tiny primary" data-msave="${j.id}">保存数据</button></div></div>`;
  if (VOPEN.id === j.id && VOPEN.kind === 'lip') {
    const used = j.lipStats?.engines || [];
    form = `<div class="script-box" style="margin-top:8px"><div class="small" style="margin-bottom:6px">只换对口型效果，再出一条：</div><div class="row" style="flex-wrap:wrap;gap:6px">${Object.entries(S.config.lipEngines || {}).map(([k, e]) => `<button class="btn tiny${used.includes(k) ? '' : ' primary'}" data-relip="${j.id}" data-eng="${k}" ${e.ready || !(S.config.hasKey || S.config.hasAutodl) ? '' : 'disabled title="暂时用不了"'}>${esc(e.short)} · ${e.price} 元/秒${used.includes(k) ? '（这条用的）' : ''}</button>`).join('')}</div></div>`;
  }
  return topicLine + lipLine(j) + pub + met + form;
}
$('#page-videos').addEventListener('click', async e => {
  const lb = e.target.closest('[data-lipopen],[data-relip]');
  if (lb) {
    if (lb.dataset.lipopen) { VOPEN = VOPEN.id === lb.dataset.lipopen && VOPEN.kind === 'lip' ? {} : { id: lb.dataset.lipopen, kind: 'lip' }; return renderVideos(); }
    lb.disabled = true;
    try { await api('POST', '/api/jobs/relip', { id: lb.dataset.relip, engine: lb.dataset.eng }); VOPEN = {}; toast('新的一版已经开始做了，在列表最前面'); await refresh(); }
    catch (err) { toast(friendly(err.message), 5000); lb.disabled = false; }
    return;
  }
  const b = e.target.closest('[data-pub],[data-met],[data-psave],[data-pclear],[data-msave]'); if (!b) return;
  const card = b.closest('.vcard');
  try {
    if (b.dataset.pub) { VOPEN = VOPEN.id === b.dataset.pub && VOPEN.kind === 'pub' ? {} : { id: b.dataset.pub, kind: 'pub' }; return renderVideos(); }
    if (b.dataset.met) { VOPEN = VOPEN.id === b.dataset.met && VOPEN.kind === 'met' ? {} : { id: b.dataset.met, kind: 'met' }; return renderVideos(); }
    if (b.dataset.psave) { const v = card.querySelector('[data-plink]').value.trim(); await api('POST', '/api/publish', { id: b.dataset.psave, account: card.querySelector('[data-pacc]').value, link: /^https?:/.test(v) ? v : '', itemId: /^https?:/.test(v) ? '' : v, at: card.querySelector('[data-pat]').value }); toast('已登记发布'); }
    if (b.dataset.pclear) { await api('POST', '/api/publish', { id: b.dataset.pclear, clear: true }); toast('已取消登记'); }
    if (b.dataset.msave) { const m = {}; card.querySelectorAll('[data-mk]').forEach(i => { if (i.value !== '') m[i.dataset.mk] = +i.value; }); await api('POST', '/api/metrics', { id: b.dataset.msave, metrics: m }); toast('已保存数据'); }
    VOPEN = {}; refresh();
  } catch (err) { toast(err.message, 5000); }
});

/* =========================================================
   数据复盘
   ========================================================= */
let DR = null;
async function renderData() {
  const nature = segVal('dNature'), metric = $('#dMetric').value;
  DR = await api('GET', `/api/review?nature=${nature}&metric=${metric || ''}`);
  $('#dMetric').innerHTML = DR.metrics.map(m => `<option value="${m.key}" ${m.key === DR.metric ? 'selected' : ''}>${m.name}</option>`).join('') || '<option>还没有数据</option>';
  const pend = DR.pending;
  $('#dPending').innerHTML = pend.length ? `<div class="banner" style="margin-bottom:14px">${pend.length} 条成片还没有数据。发布两三天后，从抖音、快手、视频号的创作者后台导出作品数据表（Excel 或 CSV），点右上角「导入平台数据表」，系统会按作品链接、标题和发布时间自动对上。也可以在「成片」里每条点「填数据」手动填。</div>` : '';
  const M = DR.metrics.find(m => m.key === DR.metric), fmt = v => v === null || v === undefined || !Number.isFinite(v) ? '—' : DR.metric === 'plays' ? (v >= 10000 ? (v / 10000).toFixed(1) + ' 万' : Math.round(v)) : /率/.test(M?.name || '') ? v.toFixed(1) + '%' : v.toFixed(2);
  if (!DR.count) { $('#dKpis').innerHTML = ''; $('#dMain').innerHTML = '<div class="empty">这一类还没有带数据的视频。先在「成片」里登记发布，过两三天再把平台数据导进来。</div>'; return; }
  $('#dKpis').innerHTML = [['有数据的视频', DR.count + ' 条', `另有 ${pend.length} 条待回填`], ['总播放', DR.kpis.plays >= 10000 ? (DR.kpis.plays / 10000).toFixed(1) + ' 万' : DR.kpis.plays, '只比比率，不比播放量大小'], ['平均' + (M?.name || ''), fmt(DR.kpis.avg), nature === 'all' ? '科普、引流、带货混在一起' : ''], ...(DR.metric !== 'finish' ? [['平均完播率', DR.kpis.finish !== null ? DR.kpis.finish.toFixed(1) + '%' : '—', '']] : [])].map(([a, b, c]) => `<div class="kpi"><small>${a}</small><b>${b}</b><span class="small muted">${c}</span></div>`).join('');
  const li = (v, seed) => `<li style="display:grid;grid-template-columns:1fr auto;gap:10px;padding:8px 0;border-bottom:1px solid var(--line)"><div><div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(v.head)}">${esc(v.head)}</div><div class="small muted">${Object.entries(v.features).filter(([k]) => ['开头方式', '开头画面', '数字人', '时长'].includes(k)).map(([k, x]) => `${k}：${esc(x)}`).join(' · ')}</div>
    <div class="row" style="margin-top:4px">${v.output ? `<a class="btn tiny" href="/outputs/${encodeURIComponent(v.output)}" target="_blank">看视频</a>` : ''}${seed ? `<button class="btn tiny" data-seed="${v.id}">以它为种子裂变</button>` : ''}</div></div><b>${fmt(v.value)}</b></li>`;
  const sg = DR.suggest, has = Object.values(sg).some(Boolean);
  const pts = DR.stats.filter(f => f.solid.length >= 2 && f.spread > 0).sort((a, b) => b.spread / (Math.abs(b.solid[0].avg) || 1) - a.spread / (Math.abs(a.solid[0].avg) || 1)).slice(0, 3)
    .map(f => { const hi = f.solid[0], lo = f.solid[f.solid.length - 1]; return `「${f.name}」差别最明显：<b>${esc(hi.k)}</b>的视频平均${M.name} ${fmt(hi.avg)}，<b>${esc(lo.k)}</b>的只有 ${fmt(lo.avg)}（各 ${hi.n} 条、${lo.n} 条）。`; });
  const sugText = [sg.hook && `用<b>${esc(sg.hook.value)}</b>式开头`, sg.open && `开头多用<b>${esc(sg.open.value)}</b>画面`, sg.avatar && `数字人<b>${esc(sg.avatar.value)}</b>`, sg.voice && `配音用<b>${esc(sg.voice.value)}</b>`, sg.band && `时长控制在<b>${esc(sg.band.value)}</b>`].filter(Boolean);
  $('#dMain').innerHTML = `<div class="panel" style="margin:16px 0"><h3>复盘</h3>
      ${pts.length ? `<ol>${pts.map(x => `<li>${x}</li>`).join('')}</ol>` : `<p class="small muted">各维度还看不出明显差别（每组至少要 4 条视频才比较）。数据越多越准。</p>`}
      <div style="margin-top:6px"><b>下一批建议：</b>${sugText.length ? sugText.join('，') + '。约 6 成按建议做，4 成继续换着试。' : '目前差别都不明显，继续保持多样。'}</div>
      ${has ? '<div class="row" style="margin-top:12px"><button class="btn primary" id="dUsePref">按这个建议生成一批</button></div>' : ''}
      <div class="small muted" style="margin-top:10px;background:#F6F8F6;border-radius:8px;padding:8px 10px">共 ${DR.count} 条视频，样本${DR.count < 30 ? '偏少，结论仅供参考' : '尚可'}。这些是「一起出现」的规律，不一定是原因，比如某类开头的视频也可能恰好发在流量好的时段。最可靠的验证方式是下一批只改一个地方，对比数据。</div></div>
    <div class="two"><div class="panel"><h3>表现最好的 5 条</h3><p class="hint">可以拿来当种子，仿写出一批新的。</p><ul style="list-style:none;padding:0;margin:0">${DR.top.map(v => li(v, true)).join('')}</ul></div>
      <div class="panel"><h3>表现最差的 ${DR.bottom.length || ''} 条</h3><p class="hint">看看它们有什么共同点，下一批避开。</p><ul style="list-style:none;padding:0;margin:0">${DR.bottom.map(v => li(v, false)).join('') || '<li class="small muted">视频超过 5 条后才单独列出最差的几条。</li>'}</ul></div></div>
    <div class="panel" style="margin-top:16px"><h3>按视频特征对比</h3><p class="hint">灰色表示样本少于 4 条，先别下结论。</p>
      <div class="two">${DR.stats.map(f => { const max = Math.max(...f.groups.map(g => Math.abs(g.avg)), 0.0001); return `<div style="margin-bottom:14px"><b style="font-size:14px">${esc(f.name)}</b>${f.groups.map(g => `<div style="display:grid;grid-template-columns:96px 1fr 70px 52px;gap:8px;align-items:center;font-size:13px;margin-top:5px;${g.n < 4 ? 'opacity:.45' : ''}"><span>${esc(g.k)}</span><span style="background:#EEF2EE;border-radius:3px;height:10px;overflow:hidden"><i style="display:block;height:100%;width:${Math.abs(g.avg) / max * 100}%;background:var(--pine)"></i></span><span style="text-align:right">${fmt(g.avg)}</span><span class="small muted">${g.n} 条</span></div>`).join('')}</div>`; }).join('')}</div></div>`;
}
$('#dNature').addEventListener('segchange', () => { $('#dMetric').value = ''; renderData(); });
$('#dMetric').onchange = renderData;
$('#page-data').addEventListener('click', async e => {
  const sd = e.target.closest('[data-seed]');
  if (sd) {
    const v = [...DR.top, ...DR.bottom].find(x => x.id === sd.dataset.seed);
    CB.mode = 'ref'; CB.refText = v.script; CB.skeleton = null; renderCopy($('#bCopy'), CB, false); renderBatchCfg(); go('batch');
    toast('已把这条放进「参考仿写」，点「拆解骨架」后生成'); return;
  }
  if (e.target.closest('#dUsePref')) {
    const sg = DR.suggest, avMap = { '全程': 'full', '开头和结尾': 'ends', '不用': 'none' };
    BPREF = { hook: sg.hook && sg.hook.value !== '直接陈述' ? sg.hook.value : null, avatar: sg.avatar ? avMap[sg.avatar.value] : null, voice: sg.voice ? (S.voices.find(v => v.name === sg.voice.value)?.id || null) : null };
    if (BPREF.hook) { CB.mode = 'ai'; renderCopy($('#bCopy'), CB, false); }
    if (sg.band) { const k = { '15–30 秒': '15-30', '30–60 秒': '30-60', '60 秒以上': '60-90' }[sg.band.value]; $$('#bBand button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === k)); }
    renderBatchCfg(); go('batch'); toast('已按建议设置好，选好产品和条数后生成');
  }
  if (e.target.closest('#dImportBtn')) openImport();
});

// 导入平台数据表：选文件 → 对列 → 看匹配 → 确认
let IMP = null;
function openImport() {
  $('#upModal').style.width = 'min(980px,96vw)';
  $('#upModal').innerHTML = `<h3>导入平台数据表</h3><p class="hint" style="margin:0 0 8px">在抖音、快手、视频号的创作者后台，把作品数据导出成 Excel 或 CSV，传到这里。</p>
    <label class="f">这张表是哪个账号的（可不选）</label><select id="impAcc"><option value="">不确定 / 多个账号</option>${S.accounts.map(a => `<option value="${a.id}">${esc(accName(a.id))}</option>`).join('')}</select>
    <div class="step-foot" style="margin-top:14px"><button class="btn" id="impCancel">取消</button><button class="btn primary" id="impPick">选择数据表</button></div><input type="file" id="impFile" accept=".xlsx,.csv,.txt" class="hide"><div id="impBody"></div>`;
  $('#upBg').classList.add('on');
}
$('#upModal').addEventListener('click', async e => {
  if (e.target.closest('#impCancel')) { $('#upBg').classList.remove('on'); $('#upModal').style.width = ''; return; }
  if (e.target.closest('#impPick')) return $('#impFile').click();
  if (e.target.closest('#impMatch')) return impMatch();
  if (e.target.closest('#impApply')) {
    const assign = $$('[data-irow]').map(s => ({ row: +s.dataset.irow, jobId: s.value })).filter(x => x.jobId);
    try { const r = await api('POST', '/api/data/apply', { token: IMP.token, map: IMP.map, accountId: $('#impAcc').value, assign }); toast(`已导入 ${r.updated} 条视频的数据`); $('#upBg').classList.remove('on'); $('#upModal').style.width = ''; await refresh(); renderData(); } catch (err) { toast(err.message, 5000); }
  }
});
$('#upModal').addEventListener('change', async e => {
  if (e.target.id === 'impFile') {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const r = await fetch('/api/data/import?name=' + encodeURIComponent(f.name), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error);
      IMP = { ...j, fname: f.name };
      const FIELDS = [['title', '作品标题/描述'], ['itemId', '作品 ID'], ['link', '作品链接'], ['publishedAt', '发布时间'], ['plays', '播放量（必须）'], ['finish', '完播率'], ['avgWatch', '平均播放时长'], ['likes', '点赞'], ['comments', '评论'], ['shares', '分享'], ['follows', '涨粉'], ['leads', '私信/线索'], ['clicks', '商品点击'], ['orders', '成交订单'], ['gmv', '成交金额']];
      $('#impBody').innerHTML = `<div class="small" style="margin:12px 0 6px">「${esc(f.name)}」共 ${j.rowCount} 行。系统按列名猜好了每一列是什么，不对的改一下：</div>
        <div class="grid2f" style="gap:6px 14px">${FIELDS.map(([k, n]) => `<label class="row small" style="justify-content:space-between">${n}<select data-col="${k}" style="width:200px;font-size:12px;padding:3px 6px"><option value="">（没有这一列）</option>${j.header.map((h, i) => `<option value="${i}" ${j.map[k] === i ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></label>`).join('')}</div>
        <div class="step-foot" style="margin-top:12px"><span></span><button class="btn primary" id="impMatch">下一步：对上视频</button></div><div id="impRows"></div>`;
    } catch (err) { toast(err.message, 6000); }
  }
});
async function impMatch() {
  IMP.map = {}; $$('[data-col]').forEach(s => { if (s.value !== '') IMP.map[s.dataset.col] = +s.value; });
  if (IMP.map.plays === undefined) return toast('请指定哪一列是播放量');
  const r = await api('POST', '/api/data/match', { token: IMP.token, map: IMP.map, accountId: $('#impAcc').value });
  const done = S.jobs.filter(j => j.status === 'done');
  const opts = sel => '<option value="">不导入这一行</option>' + done.map(j => `<option value="${j.id}" ${j.id === sel ? 'selected' : ''}>${esc(j.title)}（${new Date(j.createdAt).toLocaleDateString('zh-CN')}${j.account ? ' · ' + esc(accName(j.account)) : ''}）</option>`).join('');
  const matched = r.rows.filter(x => x.match.jobId).length;
  $('#impRows').innerHTML = `<div class="small" style="margin:12px 0 6px">自动对上了 ${matched} / ${r.rows.length} 行。对错了或没对上的，在右边选对应的视频；不是我们系统出的视频，留着「不导入」就行。</div>
    <div style="max-height:46vh;overflow:auto;border:1px solid var(--line);border-radius:8px"><table class="plain"><thead><tr><th>表里的作品</th><th>播放</th><th>完播率</th><th>对应我们的哪条视频</th></tr></thead><tbody>${r.rows.map((x, i) => `<tr><td style="max-width:320px">${esc(String(x.title || x.itemId || x.link || '第 ' + (i + 1) + ' 行').slice(0, 60))}<div class="small muted">${esc(x.publishedAt || '')}</div></td><td>${x.plays ?? '—'}</td><td>${x.finish ?? '—'}</td><td><select data-irow="${i}" style="font-size:12px;padding:3px 6px;max-width:320px">${opts(x.match.jobId)}</select><div class="small muted">${esc(x.match.why)}</div></td></tr>`).join('')}</tbody></table></div>
    <div class="step-foot" style="margin-top:12px"><span class="small muted">同一条视频导入多次，以最新的数据为准。</span><button class="btn primary" id="impApply">确认导入</button></div>`;
}

/* =========================================================
   音色库
   ========================================================= */
function renderVoices() {
  const kindName = { system: '系统音色', clone: '复刻', custom: '手动添加', design: 'AI 设计' }, stName = { OK: '<span class="flag g">可用</span>', DEPLOYING: '<span class="flag a">审核中</span>', UNDEPLOYED: '<span class="flag r">没通过</span>' };
  const GO = { '方言': 0, '接地气': 1, '带货': 2, '普通话': 3 };
  $('#vRows').innerHTML = [...S.voices].sort((a, b) => (a.kind === 'system' ? GO[a.group] ?? 4 : -1) - (b.kind === 'system' ? GO[b.group] ?? 4 : -1)).map(v => `<tr><td><b>${esc(v.name)}</b>${v.id === S.config.voice ? ' <span class="flag g">默认</span>' : ''}</td>
    <td>${esc(v.kind === 'system' ? v.desc : [v.gender && v.gender + '声', v.desc].filter(Boolean).join('，'))}</td><td>${v.kind === 'system' ? esc(v.group || '') : kindName[v.kind] || ''}${v.mock ? '（示例）' : ''}</td><td>${stName[v.status || 'OK'] || esc(v.status)}${v.error ? `<div class="small" style="color:var(--seal)">${esc(v.error)}</div>` : ''}</td>
    <td class="nw"><button class="btn tiny" data-vplay="${v.id}">试听</button>${v.id !== S.config.voice && (v.status || 'OK') === 'OK' ? ` <button class="btn tiny" data-vdef="${v.id}">设为默认</button>` : ''}${v.kind !== 'system' ? ` <button class="btn tiny" data-vren="${v.id}">改名</button> <button class="btn tiny" data-vdel="${v.id}">删除</button>` : ''}</td></tr>`).join('');
  if (S.voices.some(v => v.status === 'DEPLOYING')) { clearTimeout(renderVoices._t); renderVoices._t = setTimeout(refresh, 4000); }
}
$('#vRows').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.dataset.vplay) { b.disabled = true; const r = await api('POST', '/api/voices/preview', { id: b.dataset.vplay, text: $('#vText').value }); if (r.note) toast(r.note); const a = $('#vAudio'); a.src = r.url; a.classList.remove('hide'); a.play(); b.disabled = false; return; }
    if (b.dataset.vdef) { await api('POST', '/api/config', { voice: b.dataset.vdef }); toast('已设为默认音色'); }
    if (b.dataset.vren) { const n = await askText('新的名字：', voiceById(b.dataset.vren)?.name || ''); if (!n) return; await api('POST', '/api/voices/update', { id: b.dataset.vren, name: n }); }
    if (b.dataset.vdel) { if (!confirm('删除这个音色？用它配过音的成片不受影响。')) return; await api('DELETE', '/api/voices?id=' + encodeURIComponent(b.dataset.vdel)); toast('已删除'); }
    refresh();
  } catch (err) { toast(err.message, 5000); b.disabled = false; }
});
$('#vDefault').onchange = async () => { await api('POST', '/api/config', { voice: $('#vDefault').value }); toast('已设为默认音色'); refresh(); };
async function uploadClone(blob, fname) {
  if (!$('#cConsent').checked) return toast('请先勾选：这是本人的声音或已拿到书面授权');
  $('#cMsg').textContent = '正在上传、复刻…';
  const q = new URLSearchParams({ name: $('#cName').value || '我的声音', gender: $('#cGender').value, desc: $('#cDesc').value, consent: '1', file: fname });
  try { const r = await fetch('/api/voices/clone?' + q, { method: 'PUT', body: blob }); const j = await r.json(); if (!r.ok) throw new Error(j.error); $('#cMsg').textContent = '已提交，审核通过后（一般几十秒）就能用'; refresh(); }
  catch (err) { $('#cMsg').textContent = err.message; }
}
$('#cUpload').onclick = () => $('#cFile').click();
$('#cFile').onchange = e => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadClone(f, f.name); };
let REC = null;
$('#cRec').onclick = async () => {
  if (REC) { REC.stop(); return; }
  if (!$('#cConsent').checked) return toast('请先勾选：这是本人的声音或已拿到书面授权');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [], mr = new MediaRecorder(stream); REC = mr;
    let left = 20; $('#cRec').textContent = `停止（还剩 ${left} 秒）`;
    const t = setInterval(() => { left--; $('#cRec').textContent = `停止（还剩 ${left} 秒）`; if (left <= 0) mr.stop(); }, 1000);
    mr.ondataavailable = e => chunks.push(e.data);
    mr.onstop = () => { clearInterval(t); stream.getTracks().forEach(x => x.stop()); REC = null; $('#cRec').textContent = '开始录音'; const type = mr.mimeType || 'audio/webm'; uploadClone(new Blob(chunks, { type }), type.includes('mp4') ? 'rec.m4a' : 'rec.webm'); };
    mr.start();
  } catch (err) { toast('打不开麦克风：' + err.message + '。可以先用手机录好，再点「上传录音文件」', 6000); }
};

/* =========================================================
   数字人形象
   ========================================================= */
let PD = { id: null, filter: 'ok' };
const CLIP_ST = { generating: '生成中', review: '待审核', ok: '能用', off: '停用', failed: '生成失败' };
function renderPeople() {
  npCost();
  if (PD.id && !S.presenters.some(p => p.id === PD.id)) PD.id = null;
  if (!PD.id && S.presenters.length) PD.id = S.presenters[0].id;
  $('#pGrid').innerHTML = S.presenters.map(p => {
    const cs = presenterClips(p.id), ok = cs.filter(c => c.status === 'ok').length, rv = cs.filter(c => c.status === 'review').length, gen = cs.filter(c => c.status === 'generating').length;
    return `<div class="mcard pcard ${p.id === PD.id ? 'on' : ''}" data-popen="${p.id}"><div class="pic" style="${p.thumb ? `background-image:url('/avatar/${encodeURIComponent(p.thumb)}')` : ''}">${p.thumb ? '' : presenterClips(p.id, 'generating').length ? '<span class="small muted">底片生成中</span>' : '<span class="small" style="color:var(--seal)">没建成</span>'}</div><div class="in"><b style="font-size:13px">${esc(p.name)}</b><div class="small">${ok} 段能用的底片${rv ? ` · <span style="color:var(--amber)">${rv} 段待审核</span>` : ''}${gen ? ` · ${gen} 段生成中` : ''}</div><div class="small muted">${esc(p.note || '')}</div></div></div>`;
  }).join('') || '<div class="empty" style="grid-column:1/-1">还没有数字人形象。在下面传照片或视频建一个，或者写几句描述让 AI 直接生成。</div>';
  renderPresenterDetail();
}
function renderPresenterDetail() {
  const p = S.presenters.find(x => x.id === PD.id);
  $('#pDetail').classList.toggle('hide', !p); if (!p) return;
  $('#pdTitle').textContent = p.name + ' 的底片';
  $('#pdSub').innerHTML = `${p.virtual ? 'AI 生成的虚拟形象' : '授权确认于 ' + new Date(p.consent.at).toLocaleDateString('zh-CN')}${p.wasLandscape ? ' · <span style="color:var(--amber)">原图是横的，已裁成竖屏，看一下人物是否完整</span>' : ''}
    · 默认音色 <select data-pvoice="${p.id}" style="font-size:12px;padding:2px 6px;width:auto"><option value="">不绑定</option>${okVoices().map(v => `<option value="${v.id}" ${v.id === p.voice ? 'selected' : ''}>${esc(v.name)}</option>`).join('')}</select>
    <button class="btn tiny" data-pren="${p.id}">改名</button> ${presenterClips(p.id).some(c => ['ok', 'review'].includes(c.status)) ? `<button class="btn tiny" data-pphoto="${p.id}">换形象照</button> ` : ''}<button class="btn tiny" data-pdel="${p.id}">删除形象</button>
    ${!p.image && presenterClips(p.id, 'ok').length + presenterClips(p.id, 'review').length ? '<div class="qc" style="margin-top:8px">底片已经好了，正在从里面挑一帧当形象照，稍等一会儿刷新。等不及可以点「换形象照」自己选一帧。</div>' : !p.image && !presenterClips(p.id, 'generating').length ? '<div class="qc bad" style="margin-top:8px">这个形象没建成（第一段底片没生成出来），没法用。删掉它，重新生成一个就行。</div>' : !p.image ? '<div class="qc" style="margin-top:8px">第一段底片还在生成，好了会自动挑一帧没字幕的当形象照。</div>' : p.photoFrom && p.photoFrom.clean === false ? '<div class="qc" style="margin-top:8px">底片每一帧都带字幕，形象照上的字幕已经抹掉了。觉得不好可以点「换形象照」自己挑一帧。</div>' : ''}`;
  const o = S.clipOpts || { scenes: [], poses: [], actions: [], shots: [] };
  if (!$('#gcPose').options.length) {
    $('#gcSceneList').innerHTML = o.scenes.map(x => `<option value="${x}">`).join('');
    $('#gcPose').innerHTML = o.poses.map(x => `<option>${x}</option>`).join('');
    $('#gcAction').innerHTML = o.actions.map(x => `<option>${x}</option>`).join('');
    $('#gcShot').innerHTML = o.shots.map(x => `<option ${x === '半身' ? 'selected' : ''}>${x}</option>`).join('');
  }
  const keepP = $('#gcProd').value; $('#gcProd').innerHTML = S.products.map(x => `<option value="${x.id}">${esc(x.short || x.name)}</option>`).join(''); if (keepP) $('#gcProd').value = keepP;
  gcUpdate();
  const all = presenterClips(p.id), f = PD.filter;
  $$('#pdFilter button').forEach(b => { const n = all.filter(c => clipIn(c, b.dataset.v)).length; b.textContent = { ok: '能用的', review: '待审核', gen: '生成中 / 失败', off: '停用的' }[b.dataset.v] + (n ? ` ${n}` : ''); b.setAttribute('aria-pressed', b.dataset.v === f); });
  const list = all.filter(c => clipIn(c, f)).sort((a, b) => b.createdAt - a.createdAt);
  $('#pdClips').innerHTML = list.map(clipCard).join('') || `<div class="empty" style="grid-column:1/-1">${{ ok: '还没有能用的底片。上传一段真人对着镜头的视频，或者让 AI 生成几段，审核通过后会出现在这里。', review: '没有待审核的底片。', gen: '没有正在生成的底片。', off: '没有停用的底片。' }[f]}</div>`;
}
function clipIn(c, f) { return f === 'gen' ? ['generating', 'failed'].includes(c.status) : c.status === f; }
// 底片的字幕检查结果（系统抽帧让看图模型看过）
function textBadge(c) {
  const t = c.textCheck;
  if (t?.pending) return '<div class="qc">正在查画面上有没有字幕…</div>';
  if (t?.hasText) return `<div class="qc bad">画面带字幕（${t.frames}/${t.of} 帧有字），不建议通过：对完口型后会和成片字幕叠在一起</div>`;
  if (t && t.hasText === false) return '<div class="qc ok">已检查：画面上没有字幕</div>';
  if (t?.error) return `<div class="qc">没查成字幕：${esc(friendly(t.error))} <button class="btn tiny" data-ctext>再查一次</button></div>`;
  return c.source === 'AI 生成' || c.source === '真人实拍' ? '<div class="qc">还没查字幕 <button class="btn tiny" data-ctext>查一下</button></div>' : '';
}
function clipCard(c) {
  const prod = S.products.find(x => x.id === c.productId);
  const media = c.status === 'generating' ? `<div class="cvid wait">生成中，一般要几分钟</div>` : c.status === 'failed' ? `<div class="cvid wait bad">${errHtml(c.error || '生成失败')}</div>` : `<video class="cvid" src="/avatar/${encodeURIComponent(c.file)}" poster="/avatar/${encodeURIComponent(c.thumb || '')}" preload="none" controls playsinline></video>`;
  const tags = [c.scene, c.pose, c.action, c.shotSize].filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('') + (prod ? `<span class="chip">${esc(prod.short || prod.name)}</span>` : '');
  const acts = c.status === 'review' ? `<button class="btn tiny primary" data-cst="ok">通过</button><button class="btn tiny" data-cedit>改标签</button><button class="btn tiny" data-cdel>不要了</button>`
    : c.status === 'ok' ? `<button class="btn tiny" data-cedit>改标签</button><button class="btn tiny" data-cst="off">停用</button>`
    : c.status === 'off' ? `<button class="btn tiny" data-cst="ok">恢复</button><button class="btn tiny" data-cdel>删除</button>`
    : c.status === 'failed' ? `<button class="btn tiny" data-cdel>删除</button>` : '';
  return `<div class="ccard" data-clip="${c.id}">${media}<div class="in"><b>${esc(c.name)}</b><div class="small muted">${c.source}${c.duration ? ` · ${c.duration} 秒` : ''} · ${CLIP_ST[c.status]}</div><div class="chips">${tags}</div>
    ${['review', 'ok'].includes(c.status) ? textBadge(c) : ''}
    ${c.status === 'review' ? '<div class="small" style="color:var(--amber)">AI 生成的看一遍：像不像本人？画面上有没有字幕、文字？嘴有没有被挡？产品包装对不对？有没有穿白大褂？有任何一条不对就点「不要了」。</div>' : ''}
    <div class="cedit hide"><input type="text" data-cf="name" value="${esc(c.name)}" placeholder="名字"><input type="text" data-cf="scene" value="${esc(c.scene || '')}" placeholder="场景，如：鸡舍门口"><select data-cf="action">${(S.clipOpts?.actions || []).map(a => `<option ${a === c.action ? 'selected' : ''}>${a}</option>`).join('')}</select>
      <div class="small">适合讲：${S.roles.map(r => `<label style="display:inline-flex;gap:3px;margin-right:6px;align-items:center"><input type="checkbox" data-cuse="${r.name}" ${(c.uses || []).includes(r.name) ? 'checked' : ''} style="width:auto">${r.name}</label>`).join('')}</div><button class="btn tiny primary" data-csave>保存</button></div>
    <div class="row" style="margin-top:6px">${acts}</div></div></div>`;
}
function gcUpdate() {
  const hold = $('#gcAction').value === '手拿产品';
  $('#gcProdWrap').classList.toggle('hide', !hold);
  const n = Number($('#gcCount').value) || 1, sec = Number($('#gcDur').value) || 10, price = S.config.prices?.h3PerSec || 0.04;
  $('#gcCost').textContent = S.config.hasAutodl ? '' : '系统还没配置好，生成的是示例';
  if (hold) { const pid = $('#gcProd').value, has = S.materials.some(m => m.type === 'image' && m.cat === 'product' && m.productId === pid && m.status !== 'off'); $('#gcHint').innerHTML = has ? '生成好的底片先进「待审核」，一定要看产品包装和字对不对。' : '<span style="color:var(--seal)">这个产品还没有产品照片。先在素材库「图片」里传一张，分类选产品，不然包装会画错。</span>'; }
  else $('#gcHint').textContent = '生成好的底片先进「待审核」，看过像本人再点通过。';
}
['#gcAction', '#gcProd', '#gcCount', '#gcDur'].forEach(id => $(id).addEventListener('change', gcUpdate));
$('#pdGenOpen').onclick = () => { $('#pdGen').classList.toggle('hide'); gcUpdate(); };
$('#gcCancel').onclick = () => $('#pdGen').classList.add('hide');
$('#gcPolish').onclick = async () => {
  const b = $('#gcPolish'); b.disabled = true; $('#gcPolishMsg').textContent = 'AI 正在润色…';
  try { const r = await api('POST', '/api/clips/polish', { text: $('#gcDesc').value, scene: $('#gcScene').value, pose: $('#gcPose').value, action: $('#gcAction').value, shotSize: $('#gcShot').value, duration: $('#gcDur').value });
    $('#gcDesc').value = r.prompt; $('#gcPolishMsg').textContent = r.mock ? '还没填 Key，这是按选项拼的示例' : '润色好了，可以再手动改'; }
  catch (err) { toast(err.message); $('#gcPolishMsg').textContent = ''; } finally { b.disabled = false; }
};
$('#gcGo').onclick = async () => {
  const b = $('#gcGo'); b.disabled = true;
  try {
    const r = await api('POST', '/api/clips/gen', { presenterId: PD.id, scene: $('#gcScene').value, pose: $('#gcPose').value, action: $('#gcAction').value, shotSize: $('#gcShot').value, productId: $('#gcProd').value, duration: $('#gcDur').value, count: $('#gcCount').value, desc: $('#gcDesc').value, extra: $('#gcExtra').value });
    const bad = r.clips.filter(c => c.status === 'failed');
    toast(bad.length ? '有的没提交成功：' + bad[0].error : `已提交 ${r.clips.length} 段，生成好会出现在「待审核」`, bad.length ? 6000 : 3500);
    PD.filter = 'gen'; await refresh(); pollClipsUi();
  } catch (err) { toast(err.message, 6000); } finally { b.disabled = false; }
};
let clipTimer = null;
function pollClipsUi() {
  clearTimeout(clipTimer);
  if (!(S.clips || []).some(c => c.status === 'generating')) return;
  clipTimer = setTimeout(async () => {
    await refresh();
    if (PD.filter === 'gen' && !presenterClips(PD.id, 'generating').length && presenterClips(PD.id, 'review').length) { PD.filter = 'review'; renderPresenterDetail(); toast('底片生成好了，看一下再点通过'); }
    pollClipsUi();
  }, 4000);
}
$('#pdFilter').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; PD.filter = b.dataset.v; renderPresenterDetail(); });
$('#pdUpload').onclick = () => { if (!confirm('上传的视频里的人，是这个形象本人，并且已经拿到书面授权？\n\n底片要求：人正对镜头、脸清楚、嘴不被挡住、镜头不晃，10–30 秒最好。可以一次选多段。')) return; $('#pdFile').click(); };
$('#pdFile').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  let ok = 0; const errs = [];
  for (const [i, f] of files.entries()) {
    toast(`上传中 ${i + 1}/${files.length}…`, 60000);
    try { const r = await fetch('/api/clips?' + new URLSearchParams({ presenterId: PD.id, name: f.name, consent: '1' }), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); ok++; }
    catch (err) { errs.push(`${f.name}：${err.message}`); }
  }
  toast(`传好 ${ok} 段，已经可以用了${errs.length ? '；' + errs.join('；') : ''}`, errs.length ? 8000 : 3500);
  PD.filter = 'ok'; refresh();
};
$('#pdClips').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return; const id = b.closest('[data-clip]').dataset.clip, card = b.closest('.ccard');
  try {
    if (b.dataset.cst) { await api('POST', '/api/clips/update', { id, fields: { status: b.dataset.cst } }); toast(b.dataset.cst === 'ok' ? '已通过，出片时可以用了' : '已停用，出片不会再用'); }
    else if (b.dataset.cdel !== undefined) { if (!confirm('删除这段底片？')) return; await api('DELETE', '/api/clips?id=' + id); }
    else if (b.dataset.cedit !== undefined) return card.querySelector('.cedit').classList.toggle('hide');
    else if (b.dataset.csave !== undefined) { const v = k => card.querySelector(`[data-cf="${k}"]`).value; await api('POST', '/api/clips/update', { id, fields: { name: v('name'), scene: v('scene'), action: v('action'), uses: [...card.querySelectorAll('[data-cuse]:checked')].map(x => x.dataset.cuse) } }); toast('已保存'); }
    refresh();
  } catch (err) { toast(err.message, 5000); }
});
$('#pGrid').addEventListener('click', e => { const c = e.target.closest('[data-popen]'); if (!c) return; PD.id = c.dataset.popen; PD.filter = presenterClips(PD.id, 'review').length ? 'review' : 'ok'; renderPeople(); });
$('#pDetail').addEventListener('change', async e => { const t = e.target.closest('[data-pvoice]'); if (!t) return; try { await api('POST', '/api/presenters/update', { id: t.dataset.pvoice, voice: t.value }); toast(t.value ? '已绑定默认音色：用这个形象出片时，配音默认用它' : '已取消绑定'); refresh(); } catch (err) { toast(err.message, 5000); } });
$('#pDetail').addEventListener('click', async e => {
  const b = e.target.closest('[data-pren],[data-pdel]'); if (!b) return;
  if (b.dataset.pren) { const n = await askText('新的名字：', S.presenters.find(x => x.id === b.dataset.pren)?.name || ''); if (n) await api('POST', '/api/presenters/update', { id: b.dataset.pren, name: n }); }
  if (b.dataset.pdel) { if (!confirm('删除这个形象和它所有的底片？还在生成中的数字人视频会失败。')) return; await api('DELETE', '/api/presenters?id=' + b.dataset.pdel); PD.id = null; }
  refresh();
});
$('#prUpload').onclick = () => { if (!$('#prConsent').checked) return toast('请先勾选：已拿到本人做数字人的书面授权'); $('#prFile').click(); };
$('#prFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  $('#prMsg').textContent = ' 上传中…';
  const q = new URLSearchParams({ name: $('#prName').value || '数字人', note: $('#prNote').value, consent: '1', file: f.name, fname: f.name, type: f.type || '' });
  if (/^video\//.test(f.type)) $('#prMsg').textContent = ' 视频上传中，处理要一会儿…';
  try { const r = await fetch('/api/presenters?' + q, { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); $('#prMsg').textContent = /^video\//.test(f.type) ? ' 已添加，这段视频已经是第一段能用的底片' : ' 已添加'; $('#prName').value = ''; $('#prNote').value = ''; refresh(); }
  catch (err) { $('#prMsg').textContent = ' ' + err.message; }
};


/* =========================================================
   AI 生成素材
   ========================================================= */
let GEN = { image: null, list: [] };
const GMODE_HINT = { t2v: '按提示词直接生成一段视频，最便宜，画面也比较真实。', i2v: '用企业的真实照片（鸡舍、产品图）当首帧让画面动起来，最真实，产品包装不会走样。讲产品、讲用法的画面用这个。', frame: '没有真实照片时才用：先让 AI 画一张首帧，看过再生成视频。AI 画的图偏「好看」、不够真实，而且要多花画图的钱。' };
function genForm() {
  if (!$('#gCat').options.length) $('#gCat').innerHTML = '<option value="">先不分类（生成好放进「待整理」）</option>' + catOptions('', '');
  $('#gProd').innerHTML = S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join('');
  const lib = S.materials.filter(m => m.type === 'image' || (m.status === 'ok' && m.cat === 'product'));
  const keep = $('#gImgLib').value; $('#gImgLib').innerHTML = '<option value="">（不用素材库的）</option>' + lib.map(m => `<option value="${m.id}">${esc(catName(m.cat))} · ${esc(m.name)}</option>`).join(''); $('#gImgLib').value = keep;
  const mode = segVal('gMode');
  $('#gModeHint').textContent = GMODE_HINT[mode];
  $('#gImgWrap').classList.toggle('hide', mode !== 'i2v'); $('#gResWrap').classList.toggle('hide', mode === 'frame');
  $('#gProdWrap').classList.toggle('hide', !$('#gCat').value.startsWith('product|'));
  const pr = S.config.prices || {}, d = +segVal('gDur'), n = +segVal('gCount');
  const per = mode === 't2v' || mode === 'i2v' ? d * pr.h3PerSec : pr.frame;
  $('#gCost').textContent = S.config.hasKey || S.config.hasAutodl || S.config.hasMinimax ? '' : '系统还没配置好，生成的是示例';
}
['#gMode', '#gDur', '#gRes', '#gCount'].forEach(id => $(id).addEventListener('segchange', genForm));
$('#gCat').onchange = genForm;
$('#gPolish').onclick = async () => {
  const b = $('#gPolish'); b.disabled = true; $('#gPolishMsg').textContent = 'AI 正在润色…';
  try { const [cat, sub] = ($('#gCat').value || '|').split('|'); const r = await api('POST', '/api/gen/polish', { text: $('#gText').value, cat, sub, animal: $('#gAnimal').value, productId: $('#gProd').value }); $('#gPrompt').value = r.prompt; $('#gPolishMsg').textContent = r.mock ? '系统还没配置好，只是套了个模板' : '润色好了，可以再改'; }
  catch (e) { $('#gPolishMsg').textContent = e.message; }
  b.disabled = false;
};
$('#gImgUp').onclick = () => $('#gImgFile').click();
$('#gImgFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const r = await fetch('/api/gen/image?name=' + encodeURIComponent(f.name), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); GEN.image = j; $('#gImgLib').value = ''; $('#gImgPrev').innerHTML = `<img src="/media/${encodeURIComponent(j.thumb)}" style="height:120px;border-radius:6px">`; }
  catch (err) { toast(err.message, 5000); }
};
$('#gImgLib').onchange = () => { GEN.image = null; const m = mat($('#gImgLib').value); $('#gImgPrev').innerHTML = m ? `<img src="${thumbUrl(m)}" style="height:120px;border-radius:6px">` : ''; };
$('#gGo').onclick = async () => {
  const prompt = ($('#gPrompt').value.trim() || $('#gText').value.trim());
  if (!prompt) return toast('先写一下想要什么画面');
  const mode = segVal('gMode');
  if (mode === 'i2v' && !GEN.image && !$('#gImgLib').value) return toast('先上传一张图，或从素材库选一张');
  const [cat, sub] = ($('#gCat').value || '|').split('|');
  const b = $('#gGo'); b.disabled = true; b.textContent = '提交中…';
  try {
    const r = await api('POST', '/api/gen', { mode, prompt, text: $('#gText').value, title: $('#gText').value.trim() || prompt, duration: +segVal('gDur'), resolution: segVal('gRes'), count: +segVal('gCount'), cat, sub, animal: $('#gAnimal').value, productId: $('#gProd').value, image: GEN.image?.image, fromMaterialId: $('#gImgLib').value });
    const failed = r.scenes.filter(x => x.status === 'failed');
    toast(failed.length ? '有的没提交成功：' + failed[0].error : mode === 'frame' ? '首帧画好了，在右边看，满意就点「生成视频」' : '已提交，生成好会自动放进素材库', 5000);
    renderGen();
  } catch (e) { toast(e.message, 6000); }
  b.disabled = false; b.textContent = '开始生成';
};
async function renderGen() {
  genForm();
  GEN.list = await api('GET', '/api/gen');
  const st = sc => sc.status === 'video' ? `<span class="flag a">生成中，已等 ${Math.max(0, Math.round((Date.now() - sc.submittedAt) / 60000))} 分钟</span>` : sc.status === 'done' ? (sc.cat ? '<span class="flag g">好了，已放进素材库</span>' : '<span class="flag a">好了，在「待整理」里等你分类</span>') : sc.status === 'frame' ? '<span class="flag g">首帧好了，满意就生成视频</span>' : sc.status === 'failed' ? `<span class="flag r">失败：${esc(friendly(sc.error))}</span>` : `<span class="flag n">${esc(sc.status)}</span>`;
  const modeName = { t2v: '直接生成', i2v: '图生视频', frame: '先出首帧' };
  $('#gCount2').textContent = GEN.list.length ? `共 ${GEN.list.length} 条` : '';
  $('#gList').innerHTML = GEN.list.map(sc => {
    const m = sc.materialId && S.materials.find(x => x.id === sc.materialId);
    const media = m ? `<video src="/media/${encodeURIComponent(m.file)}" controls muted playsinline style="width:100%;border-radius:6px;background:#000"></video>` : sc.frame ? `<img src="/media/${encodeURIComponent(sc.frame)}" style="width:100%;border-radius:6px">` : `<div class="sth" style="width:100%;height:auto;aspect-ratio:9/16">${sc.status === 'video' ? '生成中…' : ''}</div>`;
    return `<div class="gen-item" style="display:grid;grid-template-columns:120px 1fr;gap:12px"><div>${media}</div><div>
      <div class="meta">${st(sc)}<span class="flag n">${modeName[sc.mode] || ''} · ${sc.duration} 秒${sc.mode !== 'frame' && sc.resolution ? ' · ' + String(sc.resolution).replace(/\D/g, '') + 'p' : ''}</span>${''}</div>
      <div style="font-size:14px;margin-bottom:4px">${esc(sc.title)}</div>
      <div class="small muted" style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">${esc(sc.prompt)}</div>
      <div class="small muted" style="margin-top:4px">${sc.cat ? '放进：' + esc(catName(sc.cat)) + (sc.sub ? ' / ' + esc(sc.sub) : '') : '没选分类，好了放进「待整理」'} · ${new Date(sc.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>
      <div class="row" style="margin-top:8px">${sc.status === 'frame' ? `<button class="btn tiny primary" data-ggo="${sc.id}">满意，生成视频</button><button class="btn tiny" data-gredo="${sc.id}">重画首帧</button>` : ''}${m ? '<button class="btn tiny" data-gotolib>去素材库</button>' : ''}<button class="btn tiny" data-gagain="${sc.id}">用这个提示词再来</button><button class="btn tiny" data-ghide="${sc.id}">移除记录</button></div></div></div>`;
  }).join('') || '<div class="empty">还没有生成过。在左边写一句想要什么画面就能开始。</div>';
  if (GEN.list.some(x => x.status === 'video') && $('#page-gen').classList.contains('active')) { clearTimeout(renderGen._t); renderGen._t = setTimeout(async () => { await refresh(); renderGen(); }, 5000); }
}
$('#gList').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b) return;
  const sc = GEN.list.find(x => x.id === (b.dataset.ggo || b.dataset.gredo || b.dataset.gagain || b.dataset.ghide));
  try {
    if (b.dataset.ggo) { b.disabled = true; await api('POST', '/api/scene/go', { id: sc.id, duration: sc.duration, motion: sc.prompt }); toast('已提交生成视频'); }
    if (b.dataset.gredo) { b.disabled = true; await api('POST', '/api/scene/frame', { id: sc.id, prompt: sc.prompt, motion: sc.prompt, cat: sc.cat, sub: sc.sub, animal: sc.animal, productId: sc.productId, segment: { text: sc.title } }); toast('重画好了'); }
    if (b.dataset.gagain) { $('#gText').value = sc.text || ''; $('#gPrompt').value = sc.prompt; $$('#gMode button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === sc.mode)); genForm(); window.scrollTo(0, 0); return toast('已填好，可以改一改再生成'); }
    if (b.dataset.ghide) { await api('POST', '/api/gen/hide', { id: sc.id }); }
    if (b.hasAttribute('data-gotolib')) { cur = { cat: sc.cat || 'pending', sub: '' }; return go('assets'); }
    renderGen();
  } catch (err) { toast(err.message, 5000); b.disabled = false; }
});

// ---------- 桌面版：数据放在哪、怎么搬 ----------
if (window.desktop?.info) desktop.info().then(i => {
  const vt = document.getElementById('verTag'); if (vt) vt.textContent = `v${i.version.replace(/\.0$/, '')}`;
  const p = document.createElement('div'); p.className = 'panel'; p.style.marginBottom = '16px';
  p.innerHTML = `<h3>桌面版 · 数据存放位置</h3>
    <p class="hint">素材、成片、数字人、产品资料和各个 Key 都在这个文件夹里。升级、重装软件不会丢；换电脑时把整个 data 文件夹拷到新电脑同样的位置（先关掉软件）。</p>
    <div class="small" style="word-break:break-all;margin-bottom:8px">${esc(i.dataDir)}</div>
    <div class="row"><button class="btn" data-dk="data">打开数据文件夹</button><button class="btn" data-dk="logs">打开日志文件夹</button><span class="small muted">版本 ${esc(i.version)} · 视频合成组件：${esc(i.ffmpeg || '未找到')}</span></div>`;
  p.addEventListener('click', e => { const b = e.target.closest('[data-dk]'); if (b) desktop.openFolder(b.dataset.dk); });
  $('#page-settings').prepend(p);
});

// 「添加其它系统音色」要填模型名，属于系统配置，放到系统设置页最后

// ---------- 试用反馈 ----------
$('#fbBtn').onclick = () => {
  const w = document.createElement('div'); w.className = 'askmask';
  const page = PAGES[(document.querySelector('.page.active')?.id || '').replace('page-', '')]?.[0] || '';
  w.innerHTML = `<div class="askbox" role="dialog" aria-modal="true"><label>遇到了什么问题，或者哪里不好用？</label>
    <div class="small muted" style="margin-bottom:6px">会自动记下你现在在「${esc(page)}」${RECENT_ERR.length ? `，以及最近 ${Math.min(5, RECENT_ERR.length)} 条报错` : ''}。</div>
    <textarea rows="5" style="width:100%" placeholder="例如：批量制作时选了 10 条，只出来 8 条；素材上传后找不到在哪…"></textarea>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-a="0">取消</button><button class="btn primary" data-a="1">提交</button></div></div>`;
  document.body.appendChild(w);
  const ta = w.querySelector('textarea'); ta.focus();
  w.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b && e.target !== w) return;
    if (!b || b.dataset.a === '0') return w.remove();
    try { await api('POST', '/api/feedback', { text: ta.value, page, errors: RECENT_ERR.slice(-5) }); w.remove(); toast('收到了，谢谢！'); refresh(); }
    catch (err) { toast(err.message); }
  });
};


// ---------- 管理素材分类：加、改名、删 ----------
function openCatMgr() {
  const w = document.createElement('div'); w.className = 'askmask';
  const draw = () => {
    w.innerHTML = `<div class="askbox catbox" role="dialog" aria-modal="true"><div class="spread"><b style="font-size:16px">管理素材分类</b><button class="btn tiny" data-k="close">完成</button></div>
      <div class="small muted" style="margin:4px 0 12px">删掉的分类，里面的素材会放到「未分类」；删掉的小类，素材留在大类里。</div>
      ${S.cats.map(c => `<div class="catrow"><div class="spread"><b>${esc(c.name)}</b><span><button class="btn tiny" data-k="renameCat" data-cat="${c.id}">改名</button> ${c.id === 'product' ? '' : `<button class="btn tiny" data-k="delCat" data-cat="${c.id}">删除</button>`}</span></div>
        <div class="subchips">${c.subs.map(sb => `<span class="subchip"><span data-k="renameSub" data-cat="${c.id}" data-sub="${esc(sb)}" title="点一下改名">${esc(sb)}</span><button data-k="delSub" data-cat="${c.id}" data-sub="${esc(sb)}" title="删除">×</button></span>`).join('')}<button class="btn tiny" data-k="addSub" data-cat="${c.id}">＋ 小类</button></div></div>`).join('')}
      <div class="row" style="margin-top:12px"><button class="btn primary" data-k="addCat">＋ 新的大类</button><button class="btn" data-k="reset" style="margin-left:auto">恢复默认分类</button></div></div>`;
  };
  draw(); document.body.appendChild(w);
  w.addEventListener('click', async e => {
    const b = e.target.closest('[data-k]'); if (!b) { if (e.target === w) { w.remove(); renderAssets?.(); } return; }
    const k = b.dataset.k, cat = b.dataset.cat, sub = b.dataset.sub, c = S.cats.find(x => x.id === cat);
    if (k === 'close') { w.remove(); return refresh(); }
    let body = { action: k, cat, sub };
    if (k === 'addCat') { const n = await askText('新大类的名字（比如：牛羊场景）'); if (!n) return; body.name = n; }
    if (k === 'renameCat') { const n = await askText('改成什么名字？', c.name); if (!n || n === c.name) return; body.name = n; }
    if (k === 'addSub') { const n = await askText(`在「${c.name}」里加一个小类（比如：犊牛）`); if (!n) return; body.name = n; }
    if (k === 'renameSub') { const n = await askText('改成什么名字？', sub); if (!n || n === sub) return; body.name = n; }
    if (k === 'delCat') { const n = S.materials.filter(m => m.cat === cat).length; if (!confirm(`删除「${c.name}」分类？${n ? `里面的 ${n} 段素材会放到「未分类」。` : ''}`)) return; }
    if (k === 'delSub' && !confirm(`删除小类「${sub}」？素材会留在「${c.name}」里。`)) return;
    if (k === 'reset' && !confirm('恢复成系统默认的分类？你加的分类会去掉，里面的素材放到「未分类」。')) return;
    try { const r = await api('POST', '/api/cats', body); S.cats = r.cats; draw(); } catch (err) { toast(err.message, 4000); }
  });
}
document.addEventListener('click', e => { if (e.target.closest('[data-catmgr]')) openCatMgr(); });


// ---------- 成片包装 ----------
function renderPackOpts() {
  const ok = (S.music || []).filter(m => m.status !== 'off');
  for (const id of ['#sPack', '#bPack']) {
    const sel = $(`${id} [data-pk="music"]`); if (!sel) continue;
    const keep = sel.value;
    sel.innerHTML = `<option value="">不加背景音乐</option>${ok.length ? `<option value="auto">自动挑一首（每条尽量不一样）</option>` : ''}${ok.map(m => `<option value="${m.id}">${esc(m.name)}${m.mood ? ' · ' + esc(m.mood) : ''}</option>`).join('')}`;
    sel.value = keep && [...sel.options].some(o => o.value === keep) ? keep : ok.length ? 'auto' : '';
  }
}
const FSTYLES = [['yellow', '亮黄放大'], ['red', '醒目红'], ['green', '诺邦绿'], ['box', '黄字粗描边']];
$$('[data-pk="fstyle"]').forEach(sel => { sel.innerHTML = FSTYLES.map(([k, n]) => `<option value="${k}">花字样式：${n}</option>`).join(''); });
const packOf = id => {
  const q = k => $(`${id} [data-pk="${k}"]`);
  const p = { music: q('music').value, musicVolume: +q('vol').value / 100, flower: q('flower').checked, flowerStyle: q('fstyle')?.value || 'yellow', cover: q('cover').checked };
  if (id === '#sPack' && SD.flower?.on) p.flowerWords = [...SD.flower.on];
  if (q('c1')) p.coverLines = [q('c1').value, q('c2').value];
  return p;
};
// 音乐音量：拖动显示百分比；试听时配音和音乐一起放，听的就是成片里的比例
document.addEventListener('input', e => { const r = e.target.closest('[data-pk="vol"]'); if (r) r.closest('.packbox').querySelector('[data-pkv]').textContent = r.value + '%'; });
let tryAudio = null;
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pktry]'); if (!b) return;
  const box = b.closest('.packbox'), sel = box.querySelector('[data-pk="music"]').value, ok = (S.music || []).filter(m => m.status !== 'off');
  if (tryAudio) { tryAudio.forEach(a => a.pause()); tryAudio = null; b.textContent = '和配音一起试听'; return; }
  const m = sel === 'auto' ? ok[Math.floor(Math.random() * ok.length)] : ok.find(x => x.id === sel);
  if (!m) return toast('先选一首背景音乐');
  const vid = box.id === 'sPack' ? $('#sVoice').value : ($$('[data-bvoice]:checked')[0]?.dataset.bvoice || S.config.voice);
  const text = (box.id === 'sPack' ? (SD.segments[0]?.text || SD.paragraphs[0]?.text) : '') || '养殖的朋友们注意了，这几天天气变化大，有三件事今天就得做。';
  b.disabled = true; b.textContent = '准备中…';
  try {
    const r = await api('POST', '/api/voices/preview', { text, id: vid });
    const v = new Audio(r.url), mu = new Audio('/music/' + encodeURIComponent(m.file));
    mu.volume = Math.min(1, +box.querySelector('[data-pk="vol"]').value / 100); mu.loop = true;
    const live = box.querySelector('[data-pk="vol"]'), sync = () => { mu.volume = Math.min(1, +live.value / 100); }; live.addEventListener('input', sync);
    tryAudio = [v, mu]; mu.play(); setTimeout(() => v.play(), 600);
    v.onended = () => setTimeout(() => { mu.pause(); live.removeEventListener('input', sync); tryAudio = null; b.textContent = '和配音一起试听'; }, 1200);
    b.textContent = '停止';
  } catch (err) { toast(err.message); b.textContent = '和配音一起试听'; } finally { b.disabled = false; }
});
// 花字编辑：按成片里一样的切法列出每行字幕，花字直接标亮。点亮的字取消，选中字幕里的字可以加。
// st = { text, all: [全部认得的词], on: [要花的词] }；单条存在 SD.flower，批量存在 item.fl
const FL = new WeakMap();
async function flowerLoad(st, texts, productId) {
  const text = texts.join(''); if (st.text === text && st.all) return;
  const r = await api('POST', '/api/flower/preview', { texts, productId });
  const off = new Set((st.all || []).filter(w => !(st.on || []).includes(w))), extra = (st.all || []).filter(w => !r.words.includes(w) && text.includes(w));
  st.text = text; st.all = [...r.words, ...extra]; st.on = st.all.filter(w => !off.has(w));
}
async function flowerDraw(host) {
  const c = FL.get(host); if (!c) return; const { st } = c;
  const r = await api('POST', '/api/flower/preview', { texts: c.texts(), words: st.on });
  const line = l => { let out = '', p = 0; for (const m of l.m) { out += esc(l.t.slice(p, m.i)) + `<mark data-fw="${esc(l.t.slice(m.i, m.i + m.len))}" class="${m.over ? 'over' : ''}" title="${m.over ? '这一行已经花了两处，这个不会花上' : '点一下取消'}">${esc(l.t.slice(m.i, m.i + m.len))}</mark>`; p = m.i + m.len; } return `<div class="fline">${out + esc(l.t.slice(p))}</div>`; };
  const offs = st.all.filter(w => !st.on.includes(w));
  host.innerHTML = `<div class="fprev fs-${c.style()}">${r.lines.map(line).join('') || '<span class="small muted">还没有文案</span>'}</div>
    <div class="row" style="margin-top:8px;gap:8px"><button class="btn tiny" data-fwsel>把选中的字设为花字</button><span class="small muted">点亮色的字取消；用鼠标在上面选中几个字再点这个按钮添加。每行最多花两处，排第三的用虚线标出，不会花上。</span></div>
    ${offs.length ? `<div class="row small" style="margin-top:6px;gap:6px"><span class="muted">已取消：</span>${offs.map(w => `<button class="chipbtn" data-fwon="${esc(w)}" title="点一下恢复">${esc(w)}</button>`).join('')}</div>` : ''}`;
}
function flowerMount(host, st, texts, style, onChange) { FL.set(host, { st, texts, style, onChange }); return flowerDraw(host); }
document.addEventListener('mousedown', e => { if (e.target.closest('[data-fwsel]')) e.preventDefault(); }); // 点按钮时别把选中的字弄丢
document.addEventListener('click', e => {
  const host = e.target.closest('.fwords'); const c = host && FL.get(host); if (!c) return;
  const { st } = c, mk = e.target.closest('mark[data-fw]'), on = e.target.closest('[data-fwon]');
  if (mk) { const w = mk.dataset.fw; st.on = st.on.filter(x => x !== w); }
  else if (on) { const w = on.dataset.fwon; if (!st.on.includes(w)) st.on.push(w); }
  else if (e.target.closest('[data-fwsel]')) {
    const sel = window.getSelection(), w = sel.toString().replace(/\s/g, '');
    if (!w || !host.querySelector('.fprev').contains(sel.anchorNode)) return toast('先用鼠标在字幕里选中要花的字');
    if (w.length > 10) return toast('选得太长了，花字一般 2～6 个字');
    if (!st.text.includes(w)) return toast('只能选同一行里的字');
    if (!st.all.includes(w)) st.all.push(w); if (!st.on.includes(w)) st.on.push(w); sel.removeAllRanges();
  } else return;
  c.onChange?.(); flowerDraw(host);
});
const sTexts = () => (SD.segments.length ? SD.segments : SD.paragraphs).map(x => x.text).filter(Boolean);
async function prepFlower() {
  SD.flower = SD.flower || {};
  try { await flowerLoad(SD.flower, sTexts(), $('#sProduct').value); } catch {}
  renderFlower();
}
function renderFlower() {
  const box = $('#sFlower'); box.classList.toggle('hide', !$('#sPack [data-pk="flower"]').checked);
  if (SD.flower?.all) flowerMount(box, SD.flower, sTexts, () => $('#sPack [data-pk="fstyle"]').value);
}
$('#sPack [data-pk="flower"]').addEventListener('change', () => renderFlower());
$$('[data-pk="fstyle"]').forEach(sel => sel.addEventListener('change', () => $$('.fwords .fprev').forEach(p => { p.className = 'fprev fs-' + sel.value; })));
$('#sPack [data-pk="cover"]').addEventListener('change', e => $('#sCoverTxt').classList.toggle('hide', !e.target.checked));
async function prepCover() {
  const c1 = $('#sPack [data-pk="c1"]'), c2 = $('#sPack [data-pk="c2"]'); if (c1.value || c2.value) return;
  try { const r = await api('POST', '/api/cover/lines', { title: $('#sTitle').value, text: SD.paragraphs.map(p => p.text).join('') }); c1.value = r.lines[0] || ''; c2.value = r.lines[1] || ''; } catch {}
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-ctext]'); if (!b) return; const id = b.closest('[data-clip]')?.dataset.clip; if (!id) return;
  b.disabled = true; b.textContent = '正在看…';
  try { const c = await api('POST', '/api/clips/textcheck', { id }); toast(c.textCheck?.hasText ? '这段底片画面带字幕' : '没查到字幕'); refresh(); } catch (err) { toast(err.message, 5000); b.disabled = false; b.textContent = '查一下'; }
});
// 换形象照：选一段底片，拖到想要的那一帧
document.addEventListener('click', e => {
  const b = e.target.closest('[data-pphoto]'); if (!b) return; const p = S.presenters.find(x => x.id === b.dataset.pphoto); if (!p) return;
  const cs = presenterClips(p.id).filter(c => ['ok', 'review'].includes(c.status));
  const w = document.createElement('div'); w.className = 'askmask';
  w.innerHTML = `<div class="askbox coverbox" role="dialog" aria-modal="true"><label>换形象照</label>
    <div class="small muted" style="margin:4px 0 8px">形象照是之后 AI 生成底片的参考图：选一帧脸正、嘴闭着、画面上没有字幕的。</div>
    <label class="field"><span>从哪段底片里选</span><select data-pc>${cs.map(c => `<option value="${c.id}">${esc(c.name)}${c.textCheck?.hasText ? '（带字幕）' : ''}</option>`).join('')}</select></label>
    <div class="coverwrap"><div><video muted playsinline preload="auto"></video><input type="range" min="0" step="0.1" value="0.3" data-pt style="width:100%"><div class="small muted">拖动选画面：<b data-ptv></b> 秒</div>
      <label class="row small" style="margin-top:6px"><input type="checkbox" data-perase style="width:auto">把字幕那一条抹掉（这段带字幕时用）</label></div>
      <div><div class="small muted" style="margin-bottom:6px">现在的形象照</div><img data-pimg src="${p.image ? `/avatar/${encodeURIComponent(p.image)}?v=${Date.now()}` : ''}" alt="现在的形象照"></div></div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-a="0">关闭</button><button class="btn primary" data-a="1">用这一帧当形象照</button></div></div>`;
  document.body.appendChild(w);
  const v = w.querySelector('video'), r = w.querySelector('[data-pt]'), sel = w.querySelector('[data-pc]');
  const load = () => { const c = cs.find(x => x.id === sel.value); v.src = '/avatar/' + encodeURIComponent(c.file); r.max = c.duration || 10; w.querySelector('[data-perase]').checked = !!c.textCheck?.hasText; };
  const seek = () => { w.querySelector('[data-ptv]').textContent = (+r.value).toFixed(1); try { v.currentTime = +r.value; } catch {} };
  sel.onchange = () => { load(); }; r.oninput = seek; v.addEventListener('loadedmetadata', seek); load();
  w.addEventListener('click', async ev => {
    const a = ev.target.closest('[data-a]'); if (!a && ev.target !== w) return;
    if (!a || a.dataset.a === '0') return w.remove();
    a.disabled = true; a.textContent = '正在换…';
    try { const np = await api('POST', '/api/presenters/photo', { id: p.id, clipId: sel.value, at: +r.value, eraseBand: w.querySelector('[data-perase]').checked }); w.querySelector('[data-pimg]').src = `/avatar/${encodeURIComponent(np.image)}?v=${Date.now()}`; toast('形象照换好了'); refresh(); }
    catch (err) { toast(err.message, 5000); } finally { a.disabled = false; a.textContent = '用这一帧当形象照'; }
  });
});
// AI 直接生成形象：写描述 → 润色 → 直接生成底片视频
const NP_PRESETS = [
  ['河南技术员大哥', '男', '四十多岁的河南农村技术员大哥，皮肤偏黑，短发，穿深蓝色工作服，站在猪场门口'],
  ['养殖户大姐', '女', '四十岁左右的河南养殖户大姐，扎马尾，穿碎花外套和围裙，站在鸡舍门口'],
  ['年轻技术员', '男', '二十七八岁的年轻技术员小伙，平头，穿灰色夹克，站在养殖场办公室门口'],
  ['带货主播大姐', '女', '三十五岁左右的带货主播大姐，干练短发，穿浅色马甲，站在仓库货架前']
];
$('#npPresets').innerHTML = NP_PRESETS.map((x, i) => `<button class="chipbtn" data-np="${i}">${x[0]}</button>`).join('');
$('#npPresets').addEventListener('click', e => { const b = e.target.closest('[data-np]'); if (!b) return; const x = NP_PRESETS[+b.dataset.np]; if (!$('#npName').value) $('#npName').value = x[0]; $('#npGender').value = x[1]; $('#npDesc').value = x[2]; $$('#npPresets .chipbtn').forEach(c => c.setAttribute('aria-pressed', c === b)); });
const npCost = () => { const sec = +$('#npDur').value, n = +$('#npCount').value, p = S.config.prices?.h3PerSec; $('#npCost').textContent = p ? `约 ${(sec * n * p).toFixed(1)} 元，生成要几分钟` : ''; };
['#npDur', '#npCount'].forEach(x => $(x).addEventListener('change', npCost));
$('#npPolish').onclick = async () => {
  const b = $('#npPolish'); b.disabled = true; $('#npMsg').textContent = 'AI 正在润色…';
  try { const r = await api('POST', '/api/presenters/polish', { text: $('#npDesc').value, gender: $('#npGender').value, duration: $('#npDur').value }); $('#npDesc').value = r.prompt; $('#npMsg').textContent = r.mock ? '还没填 Key，这是示例写法' : '润色好了，可以再手动改'; }
  catch (err) { toast(err.message); $('#npMsg').textContent = ''; } finally { b.disabled = false; }
};
$('#npGo').onclick = async () => {
  const b = $('#npGo'); b.disabled = true; b.textContent = '正在提交…';
  try {
    const r = await api('POST', '/api/presenters/genclip', { name: $('#npName').value, prompt: $('#npDesc').value, gender: $('#npGender').value, duration: $('#npDur').value, count: $('#npCount').value });
    toast('已开始生成。好了以后在「待审核」里看一下，满意就点通过；第一段好了会自动取一帧当形象照', 6000);
    ['#npName', '#npDesc'].forEach(x => $(x).value = ''); $('#npMsg').textContent = '';
    PD.id = r.presenter.id; PD.filter = 'gen'; await refresh(); window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (err) { toast(err.message, 6000); } finally { b.disabled = false; b.textContent = '生成形象底片'; }
};
// 换封面：拖到想要的画面，改两行字，重新出图
async function openCoverEditor(id) {
  const j = S.jobs.find(x => x.id === id) || await api('GET', '/api/job?id=' + id); if (!j || j.status !== 'done') return;
  const lines = j.pack?.coverLines || (await api('POST', '/api/cover/lines', { title: (j.title || '').replace(/^.{0,12}·\s*/, '') })).lines;
  const w = document.createElement('div'); w.className = 'askmask';
  w.innerHTML = `<div class="askbox coverbox" role="dialog" aria-modal="true"><label>换封面</label>
    <div class="coverwrap"><div><video src="/outputs/${encodeURIComponent(j.output)}" muted playsinline preload="auto"></video>
      <input type="range" min="0" max="${j.duration || 10}" step="0.1" value="${j.pack?.coverAt ?? 1.2}" data-ct style="width:100%"><div class="small muted">拖动选画面：<b data-ctv></b> 秒</div></div>
      <div><img data-cimg src="${j.cover ? `/outputs/${encodeURIComponent(j.cover)}?v=${j.coverV || ''}` : ''}" alt="当前封面">
      <label class="field" style="margin-top:10px"><span>第一行（黄字）</span><input type="text" data-c1 maxlength="12" value="${esc(lines[0] || '')}"></label>
      <label class="field"><span>第二行（白字）</span><input type="text" data-c2 maxlength="12" value="${esc(lines[1] || '')}"></label></div></div>
    <div class="small muted">${j.originalOutput && j.output !== j.originalOutput ? '封面取自剪映版成片的画面' : '封面用的是没加字幕的画面'}</div>
    <div class="row" style="justify-content:flex-end;margin-top:12px"><button class="btn" data-a="0">关闭</button><button class="btn primary" data-a="1">用这一帧出封面</button></div></div>`;
  document.body.appendChild(w);
  const v = w.querySelector('video'), r = w.querySelector('[data-ct]'), tv = w.querySelector('[data-ctv]');
  const seek = () => { tv.textContent = (+r.value).toFixed(1); try { v.currentTime = +r.value; } catch {} };
  r.addEventListener('input', seek); v.addEventListener('loadedmetadata', seek, { once: true });
  w.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b && e.target !== w) return;
    if (!b || b.dataset.a === '0') { w.remove(); return; }
    b.disabled = true; b.textContent = '正在出图…';
    try {
      const res = await api('POST', '/api/cover', { id, at: +r.value, lines: [w.querySelector('[data-c1]').value, w.querySelector('[data-c2]').value] });
      w.querySelector('[data-cimg]').src = `/outputs/${encodeURIComponent(res.cover)}?v=${res.coverV}`; toast('封面换好了'); refresh();
    } catch (err) { toast(err.message, 5000); } finally { b.disabled = false; b.textContent = '用这一帧出封面'; }
  });
}
document.addEventListener('click', e => { const b = e.target.closest('[data-coveredit]'); if (b) openCoverEditor(b.dataset.coveredit); });



// ---------- 发布排期（成片管理里的一块） ----------
function vTabShow(tab) {
  $$('#vTab button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v === tab));
  $('#vListWrap').classList.toggle('hide', tab !== 'list'); $('#vListBar').classList.toggle('hide', tab !== 'list'); $('#vPlanWrap').classList.toggle('hide', tab !== 'plan');
  if (tab === 'plan') { renderPlan(); try { if (window.Notification && Notification.permission === 'default') Notification.requestPermission(); } catch {} }
}
$('#vTab').addEventListener('segchange', () => vTabShow(segVal('vTab')));
// 成片卡片上「排期发布」：切到发布排期，没排的先排到明天中午
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-goplan]'); if (!b) return; const j = S.jobs.find(x => x.id === b.dataset.goplan); if (!j) return;
  try {
    if (!j.schedule && !j.publish) { const t = new Date(Date.now() + 86400000); t.setHours(12, 0, 0, 0); await api('POST', '/api/schedule', { id: j.id, at: t.getTime(), account: j.account || S.accounts[0]?.id }); await refresh(); }
    vTabShow('plan'); setTimeout(() => { const c = document.querySelector(`#planList [data-pl="${j.id}"]`); if (c) { c.scrollIntoView({ behavior: 'smooth', block: 'center' }); c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1600); } }, 60);
  } catch (err) { toast(err.message); }
});
const pad2 = n => String(n).padStart(2, '0');
const toLocalInput = t => { const d = new Date(t); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
const dayLabel = t => { const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0); const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - today) / 86400000); return diff === 0 ? '今天' : diff === 1 ? '明天' : diff === 2 ? '后天' : diff < 0 ? '已过期' : `${d.getMonth() + 1} 月 ${d.getDate()} 日（周${'日一二三四五六'[d.getDay()]}）`; };
const dueJobs = () => S.jobs.filter(j => j.status === 'done' && j.schedule && !j.publish && j.schedule.at <= Date.now());
const NOTIFIED = new Set();
function updateDue() {
  const due = dueJobs();
  $('#nDue').textContent = due.length ? due.length + ' 条该发' : ''; $('#nDue2').textContent = due.length || '';
  for (const j of due) {
    if (NOTIFIED.has(j.id)) continue; NOTIFIED.add(j.id);
    try { if (window.Notification && Notification.permission === 'granted') new Notification('到点该发视频了', { body: `${accName(j.schedule.account || j.account) || ''}：${j.schedule.title || j.title}` }); } catch {}
  }
}
setInterval(updateDue, 60000);
function planCard(j) {
  const sc = j.schedule || {}, accSel = `<select data-pf="account">${S.accounts.map(a => `<option value="${a.id}" ${a.id === (sc.account || j.account) ? 'selected' : ''}>${esc(accName(a.id))}</option>`).join('')}</select>`;
  const img = j.cover ? `/outputs/${encodeURIComponent(j.cover)}?v=${j.coverV || ''}` : '';
  const due = sc.at && sc.at <= Date.now();
  return `<div class="plitem ${due ? 'due' : ''}" data-pl="${j.id}">
    <a class="plcov" href="/outputs/${encodeURIComponent(j.output)}" target="_blank" style="${img ? `background-image:url('${img}')` : ''}">${img ? '' : '▶'}</a>
    <div class="plbody">
      <div class="row" style="gap:8px;flex-wrap:wrap"><input type="datetime-local" data-pf="at" value="${sc.at ? toLocalInput(sc.at) : ''}">${accSel}${due ? '<span class="flag r">到点了，该发了</span>' : ''}<span class="small muted" style="margin-left:auto">${esc(j.title)}</span></div>
      <input type="text" data-pf="title" placeholder="发布标题（点「AI 写标题话题」自动写）" value="${esc(sc.title || '')}">
      <input type="text" data-pf="topics" placeholder="#话题1 #话题2" value="${esc(sc.topics || '')}">
      <div class="row" style="gap:6px;flex-wrap:wrap"><button class="btn tiny" data-pa="meta">AI 写标题话题</button><button class="btn tiny" data-pa="copy">复制标题和话题</button>
        <a class="btn tiny" href="/outputs/${encodeURIComponent(j.output)}?dl=1">下载视频</a>${j.cover ? `<a class="btn tiny" href="/outputs/${encodeURIComponent(j.cover)}?dl=1">下载封面</a>` : ''}<button class="btn tiny" data-coveredit="${j.id}">换封面</button>
        <button class="btn tiny primary" data-pa="done">我已经发了</button><button class="btn tiny" data-pa="clear">取消排期</button></div>
    </div></div>`;
}
function renderPlan() {
  if (!$('#plFrom').value) { const t = new Date(Date.now() + 86400000); $('#plFrom').value = `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`; }
  const done = S.jobs.filter(j => j.status === 'done');
  const due = dueJobs(), planned = done.filter(j => j.schedule && !j.publish && j.schedule.at > Date.now()).sort((a, b) => a.schedule.at - b.schedule.at);
  const none = done.filter(j => !j.schedule && !j.publish), pubd = done.filter(j => j.publish && Date.now() - j.publish.at < 7 * 86400000);
  $('#planDue').classList.toggle('hide', !due.length);
  $('#planDue').textContent = due.length ? `有 ${due.length} 条到点该发了：下载视频和封面，复制标题话题，到平台发出去后点「我已经发了」。发布时在平台上勾选「内容由 AI 生成」。` : '';
  const groups = {}; for (const j of planned) (groups[dayLabel(j.schedule.at)] = groups[dayLabel(j.schedule.at)] || []).push(j);
  $('#planList').innerHTML =
    (due.length ? `<h3 class="plh">到点该发的（${due.length}）</h3>${due.map(planCard).join('')}` : '') +
    Object.entries(groups).map(([d, l]) => `<h3 class="plh">${d}（${l.length}）</h3>${l.map(planCard).join('')}`).join('') +
    `<h3 class="plh">还没排期的成片（${none.length}）</h3>${none.length ? none.map(j => `<div class="plrow" data-pl="${j.id}"><span>${esc(j.title)}</span><span class="small muted">${esc(accName(j.account) || '没定账号')} · ${new Date(j.finishedAt || j.createdAt).toLocaleDateString('zh-CN')}</span><button class="btn tiny" data-pa="add">排期</button></div>`).join('') : '<div class="small muted">都排上了。</div>'}` +
    (pubd.length ? `<h3 class="plh">最近 7 天已发布（${pubd.length}）</h3>${pubd.map(j => `<div class="plrow"><span>${esc(j.schedule?.title || j.title)}</span><span class="small muted">${esc(accName(j.publish.account || j.account))} · ${new Date(j.publish.at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>`).join('')}` : '');
  if (!planned.length && !due.length && !none.length && !pubd.length) $('#planList').innerHTML = '<div class="empty">还没有合成好的成片。做好视频后在这里排哪天、哪个账号发。</div>';
}
async function saveSched(card) {
  const v = k => card.querySelector(`[data-pf="${k}"]`)?.value;
  if (!v('at')) return;
  await api('POST', '/api/schedule', { id: card.dataset.pl, at: new Date(v('at')).getTime(), account: v('account'), title: v('title'), topics: v('topics') });
}
let PL_T = null;
$('#planList').addEventListener('input', e => { const card = e.target.closest('.plitem'); if (!card || !['title', 'topics'].includes(e.target.dataset.pf)) return; clearTimeout(PL_T); PL_T = setTimeout(() => saveSched(card).then(() => { const j = S.jobs.find(x => x.id === card.dataset.pl); if (j?.schedule) Object.assign(j.schedule, { title: card.querySelector('[data-pf="title"]').value, topics: card.querySelector('[data-pf="topics"]').value }); }).catch(() => {}), 600); });
$('#planList').addEventListener('change', async e => { const card = e.target.closest('.plitem'); if (!card || !e.target.dataset.pf) return; try { await saveSched(card); if (['at', 'account'].includes(e.target.dataset.pf)) refresh(); } catch (err) { toast(err.message); } });
$('#planList').addEventListener('click', async e => {
  const b = e.target.closest('[data-pa]'); if (!b) return; const card = b.closest('[data-pl]'), id = card.dataset.pl, j = S.jobs.find(x => x.id === id);
  try {
    if (b.dataset.pa === 'add') { const t = new Date(Date.now() + 86400000); t.setHours(12, 0, 0, 0); await api('POST', '/api/schedule', { id, at: t.getTime(), account: j.account || S.accounts[0]?.id }); return refresh(); }
    if (b.dataset.pa === 'meta') { b.disabled = true; b.textContent = '正在写…'; const r = await api('POST', '/api/publish/meta', { id }); card.querySelector('[data-pf="title"]').value = r.title; card.querySelector('[data-pf="topics"]').value = r.topics; await saveSched(card); b.disabled = false; b.textContent = 'AI 写标题话题'; toast('标题和话题写好了，已保存'); return refresh(); }
    if (b.dataset.pa === 'copy') { const t = `${card.querySelector('[data-pf="title"]').value}\n${card.querySelector('[data-pf="topics"]').value}`.trim(); if (!t) return toast('标题和话题还是空的'); await saveSched(card); try { await navigator.clipboard.writeText(t); toast('已复制，到平台粘贴就行'); } catch { toast('复制没成功，可以手动选中复制'); } return; }
    if (b.dataset.pa === 'done') { await saveSched(card); await api('POST', '/api/publish', { id, account: card.querySelector('[data-pf="account"]').value }); toast('已登记发布，过两三天记得回来填数据'); return refresh(); }
    if (b.dataset.pa === 'clear') { await api('POST', '/api/schedule', { id, clear: true }); return refresh(); }
  } catch (err) { toast(err.message, 4000); b.disabled = false; }
});
$('#plAuto').onclick = async () => {
  const ids = S.jobs.filter(j => j.status === 'done' && !j.schedule && !j.publish).map(j => j.id);
  if (!ids.length) return toast('没有还没排期的成片');
  const times = $('#plTimes').value.split(/[,，\s]+/).filter(Boolean);
  try { const r = await api('POST', '/api/schedule/auto', { ids, times, perDay: +$('#plPer').value, from: $('#plFrom').value }); $('#plAutoMsg').textContent = `排好了 ${r.n} 条`; refresh(); } catch (err) { toast(err.message, 4000); }
};

// ---------- 选题库 ----------
const NAT_NAME = { kepu: '科普', yinliu: '引流', daihuo: '带货' };
// 单条制作顶部：这条是用哪个选题做的
function renderTopicTag() {
  const t = (S.topics || []).find(x => x.id === SD.topicId), el = $('#sTopicTag'); if (!el) return;
  el.innerHTML = t ? `<span class="flag n">选题</span> ${esc(t.title)} <button class="btn tiny" id="sTopicOff">不用这个选题</button>` : ''; el.classList.toggle('hide', !t);
}
document.addEventListener('click', e => { if (e.target.id === 'sTopicOff') { SD.topicId = null; renderTopicTag(); } });
function renderTopics() {
  const ps = $('#tpProd').value; $('#tpProd').innerHTML = '<option value="">不限产品</option>' + S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join(''); $('#tpProd').value = ps;
  const f = segVal('tpFilter'), list = (S.topics || []).filter(t => f === 'all' || (f === 'done' ? t.status === 'done' : t.status !== 'done'));
  $('#tpList').innerHTML = list.map(t => `<div class="tprow" data-tp="${t.id}"><div><b>${esc(t.title)}</b>${t.angle ? `<div class="small muted">${esc(t.angle)}</div>` : ''}
      <div class="row" style="gap:6px;margin-top:4px"><span class="flag n">${NAT_NAME[t.nature] || ''}</span>${t.animal ? `<span class="flag n">${esc(t.animal)}</span>` : ''}${t.refText ? '<span class="flag n">有参考文案</span>' : ''}${(t.videos || []).length ? `<span class="small muted">做成了：${t.videos.slice(-3).map(v => esc(v.title)).join('、')}</span>` : ''}<span class="small muted">${esc(t.source || '')}${t.used ? ` · 做过 ${t.used} 次` : ''}</span></div></div>
    <div class="row" style="gap:6px"><button class="btn tiny primary" data-ta="use">用它做视频</button><button class="btn tiny" data-ta="toggle">${t.status === 'done' ? '放回待做' : '标记做过'}</button><button class="btn tiny" data-ta="del">删除</button></div></div>`).join('') || `<div class="empty">${f === 'done' ? '还没有做过的选题。' : '选题库是空的。左边记一个，或者让 AI 帮你想几个。'}</div>`;
}
$('#tpFilter').addEventListener('segchange', renderTopics);
const TP_NOTE = { kepu: '讲清一个养殖问题的原因和做法，不推产品，攒信任', yinliu: '开头抓人、说中痛点，引人评论、关注、私信，不直接卖货', daihuo: '从养殖户遇到的具体问题引出产品，要先选产品' };
const tpNote = () => { $('#tpSugNote').textContent = TP_NOTE[segVal('tpSugNature')]; };
$('#tpSugNature').addEventListener('segchange', tpNote); tpNote();
$('#tpAdd').onclick = async () => {
  try { await api('POST', '/api/topics', { title: $('#tpTitle').value, angle: $('#tpAngle').value, nature: segVal('tpNature'), animal: $('#tpAnimal').value, refText: $('#tpRef').value, source: $('#tpRef').value.trim() ? '爆款参考' : '自己想的' });
    ['#tpTitle', '#tpAngle', '#tpRef'].forEach(x => $(x).value = ''); toast('已存进选题库'); refresh(); } catch (err) { toast(err.message); }
};
let TP_SUG = [];
$('#tpSuggest').onclick = async () => {
  const b = $('#tpSuggest'); b.disabled = true; b.textContent = 'AI 正在想…';
  const n = Math.min(10, Math.max(1, Math.round(+$('#tpCount').value || 5))); $('#tpCount').value = n;
  try { const r = await api('POST', '/api/topics/suggest', { productId: $('#tpProd').value, hint: $('#tpHint').value, nature: segVal('tpSugNature'), count: n }); TP_SUG = r.list;
    $('#tpSug').innerHTML = TP_SUG.map((t, i) => `<div class="tprow small"><div><b>${esc(t.title)}</b><div class="muted">${esc(t.angle)} · ${NAT_NAME[t.nature]}${t.animal ? ' · ' + esc(t.animal) : ''}</div></div><button class="btn tiny" data-sug="${i}">收进选题库</button></div>`).join('');
  } catch (err) { toast(err.message); } finally { b.disabled = false; b.textContent = '再想一批'; }
};
$('#tpSug').addEventListener('click', async e => { const b = e.target.closest('[data-sug]'); if (!b) return; const t = TP_SUG[+b.dataset.sug]; try { await api('POST', '/api/topics', { ...t, productId: $('#tpProd').value, source: 'AI 想的' }); b.disabled = true; b.textContent = '已收进'; refresh(); } catch (err) { toast(err.message); } });
$('#tpList').addEventListener('click', async e => {
  const b = e.target.closest('[data-ta]'); if (!b) return; const t = (S.topics || []).find(x => x.id === b.closest('[data-tp]').dataset.tp); if (!t) return;
  try {
    if (b.dataset.ta === 'del') { if (!confirm('删除这个选题？')) return; await api('DELETE', '/api/topics?id=' + t.id); return refresh(); }
    if (b.dataset.ta === 'toggle') { await api('POST', '/api/topics/status', { id: t.id, status: t.status === 'done' ? 'todo' : 'done' }); return refresh(); }
    if (b.dataset.ta === 'use') {
      await api('POST', '/api/topics/status', { id: t.id, used: true }); SD.topicId = t.id; renderTopicTag();
      $$('#sNature button').forEach(x => x.setAttribute('aria-pressed', x.dataset.v === t.nature));
      if (t.productId) $('#sProduct').value = t.productId;
      if (t.refText) Object.assign(CSg, { mode: 'ref', refText: t.refText, skeleton: null });
      else Object.assign(CSg, { mode: 'ai', emphasis: `这条讲的选题：${t.title}${t.angle ? '。讲法：' + t.angle : ''}${t.animal ? '。动物：' + t.animal : ''}` });
      go('studio'); renderCopy($('#sCopy'), CSg, true); toast(t.refText ? '已把参考文案放进去了，先点「拆解骨架」' : '已把选题写进「这次要强调的」，选好账号后点「写 3 版文案」', 4500);
    }
  } catch (err) { toast(err.message); }
});

// ---------- 背景音乐 ----------
function renderMusic() {
  $('#muRows').innerHTML = (S.music || []).map(m => `<tr data-mu="${m.id}" class="${m.status === 'off' ? 'muted' : ''}"><td><b>${esc(m.name)}</b>${m.status === 'off' ? ' <span class="flag n">停用</span>' : ''}</td><td>${esc(m.mood || '')}</td><td>${Math.floor(m.duration / 60)}:${pad2(m.duration % 60)}</td>
    <td><audio controls preload="none" src="/music/${encodeURIComponent(m.file)}" style="height:30px"></audio></td>
    <td class="nw"><button class="btn tiny" data-ma="ren">改名</button> <button class="btn tiny" data-ma="mood">改风格</button> <button class="btn tiny" data-ma="off">${m.status === 'off' ? '启用' : '停用'}</button> <button class="btn tiny" data-ma="del">删除</button></td></tr>`).join('') || '<tr><td colspan="5" class="muted">还没有音乐。点右上角「上传音乐」，一次可以选多首。</td></tr>';
}
$('#muUp').onclick = () => $('#muFile').click();
$('#muFile').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; let ok = 0; const errs = [];
  for (const [i, f] of files.entries()) { toast(`上传中 ${i + 1}/${files.length}…`, 60000); try { const r = await fetch('/api/music?' + new URLSearchParams({ name: f.name, mood: $('#muMood').value }), { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); ok++; } catch (err) { errs.push(`${f.name}：${err.message}`); } }
  toast(`传好 ${ok} 首${errs.length ? '；' + errs.join('；') : ''}`, errs.length ? 6000 : 2500); refresh();
};
$('#muRows').addEventListener('click', async e => {
  const b = e.target.closest('[data-ma]'); if (!b) return; const m = (S.music || []).find(x => x.id === b.closest('[data-mu]').dataset.mu);
  try {
    if (b.dataset.ma === 'ren') { const n = await askText('新的名字：', m.name); if (n) await api('POST', '/api/music/update', { id: m.id, name: n }); }
    if (b.dataset.ma === 'mood') { const n = await askText('什么风格？（如：轻快、温暖、激昂）', m.mood || ''); if (n !== null) await api('POST', '/api/music/update', { id: m.id, mood: n }); }
    if (b.dataset.ma === 'off') await api('POST', '/api/music/update', { id: m.id, status: m.status === 'off' ? 'ok' : 'off' });
    if (b.dataset.ma === 'del') { if (!confirm('删除这首音乐？')) return; await api('DELETE', '/api/music?id=' + m.id); }
    refresh();
  } catch (err) { toast(err.message); }
});



// ---------- 声音设计：写描述生成新音色 ----------
function renderDesignPresets() {
  $('#dPresets').innerHTML = (S.voicePresets || []).map((p, i) => `<button class="chipbtn" data-dp="${i}">${esc(p.name)}</button>`).join('');
}
$('#dPresets').addEventListener('click', e => { const b = e.target.closest('[data-dp]'); if (!b) return; const p = S.voicePresets[+b.dataset.dp]; $('#dName').value = p.name; $('#dGender').value = p.gender; $('#dPrompt').value = p.prompt; $$('#dPresets .chipbtn').forEach(x => x.setAttribute('aria-pressed', x === b)); });
$('#dGo').onclick = async () => {
  const b = $('#dGo'); b.disabled = true; $('#dMsg').textContent = '正在生成，大约十几秒…';
  try {
    const v = await api('POST', '/api/voices/design', { name: $('#dName').value, gender: $('#dGender').value, prompt: $('#dPrompt').value, previewText: $('#dPreview').value });
    $('#dMsg').textContent = v.mock ? '系统还没配置好，这是示例（没有声音）' : '生成好了，先听听。满意就留着，审核通过后（一般几十秒）就能用来配音；不满意在上面列表里删掉，改改描述再生成。';
    if (v.sample) { const a = $('#dAudio'); a.src = '/voice/' + encodeURIComponent(v.sample); a.classList.remove('hide'); a.play().catch(() => {}); }
    refresh();
  } catch (err) { $('#dMsg').textContent = ''; toast(err.message, 5000); } finally { b.disabled = false; }
};
