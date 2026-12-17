// Resumen: plan del mes, salud financiera, presupuesto, próximos pagos y estadísticas.
import { state, savePlan, loadDemo } from '../store.js';
import {
  money, esc, fmtDate, relDays, num, uid, currentMonthKey, shiftMonthKey, monthLabel, monthShort, sum, round2, todayISO, parseISO
} from '../utils.js';
import {
  monthSummary, health, history, upcoming, incomeTotal, productStats, productNeedsBuy, serviceStats, cardsMonthly, gustosSpentInMonth, gustosMesesInMonth
} from '../calc.js';
import { openSheet, toast, thumb, field, val, ICONS, CHEV } from '../ui.js';
import { ring, stackedBars, donut } from '../charts.js';
import { CATEGORIES } from './productos.js';
import { cardArt } from '../cards.js';

let monthKeySel = currentMonthKey();

const APARTADOS = [
  { key: 'productos', name: 'Productos', ic: '🛒', color: 'var(--c-prod)', href: '#/productos' },
  { key: 'servicios', name: 'Servicios', ic: '⚡', color: 'var(--c-serv)', href: '#/servicios' },
  { key: 'tarjetas', name: 'Mensualidades (tarjetas)', ic: '💳', color: 'var(--c-card)', href: '#/meses' },
  { key: 'gustos', name: 'Gustos', ic: '🎉', color: 'var(--c-gust)', href: '#/gustos' },
  { key: 'ahorro', name: 'Ahorro / metas', ic: '🐷', color: 'var(--c-save)', href: '#/metas' }
];

function isEmpty() {
  return !state.installments.length && !(state.gustos || []).length && !state.products.length && !state.services.length && !state.goals.length && !incomeTotal();
}

function welcome() {
  return `<div class="card" style="text-align:center;padding:26px 18px">
    <div style="font-size:52px">👋</div>
    <h3 style="margin:8px 0 6px;font-size:21px">¡Bienvenido a tu app de finanzas!</h3>
    <p class="muted" style="margin:0 0 16px">Empieza por registrar tu ingreso y tu presupuesto. Después agrega tus compras a meses, productos, servicios y metas.</p>
    <button class="btn block" data-plan>💼 Configurar mi plan</button>
    <button class="btn block secondary" style="margin-top:10px" data-demo>Ver con datos de ejemplo</button>
    <p class="faint xs" style="margin:12px 0 0">Los datos de ejemplo se pueden borrar después en Ajustes.</p>
  </div>
  <div class="section-title">¿Qué puedes hacer?</div>
  <div class="list">
    ${[['💳', 'Tarjetas', 'Cuánto pagar de cada tarjeta y tus compras a meses', '#/meses'],
      ['🛒', 'Productos', 'Despensa, higiene, insumos: precios, existencia y frecuencia', '#/productos'],
      ['⚡', 'Servicios', 'Gas, luz, agua… cuándo toca y cuánto costó', '#/servicios'],
      ['🎉', 'Gustos', 'Salidas, comidas fuera, citas y lujos que no estaban en el plan', '#/gustos'],
      ['🎯', 'Metas', 'Lo que quieres comprar y cuánto llevas ahorrado', '#/metas']]
      .map(([e, t, d, h]) => `<a class="list-item tap" href="${h}" style="color:inherit"><div class="thumb">${e}</div><div class="grow"><div class="title">${t}</div><div class="sub">${d}</div></div>${CHEV}</a>`).join('')}
  </div>`;
}

function budgetRows(m) {
  const b = state.plan.budgets || {};
  const isCurrent = m.key === currentMonthKey();
  const now = new Date();
  const pace = isCurrent ? now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() : null;
  return APARTADOS.map((a) => {
    const spent = m[a.key];
    const budget = Number(b[a.key]) || 0;
    const ratio = budget ? spent / budget : 0;
    const over = budget && spent > budget;
    const cls = a.key === 'ahorro' ? 'orange' : over ? 'red' : ratio > 0.85 ? 'orange' : '';
    const style = !over && a.key !== 'ahorro' && ratio <= 0.85 ? `style="width:${Math.min(100, ratio * 100)}%;background:${a.color}"` : `style="width:${Math.min(100, ratio * 100)}%"`;
    const label = a.key === 'ahorro'
      ? (budget ? `${money(spent, true)} de ${money(budget, true)}` : money(spent, true))
      : (budget ? `${money(spent, true)} de ${money(budget, true)}` : `${money(spent, true)} · sin presupuesto`);
    return `<a class="budget-row" href="${a.href}" style="display:block;color:inherit">
      <div class="head"><span class="n"><span>${a.ic}</span>${a.name}</span><span class="a">${label}</span></div>
      <div class="progress ${cls}">${budget ? `<span ${style}></span>` : ''}${pace && budget && a.key !== 'tarjetas' && a.key !== 'ahorro' ? `<i class="marker" style="left:${pace * 100}%"></i>` : ''}</div>
      ${budget ? `<div class="progress-label"><span>${over ? `<span class="neg">Excedido por ${money(spent - budget, true)}</span>` : `Quedan ${money(budget - spent, true)}`}</span><span>${Math.round(ratio * 100)}%</span></div>` : ''}
    </a>`;
  }).join('');
}

function render() {
  if (isEmpty()) return { title: 'Resumen', html: welcome() };

  const key = monthKeySel;
  const isCurrent = key === currentMonthKey();
  const m = monthSummary(key);
  const h = health(key);
  const hist = history(6, key > currentMonthKey() ? key : (key < shiftMonthKey(currentMonthKey(), -5) ? key : currentMonthKey()));
  const up = upcoming(30);
  const toBuy = state.products.filter((p) => productNeedsBuy(p));

  // Distribución del mes
  const dist = [
    { name: 'Productos', value: m.productos, color: 'var(--c-prod)' },
    { name: 'Servicios', value: m.servicios, color: 'var(--c-serv)' },
    { name: 'Mensualidades', value: m.tarjetas, color: 'var(--c-card)' },
    { name: 'Gustos', value: m.gustos, color: 'var(--c-gust)' },
    { name: 'Ahorro', value: m.ahorro, color: 'var(--c-save)' }
  ];
  if (m.income && m.available > 0) dist.push({ name: 'Libre', value: m.available, color: 'var(--fill-strong)' });
  const distTotal = sum(dist, (x) => x.value);

  // Gasto en productos por categoría del mes
  const byCat = CATEGORIES.map(([k, n, e]) => ({
    n: `${e} ${n}`,
    v: sum(state.products.filter((p) => p.category === k), (p) => sum((p.purchases || []).filter((x) => x.date.slice(0, 7) === key), (x) => (Number(x.qty) || 1) * (Number(x.price) || 0)))
  })).filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
  const maxCat = Math.max(1, ...byCat.map((x) => x.v));

  const html = `
    <div class="month-nav">
      <button data-month="-1" aria-label="Mes anterior">${ICONS.left}</button>
      <div class="m">${monthLabel(key)}${isCurrent ? '' : ''}</div>
      <button data-month="1" aria-label="Mes siguiente">${ICONS.right}</button>
    </div>

    <div class="hero">
      <div class="label">${m.income ? 'Disponible del mes' : 'Gastos del mes'}</div>
      <div class="big">${money(m.income ? m.available : m.spent)}</div>
      <div class="split">
        <div><div class="l">Ingresos</div><div class="v">${m.income ? money(m.income, true) : '<span style="opacity:.8">Sin registrar</span>'}</div></div>
        <div><div class="l">Gastos + ahorro</div><div class="v">${money(m.spent + m.ahorro, true)}</div></div>
      </div>
    </div>

    ${!m.income ? `<div class="alert blue" style="margin-top:12px"><div class="ic">💼</div><div class="grow small"><b>Registra tu sueldo</b><br>Así calculo cuánto te queda libre y tu salud financiera.</div><button class="btn small" data-plan>Agregar</button></div>` : ''}

    <div class="section-title">Salud financiera</div>
    <div class="card">
      <div class="health">
        <div class="ring">${ring((h.score ?? 0) / 100, { color: h.color })}<div class="lbl"><div><b style="color:${h.color}">${h.score ?? '—'}</b><span>${h.label}</span></div></div></div>
        <div class="grow small muted">${h.score == null ? 'Agrega tu ingreso para calcular tu puntaje.' : h.score >= 80 ? 'Tus finanzas están en excelente forma. ¡Sigue así!' : h.score >= 65 ? 'Vas bien. Revisa los puntos en naranja para mejorar.' : h.score >= 45 ? 'Hay áreas de oportunidad. Atiende los puntos en rojo.' : 'Atención: tus gastos y deudas están presionando tu ingreso.'}</div>
      </div>
      <div style="margin-top:8px">${h.factors.map((f) => `<div class="factor"><div class="ic" style="background:var(--${f.tone === 'green' ? 'accent' : f.tone}-soft)">${f.ic}</div><div class="grow"><div class="t">${esc(f.t)}</div><div class="d">${esc(f.d)}</div></div></div>`).join('')}</div>
    </div>

    <div class="section-title">Presupuesto <button class="link-btn" data-plan>Editar plan</button></div>
    <div class="card">${budgetRows(m)}
      ${m.income ? `<div class="kv" style="margin-top:12px;border-top:0.5px solid var(--sep)"><span class="k">Presupuesto asignado</span><span class="v">${money(sum(APARTADOS, (a) => Number(state.plan.budgets[a.key]) || 0), true)} de ${money(m.income, true)}</span></div>` : ''}
    </div>
    ${isCurrent ? '<p class="faint xs" style="margin:6px 4px 0">La línea vertical marca cuánto del mes ha transcurrido.</p>' : ''}

    ${isCurrent && up.length ? `<div class="section-title">Próximos 30 días</div>
    <div class="list">${up.slice(0, 8).map((u) => `
      <a class="list-item tap" href="${u.kind === 'card' ? '#/meses' : `#/${u.kind === 'inst' ? 'meses' : 'servicios'}/${u.id}`}" style="color:inherit">
        ${u.kind === 'card' ? `<div class="thumb card-thumb">${cardArt(u.obj)}</div>` : thumb(u.obj, '', u.kind === 'inst' ? '💳' : '⚡')}
        <div class="grow"><div class="title ellipsis">${esc(u.name)}</div><div class="sub"><span class="${u.d < 0 ? 'neg' : u.d <= (state.settings.alertDays ?? 5) ? 'warn' : ''}">${u.d < 0 ? 'Vencido ' : ''}${relDays(u.date)}</span> · ${fmtDate(u.date)} · ${u.kind === 'card' ? `${u.st.lines.length + u.st.charges.length} cargo${u.st.lines.length + u.st.charges.length === 1 ? "" : "s"}${u.st.extra ? ' + otros' : ''}` : u.kind === 'inst' ? 'mensualidad' : u.obj.auto ? '🔁 domiciliado' : 'estimado'}</div></div>
        <div class="trail bold num">${u.amount != null ? money(u.amount, true) : '—'}</div>
      </a>`).join('')}</div>` : ''}

    ${isCurrent && toBuy.length ? `<div class="section-title">Por comprar <a class="link-btn" href="#/productos" data-tobuy>Ver todo</a></div>
    <div class="chips">${toBuy.slice(0, 12).map((p) => `<a class="chip" href="#/productos/${p.id}">${esc(p.emoji || '🛒')} ${esc(p.name)}</a>`).join('')}</div>` : ''}

    <div class="section-title">Estadísticas</div>
    <div class="card">
      <div class="small muted" style="margin-bottom:8px">Gasto de los últimos 6 meses</div>
      ${stackedBars(hist.map((x) => ({ label: monthShort(Number(x.key.slice(5)) - 1), values: x })), [
        { key: 'productos', color: 'var(--c-prod)', name: 'Productos' },
        { key: 'servicios', color: 'var(--c-serv)', name: 'Servicios' },
        { key: 'tarjetas', color: 'var(--c-card)', name: 'Mensualidades' },
        { key: 'gustos', color: 'var(--c-gust)', name: 'Gustos' }
      ], { highlight: hist.findIndex((x) => x.key === key) })}
    </div>

    ${distTotal > 0 ? `<div class="card" style="margin-top:10px">
      <div class="small muted" style="margin-bottom:10px">¿A dónde se fue ${m.income ? 'tu ingreso' : 'tu dinero'}?</div>
      <div class="donut-wrap">
        ${donut(dist, { center: m.income ? `${Math.round(((m.spent + m.ahorro) / m.income) * 100)}%` : '' })}
        <div class="legend">${dist.filter((d) => d.value > 0).map((d) => `<span><span style="display:inline-flex;align-items:center;gap:6px"><i class="dot" style="background:${d.color}"></i>${d.name}</span><em>${money(d.value, true)}</em></span>`).join('')}</div>
      </div>
    </div>` : ''}

    ${byCat.length ? `<div class="card" style="margin-top:10px">
      <div class="small muted" style="margin-bottom:10px">Productos por categoría</div>
      ${byCat.map((c) => `<div style="margin-bottom:10px"><div class="row between small"><span>${c.n}</span><span class="bold num">${money(c.v, true)}</span></div>
        <div class="progress thin" style="margin-top:4px"><span style="width:${(c.v / maxCat) * 100}%"></span></div></div>`).join('')}
    </div>` : ''}
  `;
  return { title: 'Resumen', html };
}

/* ===================== Editar plan ===================== */
export function openPlanForm() {
  const plan = structuredClone(state.plan);
  if (!plan.income?.length) plan.income = [{ id: 'sueldo', name: 'Sueldo mensual', amount: 0 }];

  const incomeRow = (x) => `<div class="field" data-inc="${x.id}">
    <input data-iname value="${esc(x.name)}" placeholder="Concepto" style="text-align:left;flex:1.2">
    <input data-iamount inputmode="decimal" placeholder="$0.00" value="${x.amount || ''}" style="flex:1">
    ${x.id !== 'sueldo' ? '<button type="button" data-irm style="color:var(--red);font-size:20px;padding:0 0 0 6px">⊖</button>' : ''}
  </div>`;

  openSheet({
    title: 'Mi plan mensual',
    body: `
      <div class="form-label">Ingresos mensuales</div>
      <div class="form-group" data-incomes>${plan.income.map(incomeRow).join('')}</div>
      <button type="button" class="link-btn" data-iadd style="margin:-10px 14px 18px">＋ Agregar otro ingreso</button>

      <div class="form-label">Presupuesto por apartado (al mes)</div>
      <div class="form-group">
        ${APARTADOS.map((a) => `<div class="field"><label>${a.ic} ${a.name}</label><input data-b="${a.key}" inputmode="decimal" placeholder="$0.00" value="${plan.budgets[a.key] || ''}"><span class="xs muted" data-bp="${a.key}" style="width:38px;text-align:right"></span></div>`).join('')}
      </div>
      <div class="card" style="margin-bottom:14px"><div class="row between"><span class="muted">Sin asignar</span><span class="bold num" data-free></span></div></div>
      <button type="button" class="btn block secondary" data-suggest>✨ Sugerir con mis datos</button>
      <p class="faint xs center" style="margin-top:8px">Usa tu historial de productos y servicios, tus mensualidades actuales y un 20% de ahorro.</p>`,
    onMount(sheet) {
      const inc = sheet.querySelector('[data-incomes]');
      const totalIncome = () => sum([...sheet.querySelectorAll('[data-iamount]')], (i) => num(i.value));
      const update = () => {
        const ti = totalIncome();
        let assigned = 0;
        APARTADOS.forEach((a) => {
          const v = num(sheet.querySelector(`[data-b="${a.key}"]`).value);
          assigned += v;
          sheet.querySelector(`[data-bp="${a.key}"]`).textContent = ti && v ? `${Math.round((v / ti) * 100)}%` : '';
        });
        const free = ti - assigned;
        const el = sheet.querySelector('[data-free]');
        el.textContent = money(free);
        el.className = `bold num ${free < 0 ? 'neg' : 'pos'}`;
      };
      const bindRow = (row) => {
        row.querySelectorAll('input').forEach((i) => i.addEventListener('input', update));
        row.querySelector('[data-irm]')?.addEventListener('click', () => { row.remove(); update(); });
      };
      inc.querySelectorAll('[data-inc]').forEach(bindRow);
      sheet.querySelector('[data-iadd]').addEventListener('click', () => {
        const tmp = document.createElement('div');
        tmp.innerHTML = incomeRow({ id: uid(), name: '', amount: 0 });
        const row = tmp.firstElementChild;
        inc.append(row); bindRow(row); row.querySelector('[data-iname]').focus();
      });
      sheet.querySelectorAll('[data-b]').forEach((i) => i.addEventListener('input', update));
      sheet.querySelector('[data-suggest]').addEventListener('click', () => {
        const ti = totalIncome();
        const ck = currentMonthKey();
        const last3 = [1, 2, 3].map((k) => shiftMonthKey(ck, -k));
        const prodAvg = sum(last3, (k) => sum(state.products, (p) => sum((p.purchases || []).filter((x) => x.date.slice(0, 7) === k), (x) => (Number(x.qty) || 1) * (Number(x.price) || 0)))) / 3;
        const servAvg = sum(state.services, (s) => serviceStats(s).monthlyAvg || 0);
        const s = {
          productos: Math.ceil((prodAvg * 1.1) / 50) * 50,
          servicios: Math.ceil((servAvg * 1.05) / 50) * 50,
          tarjetas: Math.ceil(cardsMonthly(ck) - gustosMesesInMonth(ck)),
          gustos: Math.ceil((sum(last3, (k) => gustosSpentInMonth(k)) / 3) / 50) * 50,
          ahorro: Math.round((ti * 0.2) / 100) * 100
        };
        APARTADOS.forEach((a) => { sheet.querySelector(`[data-b="${a.key}"]`).value = s[a.key] || ''; });
        update();
        toast('Presupuesto sugerido');
      });
      update();
    },
    async onSave(sheet) {
      const income = [...sheet.querySelectorAll('[data-inc]')].map((row) => ({
        id: row.dataset.inc,
        name: row.querySelector('[data-iname]').value.trim() || 'Ingreso',
        amount: num(row.querySelector('[data-iamount]').value)
      }));
      const budgets = {};
      APARTADOS.forEach((a) => { budgets[a.key] = num(sheet.querySelector(`[data-b="${a.key}"]`).value); });
      await savePlan({ ...state.plan, income, budgets });
      toast('Plan guardado');
    }
  });
}

/* ===================== Vista ===================== */
function view() {
  const out = render();
  return {
    ...out,
    actions: `<button class="icon-btn filled" data-settings aria-label="Ajustes">${ICONS.gear}</button>`,
    mount(root) {
      root.querySelectorAll('[data-plan]').forEach((b) => b.addEventListener('click', openPlanForm));
      root.querySelector('[data-demo]')?.addEventListener('click', async () => { await loadDemo(); toast('Datos de ejemplo cargados'); });
      root.querySelectorAll('[data-month]').forEach((b) => b.addEventListener('click', () => {
        monthKeySel = shiftMonthKey(monthKeySel, Number(b.dataset.month));
        window.dispatchEvent(new Event('rerender'));
      }));
    },
    topMount(top) { top.querySelector('[data-settings]').addEventListener('click', () => { location.hash = '#/ajustes'; }); }
  };
}
export { view as render };
