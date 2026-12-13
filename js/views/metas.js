// Metas: cosas que quiero comprar y para las que estoy ahorrando.
import { state, save, remove, find, deleteImage } from '../store.js';
import { money, esc, fmtDate, relDays, todayISO, uid, num, sum, pct } from '../utils.js';
import { goalStats } from '../calc.js';
import {
  openSheet, toast, confirmSheet, actionSheet, thumb, photoPickerHTML, bindPhotoPicker, field, segmented, bindSegmented, val, ICONS
} from '../ui.js';

const PRIOS = [['alta', 'Alta', 'red'], ['media', 'Media', 'orange'], ['baja', 'Baja', 'blue']];
const prioBadge = (p) => { const x = PRIOS.find((y) => y[0] === p) || PRIOS[1]; return `<span class="badge ${x[2]}">Prioridad ${x[1].toLowerCase()}</span>`; };
const prioOrder = { alta: 0, media: 1, baja: 2 };

let tab = 'active';

function goalCard(g) {
  const st = goalStats(g);
  const done = g.status === 'done';
  return `<div class="card tap" data-open="${g.id}">
    <div class="inst-card">
      ${thumb(g, '', '🎯')}
      <div class="info">
        <div class="top"><div class="name">${esc(g.name)}</div><div class="amount num">${money(g.price, true)}</div></div>
        <div class="meta">${done ? '<span class="badge green">✓ Comprado</span>' : prioBadge(g.priority)}${g.targetDate && !done ? `<span>Para ${fmtDate(g.targetDate)}</span>` : ''}</div>
        <div class="progress thin orange" style="margin-top:9px"><span style="width:${st.progress * 100}%"></span></div>
        <div class="progress-label"><span>Ahorrado ${money(st.saved, true)}</span><span>${pct(st.progress * 100)}</span></div>
        ${!done && st.remaining > 0 ? `<div class="xs" style="margin-top:4px">${st.perMonth ? `<span class="${st.overdue ? 'neg' : ''}">Ahorra <b>${money(st.perMonth, true)}/mes</b> para lograrlo</span>` : `Te faltan <b>${money(st.remaining, true)}</b>`}</div>` : ''}
        ${!done && st.remaining <= 0 ? '<div class="xs pos bold" style="margin-top:4px">🎉 ¡Ya juntaste lo necesario!</div>' : ''}
      </div>
    </div>
  </div>`;
}

function renderList() {
  const all = state.goals;
  if (!all.length) {
    return `<div class="empty">
      <div class="em">🎯</div>
      <h3>¿Qué te gustaría comprar?</h3>
      <p>Agrega las cosas que quieres y lleva el control de lo que vas ahorrando para cada una, sin recurrir a la tarjeta.</p>
      <button class="btn" data-new style="background:var(--orange)">${ICONS.plus} Agregar meta</button>
    </div>`;
  }
  const active = all.filter((g) => g.status !== 'done');
  const saved = sum(active, (g) => goalStats(g).saved);
  const remaining = sum(active, (g) => goalStats(g).remaining);
  const perMonth = sum(active, (g) => goalStats(g).perMonth);
  const list = (tab === 'active' ? active : all.filter((g) => g.status === 'done'))
    .sort((a, b) => (prioOrder[a.priority] ?? 1) - (prioOrder[b.priority] ?? 1) || (a.targetDate || '9').localeCompare(b.targetDate || '9'));
  return `
    <div class="hero orange">
      <div class="label">Ahorrado para mis metas</div>
      <div class="big">${money(saved)}</div>
      <div class="split">
        <div><div class="l">Por ahorrar</div><div class="v">${money(remaining, true)}</div></div>
        <div><div class="l">Sugerido al mes</div><div class="v">${money(perMonth, true)}</div></div>
      </div>
    </div>
    <div style="margin:18px 0 10px">${segmented('tab', [['active', `En proceso (${active.length})`], ['done', `Logradas (${all.length - active.length})`]], tab)}</div>
    ${list.length ? list.map(goalCard).join('') : `<p class="muted center" style="padding:24px">${tab === 'done' ? 'Aquí aparecerán las metas que ya compraste.' : 'No tienes metas en proceso.'}</p>`}`;
}

function renderDetail(id) {
  const g = find('goals', id);
  if (!g) return { title: 'No encontrado', html: '<p class="muted">Esta meta ya no existe.</p>', back: '#/metas' };
  const st = goalStats(g);
  const done = g.status === 'done';
  const contribs = [...(g.contributions || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  const html = `
    <div class="photo-hero">${g.imageId ? `<img data-img="${esc(g.imageId)}" alt="">` : esc(g.emoji || '🎯')}</div>
    <div class="row" style="margin:12px 2px 0;gap:6px;flex-wrap:wrap">${done ? '<span class="badge green">✓ Comprado</span>' : prioBadge(g.priority)}${g.targetDate ? `<span class="badge">Meta: ${fmtDate(g.targetDate, true)}</span>` : ''}</div>

    <div class="card" style="margin-top:12px">
      <div class="row between"><div><div class="muted small">Ahorrado</div><div class="num bold" style="font-size:24px">${money(st.saved)}</div></div>
      <div class="right"><div class="muted small">Precio</div><div class="num bold" style="font-size:18px">${money(g.price)}</div></div></div>
      <div class="progress thick orange" style="margin-top:10px"><span style="width:${st.progress * 100}%"></span></div>
      <div class="progress-label"><span>${pct(st.progress * 100)}</span><span>Faltan ${money(st.remaining)}</span></div>
      ${!done && st.remaining > 0 && st.perMonth ? `<div class="alert ${st.overdue ? 'red' : 'blue'}" style="margin:12px 0 0"><div class="ic">💡</div><div class="small">${st.overdue ? 'La fecha meta ya pasó. ' : ''}Para lograrlo ${g.targetDate && !st.overdue ? relDays(g.targetDate) : 'en 1 mes'} necesitas ahorrar <b>${money(st.perMonth)}</b> al mes (≈ ${money(st.perMonth / 2)} por quincena).</div></div>` : ''}
      ${!done ? `<div class="btn-row" style="margin-top:12px">
        <button class="btn" style="background:var(--orange)" data-add>${ICONS.plus} Abonar</button>
        <button class="btn secondary" data-withdraw>Retirar</button>
      </div>` : ''}
    </div>

    ${/^https?:\/\//i.test(g.link || '') ? `<div class="card" style="margin-top:10px"><a href="${esc(g.link)}" target="_blank" rel="noopener" class="row between"><span>🔗 Ver artículo</span><span class="small muted ellipsis" style="max-width:60%">${esc(g.link)}</span></a></div>` : ''}

    <div class="section-title">Movimientos <span class="muted">${contribs.length}</span></div>
    ${contribs.length ? `<div class="list">${contribs.map((c) => `
      <div class="list-item no-thumb tap" data-contrib="${c.id}">
        <div class="grow"><div class="title" style="font-size:15px">${c.amount >= 0 ? 'Abono' : 'Retiro'}</div><div class="sub">${fmtDate(c.date, true)}${c.notes ? ' · ' + esc(c.notes) : ''}</div></div>
        <div class="trail bold num ${c.amount >= 0 ? 'pos' : 'neg'}">${c.amount >= 0 ? '+' : ''}${money(c.amount)}</div>
      </div>`).join('')}</div>` : '<p class="muted small">Aún no hay abonos.</p>'}

    ${!done ? `<button class="btn block tinted" style="margin-top:18px" data-done>🛍️ Ya lo compré</button>` : '<button class="btn block secondary" style="margin-top:18px" data-undone>Regresar a "En proceso"</button>'}
    <div class="btn-row" style="margin-top:10px">
      <button class="btn secondary" data-edit>${ICONS.edit} Editar</button>
      <button class="btn danger" data-del>${ICONS.trash} Eliminar</button>
    </div>
    ${g.notes ? `<p class="muted small" style="margin-top:14px">📝 ${esc(g.notes)}</p>` : ''}`;
  return { title: g.name, html, back: '#/metas' };
}

function openContribution(g, sign = 1) {
  openSheet({
    title: sign > 0 ? 'Abonar a la meta' : 'Retirar de la meta',
    saveLabel: sign > 0 ? 'Abonar' : 'Retirar',
    body: `<div class="form-group">
        ${field('Monto', '<input name="amount" inputmode="decimal" placeholder="$0.00">')}
        ${field('Fecha', `<input type="date" name="date" value="${todayISO()}">`)}
        ${field('Nota', '<input name="notes" placeholder="Opcional">')}
      </div>
      ${sign > 0 ? `<div class="chips">${[100, 200, 500, 1000, 2000].map((v) => `<button type="button" class="chip" data-q="${v}">+${money(v, true)}</button>`).join('')}</div>` : ''}`,
    onMount(sheet) {
      const a = sheet.querySelector('[name="amount"]');
      setTimeout(() => a.focus(), 350);
      sheet.querySelectorAll('[data-q]').forEach((b) => b.addEventListener('click', () => { a.value = (num(a.value) + Number(b.dataset.q)).toString(); }));
    },
    async onSave(sheet) {
      const amount = num(val(sheet, 'amount'));
      if (!amount) { toast('Escribe un monto'); return false; }
      g.contributions = [...(g.contributions || []), { id: uid(), date: val(sheet, 'date') || todayISO(), amount: sign * Math.abs(amount), notes: val(sheet, 'notes') }];
      await save('goals', g);
      const st = goalStats(g);
      toast(st.remaining <= 0 ? '🎉 ¡Meta alcanzada!' : sign > 0 ? `Abonaste ${money(amount)}` : `Retiraste ${money(amount)}`);
    }
  });
}

export function openGoalForm(existing) {
  const g = existing ? structuredClone(existing) : { priority: 'media', contributions: [], status: 'active' };
  openSheet({
    title: existing ? 'Editar meta' : 'Nueva meta',
    body: `
      ${photoPickerHTML(g, '🎯')}
      <div class="form-group">
        ${field('¿Qué quieres?', `<input name="name" placeholder="Ej. Casco para la moto" value="${esc(g.name || '')}" autocomplete="off">`)}
        ${field('Precio', `<input name="price" inputmode="decimal" placeholder="$0.00" value="${g.price ?? ''}">`)}
        ${field('Fecha meta', `<input type="date" name="targetDate" value="${esc(g.targetDate || '')}">`)}
      </div>
      <div class="form-label">Prioridad</div>
      <div class="form-group"><div class="field">${segmented('prio', PRIOS.map(([v, l]) => [v, l]), g.priority)}</div></div>
      ${!existing ? `<div class="form-group">${field('Ya tengo ahorrado', '<input name="initial" inputmode="decimal" placeholder="$0.00">')}</div>` : ''}
      <div class="form-group">
        ${field('Enlace', `<input name="link" type="url" placeholder="https://… (opcional)" value="${esc(g.link || '')}">`, 'full')}
        <div class="field stacked"><label>Notas</label><textarea name="notes" rows="2" placeholder="Modelo, color, tienda…">${esc(g.notes || '')}</textarea></div>
      </div>`,
    onMount(sheet) { sheet._picker = bindPhotoPicker(sheet, g); sheet._prio = bindSegmented(sheet, 'prio'); },
    async onSave(sheet) {
      const name = val(sheet, 'name');
      const price = num(val(sheet, 'price'));
      if (!name) { toast('Escribe qué quieres comprar'); return false; }
      if (!price) { toast('Escribe el precio aproximado'); return false; }
      const picker = sheet._picker;
      const imageId = await picker.commit();
      const old = picker.oldToDelete;
      const obj = { ...g, name, price, targetDate: val(sheet, 'targetDate'), priority: sheet._prio() || 'media', link: val(sheet, 'link'), notes: val(sheet, 'notes'), imageId, emoji: picker.emoji || '🎯' };
      const initial = num(val(sheet, 'initial'));
      if (!existing && initial) obj.contributions = [{ id: uid(), date: todayISO(), amount: initial, notes: 'Ahorro inicial' }];
      await save('goals', obj);
      if (old) await deleteImage(old);
      toast(existing ? 'Cambios guardados' : 'Meta agregada');
    }
  });
}

export function render({ id }) {
  if (id) {
    return {
      ...renderDetail(id),
      mount(root) {
        const g = find('goals', id);
        if (!g) return;
        root.querySelector('[data-add]')?.addEventListener('click', () => openContribution(g, 1));
        root.querySelector('[data-withdraw]')?.addEventListener('click', () => openContribution(g, -1));
        root.querySelector('[data-done]')?.addEventListener('click', async () => {
          if (await confirmSheet({ title: '¿Marcar como comprado?', message: `"${g.name}" pasará a Logradas.`, confirm: 'Sí, ya lo compré', destructive: false })) {
            await save('goals', { ...g, status: 'done', doneDate: todayISO() }); toast('🎉 ¡Felicidades por tu compra!');
          }
        });
        root.querySelector('[data-undone]')?.addEventListener('click', () => save('goals', { ...g, status: 'active', doneDate: null }));
        root.querySelector('[data-edit]').addEventListener('click', () => openGoalForm(g));
        root.querySelector('[data-del]').addEventListener('click', async () => {
          if (await confirmSheet({ title: `¿Eliminar "${g.name}"?`, message: 'Se borrará la meta y sus movimientos.' })) {
            await remove('goals', id); location.hash = '#/metas'; toast('Meta eliminada');
          }
        });
        root.querySelectorAll('[data-contrib]').forEach((el) => el.addEventListener('click', async () => {
          const r = await actionSheet('Movimiento', [{ label: 'Eliminar movimiento', value: 'del', destructive: true }]);
          if (r === 'del') { g.contributions = g.contributions.filter((c) => c.id !== el.dataset.contrib); await save('goals', g); }
        }));
      }
    };
  }
  return {
    title: 'Metas de ahorro',
    html: renderList(),
    fab: () => openGoalForm(),
    mount(root) {
      root.querySelector('[data-new]')?.addEventListener('click', () => openGoalForm());
      root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', () => { location.hash = `#/metas/${el.dataset.open}`; }));
      bindSegmented(root, 'tab', (v) => { tab = v; window.dispatchEvent(new Event('rerender')); });
    }
  };
}
