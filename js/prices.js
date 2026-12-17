// Comparador de precios: precios por tienda, precio por litro/kilo, canasta y buenos precios.
// Fuentes: compras registradas (p.purchases), "precios vistos" (p.seen) que el usuario anota sin comprar
// y precios en línea que encuentra el robot (state.offers, ver robot/robot.mjs).
import { state } from './store.js';
import { normalize, sum, diffDays, todayISO, toISO } from './utils.js';

export const MAX_AGE = 180;      // días: precios más viejos no cuentan para comparar
export const DEAL_DROP = 0.10;   // 10% por debajo del promedio = buen precio
export const DEAL_DAYS = 21;     // buenos precios de las últimas 3 semanas
export const TRIP_COST = 15;     // cada tienda extra "cuesta" $15 (tiempo y traslado) al decidir dónde ir
export const ONLINE_MAX_AGE = 7; // días: un precio en línea más viejo ya no se usa
export const ONLINE_DEAL = 0.15; // en línea: 15% o más por debajo de su precio normal = oferta

export const storeKey = (s) => normalize(s || '').replace(/\s+/g, ' ').trim();
const age = (date) => diffDays(date, todayISO());

/* ---------- Precios en línea (robot) ---------- */
const localDay = (iso) => (iso ? toISO(new Date(iso)) : '');
/** Fecha del último precio confirmado de una fila del robot. */
const offerDate = (o) => o.history?.length ? o.history[o.history.length - 1][0] : localDay(o.checkedAt);
/** Todas las filas del robot para el producto (incluye las que esperan confirmación). */
export const offersOf = (p) => Object.values(state.offers || {}).filter((o) => o && o.productId === p.id);
/** Precios en línea vigentes del producto: mismo producto o similar, de los últimos días. */
export function onlinePrices(p) {
  if (p.watch === false) return [];
  return offersOf(p).filter((o) => o.item?.price > 0 && ['auto', 'manual', 'similar'].includes(o.match) && age(offerDate(o)) <= ONLINE_MAX_AGE);
}
const onlineEntry = (o) => ({
  id: 'on:' + o.store, date: offerDate(o), store: o.storeName,
  price: o.match === 'similar' ? (o.equivPrice || o.item.price) : o.item.price,
  kind: o.match === 'similar' ? 'similar' : 'linea', url: o.item.url, title: o.item.title, listPrice: o.item.listPrice || 0
});

/** Todos los precios conocidos del producto, del más viejo al más nuevo. */
export function priceEntries(p) {
  const out = [];
  for (const x of p.purchases || []) if (Number(x.price) > 0) out.push({ id: x.id, date: x.date, price: Number(x.price), store: (x.store || '').trim(), kind: 'compra' });
  for (const x of p.seen || []) if (Number(x.price) > 0) out.push({ id: x.id, date: x.date, price: Number(x.price), store: (x.store || '').trim(), kind: 'visto', note: x.note || '' });
  for (const o of onlinePrices(p)) out.push(onlineEntry(o));
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Nombre "oficial" de cada tienda: el escrito más reciente en todos los productos (Walmart = walmart). */
function storeNames() {
  const names = new Map();
  const all = state.products.flatMap((p) => [...(p.purchases || []), ...(p.seen || [])]).filter((x) => (x.store || '').trim())
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  for (const x of all) {
    const n = x.store.trim();
    const k = storeKey(n);
    const prev = names.get(k);
    // Preferir el que tiene mayúsculas si el más reciente está todo en minúsculas
    if (!prev || n !== n.toLowerCase() || prev === prev.toLowerCase()) names.set(k, n);
  }
  return names;
}
export const storeLabel = (s) => storeNames().get(storeKey(s)) || s;

/** Resumen por tienda (solo precios con tienda y de los últimos MAX_AGE días). Ordenado del más barato al más caro. */
export function storePrices(p, names = storeNames()) {
  const map = new Map();
  for (const e of priceEntries(p)) {
    if (!e.store || age(e.date) > MAX_AGE) continue;
    const k = storeKey(e.store);
    const s = map.get(k) || { key: k, store: names.get(k) || e.store, entries: [] };
    s.entries.push(e);
    map.set(k, s);
  }
  return [...map.values()].map((s) => {
    const last = s.entries[s.entries.length - 1];
    const prices = s.entries.map((e) => e.price);
    return { key: s.key, store: s.store, last: last.price, lastDate: last.date, lastKind: last.kind, lastEntry: last, min: Math.min(...prices), avg: sum(prices) / prices.length, count: prices.length };
  }).sort((a, b) => a.last - b.last);
}

/** Mejor tienda del producto y cuánto más caras son las demás. */
export function bestOf(p) {
  const list = storePrices(p);
  if (!list.length) return null;
  const best = list[0];
  return { best, list, worst: list[list.length - 1], savePct: list.length > 1 ? ((list[list.length - 1].last - best.last) / list[list.length - 1].last) * 100 : 0 };
}

/* ---------- Contenido y precio por litro/kilo ---------- */
export const SIZE_UNITS = ['L', 'ml', 'kg', 'g', 'pz', 'm'];
const BASE = { L: ['L', 1], ml: ['L', 1000], kg: ['kg', 1], g: ['kg', 1000], pz: ['pz', 1], m: ['m', 1] };
export function sizeBase(p) {
  const size = Number(p.size);
  if (!(size > 0) || !BASE[p.sizeUnit]) return null;
  const [base, div] = BASE[p.sizeUnit];
  return { base, amount: size / div };
}
/** Precio por L / kg / pz / m, o null si el producto no tiene contenido. */
export function unitPrice(p, price) {
  const b = sizeBase(p);
  return b && price > 0 ? { value: price / b.amount, base: b.base } : null;
}
export const fmtSize = (p) => (Number(p.size) > 0 && p.sizeUnit ? `${Number(p.size)} ${p.sizeUnit}` : '');

const STOP = new Set(['para', 'con', 'sin', 'de', 'del', 'la', 'el', 'los', 'las', 'pza', 'pzas', 'piezas', 'litro', 'litros', 'kilo', 'kilos', 'gramos', 'paquete']);
const words = (s) => normalize(s).split(/[^a-z0-9ñ]+/).filter((w) => w.length >= 4 && !STOP.has(w) && !/\d/.test(w));

/** Otras presentaciones parecidas (misma categoría, misma medida base y alguna palabra en común). */
export function presentations(p) {
  const b = sizeBase(p);
  if (!b) return [];
  const mine = new Set(words(p.name));
  return state.products
    .filter((o) => o.id !== p.id && o.category === p.category && sizeBase(o)?.base === b.base && words(o.name).some((w) => mine.has(w)))
    .map((o) => ({ p: o, best: bestOf(o) }))
    .filter((x) => x.best)
    .map((x) => ({ ...x, unit: unitPrice(x.p, x.best.best.last) }));
}

/* ---------- Buenos precios ---------- */
/** Precios recientes claramente por debajo del promedio del producto. */
export function deals() {
  const out = [];
  for (const p of state.products) {
    // Tus compras y precios vistos: comparados contra tu propio promedio.
    const es = priceEntries(p).filter((e) => age(e.date) <= MAX_AGE && (e.kind === 'compra' || e.kind === 'visto'));
    for (const e of es) {
      if (age(e.date) > DEAL_DAYS) continue;
      const others = es.filter((o) => o !== e);
      if (others.length < 2) continue;
      const avg = sum(others, (o) => o.price) / others.length;
      const pct = ((avg - e.price) / avg) * 100;
      if (pct >= DEAL_DROP * 100) out.push({ p, entry: e, avg, pct });
    }
    // En línea (mismo producto): la tienda marca precio "antes", o está por debajo de su precio normal reciente.
    for (const o of onlinePrices(p)) {
      if (o.match === 'similar') continue;
      const price = o.item.price;
      const recent = (o.history || []).filter((h) => age(h[0]) <= 45).map((h) => h[1]).slice(0, -1).sort((a, b) => a - b);
      const median = recent.length >= 3 ? recent[Math.floor(recent.length / 2)] : 0;
      const before = Math.max(o.item.listPrice > price ? o.item.listPrice : 0, median);
      if (!before) continue;
      const pct = ((before - price) / before) * 100;
      if (pct >= ONLINE_DEAL * 100) out.push({ p, entry: onlineEntry(o), avg: before, pct, online: true });
    }
  }
  // Un aviso por producto: el mejor descuento
  const best = new Map();
  for (const d of out) if (!best.has(d.p.id) || best.get(d.p.id).pct < d.pct) best.set(d.p.id, d);
  return [...best.values()].sort((a, b) => b.pct - a.pct);
}
export const isDeal = (p, entry) => deals().some((d) => d.p.id === p.id && d.entry.id === entry.id);

/* ---------- Canasta: ¿dónde conviene esta vez? ---------- */
export const basketQty = (p) => (Number(p.minStock) > Number(p.stock) ? Math.max(1, Math.ceil(Number(p.minStock) - Number(p.stock))) : 1);

export function basket(products) {
  const stores = new Map();
  const split = [];
  const unknown = [];
  const cheapest = new Map(); // p.id → { store, price, qty }
  for (const p of products) {
    const qty = basketQty(p);
    const sp = storePrices(p);
    if (!sp.length) { unknown.push(p); continue; }
    cheapest.set(p.id, { store: sp[0].store, price: sp[0].last, qty });
    split.push({ p, qty, store: sp[0].store, price: sp[0].last, similar: sp[0].lastKind === 'similar' });
    for (const s of sp) {
      const st = stores.get(s.key) || { key: s.key, store: s.store, total: 0, items: [] };
      st.total += s.last * qty;
      st.items.push({ p, qty, price: s.last, date: s.lastDate });
      stores.set(s.key, st);
    }
  }
  const priced = products.filter((p) => !unknown.includes(p));
  // Plan por tienda: lo que tiene se compra ahí; lo que le falta, donde esté más barato.
  const ranking = [...stores.values()].map((s) => {
    const missing = priced.filter((p) => !s.items.some((i) => i.p === p));
    const rest = missing.map((p) => ({ p, ...cheapest.get(p.id) }));
    const restTotal = sum(rest, (x) => x.price * x.qty);
    const extraStores = [...new Set(rest.map((x) => storeKey(x.store)))];
    const planTotal = s.total + restTotal;
    return { ...s, covered: s.items.length, missing, rest, planTotal, extraStores, score: planTotal + TRIP_COST * extraStores.length };
  }).sort((a, b) => a.score - b.score || a.planTotal - b.planTotal);
  const splitTotal = sum(split, (x) => x.price * x.qty);
  const splitStores = [...new Set(split.map((x) => storeKey(x.store)))].length;
  return { ranking, best: ranking[0] || null, split, splitTotal, splitStores, unknown, priced: priced.length };
}

/** Contenido escrito en el nombre ("Detergente 5kg", "Leche 1.5 L", "Papel 12 rollos") → { size, unit } o null. */
export function sizeFromText(text) {
  const t = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const pats = [
    [/(\d+(?:[.,]\d+)?)\s*(?:ml|mililitros?)\b/, 'ml'],
    [/(\d+(?:[.,]\d+)?)\s*(?:l|lt|lts|litros?)\b/, 'L'],
    [/(\d+(?:[.,]\d+)?)\s*(?:kg|kgs|kilos?|kilogramos?)\b/, 'kg'],
    [/(\d+(?:[.,]\d+)?)\s*(?:g|gr|grs|gramos?)\b/, 'g'],
    [/(\d+(?:[.,]\d+)?)\s*(?:m|mts|metros?)\b/, 'm'],
    [/(\d+)\s*(?:pz|pza|pzas|piezas?|unidades|rollos?|hojas|tabletas|capsulas|bolsas|panales|toallitas|sobres|latas)\b/, 'pz']
  ];
  for (const [re, unit] of pats) {
    const m = t.match(re);
    if (m) { const size = Number(m[1].replace(',', '.')); if (size > 0) return { size, unit }; }
  }
  return null;
}
