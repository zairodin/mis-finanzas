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

/** El similar más barato por kilo/litro/pieza, de tamaño parecido (±40 %). Requiere conocer el contenido del producto. */
export function bestSimilar(p, results, generic) {
  const a = productSize(p);
  if (!a || generic.length < 1) return null;
  const pool = results.map((r) => {
    const b = sizeOf(r.title);
    const have = new Set(tokens(r.title));
    const hit = generic.filter((w) => has(have, w)).length / generic.length;
    if (!b || b.base !== a.base || r.available === false || !(r.price > 0) || hit < 0.99) return null;
    const ratio = b.amount / a.amount;
    if (ratio < 0.6 || ratio > 1.4) return null;
    const equivPrice = Math.round((r.price / b.amount) * a.amount * 100) / 100;
    const ref = refPrice(p);
    if (ref && (equivPrice > ref * 2 || equivPrice < ref * 0.4)) return null; // casi seguro es un paquete o un error
    return { ...r, unit: r.price / b.amount, base: a.base, equivPrice };
  }).filter(Boolean).sort((x, y) => x.unit - y.unit);
  return pool[0] || null;
}
