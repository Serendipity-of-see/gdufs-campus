import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { createFeedback } from '../server/feedback.js';
import { PHOTO_BYTES } from '../server/limits.js';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'campus-feedback-'));
  const feedback = createFeedback(dir);
  const server = createServer((req, res) => feedback(req, res, () => res.writeHead(404).end()));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    server.close();
    await once(server, 'close');
    await rm(dir, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/api/feedback`;
  const post = (body, headers) => fetch(url, { method: 'POST', body, headers });
  const record = async id => JSON.parse(await readFile(join(dir, id, 'feedback.json'), 'utf8'));
  return { dir, url, post, record };
}

function report(text = '入口位置有误') {
  const form = new FormData();
  form.set('location', '教学楼A栋');
  form.set('description', text);
  return form;
}

async function photo(format) {
  const pixels = { width: 80, height: 60, channels: 3, background: 'green' };
  const image = await sharp({ create: pixels }).withMetadata().toFormat(format).toBuffer();
  return new Blob([image], { type: 'image/' + format });
}

test('text feedback keeps the selected map point and creates separate records', async t => {
  const { post, record } = await fixture(t);
  const body = report();
  body.set('position', '[149.4,-255.56]');
  body.set('placeId', 'b-osm-1410412694');
  const responses = await Promise.all([post(body), post(body)]);
  const ids = new Set();
  for (const res of responses) {
    assert.equal(res.status, 201);
    const { id } = await res.json();
    ids.add(id);
    const item = await record(id);
    assert.equal(item.location, '教学楼A栋');
    assert.equal(item.description, '入口位置有误');
    assert.deepEqual(item.position, [149.4, -255.56]);
    assert.equal(item.placeId, 'b-osm-1410412694');
    assert.deepEqual(item.photos, []);
  }
  assert.equal(ids.size, 2);
});

test('photo-only reports re-encode JPEG, PNG and WebP without original names or EXIF', async t => {
  const { dir, post, record } = await fixture(t);
  const body = report('');
  for (const type of ['jpeg', 'png', 'webp']) body.append('photos', await photo(type), '同名图片.' + type);
  const res = await post(body);
  assert.equal(res.status, 201);
  const { id } = await res.json();
  const item = await record(id);
  assert.deepEqual(item.photos, ['photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg']);
  for (const name of item.photos) {
    const meta = await sharp(join(dir, id, name)).metadata();
    assert.equal(meta.format, 'jpeg');
    assert.equal(meta.exif, undefined);
  }
});

test('corrupt or mismatched photos never leave partial submissions', async t => {
  const { dir, post } = await fixture(t);
  for (const bytes of ['not a photo', Buffer.from([255, 216, 255, 255]), await photo('png')]) {
    const body = report();
    body.append('photos', await photo('jpeg'), 'ok.jpg');
    body.append('photos', new Blob([bytes], { type: 'image/jpeg' }), 'bad.jpg');
    assert.equal((await post(body)).status, 422);
    assert.deepEqual(await readdir(dir), []);
  }
});

test('empty, oversized, malformed and out-of-range submissions are rejected', async t => {
  const { dir, post } = await fixture(t);
  for (const [key, value] of [['description', '  '], ['description', '字'.repeat(1001)],
    ['location', ''], ['position', 'not-json'], ['position', '[-1,3000]']]) {
    const body = report();
    body.set(key, value);
    assert.equal((await post(body)).status, 400);
  }
  const large = report();
  large.append('photos', new Blob([Buffer.alloc(PHOTO_BYTES + 1)], { type: 'image/jpeg' }), 'large.jpg');
  assert.equal((await post(large)).status, 413);
  const many = report();
  for (let i = 0; i < 4; i++) many.append('photos', await photo('png'), 'a.png');
  assert.equal((await post(many)).status, 413);
  assert.equal((await post('broken', { 'Content-Type': 'multipart/form-data; boundary=missing' })).status, 400);
  assert.deepEqual(await readdir(dir), []);
});

test('feedback is write-only, same-origin and rate limited', async t => {
  const { url, post, dir } = await fixture(t);
  assert.equal((await fetch(url)).status, 405);
  assert.equal((await post(report(), { Origin: 'https://other.example' })).status, 403);
  for (let i = 0; i < 12; i++) assert.equal((await post('text')).status, 415);
  assert.equal((await post(report())).status, 429);
  assert.deepEqual(await readdir(dir), []);
});
