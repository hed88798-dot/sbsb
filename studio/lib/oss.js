// 把本地文件传到百炼的临时存储，拿到 oss:// 地址（48 小时有效，只能给上传时指定的模型用）
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.DASHSCOPE_BASE || 'https://dashscope.aliyuncs.com'; // 只在本地测试时改

export async function upload(cfg, file, model) {
  const r = await fetch(`${BASE}/api/v1/uploads?action=getPolicy&model=${encodeURIComponent(model)}`, {
    headers: { 'Authorization': `Bearer ${cfg.apiKey}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(30000)
  });
  const j = await r.json().catch(() => null);
  const d = j?.data;
  if (!r.ok || !d?.upload_host) throw new Error('获取上传凭证失败：' + (j?.message || r.status));
  const name = path.basename(file).replace(/[^\w.-]/g, '_');
  const key = `${d.upload_dir}/${Date.now()}_${name}`;
  const form = new FormData();
  form.append('OSSAccessKeyId', d.oss_access_key_id);
  form.append('Signature', d.signature);
  form.append('policy', d.policy);
  form.append('x-oss-object-acl', d.x_oss_object_acl);
  form.append('x-oss-forbid-overwrite', d.x_oss_forbid_overwrite);
  form.append('key', key);
  form.append('success_action_status', '200');
  form.append('file', new Blob([fs.readFileSync(file)]), name);
  const up = await fetch(d.upload_host, { method: 'POST', body: form, signal: AbortSignal.timeout(300000) });
  if (!up.ok) throw new Error(`上传文件失败（${up.status}）：${(await up.text()).slice(0, 200)}`);
  return 'oss://' + key;
}
