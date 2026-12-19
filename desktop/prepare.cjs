// 打包前把 ../studio（工作台本体）复制进来，不带 data
const fs = require('node:fs'), path = require('node:path');
const src = path.join(__dirname, '..', 'studio'), dst = path.join(__dirname, 'studio');
fs.rmSync(dst, { recursive: true, force: true });
fs.cpSync(src, dst, { recursive: true, filter: s => !/[\\/](data|node_modules)([\\/]|$)/.test(path.relative(src, s) ? '/' + path.relative(src, s) : '') });
const v = /VERSION = '([\d.]+)'/.exec(fs.readFileSync(path.join(src, 'server.js'), 'utf8'))[1];
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8')); pkg.version = v;
fs.writeFileSync(path.join(__dirname, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
console.log('studio copied, version', v);
