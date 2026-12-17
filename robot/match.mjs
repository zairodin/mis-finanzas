// ¿Qué resultado de la tienda es el producto del usuario?
// - "Mismo producto": coinciden las palabras raras del nombre (marca, línea) y el tamaño.
// - "Similar": mismo tipo de producto y tamaño parecido, de otra marca (útil con marcas propias como las de Tiendas 3B).
const STOP = new Set(['para', 'con', 'sin', 'del', 'las', 'los', 'una', 'uno', 'por', 'pza', 'pzas', 'piezas', 'pieza', 'paquete', 'paq',
  'litro', 'litros', 'kilo', 'kilos', 'gramos', 'mililitros', 'tamano', 'presentacion', 'contenido', 'unidades', 'marca', 'tipo']);
export const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const stem = (w) => (w.length > 5 && w.endsWith('es') ? w.slice(0, -2) : w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w);
export const tokens = (s) => [...new Set(norm(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 3 && !STOP.has(w) && !/\d/.test(w)).map(stem))];
const has = (set, w) => set.has(w) || [...set].some((h) => h.length >= 5 && w.length >= 5 && (h.startsWith(w) || w.startsWith(h)));

const UNITS = [
  [/(\d+(?:[.,]\d+)?)\s*(?:l|lt|lts|litros?)\b/, 'L', 1], [/(\d+(?:[.,]\d+)?)\s*ml\b/, 'L', 1000],
  [/(\d+(?:[.,]\d+)?)\s*(?:kg|kilos?)\b/, 'kg', 1], [/(\d+(?:[.,]\d+)?)\s*(?:g|gr|grs|gramos)\b/, 'kg', 1000],
  [/(\d+)\s*(?:pz|pzas|piezas|unidades|toallitas|rollos|hojas|tabletas|capsulas|bolsas|panales)\b/, 'pz', 1]
];
/** Contenido escrito en un texto ("2.6 L", "700 ml", "80 pz") → { base, amount }. */
export function sizeOf(text) {
  const t = norm(text).replace(/ñ/g, 'n');
  for (const [re, base, div] of UNITS) {
    const m = t.match(re);
    if (m) return { base, amount: Number(m[1].replace(',', '.')) / div };
  }
  return null;
}
const BASES = { L: ['L', 1], ml: ['L', 1000], kg: ['kg', 1], g: ['kg', 1000], pz: ['pz', 1], m: ['m', 1] };
export function productSize(p) {
  if (Number(p.size) > 0 && BASES[p.sizeUnit]) { const [base, div] = BASES[p.sizeUnit]; return { base, amount: Number(p.size) / div }; }
  return sizeOf(p.name);
}
const nameOf = (p) => (p.watchQuery || p.name || '').trim();

/** Texto que el robot busca primero. */
export function queryOf(p) {
  const s = productSize(p);
  const named = sizeOf(nameOf(p));
  return (nameOf(p) + (s && !named && p.size ? ` ${p.size} ${p.sizeUnit}` : '')).trim();
}
/** Búsquedas más cortas por si la tienda no encuentra el nombre completo. */
export function fallbackQueries(p) {
  const w = norm(nameOf(p)).split(/\s+/).filter((x) => x.length >= 3 && !STOP.has(x) && !/\d/.test(x) && !['de', 'en'].includes(x));
  const out = [];
  if (w.length > 3) out.push(`${w[0]} ${w.slice(-2).join(' ')}`);
  if (w.length > 2) out.push(w.slice(-2).join(' '));
  return [...new Set(out)];
}

/** Último precio por pieza que el usuario pagó o vio. */
export function refPrice(p) {
  const all = [...(p.purchases || []), ...(p.seen || [])].filter((x) => Number(x.price) > 0).sort((a, b) => (a.date < b.date ? 1 : -1));
  return all[0] ? Number(all[0].price) : 0;
}

/** Peso de cada palabra del nombre: las que casi no aparecen en los resultados (marca) pesan más. */
export function weights(p, results) {
  const want = tokens(nameOf(p));
  const sets = results.map((r) => new Set(tokens(r.title)));
  const N = sets.length || 1;
  return want.map((w) => {
    const df = sets.filter((s) => has(s, w)).length;
    return { w, df, weight: Math.log((N + 1) / (df + 0.5)) + 0.4 };
  });
}

/** Puntaje 0–1 de "es el mismo producto". */
export function score(p, item, ws) {
  if (!ws.length || !(item.price > 0)) return 0;
  const have = new Set(tokens(item.title));
  const total = ws.reduce((a, x) => a + x.weight, 0);
  let s = ws.filter((x) => has(have, x.w)).reduce((a, x) => a + x.weight, 0) / total;
  const a = productSize(p);
  const b = sizeOf(item.title);
  if (a && b && a.base === b.base) s += Math.abs(a.amount - b.amount) / a.amount <= 0.06 ? 0.15 : -0.35;
  const ref = refPrice(p);
  if (ref) { const r = item.price / ref; if (r < 0.5 || r > 1.8) s -= 0.3; }
  if (item.available === false) s -= 0.1;
  return Math.max(0, Math.min(1, Math.round(s * 100) / 100));
}
export const AUTO_OK = 0.8; // a partir de aquí el robot lo vincula solo (el usuario puede cambiarlo)

/** Palabras del tipo de producto (sin la marca): las que sí aparecen en varios resultados. */
export function genericWords(p, ws) {
  return ws.filter((x) => x.df >= 2).map((x) => x.w);
}

/** Rango de precio aceptado para un similar, respecto a lo que pagaste (mismo nivel de precio). */
export const SIM_RANGE = [0.65, 1.35];

/** Palabras del tipo de producto para buscar similares: las genéricas o, si no hay, las primeras del nombre ("Cepillo dental …"). */
export function typeWords(p, generic) {
  if (generic.length) return generic.slice(0, 3);
  return tokens(nameOf(p)).slice(0, 2);
}

/**
 * Similares: mismo tipo de producto y en tu rango de precio, ordenados del más barato al más caro.
 * Con contenido conocido compara por kilo/litro/pieza (tamaño parecido ±40 %); sin contenido compara el precio tal cual.
 */
export function similars(p, results, generic, max = 3) {
  const a = productSize(p);
  const ref = refPrice(p);
  const words = generic.length ? generic : typeWords(p, generic);
  if (!words.length) return [];
  const need = words.length >= 3 ? 0.66 : 0.99;
  const seen = new Set();
  const pool = results.map((r) => {
    if (seen.has(r.id) || r.available === false || !(r.price > 0)) return null;
    seen.add(r.id);
    const have = new Set(tokens(r.title));
    if (words.filter((w) => has(have, w)).length / words.length < need) return null;
    const b = sizeOf(r.title);
    let equivPrice = r.price, unit = r.price, sized = false;
    if (a) {
      if (!b || b.base !== a.base) return null;
      const ratio = b.amount / a.amount;
      if (ratio < 0.6 || ratio > 1.4) return null;
      equivPrice = Math.round((r.price / b.amount) * a.amount * 100) / 100;
      unit = r.price / b.amount; sized = true;
    }
    if (ref && (equivPrice < ref * SIM_RANGE[0] || equivPrice > ref * SIM_RANGE[1])) return null;
    return { ...r, unit, base: a?.base, equivPrice, sized };
  }).filter(Boolean).sort((x, y) => x.equivPrice - y.equivPrice);
  return pool.slice(0, max);
}
/** Compatibilidad: el mejor similar. */
export const bestSimilar = (p, results, generic) => similars(p, results, generic, 1)[0] || null;
