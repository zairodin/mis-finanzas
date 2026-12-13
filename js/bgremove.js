// Quitar fondo 100% en el dispositivo con un modelo de IA pequeño (RMBG-1.4 cuantizado, ~44 MB).
// Se descarga una sola vez (queda en la caché del navegador) y no tiene costo por foto.
// Se carga solo cuando el usuario elige "Estudio" en una foto con fondo.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1';
const MODEL = 'briaai/RMBG-1.4';

let loading = null;

function load(onProgress) {
  if (!loading) {
    loading = (async () => {
      const T = await import(LIB);
      T.env.allowLocalModels = false;
      const files = {};
      const progress_callback = (p) => {
        if (p.status !== 'progress' || !p.total) return;
        files[p.file] = { loaded: p.loaded, total: p.total };
        const all = Object.values(files);
        const loaded = all.reduce((a, f) => a + f.loaded, 0);
        const total = all.reduce((a, f) => a + f.total, 0);
        onProgress?.({ phase: 'download', loaded, total });
      };
      const model = await T.AutoModel.from_pretrained(MODEL, {
        config: { model_type: 'custom' }, dtype: 'q8', device: 'wasm', progress_callback
      });
      const processor = await T.AutoProcessor.from_pretrained(MODEL, {
        config: {
          do_normalize: true, do_pad: false, do_rescale: true, do_resize: true,
          image_mean: [0.5, 0.5, 0.5], image_std: [1, 1, 1], resample: 2,
          rescale_factor: 1 / 255, size: { width: 1024, height: 1024 },
          feature_extractor_type: 'ImageFeatureExtractor'
        }
      });
      return { T, model, processor };
    })().catch((e) => { loading = null; throw e; });
  }
  return loading;
}

/** ¿Ya se descargó el modelo en este dispositivo? (para avisar antes de descargar) */
export async function isModelCached() {
  try {
    const c = await caches.open('transformers-cache');
    return (await c.keys()).some((r) => r.url.includes('RMBG-1.4') && r.url.includes('.onnx'));
  } catch { return false; }
}

/**
 * Devuelve un canvas del mismo tamaño con el fondo transparente.
 * onProgress({ phase: 'download'|'process', loaded, total })
 */
export async function removeBackground(canvas, onProgress) {
  const { T, model, processor } = await load(onProgress);
  onProgress?.({ phase: 'process' });
  // Entrada reducida: el modelo trabaja a 1024 px de todos modos.
  const s = Math.min(1, 1024 / Math.max(canvas.width, canvas.height));
  const small = document.createElement('canvas');
  small.width = Math.round(canvas.width * s); small.height = Math.round(canvas.height * s);
  small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height);
  const image = T.RawImage.fromCanvas(small);
  const { pixel_values } = await processor(image);
  const { output } = await model({ input: pixel_values });
  const mask = await T.RawImage.fromTensor(output[0].mul(255).to('uint8')).resize(small.width, small.height);

  const alpha = cleanMask(mask.data, small.width, small.height);

  // Máscara a resolución completa, aplicada con suavizado.
  const mc = document.createElement('canvas');
  mc.width = small.width; mc.height = small.height;
  const mctx = mc.getContext('2d');
  const mid = mctx.createImageData(mc.width, mc.height);
  for (let i = 0; i < alpha.length; i++) { mid.data[i * 4 + 3] = alpha[i]; }
  mctx.putImageData(mid, 0, 0);

  const out = document.createElement('canvas');
  out.width = canvas.width; out.height = canvas.height;
  const o = out.getContext('2d');
  o.drawImage(canvas, 0, 0);
  o.globalCompositeOperation = 'destination-in';
  o.imageSmoothingQuality = 'high';
  o.drawImage(mc, 0, 0, out.width, out.height);
  o.globalCompositeOperation = 'source-over';
  return out;
}

/**
 * Deja solo el objeto principal: conserva la mancha más grande (y las que estén cerca de ella)
 * y descarta objetos sueltos en las orillas (ej. otra moto cortada a un lado).
 */
function cleanMask(m, w, h) {
  const lab = new Int32Array(w * h).fill(-1);
  const comps = [];
  const stack = [];
  for (let p = 0; p < w * h; p++) {
    if (m[p] < 128 || lab[p] !== -1) continue;
    const id = comps.length;
    const c = { area: 0, x0: w, y0: h, x1: 0, y1: 0, cx: 0, cy: 0 };
    lab[p] = id; stack.push(p);
    while (stack.length) {
      const q = stack.pop(); const x = q % w, y = (q / w) | 0;
      c.area++; c.cx += x; c.cy += y;
      if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      const nb = [x > 0 ? q - 1 : -1, x < w - 1 ? q + 1 : -1, y > 0 ? q - w : -1, y < h - 1 ? q + w : -1];
      for (const n of nb) if (n >= 0 && lab[n] === -1 && m[n] >= 128) { lab[n] = id; stack.push(n); }
    }
    c.cx /= c.area; c.cy /= c.area;
    comps.push(c);
  }
  if (!comps.length) return m;
  // Puntaje: área, con preferencia por lo que está cerca del centro.
  const score = (c) => c.area * (1.2 - Math.min(1, Math.hypot(c.cx / w - 0.5, c.cy / h - 0.5) * 1.6));
  const main = comps.reduce((a, b) => (score(b) > score(a) ? b : a));
  const pad = Math.max(w, h) * 0.04;
  const keep = comps.map((c) => {
    if (c === main) return true;
    const near = c.x1 >= main.x0 - pad && c.x0 <= main.x1 + pad && c.y1 >= main.y0 - pad && c.y0 <= main.y1 + pad;
    const touchesEdge = c.x0 <= 1 || c.y0 <= 1 || c.x1 >= w - 2 || c.y1 >= h - 2;
    return near && !(touchesEdge && c.area > main.area * 0.15);
  });
  const out = new Uint8ClampedArray(w * h);
  for (let p = 0; p < w * h; p++) {
    const l = lab[p];
    if (l >= 0) { out[p] = keep[l] ? m[p] : 0; continue; }
    // Bordes suaves (valores < 128): se conservan solo si tocan algo que se queda.
    if (!m[p]) continue;
    const x = p % w, y = (p / w) | 0;
    let ok = false;
    for (let dy = -2; dy <= 2 && !ok; dy++) for (let dx = -2; dx <= 2 && !ok; dx++) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const ll = lab[yy * w + xx];
      if (ll >= 0 && keep[ll]) ok = true;
    }
    if (ok) out[p] = m[p];
  }
  return out;
}
