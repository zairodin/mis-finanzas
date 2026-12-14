// Componentes de interfaz: hojas modales, avisos, confirmaciones, selector de foto.
import { esc } from './utils.js';
import { EMOJI_GROUPS } from './emojis.js';
import { openImageEditor, imageFromClipboard } from './imageeditor.js';
import { saveImage, imageURL } from './store.js';

/* ---------- Toast ---------- */
let toastTimer;
export function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

/* ---------- Filas de chips desplazables (dedo, rueda del mouse o arrastrando) ---------- */
(function scrollableChips() {
  const canScroll = (el) => el && el.scrollWidth > el.clientWidth + 2;
  // Rueda vertical del mouse → desplazamiento horizontal.
  document.addEventListener('wheel', (e) => {
    const el = e.target.closest?.('.chips, .catrow');
    if (!canScroll(el) || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
    const max = el.scrollWidth - el.clientWidth;
    if ((e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= max)) return;
    el.scrollLeft += e.deltaY;
    e.preventDefault();
  }, { passive: false });
  // Arrastrar con el mouse (en el iPhone ya se desliza con el dedo).
  let drag = null;
  document.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = e.target.closest?.('.chips, .catrow');
    if (canScroll(el)) drag = { el, x: e.clientX, left: el.scrollLeft, moved: false };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 5) { drag.moved = true; drag.el.classList.add('dragging'); }
    if (drag.moved) drag.el.scrollLeft = drag.left - dx;
  });
  document.addEventListener('pointerup', () => {
    if (!drag) return;
    const d = drag; drag = null;
    d.el.classList.remove('dragging');
    // Si se arrastró, el clic que sigue no debe elegir un chip.
    if (d.moved) d.el.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); }, { capture: true, once: true });
  });
  // Sombra en el borde cuando hay más chips escondidos.
  const mark = () => document.querySelectorAll('.chips, .catrow').forEach((el) => {
    const max = el.scrollWidth - el.clientWidth;
    el.classList.toggle('more-right', max > 2 && el.scrollLeft < max - 2);
    el.classList.toggle('more-left', el.scrollLeft > 2);
  });
  document.addEventListener('scroll', (e) => { if ((e.target.classList?.contains('chips') || e.target.classList?.contains('catrow'))) mark(); }, true);
  new MutationObserver(() => requestAnimationFrame(mark)).observe(document.documentElement, { childList: true, subtree: true });
  window.addEventListener('resize', mark);
})();

export function haptic() { try { navigator.vibrate?.(8); } catch { /* iOS no vibra desde web */ } }

/* ---------- Hoja inferior (bottom sheet) ---------- */
/**
 * openSheet({ title, body, saveLabel, onSave, onMount, cancelLabel })
 * onSave(sheetEl) → devuelve false para mantener abierta.
 */
export function openSheet({ title = '', body = '', saveLabel = 'Guardar', onSave, onMount, cancelLabel = 'Cancelar', raw = false }) {
  const root = document.getElementById('sheetRoot');
  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  const sheet = document.createElement('div');
  sheet.className = 'sheet';
  sheet.setAttribute('role', 'dialog');
  sheet.setAttribute('aria-modal', 'true');
  sheet.innerHTML = raw ? body : `
    <div class="sheet-grabber"></div>
    <div class="sheet-head">
      <button type="button" data-sheet="cancel">${esc(cancelLabel)}</button>
      <div class="t">${esc(title)}</div>
      ${onSave ? `<button type="button" class="primary" data-sheet="save">${esc(saveLabel)}</button>` : '<button type="button" style="visibility:hidden">.</button>'}
    </div>
    <div class="sheet-body">${body}</div>`;
  root.append(backdrop, sheet);
  document.body.style.overflow = 'hidden';
  requestAnimationFrame(() => { backdrop.classList.add('show'); sheet.classList.add('show'); });

  let closed = false;
  const close = () => {
    if (closed) return; closed = true;
    backdrop.classList.remove('show'); sheet.classList.remove('show');
    setTimeout(() => {
      backdrop.remove(); sheet.remove();
      if (!root.children.length) document.body.style.overflow = '';
    }, 320);
  };
  backdrop.addEventListener('click', close);
  sheet.querySelector('[data-sheet="cancel"]')?.addEventListener('click', close);
  const saveBtn = sheet.querySelector('[data-sheet="save"]');
  saveBtn?.addEventListener('click', async () => {
    saveBtn.disabled = true;
    try {
      const r = await onSave(sheet);
      if (r !== false) close();
    } catch (e) {
      console.error(e);
      toast(e.message || 'Ocurrió un error');
    } finally { saveBtn.disabled = false; }
  });
  // Arrastrar hacia abajo para cerrar
  const grab = sheet.querySelector('.sheet-grabber');
  const head = sheet.querySelector('.sheet-head');
  let startY = null, dy = 0;
  const onStart = (e) => { startY = e.touches[0].clientY; sheet.style.transition = 'none'; };
  const onMove = (e) => { if (startY == null) return; dy = Math.max(0, e.touches[0].clientY - startY); sheet.style.transform = `translateY(${dy}px)`; };
  const onEnd = () => { if (startY == null) return; sheet.style.transition = ''; sheet.style.transform = ''; if (dy > 120) close(); startY = null; dy = 0; };
  [grab, head].forEach((el) => { if (!el) return; el.addEventListener('touchstart', onStart, { passive: true }); el.addEventListener('touchmove', onMove, { passive: true }); el.addEventListener('touchend', onEnd); });

  onMount?.(sheet, close);
  hydrateImages(sheet);
  return { sheet, close };
}

/* ---------- Confirmación estilo iOS ---------- */
export function confirmSheet({ title, message = '', confirm = 'Eliminar', destructive = true }) {
  return new Promise((resolve) => {
    const { sheet, close } = openSheet({
      raw: true,
      body: `<div class="action-sheet">
        <div class="group">
          <div class="msg"><b>${esc(title)}</b>${esc(message)}</div>
          <button class="after-msg ${destructive ? 'destructive' : ''}" data-ok>${esc(confirm)}</button>
        </div>
        <div class="group"><button class="cancel" data-no>Cancelar</button></div>
      </div>`
    });
    sheet.style.background = 'transparent';
    sheet.style.boxShadow = 'none';
    sheet.querySelector('[data-ok]').onclick = () => { close(); resolve(true); };
    sheet.querySelector('[data-no]').onclick = () => { close(); resolve(false); };
    sheet.previousElementSibling.addEventListener('click', () => resolve(false));
  });
}

/** Menú de acciones estilo iOS. options: [{label, value, destructive}] */
export function actionSheet(title, options) {
  return new Promise((resolve) => {
    const { sheet, close } = openSheet({
      raw: true,
      body: `<div class="action-sheet">
        <div class="group">
          ${title ? `<div class="msg">${esc(title)}</div>` : ''}
          ${options.map((o, k) => `<button class="${title ? 'after-msg' : ''} ${o.destructive ? 'destructive' : ''}" data-k="${k}">${esc(o.label)}</button>`).join('')}
        </div>
        <div class="group"><button class="cancel" data-no>Cancelar</button></div>
      </div>`
    });
    sheet.style.background = 'transparent';
    sheet.style.boxShadow = 'none';
    sheet.querySelectorAll('[data-k]').forEach((b) => { b.onclick = () => { close(); resolve(options[+b.dataset.k].value); }; });
    sheet.querySelector('[data-no]').onclick = () => { close(); resolve(null); };
    sheet.previousElementSibling.addEventListener('click', () => resolve(null));
  });
}

/* ---------- Imágenes ---------- */
/** Sustituye <img data-img="id"> por la imagen guardada. */
export async function hydrateImages(root = document) {
  const imgs = root.querySelectorAll('img[data-img]');
  for (const img of imgs) {
    const id = img.dataset.img;
    if (!id) continue;
    const url = await imageURL(id);
    if (url) img.src = url; else img.remove();
  }
}

/** Miniatura: foto si existe, si no emoji. */
export function thumb(obj, cls = '', fallback = '📦') {
  if (obj?.imageId) return `<div class="thumb ${cls}"><img data-img="${esc(obj.imageId)}" alt=""></div>`;
  return `<div class="thumb ${cls}">${esc(obj?.emoji || fallback)}</div>`;
}

/**
 * Selector de foto para formularios. Devuelve HTML; luego llamar bindPhotoPicker(sheet, obj).
 * Al guardar usar await picker.commit() → imageId final.
 */
export function photoPickerHTML(obj, fallback = '📷') {
  return `<div class="photo-picker" data-photo>
    <label class="ph">
      ${obj?.imageId ? `<img data-img="${esc(obj.imageId)}" alt="">` : `<span data-emoji>${esc(obj?.emoji || fallback)}</span>`}
      <span class="cam"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></span>
      <input type="file" accept="image/*">
    </label>
    <div class="acts">
      <button type="button" class="link-btn" data-photo-emoji>Ícono</button>
      <button type="button" class="link-btn" data-photo-paste>Pegar</button>
      <button type="button" class="link-btn" data-photo-adjust hidden>Ajustar</button>
      <button type="button" class="link-btn" data-photo-remove ${obj?.imageId ? '' : 'hidden'} style="color:var(--red)">Quitar foto</button>
    </div>
  </div>`;
}

/** Selector de íconos: grupos, buscador y campo para cualquier emoji. Llama onPick(emoji). */
function openEmojiSheet(current, onPick) {
  const grid = (groups) => groups.map(([name, , list]) => `<div class="emoji-group">${esc(name)}</div><div class="emoji-grid">${[...new Set(list)].map((e) => `<button type="button" class="${e === current ? 'active' : ''}">${e}</button>`).join('')}</div>`).join('');
  const { sheet: es, close } = openSheet({
    title: 'Elige un ícono', cancelLabel: 'Cerrar',
    body: `<div class="search emoji-search">${ICONS.search}<input type="search" placeholder="Buscar: comida, cita, viaje, ropa…" data-esearch></div>
      <div data-egrid>${grid(EMOJI_GROUPS)}</div>
      <div class="form-group" style="margin-top:12px">
        <div class="field"><label>¿No está? Escribe o pega uno</label><input data-eown maxlength="8" placeholder="😀" style="width:70px;font-size:22px;text-align:center"></div>
      </div>`
  });
  const bind = () => es.querySelectorAll('.emoji-grid button').forEach((b) => { b.onclick = () => { onPick(b.textContent); close(); }; });
  bind();
  const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  es.querySelector('[data-esearch]').addEventListener('input', (e) => {
    const q = norm(e.target.value.trim());
    const groups = q ? EMOJI_GROUPS.filter(([n, words]) => norm(n + ' ' + words).includes(q)) : EMOJI_GROUPS;
    es.querySelector('[data-egrid]').innerHTML = groups.length ? grid(groups) : '<p class="muted center small" style="padding:16px">Sin resultados. Prueba otra palabra o escribe el emoji abajo.</p>';
    bind();
  });
  es.querySelector('[data-eown]').addEventListener('change', (e) => {
    const v = [...e.target.value.trim()].slice(0, 4).join('');
    if (v && /\p{Extended_Pictographic}/u.test(v)) { onPick(v); close(); } else if (v) toast('Escribe un emoji');
  });
  return es;
}

/** Hoja para elegir un ícono. Devuelve el emoji o null. */
export function pickEmoji(current) {
  return new Promise((resolve) => {
    let picked = null;
    const es = openEmojiSheet(current, (e) => { picked = e; });
    const obs = new MutationObserver(() => { if (!es.isConnected) { obs.disconnect(); resolve(picked); } });
    obs.observe(document.getElementById('sheetRoot'), { childList: true });
  });
}

export function bindPhotoPicker(sheet, obj = {}) {
  const box = sheet.querySelector('[data-photo]');
  const ph = box.querySelector('.ph');
  const input = box.querySelector('input[type=file]');
  const rmBtn = box.querySelector('[data-photo-remove]');
  const state = { blob: null, removed: false, emoji: obj.emoji || null };

  const showImg = (url) => {
    ph.querySelector('img, [data-emoji]')?.remove();
    const img = document.createElement('img'); img.src = url; img.alt = '';
    ph.prepend(img);
    rmBtn.hidden = false;
  };
  const showEmoji = (e) => {
    ph.querySelector('img, [data-emoji]')?.remove();
    const s = document.createElement('span'); s.dataset.emoji = ''; s.textContent = e;
    ph.prepend(s);
  };

  const adjBtn = box.querySelector('[data-photo-adjust]');
  let lastFile = null;
  // Toda foto pasa por el editor (encuadre 4:3 + estilo) para mantener la armonía visual.
  const edit = async (f) => {
    try {
      const blob = await openImageEditor(f);
      if (!blob) return;
      lastFile = f;
      state.blob = blob;
      state.removed = false;
      adjBtn.hidden = false;
      showImg(URL.createObjectURL(blob));
    } catch (e) { toast(e.message); }
  };
  input.addEventListener('change', () => {
    const f = input.files?.[0];
    input.value = '';
    if (f) edit(f);
  });
  adjBtn.addEventListener('click', () => { if (lastFile) edit(lastFile); });
  box.querySelector('[data-photo-paste]').addEventListener('click', async () => {
    try { edit(await imageFromClipboard()); } catch (e) { toast(e.message); }
  });
  rmBtn.addEventListener('click', () => {
    state.blob = null; state.removed = true; rmBtn.hidden = true; adjBtn.hidden = true;
    showEmoji(state.emoji || '📷');
  });
  box.querySelector('[data-photo-emoji]').addEventListener('click', () => {
    openEmojiSheet(state.emoji, (e) => {
      state.emoji = e;
      if (!state.blob && (state.removed || !obj.imageId)) showEmoji(state.emoji);
    });
  });


  return {
    get emoji() { return state.emoji; },
    setEmoji(e) {
      state.emoji = e;
      if (!state.blob && (state.removed || !obj.imageId)) showEmoji(e);
    },
    /** Guarda la foto nueva (si hay) y devuelve el imageId final. */
    async commit() {
      if (state.blob) return saveImage(state.blob);
      if (state.removed) return null;
      return obj.imageId || null;
    },
    /** imageId anterior que debe borrarse después de guardar */
    get oldToDelete() { return (state.blob || state.removed) ? obj.imageId : null; }
  };
}

/* ---------- Campos ---------- */
export const field = (label, input, cls = '') => `<div class="field ${cls}"><label>${esc(label)}</label>${input}</div>`;
export const segmented = (name, options, value) =>
  `<div class="segmented" data-seg="${name}">${options.map(([v, l]) => `<button type="button" data-v="${esc(v)}" class="${v === value ? 'active' : ''}">${esc(l)}</button>`).join('')}</div>`;
export function bindSegmented(root, name, onChange) {
  const seg = root.querySelector(`[data-seg="${name}"]`);
  if (!seg) return () => null;
  seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
    seg.querySelectorAll('button').forEach((x) => x.classList.toggle('active', x === b));
    onChange?.(b.dataset.v);
  }));
  return () => seg.querySelector('.active')?.dataset.v;
}
export const val = (root, name) => root.querySelector(`[name="${name}"]`)?.value?.trim() ?? '';

export const CHEV = '<svg class="chev" viewBox="0 0 8 13"><path d="M1.5 1.5l5 5-5 5"/></svg>';
export const ICONS = {
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  left: '<svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg>',
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  cart: '<svg viewBox="0 0 24 24"><path d="M3 4h2.2l2.3 11.2a1.5 1.5 0 0 0 1.5 1.2h8.6a1.5 1.5 0 0 0 1.5-1.1L21 8H6.1"/></svg>'
};
