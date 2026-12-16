// 读平台导出的数据表：Excel（.xlsx）或 CSV。不依赖任何第三方库。
import zlib from 'node:zlib';

// ---------- CSV ----------
function decodeText(buf) {
  let s = new TextDecoder('utf-8').decode(buf);
  if (s.includes('�')) { try { s = new TextDecoder('gbk').decode(buf); } catch {} } // 有的平台导出的是 GBK 编码
  return s.replace(/^﻿/, '');
}
export function parseCsv(buf) {
  const s = decodeText(buf);
  const first = s.split(/\r?\n/)[0] || '';
  const sep = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim()));
}

// ---------- XLSX（就是一个 zip 包，里面是 XML） ----------
function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('不是有效的 Excel 文件');
  const count = buf.readUInt16LE(eocd + 10), cdOff = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let k = 0, p = cdOff; k < count; k++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), lho = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    files[name] = () => {
      const start = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      const data = buf.slice(start, start + csize);
      return method === 8 ? zlib.inflateRawSync(data) : data;
    };
    p += 46 + nlen + elen + clen;
  }
  return files;
}
const unxml = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&amp;/g, '&');
const colIndex = ref => { const letters = ref.replace(/\d+/g, ''); let n = 0; for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
export function parseXlsx(buf) {
  const z = unzip(buf);
  const shared = z['xl/sharedStrings.xml'] ? [...z['xl/sharedStrings.xml']().toString('utf8').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => unxml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(t => t[1]).join(''))) : [];
  const sheetName = Object.keys(z).filter(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0];
  if (!sheetName) throw new Error('Excel 文件里没有找到工作表');
  const xml = z[sheetName]().toString('utf8');
  const rows = [];
  for (const r of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const row = [];
    for (const c of r[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const attrs = c[1], inner = c[2] || '';
      const ref = (attrs.match(/r="([A-Z]+\d+)"/) || [])[1], t = (attrs.match(/t="(\w+)"/) || [])[1];
      let v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
      if (t === 's') v = shared[+v];
      else if (t === 'inlineStr') v = unxml([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(x => x[1]).join(''));
      else if (v !== undefined) v = unxml(v);
      row[ref ? colIndex(ref) : row.length] = v ?? '';
    }
    rows.push(Array.from(row, x => x ?? ''));
  }
  return rows.filter(r => r.some(x => String(x).trim()));
}

export function parseTable(buf, name) {
  if (/\.xlsx$/i.test(name) || buf.readUInt32LE(0) === 0x04034b50) return parseXlsx(buf);
  if (/\.xls$/i.test(name)) throw new Error('这是老版本的 .xls 文件，请在 Excel 或 WPS 里另存为 .xlsx 或 .csv 再导入');
  return parseCsv(buf);
}

// 「1.2万」「12.5%」「1,234」→ 数字
export function num(v) {
  if (v === undefined || v === null) return null;
  let s = String(v).trim().replace(/,/g, '');
  if (!s || s === '-' || s === '--') return null;
  let k = 1;
  if (/万$/.test(s)) { k = 1e4; s = s.slice(0, -1); } else if (/亿$/.test(s)) { k = 1e8; s = s.slice(0, -1); }
  s = s.replace(/%$/, '');
  const n = parseFloat(s);
  return Number.isFinite(n) ? n * k : null;
}
