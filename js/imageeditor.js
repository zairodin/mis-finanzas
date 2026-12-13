// Editor de fotos 100% en el dispositivo (sin IA en la nube, sin costo por foto).
// Unifica el estilo de todas las imágenes de la app:
//  1) Encuadre fijo 4:3 con sugerencia automática del objeto principal.
//  2) Tono "Natural": niveles, brillo, saturación y viñeta suave.
//  3) "Sin fondo": quita el fondo con IA en el dispositivo (bgremove.js, descarga única)
//     o usa una imagen ya recortada ("Copiar sujeto" en Fotos) y la pone sobre un fondo limpio.
import { openSheet, toast, segmented, bindSegmented, confirmSheet } from './ui.js';

export const OUT_W = 1200;
export const OUT_H = 900;
const RATIO = OUT_W / OUT_H; // 4:3
const WORK_MAX = 1800;       // tamaño máximo de trabajo (memoria del iPhone)

/* =================== Carga =================== */
async function loadImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('No se pudo abrir la imagen. Prueba con otra foto.'));
      i.src = url;
    });
    const s = Math.min(1, WORK_MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s);
    c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c;
  } finally { URL.revokeObjectURL(url); }
}

/** ¿La imagen tiene fondo transparente? (sujeto recortado) */
function hasTransparency(canvas) {
  const s = Math.min(1, 200 / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(canvas.width * s)); c.height = Math.max(1, Math.round(canvas.height * s));
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  let clear = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] < 200) clear++;
  return clear / (d.length / 4) > 0.03;
}

/* =================== Fondo liso (fotos de catálogo) =================== */
/** Si el borde de la imagen es casi de un solo color (ej. blanco de catálogo), devuelve ese color. */
function solidBackground(canvas) {
  const s = Math.min(1, 240 / Math.max(canvas.width, canvas.height));
  const w = Math.max(8, Math.round(canvas.width * s)), h = Math.max(8, Math.round(canvas.height * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const ring = [];
  const b = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (x >= b && y >= b && x < w - b && y < h - b) continue;
    const i = (y * w + x) * 4; ring.push([d[i], d[i + 1], d[i + 2]]);
  }
  const med = [0, 1, 2].map((k) => ring.map((p) => p[k]).sort((a, b2) => a - b2)[ring.length >> 1]);
  const close = ring.filter((p) => Math.hypot(p[0] - med[0], p[1] - med[1], p[2] - med[2]) < 24).length;
  return close / ring.length > 0.9 ? med : null;
}

/** Quita un fondo liso rellenando desde las orillas (sin IA, instantáneo). */
function cutSolid(canvas, bg) {
  const s = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
  const w = Math.round(canvas.width * s), h = Math.round(canvas.height * s);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d'); ctx.drawImage(canvas, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  const near = (p) => { const i = p * 4; return Math.hypot(d[i] - bg[0], d[i + 1] - bg[1], d[i + 2] - bg[2]) < 38; };
  const out = new Uint8Array(w * h); // 1 = fondo
  const stack = [];
  const seed = (p) => { if (!out[p] && near(p)) { out[p] = 1; stack.push(p); } };
  for (let x = 0; x < w; x++) { seed(x); seed((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
  while (stack.length) {
    const q = stack.pop(); const x = q % w;
    if (x > 0) seed(q - 1); if (x < w - 1) seed(q + 1);
    if (q >= w) seed(q - w); if (q < w * (h - 1)) seed(q + w);
  }
  const mc = document.createElement('canvas'); mc.width = w; mc.height = h;
  const m = mc.getContext('2d'); const id = m.createImageData(w, h);
  for (let p = 0; p < w * h; p++) id.data[p * 4 + 3] = out[p] ? 0 : 255;
  m.putImageData(id, 0, 0);
  const res = document.createElement('canvas'); res.width = canvas.width; res.height = canvas.height;
  const r = res.getContext('2d');
  r.drawImage(canvas, 0, 0);
  r.globalCompositeOperation = 'destination-in';
  r.filter = 'blur(0.8px)';
  r.drawImage(mc, 0, 0, res.width, res.height);
  return res;
}

/* =================== 1) Encuadre automático =================== */
/** Busca la ventana 4:3 con más "detalle" (bordes + color), con preferencia al centro. */
export function suggestCrop(canvas) {
  const W = canvas.width, H = canvas.height;
  const aw = 160, ah = Math.max(1, Math.round((H / W) * aw));
  const c = document.createElement('canvas');
  c.width = aw; c.height = ah;
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0, aw, ah);
  const d = ctx.getImageData(0, 0, aw, ah).data;
  const lum = new Float32Array(aw * ah);
  const sat = new Float32Array(aw * ah);
  for (let i = 0, p = 0; p < aw * ah; i += 4, p++) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    lum[p] = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    sat[p] = mx ? (mx - mn) / mx : 0;
  }
  // Mapa de interés + imagen integral
  const integ = new Float64Array((aw + 1) * (ah + 1));
  for (let y = 0; y < ah; y++) {
    let row = 0;
    for (let x = 0; x < aw; x++) {
      const p = y * aw + x;
      const ex = x < aw - 1 ? Math.abs(lum[p] - lum[p + 1]) : 0;
      const ey = y < ah - 1 ? Math.abs(lum[p] - lum[p + aw]) : 0;
      const nx = x / aw - 0.5, ny = y / ah - 0.55;
      const center = Math.exp(-(nx * nx + ny * ny) / (2 * 0.32 * 0.32));
      const s = ((ex + ey) / 40 + sat[p] * 0.9) * (0.35 + 0.65 * center);
      row += s;
      integ[(y + 1) * (aw + 1) + (x + 1)] = integ[y * (aw + 1) + (x + 1)] + row;
    }
  }
  const total = integ[ah * (aw + 1) + aw] || 1;
  const sumRect = (x, y, w, h) => {
    const x2 = x + w, y2 = y + h, A = aw + 1;
    return integ[y2 * A + x2] - integ[y * A + x2] - integ[y2 * A + x] + integ[y * A + x];
  };
  const baseW = Math.min(aw, ah * RATIO);
  const avgDensity = total / (aw * ah);
  let best = { score: -Infinity, cx: 0.5, cy: 0.5, k: 1 };
  // Zoom moderado (máx. ~1.4×): en fotos de artículos casi siempre se quiere el objeto completo.
  for (const k of [1, 0.92, 0.84, 0.76, 0.7]) {
    const w = Math.floor(baseW * k), h = Math.floor(w / RATIO);
    if (w < 8 || h < 6) continue;
    const b = Math.max(2, Math.round(w * 0.05)); // franja del borde
    for (let y = 0; y + h <= ah; y += 2) {
      for (let x = 0; x + w <= aw; x += 2) {
        const inside = sumRect(x, y, w, h);
        const inner = sumRect(x + b, y + b, w - 2 * b, h - 2 * b);
        const borderDensity = (inside - inner) / (w * h - (w - 2 * b) * (h - 2 * b));
        // Penaliza cortar cosas importantes en la orilla (ej. una llanta) y el exceso de zoom.
        const edgeCut = k < 1 ? Math.max(0, borderDensity / avgDensity - 0.8) * 0.12 : 0;
        const score = inside / total - 0.55 * k * k - edgeCut;
        if (score > best.score) best = { score, cx: (x + w / 2) / aw, cy: (y + h / 2) / ah, k };
      }
    }
  }
  return { cx: best.cx * W, cy: best.cy * H, zoom: 1 / best.k };
}

/* =================== 2) Tono "Natural" =================== */
/** Calcula una tabla de corrección (niveles + gamma) y el factor de saturación a partir de la foto completa. */
function analyzeTone(canvas) {
  const s = Math.min(1, 300 / Math.max(canvas.width, canvas.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(canvas.width * s)); c.height = Math.max(1, Math.round(canvas.height * s));
  const ctx = c.getContext('2d');
  ctx.drawImage(canvas, 0, 0, c.width, c.height);
  const d = ctx.getImageData(0, 0, c.width, c.height).data;
  const hist = new Uint32Array(256);
  let n = 0, satSum = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    const r = d[i], g = d[i + 1], b = d[i + 2];
    hist[Math.round(0.299 * r + 0.587 * g + 0.114 * b)]++;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    satSum += mx ? (mx - mn) / mx : 0;
    n++;
  }
  if (!n) return { lut: identity(), satF: 1 };
  const pct = (q) => { let acc = 0; for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= q * n) return v; } return 255; };
  const lo = pct(0.01), hi = Math.max(lo + 30, pct(0.99));
  let mean = 0;
  for (let v = 0; v < 256; v++) mean += v * hist[v];
  mean /= n;
  const stretched = Math.min(1, Math.max(0.02, (mean - lo) / (hi - lo)));
  const gamma = Math.min(1.3, Math.max(0.78, Math.log(0.5) / Math.log(stretched)));
  const lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) {
    let t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
    t = Math.pow(t, gamma);
    const out = 10 + t * 236;               // negros y blancos suaves
    lut[v] = Math.round(v * 0.25 + out * 0.75); // mezcla para no exagerar
  }
  const avgSat = satSum / n;
  const satF = avgSat > 0.42 ? 0.86 : avgSat > 0.3 ? 0.94 : avgSat < 0.15 ? 1.1 : 1;
  return { lut, satF };
}
const identity = () => { const l = new Uint8ClampedArray(256); for (let i = 0; i < 256; i++) l[i] = i; return l; };

function applyTone(ctx, w, h, tone) {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data, lut = tone.lut, sf = tone.satF;
  for (let i = 0; i < d.length; i += 4) {
    let r = lut[d[i]], g = lut[d[i + 1]], b = lut[d[i + 2]];
    if (sf !== 1) {
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      r = l + (r - l) * sf; g = l + (g - l) * sf; b = l + (b - l) * sf;
    }
    d[i] = r; d[i + 1] = g; d[i + 2] = b;
  }
  ctx.putImageData(img, 0, 0);
  // Viñeta suave
  const grd = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) / 2);
  grd.addColorStop(0, 'rgba(0,0,0,0)');
  grd.addColorStop(1, 'rgba(0,0,0,0.16)');
  ctx.fillStyle = grd;
  ctx.fillRect(0, 0, w, h);
}

/* =================== 3) Sin fondo (estudio) =================== */
function trimAlpha(canvas) {
  const ctx = canvas.getContext('2d');
  const { width: W, height: H } = canvas;
  const d = ctx.getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    if (d[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return { x: 0, y: 0, w: W, h: H };
  return { x: x0, y: y0, w: Math.min(W, x1 + 2) - x0, h: Math.min(H, y1 + 2) - y0 };
}

export const BACKDROPS = {
  claro:  { label: 'Claro',  stops: ['#f6f9f8', '#e8f0ed', '#d5e3de'], glow: 'rgba(255,255,255,0.9)',  shadow: 'rgba(20,40,35,0.28)' },
  oscuro: { label: 'Oscuro', stops: ['#33363b', '#222428', '#141517'], glow: 'rgba(255,255,255,0.10)', shadow: 'rgba(0,0,0,0.65)' },
  verde:  { label: 'Verde',  stops: ['#1f9a70', '#13795a', '#0b5741'], glow: 'rgba(255,255,255,0.22)', shadow: 'rgba(0,20,10,0.45)' }
};

function drawStudio(ctx, w, h, st) {
  const bd = BACKDROPS[st.bg] || BACKDROPS.claro;
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, bd.stops[0]); bg.addColorStop(0.62, bd.stops[1]); bg.addColorStop(1, bd.stops[2]);
  ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w * 0.5, h * 0.42, 10, w * 0.5, h * 0.42, w * 0.6);
  glow.addColorStop(0, bd.glow); glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);
  const src = st.cut, box = st.box;
  // Objeto escalado y apoyado en el "piso"
  const s = Math.min((w * 0.84) / box.w, (h * 0.76) / box.h);
  const dw = box.w * s, dh = box.h * s;
  const dx = (w - dw) / 2, floor = h * 0.87, dy = floor - dh;
  // Sombra en el piso
  ctx.save();
  ctx.fillStyle = bd.shadow;
  ctx.filter = `blur(${Math.round(w * 0.018)}px)`;
  ctx.beginPath();
  ctx.ellipse(w / 2, floor - h * 0.005, dw * 0.46, h * 0.028, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Objeto con tono ajustado
  const tmp = document.createElement('canvas');
  tmp.width = Math.max(1, Math.round(dw)); tmp.height = Math.max(1, Math.round(dh));
  const t = tmp.getContext('2d');
  t.imageSmoothingQuality = 'high';
  t.drawImage(src, box.x, box.y, box.w, box.h, 0, 0, tmp.width, tmp.height);
  const id = t.getImageData(0, 0, tmp.width, tmp.height);
  const dd = id.data, lut = st.tone.lut;
  for (let i = 0; i < dd.length; i += 4) { dd[i] = lut[dd[i]]; dd[i + 1] = lut[dd[i + 1]]; dd[i + 2] = lut[dd[i + 2]]; }
  t.putImageData(id, 0, 0);
  ctx.drawImage(tmp, dx, dy);
}

/* =================== Render =================== */
function cropRect(st) {
  const W = st.src.width, H = st.src.height;
  const baseW = Math.min(W, H * RATIO);
  const cw = baseW / st.zoom, ch = cw / RATIO;
  st.cx = Math.min(W - cw / 2, Math.max(cw / 2, st.cx));
  st.cy = Math.min(H - ch / 2, Math.max(ch / 2, st.cy));
  return { x: st.cx - cw / 2, y: st.cy - ch / 2, w: cw, h: ch };
}
function renderTo(ctx, w, h, st) {
  ctx.clearRect(0, 0, w, h);
  if (st.mode === 'studio' && st.cut) { drawStudio(ctx, w, h, st); return; }
  const r = cropRect(st);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(st.src, r.x, r.y, r.w, r.h, 0, 0, w, h);
  if (st.mode === 'natural') applyTone(ctx, w, h, st.tone);
}

/* =================== Editor (hoja) =================== */
const CUTS = new WeakMap(); // File → canvas sin fondo (para "Ajustar" sin recalcular)
let lastBg = 'claro';

/** Abre el editor. Devuelve un Blob JPEG 1200×900 o null si se cancela. */
export async function openImageEditor(file) {
  let src;
  try { src = await loadImage(file); } catch (e) { toast(e.message); return null; }
  const alpha = hasTransparency(src);
  const solid = alpha ? null : solidBackground(src); // foto de catálogo con fondo liso
  const cut = alpha ? src : solid ? cutSolid(src, solid) : CUTS.get(file) || null;
  const auto = !!(alpha || solid);
  const st = { src, cut, box: cut ? trimAlpha(cut) : null, tone: analyzeTone(src), bg: lastBg,
    mode: auto ? 'studio' : 'natural', cx: 0, cy: 0, zoom: 1 };
  Object.assign(st, auto ? { cx: src.width / 2, cy: src.height / 2, zoom: 1 } : suggestCrop(src));

  return new Promise((resolve) => {
    let done = false;
    const finish = (v) => { if (!done) { done = true; resolve(v); } };
    const { sheet } = openSheet({
      title: 'Ajustar foto',
      saveLabel: 'Usar',
      cancelLabel: 'Cancelar',
      body: `
        <div class="editor-stage" data-stage><canvas></canvas><div class="editor-grid"></div>
          <div class="editor-busy" data-busy hidden><div class="spin"></div><span data-busytext></span></div></div>
        <p class="faint xs center" data-hint style="margin:8px 0 14px"></p>
        <div class="form-label">Estilo</div>
        <div style="margin-bottom:14px">${segmented('emode', [['natural', 'Natural'], ['original', 'Original'], ['studio', 'Sin fondo']], st.mode)}</div>
        <div class="card" data-zoomrow>
          <div class="row"><span class="small muted">Zoom</span><input type="range" min="1" max="4" step="0.01" value="${st.zoom}" data-zoom class="grow"></div>
          <button type="button" class="btn secondary block small" data-auto style="margin-top:10px">✨ Encuadre automático</button>
        </div>
        <div class="card" data-bgrow hidden>
          <div class="row" style="justify-content:space-between"><span class="small muted">Fondo</span>
            <div class="swatches">${Object.entries(BACKDROPS).map(([k, b]) =>
              `<button type="button" class="swatch" data-bg="${k}" aria-label="${b.label}" style="background:linear-gradient(${b.stops[0]},${b.stops[2]})"></button>`).join('')}</div>
          </div>
        </div>`,
      onSave: async () => {
        if (busyOn) return false;
        const out = document.createElement('canvas');
        out.width = OUT_W; out.height = OUT_H;
        renderTo(out.getContext('2d'), OUT_W, OUT_H, st);
        const blob = await new Promise((r) => out.toBlob(r, 'image/jpeg', 0.82));
        if (st.mode === 'studio') lastBg = st.bg;
        finish(blob);
      }
    });
    // Cancelar o cerrar la hoja = null
    const obs = new MutationObserver(() => { if (!sheet.isConnected) { obs.disconnect(); finish(null); } });
    obs.observe(document.getElementById('sheetRoot'), { childList: true });

    const $ = (s) => sheet.querySelector(s);
    const stage = $('[data-stage]');
    const canvas = stage.querySelector('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const zoomIn = $('[data-zoom]');
    const hint = $('[data-hint]');
    const zoomRow = $('[data-zoomrow]');
    const bgRow = $('[data-bgrow]');
    const saveBtn = $('[data-sheet="save"]');

    let busyOn = false;
    const busy = (on, text = '') => {
      busyOn = on;
      $('[data-busy]').hidden = !on;
      $('[data-busytext]').textContent = text;
      saveBtn.disabled = on;
    };

    const size = () => {
      const w = stage.clientWidth || 340;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(w * dpr); canvas.height = Math.round((w / RATIO) * dpr);
    };
    let raf = 0;
    const draw = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => renderTo(ctx, canvas.width, canvas.height, st)); };
    const setSeg = (m) => sheet.querySelectorAll('[data-seg="emode"] button').forEach((b) => b.classList.toggle('active', b.dataset.v === m));
    const syncUI = () => {
      const studio = st.mode === 'studio';
      zoomRow.hidden = studio;
      bgRow.hidden = !studio;
      stage.classList.toggle('locked', studio);
      sheet.querySelectorAll('[data-bg]').forEach((b) => b.classList.toggle('active', b.dataset.bg === st.bg));
      hint.textContent = studio
        ? (solid ? 'Detectamos un fondo liso y lo cambiamos por el de la app' : 'Solo el objeto, sobre un fondo limpio')
        : 'Arrastra para mover · pellizca o usa el zoom';
      zoomIn.value = st.zoom;
      setSeg(st.mode);
    };

    // Quita el fondo con IA en el dispositivo (descarga única de ~44 MB).
    const ensureCut = async () => {
      if (st.cut) return true;
      const { removeBackground, isModelCached } = await import('./bgremove.js');
      if (!(await isModelCached())) {
        const ok = await confirmSheet({
          title: 'Quitar fondo',
          message: 'La primera vez se descarga una herramienta de 44 MB que se queda guardada en este dispositivo. Después funciona sin costo y sin internet. Te recomendamos usar Wi-Fi.',
          confirm: 'Descargar y continuar', destructive: false
        });
        if (!ok) return false;
      }
      busy(true, 'Preparando…');
      try {
        st.cut = await removeBackground(src, (p) => busy(true, p.phase === 'download'
          ? `Descargando herramienta… ${Math.round((100 * p.loaded) / p.total)}%`
          : 'Quitando fondo… (unos segundos)'));
        st.box = trimAlpha(st.cut);
        CUTS.set(file, st.cut);
        return true;
      } catch (e) {
        console.error(e);
        toast('No se pudo quitar el fondo. Revisa tu conexión e inténtalo de nuevo.');
        return false;
      } finally { busy(false); }
    };

    bindSegmented(sheet, 'emode', async (m) => {
      if (busyOn) { setSeg(st.mode); return; }
      if (m === 'studio') {
        setSeg('studio');
        if (!(await ensureCut())) { syncUI(); return; }
      }
      st.mode = m; syncUI(); draw();
    });
    sheet.querySelectorAll('[data-bg]').forEach((b) => b.addEventListener('click', () => { st.bg = b.dataset.bg; syncUI(); draw(); }));

    zoomIn.addEventListener('input', () => { st.zoom = Number(zoomIn.value); draw(); });
    $('[data-auto]').addEventListener('click', () => { Object.assign(st, suggestCrop(src)); syncUI(); draw(); });

    // Arrastrar y pellizcar
    const pts = new Map();
    let start = null;
    const snapshot = () => {
      const arr = [...pts.values()];
      const r = cropRect(st);
      start = { cx: st.cx, cy: st.cy, zoom: st.zoom, scale: r.w / stage.clientWidth, x: arr[0].x, y: arr[0].y,
        dist: arr.length > 1 ? Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y) : 0 };
    };
    stage.addEventListener('pointerdown', (e) => {
      if (st.mode === 'studio' || busyOn) return;
      stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      snapshot();
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !start) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const arr = [...pts.values()];
      if (arr.length > 1 && start.dist) {
        const dist = Math.hypot(arr[0].x - arr[1].x, arr[0].y - arr[1].y);
        st.zoom = Math.min(4, Math.max(1, start.zoom * (dist / start.dist)));
      } else {
        st.cx = start.cx - (arr[0].x - start.x) * start.scale;
        st.cy = start.cy - (arr[0].y - start.y) * start.scale;
      }
      zoomIn.value = st.zoom;
      draw();
    });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size) snapshot(); else start = null; };
    stage.addEventListener('pointerup', up);
    stage.addEventListener('pointercancel', up);
    stage.addEventListener('wheel', (e) => {
      if (st.mode === 'studio') return;
      e.preventDefault();
      st.zoom = Math.min(4, Math.max(1, st.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08)));
      zoomIn.value = st.zoom; draw();
    }, { passive: false });

    requestAnimationFrame(() => { size(); syncUI(); draw(); });
  });
}

/** Lee una imagen del portapapeles (p. ej. "Copiar sujeto" en Fotos). */
export async function imageFromClipboard() {
  if (!navigator.clipboard?.read) throw new Error('Tu navegador no permite pegar imágenes aquí');
  const items = await navigator.clipboard.read();
  for (const it of items) {
    const type = it.types.find((t) => t.startsWith('image/'));
    if (type) return new File([await it.getType(type)], 'pegada.png', { type });
  }
  throw new Error('No hay ninguna imagen copiada');
}
