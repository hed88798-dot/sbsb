// 给页面开放几个桌面版才有的功能（打开数据文件夹、安装 FFmpeg 等）
const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('desktop', {
  ready: () => ipcRenderer.send('splash-ready'),
  onState: fn => ipcRenderer.on('state', (e, s) => fn(s)),
  onFfLog: fn => ipcRenderer.on('ff-log', (e, s) => fn(s)),
  installFfmpeg: () => ipcRenderer.invoke('ff-install'),
  pickFfmpeg: () => ipcRenderer.invoke('ff-pick'),
  retry: () => ipcRenderer.send('ff-retry'),
  openUrl: url => ipcRenderer.send('open-url', url),
  openFolder: which => ipcRenderer.send('open-folder', which),
  info: () => ipcRenderer.invoke('desktop-info')
});
