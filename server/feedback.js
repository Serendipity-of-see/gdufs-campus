import { randomUUID } from 'node:crypto';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { finished } from 'node:stream/promises';
import busboy from 'busboy';
import sharp from 'sharp';
import { MAX_PHOTOS, MAX_TEXT, PHOTO_BYTES, PHOTO_TYPES } from './limits.js';

export const feedbackDir = resolve(process.env.FEEDBACK_DIR || join(homedir(), '.gdufs-campus', 'feedback'));
const maxBody = PHOTO_BYTES * MAX_PHOTOS + 64 * 1024;
class Invalid extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

async function readForm(req) {
  if (!/^multipart\/form-data;/i.test(req.headers['content-type'] || '')) throw new Invalid('请使用反馈表单提交。', 415);
  const tooBig = new Invalid('最多上传 3 张照片，每张不超过 8 MB。', 413);
  if (Number(req.headers['content-length']) > maxBody) throw tooBig;
  const fields = new Map(), photos = [];
  let bytes = 0, error;
  // Count the entire body, including multipart headers and chunked requests.
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > maxBody) throw tooBig;
    chunks.push(chunk);
  }
  try {
    const parser = busboy({ headers: req.headers, limits: {
      fields: 4, fieldSize: 4096, files: MAX_PHOTOS, fileSize: PHOTO_BYTES + 1, parts: 8,
    } });
    parser.on('field', (name, value, info) => {
      if (!['location', 'description', 'placeId', 'position'].includes(name) || fields.has(name) || info.valueTruncated) {
        error = new Invalid('表单字段无效或过长。');
      }
      fields.set(name, value.trim());
    });
    parser.on('file', (name, stream, { mimeType }) => {
      if (name !== 'photos' || !PHOTO_TYPES.includes(mimeType)) error = new Invalid('仅支持 JPG、PNG 和 WebP 照片。', 415);
      const parts = [];
      photos.push({ mimeType, parts });
      stream.on('data', chunk => parts.push(chunk));
      stream.on('limit', () => { error = tooBig; });
      stream.on('error', () => { error = new Invalid('照片上传不完整。'); });
    });
    for (const event of ['partsLimit', 'filesLimit', 'fieldsLimit']) {
      parser.on(event, () => { error = tooBig; });
    }
    const done = finished(parser);
    parser.end(Buffer.concat(chunks));
    await done;
  } catch {
    throw new Invalid('反馈内容不完整，请重新提交。');
  }
  if (error) throw error;
  const location = fields.get('location'), description = fields.get('description') || '';
  const placeId = fields.get('placeId') || null;
  if (!location || location.length > 80 || placeId?.length > 120) throw new Invalid('请填写有效地点。');
  if ((!description && !photos.length) || description.length > MAX_TEXT) throw new Invalid('请填写问题描述或添加实拍照片。');
  let position = null;
  if (fields.has('position')) {
    try { position = JSON.parse(fields.get('position')); } catch { throw new Invalid('地点坐标格式错误。'); }
    if (!Array.isArray(position) || position.length !== 2 || !position.every(v => Number.isFinite(v) && Math.abs(v) <= 2000)) {
      throw new Invalid('地点坐标超出地图范围。');
    }
  }
  return { location, description, placeId, position, photos };
}

async function cleanPhoto({ mimeType, parts }) {
  try {
    const input = Buffer.concat(parts);
    // Reject non-raster inputs before passing data to the decoder.
    const signatures = {
      'image/jpeg': input[0] === 255 && input[1] === 216 && input[2] === 255,
      'image/png': input.subarray(0, 8).toString('hex') === '89504e470d0a1a0a',
      'image/webp': input.toString('ascii', 0, 4) === 'RIFF' && input.toString('ascii', 8, 12) === 'WEBP',
    };
    if (!signatures[mimeType]) throw new Error();
    const image = sharp(input, { limitInputPixels: 52000000, failOn: 'warning' });
    const meta = await image.metadata();
    if ('image/' + meta.format !== mimeType || meta.pages > 1) throw new Error();
    return await image.rotate().resize(2560, 2560, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#fff' }).jpeg({ quality: 88 }).toBuffer();
  } catch {
    throw new Invalid('照片损坏、格式不符或尺寸过大，请换一张静态照片。', 422);
  }
}

async function save(dir, { photos, ...fields }) {
  const id = randomUUID();
  const pending = join(dir, '.pending-' + id);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await mkdir(pending, { mode: 0o700 });
  try {
    const record = { id, createdAt: new Date().toISOString(), ...fields, photos: [] };
    for (const photo of photos) {
      const name = `photo-${record.photos.length + 1}.jpg`;
      await writeFile(join(pending, name), await cleanPhoto(photo), { mode: 0o600 });
      record.photos.push(name);
    }
    await writeFile(join(pending, 'feedback.json'), JSON.stringify(record, null, 2), { mode: 0o600 });
    await rename(pending, join(dir, id));
    return id;
  } catch (err) {
    await rm(pending, { recursive: true, force: true });
    throw err;
  }
}

export function createFeedback(dir = feedbackDir) {
  // Vite's development root is readable over HTTP. Keep uploads outside it.
  if ((resolve(dir) + sep).startsWith(resolve('.') + sep)) throw new Error('请将 FEEDBACK_DIR 设置在项目目录外。');
  const attempts = new Map();
  let active = 0;
  return async (req, res, next) => {
    if (req.url.split('?')[0] !== '/api/feedback') return next();
    const reply = (status, body) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!req.complete) res.setHeader('Connection', 'close');
      res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      return reply(405, { error: '仅接受提交反馈。' });
    }
    const { origin, host } = req.headers;
    if (origin && origin !== 'http://' + host && origin !== 'https://' + host) return reply(403, { error: '请在地图页面提交。' });
    const ip = req.socket.remoteAddress, now = Date.now();
    for (const [key, value] of attempts) if (value.until <= now) attempts.delete(key);
    const rate = attempts.get(ip) || { count: 0, until: now + 60000 };
    if (active >= 3 || rate.count >= 12) return reply(429, { error: '提交过于频繁，请稍后再试。' });
    rate.count++;
    attempts.set(ip, rate);
    active++;
    try {
      const id = await save(dir, await readForm(req));
      reply(201, { id });
    } catch (err) {
      if (err instanceof Invalid) reply(err.status, { error: err.message });
      else {
        console.error('保存地图反馈失败', err.code || err.name);
        reply(500, { error: '服务器未能保存反馈，请稍后重试。' });
      }
    } finally {
      active--;
    }
  };
}
