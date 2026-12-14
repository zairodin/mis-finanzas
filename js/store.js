// Estado de la app en memoria + persistencia en IndexedDB.
import * as db from './db.js';
import { uid, todayISO, addDays, addMonths, blobToDataURL, dataURLToBlob } from './utils.js';

export const DEFAULT_SETTINGS = { alertDays: 5, notif: false, lastNotif: '', backupAt: '' };
/** Ajustes propios de cada dispositivo: no se sincronizan. */
export const LOCAL_SETTINGS = ['notif', 'lastNotif', 'backupAt'];
export const DEFAULT_PLAN = {
  income: [{ id: 'sueldo', name: 'Sueldo mensual', amount: 0 }],
  budgets: { productos: 0, servicios: 0, tarjetas: 0, gustos: 0, ahorro: 0 }
};

export const state = {
  cards: [], installments: [], products: [], services: [], goals: [], gustos: [],
  settings: { ...DEFAULT_SETTINGS },
  plan: structuredClone(DEFAULT_PLAN),
  offers: {},   // precios que encuentra el robot en tiendas en línea: id → datos (solo lectura)
  ready: false
};

export const COLLECTIONS = ['cards', 'installments', 'products', 'services', 'goals', 'gustos'];
const listeners = new Set();
export const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const emit = () => listeners.forEach((fn) => fn());

/* ---------- Ganchos de sincronización (los registra sync.js) ---------- */
let changeHook = null;      // (coll, id, deleted) → marca el cambio para subirlo a la nube
let remoteImage = null;     // (id) → Promise<Blob|null> descarga una foto que no está en este dispositivo
export function setSyncHooks({ onChange, fetchImage }) { changeHook = onChange; remoteImage = fetchImage; }
const changed = (coll, id, deleted = false) => { try { changeHook?.(coll, id, deleted); } catch (e) { console.warn(e); } };
/** Marca todo lo local como pendiente de subir (primer inicio de sesión, importación, ejemplo). */
export async function markAllChanged() {
  COLLECTIONS.forEach((c) => state[c].forEach((o) => changed(c, o.id)));
  changed('kv', 'settings'); changed('kv', 'plan');
  (await db.getAll('images')).forEach((r) => changed('images', r.id));
}

export async function load() {
  const [cards, installments, products, services, goals, gustos, kv] = await Promise.all(
    [...COLLECTIONS, 'kv'].map((s) => db.getAll(s))
  );
  Object.assign(state, { cards, installments, products, services, goals, gustos });
  const kvMap = Object.fromEntries(kv.map((r) => [r.key, r.value]));
  state.settings = { ...DEFAULT_SETTINGS, ...(kvMap.settings || {}) };
  state.plan = { ...structuredClone(DEFAULT_PLAN), ...(kvMap.plan || {}) };
  state.plan.budgets = { ...DEFAULT_PLAN.budgets, ...(state.plan.budgets || {}) };
  state.offers = kvMap.offers || {};
  state.ready = true;
  // Pide al navegador que no borre los datos (iOS lo respeta en apps instaladas).
  try { await navigator.storage?.persist?.(); } catch { /* sin soporte */ }
}

/* ---------- CRUD genérico ---------- */
export async function save(coll, obj) {
  if (!obj.id) obj.id = uid();
  if (!obj.createdAt) obj.createdAt = new Date().toISOString();
  obj.updatedAt = new Date().toISOString();
  const list = state[coll];
  const i = list.findIndex((x) => x.id === obj.id);
  if (i >= 0) list[i] = obj; else list.push(obj);
  await db.put(coll, obj);
  changed(coll, obj.id);
  emit();
  return obj;
}
export async function remove(coll, id) {
  const obj = state[coll].find((x) => x.id === id);
  state[coll] = state[coll].filter((x) => x.id !== id);
  await db.del(coll, id);
  changed(coll, id, true);
  if (obj?.imageId) await deleteImage(obj.imageId);
  emit();
}
export const find = (coll, id) => state[coll].find((x) => x.id === id);

export async function saveSettings(patch) {
  state.settings = { ...state.settings, ...patch };
  await db.put('kv', { key: 'settings', value: state.settings });
  if (Object.keys(patch).some((k) => !LOCAL_SETTINGS.includes(k))) changed('kv', 'settings');
  emit();
}
export async function savePlan(plan) {
  state.plan = plan;
  await db.put('kv', { key: 'plan', value: plan });
  changed('kv', 'plan');
  emit();
}

/* ---------- Imágenes ---------- */
const imgCache = new Map();
export async function saveImage(blob) {
  const id = 'img_' + uid();
  await db.put('images', { id, blob, type: blob.type });
  changed('images', id);
  return id;
}
export async function deleteImage(id) {
  if (!id) return;
  const url = imgCache.get(id);
  if (url) URL.revokeObjectURL(url);
  imgCache.delete(id);
  await db.del('images', id);
  changed('images', id, true);
}
export async function imageURL(id) {
  if (!id) return null;
  if (imgCache.has(id)) return imgCache.get(id);
  let rec = await db.get('images', id);
  if (!rec && remoteImage) {
    const blob = await remoteImage(id).catch(() => null);
    if (blob) { rec = { id, blob, type: blob.type }; await db.put('images', rec); }
  }
  if (!rec) return null;
  const url = URL.createObjectURL(rec.blob);
  imgCache.set(id, url);
  return url;
}

/* ---------- Respaldo ---------- */
export async function exportAll() {
  const images = await db.getAll('images');
  const imgs = await Promise.all(images.map(async (r) => ({ id: r.id, data: await blobToDataURL(r.blob) })));
  const data = { app: 'mis-finanzas', version: 1, exportedAt: new Date().toISOString(), settings: state.settings, plan: state.plan, images: imgs };
  COLLECTIONS.forEach((c) => { data[c] = state[c]; });
  return data;
}
export async function importAll(data) {
  if (!data || data.app !== 'mis-finanzas') throw new Error('El archivo no es un respaldo válido de Mis Finanzas.');
  await wipe(false, true);
  for (const c of COLLECTIONS) await db.putMany(c, data[c] || []);
  for (const im of data.images || []) await db.put('images', { id: im.id, blob: await dataURLToBlob(im.data) });
  await db.put('kv', { key: 'settings', value: { ...DEFAULT_SETTINGS, ...(data.settings || {}) } });
  await db.put('kv', { key: 'plan', value: data.plan || DEFAULT_PLAN });
  await load();
  await markAllChanged();
  emit();
}
/** Borra los datos de este dispositivo. Con cloud=true también los marca como borrados en la nube. */
export async function wipe(doEmit = true, cloud = false) {
  if (cloud) {
    COLLECTIONS.forEach((c) => state[c].forEach((o) => changed(c, o.id, true)));
    (await db.getAll('images')).forEach((r) => changed('images', r.id, true));
  }
  for (const s of db.STORES) await db.clear(s);
  imgCache.forEach((u) => URL.revokeObjectURL(u));
  imgCache.clear();
  COLLECTIONS.forEach((c) => { state[c] = []; });
  state.settings = { ...DEFAULT_SETTINGS };
  state.plan = structuredClone(DEFAULT_PLAN);
  state.offers = {};
  localStorage.removeItem('mf-offers-v1');
  if (doEmit) emit();
}

/* ---------- Datos de ejemplo ---------- */
export async function loadDemo() {
  const t = todayISO();
  const card1 = { id: uid(), name: 'BBVA Azul', color: '#0a5fd6', cutDay: 5, payDay: 25 };
  const card2 = { id: uid(), name: 'Nu', color: '#8e44ec', cutDay: 12, payDay: 2 };
  await db.putMany('cards', [card1, card2]);

  const pay = (n, amount, first) => Array.from({ length: n }, (_, k) => ({ id: uid(), date: addMonths(first, k), amount }));
  const moto = addMonths(addDays(t, 2), -4);
  const insts = [
    { id: uid(), name: 'Motocicleta', emoji: '🏍️', cardId: card1.id, type: 'interes', price: 38000, months: 24, rate: 32, monthly: 2241.5, firstDate: moto, initialPaid: 0, payments: pay(4, 2241.5, moto), notes: '' },
    { id: uid(), name: 'iPhone 15 Pro Max', emoji: '📱', cardId: card2.id, type: 'msi', price: 26999, months: 18, monthly: 1499.94, firstDate: addMonths(addDays(t, 12), -9), initialPaid: 9, payments: [], notes: '' },
    { id: uid(), name: 'Refrigerador', emoji: '🧊', cardId: card1.id, type: 'msi', price: 14500, months: 12, monthly: 1208.33, firstDate: addMonths(addDays(t, -1), -2), initialPaid: 2, payments: [], notes: '' }
  ];
  await db.putMany('installments', insts);

  const P = (name, category, emoji, unit, stock, minStock, hist) => ({
    id: uid(), name, category, emoji, unit, stock, minStock,
    purchases: hist.map(([d, qty, price, store]) => ({ id: uid(), date: addDays(t, -d), qty, price, store }))
  });
  const products = [
    P('Leche entera 1L', 'despensa', '🥛', 'pz', 3, 2, [[52, 6, 26.5, 'Walmart'], [38, 6, 27, 'Walmart'], [24, 6, 27.5, 'Soriana'], [9, 6, 28.9, 'Walmart']]),
    P('Huevo 30 pz', 'despensa', '🥚', 'pz', 1, 1, [[40, 1, 89, 'Costco'], [26, 1, 92, 'Walmart'], [12, 1, 95, 'Walmart']]),
    P('Papel higiénico 12 rollos', 'higiene', '🧻', 'paq', 0, 1, [[60, 1, 119, 'Costco'], [31, 1, 125, 'Costco']]),
    P('Shampoo', 'higiene', '🧴', 'pz', 1, 1, [[70, 1, 89, 'Farmacia'], [20, 1, 94, 'Walmart']]),
    P('Detergente 5kg', 'limpieza', '🧺', 'pz', 1, 1, [[45, 1, 239, 'Costco'], [5, 1, 249, 'Costco']]),
    P('Croquetas perro 10kg', 'mascotas', '🐶', 'bulto', 0, 1, [[33, 1, 649, 'Petco']])
  ];
  await db.putMany('products', products);

  const S = (name, category, emoji, freqDays, typical, hist) => ({
    id: uid(), name, category, emoji, freqDays, typical,
    payments: hist.map(([d, amount]) => ({ id: uid(), date: addDays(t, -d), amount }))
  });
  const services = [
    S('Gas', 'hogar', '🔥', 30, 520, [[95, 480], [66, 495], [36, 510], [8, 530]]),
    S('Luz (CFE)', 'hogar', '💡', 60, 680, [[124, 590], [63, 720]]),
    S('Agua', 'hogar', '🚰', 30, 210, [[58, 205], [28, 210]]),
    S('Internet', 'telecom', '🌐', 30, 499, [[61, 499], [31, 499], [1, 499]]),
    S('Streaming', 'entretenimiento', '🎬', 30, 219, [[45, 219], [15, 219]])
  ];
  await db.putMany('services', services);

  const goals = [
    { id: uid(), name: 'Casco nuevo para la moto', emoji: '⛑️', price: 3500, priority: 'alta', targetDate: addMonths(t, 2), link: '', status: 'active', contributions: [{ id: uid(), date: addDays(t, -20), amount: 1200 }] },
    { id: uid(), name: 'Vacaciones en la playa', emoji: '🏖️', price: 18000, priority: 'media', targetDate: addMonths(t, 7), link: '', status: 'active', contributions: [{ id: uid(), date: addDays(t, -50), amount: 3000 }, { id: uid(), date: addDays(t, -12), amount: 2000 }] }
  ];
  await db.putMany('goals', goals);

  await db.put('kv', {
    key: 'plan', value: {
      income: [{ id: 'sueldo', name: 'Sueldo mensual', amount: 28000 }, { id: uid(), name: 'Extras', amount: 2000 }],
      budgets: { productos: 4500, servicios: 2200, tarjetas: 5500, ahorro: 3000 }
    }
  });
  await load();
  await markAllChanged();
  emit();
}

/* ---------- Aplicar cambios que llegan de la nube (sin volver a marcarlos) ---------- */
export async function applyRemote(coll, id, data) {
  if (coll === 'offers') {
    if (data) state.offers[id] = data; else delete state.offers[id];
    offersDirty = true;
    return;
  }
  if (coll === 'kv') {
    if (!data) return;
    if (id === 'settings') {
      const local = Object.fromEntries(LOCAL_SETTINGS.map((k) => [k, state.settings[k]]));
      state.settings = { ...DEFAULT_SETTINGS, ...data, ...local };
      await db.put('kv', { key: 'settings', value: state.settings });
    } else if (id === 'plan') {
      state.plan = { ...structuredClone(DEFAULT_PLAN), ...data };
      state.plan.budgets = { ...DEFAULT_PLAN.budgets, ...(state.plan.budgets || {}) };
      await db.put('kv', { key: 'plan', value: state.plan });
    }
    return;
  }
  if (!COLLECTIONS.includes(coll)) return;
  const list = state[coll];
  const i = list.findIndex((x) => x.id === id);
  if (!data) {
    if (i >= 0) list.splice(i, 1);
    await db.del(coll, id);
  } else {
    if (i >= 0) list[i] = data; else list.push(data);
    await db.put(coll, data);
  }
}
/** Guarda de una vez los precios en línea recibidos (se llama al terminar de sincronizar). */
let offersDirty = false;
export async function flushOffers() {
  if (!offersDirty) return;
  offersDirty = false;
  await db.put('kv', { key: 'offers', value: state.offers });
}
export const getImageBlob = async (id) => (await db.get('images', id))?.blob || null;
export const hasLocalData = () => COLLECTIONS.some((c) => state[c].length) || state.plan.income.some((x) => x.amount);
