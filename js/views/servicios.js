// Servicios: gas, luz, agua, internet… con frecuencia y estimación del próximo pago.
import { state, save, remove, find, deleteImage } from '../store.js';
import {
  money, esc, fmtDate, relDays, todayISO, uid, num, currentMonthKey, freqLabel, monthShort, parseISO, sum
} from '../utils.js';
import { serviceStats, servicesSpentInMonth } from '../calc.js';
import {
  openSheet, toast, confirmSheet, actionSheet, thumb, photoPickerHTML, bindPhotoPicker, field, val, ICONS
} from '../ui.js';
import { lineChart } from '../charts.js';
import { payWithField, bindPayWith, cardName } from './meses.js';

const TEMPLATES = [
  ['Gas', '🔥', 30], ['Luz (CFE)', '💡', 60], ['Agua', '🚰', 30], ['Internet', '🌐', 30], ['Celular', '📞', 30],
  ['Streaming', '🎬', 30], ['Gimnasio', '🏋️', 30], ['Gasolina', '⛽', 7], ['Seguro', '🛡️', 365], ['Predial', '🏠', 365],
  ['Mantenimiento', '🔧', 30], ['Colegiatura', '🎓', 30]
];
const FREQS = [[7, 'Semanal'], [15, 'Quincenal'], [30, 'Mensual'], [60, 'Bimestral'], [90, 'Trimestral'], [180, 'Semestral'], [365, 'Anual']];

/* ===================== Lista ===================== */
function servCard(s) {
  const st = serviceStats(s);
  const dl = st.daysLeft;
  const tone = dl == null ? '' : dl < 0 ? 'red' : dl <= 5 ? 'orange' : 'blue';
  const status = s.auto && st.next ? `<span>🔁 Se cobra solo ≈ ${fmtDate(st.next)} · ${relDays(st.next)}</span>`
    : !st.last
    ? '<span class="muted">Sin pagos registrados</span>'
    : dl == null ? `<span class="muted">Último pago ${relDays(st.last.date)}</span>`
    : dl < 0 ? `<span class="neg bold">Debió renovarse ${relDays(st.next)}</span>`
    : `<span class="${dl <= 5 ? 'warn bold' : ''}">Próximo ≈ ${fmtDate(st.next)} · ${relDays(st.next)}</span>`;
  return `<div class="card tap serv-card" data-open="${s.id}">
    <div class="row">
      ${thumb(s, '', '⚡')}
      <div class="grow">
        <div class="bold ellipsis">${esc(s.name)}</div>
        <div class="small muted">${st.freq ? freqLabel(st.freq) : 'Frecuencia por definir'}${st.learned ? '' : st.freq ? ' (estimada)' : ''}</div>
      </div>
      <div class="right"><div class="bold num">${st.lastAmount != null ? money(st.lastAmount) : '—'}</div><div class="xs muted">último pago</div></div>
    </div>
    ${st.last && st.freq ? `<div class="cycle"><div class="progress thin ${tone}"><span style="width:${Math.min(100, st.cycle * 100)}%"></span></div></div>` : ''}
    <div class="row between" style="margin-top:8px">
      <div class="xs">${status}</div>
      ${s.auto ? `<span class="badge blue">🔁 Domiciliado${s.cardId && cardName(s.cardId) ? ' · ' + esc(cardName(s.cardId)) : ''}</span>` : `<button class="btn small tinted" data-pay="${s.id}" style="background:var(--blue-soft);color:var(--blue)">Registrar pago</button>`}
    </div>
  </div>`;
}

function renderList() {
  const all = state.services;
  if (!all.length) {
    return `<div class="empty">
      <div class="em">⚡</div>
      <h3>Sin servicios</h3>
      <p>Registra gas, luz, agua, internet… Te digo cada cuánto los pagas, cuánto costó la última vez y cuándo te toca de nuevo.</p>
      <button class="btn" data-new style="background:var(--blue)">${ICONS.plus} Agregar servicio</button>
    </div>`;
  }
  const month = servicesSpentInMonth(currentMonthKey());
  const monthlyEst = sum(all, (s) => serviceStats(s).monthlyAvg || 0);
  const sorted = [...all].sort((a, b) => {
    const A = serviceStats(a).daysLeft, B = serviceStats(b).daysLeft;
    return (A ?? 9999) - (B ?? 9999);
  });
  const soon = sorted.filter((s) => { const d = serviceStats(s).daysLeft; return d != null && d <= 7; });
  return `
    <div class="hero blue">
      <div class="label">Pagado en servicios este mes</div>
      <div class="big">${money(month)}</div>
      <div class="split">
        <div><div class="l">Promedio mensual estimado</div><div class="v">${money(monthlyEst, true)}</div></div>
        <div><div class="l">Próximos 7 días</div><div class="v">${soon.length}</div></div>
      </div>
    </div>
    <div class="section-title">Mis servicios</div>
    ${sorted.map(servCard).join('')}
    <p class="faint xs center" style="margin-top:10px">La frecuencia se aprende sola a partir de tu historial de pagos.</p>`;
}

/* ===================== Detalle ===================== */
function renderDetail(id) {
  const s = find('services', id);
  if (!s) return { title: 'No encontrado', html: '<p class="muted">Este servicio ya no existe.</p>', back: '#/servicios' };
  const st = serviceStats(s);
  const points = st.payments.map((x) => { const d = parseISO(x.date); return { label: `${d.getDate()} ${monthShort(d.getMonth())}`, v: Number(x.amount) || 0 }; });
  const ch = st.change;
  const html = `
    <div class="row" style="gap:14px;align-items:center">
      ${thumb(s, 'lg', '⚡')}
      <div class="grow"><div class="bold" style="font-size:20px">${esc(s.name)}</div>
      <div class="small muted">${st.freq ? freqLabel(st.freq) : 'Sin frecuencia'}${st.learned ? ' · aprendida de tu historial' : st.freq ? ' · definida por ti' : ''}</div></div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="row between">
        <div><div class="muted small">Próxima compra / pago estimado</div>
          <div class="bold" style="font-size:20px">${st.next ? fmtDate(st.next, true) : '—'}</div>
          <div class="small ${st.daysLeft != null && st.daysLeft < 0 ? 'neg' : st.daysLeft != null && st.daysLeft <= 5 ? 'warn' : 'muted'}">${st.next ? relDays(st.next) : 'Registra un pago para estimar'}</div></div>
        <div class="right"><div class="muted xs">Aprox.</div><div class="num bold" style="font-size:20px">${st.lastAmount != null ? money(st.lastAmount) : '—'}</div></div>
      </div>
      ${st.last && st.freq ? `<div class="progress ${st.daysLeft < 0 ? 'red' : st.daysLeft <= 5 ? 'orange' : 'blue'}" style="margin-top:12px"><span style="width:${Math.min(100, st.cycle * 100)}%"></span></div>
      <div class="progress-label"><span>Última: ${fmtDate(st.last.date)}</span><span>${Math.round(Math.min(1, st.cycle) * 100)}% del ciclo</span></div>` : ''}
      <button class="btn block" style="margin-top:12px;background:var(--blue)" data-pay="${s.id}">${ICONS.check} Registrar pago</button>
    </div>

    <div class="grid-2" style="margin-top:10px">
      <div class="stat"><div class="label">Último precio</div><div class="value num">${st.lastAmount != null ? money(st.lastAmount) : '—'}</div>
        <div class="hint">${ch == null ? '' : `<span class="${ch > 0 ? 'neg' : ch < 0 ? 'pos' : ''}">${ch > 0 ? '▲' : ch < 0 ? '▼' : '='} ${Math.abs(ch).toFixed(1)}%</span> vs anterior`}</div></div>
      <div class="stat"><div class="label">Promedio por pago</div><div class="value num">${st.avgAmount != null ? money(st.avgAmount) : '—'}</div></div>
      <div class="stat"><div class="label">Gasto mensual aprox.</div><div class="value sm num">${st.monthlyAvg ? money(st.monthlyAvg) : '—'}</div></div>
      <div class="stat"><div class="label">Total pagado</div><div class="value sm num">${money(st.totalSpent)}</div><div class="hint">${st.count} pago${st.count === 1 ? '' : 's'}</div></div>
    </div>

    <div class="section-title">Historial de montos</div>
    <div class="card">${lineChart(points, { color: 'var(--blue)' })}</div>

    <div class="section-title">Pagos <span class="muted">${st.count}</span></div>
    ${st.count ? `<div class="list">${[...st.payments].reverse().map((x, k, arr) => {
      const prev = arr[k + 1];
      const gap = prev ? Math.round((parseISO(x.date) - parseISO(prev.date)) / 86400000) : null;
      return `<div class="list-item no-thumb tap" data-payment="${x.id}">
        <div class="grow"><div class="title" style="font-size:15px">${fmtDate(x.date, true)}</div><div class="sub">${x.auto ? '🔁 Cobro automático · ' : ''}${gap != null ? `${gap} días después del anterior` : 'Primer registro'}${x.cardId && cardName(x.cardId) ? ` · 💳 ${esc(cardName(x.cardId))}` : ''}${x.notes ? ' · ' + esc(x.notes) : ''}</div></div>
        <div class="trail bold num">${money(x.amount)}</div>
      </div>`;
    }).join('')}</div>` : '<p class="muted small">Aún no hay pagos registrados.</p>'}

    <div class="btn-row" style="margin-top:20px">
      <button class="btn secondary" data-edit>${ICONS.edit} Editar</button>
      <button class="btn danger" data-del>${ICONS.trash} Eliminar</button>
    </div>
    ${s.notes ? `<p class="muted small" style="margin-top:14px">📝 ${esc(s.notes)}</p>` : ''}`;
  return { title: s.name, html, back: '#/servicios' };
}

/* ===================== Registrar pago ===================== */
export function openServicePayment(id) {
  const s = find('services', id);
  if (!s) return;
  const st = serviceStats(s);
  openSheet({
    title: s.name,
    body: `
      <div class="form-group">
        ${field('Monto', `<input name="amount" inputmode="decimal" placeholder="$0.00" value="${st.lastAmount ?? s.typical ?? ''}">`)}
        ${field('Fecha', `<input type="date" name="date" value="${todayISO()}">`)}
        ${field('Nota', '<input name="notes" placeholder="Opcional (ej. 20 kg, proveedor)">')}
        ${payWithField(s.cardId)}
      </div>
      <div class="form-hint">Si lo pagas con tarjeta, se suma solo a lo que debes pagar de esa tarjeta.</div>
      ${st.lastAmount != null ? `<p class="muted small center">Último pago: ${money(st.lastAmount)} · ${fmtDate(st.last.date)}</p>` : ''}`,
    onMount(sheet) { bindPayWith(sheet); const a = sheet.querySelector('[name="amount"]'); setTimeout(() => { a.focus(); a.select(); }, 350); },
    async onSave(sheet) {
      const amount = num(val(sheet, 'amount'));
      if (!amount) { toast('Escribe el monto'); return false; }
      const cardId = val(sheet, 'payWith');
      s.payments = [...(s.payments || []), { id: uid(), date: val(sheet, 'date') || todayISO(), amount, notes: val(sheet, 'notes'), ...(cardId && cardId !== '__new' ? { cardId } : {}) }];
      await save('services', s);
      toast(`Pago de ${s.name} registrado`);
    }
  });
}

function openPaymentAmount(s, pay) {
  if (!pay) return;
  openSheet({
    title: 'Monto cobrado',
    body: `<div class="form-group">${field('Monto', `<input name="amount" inputmode="decimal" value="${pay.amount ?? ''}">`)}</div>`,
    onMount(sheet) { const a = sheet.querySelector('[name="amount"]'); setTimeout(() => { a.focus(); a.select(); }, 350); },
    async onSave(sheet) {
      const amount = num(val(sheet, 'amount'));
      if (!amount) { toast('Escribe el monto'); return false; }
      s.payments = s.payments.map((x) => (x.id === pay.id ? { ...x, amount } : x));
      await save('services', s); toast('Monto actualizado');
    }
  });
}

/** Servicios domiciliados: registra solos los cobros que ya tocaron (con el último monto y su tarjeta). */
export async function runAutoPay() {
  const today = todayISO();
  for (const s0 of state.services) {
    if (!s0.auto) continue;
    let s = s0, changed = false;
    for (let k = 0; k < 24; k++) {
      const st = serviceStats(s);
      const amount = st.lastAmount ?? s.typical;
      if (!st.next || !amount) break;
      const date = s.autoSince && st.next < s.autoSince ? s.autoSince : st.next;
      if (date > today) break;
      const id = 'auto-' + date;
      if ((s.payments || []).some((x) => x.id === id) || (s.autoSkip || []).includes(id)) break;
      s = { ...s, payments: [...(s.payments || []), { id, date, amount, auto: true, ...(s.cardId ? { cardId: s.cardId } : {}) }] };
      changed = true;
    }
    if (changed) await save('services', s);
  }
}

/* ===================== Formulario ===================== */
export function openServiceForm(existing) {
  const s = existing ? structuredClone(existing) : { freqDays: 30, payments: [], emoji: '⚡' };
  openSheet({
    title: existing ? 'Editar servicio' : 'Nuevo servicio',
    body: `
      ${!existing ? `<div class="form-label">Plantillas rápidas</div>
      <div class="chips" style="margin-bottom:16px">${TEMPLATES.map(([n, e, f]) => `<button type="button" class="chip" data-tpl="${esc(n)}" data-e="${e}" data-f="${f}">${e} ${esc(n)}</button>`).join('')}</div>` : ''}
      ${photoPickerHTML(s, '⚡')}
      <div class="form-group">
        ${field('Nombre', `<input name="name" placeholder="Ej. Gas" value="${esc(s.name || '')}" autocomplete="off">`)}
        ${field('Frecuencia', `<select name="freqDays">${FREQS.map(([d, l]) => `<option value="${d}" ${Number(s.freqDays) === d ? 'selected' : ''}>${l}</option>`).join('')}${!FREQS.some(([d]) => d === Number(s.freqDays)) && s.freqDays ? `<option value="${s.freqDays}" selected>Cada ${s.freqDays} días</option>` : ''}</select>`)}
        ${field('Monto habitual', `<input name="typical" inputmode="decimal" placeholder="$0.00" value="${s.typical ?? ''}">`)}
        ${payWithField(s.cardId, 'Se paga con')}
        ${field('🔁 Domiciliado', `<label class="switch"><input type="checkbox" name="auto" ${s.auto ? 'checked' : ''}><span></span></label>`)}
      </div>
      <div class="form-hint">Domiciliado: se cobra solo. Registro el pago en su fecha con el último monto; si el cobro fue diferente, tócalo en el historial para corregirlo.</div>
      <div class="form-hint">Si está domiciliado a una tarjeta, elígela: cada pago se suma a lo que debes pagar de esa tarjeta. La frecuencia es un punto de partida; con 2 o más pagos la calculo con tu historial real.</div>
      ${!existing ? `<div class="form-label">Último pago (opcional)</div>
      <div class="form-group">
        ${field('Fecha', '<input type="date" name="lastDate">')}
        ${field('Monto', '<input name="lastAmount" inputmode="decimal" placeholder="$0.00">')}
      </div>` : ''}
      <div class="form-group"><div class="field stacked"><label>Notas</label><textarea name="notes" rows="2" placeholder="Proveedor, número de contrato…">${esc(s.notes || '')}</textarea></div></div>`,
    onMount(sheet) {
      sheet._picker = bindPhotoPicker(sheet, s);
      bindPayWith(sheet);
      sheet.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', () => {
        sheet.querySelector('[name="name"]').value = b.dataset.tpl;
        sheet.querySelector('[name="freqDays"]').value = b.dataset.f;
        sheet._picker.setEmoji(b.dataset.e);
        sheet.querySelectorAll('[data-tpl]').forEach((x) => x.classList.toggle('active', x === b));
      }));
    },
    async onSave(sheet) {
      const name = val(sheet, 'name');
      if (!name) { toast('Escribe el nombre del servicio'); return false; }
      const picker = sheet._picker;
      const imageId = await picker.commit();
      const old = picker.oldToDelete;
      const obj = {
        ...s, name, freqDays: num(val(sheet, 'freqDays')) || 30, typical: num(val(sheet, 'typical')) || null,
        auto: sheet.querySelector('[name="auto"]').checked,
        autoSince: sheet.querySelector('[name="auto"]').checked ? (s.auto && s.autoSince ? s.autoSince : todayISO()) : null,
        notes: val(sheet, 'notes'), imageId, cardId: ['', '__new'].includes(val(sheet, 'payWith')) ? null : val(sheet, 'payWith'),
        emoji: picker.emoji || '⚡'
      };
      if (!existing && val(sheet, 'lastDate')) {
        obj.payments = [{ id: uid(), date: val(sheet, 'lastDate'), amount: num(val(sheet, 'lastAmount')) || obj.typical || 0, ...(obj.cardId ? { cardId: obj.cardId } : {}) }];
      }
      await save('services', obj);
      if (old) await deleteImage(old);
      if (obj.auto) await runAutoPay();
      toast(existing ? 'Cambios guardados' : 'Servicio agregado');
    }
  });
}

/* ===================== Vista ===================== */
export function render({ id }) {
  if (id) {
    return {
      ...renderDetail(id),
      mount(root) {
        const s = find('services', id);
        if (!s) return;
        root.querySelector('[data-pay]').addEventListener('click', () => openServicePayment(id));
        root.querySelector('[data-edit]').addEventListener('click', () => openServiceForm(s));
        root.querySelector('[data-del]').addEventListener('click', async () => {
          if (await confirmSheet({ title: `¿Eliminar "${s.name}"?`, message: 'Se borrará el servicio y su historial.' })) {
            await remove('services', id); location.hash = '#/servicios'; toast('Servicio eliminado');
          }
        });
        root.querySelectorAll('[data-payment]').forEach((el) => el.addEventListener('click', async () => {
          const pay = s.payments.find((x) => x.id === el.dataset.payment);
          const r = await actionSheet(pay?.auto ? 'Cobro automático' : 'Pago registrado', [{ label: 'Cambiar monto', value: 'amount' }, { label: 'Eliminar este pago', value: 'del', destructive: true }]);
          if (r === 'amount') openPaymentAmount(s, pay);
          if (r === 'del') {
            s.payments = s.payments.filter((x) => x.id !== el.dataset.payment);
            if (pay?.auto) s.autoSkip = [...(s.autoSkip || []), pay.id].slice(-24); // que no se vuelva a crear
            await save('services', s); toast('Pago eliminado');
          }
        }));
      }
    };
  }
  return {
    title: 'Servicios',
    html: renderList(),
    fab: () => openServiceForm(),
    mount(root) {
      root.querySelector('[data-new]')?.addEventListener('click', () => openServiceForm());
      root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => { location.hash = `#/servicios/${el.dataset.open}`; }));
      root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openServicePayment(b.dataset.pay); }));
    }
  };
}
