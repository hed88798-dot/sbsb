/* 企业成片工作台 · 前端 */
const APP_VERSION = '2.3.0';
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = v => Math.round((v || 0) * 100) + '%';
const lvl = v => v >= 0.6 ? 'r' : v >= 0.4 ? 'a' : 'g';
const VOICES = [['Cherry', '芊悦（阳光女声）'], ['Ethan', '晨煦（阳光男声）'], ['Serena', '苏瑶（温柔女声）'], ['Chelsie', '千雪（二次元女声）'], ['Dylan', '北京话男声'], ['Sunny', '四川话女声'], ['Rocky', '粤语男声']];
const NATURES = { kepu: ['科普', '讲养殖知识，建立信任'], yinliu: ['引流', '引导私信、留言'], daihuo: ['带货', '挂小黄车直接卖'] };
const PAGES = {
  batch: ['批量生产', '一次出一批：文案可以用企业自己的、仿写参考文案、或让 AI 按产品资料写'],
  studio: ['单条精做', '一条一条细改：文案 → 分镜 → 声音 → 生成'],
  videos: ['成片', '合成好的视频；需要审看的先看一遍再发'],
  library: ['文案库', '出过片的文案自动进来；新文案会避开这里说过的话'],
  products: ['产品与事实', 'AI 写文案只能用这里的资料；用法用量、休药期逐字核对'],
  assets: ['素材库', '按分类管理，上传先确认再入库；配画面和换画面都按分类找'],
  accounts: ['发布账号', '批量生产时按账号轮流分配，带货视频只分到产品已上架的平台'],
  settings: ['设置', 'API Key、模型、段落和素材的对应、审看方式、视频合成']
};
let S = { config: {}, products: [], materials: [], jobs: [], accounts: [], cats: [], roles: [], plats: {}, mapNotes: {}, gaps: [] };

async function api(method, url, body) {
  const r = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || '请求失败');
  return j;
}
function toast(m, ms = 2800) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.remove('show'), ms); }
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
  $$('.nav button').forEach(b => b.setAttribute('aria-current', b.dataset.page === p ? 'page' : 'false'));
  $$('.page').forEach(s => s.classList.toggle('active', s.id === 'page-' + p));
  $('#pageTitle').textContent = PAGES[p][0]; $('#pageSub').textContent = PAGES[p][1];
  if (p === 'library') renderLibrary();
  window.scrollTo(0, 0);
}
$$('.nav button').forEach(b => b.onclick = () => go(b.dataset.page));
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
  $('#keyChip span:last-child').textContent = c.hasKey ? '已连接百炼' : '模拟模式：未填写百炼 Key';
  $('#nVideos').textContent = S.jobs.length || '';
  $('#nLib').textContent = S.libraryCount || '';
  $('#nAssets').textContent = S.materials.filter(m => m.status === 'ok').length || '';
  const prodOpts = S.products.map(p => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  for (const id of ['bProduct', 'sProduct']) { const el = $('#' + id), keep = el.value; el.innerHTML = prodOpts + '<option value="">不讲具体产品（科普）</option>'; if (el.dataset.init && (keep === '' || S.products.some(p => p.id === keep))) el.value = keep; el.dataset.init = 1; }
  const accOpts = S.accounts.map(a => `<option value="${a.id}">${esc(accName(a.id))}</option>`).join('');
  const sa = $('#sAccount').value; $('#sAccount').innerHTML = '<option value="">暂不指定</option>' + accOpts; $('#sAccount').value = sa;
  const va = $('#vAccount').value; $('#vAccount').innerHTML = '<option value="">全部账号</option>' + accOpts; $('#vAccount').value = va;
  const fp = $('#fProduct').value; $('#fProduct').innerHTML = '<option value="">全部产品</option>' + S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join(''); $('#fProduct').value = fp;
  const vo = VOICES.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
  for (const id of ['bVoice', 'sVoice']) if (!$('#' + id).options.length) { $('#' + id).innerHTML = vo; $('#' + id).value = c.voice; }
  $('#setVoice').innerHTML = vo; $('#setVoice').value = c.voice;
  $('#accPlat').innerHTML = Object.entries(S.plats).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  renderBatchCfg(); renderVideos(); renderProducts(); renderAccounts(); renderAssets(); renderSettings();
}

/* =========================================================
   文案从哪来（批量和单条共用）
   ========================================================= */
const LEARN = [['open', '开头方式'], ['order', '段落顺序和每段的作用'], ['syntax', '句式（反问、比例、自问自答、口诀）'], ['tone', '口吻和句子长短'], ['ending', '结尾的引导方式（赠品、限时）']];
const HOOKS = ['提问', '提醒', '反常识', '场景代入', '列数字', '讲故事'];
const STRUCTS = ['', '痛点 → 原因 → 方案 → 用法 → 下单', '场景 → 问题 → 方案 → 用法 → 下单', '知识点 1/2/3 → 产品 → 用法 → 下单', '提问 → 误区 → 正确做法 → 关注'];
const newCopy = () => ({ mode: 'own', scripts: [''], refText: '', skeleton: null, learn: ['open', 'order', 'syntax', 'tone'], hooks: [], structure: '', emphasis: '', paste: false });
const CB = newCopy(), CSg = newCopy();
CSg.mode = 'ai';

function renderCopy(el, C, single) {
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
        ${sk.avoid?.length ? `<div class="notbor"><b>不会借用，也不会出现在新文案里：</b>${sk.avoid.map(a => `「${esc(a.text)}」（${esc(a.reason)}）`).join('；')}。产品段落一律用「产品与事实」里的资料。</div>` : ''}</div>` : ''}`;
  } else {
    body = `<div class="panel"><h3>AI 按产品资料写</h3><p class="hint">AI 只用「产品与事实」里的资料，并避开文案库里说过的话。开头方式和结构可以指定，不指定就轮换。</p>
      <div class="two"><div><div class="q">开头方式（可多选）</div><div class="learn" style="margin:0">${HOOKS.map(h => `<label><input type="checkbox" data-hook="${h}" ${C.hooks.includes(h) ? 'checked' : ''}>${h}</label>`).join('')}</div></div>
      <label class="field" style="margin:0"><span>结构</span><select data-struct>${STRUCTS.map(s => `<option value="${s}" ${C.structure === s ? 'selected' : ''}>${s || '不指定，轮换'}</option>`).join('')}</select></label></div></div>`;
  }
  const emph = C.mode === 'own' ? '' : `<div class="panel" style="margin-top:16px"><h3>这次要强调的（可不填）</h3><p class="hint">本月活动、新规格、季节提醒之类的临时信息。长期不变的卖点请写在「产品与事实」里。</p><textarea class="plain" rows="2" data-emph placeholder="例如：12 月起有 1000 毫升新规格；入冬降温，提醒注意保温">${esc(C.emphasis)}</textarea></div>`;
  el.innerHTML = `<div class="modes">${modeBtn('own', '用企业自己的文案', single ? '贴一篇，不改字，只分段、配画面、配音，照样做合规检查。' : '贴几篇就出几条。不改字，只分段、配画面、配音，照样做合规检查。')}${modeBtn('ref', '参考一篇文案仿写', '可以是别家的爆款。先拆出骨架给你看，再按骨架给这个产品写新的。')}${modeBtn('ai', 'AI 按产品资料写', '只用产品资料，开头和结构轮换，避开文案库里说过的。')}</div>${body}${emph}`;
  if (!el._bound) bindCopy(el, C, single);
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
      try { const r = await api('POST', '/api/skeleton', { text: C.refText }); C.skeleton = r.skeleton; rerender(); if (r.mock) toast('模拟模式：骨架是按句子粗分的，填 Key 后由 AI 真实拆解', 4000); }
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
  $('#bCountOwn').textContent = `用企业自己的文案：${n} 篇 → ${n} 条`;
  const count = own ? n : +segVal('bCount');
  $('#bEst').textContent = `${count} 条 · 分配到 ${$$('[data-bacc]:checked').length} 个账号`;
  if (!$('#bCopy').innerHTML) renderCopy($('#bCopy'), CB, false);
}
$('#bProduct').onchange = renderBatchCfg;
$('#bNature').addEventListener('click', e => { const b = e.target.closest('.pick'); if (!b) return; $$('#bNature .pick').forEach(x => x.setAttribute('aria-pressed', x === b)); renderBatchCfg(); });
$('#bAccs').addEventListener('change', renderBatchCfg);
$('#bCount').addEventListener('segchange', renderBatchCfg);

$('#bGen').onclick = async () => {
  const accountIds = $$('[data-bacc]:checked').map(c => c.dataset.bacc);
  if (!accountIds.length) return toast('至少选一个发布账号');
  if (CB.mode === 'own' && !CB.scripts.some(x => x.trim())) return toast('先贴企业文案');
  if (CB.mode === 'ref' && !CB.skeleton) return toast('先拆解参考文案的骨架');
  const params = { ...copyBody(CB), productId: $('#bProduct').value, nature: $('#bNature [aria-pressed="true"]').dataset.n, band: segVal('bBand'), count: +segVal('bCount'), accountIds,
    voices: $('#bVoiceMix').checked ? VOICES.slice(0, 3).map(v => v[0]) : [$('#bVoice').value] };
  const b = $('#bGen'); b.disabled = true; const old = b.textContent; b.textContent = CB.mode === 'own' ? '正在分段、检查、配画面…' : 'AI 正在写文案、配画面…';
  try {
    const r = await api('POST', '/api/batch', params);
    BT = { items: r.items, params, open: -1 };
    $('#bGap').textContent = r.gap; $('#bGap').classList.toggle('hide', !r.gap);
    if (r.skipped.length) toast(`没上架这个产品的账号没有分到：${r.skipped.join('、')}`, 5000); else if (r.mock && CB.mode !== 'own') toast('模拟模式，文案是示例');
    renderBatchResult(); $('#bResult').scrollIntoView({ behavior: 'smooth' });
    b.textContent = '重新生成这一批';
  } catch (e) { toast(e.message, 6000); b.textContent = old; }
  b.disabled = false;
};

function issuesHtml(p) { return p.issues?.length ? `<div class="small" style="color:var(--seal);margin-top:2px">${p.issues.map(esc).join('；')}</div>` : ''; }
function renderBatchResult() {
  const box = $('#bResult');
  if (!BT.items.length) { box.innerHTML = ''; return; }
  const ref = BT.params.mode === 'ref', own = BT.params.mode === 'own';
  const accOpts = sel => S.accounts.filter(a => BT.params.accountIds.includes(a.id)).map(a => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${esc(accName(a.id))}</option>`).join('');
  const rows = BT.items.map((it, i) => {
    const check = it.red.length ? `<span class="ov r" title="${esc(it.red.join('；'))}">${it.red.length} 处高风险</span>` : it.amber.length ? `<span class="ov a" title="${esc(it.amber.join('；'))}">${it.amber.length} 处提醒</span>` : '<span class="ov g">通过</span>';
    const strip = `<div class="strip2">${it.segments.map(s => { const m = mat(s.materialId); return `<i ${m ? `style="background-image:url('${thumbUrl(m)}')"` : ''} title="${esc(s.text)}"></i>`; }).join('')}</div>`;
    const row = `<tr><td><input type="checkbox" data-keep="${i}" ${it.keep ? 'checked' : ''} aria-label="保留第 ${i + 1} 条"></td><td class="num">${i + 1}</td>
      <td class="headcell">${esc(it.paragraphs[0]?.text || '')}<div class="small muted">${esc(it.title || '')}</div></td>
      <td><select data-bacc2="${i}" style="width:auto;font-size:12px;padding:3px 6px">${accOpts(it.account)}</select></td>
      <td class="num">${it.secs} 秒</td><td>${strip}</td>
      <td><span class="ov ${lvl(it.shotOverlap.v)}" title="和${esc(it.shotOverlap.with)}最像">${pct(it.shotOverlap.v)}</span></td>
      <td><span class="ov ${lvl(it.textSim.v)}" title="和${esc(it.textSim.with)}最像">${pct(it.textSim.v)}</span></td>
      ${ref ? `<td><span class="ov ${it.refSim >= 0.4 ? 'a' : 'g'}">${pct(it.refSim)}</span></td>` : ''}
      <td>${check}</td>
      <td class="nw"><button class="btn tiny" data-open="${i}">${BT.open === i ? '收起' : '详情'}</button> ${own ? '' : `<button class="btn tiny" data-rewrite="${i}">重写</button> `}<button class="btn tiny" data-reshot="${i}">换一组画面</button></td></tr>`;
    if (BT.open !== i) return row;
    const hasIssue = it.paragraphs.some(p => p.issues?.length);
    return row + `<tr class="detail"><td></td><td colspan="${ref ? 10 : 9}">
      <div class="small muted" style="margin-bottom:8px">${own ? '企业文案，可以直接改字。' : ''}改完点「保存修改」会重新配画面、重新检查。段落作用决定配哪类画面，判断错了可以改。</div>
      ${it.paragraphs.map((p, k) => `<div class="pe" style="grid-template-columns:110px 1fr"><select data-brole="${i}:${k}">${roleOpts(p.role)}</select><div><textarea class="plain ${p.issues?.length ? 'bad' : ''}" rows="2" data-bp="${i}:${k}">${esc(p.text)}</textarea>${issuesHtml(p)}</div></div>`).join('')}
      <div class="row" style="margin:6px 0 12px">${hasIssue ? `<button class="btn tiny" data-fixi="${i}">合规改写（只改标红的句子）</button>` : ''}<button class="btn tiny primary" data-savei="${i}">保存修改</button></div>
      ${it.segments.map((s, k) => { const m = mat(s.materialId); return `<div class="srow"><div class="sth" style="${m ? `background-image:url('${thumbUrl(m)}')` : ''}">${m ? '' : '纯色底'}</div><div><span class="role">${esc(s.role)}</span>${esc(s.text)}<div class="small muted">${m ? `${catName(m.cat)}${m.sub ? ' / ' + esc(m.sub) : ''} · ${esc(m.name)}` : '没找到合适的素材，用纯色底'}</div>${s.weak ? `<div class="small" style="color:var(--amber)">画面不对口：${esc(s.weak)}</div>` : ''}</div><div class="row"><button class="btn tiny" data-pickb="${i}:${k}">换画面</button>${s.weak ? `<button class="btn tiny" data-aib="${i}:${k}">AI 生成</button>` : ''}</div></div>`; }).join('')}
    </td></tr>`;
  }).join('');
  const kept = BT.items.filter(x => x.keep);
  const weak = BT.items.flatMap((it, i) => it.keep ? it.segments.map((s, k) => ({ it, i, k, s })).filter(x => x.s.weak) : []);
  const secs = kept.reduce((a, x) => a + x.secs, 0), chars = kept.reduce((a, x) => a + x.paragraphs.map(p => p.text).join('').length, 0);
  box.innerHTML = (weak.length ? `<div class="banner" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:12px"><span>勾选的视频里有 <b>${weak.length}</b> 句画面不对口（素材库里没有合适的，先用别的画面顶上了）。可以用 AI 补，先看首帧再决定。</span><button class="btn primary" id="bAiGaps">AI 补这 ${weak.length} 句的画面</button></div>` : '') + `<div class="batch-head"><div><h3>这一批：${BT.items.length} 条</h3><div class="small muted">镜头重合：和本批其它视频、已出片视频比，用了多少相同的镜头（产品素材不算）。文案相似：和文案库、本批其它文案比。${ref ? '参考相似：和参考文案比，超过 40% 就像搬运了。' : ''}超过 60% 或有高风险的默认不勾选，你可以自己决定。</div></div></div>
    <table class="batch"><thead><tr><th></th><th>#</th><th>开头</th><th>发到</th><th>约</th><th>画面</th><th>镜头重合</th><th>文案相似</th>${ref ? '<th>参考相似</th>' : ''}<th>检查</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    <div class="sticky-foot"><div class="nums"><div><small>已勾选</small><b>${kept.length} 条</b></div><div><small>总时长约</small><b>${Math.floor(secs / 60)} 分 ${secs % 60} 秒</b></div><div><small>配音费用约</small><b>¥${(chars * 2 / 10000 * 0.8).toFixed(2)}</b></div></div>
    <button class="btn primary" id="bRender" ${kept.length ? '' : 'disabled'}>合成勾选的 ${kept.length} 条</button></div>`;
}
async function replan(i, opts = {}) {
  const keeps = BT.items.map(x => x.keep);
  const r = await api('POST', '/api/batch/replan', { ...BT.params, items: BT.items, index: i, keeps, ...opts });
  BT.items = r.items; renderBatchResult();
}
$('#bResult').addEventListener('change', e => {
  const k = e.target.closest('[data-keep]'); if (k) { BT.items[+k.dataset.keep].keep = k.checked; return renderBatchResult(); }
  const a = e.target.closest('[data-bacc2]'); if (a) { BT.items[+a.dataset.bacc2].account = a.value; return; }
  const r = e.target.closest('[data-brole]'); if (r) { const [i, j] = r.dataset.brole.split(':').map(Number); BT.items[i].paragraphs[j].role = r.value; }
});
$('#bResult').addEventListener('input', e => { const t = e.target.closest('[data-bp]'); if (t) { const [i, k] = t.dataset.bp.split(':').map(Number); BT.items[i].paragraphs[k].text = t.value; } });
$('#bResult').addEventListener('click', async e => {
  const o = e.target.closest('[data-open]'); if (o) { BT.open = BT.open === +o.dataset.open ? -1 : +o.dataset.open; return renderBatchResult(); }
  const ab = e.target.closest('[data-aib]');
  if (ab) { const [i, k] = ab.dataset.aib.split(':').map(Number); return openScenes([batchGap(BT.items[i], k)]); }
  if (e.target.closest('#bAiGaps')) return openScenes(BT.items.flatMap(it => it.keep ? it.segments.map((s, k) => s.weak ? batchGap(it, k) : null).filter(Boolean) : []));
  const pk = e.target.closest('[data-pickb]');
  if (pk) {
    const [i, k] = pk.dataset.pickb.split(':').map(Number), it = BT.items[i];
    return openPicker({ seg: it.segments[k], productId: BT.params.productId, account: it.account, onPick: id => { it.segments[k].materialId = id; it.segments[k].start = 0; it.segments[k].weak = ''; replan(i, { keepShots: true }).catch(err => toast(err.message, 5000)); } });
  }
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
      else { await replan(+btn.dataset.savei); toast('已保存，重新配了画面'); }
    } catch (err) { toast(err.message, 5000); btn.disabled = false; }
    return;
  }
  if (e.target.closest('#bRender')) {
    const kept = BT.items.filter(x => x.keep), risky = kept.filter(x => x.red.length);
    if (risky.length && !confirm(`勾选的视频里有 ${risky.length} 条有高风险提醒：\n\n${risky.map(x => '· ' + (x.paragraphs[0]?.text || '').slice(0, 16) + '…：' + x.red.join('；')).join('\n')}\n\n确认仍然合成吗？会记录这次确认。`)) return;
    try {
      const p = S.products.find(x => x.id === BT.params.productId);
      const prefix = (p?.short || '科普') + '_' + new Date().toLocaleDateString('zh-CN', { month: '2-digit', day: '2-digit' }).replace('/', '');
      const r = await api('POST', '/api/render/batch', { productId: BT.params.productId, nature: BT.params.nature, titlePrefix: prefix, items: kept });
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
  if (r.mock) toast('模拟模式：只是把违规词删掉或替换，填 Key 后由 AI 改写', 4000);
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
$('#sGo').onclick = async () => {
  if (CSg.mode === 'own' && !CSg.scripts[0]?.trim()) return toast('先贴企业文案');
  if (CSg.mode === 'ref' && !CSg.skeleton) return toast('先拆解参考文案的骨架');
  const b = $('#sGo'), old = b.textContent; b.disabled = true; b.textContent = CSg.mode === 'own' ? '正在分段、检查…' : 'AI 正在写…';
  try {
    const r = await api('POST', '/api/scripts', { ...copyBody(CSg), productId: $('#sProduct').value, nature: sNature(), band: segVal('sBand'), count: 3 });
    SD.versions = r.versions; pickVersion(0); $('#sEdit').classList.remove('hide'); $('#sEdit').scrollIntoView({ behavior: 'smooth' });
    if (r.mock && CSg.mode !== 'own') toast('模拟模式，文案是示例');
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
  $('#sParas').innerHTML = SD.paragraphs.map((p, i) => `<div class="pe"><select data-srole="${i}" aria-label="段落作用">${roleOpts(p.role)}</select>
    <div><textarea class="plain ${p.issues?.length ? 'bad' : ''}" rows="2" data-sp="${i}">${esc(p.text)}</textarea>${issuesHtml(p)}${p.changed ? `<div class="small" style="color:var(--pine)">已合规改写，原文：${esc(p.before)}</div>` : ''}</div>
    <div class="tools"><button class="btn tiny" data-rw="oral" data-i="${i}">更口语</button><button class="btn tiny" data-rw="short" data-i="${i}">缩短</button><button class="btn tiny" data-rw="alt" data-i="${i}">换说法</button><button class="btn tiny" data-del="${i}">删除</button></div></div>`).join('') +
    (anyIssue ? `<div class="row"><button class="btn" id="sFixAll">合规改写（只改标红的句子）</button></div>` : '');
  scheduleCheck();
}
$('#sParas').addEventListener('input', e => { const t = e.target.closest('[data-sp]'); if (t) { SD.paragraphs[+t.dataset.sp].text = t.value; scheduleCheck(); } });
$('#sParas').addEventListener('change', e => { const r = e.target.closest('[data-srole]'); if (r) SD.paragraphs[+r.dataset.srole].role = r.value; });
$('#sParas').addEventListener('click', async e => {
  const d = e.target.closest('[data-del]'); if (d) { SD.paragraphs.splice(+d.dataset.del, 1); return renderParas(); }
  if (e.target.closest('#sFixAll')) { try { const n = await fixParagraphs(SD.paragraphs, $('#sProduct').value); renderParas(); toast(`改写了 ${n} 句，绿字是原文`); } catch (err) { toast(err.message, 5000); } return; }
  const rw = e.target.closest('[data-rw]');
  if (rw) { rw.disabled = true; const i = +rw.dataset.i; try { const r = await api('POST', '/api/rewrite', { text: SD.paragraphs[i].text, mode: rw.dataset.rw, productId: $('#sProduct').value }); if (r.mock) toast('模拟模式下不会改写，填写 Key 后可用'); SD.paragraphs[i].text = r.text; renderParas(); } catch (err) { toast(err.message, 5000); rw.disabled = false; } }
});
$('#sAddPara').onclick = () => { SD.paragraphs.push({ role: '痛点', text: '' }); renderParas(); };
$('#sSaveLib').onclick = async () => { try { await api('POST', '/api/library', { paragraphs: SD.paragraphs, productId: $('#sProduct').value, nature: sNature() }); toast('已存进文案库'); refresh(); } catch (e) { toast(e.message); } };
let ckT; function scheduleCheck() { clearTimeout(ckT); ckT = setTimeout(runCheck, 350); }
async function runCheck() {
  const text = SD.paragraphs.map(p => p.text).join('');
  const r = await api('POST', '/api/check', { text, paragraphs: SD.paragraphs, productId: $('#sProduct').value, nature: sNature() });
  SD.checks = r.items;
  const n = text.replace(/\s/g, '').length, sv = r.sim.v;
  $('#sChecks').innerHTML = `<li class="ok">全文 ${n} 字，配音约 ${Math.round(n / 4.5)} 秒</li>` +
    (sv >= 0.6 ? `<li class="amber">和文案库里的一条很像（${pct(sv)}）<small>「${esc(r.sim.with)}…」平台可能判为同质化，建议换个开头或说法</small></li>` : `<li class="ok">和文案库最像的一条相似度 ${pct(sv)}</li>`) +
    r.items.map(c => `<li class="${c.level}">${esc(c.title)}<small>${esc(c.detail || '')}${c.law ? '　依据：' + esc(c.law) : ''}</small></li>`).join('');
}
$('#toStep2').onclick = async () => { if (!SD.paragraphs.some(p => p.text.trim())) return toast('先写点文案'); await assignShots(); goStep(2); };
$('#sReassign').onclick = assignShots;
async function assignShots() { const r = await api('POST', '/api/assign', { paragraphs: SD.paragraphs.filter(p => p.text.trim()), productId: $('#sProduct').value, account: $('#sAccount').value }); SD.segments = r.segments; renderShots(); }
function renderShots() {
  $('#sShots').innerHTML = SD.segments.map((s, k) => { const m = mat(s.materialId); return `<div class="srow"><div class="sth" style="${m ? `background-image:url('${thumbUrl(m)}')` : ''}">${m ? '' : '纯色底'}</div><div><span class="role">${esc(s.role)}</span>${esc(s.text)}<div class="small muted">${m ? `${catName(m.cat)}${m.sub ? ' / ' + esc(m.sub) : ''} · ${esc(m.name)}` : '没找到合适的素材，用纯色底'}</div>${s.weak ? `<div class="small" style="color:var(--amber)">画面不对口：${esc(s.weak)}</div>` : ''}</div><div class="row"><button class="btn tiny" data-pick="${k}">换画面</button>${s.weak ? `<button class="btn tiny" data-ais="${k}">AI 生成</button>` : ''}</div></div>`; }).join('');
  const n = SD.segments.filter(s => s.weak).length;
  $('#sAiAll').classList.toggle('hide', !n); $('#sAiAll').textContent = `AI 补没对口的 ${n} 句`;
}
const singleGap = k => ({ seg: SD.segments[k], productId: $('#sProduct').value, onDone: mid => { if (SD.segments[k]) { Object.assign(SD.segments[k], { materialId: mid, start: 0, weak: '' }); renderShots(); } } });
$('#sAiAll').onclick = () => openScenes(SD.segments.map((s, k) => s.weak ? singleGap(k) : null).filter(Boolean));
$('#sShots').onclick = e => { const ai = e.target.closest('[data-ais]'); if (ai) return openScenes([singleGap(+ai.dataset.ais)]); const b = e.target.closest('[data-pick]'); if (!b) return; const k = +b.dataset.pick; openPicker({ seg: SD.segments[k], productId: $('#sProduct').value, account: $('#sAccount').value, onPick: id => { SD.segments[k].materialId = id; SD.segments[k].start = 0; SD.segments[k].weak = ''; renderShots(); } }); };
$('#toStep3').onclick = () => goStep(3);
$('#toStep4').onclick = () => goStep(4);
$('#sListen').onclick = async () => { $('#sListenMsg').textContent = '生成中…'; try { const r = await api('POST', '/api/test/tts', { text: SD.segments[0]?.text || SD.paragraphs[0]?.text || '你好', voice: $('#sVoice').value }); $('#sAudio').src = r.url; $('#sAudio').classList.remove('hide'); $('#sAudio').play(); $('#sListenMsg').textContent = ''; } catch (e) { $('#sListenMsg').textContent = e.message; } };
function renderSummary() {
  const text = SD.paragraphs.map(p => p.text).join(''), n = text.replace(/\s/g, '').length;
  const withM = SD.segments.filter(s => s.materialId).length, reds = SD.checks.filter(c => c.level === 'red');
  $('#sSummary').innerHTML = `<table class="plain"><tbody><tr><td>时长约</td><td>${Math.round(n / 4.5)} 秒，${SD.segments.length} 个镜头（素材 ${withM} 个，纯色底 ${SD.segments.length - withM} 个）</td></tr><tr><td>发到</td><td>${esc(accName($('#sAccount').value)) || '暂不指定'}</td></tr><tr><td>配音</td><td>${esc(VOICES.find(v => v[0] === $('#sVoice').value)?.[1] || '')}，费用约 ¥${(n * 2 / 10000 * 0.8).toFixed(3)}</td></tr></tbody></table>` +
    (reds.length ? `<ul class="ck-list" style="margin-top:10px">${reds.map(c => `<li class="red">${esc(c.title)}</li>`).join('')}</ul><label class="row small" style="margin-top:6px"><input type="checkbox" id="sRiskOk" style="width:auto">我知道有上面这些风险，仍然出片（会记录这次确认）</label>` : '<div class="small" style="color:var(--pine);margin-top:8px">发布前检查没有高风险。</div>');
  if (!$('#sTitle').value) { const p = S.products.find(x => x.id === $('#sProduct').value); $('#sTitle').value = (p?.short || '') + (SD.paragraphs[0]?.text || '').slice(0, 12); }
}
$('#sRender').onclick = async () => {
  const reds = SD.checks.filter(c => c.level === 'red');
  if (reds.length && !$('#sRiskOk')?.checked) return toast('有高风险提醒，请先勾选确认，或回到第 1 步改文案');
  try {
    const j = await api('POST', '/api/render', { title: $('#sTitle').value, productId: $('#sProduct').value, nature: sNature(), voice: $('#sVoice').value, account: $('#sAccount').value, paragraphs: SD.paragraphs.filter(p => p.text.trim()), segments: SD.segments, confirmedRisk: reds.length ? { at: Date.now(), items: reds.map(c => c.title) } : null });
    SD.jobId = j.id; toast('已开始合成'); pollSingle();
  } catch (e) { toast(e.message, 5000); }
};
async function pollSingle() {
  const j = await api('GET', '/api/job?id=' + SD.jobId);
  if (!j) return;
  $('#sPreview').innerHTML = j.status === 'done' ? `<video src="/outputs/${encodeURIComponent(j.output)}" controls playsinline style="width:100%;max-width:320px;aspect-ratio:9/16;background:#000;border-radius:8px"></video><div class="row" style="margin-top:8px"><a class="btn" href="/outputs/${encodeURIComponent(j.output)}?dl=1">下载</a><button class="btn" onclick="go('videos')">去成片页</button></div>`
    : j.status === 'failed' ? `<div class="err">${esc(j.error)}</div>` : `<div>${esc(j.step || '排队中')}</div><div class="pbar" style="width:100%;background:var(--pine-soft);margin-top:8px"><i style="width:${j.progress || 0}%"></i></div>`;
  if (j.status === 'queued' || j.status === 'running') setTimeout(pollSingle, 1500); else refresh();
}
$('#sNew').onclick = () => { Object.assign(SD, { versions: [], paragraphs: [], segments: [], checks: [], max: 1, jobId: null }); $('#sEdit').classList.add('hide'); $('#sTitle').value = ''; $('#sPreview').textContent = '合成后在这里播放。'; goStep(1); };

/* =========================================================
   成片与审看
   ========================================================= */
function renderVideos() {
  const fa = $('#vAccount').value, list = S.jobs.filter(j => !fa || j.account === fa);
  $('#vCount').textContent = `${list.length} 条`;
  const rv = S.jobs.filter(j => j.review === 'pending' && j.status === 'done');
  $('#reviewBox').innerHTML = rv.length ? `<div class="panel" style="margin-bottom:18px"><div class="spread"><div><h3>出片审看：${rv.length} 条待看</h3><p class="hint" style="margin:0">当前是「${{ all: '全检，每条都看', sample: '抽检，每批看 ' + S.config.review.n + ' 条', none: '不审看' }[S.config.review.mode]}」，可在设置里改。看完点通过或退回。</p></div></div>
    <div class="vgrid" style="margin-top:12px">${rv.map(j => `<div class="vcard"><video src="/outputs/${encodeURIComponent(j.output)}" controls preload="metadata" playsinline></video><b>${esc(j.title)}</b><div class="small muted">${esc(accName(j.account))}</div><div class="row" style="margin-top:8px"><button class="btn tiny primary" data-rv="passed" data-id="${j.id}">通过</button><button class="btn tiny" data-rv="returned" data-id="${j.id}">退回</button></div></div>`).join('')}</div></div>` : '';
  $('#vGrid').innerHTML = list.length ? list.map(j => {
    const media = j.status === 'done' ? `<video src="/outputs/${encodeURIComponent(j.output)}" controls preload="metadata" playsinline></video>`
      : `<div class="ph">${j.status === 'failed' ? '<span>合成失败</span>' : `<span>${esc(j.step || '排队中')}</span><div class="pbar"><i style="width:${j.progress || 0}%"></i></div>`}</div>`;
    const rvTag = j.review === 'pending' ? '<span class="flag a">待审看</span>' : j.review === 'passed' ? '<span class="flag g">已审看</span>' : j.review === 'returned' ? '<span class="flag r">已退回</span>' : '';
    return `<div class="vcard">${media}<b title="${esc(j.title)}">${esc(j.title)}</b><div class="small muted">${new Date(j.createdAt).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}${j.duration ? ' · ' + j.duration + ' 秒' : ''}${j.mock ? ' · 模拟' : ''}</div>${j.account ? `<div class="small muted">${esc(accName(j.account))}</div>` : ''}${rvTag}${j.error ? `<div class="err">${esc(j.error)}</div>` : ''}
      <div class="row" style="margin-top:8px">${j.status === 'done' ? `<a class="btn tiny" href="/outputs/${encodeURIComponent(j.output)}?dl=1">下载</a>` : ''}<button class="btn tiny" data-deljob="${j.id}">删除</button></div></div>`;
  }).join('') : '<div class="empty" style="grid-column:1/-1">还没有成片。去「批量生产」或「单条精做」出第一条。</div>';
  if (S.jobs.some(j => j.status === 'queued' || j.status === 'running')) { clearTimeout(renderVideos._t); renderVideos._t = setTimeout(async () => { const s = await api('GET', '/api/state'); S.jobs = s.jobs; renderVideos(); }, 1500); }
}
$('#vAccount').onchange = renderVideos;
$('#page-videos').addEventListener('click', async e => {
  const r = e.target.closest('[data-rv]'); if (r) { let note = ''; if (r.dataset.rv === 'returned') { note = prompt('退回原因（可不填）：') ?? ''; } await api('POST', '/api/review', { id: r.dataset.id, result: r.dataset.rv, note }); toast(r.dataset.rv === 'passed' ? '已通过' : '已退回'); return refresh(); }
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
function assetCard(m, { pick, info } = {}) {
  const u = USAGE[m.id] || { n: 0, days: 99 };
  const vid = m.type === 'video' ? `/media/${encodeURIComponent(m.file)}#t=${(m.clipStart || 0).toFixed(1)},${((m.clipStart || 0) + (m.duration || 0)).toFixed(1)}` : '';
  const cool = info ? info.coolDays !== null && info.coolDays !== undefined : u.days < 7;
  const ago = d => d < 1 ? '今天' : `${Math.round(d)} 天前`;
  const coolText = info ? (info.coolDays !== null && info.coolDays !== undefined ? `这个账号${ago(info.coolDays)}用过` : '') : (u.days < 7 ? `${ago(u.days)}用过` : '');
  return `<div class="mcard ${sel.has(m.id) ? 'sel' : ''}"><div class="pic" ${vid ? `data-vid="${vid}"` : ''} style="background-image:url('${thumbUrl(m)}')">${pick ? '' : `<input type="checkbox" data-sel="${m.id}" ${sel.has(m.id) ? 'checked' : ''} aria-label="选择">`}${cool ? `<span class="cool" title="${esc(coolText)}">冷却中</span>` : ''}<span class="ori">${m.orient === 'h' ? '横屏' : '竖屏'}</span><span class="dur">${m.type === 'video' ? m.duration + ' 秒' : '图片'}</span></div>
    <div class="in"><div class="path">${catName(m.cat)}${m.sub ? ' / ' + esc(m.sub) : ''}${m.animal ? ' · ' + esc(m.animal) : ''}${m.productId ? ' · ' + esc(S.products.find(p => p.id === m.productId)?.short || '') : ''}</div>
      <div title="${esc(m.name)}" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(m.name)}</div>
      <div>${esc(m.source || '')} · 用过 ${info ? info.used : u.n} 次</div>${(m.tags || []).length ? `<div>${m.tags.slice(0, 4).map(t => `<span class="tg">${esc(t)}</span>`).join('')}</div>` : ''}
      ${coolText ? `<div style="color:var(--amber)">${esc(coolText)}</div>` : ''}${info && !info.animalOk ? '<div style="color:var(--seal)">动物和产品不符</div>' : ''}
      ${pick ? `<button class="btn tiny primary" style="margin-top:6px" data-use="${m.id}">用这段</button>` : ''}</div></div>`;
}
function renderAssets() {
  USAGE = usageOf();
  const ok = S.materials.filter(m => m.status === 'ok'), pend = S.materials.filter(m => m.status === 'pending'), u = USAGE;
  const gap = S.gaps[0];
  $('#aKpis').innerHTML = `<div class="kpi"><small>可用素材</small><b>${ok.length} 段</b><span class="small muted">长视频切开后按段算</span></div>
    <div class="kpi"><small>待确认</small><b style="color:${pend.length ? 'var(--amber)' : 'inherit'}">${pend.length} 段</b><span class="small muted">确认后才会被用来出片</span></div>
    <div class="kpi"><small>最缺的</small><b>${gap ? esc(gap.sub || gap.catName) + (gap.animal ? ' · ' + gap.animal : '') : '暂时不缺'}</b><span class="small muted">${gap ? `近 14 天用了 ${gap.used} 次，只有 ${gap.have} 段` : '按最近 14 天的使用情况算'}</span></div>
    <div class="kpi"><small>近 7 天用过</small><b>${ok.filter(m => (u[m.id]?.days ?? 99) < 7).length} 段</b><span class="small muted">同一账号会尽量避开</span></div>`;
  const cnt = (c, s) => ok.filter(m => m.cat === c && (s === undefined || m.sub === s)).length;
  $('#tree').innerHTML = `<button data-c="all" aria-current="${cur.cat === 'all'}">全部 <span>${ok.length}</span></button><button data-c="pending" class="pend" aria-current="${cur.cat === 'pending'}">待确认 <span class="pend">${pend.length}</span></button><hr>` +
    S.cats.map(c => `<button data-c="${c.id}" aria-current="${cur.cat === c.id && !cur.sub}">${c.name} <span>${cnt(c.id)}</span></button>` + (cur.cat === c.id ? [...c.subs, ''].map(s => (s || cnt(c.id, '')) ? `<button class="sub" data-c="${c.id}" data-s="${s || '_none'}" aria-current="${cur.sub === (s || '_none')}">${s || '未分小类'} <span>${cnt(c.id, s)}</span></button>` : '').join('') : '')).join('') +
    `<hr><button data-c="off" aria-current="${cur.cat === 'off'}">已停用 <span>${S.materials.filter(m => m.status === 'off').length}</span></button>`;
  if (cur.cat === 'pending') return renderPending();
  const fa = $('#fAnimal').value, fp = $('#fProduct').value, fs = $('#fSource').value, fo = $('#fOri').value, q = $('#fSearch').value.trim(), sort = $('#fSort').value;
  const list = S.materials.filter(m => cur.cat === 'off' ? m.status === 'off' : m.status === 'ok' && (cur.cat === 'all' || m.cat === cur.cat) && (!cur.sub || (cur.sub === '_none' ? !m.sub : m.sub === cur.sub)))
    .filter(m => (!fa || m.animal === fa) && (!fp || m.productId === fp) && (!fs || m.source === fs) && (!fo || m.orient === fo) && (!q || m.name.includes(q) || (m.tags || []).some(t => t.includes(q))))
    .sort((a, b) => sort === 'least' ? (u[a.id]?.n || 0) - (u[b.id]?.n || 0) : sort === 'most' ? (u[b.id]?.n || 0) - (u[a.id]?.n || 0) : b.createdAt - a.createdAt);
  const title = cur.cat === 'all' ? '全部素材' : cur.cat === 'off' ? '已停用（不会被用来出片）' : catName(cur.cat) + (cur.sub ? ' / ' + (cur.sub === '_none' ? '未分小类' : cur.sub) : '');
  const prodOpt = '<option value="">不属于某个产品</option>' + S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join('');
  $('#libMain').innerHTML = `<div class="spread" style="margin-bottom:10px"><b>${title}</b><span class="small muted">${list.length} 段 · 鼠标放在画面上可以预览</span></div>` +
    (list.length ? `<div class="mgrid">${list.map(m => assetCard(m)).join('')}</div>` : `<div class="empty">${S.materials.length ? '这里还没有素材。' : '素材库是空的。点右上角「上传素材」，先传几段企业实拍。'}</div>`) +
    (sel.size ? `<div class="bulk"><span>已选 ${sel.size} 段</span><select id="bkCat">${catOptions('', '')}</select><button class="btn" id="bkMove">改分类</button><select id="bkAnimal"><option value="">动物不限</option><option>鸡</option><option>鸭</option><option>猪</option></select><button class="btn" id="bkAni">改动物</button><input type="text" id="bkTag" placeholder="加标签"><button class="btn" id="bkAddTag">加</button>${cur.cat === 'off' ? '<button class="btn" id="bkOn">恢复可用</button>' : '<button class="btn" id="bkOff">停用</button>'}<button class="btn" id="bkDel">删除</button><span style="flex:1"></span><button class="btn" id="bkClear">取消选择</button></div>` : '');
  void prodOpt;
}
$('#tree').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; cur = { cat: b.dataset.c, sub: b.dataset.s || '' }; sel.clear(); renderAssets(); });
['#fAnimal', '#fProduct', '#fSource', '#fOri', '#fSort'].forEach(s => $(s).onchange = renderAssets); $('#fSearch').oninput = renderAssets;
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
    else if (t.dataset.ok || t.dataset.no) return confirmPending(t);
    else return;
    sel.clear(); refresh();
  } catch (err) { toast(err.message, 5000); }
});
function renderPending() {
  const l = S.materials.filter(m => m.status === 'pending');
  const prodOpt = sel => '<option value="">不属于某个产品</option>' + S.products.map(p => `<option value="${p.id}" ${p.id === sel ? 'selected' : ''}>${esc(p.short || p.name)}</option>`).join('');
  $('#libMain').innerHTML = `<div class="panel"><h3>待确认（${l.length}）</h3><p class="hint">新上传的素材先放在这里。${S.config.hasKey ? 'AI 看过画面后会给出分类、标签和风险提示，' : '填写 Key 后 AI 会看画面给出分类、标签和风险提示；现在用的是上传时选的分类，'}长视频会建议按镜头切开。你确认后才会被用来出片。</p>
    ${l.map(m => { const a = m.ai || {}, cuts = (a.cuts || []).length; return `<div class="pending-row" data-row="${m.id}"><div class="pic" style="background:#E6ECE8 url('${thumbUrl(m)}') center/cover"></div>
      <div><b>${esc(m.name)}</b><div class="small muted">${esc(m.source)} · ${m.orient === 'h' ? '横屏' : '竖屏'} · ${m.type === 'video' ? m.duration + ' 秒' : '图片'}</div>
        ${a.pending ? '<div class="small" style="margin-top:6px;color:var(--amber)">AI 正在看画面…</div>' : (a.tags || []).length ? `<div style="margin-top:6px;font-size:13px">${S.config.hasKey ? 'AI 看到：' : '标签：'}${a.tags.map(t => `<span class="tg-chip">${esc(t)}</span>`).join(' ')}</div>` : ''}
        ${cuts > 1 ? `<label class="small" style="display:flex;gap:6px;align-items:center;margin-top:6px"><input type="checkbox" data-split checked style="width:auto">这段 ${m.duration} 秒，切成 ${cuts} 个镜头分别入库（推荐，配画面时更灵活）</label>` : ''}
        ${a.note ? `<div class="flag ${a.risk ? 'r' : 'a'}" style="display:inline-block;margin-top:6px;white-space:normal;border-radius:6px">${esc(a.note)}</div>` : ''}${a.error ? `<div class="small muted">AI 没看成：${esc(a.error)}</div>` : ''}</div>
      <div><select data-k="cat">${catOptions(a.cat || m.cat, a.sub || m.sub)}</select>
        <select data-k="animal"><option value="">动物：不限</option>${['鸡', '鸭', '猪'].map(x => `<option ${x === (a.animal || m.animal) ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <select data-k="product">${prodOpt(m.productId)}</select>
        <input type="text" data-k="tags" value="${esc((a.tags || m.tags || []).join(' '))}" placeholder="标签，空格分开" style="margin-bottom:6px;font-size:13px;padding:5px 8px">
        <div class="row"><button class="btn tiny primary" data-ok="${m.id}">${a.risk ? '仍然入库' : '确认入库'}</button><button class="btn tiny" data-no="${m.id}">${a.risk ? '不用（建议）' : '不要了'}</button></div></div></div>`; }).join('') || '<div class="empty">没有待确认的素材。</div>'}</div>`;
  if (l.some(m => m.ai?.pending)) { clearTimeout(renderPending._t); renderPending._t = setTimeout(refresh, 3000); }
}
async function confirmPending(t) {
  const id = t.dataset.ok || t.dataset.no, row = t.closest('[data-row]');
  if (t.dataset.no) { await api('POST', '/api/materials/bulk', { ids: [id], status: 'off' }); toast('已放进「已停用」，不会被用来出片'); return refresh(); }
  const [cat, sub] = row.querySelector('[data-k=cat]').value.split('|');
  const r = await api('POST', '/api/materials/confirm', { id, cat, sub, animal: row.querySelector('[data-k=animal]').value, productId: row.querySelector('[data-k=product]').value, tags: row.querySelector('[data-k=tags]').value.split(/[、,，\s]+/).filter(Boolean), split: !!row.querySelector('[data-split]')?.checked });
  toast(r.split ? `已入库，切成了 ${r.split} 个镜头` : '已入库'); refresh();
}
$('#btnUpload').onclick = () => {
  $('#upModal').innerHTML = `<h3>上传素材</h3><p class="hint" style="margin:0 0 6px">先说清楚这批大概是什么，再选文件。一批里内容不一样也没关系，入库前每段都能再改。</p>
    <label class="f">大致分类</label><select id="upCat"><option value="">不确定，让 AI 判断</option>${catOptions('', '')}</select>
    <label class="f">动物</label><select id="upAnimal"><option value="">不限</option><option>鸡</option><option>鸭</option><option>猪</option></select>
    <label class="f">属于哪个产品（产品类必选）</label><select id="upProd"><option value="">不属于某个产品</option>${S.products.map(p => `<option value="${p.id}">${esc(p.short || p.name)}</option>`).join('')}</select>
    <label class="f">来源</label><select id="upSrc"><option>企业实拍</option><option>网上找的</option><option>AI 生成</option><option>其他</option></select>
    <div class="small muted" style="margin-top:10px">超过 12 秒的视频会自动找镜头切换点，确认时可以选择切开入库。</div>
    <div class="small" id="upProg" style="margin-top:8px"></div>
    <div class="step-foot" style="margin-top:16px"><button class="btn" id="upCancel">取消</button><button class="btn primary" id="upGo">选择文件</button></div>`;
  $('#upBg').classList.add('on');
};
$('#upBg').addEventListener('click', e => { if (e.target.id === 'upBg' || e.target.closest('#upCancel')) $('#upBg').classList.remove('on'); if (e.target.closest('#upGo')) $('#fileInput').click(); });
$('#fileInput').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return;
  const [cat, sub] = ($('#upCat').value || '|').split('|');
  let ok = 0;
  for (const [i, f] of files.entries()) {
    $('#upProg').textContent = `正在上传 ${i + 1}/${files.length}：${f.name}`;
    const q = new URLSearchParams({ name: f.name, cat, sub, animal: $('#upAnimal').value, productId: $('#upProd').value, source: $('#upSrc').value });
    try { const r = await fetch('/api/materials?' + q, { method: 'PUT', body: f }); const j = await r.json(); if (!r.ok) throw new Error(j.error); ok++; } catch (err) { toast(`${f.name}：${err.message}`, 5000); }
  }
  $('#upBg').classList.remove('on'); cur = { cat: 'pending', sub: '' }; toast(`上传完成 ${ok}/${files.length}，请在「待确认」里确认`); refresh();
};

/* =========================================================
   设置
   ========================================================= */
function renderSettings() {
  const c = S.config;
  $('#setKey').placeholder = c.hasKey ? c.apiKey : 'sk-…'; $('#setKey').value = '';
  $('#setText').value = c.textModel; $('#setTts').value = c.ttsModel; $('#setVision').value = c.visionModel || 'qwen-vl-plus'; $('#setAsr').value = c.asrModel || 'qwen3-asr-flash';
  $('#setFont').value = c.font; $('#setFontsDir').value = c.fontsDir || ''; $('#setFfmpeg').value = c.ffmpeg; $('#setFfprobe').value = c.ffprobe;
  $('#setReview').value = c.review.mode; $('#setReviewN').value = c.review.n;
  $('#setT2i').value = c.t2iModel || 'wan2.6-t2i'; $('#setI2v').value = c.i2vModel || 'wan2.6-i2v-flash'; $('#setPFrame').value = c.prices.frame; $('#setPScene').value = c.prices.scenePerSec;
  $('#aiSpend').textContent = `本月 AI 场景花费（估算）：¥${(S.aiSpend || 0).toFixed(2)}`;
  const opts = sel => S.cats.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${x.name}</option>`).join('');
  $('#mapRows').innerHTML = S.roles.map(r => `<tr><td><b>${r.name}</b></td><td><select data-map1="${r.key}" style="width:auto">${opts(c.map[r.key][0])}</select></td><td><select data-map2="${r.key}" style="width:auto">${opts(c.map[r.key][1])}</select></td><td class="small muted">${esc(S.mapNotes[r.key] || '')}</td></tr>`).join('');
}
async function saveCfg() {
  const map = {}; S.roles.forEach(r => { map[r.key] = [$(`[data-map1="${r.key}"]`).value, $(`[data-map2="${r.key}"]`).value]; });
  await api('POST', '/api/config', { apiKey: $('#setKey').value, voice: $('#setVoice').value, textModel: $('#setText').value, ttsModel: $('#setTts').value, visionModel: $('#setVision').value, asrModel: $('#setAsr').value, t2iModel: $('#setT2i').value, i2vModel: $('#setI2v').value, prices: { frame: $('#setPFrame').value, scenePerSec: $('#setPScene').value }, font: $('#setFont').value, fontsDir: $('#setFontsDir').value, ffmpeg: $('#setFfmpeg').value, ffprobe: $('#setFfprobe').value, map, review: { mode: $('#setReview').value, n: $('#setReviewN').value } });
  toast('已保存'); await refresh();
}
$$('[data-savecfg]').forEach(b => b.onclick = saveCfg);
$('#btnClearKey').onclick = async () => { if (!confirm('清除 API Key？')) return; await api('POST', '/api/config', { clearKey: true }); refresh(); };
$('#btnTestText').onclick = async () => { $('#testOut').textContent = '测试中…'; try { if ($('#setKey').value) await saveCfg(); const r = await api('POST', '/api/test/text'); $('#testOut').textContent = '文案接口正常，AI 回复：' + r.reply; } catch (e) { $('#testOut').textContent = e.message; } };
$('#btnTestTts').onclick = async () => { $('#testOut').textContent = '生成试听中…'; try { if ($('#setKey').value) await saveCfg(); const r = await api('POST', '/api/test/tts', { text: '养鸡的朋友注意了，这几天降温，有三件事今天就要做。', voice: $('#setVoice').value }); const a = $('#ttsAudio'); a.src = r.url; a.classList.remove('hide'); a.play(); $('#testOut').textContent = '配音接口正常'; } catch (e) { $('#testOut').textContent = e.message; } };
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
    if (g.skip || g.alone || g.from !== 'material' || !g.fromMaterialId || g.sceneId) continue;
    const key = `${g.cat}|${g.sub}|${g.fromMaterialId}`;
    if (lead[key] !== undefined) g.shareWith = lead[key]; else lead[key] = g.i;
  }
}
const isFollower = g => g.shareWith !== null && g.shareWith !== undefined;
const estSecs = t => Math.min(10, Math.max(3, Math.ceil(String(t).replace(/\s/g, '').length / 4.5) + 1));
// gaps: [{ seg, productId, onDone(materialId) }]
async function openScenes(gaps) {
  const prods = id => S.materials.filter(m => m.status === 'ok' && m.cat === 'product' && m.productId === id);
  SC.open = true; SC.scenes = {};
  SC.gaps = gaps.map((g, i) => {
    const p = S.products.find(x => x.id === g.productId), ani = (p?.animals || '').match(/鸡|鸭|猪/)?.[0] || '';
    const cat = g.seg.want?.cat || 'farm', useProd = cat === 'product' && prods(g.productId).length;
    return { ...g, i, cat, sub: g.seg.want?.sub || '', animal: cat === 'product' ? '' : ani, prompt: '', motion: '', duration: estSecs(g.seg.text), from: useProd ? 'material' : 'ai', fromMaterialId: useProd ? prods(g.productId)[0].id : '', state: 'describing', sceneId: null, skip: false };
  });
  regroup();
  $('#drawer').classList.add('on'); $('#dBg').classList.add('on'); drawScenes();
  await Promise.all(SC.gaps.map(async g => {
    try { const d = await api('POST', '/api/scene/describe', { segment: g.seg, productId: g.productId, cat: g.cat, sub: g.sub, animal: g.animal }); g.prompt = d.prompt; g.motion = d.motion; } catch (e) { g.prompt = ''; g.motion = '镜头缓慢推进'; }
    g.state = 'ready'; drawScenes();
  }));
}
function drawScenes() {
  if (!SC.open) return;
  const pr = S.config.prices || { frame: 0.2, scenePerSec: 0.15 }, mock = !S.config.hasKey;
  const live = SC.gaps.filter(g => !g.skip && !isFollower(g)), sc = g => g.sceneId ? SC.scenes[g.sceneId] : null;
  const needFrame = live.filter(g => !sc(g) || ['failed', 'framing'].includes(sc(g).status) && !sc(g).frame);
  const ready = live.filter(g => sc(g)?.status === 'frame');
  const aiFrames = needFrame.filter(g => g.from === 'ai').length, secs = ready.reduce((a, g) => a + g.duration, 0);
  const prodMats = g => S.materials.filter(m => m.status === 'ok' && (m.cat === 'product' ? m.productId === g.productId : true) && (m.type === 'image' || m.cat === 'product'));
  const card = g => {
    if (isFollower(g)) return `<div class="gen-item" style="display:flex;justify-content:space-between;gap:12px;align-items:center"><div><span class="role">${esc(g.seg.role)}</span>${esc(g.seg.text)}<div class="small muted">和第 ${g.shareWith + 1} 段用同一张图、同一类画面，共用那段视频，不重复生成</div></div><button class="btn tiny" data-alone="${g.i}">单独生成</button></div>`;
    const s = sc(g), st = s?.status;
    const frame = s?.frame ? `<img src="/media/${encodeURIComponent(s.frame)}?${s.frame}" alt="首帧" style="width:100%;border-radius:6px;display:block">` : `<div class="sth" style="width:100%;height:auto;aspect-ratio:9/16">${g.state === 'describing' ? 'AI 正在写画面描述…' : st === 'framing' ? '正在画首帧…' : '还没有首帧'}</div>`;
    const video = st === 'done' && s.materialId ? `<video src="/media/${encodeURIComponent(S.materials.find(m => m.id === s.materialId)?.file || '')}" controls muted playsinline style="width:100%;border-radius:6px"></video>` : '';
    const followers = SC.gaps.filter(x => x.shareWith === g.i).length;
    const badge = `<span class="flag n">第 ${g.i + 1} 段${followers ? ` · 还有 ${followers} 句共用` : ''}</span>` + (g.skip ? '<span class="flag n">不要了</span>' : st === 'video' ? `<span class="flag a">视频生成中，已等 ${Math.round((Date.now() - s.submittedAt) / 60000)} 分钟（一般 1–5 分钟）</span>` : st === 'done' ? '<span class="flag g">已生成，进了素材库</span>' : st === 'failed' ? `<span class="flag r">失败：${esc(s.error)}</span>` : st === 'frame' ? '<span class="flag g">首帧好了，满意就生成视频</span>' : '');
    const locked = st === 'video' || st === 'done';
    return `<div class="gen-item" style="display:grid;grid-template-columns:150px 1fr;gap:14px;${g.skip ? 'opacity:.5' : ''}"><div>${video || frame}</div><div>
      <div class="meta"><span class="role">${esc(g.seg.role)}</span>${badge}</div><div style="font-size:14px;margin-bottom:8px">${esc(g.seg.text)}</div>
      ${g.seg.weak ? `<div class="small muted" style="margin-bottom:6px">为什么要补：${esc(g.seg.weak)}</div>` : ''}
      <div class="grid2f" style="gap:8px">
        <select data-g="${g.i}" data-k="cat" ${locked ? 'disabled' : ''}>${catOptions(g.cat, g.sub)}</select>
        <select data-g="${g.i}" data-k="animal" ${locked ? 'disabled' : ''}><option value="">动物：不限</option>${['鸡', '鸭', '猪'].map(a => `<option ${a === g.animal ? 'selected' : ''}>${a}</option>`).join('')}</select>
        <select data-g="${g.i}" data-k="from" ${locked ? 'disabled' : ''}><option value="ai" ${g.from === 'ai' ? 'selected' : ''}>首帧：AI 画一张</option><option value="material" ${g.from === 'material' ? 'selected' : ''}>首帧：用素材库里的图</option></select>
        <select data-g="${g.i}" data-k="duration" ${locked ? 'disabled' : ''}>${[3, 5, 8, 10].map(d => `<option value="${d}" ${d === g.duration ? 'selected' : ''}>视频 ${d} 秒</option>`).join('')}</select>
      </div>
      ${g.from === 'material' ? `<select data-g="${g.i}" data-k="fromMaterialId" style="margin-top:8px" ${locked ? 'disabled' : ''}>${prodMats(g).map(m => `<option value="${m.id}" ${m.id === g.fromMaterialId ? 'selected' : ''}>${esc(catName(m.cat))} · ${esc(m.name)}</option>`).join('') || '<option value="">素材库里没有可用的图</option>'}</select>`
        : `<label class="field" style="margin:8px 0 0"><span>画面描述（给 AI 画首帧，可以改）</span><textarea class="plain" rows="3" data-g="${g.i}" data-k="prompt" ${locked ? 'disabled' : ''}>${esc(g.prompt)}</textarea></label>`}
      <label class="field" style="margin:8px 0 0"><span>镜头怎么动（给 AI 生成视频）</span><input type="text" data-g="${g.i}" data-k="motion" value="${esc(g.motion)}" ${locked ? 'disabled' : ''}></label>
      <div class="row" style="margin-top:8px">${locked ? '' : `<button class="btn tiny" data-frame="${g.i}" ${g.state === 'describing' || g.skip ? 'disabled' : ''}>${s?.frame ? '重画首帧' : '生成首帧'}</button>${st === 'frame' && !g.skip ? `<button class="btn tiny primary" data-go="${g.i}">生成视频</button>` : ''}<button class="btn tiny" data-skip="${g.i}">${g.skip ? '还是要' : '不要这段'}</button>`}</div>
    </div></div>`;
  };
  $('#drawer').innerHTML = `<div class="dh"><div class="spread"><b>AI 补画面（${live.length} 段）</b><button class="btn tiny" id="scClose">关闭（生成中的会继续）</button></div>
    <div class="small muted" style="margin-top:6px">先看首帧，满意了再生成视频，免得白花钱。生成好的视频会自动进素材库（来源「AI 生成」），并换到对应的句子上，下次出片也能用。${mock ? '<br><b style="color:var(--amber)">模拟模式：首帧是色块，视频是首帧推近，不花钱。填 Key 后才是真的 AI 画面。</b>' : ''}</div>
    <div class="row" style="margin-top:10px"><button class="btn" id="scAllFrames" ${needFrame.length ? '' : 'disabled'}>生成全部首帧（${needFrame.length} 张${aiFrames && !mock ? `，约 ¥${(aiFrames * pr.frame).toFixed(2)}` : ''}）</button>
    <button class="btn primary" id="scAllGo" ${ready.length ? '' : 'disabled'}>确认首帧，生成 ${ready.length} 段视频（共 ${secs} 秒${mock ? '' : `，约 ¥${(secs * pr.scenePerSec).toFixed(2)}`}）</button></div></div>
    <div class="db">${SC.gaps.map(card).join('')}<p class="small muted">单价按「设置」里填的估算，以百炼账单为准。</p></div>`;
}
$('#drawer').addEventListener('input', e => { const t = e.target.closest('[data-g]'); if (t && SC.open && (t.dataset.k === 'prompt' || t.dataset.k === 'motion')) SC.gaps[+t.dataset.g][t.dataset.k] = t.value; });
$('#drawer').addEventListener('change', e => {
  const t = e.target.closest('[data-g]'); if (!t || !SC.open) return;
  const g = SC.gaps[+t.dataset.g], k = t.dataset.k;
  if (k === 'cat') { [g.cat, g.sub] = t.value.split('|'); }
  else if (k === 'duration') g.duration = +t.value;
  else if (k === 'from') { g.from = t.value; if (g.from === 'material' && !g.fromMaterialId) g.fromMaterialId = S.materials.find(m => m.status === 'ok' && (m.cat === 'product' ? m.productId === g.productId : m.type === 'image'))?.id || ''; drawScenes(); }
  else g[k] = t.value;
  if (k === 'cat' || k === 'fromMaterialId' || k === 'from') { regroup(); drawScenes(); }
});
async function makeFrame(g) {
  const body = { id: g.sceneId, segment: g.seg, productId: g.productId, cat: g.cat, sub: g.sub, animal: g.animal, prompt: g.prompt, motion: g.motion };
  if (g.from === 'material') { if (!g.fromMaterialId) return toast('素材库里没有可用的图，改成「AI 画一张」'); body.fromMaterialId = g.fromMaterialId; }
  if (g.sceneId) SC.scenes[g.sceneId] = { ...SC.scenes[g.sceneId], status: 'framing', frame: null };
  else { SC.scenes._tmp = { status: 'framing' }; }
  drawScenes();
  const s = await api('POST', '/api/scene/frame', body); g.sceneId = s.id; SC.scenes[s.id] = s; drawScenes();
  if (s.status === 'failed') toast('首帧没画成：' + s.error, 6000);
}
async function goVideo(g) {
  const s = await api('POST', '/api/scene/go', { id: g.sceneId, duration: g.duration, motion: g.motion });
  SC.scenes[s.id] = s;
  const all = [g, ...SC.gaps.filter(x => x.shareWith === g.i && !x.skip)];
  SCENE_WAIT[s.id] = mid => all.forEach(x => x.onDone(mid)); watchScenes(); drawScenes();
}
$('#drawer').addEventListener('click', async e => {
  if (!SC.open) return;
  const b = e.target.closest('button'); if (!b) return;
  try {
    if (b.id === 'scClose') { SC.open = false; closeDrawer(); return; }
    if (b.dataset.skip !== undefined) { const g = SC.gaps[+b.dataset.skip]; g.skip = !g.skip; regroup(); return drawScenes(); }
    if (b.dataset.alone !== undefined) { SC.gaps[+b.dataset.alone].alone = true; regroup(); return drawScenes(); }
    if (b.dataset.frame !== undefined) { b.disabled = true; return await makeFrame(SC.gaps[+b.dataset.frame]); }
    if (b.dataset.go !== undefined) { b.disabled = true; return await goVideo(SC.gaps[+b.dataset.go]); }
    if (b.id === 'scAllFrames') { b.disabled = true; const todo = SC.gaps.filter(g => !g.skip && !isFollower(g) && g.state !== 'describing' && (!g.sceneId || !SC.scenes[g.sceneId]?.frame)); for (let k = 0; k < todo.length; k += 3) await Promise.all(todo.slice(k, k + 3).map(makeFrame)); return; }
    if (b.id === 'scAllGo') { b.disabled = true; for (const g of SC.gaps.filter(g => !g.skip && !isFollower(g) && SC.scenes[g.sceneId]?.status === 'frame')) await goVideo(g); toast('已提交，生成好会自动换上。可以关掉这个面板，接着做别的'); }
  } catch (err) { toast(err.message, 6000); drawScenes(); }
});
