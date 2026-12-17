// Tarjetas: cuánto pagar de cada tarjeta (por corte) y compras a meses (MSI y con interés).
import { state, save, remove, find, deleteImage } from '../store.js';
import { cardArt, cardDesign, detectDesign, CARD_DESIGNS } from '../cards.js';
import {
  money, esc, fmtDate, relDays, todayISO, uid, num, round2, daysFromToday, currentMonthKey, sum, pct
} from '../utils.js';
import {
  calcMonthly, instPaid, instDone, instTotalToPay, instInterest, instPaidAmount, instRemaining,
  instDueDate, instNextDate, instEndDate, instProgress, instStatus, cardsMonthly, cardStatement, cardHasPayDay, instPayDate
} from '../calc.js';
import {
  openSheet, toast, confirmSheet, thumb, photoPickerHTML, bindPhotoPicker, field, segmented, bindSegmented, val, ICONS
} from '../ui.js';

let filter = 'activas';
let cardFilter = 'all';

const cardOf = (i) => state.cards.find((c) => c.id === i.cardId);
const cardBadge = (c) => (c ? `<span class="badge" style="background:${c.color}22;color:${c.color}">${esc(c.name)}</span>` : '');
const typeBadge = (i) => (i.type === 'interes' ? '<span class="badge purple">Con interés</span>' : '<span class="badge green">MSI</span>');

function statusLine(i) {
  const st = instStatus(i);
  if (st === 'done') return '<span class="pos bold">✓ Liquidada</span>';
  const next = instPayDate(i);
  const cls = st === 'late' ? 'neg bold' : st === 'soon' ? 'warn bold' : '';
  const txt = st === 'late' ? `Vencido ${relDays(next)}` : `Próximo pago ${fmtDate(next)} · ${relDays(next)}`;
  return `<span class="${cls}">${txt}</span>`;
}

function instCard(i) {
  const paid = instPaid(i);
  const st = instStatus(i);
  const barCls = st === 'done' ? '' : st === 'late' ? 'red' : i.type === 'interes' ? 'purple' : '';
  return `<div class="card tap" data-open="${i.id}">
    <div class="inst-card">
      ${thumb(i, '', '💳')}
      <div class="info">
        <div class="top">
          <div class="name">${esc(i.name)}</div>
          <div class="amount num">${money(i.monthly)}</div>
        </div>
        <div class="meta">${typeBadge(i)}${cardBadge(cardOf(i))}<span>${i.months} meses</span></div>
        <div class="progress thin ${barCls}" style="margin-top:9px"><span style="width:${instProgress(i) * 100}%"></span></div>
        <div class="progress-label"><span>${paid}/${i.months} pagos</span><span>Resta ${money(instRemaining(i), true)}</span></div>
        <div class="xs" style="margin-top:4px">${statusLine(i)}</div>
      </div>
    </div>
  </div>`;
}

/* ===================== Lista ===================== */
function renderList() {
  const all = state.installments;
  const active = all.filter((i) => !instDone(i));
  const thisMonth = cardsMonthly(currentMonthKey());
  const debt = sum(active, instRemaining);
  const interestLeft = sum(active.filter((i) => i.type === 'interes'), (i) => instInterest(i) * (1 - instProgress(i)));
  const alerts = active.filter((i) => !cardHasPayDay(i.cardId) && ['late', 'soon'].includes(instStatus(i))).sort((a, b) => instNextDate(a).localeCompare(instNextDate(b)));

  let list = all.filter((i) => (filter === 'activas' ? !instDone(i) : filter === 'liquidadas' ? instDone(i) : true));
  if (cardFilter !== 'all') list = list.filter((i) => i.cardId === cardFilter);
  list.sort((a, b) => {
    if (instDone(a) !== instDone(b)) return instDone(a) ? 1 : -1;
    return (instNextDate(a) || instEndDate(a)).localeCompare(instNextDate(b) || instEndDate(b));
  });

  if (!all.length) {
    return `${statementsSection()}
    <div class="empty" style="padding-top:${state.cards.length ? 24 : 60}px">
      <div class="em">💳</div>
      <h3>${state.cards.length ? 'Sin compras a meses' : 'Tus tarjetas de crédito'}</h3>
      <p>${state.cards.length ? 'Cuando compres a meses, regístralo aquí: mensualidad, avance y aviso de pago.' : 'Agrega tus tarjetas para saber cuánto pagar y cuándo, y registra tus compras a meses.'}</p>
      <div class="btn-row" style="justify-content:center">${state.cards.length ? '' : `<button class="btn secondary" data-newcard>${ICONS.plus} Agregar tarjeta</button>`}<button class="btn" data-new>${ICONS.plus} Compra a meses</button></div>
    </div>`;
  }

  return `
    ${(() => { const sts = state.cards.map(cardStatement).filter(Boolean); const due = sum(sts, (x) => x.total); return sts.length ? `<div class="hero purple">
      <div class="label">Por pagar de tus tarjetas</div>
      <div class="big">${money(due)}</div>
      <div class="split">
        <div><div class="l">Mensualidades del mes</div><div class="v">${money(thisMonth, true)}</div></div>
        <div><div class="l">Deuda a meses</div><div class="v">${money(debt, true)}</div></div>
      </div>
    </div>` : ''; })()}
    <div class="hero purple" ${state.cards.some((c) => c.payDay) ? 'hidden' : ''}>
      <div class="label">Mensualidades de este mes</div>
      <div class="big">${money(thisMonth)}</div>
      <div class="split">
        <div><div class="l">Deuda restante</div><div class="v">${money(debt, true)}</div></div>
        <div><div class="l">${interestLeft > 0 ? 'Intereses por pagar' : 'Compras activas'}</div><div class="v">${interestLeft > 0 ? money(interestLeft, true) : active.length}</div></div>
      </div>
    </div>

    ${statementsSection()}

    <div class="section-title">Compras a meses</div>
    ${alerts.length ? alerts.map((i) => {
      const late = instStatus(i) === 'late';
      return `<div class="alert ${late ? 'red' : ''}">
        <div class="ic">${late ? '⚠️' : '⏰'}</div>
        <div class="grow"><b>${esc(i.name)}</b><div class="small">${late ? 'Pago vencido' : 'Pago próximo'}: ${money(i.monthly)} · ${fmtDate(instNextDate(i))} (${relDays(instNextDate(i))})</div></div>
        <button class="btn small ${late ? 'danger' : 'tinted'}" data-pay="${i.id}">Pagado</button>
      </div>`;
    }).join('') : ''}

    <div style="margin:10px 0 10px">${segmented('filter', [['activas', `Activas (${active.length})`], ['liquidadas', 'Liquidadas'], ['todas', 'Todas']], filter)}</div>
    ${state.cards.length > 1 ? `<div class="chips" style="margin-bottom:10px">
      <button class="chip ${cardFilter === 'all' ? 'active' : ''}" data-card="all">Todas las tarjetas</button>
      ${state.cards.map((c) => `<button class="chip ${cardFilter === c.id ? 'active' : ''}" data-card="${c.id}"><i class="dot" style="background:${c.color};margin-right:6px"></i>${esc(c.name)}</button>`).join('')}
    </div>` : ''}

    ${list.length ? list.map(instCard).join('') : '<p class="muted center" style="padding:24px">No hay compras en este filtro.</p>'}

  `;
}

/* ===================== Pago de tarjetas ===================== */
function stmtLine(st) {
  if (st.status === 'empty') return `<span class="muted">Sin cargos para el ${fmtDate(st.pay)}</span>`;
  const cls = st.status === 'late' ? 'neg bold' : st.status === 'soon' ? 'warn bold' : '';
  return `<span class="${cls}">${st.late ? '⚠️ Tienes pagos vencidos · ' : ''}Paga antes del ${fmtDate(st.pay)} · ${relDays(st.pay)}</span>`;
}
function statementsSection() {
  if (!state.cards.length) return '';
  const rows = state.cards.map((c) => {
    const st = cardStatement(c);
    if (!st) {
      return `<div class="list-item tap" data-cardedit="${c.id}">
        <div class="thumb card-thumb">${cardArt(c)}</div>
        <div class="grow"><div class="title">${esc(c.name)}</div><div class="sub">Agrega su día de pago para saber cuánto pagar y cuándo</div></div>
        <span class="link-btn">Agregar</span></div>`;
    }
    return `<div class="list-item tap" data-stmt="${c.id}">
      <div class="thumb card-thumb">${cardArt(c)}</div>
      <div class="grow"><div class="title">${esc(c.name)}</div><div class="sub">${stmtLine(st)}</div>${st.nextCharges ? `<div class="xs muted">+ ${money(st.nextCharges)} para el siguiente corte</div>` : ''}</div>
      <div class="trail right"><div class="bold num">${money(st.total)}</div><div class="xs muted">${[st.lines.length ? `${st.lines.length} a meses` : '', st.charges.length ? `${st.charges.length} compra${st.charges.length === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · ') || 'a pagar'}</div></div>
    </div>`;
  });
  return `<div class="section-title">Pago de tus tarjetas</div><div class="list">${rows.join('')}</div>
    <p class="faint xs" style="margin:6px 4px 0">Paga el total antes de la fecha límite para no generar intereses.</p>`;
}

function openStatement(card) {
  const st = cardStatement(card);
  const body = `
    <div style="display:flex;justify-content:center;padding:4px 0 10px">${cardArt(card, 'md')}</div>
    <div class="card center">
      <div class="muted small">Pago para no generar intereses</div>
      <div class="num bold" style="font-size:34px" data-total>${money(st.total)}</div>
      <div class="small ${st.status === 'late' ? 'neg' : st.status === 'soon' ? 'warn' : 'muted'}">Fecha límite: <b>${fmtDate(st.pay, true)}</b> · ${relDays(st.pay)}</div>
      ${st.cut ? `<div class="xs muted" style="margin-top:2px">Corte: ${fmtDate(st.cut, true)}${st.cutPassed ? '' : ' (aún puede cambiar)'}</div>` : ''}
    </div>
    <div class="form-label">Mensualidades</div>
    <div class="list">${st.lines.length ? st.lines.map((l) => `<a class="list-item" href="#/meses/${l.inst.id}" data-goinst style="color:inherit">
        <div class="thumb">${esc(l.inst.emoji || '💳')}</div>
        <div class="grow"><div class="title ellipsis" style="font-size:15px">${esc(l.inst.name)}</div>
        <div class="sub">${l.inst.months > 1 ? `Mensualidad ${instPaid(l.inst) + 1}${l.n > 1 ? ` a ${instPaid(l.inst) + l.n}` : ''} de ${l.inst.months}` : 'Un solo pago'}${l.late ? ' · <span class="neg">vencida</span>' : ''}</div></div>
        <div class="trail bold num">${money(l.amount)}</div></a>`).join('') : '<div class="list-item no-thumb"><div class="grow muted small">Sin mensualidades en este corte.</div></div>'}</div>
    ${st.charges.length ? `<div class="form-label">Compras con la tarjeta</div>
    <div class="list">${st.charges.map((c) => `<a class="list-item" href="#/${c.kind === 'prod' ? 'productos' : 'servicios'}${c.items.length > 1 ? '' : '/' + c.id}" data-goinst style="color:inherit">
        <div class="thumb">${esc(c.items.length > 1 ? '🛒' : c.emoji)}</div>
        <div class="grow"><div class="title ellipsis" style="font-size:15px">${c.items.length > 1 ? `Compra${c.store ? ' en ' + esc(c.store) : ''} · ${c.items.length} productos` : esc(c.name)}</div>
        <div class="sub">${fmtDate(c.date)}${c.kind === 'serv' ? ' · servicio' : c.store && c.items.length === 1 ? ' · ' + esc(c.store) : ''}</div></div>
        <div class="trail bold num">${money(c.amount)}</div></a>`).join('')}</div>` : ''}
    ${st.nextCharges ? `<p class="xs muted" style="margin:8px 4px 0">Compras después del corte (${money(st.nextCharges)}) se pagan en el siguiente.</p>` : ''}
    <div class="form-group" style="margin-top:12px">
      ${field('Otros consumos', `<input name="extra" inputmode="decimal" placeholder="$0.00" value="${st.extra || ''}">`)}
    </div>
    <div class="form-hint">Lo que pagaste con la tarjeta y no anotaste en la app (gasolina, restaurantes…). Lo que registras en Productos, Servicios o Gustos ya se suma solo.</div>
    <button class="btn block" style="margin-top:14px" data-paycard ${st.total ? '' : 'disabled'}>${ICONS.check} Ya pagué la tarjeta</button>
    <div class="center" style="margin-top:8px"><button class="link-btn" data-editcard>Editar tarjeta (corte y pago)</button></div>`;
  const { sheet, close } = openSheet({ title: card.name, body, cancelLabel: 'Cerrar' });
  const extraIn = sheet.querySelector('[name="extra"]');
  const totalOf = () => round2(sum(st.lines, (l) => l.amount) + sum(st.charges, (c) => c.amount) + num(extraIn.value));
  extraIn.addEventListener('input', () => {
    sheet.querySelector('[data-total]').textContent = money(totalOf());
    sheet.querySelector('[data-paycard]').disabled = !totalOf();
  });
  extraIn.addEventListener('change', async () => {
    const c = find('cards', card.id);
    const extras = { ...(c.extras || {}) };
    if (num(extraIn.value)) extras[st.pay] = round2(num(extraIn.value)); else delete extras[st.pay];
    await save('cards', { ...c, extras });
  });
  sheet.querySelectorAll('[data-goinst]').forEach((a) => a.addEventListener('click', close));
  sheet.querySelector('[data-editcard]').addEventListener('click', () => { close(); openCardForm(find('cards', card.id)); });
  sheet.querySelector('[data-paycard]').addEventListener('click', async () => {
    const total = totalOf();
    const n = sum(st.lines, (l) => l.n);
    const ok = await confirmSheet({ title: `¿Pagaste ${money(total)}?`, message: n ? `Se marcará${n === 1 ? '' : 'n'} ${n} mensualidad${n === 1 ? '' : 'es'} como pagada${n === 1 ? '' : 's'} y la tarjeta pasa al siguiente corte.` : 'La tarjeta pasa al siguiente corte.', confirm: 'Sí, ya pagué', destructive: false });
    if (!ok) return;
    const today = todayISO();
    for (const l of st.lines) {
      const i = find('installments', l.inst.id);
      if (!i) continue;
      const pays = [...(i.payments || [])];
      for (let k = 0; k < l.n && instPaid({ ...i, payments: pays }) < i.months; k++) {
        pays.push({ id: uid(), date: today, due: instDueDate(i, instPaid({ ...i, payments: pays })), amount: i.monthly });
      }
      await save('installments', { ...i, payments: pays });
    }
    const c = find('cards', card.id);
    const extras = { ...(c.extras || {}) }; delete extras[st.pay];
    const paid = Object.fromEntries(Object.entries({ ...(c.paid || {}), [st.pay]: { date: today, amount: total } }).sort().slice(-24));
    await save('cards', { ...c, paid, extras });
    close();
    toast(`✅ Pago de ${c.name} registrado`);
  });
}

/* ===================== Detalle ===================== */
function renderDetail(id) {
  const i = find('installments', id);
  if (!i) return { title: 'No encontrado', html: '<p class="muted">Esta compra ya no existe.</p>', back: '#/meses' };
  const paid = instPaid(i);
  const st = instStatus(i);
  const next = instPayDate(i);
  const c = cardOf(i);
  const interest = instInterest(i);

  const sched = Array.from({ length: i.months }, (_, k) => {
    const d = instDueDate(i, k);
    const isPaid = k < paid;
    const isNext = k === paid;
    const late = isNext && daysFromToday(d) < 0;
    return `<div class="p ${isPaid ? 'paid' : ''} ${isNext ? (late ? 'late' : 'next') : ''}"><b>${k + 1}</b>${fmtDate(d, false)}</div>`;
  }).join('');

  const html = `
    <div class="photo-hero">${i.imageId ? `<img data-img="${esc(i.imageId)}" alt="">` : esc(i.emoji || '💳')}</div>
    <div class="row" style="margin:12px 2px 0;flex-wrap:wrap;gap:6px">${typeBadge(i)}${cardBadge(c)}<span class="badge">${i.months} meses</span></div>

    <div class="card" style="margin-top:12px">
      <div class="row between"><div class="muted small">Avance</div><div class="bold">${paid} de ${i.months} pagos</div></div>
      <div class="progress thick ${st === 'late' ? 'red' : i.type === 'interes' ? 'purple' : ''}" style="margin-top:10px"><span style="width:${instProgress(i) * 100}%"></span></div>
      <div class="progress-label"><span>Pagado ${money(instPaidAmount(i))}</span><span>${pct(instProgress(i) * 100)}</span></div>
      <div class="grid-2" style="margin-top:12px">
        <div class="stat" style="box-shadow:none;background:var(--bg-elev-2)"><div class="label">Restante</div><div class="value sm num">${money(instRemaining(i))}</div></div>
        <div class="stat" style="box-shadow:none;background:var(--bg-elev-2)"><div class="label">Termina</div><div class="value sm">${fmtDate(instEndDate(i), true)}</div></div>
      </div>
    </div>

    ${st !== 'done' ? `<div class="card" style="margin-top:10px">
      <div class="row between">
        <div><div class="muted small">Próximo pago</div><div class="bold" style="font-size:18px">${fmtDate(next, true)}</div>
        <div class="small ${st === 'late' ? 'neg' : st === 'soon' ? 'warn' : 'muted'}">${st === 'late' ? 'Vencido ' : ''}${relDays(next)}</div></div>
        <div class="right"><div class="num bold" style="font-size:22px">${money(i.monthly)}</div></div>
      </div>
      <button class="btn block" style="margin-top:12px" data-pay="${i.id}">${ICONS.check} Registrar pago</button>
      ${paid > 0 ? '<div class="center" style="margin-top:8px"><button class="link-btn" data-undo>Deshacer último pago</button></div>' : ''}
    </div>` : `<div class="alert green" style="margin-top:10px"><div class="ic">🎉</div><div><b>¡Compra liquidada!</b><div class="small">Terminaste de pagarla.</div></div></div>
      <div class="center"><button class="link-btn" data-undo>Deshacer último pago</button></div>`}

    <div class="section-title">Detalles</div>
    <div class="card">
      <div class="kv"><span class="k">Precio de compra</span><span class="v">${money(i.price)}</span></div>
      <div class="kv"><span class="k">Mensualidad</span><span class="v">${money(i.monthly)}</span></div>
      <div class="kv"><span class="k">Total a pagar</span><span class="v">${money(instTotalToPay(i))}</span></div>
      ${i.type === 'interes' ? `
        <div class="kv"><span class="k">Intereses totales</span><span class="v neg">${money(interest)}</span></div>
        ${i.rate ? `<div class="kv"><span class="k">Tasa anual</span><span class="v">${i.rate}%${i.iva !== false ? ' + IVA' : ''}</span></div>` : ''}` : ''}
      <div class="kv"><span class="k">Primer pago</span><span class="v">${fmtDate(i.firstDate, true)}</span></div>
      <div class="kv"><span class="k">Tarjeta</span><span class="v">${esc(c?.name || '—')}</span></div>
      ${i.notes ? `<div class="kv"><span class="k">Notas</span><span class="v" style="font-weight:400">${esc(i.notes)}</span></div>` : ''}
    </div>

    <div class="section-title">Calendario de pagos</div>
    <div class="card"><div class="sched">${sched}</div></div>

    <div class="btn-row" style="margin-top:22px">
      <button class="btn secondary" data-edit>${ICONS.edit} Editar</button>
      <button class="btn danger" data-del>${ICONS.trash} Eliminar</button>
    </div>
    ${st !== 'done' ? '<div class="center" style="margin-top:10px"><button class="link-btn" data-payoff>Liquidar todo ahora</button></div>' : ''}
  `;
  return { title: i.name, html, back: '#/meses' };
}

/* ===================== Acciones ===================== */
export async function registerPayment(id) {
  const i = find('installments', id);
  if (!i || instDone(i)) return;
  const due = instNextDate(i);
  i.payments = [...(i.payments || []), { id: uid(), date: todayISO(), due, amount: i.monthly }];
  await save('installments', i);
  toast(instDone(i) ? '🎉 ¡Compra liquidada!' : `Pago ${instPaid(i)}/${i.months} registrado`);
}
async function undoPayment(i) {
  if (i.payments?.length) i.payments = i.payments.slice(0, -1);
  else if (i.initialPaid > 0) i.initialPaid -= 1;
  await save('installments', i);
  toast('Pago deshecho');
}
async function payoff(i) {
  const ok = await confirmSheet({ title: 'Liquidar compra', message: `Se marcarán ${i.months - instPaid(i)} pagos restantes como pagados hoy.`, confirm: 'Liquidar', destructive: false });
  if (!ok) return;
  const remaining = i.months - instPaid(i);
  for (let k = 0; k < remaining; k++) i.payments = [...(i.payments || []), { id: uid(), date: todayISO(), due: instNextDate(i), amount: i.monthly }];
  await save('installments', i);
  toast('🎉 Compra liquidada');
}

/* ===================== Formulario ===================== */
export function openInstallmentForm(existing) {
  const i = existing ? structuredClone(existing) : {
    type: 'msi', months: 12, firstDate: todayISO(), initialPaid: 0, payments: [], iva: true, cardId: state.cards[0]?.id || ''
  };
  const monthsOpts = [3, 6, 9, 12, 18, 24, 36, 48];
  let manualMonthly = !!existing;

  const cardOptions = () => `<option value="">Sin tarjeta</option>${state.cards.map((c) => `<option value="${c.id}" ${c.id === i.cardId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="__new">＋ Nueva tarjeta…</option>`;

  const body = `
    ${photoPickerHTML(i, '💳')}
    <div class="form-group">
      ${field('Artículo', `<input name="name" placeholder="Ej. Motocicleta" value="${esc(i.name || '')}" autocomplete="off">`)}
      ${field('Tarjeta', `<select name="cardId">${cardOptions()}</select>`)}
    </div>

    <div class="form-label">Tipo de compra</div>
    <div class="form-group"><div class="field">${segmented('type', [['msi', 'Sin intereses (MSI)'], ['interes', 'Con intereses']], i.type)}</div></div>

    <div class="form-group">
      ${field('Precio total', `<input name="price" inputmode="decimal" placeholder="$0.00" value="${i.price ?? ''}">`)}
      ${field('Meses', `<input name="months" inputmode="numeric" value="${i.months ?? ''}">`)}
      <div class="field"><div class="chips" data-months>${monthsOpts.map((m) => `<button type="button" class="chip ${m === Number(i.months) ? 'active' : ''}" data-m="${m}">${m}</button>`).join('')}</div></div>
    </div>

    <div data-interest ${i.type === 'interes' ? '' : 'hidden'}>
      <div class="form-group">
        ${field('Tasa anual %', `<input name="rate" inputmode="decimal" placeholder="Opcional" value="${i.rate ?? ''}">`)}
        <div class="field"><label>Sumar IVA a intereses</label><label class="switch"><input type="checkbox" name="iva" ${i.iva !== false ? 'checked' : ''}><span></span></label></div>
      </div>
      <div class="form-hint">Si conoces la tasa, calculo la mensualidad. También puedes escribir la mensualidad que te indica tu banco.</div>
    </div>

    <div class="form-group">
      ${field('Mensualidad', `<input name="monthly" inputmode="decimal" placeholder="$0.00" value="${i.monthly ?? ''}">`)}
      <div class="field"><span class="muted small" data-total style="padding:10px 0"></span></div>
    </div>

    <div class="form-label">Pagos</div>
    <div class="form-group">
      ${field('Fecha del 1er pago', `<input type="date" name="firstDate" value="${esc(i.firstDate || todayISO())}">`)}
      ${!existing ? field('Pagos ya realizados', `<input name="initialPaid" inputmode="numeric" value="${i.initialPaid || 0}">`) : ''}
    </div>
    ${!existing ? '<div class="form-hint">Si la compra ya lleva pagos (ej. la moto), indica cuántos llevas.</div>' : ''}

    <div class="form-group">
      <div class="field stacked"><label>Notas</label><textarea name="notes" rows="2" placeholder="Opcional">${esc(i.notes || '')}</textarea></div>
    </div>`;

  openSheet({
    title: existing ? 'Editar compra' : 'Nueva compra a meses',
    body,
    onMount(sheet) {
      const picker = bindPhotoPicker(sheet, i);
      sheet._picker = picker;
      const $ = (n) => sheet.querySelector(`[name="${n}"]`);
      const getType = bindSegmented(sheet, 'type', (t) => {
        sheet.querySelector('[data-interest]').hidden = t !== 'interes';
        manualMonthly = false; recalc();
      });
      sheet._getType = getType;

      const recalc = () => {
        const price = num($('price').value), months = num($('months').value);
        if (!manualMonthly) {
          const m = calcMonthly(price, months, getType(), num($('rate').value), $('iva').checked);
          $('monthly').value = m ? m.toFixed(2) : '';
        }
        const monthly = num($('monthly').value);
        const total = monthly * months;
        const extra = total - price;
        sheet.querySelector('[data-total]').innerHTML = monthly && months
          ? `Total a pagar: <b>${money(total)}</b>${extra > 0.5 ? ` · intereses <b class="neg">${money(extra)}</b>` : ''}`
          : 'Escribe precio y meses para calcular.';
      };
      // Al cambiar precio, meses o tasa se recalcula la mensualidad (salvo que la hayas escrito a mano en "con interés" sin tasa).
      const autoRecalc = () => {
        if (getType() === 'msi' || num($('rate').value)) manualMonthly = false;
        sheet.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('active', b.dataset.m === $('months').value));
        recalc();
      };
      ['price', 'months', 'rate'].forEach((n) => $(n).addEventListener('input', autoRecalc));
      $('iva').addEventListener('change', autoRecalc);
      $('monthly').addEventListener('input', () => { manualMonthly = true; recalc(); });
      sheet.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => {
        $('months').value = b.dataset.m;
        autoRecalc();
      }));
      $('cardId').addEventListener('change', () => {
        if ($('cardId').value !== '__new') return;
        $('cardId').value = i.cardId || '';
        openCardForm(null, (card) => { i.cardId = card.id; $('cardId').innerHTML = cardOptions(); });
      });
      recalc();
    },
    async onSave(sheet) {
      const name = val(sheet, 'name');
      const price = num(val(sheet, 'price'));
      const months = Math.round(num(val(sheet, 'months')));
      const monthly = num(val(sheet, 'monthly'));
      if (!name) { toast('Escribe el nombre del artículo'); return false; }
      if (!price || !months) { toast('Indica precio y número de meses'); return false; }
      if (!monthly) { toast('Indica la mensualidad'); return false; }
      const picker = sheet._picker;
      const imageId = await picker.commit();
      const old = picker.oldToDelete;
      const obj = {
        ...i,
        name, price, months, monthly: round2(monthly),
        type: sheet._getType(),
        cardId: val(sheet, 'cardId') === '__new' ? '' : val(sheet, 'cardId'),
        rate: num(val(sheet, 'rate')) || null,
        iva: sheet.querySelector('[name="iva"]').checked,
        firstDate: val(sheet, 'firstDate') || todayISO(),
        notes: val(sheet, 'notes'),
        imageId, emoji: picker.emoji || i.emoji || '💳'
      };
      if (!existing) obj.initialPaid = Math.min(months, Math.max(0, Math.round(num(val(sheet, 'initialPaid')))));
      await save('installments', obj);
      if (old) await deleteImage(old);
      toast(existing ? 'Cambios guardados' : 'Compra agregada');
      if (!existing) location.hash = `#/meses/${obj.id}`;
    }
  });
}

/* ===================== "Pagado con" (efectivo o tarjeta) ===================== */
const payWithOptions = (cardId) => `<option value="">💵 Efectivo / débito</option>${state.cards.map((c) => `<option value="${c.id}" ${c.id === cardId ? 'selected' : ''}>💳 ${esc(c.name)}</option>`).join('')}<option value="__new">＋ Nueva tarjeta…</option>`;
/** Campo para elegir con qué se pagó. Con tarjeta, el monto se suma a su próximo pago. */
export const payWithField = (cardId, label = 'Pagado con') => field(label, `<select name="payWith">${payWithOptions(cardId)}</select>`);
export function bindPayWith(sheet) {
  const sel = sheet.querySelector('[name="payWith"]');
  if (!sel) return;
  let prev = sel.value;
  sel.addEventListener('change', () => {
    if (sel.value !== '__new') { prev = sel.value; return; }
    sel.value = prev;
    openCardForm(null, (card) => { sel.innerHTML = payWithOptions(card.id); prev = card.id; });
  });
}
export const cardName = (id) => state.cards.find((c) => c.id === id)?.name || '';

/* ===================== Tarjetas ===================== */
const CARD_COLORS = ['#0a5fd6', '#8e44ec', '#e5383b', '#0f9d6e', '#e88a00', '#111114', '#d63384', '#00a3a3'];
export function openCardForm(existing, onSaved) {
  const c = existing ? { ...existing } : { color: CARD_COLORS[state.cards.length % CARD_COLORS.length] };
  openSheet({
    title: existing ? 'Editar tarjeta' : 'Nueva tarjeta',
    body: `
      <div class="card-preview" data-preview style="padding:6px 0 16px">${cardArt(c, 'lg')}</div>
      <div class="form-group">
        ${field('Nombre', `<input name="name" placeholder="Ej. BBVA Azul, Nu, LikeU…" value="${esc(c.name || '')}" autocomplete="off">`)}
        ${field('Diseño', '<button type="button" class="link-btn" data-design></button>')}
        ${field('Día de corte', `<input name="cutDay" inputmode="numeric" placeholder="Opcional" value="${c.cutDay || ''}">`)}
        ${field('Día límite de pago', `<input name="payDay" inputmode="numeric" placeholder="Opcional" value="${c.payDay || ''}">`)}
      </div>
      <div data-colorbox>
        <div class="form-label">Color</div>
        <div class="form-group"><div class="field"><div class="chips" data-colors>${CARD_COLORS.map((col) => `<button type="button" data-col="${col}" style="width:34px;height:34px;border-radius:50%;flex:none;background:${col};outline:${col === c.color ? '3px solid var(--blue)' : 'none'};outline-offset:2px"></button>`).join('')}</div></div></div>
      </div>
      <p class="form-hint">Con el <b>día de corte</b> y el <b>día límite de pago</b> (vienen en tu estado de cuenta) te digo cuánto pagar y cuándo para no generar intereses.</p>
      <p class="form-hint">Escribe el nombre de tu tarjeta y la app pone su diseño. Si no la reconoce, elige uno en <b>Diseño</b> o usa un color.</p>`,
    onMount(sheet) {
      const nameIn = sheet.querySelector('[name=name]');
      const paint = () => {
        const now = { ...c, name: nameIn.value.trim() };
        sheet.querySelector('[data-preview]').innerHTML = cardArt(now, 'lg');
        const d = cardDesign(now);
        sheet.querySelector('[data-design]').textContent = c.design === 'color' ? 'Color propio' : d ? `${c.design ? '' : 'Automático · '}${d.name}` : 'Elegir';
        sheet.querySelector('[data-colorbox]').hidden = !!d;
      };
      nameIn.addEventListener('input', paint);
      sheet.querySelector('[data-design]').addEventListener('click', async () => {
        const r = await pickCardDesign({ ...c, name: nameIn.value.trim() });
        if (r === undefined) return;
        c.design = r; // null = automático, 'color' = color propio, o id del diseño
        paint();
      });
      sheet.querySelectorAll('[data-col]').forEach((b) => b.addEventListener('click', () => {
        c.color = b.dataset.col;
        sheet.querySelectorAll('[data-col]').forEach((x) => { x.style.outline = x === b ? '3px solid var(--blue)' : 'none'; });
        paint();
      }));
      paint();
    },
    async onSave(sheet) {
      const name = val(sheet, 'name');
      if (!name) { toast('Escribe el nombre de la tarjeta'); return false; }
      const day = (v) => { const n = Math.round(num(v)); return n >= 1 && n <= 31 ? n : null; };
      const d = cardDesign({ ...c, name });
      if (d) { // color de etiquetas = el del diseño (uno que no sea demasiado claro para leerse)
        const lum = (h) => { const n = parseInt(h.slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
        const hexes = d.bg.match(/#[0-9a-f]{6}/gi) || [];
        c.color = hexes.find((h, k) => k > 0 && lum(h) > 0.12 && lum(h) < 0.6) || hexes.find((h) => lum(h) < 0.6) || c.color;
      }
      const saved = await save('cards', { ...c, name, cutDay: day(val(sheet, 'cutDay')), payDay: day(val(sheet, 'payDay')) });
      toast('Tarjeta guardada');
      onSaved?.(saved);
    }
  });
}

/** Hoja con todos los diseños. Resuelve null (automático), 'color', un id, o undefined si se cancela. */
function pickCardDesign(c) {
  return new Promise((resolve) => {
    const cur = c.design || null;
    const auto = detectDesign(c.name || '');
    const { sheet, close } = openSheet({
      title: 'Diseño de la tarjeta',
      cancelLabel: 'Cerrar',
      body: `<div class="design-grid">
        <button type="button" data-d="" class="${!cur ? 'sel' : ''}">${cardArt({ ...c, design: null }, 'md')}Automático${auto ? `<br><span class="faint">${esc(auto.name)}</span>` : ''}</button>
        <button type="button" data-d="color" class="${cur === 'color' ? 'sel' : ''}">${cardArt({ ...c, design: 'color' }, 'md')}Color propio</button>
        ${CARD_DESIGNS.map((d) => `<button type="button" data-d="${d.id}" class="${cur === d.id ? 'sel' : ''}">${cardArt({ name: d.name, design: d.id }, 'md')}${esc(d.name)}</button>`).join('')}
      </div>`
    });
    let done = false;
    sheet.querySelectorAll('[data-d]').forEach((b) => { b.onclick = () => { done = true; close(); resolve(b.dataset.d || null); }; });
    new MutationObserver((_, obs) => { if (!sheet.isConnected) { obs.disconnect(); if (!done) resolve(undefined); } }).observe(document.getElementById('sheetRoot'), { childList: true });
  });
}

/* ===================== Vista ===================== */
export function render({ id }) {
  if (id) {
    const d = renderDetail(id);
    return {
      ...d,
      actions: '',
      mount(root) {
        const i = find('installments', id);
        if (!i) return;
        root.querySelector('[data-pay]')?.addEventListener('click', () => registerPayment(id));
        root.querySelectorAll('[data-undo]').forEach((b) => b.addEventListener('click', () => undoPayment(i)));
        root.querySelector('[data-payoff]')?.addEventListener('click', () => payoff(i));
        root.querySelector('[data-edit]').addEventListener('click', () => openInstallmentForm(i));
        root.querySelector('[data-del]').addEventListener('click', async () => {
          if (await confirmSheet({ title: `¿Eliminar "${i.name}"?`, message: 'Se borrará la compra y su historial de pagos.' })) {
            await remove('installments', id);
            location.hash = '#/meses';
            toast('Compra eliminada');
          }
        });
      }
    };
  }
  return {
    title: 'Tarjetas',
    html: renderList(),
    fab: () => openInstallmentForm(),
    mount(root) {
      root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => { location.hash = `#/meses/${el.dataset.open}`; }));
      root.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); registerPayment(b.dataset.pay); }));
      root.querySelector('[data-new]')?.addEventListener('click', () => openInstallmentForm());
      root.querySelector('[data-newcard]')?.addEventListener('click', () => openCardForm());
      root.querySelectorAll('[data-stmt]').forEach((el) => el.addEventListener('click', () => openStatement(find('cards', el.dataset.stmt))));
      root.querySelectorAll('[data-cardedit]').forEach((el) => el.addEventListener('click', () => openCardForm(find('cards', el.dataset.cardedit))));
      bindSegmented(root, 'filter', (v) => { filter = v; window.dispatchEvent(new Event('rerender')); });
      root.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => { cardFilter = b.dataset.card; window.dispatchEvent(new Event('rerender')); }));
    }
  };
}
