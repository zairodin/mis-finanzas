// Cuentas (Supabase Auth) y sincronización entre dispositivos (Supabase REST + Storage).
// Estrategia: la app trabaja siempre con los datos locales (funciona sin internet).
// Cada cambio se anota como "pendiente"; al haber conexión se suben y luego se bajan
// los cambios hechos en otros dispositivos (gana la última modificación).
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import {
  setSyncHooks, applyRemote, flushOffers, emit, wipe, markAllChanged, hasLocalData, getImageBlob, state, find
} from './store.js';

export const enabled = !!(SUPABASE_URL && SUPABASE_KEY);
const BASE = SUPABASE_URL.replace(/\/$/, '');
const LS = { session: 'mf-session', dirty: 'mf-dirty', lastPull: 'mf-lastpull', owner: 'mf-owner', offers: 'mf-offers-v1' };
const BUCKET = 'images';

/* =================== Sesión =================== */
let session = readJSON(LS.session);
function readJSON(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }
function writeJSON(k, v) { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); }
function setSession(s) {
  session = s ? { access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600), user: s.user } : null;
  writeJSON(LS.session, session);
}
export const currentUser = () => session?.user || null;
export const isLoggedIn = () => !!session?.refresh_token;

const ERRORS = [
  [/invalid login credentials/i, 'Correo o contraseña incorrectos.'],
  [/email not confirmed/i, 'Primero confirma tu correo con el enlace que te enviamos.'],
  [/already registered|already been registered/i, 'Ese correo ya tiene una cuenta. Inicia sesión.'],
  [/password should be at least|weak/i, 'La contraseña debe tener al menos 8 caracteres.'],
  [/signups? not allowed|signup is disabled/i, 'El registro de cuentas nuevas está cerrado.'],
  [/rate limit|too many/i, 'Demasiados intentos. Espera un momento e inténtalo de nuevo.'],
  [/unable to validate email|invalid format/i, 'Escribe un correo válido.'],
  [/failed to fetch|networkerror|load failed/i, 'Sin conexión a internet.']
];
const friendly = (msg) => (ERRORS.find(([re]) => re.test(msg)) || [, msg])[1];

async function authFetch(path, body, method = 'POST', token) {
  let res;
  try {
    res = await fetch(`${BASE}/auth/v1/${path}`, {
      method,
      headers: { apikey: SUPABASE_KEY, 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
  } catch (e) { throw new Error(friendly(e.message)); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(friendly(data.msg || data.error_description || data.message || data.error || `Error ${res.status}`));
    err.status = res.status;
    throw err;
  }
  return data;
}
const redirectTo = () => encodeURIComponent(location.origin + location.pathname);

export async function signIn(email, password) {
  const data = await authFetch('token?grant_type=password', { email, password });
  setSession(data);
  await adoptOwner();
  return data.user;
}
export async function signUp(email, password) {
  const data = await authFetch(`signup?redirect_to=${redirectTo()}`, { email, password });
  if (data.access_token) { setSession(data); await adoptOwner(); return { loggedIn: true }; }
  return { loggedIn: false }; // requiere confirmar correo
}
export const recoverPassword = (email) => authFetch(`recover?redirect_to=${redirectTo()}`, { email });
export async function updatePassword(password) {
  const t = await token();
  await authFetch('user', { password }, 'PUT', t);
}

/** Lee tokens que Supabase pone en la URL al abrir un enlace del correo (confirmación o recuperación). */
export async function handleAuthRedirect() {
  if (!enabled) return null;
  const h = location.hash;
  if (!/access_token=|error_description=/.test(h)) return null;
  const p = new URLSearchParams(h.replace(/^#\/?/, ''));
  history.replaceState(null, '', location.pathname + '#/resumen');
  if (p.get('error_description')) return { error: friendly(p.get('error_description')) };
  const s = { access_token: p.get('access_token'), refresh_token: p.get('refresh_token'), expires_at: Number(p.get('expires_at')) || undefined, expires_in: Number(p.get('expires_in')) || 3600 };
  const user = await authFetch('user', null, 'GET', s.access_token);
  setSession({ ...s, user });
  await adoptOwner();
  return { type: p.get('type') };
}

/** Token vigente (lo renueva si está por vencer). */
async function token() {
  if (!session) throw new Error('Sin sesión');
  if (session.expires_at - 60 > Date.now() / 1000) return session.access_token;
  try {
    const data = await authFetch('token?grant_type=refresh_token', { refresh_token: session.refresh_token });
    setSession(data);
    return session.access_token;
  } catch (e) {
    if (e.status === 400 || e.status === 401) { setSession(null); window.dispatchEvent(new Event('auth-changed')); }
    throw e;
  }
}

export async function signOut() {
  // Intenta subir lo pendiente antes de salir.
  try { await syncNow(); } catch { /* sin conexión */ }
  const pending = pendingCount();
  try { if (session) await authFetch('logout', null, 'POST', session.access_token); } catch { /* ignorar */ }
  setSession(null);
  dirty = {}; writeJSON(LS.dirty, null); writeJSON(LS.lastPull, null); localStorage.removeItem(LS.offers); writeJSON(LS.owner, null);
  await wipe(true, false);
  window.dispatchEvent(new Event('auth-changed'));
  return pending;
}

/** Al entrar: si este dispositivo tenía datos de otra cuenta, se limpian; si eran datos sin cuenta, se suben. */
async function adoptOwner() {
  const uid = session.user.id;
  const owner = localStorage.getItem(LS.owner);
  if (owner && owner !== uid) {
    dirty = {}; writeJSON(LS.dirty, null); writeJSON(LS.lastPull, null); localStorage.removeItem(LS.offers);
    await wipe(true, false);
  } else if (!owner && hasLocalData()) {
    await markAllChanged();
  }
  localStorage.setItem(LS.owner, uid);
}

/* =================== Cambios pendientes =================== */
let dirty = readJSON(LS.dirty) || {};
const keyOf = (coll, id) => `${coll}|${id}`;
function markDirty(coll, id, deleted) {
  if (!enabled) return;
  dirty[keyOf(coll, id)] = { coll, id, deleted: !!deleted };
  writeJSON(LS.dirty, dirty);
  schedule();
}
export const pendingCount = () => Object.keys(dirty).length;

/* =================== REST =================== */
async function rest(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${BASE}/rest/v1/${path}`, {
    method,
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json', ...headers },
    body: body ? JSON.stringify(body) : undefined
  });
  if (!res.ok) throw new Error(`Base de datos: ${(await res.json().catch(() => ({}))).message || res.status}`);
  return res.status === 204 ? null : res.json().catch(() => null);
}
async function storage(path, { method = 'GET', body, headers = {} } = {}) {
  const res = await fetch(`${BASE}/storage/v1/object/${path}`, {
    method, body, headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${await token()}`, ...headers }
  });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) throw new Error(`Fotos: ${res.status}`);
  return res;
}
const imgPath = (id) => `${session.user.id}/${id}.jpg`;

/* =================== Sincronización =================== */
export const status = { state: 'idle', lastSync: localStorage.getItem('mf-lastsync') || '', error: '' };
const setStatus = (patch) => { Object.assign(status, patch); window.dispatchEvent(new Event('sync-status')); };

let running = null;
let timer = null;
function schedule(ms = 1500) {
  clearTimeout(timer);
  timer = setTimeout(() => { syncNow().catch(() => {}); }, ms);
}

export function syncNow() {
  if (!enabled || !isLoggedIn()) return Promise.resolve();
  if (running) { schedule(800); return running; }
  running = (async () => {
    if (!navigator.onLine) { setStatus({ state: 'offline' }); return; }
    setStatus({ state: 'syncing', error: '' });
    try {
      await push();
      const changed = await pull();
      const now = new Date().toISOString();
      localStorage.setItem('mf-lastsync', now);
      setStatus({ state: 'idle', lastSync: now });
      if (changed) emit();
    } catch (e) {
      console.warn('sync', e);
      setStatus({ state: navigator.onLine ? 'error' : 'offline', error: e.message });
    }
  })().finally(() => { running = null; });
  return running;
}

async function push() {
  const entries = Object.entries(dirty);
  if (!entries.length) return;
  const uid = session.user.id;
  const rows = [];
  const imageOps = [];
  for (const [k, d] of entries) {
    if (d.coll === 'images') { imageOps.push([k, d]); continue; }
    let data = null;
    if (!d.deleted) {
      if (d.coll === 'kv') {
        if (d.id === 'settings') {
          const { notif, lastNotif, backupAt, ...shared } = state.settings; // lo local no se sube
          data = shared;
        } else data = state.plan;
      } else data = find(d.coll, d.id) || null;
    }
    rows.push({ k, ref: d, row: { user_id: uid, collection: d.coll, id: d.id, data, deleted: d.deleted || !data } });
  }
  // Datos en bloques. Las colecciones nuevas van aparte: si la base aún no las acepta, no frenan lo demás.
  const NEW_COLLS = ['gustos'];
  const late = rows.filter((r) => NEW_COLLS.includes(r.row.collection));
  const main = rows.filter((r) => !NEW_COLLS.includes(r.row.collection));
  for (let i = 0; i < main.length; i += 200) {
    const chunk = main.slice(i, i + 200);
    await rest('items?on_conflict=user_id,collection,id', {
      method: 'POST', body: chunk.map((r) => r.row), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }
    });
    chunk.forEach((r) => { if (dirty[r.k] === r.ref) delete dirty[r.k]; }); // si cambió mientras subía, queda pendiente
    writeJSON(LS.dirty, dirty);
  }
  if (late.length) {
    try {
      await rest('items?on_conflict=user_id,collection,id', {
        method: 'POST', body: late.map((r) => r.row), headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }
      });
      late.forEach((r) => { if (dirty[r.k] === r.ref) delete dirty[r.k]; });
      writeJSON(LS.dirty, dirty);
      localStorage.removeItem('mf-schema-old');
    } catch (e) {
      console.warn('Gustos pendientes de subir:', e.message);
      localStorage.setItem('mf-schema-old', '1'); // se quedan en el teléfono y se reintenta en cada sincronización
    }
  }
  // Fotos
  for (const [k, d] of imageOps) {
    if (d.deleted) await storage(`${BUCKET}/${imgPath(d.id)}`, { method: 'DELETE' });
    else {
      const blob = await getImageBlob(d.id);
      if (blob) await storage(`${BUCKET}/${imgPath(d.id)}`, { method: 'POST', body: blob, headers: { 'Content-Type': blob.type || 'image/jpeg', 'x-upsert': 'true' } });
    }
    if (dirty[k] === d) delete dirty[k];
    writeJSON(LS.dirty, dirty);
  }
}

async function pull() {
  let changed = false;
  // Primera vez con precios en línea: traerlos completos (pudieron llegar antes de esta versión de la app).
  if (!localStorage.getItem(LS.offers)) {
    const rows = await rest('items?select=id,data&collection=eq.offers&deleted=eq.false&limit=5000');
    for (const r of rows || []) await applyRemote('offers', r.id, r.data);
    localStorage.setItem(LS.offers, '1');
    changed = true;
  }
  const since = localStorage.getItem(LS.lastPull);
  let last = since;
  for (let page = 0; page < 50; page++) {
    const q = `items?select=collection,id,data,deleted,updated_at&order=updated_at.asc&limit=500${last ? `&updated_at=gt.${encodeURIComponent(last)}` : ''}`;
    const rows = await rest(q);
    if (!rows?.length) break;
    for (const r of rows) {
      if (dirty[keyOf(r.collection, r.id)]) continue; // hay un cambio local más nuevo por subir
      await applyRemote(r.collection, r.id, r.deleted ? null : r.data);
      changed = true;
    }
    last = rows[rows.length - 1].updated_at;
    localStorage.setItem(LS.lastPull, last);
    if (rows.length < 500) break;
  }
  await flushOffers();
  return changed;
}

/** Descarga una foto que se tomó en otro dispositivo. */
async function fetchImage(id) {
  if (!enabled || !isLoggedIn() || !navigator.onLine) return null;
  const res = await storage(`authenticated/${BUCKET}/${imgPath(id)}`);
  return res.ok ? res.blob() : null;
}

/* =================== Arranque =================== */
export function initSync() {
  if (!enabled) return;
  setSyncHooks({ onChange: markDirty, fetchImage });
  window.addEventListener('online', () => syncNow());
  window.addEventListener('offline', () => setStatus({ state: 'offline' }));
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncNow(); });
  setInterval(() => { if (!document.hidden) syncNow(); }, 60000);
}
