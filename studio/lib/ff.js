// 调用 FFmpeg / FFprobe 的小工具
import { spawn } from 'node:child_process';

export function run(bin, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(bin, args, { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; if (err.length > 200000) err = err.slice(-100000); });
    p.on('error', e => reject(new Error(`无法运行 ${bin}：${e.message}`)));
    p.on('close', code => code === 0 ? resolve(out) : reject(new Error(`${bin} 出错（${code}）：${err.split('\n').slice(-8).join('\n')}`)));
  });
}

export async function duration(cfg, file) {
  const out = await run(cfg.ffprobe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file]);
  const d = parseFloat(out);
  return Number.isFinite(d) ? d : 0;
}

export async function hasStream(cfg, file, type) {
  const out = await run(cfg.ffprobe, ['-v', 'error', '-select_streams', type === 'audio' ? 'a' : 'v', '-show_entries', 'stream=index', '-of', 'csv=p=0', file]);
  return out.trim().length > 0;
}

export async function version(cfg) {
  const out = await run(cfg.ffmpeg, ['-hide_banner', '-version']);
  const filters = await run(cfg.ffmpeg, ['-hide_banner', '-filters']);
  return { version: out.split('\n')[0], subtitles: /\ssubtitles\s/.test(filters) };
}
