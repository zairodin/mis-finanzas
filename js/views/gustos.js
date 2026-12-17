// Gustos: gastos que no estaban en el plan (salidas, comidas fuera, citas, lujos, regalos…).
// Se pagan de contado o a meses; si es a meses se crea también la compra en Meses (ligada con gustoId).
import { state, save, remove, find } from '../store.js';
import {
  money, esc, fmtDate, todayISO, num, round2, sum, currentMonthKey, shiftMonthKey, monthLabel, monthKey, addMonths, parseISO, toISO
} from '../utils.js';
import { gustosSpentInMonth, gustosCashInMonth, gustosMesesInMonth, gustoInst, instPaid, instDone, instDueDate, monthSummary } from '../calc.js';
import { openSheet, toast, confirmSheet, actionSheet, field, val, segmented, bindSegmented, ICONS, pickEmoji } from '../ui.js';
import { openCardForm } from './meses.js';

export const GUSTO_CATS = [
  ['salidas', 'Salidas', '🍻'],
  ['comida', 'Comida fuera', '🍔'],
  ['pareja', 'Citas y pareja', '❤️'],
  ['diversion', 'Diversión', '🎬'],
  ['lujos', 'Lujos', '💎'],
  ['ropa', 'Ropa y accesorios', '👟'],
  ['tecnologia', 'Tecnología', '🎧'],
  ['viajes', 'Viajes', '✈️'],
  ['regalos', 'Regalos', '🎁'],
  ['otros', 'Otros', '🛍️']
];
const catOf = (k) => GUSTO_CATS.find((c) => c[0] === k) || GUSTO_CATS[GUSTO_CATS.length - 1];
const MOODS = [['si', '😍 Sí'], ['masomenos', '😐 Más o menos'], ['no', '😬 No']];
const moodEmoji = (m) => ({ si: '😍', masomenos: '😐', no: '😬' }[m] || '');

let monthSel = currentMonthKey();
let catFilter = 'todos';

/** Precio completo de un gusto (aunque sea a meses) para contar "cuánto te gastaste" en el mes. */
const cardName = (i) => state.cards.find((c) => c.id === i.cardId)?.name || 'Tarjeta';
const gustosOfMonth = (key) => (state.gustos || []).filter((g) => monthKey(g.date) === key);

function gustoRow(g) {
  const c = catOf(g.cat);
  const inst = gustoInst(g);
  const sub = [c[1], g.with ? `con ${esc(g.with)}` : '', inst ? (inst.months > 1 ? `a ${inst.months} meses (${instPaid(inst)}/${inst.months})` : instDone(inst) ? `💳 ${esc(cardName(inst))} · pagado` : `💳 ${esc(cardName(inst))} · se paga ${fmtDate(inst.firstDate)}`) : ''].filter(Boolean).join(' · ');
  return `<div class="list-item tap" data-gusto="${g.id}">
    <div class="thumb">${esc(g.emoji || c[2])}</div>
    <div class="grow"><div class="title ellipsis">${esc(g.name || c[1])} ${moodEmoji(g.mood)}</div><div class="sub ellipsis">${sub}</div></div>
    <div class="trail right"><div class="bold num">${money(g.amount)}</div>${inst && inst.months > 1 ? `<div class="xs faint">${money(inst.monthly, true)}/mes</div>` : ''}</div>
  </div>`;
}

function renderList() {
  const key = monthSel;
  const all = state.gustos || [];
  if (!all.length) {
    return `<div class="empty">
      <div class="em">🎉</div>
      <h3>Tus gustos, bajo control</h3>
      <p>Anota lo que no estaba en el plan: salidas, comidas fuera, citas, lujos, regalos… Así sabes cuánto se va en gustos cada mes y si valió la pena.</p>
      <button class="btn" data-new style="background:var(--c-gust)">${ICONS.plus} Anotar un gusto</button>
    </div>`;
  }
  const items = gustosOfMonth(key).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.createdAt || '').localeCompare(a.createdAt || '')));
  const total = gustosSpentInMonth(key);
  const cash = gustosCashInMonth(key);
  const meses = gustosMesesInMonth(key);
  const prev = gustosSpentInMonth(shiftMonthKey(key, -1));
  // Lo que compraste este mes con tarjeta y pagas en meses siguientes
  const later = sum(items.map(gustoInst).filter(Boolean), (i) => { let t = 0; for (let k = 0; k < i.months; k++) if (monthKey(instDueDate(i, k)) > key) t += i.monthly; return t; });
  const budget = Number(state.plan.budgets?.gustos) || 0;
  const income = monthSummary(key).income;
  const ratio = budget ? total / budget : 0;
  const used = GUSTO_CATS.filter((c) => items.some((g) => g.cat === c[0]));
  const list = catFilter === 'todos' ? items : items.filter((g) => g.cat === catFilter);

  // Por categoría (precio completo de lo que compraste este mes)
  const byCat = GUSTO_CATS.map((c) => ({ c, v: sum(items.filter((g) => g.cat === c[0]), (g) => g.amount) })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const maxCat = Math.max(1, ...byCat.map((x) => x.v));
  // ¿Valió la pena?
  const rated = items.filter((g) => g.mood);
  const regret = sum(items.filter((g) => g.mood === 'no'), (g) => g.amount);
  // Gustos a meses que siguen activos
  const activeInst = state.installments.filter((i) => i.gustoId && !instDone(i));

  // Agrupar por día
  const days = new Map();
  for (const g of list) days.set(g.date, [...(days.get(g.date) || []), g]);

  return `
    <div class="month-nav">
      <button data-month="-1" aria-label="Mes anterior">${ICONS.left}</button>
      <div class="m">${monthLabel(key)}</div>
      <button data-month="1" aria-label="Mes siguiente">${ICONS.right}</button>
    </div>

    <div class="hero gust">
      <div class="label">Gustos del mes</div>
      <div class="big">${money(total)}</div>
      ${budget ? `<div class="progress thin light" style="margin-top:8px"><span style="width:${Math.min(100, ratio * 100)}%"></span></div>
        <div class="small" style="opacity:.92;margin-top:4px">${total > budget ? `Te pasaste por ${money(total - budget, true)} de tu presupuesto` : `Te quedan ${money(budget - total, true)} de ${money(budget, true)}`}</div>`
        : `<div class="small" style="opacity:.9;margin-top:2px">${income ? `${((total / income) * 100).toFixed(0)}% de tu ingreso · ` : ''}<a href="#/resumen" data-plan style="color:inherit;text-decoration:underline">Ponle presupuesto</a></div>`}
      <div class="split">
        <div><div class="l">De contado</div><div class="v">${money(cash, true)}</div></div>
        <div><div class="l">Con tarjeta</div><div class="v">${money(meses, true)}</div></div>
      </div>
    </div>
    ${later ? `<p class="small" style="margin:8px 4px 0">💳 Además, <b>${money(later, true)}</b> de gustos de este mes los pagas con tarjeta en los próximos meses.</p>` : ''}
    ${prev || total ? `<p class="small muted" style="margin:8px 4px 0">${prev ? (total > prev ? `▲ ${money(total - prev, true)} más que ${monthLabel(shiftMonthKey(key, -1)).split(' ')[0].toLowerCase()}` : total < prev ? `▼ ${money(prev - total, true)} menos que ${monthLabel(shiftMonthKey(key, -1)).split(' ')[0].toLowerCase()} 👏` : 'Igual que el mes pasado') : ''}</p>` : ''}

    ${items.length ? `<div class="chips" style="margin:12px 0">
      <button class="chip ${catFilter === 'todos' ? 'active' : ''}" data-cat="todos">Todos<span class="count">${items.length}</span></button>
      ${used.map((c) => `<button class="chip ${catFilter === c[0] ? 'active' : ''}" data-cat="${c[0]}">${c[2]} ${c[1]}</button>`).join('')}
    </div>` : ''}

    ${list.length ? [...days.entries()].map(([d, gs]) => `
      <div class="section-title" style="margin-top:14px">${d === todayISO() ? 'Hoy' : fmtDate(d)} <span class="muted num">${money(sum(gs, (g) => g.amount), true)}</span></div>
      <div class="list">${gs.map(gustoRow).join('')}</div>`).join('')
      : `<p class="muted center" style="padding:24px">${items.length ? 'Nada en esta categoría.' : 'Sin gustos este mes. 🙌'}</p>`}

    ${byCat.length > 1 ? `<div class="section-title">¿En qué se fue?</div>
      <div class="card">${byCat.map(({ c, v }) => `<div style="margin-bottom:10px"><div class="row between small"><span>${c[2]} ${c[1]}</span><span class="bold num">${money(v, true)}</span></div>
        <div class="progress thin" style="margin-top:4px"><span style="width:${(v / maxCat) * 100}%;background:var(--c-gust)"></span></div></div>`).join('')}</div>` : ''}

    ${rated.length >= 2 ? `<div class="card" style="margin-top:10px"><div class="row" style="gap:10px"><div style="font-size:26px">${regret ? '🤔' : '😍'}</div>
      <div class="small">${regret ? `Este mes <b>${money(regret, true)}</b> fueron en gustos que dijiste que <b>no valieron la pena</b>.` : 'Todos los gustos que calificaste este mes valieron la pena.'}</div></div></div>` : ''}

    ${activeInst.length ? `<div class="section-title">Por pagar con tarjeta</div>
      <div class="list">${activeInst.map((i) => `<a class="list-item tap" href="#/meses/${i.id}">
        <div class="thumb">${esc(i.emoji || '🎉')}</div>
        <div class="grow"><div class="title ellipsis">${esc(i.name)}</div><div class="sub">${i.months > 1 ? `${instPaid(i)} de ${i.months} pagos` : `💳 ${esc(cardName(i))} · se paga ${fmtDate(i.firstDate)}`}</div></div>
        <div class="trail right"><div class="bold num">${money(i.monthly, true)}</div><div class="xs faint">${i.months > 1 ? 'al mes' : 'un pago'}</div></div></a>`).join('')}</div>` : ''}
    <p class="faint xs center" style="margin-top:14px">Lo que pagas con tarjeta cuenta aquí en el mes en que lo pagas (a meses, cada mensualidad), no en Mensualidades, para no sumarlo dos veces.</p>`;
}

/** Fecha del primer pago: el próximo día de pago de la tarjeta después de la compra, o un mes después. */
function firstPayDate(date, card) {
  if (!card?.payDay) return addMonths(date, 1);
  const d = parseISO(date);
  let cand = new Date(d.getFullYear(), d.getMonth(), Math.min(card.payDay, 28));
  if (cand <= d) cand = new Date(d.getFullYear(), d.getMonth() + 1, Math.min(card.payDay, 28));
  return toISO(cand);
}

export function openGustoForm(existing) {
  const g = existing ? structuredClone(existing) : { date: todayISO(), cat: 'salidas', pay: 'contado', months: 6 };
  const inst = existing ? gustoInst(existing) : null;
  if (inst) { g.months = inst.months; g.cardId = inst.cardId; }
  let emoji = g.emoji || null;
  const withs = [...new Set((state.gustos || []).map((x) => (x.with || '').trim()).filter(Boolean))];
  const cardOptions = () => `${state.cards.map((c) => `<option value="${c.id}" ${c.id === g.cardId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="__new">＋ Nueva tarjeta…</option>`;
  openSheet({
    title: existing ? 'Editar gusto' : 'Nuevo gusto',
    body: `
      <div class="amount-in"><span>$</span><input name="amount" inputmode="decimal" placeholder="0" value="${g.amount ?? ''}" autocomplete="off"></div>
      <div class="form-group">
        ${field('¿Qué fue?', `<input name="name" placeholder="Ej. Cena con mi novia" value="${esc(g.name || '')}" autocomplete="off">`)}
        ${field('Ícono', `<button type="button" class="emoji-pick" data-emoji>${esc(emoji || catOf(g.cat)[2])}</button>`)}
      </div>
      <div class="form-label">Categoría</div>
      <div class="gcat-grid">${GUSTO_CATS.map((c) => `<button type="button" data-gcat="${c[0]}" class="${c[0] === g.cat ? 'active' : ''}"><span>${c[2]}</span>${c[1]}</button>`).join('')}</div>
      <div class="form-group" style="margin-top:12px">
        ${field('Fecha', `<input type="date" name="date" value="${esc(g.date)}">`)}
        ${field('¿Con quién?', `<input name="with" list="gwith" placeholder="Opcional" value="${esc(g.with || '')}" autocomplete="off"><datalist id="gwith">${withs.map((w) => `<option value="${esc(w)}">`).join('')}</datalist>`)}
      </div>
      <div class="form-label">¿Cómo lo pagaste?</div>
      <div class="form-group"><div class="field">${segmented('pay', [['contado', 'Contado'], ['tarjeta', 'Tarjeta 1 mes'], ['meses', 'A meses']], g.pay || 'contado')}</div></div>
      <div class="form-hint" data-payhint style="margin-top:-4px"></div>
      <div data-meses ${g.pay === 'meses' || g.pay === 'tarjeta' ? '' : 'hidden'}>
        <div class="form-group">
          ${field('Tarjeta de crédito', `<select name="cardId">${cardOptions()}</select>`)}
          <div data-msi style="display:${g.pay === 'meses' ? 'contents' : 'none'}">
          ${field('Meses sin intereses', `<input name="months" inputmode="numeric" value="${g.months || 6}">`)}
          <div class="field"><div class="chips" data-months>${[3, 6, 9, 12, 18, 24].map((m) => `<button type="button" class="chip ${m === Number(g.months) ? 'active' : ''}" data-m="${m}">${m}</button>`).join('')}</div></div>
          <div class="field"><span class="muted small" data-monthly style="padding:10px 0"></span></div>
          </div>
          <div class="field" data-paydate-row><label>Se paga el</label><span class="muted" data-paydate></span></div>
        </div>
      </div>
      <div class="form-label">¿Valió la pena? <span class="faint">(opcional, puedes decidirlo después)</span></div>
      <div class="form-group"><div class="field">${segmented('mood', MOODS, g.mood || '')}</div></div>
      <div class="form-group"><div class="field stacked"><label>Nota</label><textarea name="note" rows="2" placeholder="Opcional">${esc(g.note || '')}</textarea></div></div>`,
    onMount(sheet) {
      const $ = (n) => sheet.querySelector(`[name="${n}"]`);
      if (!existing) setTimeout(() => $('amount').focus(), 350);
      sheet.querySelectorAll('[data-gcat]').forEach((b) => b.addEventListener('click', () => {
        g.cat = b.dataset.gcat;
        sheet.querySelectorAll('[data-gcat]').forEach((x) => x.classList.toggle('active', x === b));
        if (!emoji) sheet.querySelector('[data-emoji]').textContent = catOf(g.cat)[2];
      }));
      sheet.querySelector('[data-emoji]').addEventListener('click', async () => {
        const e = await pickEmoji(emoji || catOf(g.cat)[2]);
        if (e) { emoji = e; sheet.querySelector('[data-emoji]').textContent = e; }
      });
      const monthlyText = () => {
        const a = num($('amount').value), m = Math.round(num($('months').value));
        sheet.querySelector('[data-monthly]').innerHTML = a && m ? `Mensualidad: <b>${money(a / m)}</b> × ${m}` : 'Escribe el monto y los meses.';
        sheet.querySelectorAll('[data-m]').forEach((b) => b.classList.toggle('active', b.dataset.m === String(m)));
      };
      const payUI = (v) => {
        sheet.querySelector('[data-meses]').hidden = v === 'contado';
        sheet.querySelector('[data-msi]').style.display = v === 'meses' ? 'contents' : 'none';
        const card = state.cards.find((c) => c.id === $('cardId').value);
        sheet.querySelector('[data-paydate]').textContent = fmtDate(firstPayDate($('date').value || todayISO(), card)) + (card?.payDay ? '' : ' (aprox.)');
        sheet.querySelector('[data-paydate-row] label').textContent = v === 'meses' ? 'Primer pago' : 'Se paga el';
        sheet.querySelector('[data-payhint]').textContent = v === 'contado' ? 'Efectivo, débito o transferencia: sale de tu dinero hoy.'
          : v === 'tarjeta' ? 'Con tu tarjeta de crédito en una sola exhibición: cuenta en el mes en que pagas la tarjeta y se suma al pago de esa tarjeta.'
          : 'Se agrega también en Tarjetas para avisarte de cada pago. Si tiene intereses, ajústalo allá.';
      };
      sheet._pay = bindSegmented(sheet, 'pay', (v) => {
        payUI(v);
        if (v !== 'contado' && !state.cards.length) openCardForm(null, (card) => { g.cardId = card.id; $('cardId').innerHTML = cardOptions(); });
      });
      sheet._mood = bindSegmented(sheet, 'mood');
      sheet.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { $('months').value = b.dataset.m; monthlyText(); }));
      ['amount', 'months'].forEach((n) => $(n).addEventListener('input', monthlyText));
      $('cardId').addEventListener('change', () => {
        if ($('cardId').value !== '__new') return;
        $('cardId').value = g.cardId || state.cards[0]?.id || '';
        openCardForm(null, (card) => { g.cardId = card.id; $('cardId').innerHTML = cardOptions(); payUI(sheet._pay()); });
      });
      $('cardId').addEventListener('change', () => payUI(sheet._pay()));
      $('date').addEventListener('change', () => payUI(sheet._pay()));
      monthlyText();
      payUI(g.pay || 'contado');
    },
    async onSave(sheet) {
      const amount = round2(num(val(sheet, 'amount')));
      if (!(amount > 0)) { toast('Escribe cuánto gastaste'); return false; }
      const pay = sheet._pay() || 'contado';
      const months = pay === 'tarjeta' ? 1 : Math.round(num(val(sheet, 'months')));
      const cardId = val(sheet, 'cardId');
      if (pay === 'meses' && (!months || months < 2)) { toast('Indica a cuántos meses'); return false; }
      if (pay !== 'contado' && (!cardId || cardId === '__new')) { toast('Elige la tarjeta'); return false; }
      const date = val(sheet, 'date') || todayISO();
      const name = val(sheet, 'name') || catOf(g.cat)[1];
      const obj = {
        ...g, amount, name, date, pay, emoji: emoji || null,
        with: val(sheet, 'with'), mood: sheet._mood() || '', note: val(sheet, 'note')
      };
      delete obj.months; delete obj.cardId;
      if (!obj.id) obj.id = 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      let payDate = '';
      // Compra con tarjeta ligada (a meses o a un solo pago)
      if (pay === 'meses' || pay === 'tarjeta') {
        const prevInst = obj.instId ? find('installments', obj.instId) : null;
        const card = state.cards.find((c) => c.id === cardId);
        const ins = {
          ...(prevInst || { payments: [], initialPaid: 0, iva: true, type: 'msi' }),
          name, emoji: emoji || catOf(g.cat)[2], cardId, price: amount, months,
          monthly: round2(amount / months), gustoId: obj.id,
          firstDate: prevInst && prevInst.cardId === cardId && monthKey(prevInst.firstDate) >= monthKey(date) ? prevInst.firstDate : firstPayDate(date, card),
          notes: prevInst?.notes || (pay === 'tarjeta' ? 'Gusto · tarjeta a 1 mes' : 'Gusto')
        };
        if (prevInst?.type === 'interes') { ins.type = 'interes'; ins.monthly = prevInst.monthly; }
        await save('installments', ins);
        obj.instId = ins.id;
        payDate = ins.firstDate;
      } else if (obj.instId) {
        const prevInst = find('installments', obj.instId);
        if (prevInst) await remove('installments', prevInst.id);
        obj.instId = null;
      }
      await save('gustos', obj);
      toast(existing ? 'Cambios guardados' : pay === 'meses' ? `Anotado · ${money(amount / months)} al mes en ${months} meses` : pay === 'tarjeta' ? `Anotado · se paga con la tarjeta el ${fmtDate(payDate)}` : `Anotado: ${money(amount)}`);
      if (monthKey(date) !== monthSel) monthSel = monthKey(date);
    }
  });
}

async function openGustoActions(g) {
  const inst = gustoInst(g);
  const r = await actionSheet(`${g.name} · ${money(g.amount)}`, [
    { label: 'Editar', value: 'edit' },
    ...(inst ? [{ label: 'Ver pagos en Tarjetas', value: 'inst' }] : []),
    { label: 'Eliminar', value: 'del', destructive: true }
  ]);
  if (r === 'edit') openGustoForm(g);
  if (r === 'inst') location.hash = `#/meses/${inst.id}`;
  if (r === 'del' && await confirmSheet({ title: `¿Eliminar "${g.name}"?`, message: inst ? 'También se borrará su compra a meses y sus pagos registrados.' : 'Se quitará de tus gastos del mes.' })) {
    if (inst) await remove('installments', inst.id);
    await remove('gustos', g.id);
    toast('Gusto eliminado');
  }
}

export function render() {
  return {
    title: 'Gustos',
    html: renderList(),
    fab: () => openGustoForm(),
    mount(root) {
      root.querySelector('[data-new]')?.addEventListener('click', () => openGustoForm());
      root.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
        monthSel = shiftMonthKey(monthSel, Number(b.dataset.month)); catFilter = 'todos';
        window.dispatchEvent(new Event('rerender'));
      }));
      root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { catFilter = b.dataset.cat; window.dispatchEvent(new Event('rerender')); }));
      root.querySelectorAll('[data-gusto]').forEach((el) => el.addEventListener('click', () => openGustoActions(find('gustos', el.dataset.gusto))));
      root.querySelector('[data-plan]')?.addEventListener('click', async (e) => {
        e.preventDefault();
        const { openPlanForm } = await import('./resumen.js');
        openPlanForm();
      });
    }
  };
}
