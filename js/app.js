// Arranque de la app: navegación, barra superior, avisos y service worker.
import { state, load, subscribe, saveSettings } from './store.js';
import { hydrateImages, toast } from './ui.js';
import { alertCount, instDone, instStatus, instNextDate, cardStatement, cardHasPayDay } from './calc.js';
import { money, todayISO, relDays, fmtDate } from './utils.js';
import { deals } from './prices.js';
import * as resumen from './views/resumen.js';
import * as meses from './views/meses.js';
import * as productos from './views/productos.js';
import * as servicios from './views/servicios.js';
import { runAutoPay } from './views/servicios.js';
import * as gustos from './views/gustos.js';
import * as metas from './views/metas.js';
import * as ajustes from './views/ajustes.js';
import * as comparar from './views/comparar.js';
import { enabled as syncEnabled, initSync, isLoggedIn, handleAuthRedirect, syncNow } from './sync.js';
import { showAuth } from './views/login.js';
import { initSnow } from './snow.js';

const VIEWS = { resumen, meses, productos, servicios, gustos, metas, ajustes, comparar };
const TAB_OF = { ajustes: 'resumen', comparar: 'productos' };

const $ = (id) => document.getElementById(id);
const viewEl = $('view');
const topbar = $('topbar');
const fab = $('fab');
let currentFab = null;
let lastRoute = '';
const scrollMemo = {};

function parseRoute() {
  const [name = 'resumen', id = ''] = location.hash.replace(/^#\/?/, '').split('/');
  return { name: VIEWS[name] ? name : 'resumen', id: decodeURIComponent(id) };
}

function render() {
  if (!state.ready) return;
  const { name, id } = parseRoute();
  const routeKey = `${name}/${id}`;
  const sameRoute = routeKey === lastRoute;
  if (!sameRoute && lastRoute) scrollMemo[lastRoute] = window.scrollY;
  const keepScroll = sameRoute ? window.scrollY : (scrollMemo[routeKey] ?? 0);

  const out = VIEWS[name].render({ id });

  // Barra superior
  $('largeTitle').textContent = out.title || '';
  $('smallTitle').textContent = out.title || '';
  const back = $('backBtn');
  back.hidden = !out.back;
  back.onclick = () => { if (history.length > 1 && lastNav) history.back(); else location.hash = out.back; };
  const actions = $('topActions');
  actions.innerHTML = out.actions || '';
  out.topMount?.(actions);

  // Contenido
  viewEl.innerHTML = out.html;
  if (!sameRoute) { viewEl.style.animation = 'none'; void viewEl.offsetWidth; viewEl.style.animation = ''; }
  out.mount?.(viewEl);
  hydrateImages(viewEl);
  hydrateImages(actions);

  // Botón flotante
  currentFab = out.fab || null;
  fab.hidden = !currentFab;

  // Pestañas
  const tab = TAB_OF[name] || name;
  document.querySelectorAll('.tabbar a').forEach((a) => a.classList.toggle('active', a.dataset.tab === tab));
  updateBadges();

  window.scrollTo(0, keepScroll);
  onScroll();
  lastRoute = routeKey;
}

let lastNav = false;
window.addEventListener('hashchange', () => { lastNav = true; render(); });
window.addEventListener('rerender', render);
fab.addEventListener('click', () => currentFab?.());

// Título pequeño al hacer scroll (estilo iOS)
function onScroll() { topbar.classList.toggle('compact', window.scrollY > 44); }
window.addEventListener('scroll', onScroll, { passive: true });

// Tocar la pestaña activa regresa a la lista / arriba
document.querySelectorAll('.tabbar a').forEach((a) => a.addEventListener('click', (e) => {
  const { name, id } = parseRoute();
  if ((TAB_OF[name] || name) === a.dataset.tab && !id && name === a.dataset.tab) {
    e.preventDefault();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}));

/* ---------- Avisos ---------- */
function updateBadges() {
  const n = alertCount();
  const tab = document.querySelector('.tabbar a[data-tab="meses"]');
  let b = tab.querySelector('.tab-badge');
  if (n) {
    if (!b) { b = document.createElement('span'); b.className = 'tab-badge'; tab.append(b); }
    b.textContent = n;
  } else b?.remove();
  try { if (n) navigator.setAppBadge?.(n); else navigator.clearAppBadge?.(); } catch { /* sin soporte */ }
}

async function checkAlerts() {
  const s = state.settings;
  if (!s.notif || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  if (s.lastNotif === todayISO()) return;
  const due = state.installments.filter((i) => !instDone(i) && !cardHasPayDay(i.cardId) && ['late', 'soon'].includes(instStatus(i)));
  const stmts = state.cards.map(cardStatement).filter((st) => st && ['late', 'soon'].includes(st.status));
  if (!due.length && !stmts.length) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const st of stmts.slice(0, 3)) {
    const title = st.late ? `⚠️ Pago vencido en ${st.card.name}` : `💳 Paga tu ${st.card.name}`;
    const body = `${money(st.total)} antes del ${fmtDate(st.pay)} (${relDays(st.pay)}) para no generar intereses`;
    try {
      if (reg) await reg.showNotification(title, { body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'card-' + st.card.id });
      else new Notification(title, { body });
    } catch { /* algunos navegadores no permiten notificar aquí */ }
  }
  for (const i of due.slice(0, 5)) {
    const late = instStatus(i) === 'late';
    const title = late ? `⚠️ Pago vencido: ${i.name}` : `⏰ Pago próximo: ${i.name}`;
    const body = `${money(i.monthly)} · ${relDays(instNextDate(i))}`;
    try {
      if (reg) await reg.showNotification(title, { body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: i.id });
      else new Notification(title, { body });
    } catch { /* algunos navegadores no permiten notificar aquí */ }
  }
  await saveSettings({ lastNotif: todayISO() });
}
window.addEventListener('check-alerts', checkAlerts);

/** Ofertas en línea nuevas (las encuentra el robot): avisa una vez por producto, tienda y precio. */
async function checkDealAlerts() {
  if (!state.settings.notif || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const KEY = 'mf-deals-notified';
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(KEY)) || {}; } catch { /* nada */ }
  const keyOf = (d) => `${d.p.id}|${d.entry.store}|${d.entry.price}`;
  const fresh = deals().filter((d) => d.online && !seen[keyOf(d)]);
  if (!fresh.length) return;
  const reg = await navigator.serviceWorker?.getRegistration();
  for (const d of fresh.slice(0, 3)) {
    const title = `🔥 ${d.p.name}: −${d.pct.toFixed(0)}%`;
    const body = `📍 ${d.entry.store}: ${money(d.entry.price)} (antes ${money(d.avg)})`;
    try {
      if (reg) await reg.showNotification(title, { body, icon: './icons/icon-192.png', badge: './icons/icon-192.png', tag: 'deal-' + d.p.id });
      else new Notification(title, { body });
    } catch { /* algunos navegadores no permiten notificar aquí */ }
  }
  const now = Date.now();
  fresh.forEach((d) => { seen[keyOf(d)] = now; });
  for (const [k, t] of Object.entries(seen)) if (now - t > 60 * 864e5) delete seen[k]; // olvidar avisos de hace 2 meses
  localStorage.setItem(KEY, JSON.stringify(seen));
}
window.addEventListener('sync-status', () => { checkDealAlerts().catch(() => {}); });

/* ---------- Service worker ---------- */
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('SW', e));
  });
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded || !hadController) return;
    reloaded = true;
    toast('Actualizando a la nueva versión…');
    setTimeout(() => location.reload(), 600);
  });
}
const hadController = !!navigator.serviceWorker?.controller;

/* ---------- Inicio ---------- */
initSnow();
(async function start() {
  try {
    await load();
  } catch (e) {
    viewEl.innerHTML = `<div class="empty"><div class="em">⚠️</div><h3>No se pudo abrir la base de datos</h3><p>${e.message}</p></div>`;
    return;
  }
  initSync();
  let redirect = null;
  try { redirect = await handleAuthRedirect(); } catch (e) { redirect = { error: e.message }; }
  if (!location.hash) history.replaceState(null, '', '#/resumen');
  subscribe(render);

  const enter = () => { render(); runAutoPay().catch(() => {}); checkAlerts(); syncNow(); };
  if (syncEnabled && !isLoggedIn()) {
    showAuth(enter, 'login');
    if (redirect?.error) toast(redirect.error);
  } else if (redirect?.type === 'recovery') {
    render();
    showAuth(enter, 'newpass');
  } else {
    enter();
    if (redirect?.type === 'signup') toast('¡Correo confirmado! Bienvenido');
  }
  // Si la sesión se cierra o caduca, vuelve a pedir inicio de sesión.
  window.addEventListener('auth-changed', () => { if (syncEnabled && !isLoggedIn()) showAuth(enter, 'login'); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { render(); runAutoPay().catch(() => {}); checkAlerts(); } });
})();
