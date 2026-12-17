// Ajustes: tarjetas, alertas, recordatorios en calendario, respaldo y datos.
import { state, remove, saveSettings, exportAll, importAll, wipe, loadDemo } from '../store.js';
import { esc, fmtDate, todayISO, money } from '../utils.js';
import { instDone, instPaid, instDueDate } from '../calc.js';
import { toast, confirmSheet, segmented, bindSegmented, CHEV, ICONS, openSheet, val } from '../ui.js';
import { enabled as syncEnabled, currentUser, status as syncStatus, syncNow, signOut, pendingCount, updatePassword } from '../sync.js';
import { relDays } from '../utils.js';
import { openCardForm } from './meses.js';
import { cardArt } from '../cards.js';
import { snowSeason, snowEnabled, setSnow } from '../snow.js';

export const APP_VERSION = '1.8.1';

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

/* ---------- Compartir / descargar archivos ---------- */
async function shareOrDownload(blob, filename, title) {
  const file = new File([blob], filename, { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return true; } catch (e) { if (e.name === 'AbortError') return false; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return true;
}

/* ---------- Calendario (.ics) ---------- */
function buildICS() {
  const days = state.settings.alertDays ?? 5;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').split('.')[0] + 'Z';
  const escI = (s) => String(s).replace(/[\\,;]/g, (c) => '\\' + c).replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis Finanzas//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', 'X-WR-CALNAME:Pagos de tarjetas'];
  let n = 0;
  for (const i of state.installments) {
    if (instDone(i)) continue;
    const from = instPaid(i);
    for (let k = from; k < i.months && k < from + 24; k++) {
      const d = instDueDate(i, k).replace(/-/g, '');
      lines.push(
        'BEGIN:VEVENT',
        `UID:${i.id}-${k}@mis-finanzas`,
        `DTSTAMP:${stamp}`,
        `DTSTART;VALUE=DATE:${d}`,
        `SUMMARY:${escI(`💳 Pago ${k + 1}/${i.months}: ${i.name} (${money(i.monthly)})`)}`,
        `DESCRIPTION:${escI(`Mensualidad de ${i.name}. Registra el pago en Mis Finanzas.`)}`,
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI('Pago próximo: ' + i.name)}`, `TRIGGER:-PT${Math.max(1, days * 24 - 9)}H`, 'END:VALARM',
        'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escI('Hoy pagas: ' + i.name)}`, 'TRIGGER:PT9H', 'END:VALARM',
        'END:VEVENT'
      );
      n++;
    }
  }
  lines.push('END:VCALENDAR');
  return { text: lines.join('\r\n'), count: n };
}

/* ---------- Notificaciones ---------- */
async function toggleNotifications(on) {
  if (!on) { await saveSettings({ notif: false }); return; }
  if (!('Notification' in window)) {
    toast(isStandalone() ? 'Tu iPhone no permite notificaciones aquí' : 'Primero instala la app en tu pantalla de inicio');
    window.dispatchEvent(new Event('rerender'));
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    await saveSettings({ notif: true, lastNotif: '' });
    toast('Notificaciones activadas');
    window.dispatchEvent(new Event('check-alerts'));
  } else {
    toast('Permiso de notificaciones denegado');
    window.dispatchEvent(new Event('rerender'));
  }
}

function syncPill() {
  const st = syncStatus;
  const n = pendingCount();
  if (st.state === 'syncing') return '<i class="dot" style="background:var(--blue)"></i>Sincronizando…';
  if (st.state === 'offline') return `<i class="dot" style="background:var(--text-3)"></i>Sin conexión${n ? ` · ${n} cambio(s) por subir` : ''}`;
  if (st.state === 'error') return `<i class="dot" style="background:var(--red)"></i>Error al sincronizar: ${esc(st.error)}`;
  return `<i class="dot" style="background:var(--accent)"></i>${n ? `${n} cambio(s) por subir` : 'Sincronizado'}${st.lastSync ? ` · ${relTime(st.lastSync)}` : ''}`;
}
function relTime(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (m < 1) return 'justo ahora';
  if (m < 60) return `hace ${m} min`;
  if (m < 1440) return `hace ${Math.round(m / 60)} h`;
  return relDays(iso.slice(0, 10));
}
window.addEventListener('sync-status', () => {
  const el = document.querySelector('[data-syncpill]');
  if (el) el.innerHTML = syncPill();
});

function render() {
  const s = state.settings;
  const usedBy = (cid) => state.installments.filter((i) => i.cardId === cid).length;
  const html = `
    ${!isStandalone() ? `<div class="alert blue"><div class="ic">📲</div><div class="small"><b>Instálala en tu iPhone</b><br>En Safari toca <b>Compartir</b> <span style="font-size:15px">⎋</span> → <b>Agregar a pantalla de inicio</b>. Así funciona sin conexión, a pantalla completa y con notificaciones.</div></div>` : ''}

    ${syncEnabled && currentUser() ? `<div class="section-title">Cuenta</div>
    <div class="card">
      <div class="row">
        <div class="thumb round">👤</div>
        <div class="grow"><div class="bold ellipsis">${esc(currentUser().email || '')}</div><div class="sync-pill" data-syncpill>${syncPill()}</div></div>
      </div>
      <div class="btn-row" style="margin-top:12px">
        <button class="btn secondary" data-syncnow>🔄 Sincronizar</button>
        <button class="btn danger" data-logout>Cerrar sesión</button>
      </div>
      <div class="center" style="margin-top:8px"><button class="link-btn" data-changepass>Cambiar contraseña</button></div>
    </div>` : ''}

    <div class="section-title">Tarjetas de crédito <button class="link-btn" data-addcard>Agregar</button></div>
    ${state.cards.length ? `<div class="list">${state.cards.map((c) => `
      <div class="list-item tap" data-card="${c.id}">
        <div class="thumb card-thumb">${cardArt(c)}</div>
        <div class="grow"><div class="title">${esc(c.name)}</div><div class="sub">${[c.cutDay ? `Corte día ${c.cutDay}` : '', c.payDay ? `Pago día ${c.payDay}` : '', `${usedBy(c.id)} compra${usedBy(c.id) === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}</div></div>
        <button class="icon-btn" data-delcard="${c.id}" aria-label="Eliminar" style="color:var(--red)">${ICONS.trash}</button>
      </div>`).join('')}</div>` : '<p class="muted small" style="margin:0 4px">Agrega tus tarjetas para organizar tus compras a meses.</p>'}

    ${snowSeason() ? `<div class="section-title">Temporada</div>
    <div class="card"><div class="kv" style="border:0"><div class="grow"><div style="color:var(--text)">❄️ Nieve en la app</div><div class="xs muted">Se quita sola después del 2 de enero.</div></div>
      <label class="switch"><input type="checkbox" data-snow ${snowEnabled() && (localStorage.getItem('mf-snow-off') === '0' || !matchMedia('(prefers-reduced-motion: reduce)').matches) ? 'checked' : ''}><span></span></label></div></div>` : ''}

    <div class="section-title">Avisos de pago</div>
    <div class="card">
      <div class="small muted" style="margin-bottom:8px">Avisarme con anticipación de</div>
      ${segmented('alert', [['1', '1 día'], ['3', '3 días'], ['5', '5 días'], ['7', '7 días']], String(s.alertDays))}
      <div class="kv" style="margin-top:10px">
        <span class="k" style="color:var(--text)">Notificaciones al abrir la app</span>
        <label class="switch"><input type="checkbox" data-notif ${s.notif && typeof Notification !== 'undefined' && Notification.permission === 'granted' ? 'checked' : ''}><span></span></label>
      </div>
      <div class="kv"><div class="grow">
        <div style="color:var(--text)">Recordatorios en Calendario</div>
        <div class="xs muted">Agrega tus mensualidades al Calendario del iPhone con alarmas. Es la forma más confiable de recibir avisos aunque no abras la app.</div>
      </div></div>
      <button class="btn block secondary" data-ics style="margin-top:6px">📅 Exportar a Calendario</button>
    </div>

    <div class="section-title">Respaldo</div>
    <div class="card">
      <p class="small muted" style="margin:0 0 10px">${syncEnabled ? 'Tus datos se guardan en tu cuenta y en este dispositivo. Aun así, conviene tener un respaldo propio de vez en cuando' : 'Tus datos se guardan solo en este iPhone. Haz un respaldo'} de vez en cuando (incluye fotos) y guárdalo en Archivos o iCloud Drive.</p>
      ${s.backupAt ? `<p class="xs faint" style="margin:0 0 10px">Último respaldo: ${fmtDate(s.backupAt.slice(0, 10), true)}</p>` : ''}
      <div class="btn-row">
        <button class="btn tinted" data-export>⬆️ Exportar</button>
        <label class="btn secondary" style="cursor:pointer">⬇️ Importar<input type="file" accept="application/json,.json" data-import hidden></label>
      </div>
    </div>

    <div class="section-title">Datos</div>
    <div class="list">
      ${!state.installments.length && !state.products.length && !state.services.length ? `<button class="list-item tap no-thumb" data-demo style="width:100%;text-align:left"><div class="grow title" style="color:var(--blue);font-weight:500">Cargar datos de ejemplo</div>${CHEV}</button>` : ''}
      <button class="list-item tap no-thumb" data-wipe style="width:100%;text-align:left"><div class="grow title" style="color:var(--red);font-weight:500">Borrar todos los datos</div></button>
    </div>

    <p class="faint xs center" style="margin-top:26px">Mis Finanzas v${APP_VERSION} · Hecha a tu medida 💚</p>`;
  return { title: 'Ajustes', html, back: '#/resumen' };
}

export function renderView() {
  return {
    ...render(),
    mount(root) {
      root.querySelector('[data-addcard]').addEventListener('click', () => openCardForm());
      root.querySelectorAll('[data-card]').forEach((el) => el.addEventListener('click', (e) => {
        if (e.target.closest('[data-delcard]')) return;
        openCardForm(state.cards.find((c) => c.id === el.dataset.card));
      }));
      root.querySelectorAll('[data-delcard]').forEach((b) => b.addEventListener('click', async (e) => {
        e.stopPropagation();
        const c = state.cards.find((x) => x.id === b.dataset.delcard);
        const n = state.installments.filter((i) => i.cardId === c.id).length;
        if (await confirmSheet({ title: `¿Eliminar "${c.name}"?`, message: n ? `${n} compra(s) quedarán sin tarjeta asignada.` : '' })) {
          await remove('cards', c.id); toast('Tarjeta eliminada');
        }
      }));
      bindSegmented(root, 'alert', (v) => saveSettings({ alertDays: Number(v) }));
      root.querySelector('[data-snow]')?.addEventListener('change', (e) => setSnow(e.target.checked));
      root.querySelector('[data-notif]').addEventListener('change', (e) => toggleNotifications(e.target.checked));
      root.querySelector('[data-ics]').addEventListener('click', async () => {
        const { text, count } = buildICS();
        if (!count) { toast('No hay pagos pendientes para exportar'); return; }
        await shareOrDownload(new Blob([text], { type: 'text/calendar' }), 'pagos-tarjetas.ics', 'Pagos de tarjetas');
      });
      root.querySelector('[data-export]').addEventListener('click', async () => {
        toast('Preparando respaldo…');
        const data = await exportAll();
        const ok = await shareOrDownload(new Blob([JSON.stringify(data)], { type: 'application/json' }), `respaldo-finanzas-${todayISO()}.json`, 'Respaldo Mis Finanzas');
        if (ok) await saveSettings({ backupAt: new Date().toISOString() });
      });
      root.querySelector('[data-import]').addEventListener('change', async (e) => {
        const f = e.target.files?.[0];
        if (!f) return;
        if (!(await confirmSheet({ title: '¿Restaurar respaldo?', message: 'Se reemplazarán TODOS los datos actuales por los del archivo.', confirm: 'Restaurar' }))) { e.target.value = ''; return; }
        try { await importAll(JSON.parse(await f.text())); toast('Respaldo restaurado'); } catch (err) { toast(err.message || 'Archivo inválido'); }
        e.target.value = '';
      });
      root.querySelector('[data-demo]')?.addEventListener('click', async () => { await loadDemo(); toast('Datos de ejemplo cargados'); location.hash = '#/resumen'; });
      root.querySelector('[data-wipe]').addEventListener('click', async () => {
        const msg = syncEnabled ? 'Se borrarán en este dispositivo y en tu cuenta (todos tus dispositivos). No se puede deshacer; te recomiendo exportar un respaldo antes.' : 'Esta acción no se puede deshacer. Te recomiendo exportar un respaldo antes.';
        if (!(await confirmSheet({ title: '¿Borrar todos los datos?', message: msg, confirm: 'Borrar todo' }))) return;
        await wipe(true, true); toast('Datos borrados'); location.hash = '#/resumen';
      });
      root.querySelector('[data-syncnow]')?.addEventListener('click', async () => {
        await syncNow();
        toast(syncStatus.state === 'idle' ? 'Todo sincronizado' : syncStatus.error || 'Sin conexión');
      });
      root.querySelector('[data-logout]')?.addEventListener('click', async () => {
        await syncNow().catch(() => {});
        const n = pendingCount();
        const ok = await confirmSheet({
          title: '¿Cerrar sesión?',
          message: n ? `Hay ${n} cambio(s) que no se han subido por falta de conexión. Si cierras sesión ahora se perderán.` : 'Tus datos siguen guardados en tu cuenta; se quitarán de este dispositivo hasta que vuelvas a entrar.',
          confirm: 'Cerrar sesión'
        });
        if (!ok) return;
        await signOut();
        location.hash = '#/resumen';
      });
      root.querySelector('[data-changepass]')?.addEventListener('click', () => openSheet({
        title: 'Cambiar contraseña',
        body: `<div class="form-group">
          <div class="field full"><input name="p1" type="password" autocomplete="new-password" placeholder="Nueva contraseña (mínimo 8)"></div>
          <div class="field full"><input name="p2" type="password" autocomplete="new-password" placeholder="Repite la contraseña"></div>
        </div>`,
        async onSave(sheet) {
          const p1 = val(sheet, 'p1'), p2 = val(sheet, 'p2');
          if (p1.length < 8) { toast('Mínimo 8 caracteres'); return false; }
          if (p1 !== p2) { toast('Las contraseñas no coinciden'); return false; }
          await updatePassword(p1);
          toast('Contraseña actualizada');
        }
      }));
    }
  };
}
export { renderView as render };
