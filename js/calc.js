// Cálculos derivados: mensualidades, frecuencias, estimaciones, presupuesto y salud financiera.
import { state } from './store.js';
import {
  addMonths, addDays, diffDays, todayISO, daysFromToday, monthKey, shiftMonthKey, currentMonthKey, round2, sum, clamp, toISO, parseISO
} from './utils.js';

/* =================== Compras a meses =================== */
/** Mensualidad: MSI = precio / meses. Con interés = amortización (tasa anual, opcional + IVA). */
export function calcMonthly(price, months, type, annualRate = 0, withIVA = true) {
  price = Number(price) || 0; months = Number(months) || 0;
  if (!price || !months) return 0;
  if (type !== 'interes' || !annualRate) return round2(price / months);
  const r = (annualRate / 100 / 12) * (withIVA ? 1.16 : 1);
  return round2((price * r) / (1 - Math.pow(1 + r, -months)));
}

export const instPaid = (i) => Math.min(i.months, (Number(i.initialPaid) || 0) + (i.payments?.length || 0));
export const instDone = (i) => instPaid(i) >= i.months;
export const instTotalToPay = (i) => round2(i.monthly * i.months);
export const instInterest = (i) => (i.type === 'interes' ? Math.max(0, round2(instTotalToPay(i) - i.price)) : 0);
export const instPaidAmount = (i) => round2(i.monthly * instPaid(i));
export const instRemaining = (i) => round2(i.monthly * (i.months - instPaid(i)));
export const instDueDate = (i, k) => addMonths(i.firstDate, k);
export const instNextDate = (i) => (instDone(i) ? null : instDueDate(i, instPaid(i)));
export const instEndDate = (i) => instDueDate(i, i.months - 1);
export const instProgress = (i) => (i.months ? instPaid(i) / i.months : 0);

/** Fecha en que realmente pagas la mensualidad: si la tarjeta tiene día límite, el siguiente día de pago. */
export function instPayDate(i, k = instPaid(i)) {
  if (k >= i.months) return null;
  const due = instDueDate(i, k);
  const card = state.cards.find((c) => c.id === i.cardId);
  return card?.payDay ? payOnOrAfter(card, due) : due;
}
/** 'done' | 'late' | 'soon' | 'ok' */
export function instStatus(i) {
  if (instDone(i)) return 'done';
  const d = daysFromToday(instPayDate(i));
  if (d < 0) return 'late';
  if (d <= (state.settings.alertDays ?? 5)) return 'soon';
  return 'ok';
}
/** Monto comprometido de mensualidades en un mes (AAAA-MM). */
export function instDueInMonth(i, key) {
  let total = 0;
  for (let k = 0; k < i.months; k++) {
    const mk = monthKey(instDueDate(i, k));
    if (mk === key) total += i.monthly;
    if (mk > key) break;
  }
  return total;
}
export const cardsMonthly = (key = currentMonthKey()) => round2(sum(state.installments, (i) => instDueInMonth(i, key)));

/* =================== Estado de cuenta de tarjetas =================== */
/** Fecha con ese día del mes (si el mes es más corto, el último día). Acepta meses fuera de rango. */
const dayIn = (y, m, d) => toISO(new Date(y, m, Math.min(d, new Date(y, m + 1, 0).getDate())));
function payOnOrAfter(card, iso) {
  const d = parseISO(iso);
  const p = dayIn(d.getFullYear(), d.getMonth(), card.payDay);
  return p >= iso ? p : dayIn(d.getFullYear(), d.getMonth() + 1, card.payDay);
}
/**
 * Lo que toca pagar de la tarjeta en su próxima fecha límite: mensualidades pendientes hasta esa fecha
 * (incluye vencidas y gustos a 1 pago) + "otros consumos" que escribes del estado de cuenta.
 * null si la tarjeta no tiene día de pago.
 */
/** Compras de contado hechas con la tarjeta: productos (por ticket) y pagos de servicios. */
export function cardCharges(cardId) {
  const out = [];
  for (const p of state.products) {
    for (const x of p.purchases || []) {
      if (x.cardId === cardId) out.push({ kind: 'prod', id: p.id, name: p.name, emoji: p.emoji || '🛒', date: x.date, store: x.store || '', amount: round2((Number(x.qty) || 1) * (Number(x.price) || 0)) });
    }
  }
  for (const sv of state.services) {
    for (const x of sv.payments || []) {
      if (x.cardId === cardId) out.push({ kind: 'serv', id: sv.id, name: sv.name, emoji: sv.emoji || '⚡', date: x.date, amount: round2(Number(x.amount) || 0) });
    }
  }
  return out.filter((c) => c.amount > 0).sort((a, b) => (a.date < b.date ? 1 : -1));
}
/** Une los productos de una misma compra (misma tienda y día) en un solo renglón. */
function groupCharges(list) {
  const m = new Map();
  for (const c of list) {
    const k = c.kind === 'prod' ? `prod|${c.date}|${c.store}` : `${c.kind}|${c.id}|${c.date}`;
    const g = m.get(k);
    if (g) { g.amount = round2(g.amount + c.amount); g.items.push(c.name); }
    else m.set(k, { ...c, items: [c.name] });
  }
  return [...m.values()];
}

export function cardStatement(card) {
  if (!card?.payDay) return null;
  const today = todayISO();
  let pay = payOnOrAfter(card, today);
  if (card.paid?.[pay]) pay = payOnOrAfter(card, addDays(pay, 1));
  const pd = parseISO(pay);
  // Corte antes del pago: corte 5 / pago 25 → mismo mes; corte 12 / pago 2 → mes anterior.
  const cut = card.cutDay ? dayIn(pd.getFullYear(), pd.getMonth() - (card.cutDay >= card.payDay ? 1 : 0), card.cutDay) : null;
  const lines = [];
  for (const i of state.installments) {
    if (i.cardId !== card.id || instDone(i)) continue;
    let n = 0;
    for (let k = instPaid(i); k < i.months && instDueDate(i, k) <= pay; k++) n++;
    if (n) lines.push({ inst: i, n, amount: round2(i.monthly * n), late: payOnOrAfter(card, instDueDate(i, instPaid(i))) < today });
  }
  lines.sort((a, b) => b.amount - a.amount);
  // Compras con la tarjeta dentro del periodo de este corte (del corte anterior a este). Sin día de corte: ~20 días antes del pago.
  const cutRef = cut || addDays(pay, -20);
  const cr = parseISO(cutRef);
  const prevCut = card.cutDay ? dayIn(cr.getFullYear(), cr.getMonth() - 1, card.cutDay) : addMonths(cutRef, -1);
  const all = cardCharges(card.id);
  const charges = groupCharges(all.filter((c) => c.date > prevCut && c.date <= cutRef));
  const nextCharges = round2(sum(all.filter((c) => c.date > cutRef), (c) => c.amount));
  const extra = Number(card.extras?.[pay]) || 0;
  const total = round2(sum(lines, (l) => l.amount) + sum(charges, (c) => c.amount) + extra);
  const d = daysFromToday(pay);
  const late = lines.some((l) => l.late);
  const status = !total ? 'empty' : late ? 'late' : d <= (state.settings.alertDays ?? 5) ? 'soon' : 'ok';
  return { card, pay, cut, cutPassed: cut ? cut <= today : null, lines, charges, nextCharges, extra, total, d, late, status };
}
/** Tarjeta con día de pago: sus mensualidades se avisan juntas en el estado de cuenta. */
export const cardHasPayDay = (cardId) => !!state.cards.find((c) => c.id === cardId)?.payDay;

/* =================== Gustos (gastos no planeados) =================== */
/** Compra con tarjeta (a meses o a 1 pago) ligada a un gusto (si todavía existe). */
export const gustoInst = (g) => ((g.pay === 'meses' || g.pay === 'tarjeta') && g.instId ? state.installments.find((i) => i.id === g.instId) || null : null);
/** Gustos pagados de contado en el mes (si su compra a meses se borró, cuenta como contado). */
export const gustosCashInMonth = (key) => round2(sum((state.gustos || []).filter((g) => monthKey(g.date) === key && !gustoInst(g)), (g) => g.amount));
/** Mensualidades de gustos comprados a meses que tocan en el mes. */
export const gustosMesesInMonth = (key) => round2(sum(state.installments.filter((i) => i.gustoId), (i) => instDueInMonth(i, key)));
export const gustosSpentInMonth = (key = currentMonthKey()) => round2(gustosCashInMonth(key) + gustosMesesInMonth(key));

/* =================== Historial / frecuencias =================== */
function avgInterval(dates) {
  const uniq = [...new Set(dates)].sort();
  if (uniq.length < 2) return null;
  const gaps = [];
  for (let k = 1; k < uniq.length; k++) gaps.push(diffDays(uniq[k - 1], uniq[k]));
  // Promedio de los últimos 6 intervalos (más fiel al hábito actual).
  const last = gaps.slice(-6);
  return sum(last) / last.length;
}

/* =================== Productos =================== */
export const sortedPurchases = (p) => [...(p.purchases || [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
export function productStats(p) {
  const ps = sortedPurchases(p);
  const last = ps[ps.length - 1] || null;
  const prev = ps[ps.length - 2] || null;
  const prices = ps.map((x) => Number(x.price) || 0).filter((x) => x > 0);
  const freq = avgInterval(ps.map((x) => x.date));
  const next = last && freq ? addDays(last.date, freq) : null;
  const change = last && prev && prev.price ? ((last.price - prev.price) / prev.price) * 100 : null;
  return {
    purchases: ps,
    count: ps.length,
    last,
    lastPrice: last ? Number(last.price) : null,
    avgPrice: prices.length ? sum(prices) / prices.length : null,
    minPrice: prices.length ? Math.min(...prices) : null,
    maxPrice: prices.length ? Math.max(...prices) : null,
    change,
    freq,
    next,
    totalSpent: sum(ps, (x) => (Number(x.qty) || 1) * (Number(x.price) || 0)),
    totalQty: sum(ps, (x) => Number(x.qty) || 0)
  };
}
export function productNeedsBuy(p, st = productStats(p)) {
  const low = Number(p.minStock) > 0 ? Number(p.stock) <= Number(p.minStock) : Number(p.stock) <= 0 && st.count > 0;
  const due = st.next ? daysFromToday(st.next) <= 2 : false;
  return low || due;
}
export const productsSpentInMonth = (key) =>
  round2(sum(state.products, (p) => sum((p.purchases || []).filter((x) => monthKey(x.date) === key), (x) => (Number(x.qty) || 1) * (Number(x.price) || 0))));

/* =================== Servicios =================== */
export function serviceStats(s) {
  const ps = [...(s.payments || [])].sort((a, b) => (a.date < b.date ? -1 : 1));
  const last = ps[ps.length - 1] || null;
  const prev = ps[ps.length - 2] || null;
  const learned = avgInterval(ps.map((x) => x.date));
  const freq = learned || Number(s.freqDays) || null;
  const next = last && freq ? addDays(last.date, freq) : null;
  const elapsed = last ? diffDays(last.date, todayISO()) : null;
  const amounts = ps.map((x) => Number(x.amount) || 0);
  return {
    payments: ps,
    count: ps.length,
    last,
    lastAmount: last ? Number(last.amount) : null,
    avgAmount: amounts.length ? sum(amounts) / amounts.length : null,
    change: last && prev && prev.amount ? ((last.amount - prev.amount) / prev.amount) * 100 : null,
    freq,
    learned: !!learned,
    next,
    daysLeft: next ? daysFromToday(next) : null,
    cycle: last && freq ? clamp(elapsed / freq, 0, 1.2) : 0,
    totalSpent: sum(amounts),
    monthlyAvg: freq ? (sum(amounts) / amounts.length) * (30.4 / freq) : null
  };
}
export const servicesSpentInMonth = (key) =>
  round2(sum(state.services, (s) => sum((s.payments || []).filter((x) => monthKey(x.date) === key), (x) => x.amount)));

/* =================== Metas =================== */
export function goalStats(g) {
  const saved = round2(sum(g.contributions || [], (c) => c.amount));
  const remaining = Math.max(0, round2(g.price - saved));
  const months = g.targetDate ? Math.max(1, Math.ceil(diffDays(todayISO(), g.targetDate) / 30.4)) : null;
  return {
    saved, remaining,
    progress: g.price ? clamp(saved / g.price, 0, 1) : 0,
    months,
    perMonth: months && remaining ? round2(remaining / months) : 0,
    overdue: g.targetDate ? daysFromToday(g.targetDate) < 0 && remaining > 0 : false
  };
}
export const savingsInMonth = (key) =>
  round2(sum(state.goals, (g) => sum((g.contributions || []).filter((c) => monthKey(c.date) === key && c.amount > 0), (c) => c.amount)));

/* =================== Plan / resumen mensual =================== */
export const incomeTotal = () => round2(sum(state.plan.income || [], (x) => x.amount));

export function monthSummary(key = currentMonthKey()) {
  const productos = productsSpentInMonth(key);
  const servicios = servicesSpentInMonth(key);
  const deuda = cardsMonthly(key);                 // todas las mensualidades (para medir endeudamiento)
  const gustosMeses = gustosMesesInMonth(key);
  const tarjetas = round2(deuda - gustosMeses);     // las de gustos se cuentan en Gustos
  const gustos = round2(gustosCashInMonth(key) + gustosMeses);
  const ahorro = savingsInMonth(key);
  const income = incomeTotal();
  const spent = round2(productos + servicios + tarjetas + gustos);
  return { key, income, productos, servicios, tarjetas, gustos, deuda, ahorro, spent, available: round2(income - spent - ahorro) };
}

export function history(months = 6, endKey = currentMonthKey()) {
  const out = [];
  for (let k = months - 1; k >= 0; k--) {
    const key = shiftMonthKey(endKey, -k);
    const gm = gustosMesesInMonth(key);
    out.push({ key, productos: productsSpentInMonth(key), servicios: servicesSpentInMonth(key), tarjetas: round2(cardsMonthly(key) - gm), gustos: round2(gustosCashInMonth(key) + gm), ahorro: savingsInMonth(key) });
  }
  return out;
}

/** Puntaje de salud financiera 0-100 con factores explicados. */
export function health(key = currentMonthKey()) {
  const m = monthSummary(key);
  const income = m.income;
  const factors = [];
  if (!income) {
    return { score: null, label: 'Sin datos', color: 'var(--text-3)', factors: [{ ic: '💼', tone: 'blue', t: 'Agrega tu sueldo', d: 'Con tu ingreso mensual calculo tu salud financiera.' }] };
  }
  let score = 0;

  // 1) Endeudamiento con tarjetas (30 pts)
  const debtRatio = m.deuda / income;
  const dPts = debtRatio <= 0.15 ? 30 : debtRatio <= 0.25 ? 24 : debtRatio <= 0.35 ? 15 : debtRatio <= 0.45 ? 7 : 0;
  score += dPts;
  factors.push({ ic: '💳', tone: dPts >= 24 ? 'green' : dPts >= 15 ? 'orange' : 'red', t: `Mensualidades: ${(debtRatio * 100).toFixed(0)}% de tu ingreso`, d: dPts >= 24 ? 'Nivel sano (ideal menos de 25%).' : dPts >= 15 ? 'Cuidado: evita nuevas compras a meses.' : 'Endeudamiento alto, prioriza liquidar.' });

  // 2) Tasa de ahorro (25 pts)
  const saveRate = (income - m.spent) / income;
  const sPts = saveRate >= 0.2 ? 25 : saveRate >= 0.1 ? 18 : saveRate >= 0.05 ? 10 : saveRate > 0 ? 5 : 0;
  score += sPts;
  factors.push({ ic: '🐷', tone: sPts >= 18 ? 'green' : sPts >= 10 ? 'orange' : 'red', t: `Te queda ${(saveRate * 100).toFixed(0)}% después de gastos`, d: sPts >= 18 ? 'Excelente margen para ahorrar.' : 'Meta: conservar al menos 20% de tu ingreso.' });

  // 3) Apego al presupuesto (20 pts)
  const b = state.plan.budgets || {};
  const cats = ['productos', 'servicios', 'tarjetas', 'gustos'].filter((c) => Number(b[c]) > 0);
  if (cats.length) {
    const over = cats.filter((c) => m[c] > b[c] * 1.0001);
    const bPts = Math.round(20 * (1 - over.length / cats.length));
    score += bPts;
    factors.push({ ic: '🎯', tone: over.length === 0 ? 'green' : over.length === 1 ? 'orange' : 'red', t: over.length ? `Excedido en ${over.length} apartado${over.length > 1 ? 's' : ''}` : 'Dentro del presupuesto', d: over.length ? 'Revisa: ' + over.join(', ') + '.' : 'Vas bien con tus apartados este mes.' });
  } else {
    score += 10;
    factors.push({ ic: '🎯', tone: 'blue', t: 'Define tu presupuesto', d: 'Asigna montos a cada apartado en "Editar plan".' });
  }

  // 4) Compras con interés (15 pts)
  const active = state.installments.filter((i) => !instDone(i));
  const withInt = active.filter((i) => i.type === 'interes');
  const intLeft = sum(withInt, (i) => instInterest(i) * (1 - instProgress(i)));
  const iPts = withInt.length === 0 ? 15 : withInt.length === 1 ? 8 : 3;
  score += iPts;
  factors.push({ ic: '📈', tone: iPts === 15 ? 'green' : iPts >= 8 ? 'orange' : 'red', t: withInt.length ? `${withInt.length} compra${withInt.length > 1 ? 's' : ''} con intereses` : 'Sin compras con intereses', d: withInt.length ? `≈ ${Math.round(intLeft).toLocaleString('es-MX')} MXN de intereses por pagar. Adelantar pagos ahorra dinero.` : 'Bien: solo MSI o contado.' });

  // 5) Pagos al corriente (10 pts)
  const late = active.filter((i) => instStatus(i) === 'late');
  const lPts = late.length === 0 ? 10 : 0;
  score += lPts;
  factors.push({ ic: late.length ? '⚠️' : '✅', tone: late.length ? 'red' : 'green', t: late.length ? `${late.length} pago${late.length > 1 ? 's' : ''} vencido${late.length > 1 ? 's' : ''}` : 'Pagos al corriente', d: late.length ? 'Regístralos si ya pagaste o págalos para evitar recargos.' : 'No tienes mensualidades atrasadas.' });

  score = clamp(Math.round(score), 0, 100);
  const label = score >= 80 ? 'Excelente' : score >= 65 ? 'Buena' : score >= 45 ? 'Regular' : 'En riesgo';
  const color = score >= 80 ? 'var(--accent)' : score >= 65 ? '#34c759' : score >= 45 ? 'var(--orange)' : 'var(--red)';
  return { score, label, color, factors };
}

/** Próximos eventos (pagos, servicios, compras) en los siguientes `days` días, incluye vencidos. */
export function upcoming(days = 30) {
  const out = [];
  for (const c of state.cards) {
    const st = cardStatement(c);
    if (st && st.total > 0 && (st.d <= days || st.late)) out.push({ kind: 'card', id: c.id, name: `Pagar tarjeta ${c.name}`, date: st.pay, d: st.late ? -1 : st.d, amount: st.total, obj: c, st });
  }
  for (const i of state.installments) {
    if (instDone(i) || cardHasPayDay(i.cardId)) continue;
    const date = instNextDate(i);
    const d = daysFromToday(date);
    if (d <= days) out.push({ kind: 'inst', id: i.id, name: i.name, date, d, amount: i.monthly, obj: i });
  }
  for (const s of state.services) {
    const st = serviceStats(s);
    if (st.next && st.daysLeft <= days) out.push({ kind: 'serv', id: s.id, name: s.name, date: st.next, d: st.daysLeft, amount: st.lastAmount, obj: s });
  }
  return out.sort((a, b) => a.d - b.d);
}

export const alertCount = () => state.installments.filter((i) => !cardHasPayDay(i.cardId) && ['late', 'soon'].includes(instStatus(i))).length
  + state.cards.filter((c) => ['late', 'soon'].includes(cardStatement(c)?.status)).length;
