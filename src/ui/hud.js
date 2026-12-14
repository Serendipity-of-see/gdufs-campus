import { KIND_LABEL, groupOf, matchesPlace } from '../core/places.js';

const $ = (id) => document.getElementById(id);
const MOBILE = () => window.innerWidth <= 640;

function fmtLen(m) {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(2)} km`;
}

/**
 * HUD：模式切换、起点/终点选择（可输入搜索）、详情卡、导航信息、提示。
 * 只负责界面，逻辑由 main.js 通过 on.* 回调接管。
 */
export function createHud(places) {
  const el = {
    body: document.body,
    btnOverview: $('btn-overview'),
    btnWalk: $('btn-walk'),
    btnHome: $('btn-home'),
    sub: $('sub'),
    panel: $('panel'),
    panelToggle: $('panel-toggle'),
    pickFrom: $('pick-from'),
    pickTo: $('pick-to'),
    clearFrom: $('clear-from'),
    clearTo: $('clear-to'),
    routeInfo: $('route-info'),
    btnGo: $('btn-go'),
    btnAuto: $('btn-auto'),
    btnClear: $('btn-clear'),
    dropdown: $('dropdown'),
    ddInput: $('dropdown-input'),
    ddList: $('dropdown-list'),
    detail: $('detail'),
    toast: $('toast'),
    hint: $('walk-hint'),
    loading: $('loading'),
    loadingText: $('loading-text'),
  };

  const on = {
    mode: null, // (mode) => void
    from: null, // (place|null)
    to: null, // (place|null)
    go: null, // ()
    auto: null, // ()
    clear: null, // ()
    home: null, // ()
    detail: null, // (action, place)
    preview: null, // (place)
  };

  const state = { mode: 'overview', from: null, to: null, role: null, detailPlace: null };

  // ── 顶部 ──────────────────────────────────
  el.btnOverview.addEventListener('click', () => on.mode?.('overview'));
  el.btnWalk.addEventListener('click', () => on.mode?.('walk'));
  el.btnHome.addEventListener('click', () => on.home?.());
  el.panelToggle.addEventListener('click', () => {
    const collapsed = el.panel.classList.toggle('collapsed');
    el.panelToggle.setAttribute('aria-expanded', String(!collapsed));
  });

  function setMode(mode) {
    state.mode = mode;
    el.btnOverview.setAttribute('aria-pressed', String(mode === 'overview'));
    el.btnWalk.setAttribute('aria-pressed', String(mode === 'walk'));
    el.body.classList.toggle('mode-walk', mode === 'walk');
    el.body.classList.toggle('mode-overview', mode !== 'walk');
    el.btnOverview.classList.toggle('on', mode !== 'walk');
    el.btnWalk.classList.toggle('on', mode === 'walk');
    el.btnAuto.hidden = mode !== 'walk';
    el.clearFrom.hidden = mode === 'walk' || !state.from;
    el.btnGo.textContent = mode === 'walk' ? '导航并前往' : '开始导航';
    if (mode === 'walk') {
        if (MOBILE()) {
          el.panel.classList.add('collapsed');
          el.panelToggle.setAttribute('aria-expanded', 'false');
        }
      el.sub.textContent = '漫游 · WASD 移动 / 拖拽转视角';
      el.hint.textContent = 'WASD / 方向键移动 · 按住鼠标拖拽转视角 · Shift 加速';
      el.hint.hidden = false;
    } else {
      el.sub.textContent = '左键平移 · 右键旋转 · 滚轮缩放';
      el.hint.hidden = true;
    }
  }

  // ── 起点 / 终点 ───────────────────────────
  function renderPicker(btn, place, ph) {
    btn.classList.toggle('set', !!place);
    btn.innerHTML = place ? escapeHtml(place.name) : `<span class="ph">${ph}</span>`;
  }

  function setFrom(place) {
    state.from = place;
    renderPicker(el.pickFrom, place, '选择或输入出发地');
    el.clearFrom.hidden = !place || state.mode === 'walk';
  }

  function setTo(place) {
    state.to = place;
    renderPicker(el.pickTo, place, '选择或输入目的地');
    el.clearTo.hidden = !place;
  }

  el.pickFrom.addEventListener('click', (e) => {
    e.stopPropagation();
    openPicker('from');
  });
  el.pickTo.addEventListener('click', (e) => {
    e.stopPropagation();
    openPicker('to');
  });
  el.clearFrom.addEventListener('click', () => {
    setFrom(null);
    on.from?.(null);
  });
  el.clearTo.addEventListener('click', () => {
    setTo(null);
    on.to?.(null);
  });

  el.btnGo.addEventListener('click', () => on.go?.());
  el.btnAuto.addEventListener('click', () => on.auto?.());
  el.btnClear.addEventListener('click', () => on.clear?.());

  // ── 下拉选择（带搜索输入） ─────────────────
  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function renderList(q) {
    const hit = places.filter(place => matchesPlace(place, q));
    if (!hit.length) {
      el.ddList.innerHTML = '<li class="empty">没有找到匹配的地点</li>';
      return;
    }
    const groups = new Map();
    for (const p of hit) {
      const g = groupOf(p.kind);
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(p);
    }
    let html = '';
    for (const [g, arr] of groups) {
      html += `<li class="group">${g}</li>`;
      for (const p of arr) {
        const i = places.indexOf(p);
        html += `<li><button type="button" class="item" data-i="${i}"><span>${escapeHtml(p.name)}</span><small>${p.viewOnly ? '仅查看' : KIND_LABEL[p.kind] || ''}</small></button></li>`;
      }
    }
    el.ddList.innerHTML = html;
  }

  function openPicker(role) {
    state.role = role;
    el.ddInput.value = '';
    el.ddInput.placeholder = role === 'from' ? '输入名称搜索出发地' : '输入名称搜索目的地';
    renderList('');
    el.dropdown.hidden = false;
    if (!MOBILE()) {
      const r = (role === 'from' ? el.pickFrom : el.pickTo).getBoundingClientRect();
      const dw = el.dropdown.offsetWidth;
      const dh = el.dropdown.offsetHeight;
      let left = r.left;
      let top = r.top - dh - 8;
      if (top < 8) top = r.bottom + 8;
      left = Math.max(8, Math.min(left, window.innerWidth - dw - 8));
      el.dropdown.style.left = `${left}px`;
      el.dropdown.style.top = `${top}px`;
      el.ddInput.focus({ preventScroll: true });
    } else {
      el.dropdown.style.left = '';
      el.dropdown.style.top = '';
    }
  }

  function closePicker() {
    el.dropdown.hidden = true;
    state.role = null;
  }

  el.ddInput.addEventListener('input', () => renderList(el.ddInput.value));
  el.ddInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePicker();
    if (e.key === 'Enter') {
      const first = el.ddList.querySelector('button.item');
      if (first) first.click();
    }
  });
  el.ddList.addEventListener('click', (e) => {
    const li = e.target.closest('button.item');
    if (!li) return;
    const place = places[Number(li.dataset.i)];
    if (!place) return;
    const role = state.role;
    closePicker();
    if (place.viewOnly) {
      on.preview?.(place);
      return;
    }
    if (role === 'from') {
      setFrom(place);
      on.from?.(place);
    } else if (role === 'to') {
      setTo(place);
      on.to?.(place);
    }
  });
  document.addEventListener('click', (e) => {
    if (el.dropdown.hidden) return;
    if (el.dropdown.contains(e.target)) return;
    if (el.pickFrom.contains(e.target) || el.pickTo.contains(e.target)) return;
    closePicker();
  });

  // ── 导航信息 ──────────────────────────────
  function setRouteInfo(info) {
    if (!info) {
      el.routeInfo.hidden = true;
      el.routeInfo.innerHTML = '';
      return;
    }
    el.routeInfo.hidden = false;
    el.routeInfo.innerHTML =
      `<b>${fmtLen(info.length)}</b><span>步行约 ${info.minutes} 分钟</span>` +
      `<span id="route-rem"></span>`;
  }

  function setRemaining(m) {
    const s = $('route-rem');
    const text = m == null ? '' : `剩余 ${fmtLen(m)}`;
    if (s && s.textContent !== text) s.textContent = text;
  }

  let lastAuto = null;
  function setAuto(following) {
    if (lastAuto === !!following) return;
    lastAuto = !!following;
    el.btnAuto.textContent = following ? '停止' : '自动前往';
    el.btnAuto.classList.toggle('active', !!following);
  }

  // ── 详情卡 ────────────────────────────────
  function showDetail(place) {
    state.detailPlace = place;
    const meta = [];
    if (place.building) {
      meta.push(KIND_LABEL[place.kind] || '建筑');
      const floors = place.building.floors;
      if (floors) meta.push(`${floors} 层`);
      if (place.building.height) meta.push(`高约 ${place.building.height} m`);
    } else {
      meta.push(KIND_LABEL[place.kind] || '地点');
    }
    el.detail.innerHTML = `
      <button class="detail-close" data-act="close" aria-label="关闭">✕</button>
      <div class="detail-kind">${escapeHtml(meta.join(' · '))}</div>
      <h3>${escapeHtml(place.name)}</h3>
      ${place.building?.isLib ? `<div class="library-views" role="group" aria-label="图书馆视角">
        <button data-act="front" aria-pressed="true">正门</button>
        <button data-act="lake" aria-pressed="false">临湖</button>
        <button data-act="roof" aria-pressed="false">屋顶</button>
      </div>` : ''}
      ${place.aliases?.length ? `<p>也可搜索：${escapeHtml(place.aliases.slice(0, 2).join('、'))}</p>` : ''}
      <p>${escapeHtml(place.desc || '')}</p>
      ${place.viewOnly ? '<p>入口尚未接入导航，可在地图上查看。</p>' : `<div class="detail-actions">
        <button class="primary" data-act="go">导航到这里</button>
        <button class="ghost" data-act="walk">从这里漫游</button>
        <button class="ghost" data-act="from">设为起点</button>
        <button class="ghost" data-act="to">设为终点</button>
      </div>`}
      <button type="button" data-act="feedback" aria-haspopup="dialog">反馈此处问题</button>`;
    el.detail.hidden = false;
    el.body.classList.add('detail-open');
  }

  function hideDetail() {
    state.detailPlace = null;
    el.detail.hidden = true;
    el.body.classList.remove('detail-open');
  }

  el.detail.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (btn.closest('.library-views')) {
      for (const choice of el.detail.querySelectorAll('.library-views button')) {
        choice.setAttribute('aria-pressed', String(choice === btn));
      }
    }
    const place = state.detailPlace;
    if (act === 'close') {
      hideDetail();
      return;
    }
    if (place) on.detail?.(act, place);
  });

  // ── 其他 ──────────────────────────────────
  let toastTimer = 0;
  function toast(msg, ms = 2200) {
    el.toast.textContent = msg;
    el.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.toast.hidden = true;
    }, ms);
  }

  function setLoading(v, text) {
    el.loading.hidden = !v;
    if (text) el.loadingText.textContent = text;
  }

  function setError(msg) {
    el.loading.hidden = false;
    el.loading.innerHTML = `<div style="max-width:420px;line-height:1.7">${escapeHtml(msg)}</div>`;
  }

  return {
    on,
    setMode,
    setFrom,
    setTo,
    setRouteInfo,
    setRemaining,
    setAuto,
    showDetail,
    hideDetail,
    openPicker,
    closePicker,
    get detailPlace() { return state.detailPlace; },
    toast,
    setLoading,
    setError,
    get mode() {
      return state.mode;
    },
  };
}
