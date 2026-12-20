// 企业成片工作台 · Windows 桌面版
// 打开软件 → 找视频合成组件 FFmpeg（找不到就在窗口里引导一键安装）→ 在后台启动工作台服务 → 窗口里显示工作台
const { app, BrowserWindow, shell, dialog, ipcMain, Menu, utilityProcess } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { spawn } = require('node:child_process');

if (!app.requestSingleInstanceLock()) { app.quit(); return; }

const HOME = path.join(app.getPath('documents'), '企业成片工作台'); // 数据放在「文档」里：升级、重装软件都不会丢
const DATA = path.join(HOME, 'data');
const LOGS = path.join(HOME, 'logs');
const PREFS = path.join(HOME, 'desktop.json');
fs.mkdirSync(DATA, { recursive: true });
fs.mkdirSync(LOGS, { recursive: true });

let win = null, server = null, port = 0, ff = null, quitting = false;
const log = (...a) => { try { fs.appendFileSync(path.join(LOGS, 'desktop.log'), `[${new Date().toLocaleString('zh-CN')}] ${a.join(' ')}\n`); } catch {} };
const prefs = () => { try { return JSON.parse(fs.readFileSync(PREFS, 'utf8')); } catch { return {}; } };
const savePrefs = p => fs.writeFileSync(PREFS, JSON.stringify({ ...prefs(), ...p }, null, 2));

// ---------- 找 FFmpeg ----------
function ffDirs() {
  const dirs = [];
  dirs.push(path.join(process.resourcesPath || '', 'ffmpeg')); // 安装包自带的（Gyan 7.1 essentials，校验值和 winget 官方清单一致）
  const saved = prefs().ffmpegDir; if (saved) dirs.push(saved);
  const la = process.env.LOCALAPPDATA;
  if (la) {
    dirs.push(path.join(la, 'Microsoft', 'WinGet', 'Links'));
    const pk = path.join(la, 'Microsoft', 'WinGet', 'Packages');
    try {
      for (const d of fs.readdirSync(pk)) if (/^Gyan\.FFmpeg/i.test(d))
        for (const s of fs.readdirSync(path.join(pk, d))) dirs.push(path.join(pk, d, s, 'bin'));
    } catch {}
  }
  for (const p of (process.env.PATH || '').split(path.delimiter)) if (p) dirs.push(p);
  dirs.push('C:\\ffmpeg\\bin', 'C:\\Program Files\\ffmpeg\\bin');
  return dirs;
}
function findFfmpeg() {
  const exe = process.platform === 'win32' ? '.exe' : '';
  for (const d of ffDirs()) {
    const f = path.join(d, 'ffmpeg' + exe), p = path.join(d, 'ffprobe' + exe);
    try { if (fs.existsSync(f) && fs.existsSync(p)) return { ffmpeg: f, ffprobe: p, dir: d }; } catch {}
  }
  return null;
}

// ---------- 启动工作台服务 ----------
function freePort(start) {
  return new Promise(resolve => {
    const tryPort = p => { const s = net.createServer(); s.once('error', () => tryPort(p + 1)); s.once('listening', () => s.close(() => resolve(p))); s.listen(p, '127.0.0.1'); };
    tryPort(start);
  });
}
function waitUp(p, ms = 30000) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const ping = () => http.get({ host: '127.0.0.1', port: p, path: '/api/state', timeout: 2000 }, r => { r.resume(); resolve(); })
      .on('error', () => Date.now() - t0 > ms ? reject(new Error('工作台服务 30 秒内没有启动起来')) : setTimeout(ping, 400));
    ping();
  });
}
async function startServer() {
  port = await freePort(8686);
  const out = fs.createWriteStream(path.join(LOGS, 'server.log'), { flags: 'a' });
  out.write(`\n===== ${new Date().toLocaleString('zh-CN')} 启动 v${app.getVersion()}，端口 ${port} =====\n`);
  server = utilityProcess.fork(path.join(__dirname, 'studio', 'server.js'), [], {
    stdio: 'pipe', serviceName: '企业成片工作台服务',
    env: { ...process.env, STUDIO_DATA: DATA, PORT: String(port), FFMPEG_PATH: ff.ffmpeg, FFPROBE_PATH: ff.ffprobe, STUDIO_DESKTOP: '1' }
  });
  server.stdout?.on('data', d => out.write(d));
  server.stderr?.on('data', d => out.write(d));
  server.on('exit', code => {
    log('服务退出', code);
    if (!quitting && win) dialog.showMessageBox(win, { type: 'error', title: '工作台服务停止了', message: '工作台服务意外停止了。点「确定」重新启动；如果反复出现，把「文档\\企业成片工作台\\logs」里的 server.log 发给技术支持。' })
      .then(() => { app.relaunch(); app.exit(0); });
  });
  await waitUp(port);
}

// ---------- 窗口 ----------
function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1100, minHeight: 700, show: false, backgroundColor: '#F4F7FB',
    title: '企业成片工作台', icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, spellcheck: false }
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  // 外部链接（AutoDL、百炼、WaveSpeed 等）用系统浏览器打开
  win.webContents.setWindowOpenHandler(({ url }) => { if (!url.startsWith(`http://127.0.0.1:${port}`) && !url.startsWith(`http://localhost:${port}`)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (/^https?:/.test(url) && !url.includes(`127.0.0.1:${port}`) && !url.includes(`localhost:${port}`)) { e.preventDefault(); shell.openExternal(url); } });
  win.webContents.on('before-input-event', (e, i) => {
    if (i.type !== 'keyDown') return;
    if (i.key === 'F12' || (i.control && i.shift && i.key.toUpperCase() === 'I')) win.webContents.toggleDevTools();
    if (i.key === 'F5' || (i.control && i.key.toUpperCase() === 'R')) win.webContents.reload();
  });
  win.on('closed', () => { win = null; });
  win.loadFile(path.join(__dirname, 'splash.html'));
}

async function boot() {
  ff = findFfmpeg();
  log('FFmpeg', ff ? ff.ffmpeg : '没找到');
  if (!ff) { win.webContents.send('state', { step: 'need-ffmpeg' }); return; }
  win.webContents.send('state', { step: 'starting' });
  try {
    await startServer();
    await win.loadURL(`http://127.0.0.1:${port}/`);
  } catch (e) {
    log('启动失败', e.stack || e.message);
    win.webContents.send('state', { step: 'error', message: e.message, logs: LOGS });
  }
}

// ---------- 启动页里的按钮 ----------
ipcMain.on('splash-ready', () => boot());
ipcMain.handle('ff-install', () => new Promise(resolve => {
  // 用 Windows 自带的 winget 装 FFmpeg（Gyan 的 Windows 版，带字幕功能）
  const p = spawn('winget', ['install', '-e', '--id', 'Gyan.FFmpeg', '--accept-source-agreements', '--accept-package-agreements'], { windowsHide: true });
  const send = d => win?.webContents.send('ff-log', d.toString().replace(/[\r\b]+/g, '\n'));
  p.stdout.on('data', send); p.stderr.on('data', send);
  p.on('error', e => resolve({ ok: false, message: e.code === 'ENOENT' ? '这台电脑没有 winget（Windows 应用安装程序）。请用下面「手动下载」的办法。' : e.message }));
  p.on('close', code => { const f = findFfmpeg(); resolve(f ? { ok: true } : { ok: false, message: `安装没有成功（代码 ${code}）。可以再试一次，或者用「手动下载」。` }); });
}));
ipcMain.handle('ff-pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: '选择 ffmpeg.exe', filters: [{ name: 'ffmpeg.exe', extensions: ['exe'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  const dir = path.dirname(r.filePaths[0]);
  if (!fs.existsSync(path.join(dir, 'ffprobe.exe'))) return { ok: false, message: '这个文件夹里没有 ffprobe.exe。请选下载包里 bin 文件夹中的 ffmpeg.exe。' };
  savePrefs({ ffmpegDir: dir }); return { ok: true };
});
ipcMain.on('ff-retry', () => boot());
ipcMain.on('open-url', (e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
ipcMain.on('open-folder', (e, which) => shell.openPath(which === 'logs' ? LOGS : which === 'home' ? HOME : DATA));
ipcMain.handle('desktop-info', () => ({ version: app.getVersion(), dataDir: DATA, logsDir: LOGS, ffmpeg: ff?.ffmpeg || '' }));

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('before-quit', () => { quitting = true; try { server?.kill(); } catch {} });
app.on('window-all-closed', () => app.quit());
app.whenReady().then(() => { Menu.setApplicationMenu(null); createWindow(); });
