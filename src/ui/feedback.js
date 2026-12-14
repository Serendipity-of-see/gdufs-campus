import { MAX_PHOTOS, MAX_TEXT, PHOTO_BYTES, PHOTO_TYPES } from '../../server/limits.js';
import './feedback.css';

export function createFeedbackForm(places, hud, walkPosition) {
  const el = name => document.getElementById('feedback-' + name);
  const dialog = document.getElementById('feedback');
  const form = el('form'), location = el('location'), description = el('text');
  const files = el('files'), add = el('add'), prompt = el('pick');
  const submit = form.querySelector('[type=submit]');
  const photos = [];
  let point = null, selected = null;
  const byName = new Map(places.map(p => [p.name, p]));
  for (const p of places) el('places').append(new Option(p.name, p.name));

  function error(message = '') {
    el('error').textContent = message;
    el('error').hidden = !message;
  }
  function updateCounts() {
    el('count').textContent = description.value.length + ' / ' + MAX_TEXT;
    el('total').textContent = photos.length + ' / ' + MAX_PHOTOS;
    add.hidden = photos.length >= MAX_PHOTOS;
  }
  function clearPhotos() {
    for (const item of photos) {
      URL.revokeObjectURL(item.url);
      item.tile.remove();
    }
    photos.length = 0;
    files.value = '';
    updateCounts();
  }
  function showPoint(pos) {
    point = pos?.map(n => Math.round(n * 10) / 10) || null;
    el('point').hidden = !point;
    if (point) el('point').textContent = `已标记地图位置 · X ${point[0]} m，Y ${point[1]} m`;
  }
  function stopPicking() {
    prompt.hidden = true;
    document.body.classList.remove('feedback-picking');
    dialog.showModal();
  }
  function selectPlace(place) {
    selected = place;
    location.value = place.name;
    showPoint(null);
    stopPicking();
    description.focus();
  }
  function selectPoint(pos) {
    selected = null;
    showPoint(pos);
    const distance = p => Math.hypot(p.pos[0] - pos[0], p.pos[1] - pos[1]);
    const near = places.reduce((a, b) => distance(a) <= distance(b) ? a : b);
    location.value = distance(near) <= 100 ? near.name + '附近' : '地图选点';
    stopPicking();
    location.focus();
    location.select();
  }
  function open(place) {
    hud.closePicker();
    form.reset();
    clearPhotos();
    error();
    if (place) return selectPlace(place);
    selected = null;
    const current = walkPosition();
    if (current) return selectPoint(current);
    showPoint(null);
    dialog.showModal();
    location.focus();
  }
  document.getElementById('btn-feedback').onclick = () => open(hud.detailPlace);
  location.oninput = () => {
    selected = byName.get(location.value.trim());
    if (selected) showPoint(null);
    error();
  };
  description.oninput = () => { updateCounts(); error(); };
  el('map').onclick = () => {
    error();
    prompt.hidden = false;
    document.body.classList.add('feedback-picking');
    dialog.close();
    prompt.querySelector('button').focus();
  };
  prompt.querySelector('button').onclick = stopPicking;
  document.addEventListener('keydown', e => {
    if (!prompt.hidden && e.key === 'Escape') {
      e.preventDefault();
      stopPicking();
    }
  });
  dialog.onkeydown = e => e.stopPropagation();
  dialog.oncancel = e => { if (submit.disabled) e.preventDefault(); };
  dialog.onclose = () => { if (prompt.hidden && !dialog.open) clearPhotos(); };
  el('close').onclick = () => dialog.close();
  add.onclick = () => files.click();
  files.onchange = () => {
    const incoming = Array.from(files.files);
    files.value = '';
    if (incoming.length + photos.length > MAX_PHOTOS) return error('最多上传 3 张照片，请减少选择数量。');
    if (incoming.some(f => !PHOTO_TYPES.includes(f.type))) return error('请使用 JPG、PNG 或 WebP 照片。');
    if (incoming.some(f => !f.size || f.size > PHOTO_BYTES)) return error('照片不能为空，每张不得超过 8 MB。');
    error();
    for (const file of incoming) {
      const tile = document.createElement('div');
      const url = URL.createObjectURL(file);
      const item = { file, tile, url };
      const image = new Image();
      image.alt = file.name;
      image.src = url;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = '✕';
      remove.setAttribute('aria-label', '移除 ' + file.name);
      remove.onclick = () => {
        URL.revokeObjectURL(url);
        photos.splice(photos.indexOf(item), 1);
        tile.remove();
        updateCounts();
        error();
        add.focus();
      };
      tile.append(image, remove);
      add.before(tile);
      photos.push(item);
    }
    updateCounts();
  };

  form.onsubmit = async e => {
    e.preventDefault();
    if (submit.disabled) return;
    if (!location.value.trim()) return error('请填写问题地点。');
    if (!description.value.trim() && !photos.length) return error('请描述问题或添加实拍照片。');
    const data = new FormData();
    data.set('location', location.value.trim());
    data.set('description', description.value.trim());
    const place = selected || byName.get(location.value.trim());
    if (place) data.set('placeId', place.id);
    if (place || point) data.set('position', JSON.stringify(place?.pos || point));
    for (const photo of photos) data.append('photos', photo.file);
    error();
    submit.disabled = el('close').disabled = form.querySelector('fieldset').disabled = true;
    submit.textContent = '正在提交…';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch('./api/feedback', { method: 'POST', body: data, signal: controller.signal });
      const result = await response.json().catch(() => null);
      if (response.status !== 201 || typeof result?.id !== 'string') {
        error(result?.error || '反馈服务不可用，请确认服务器已启用反馈接口。');
        return;
      }
      dialog.close();
      hud.toast('已收到反馈 · 编号 ' + result.id.slice(0, 8), 5000);
    } catch {
      error('未收到服务器确认，请检查网络后重试。');
    } finally {
      clearTimeout(timeout);
      submit.disabled = el('close').disabled = form.querySelector('fieldset').disabled = false;
      submit.textContent = '提交反馈';
    }
  };
  return { open, selectPlace, selectPoint, get picking() { return !prompt.hidden; }, get opened() { return dialog.open; } };
}
