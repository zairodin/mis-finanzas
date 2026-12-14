// Comparar precios: ¿dónde conviene comprar esta vez?
import { state } from '../store.js';
import { money, esc, relDays } from '../utils.js';
import { productNeedsBuy } from '../calc.js';
import { openSheet, thumb, toast } from '../ui.js';
import { bestOf, basket, deals, unitPrice, MAX_AGE, TRIP_COST, storeLabel } from '../prices.js';
import { openSeenPrice, catEmoji, fmtQty } from './productos.js';

const LS = 'mf-basket';
const loadSel = () => { try { return JSON.parse(localStorage.getItem(LS)); } catch { return null; } };
const saveSel = (ids) => (ids ? localStorage.setItem(LS, JSON.stringify(ids)) : localStorage.removeItem(LS));

/** Productos de la canasta: los elegidos a mano, o "Por comprar". */
function basketProducts() {
  const sel = loadSel();
  if (sel) {
    const list = state.products.filter((p) => sel.includes(p.id));
    if (list.length) return { list, manual: true };
  }
  return { list: state.products.filter((p) => productNeedsBuy(p)), manual: false };
}

/** " (revisados hace 3 h)" según la última vuelta del robot. */
function onlineAgo() {
  const last = Object.values(state.offers || {}).map((o) => o?.checkedAt || '').sort().pop();
  if (!last) return '';
  const h = (Date.now() - new Date(last)) / 3600e3;
  return ` (revisados ${h < 1 ? 'hace un momento' : h < 24 ? `hace ${Math.round(h)} h` : `hace ${Math.round(h / 24)} d`})`;
}
const medal = (i) => ['🥇', '🥈', '🥉'][i] || String(i + 1);

function basketHTML() {
  const { list, manual } = basketProducts();
  const head = `<div class="section-title" style="margin-top:4px">¿Dónde conviene esta vez?</div>
    <div class="row between" style="margin-bottom:8px">
      <span class="muted small">${manual ? 'Tu selección' : 'Tu lista "Por comprar"'} · ${list.length} producto${list.length === 1 ? '' : 's'}</span>
      <button class="link-btn" data-pick>Elegir productos</button>
    </div>`;
  if (!list.length) {
    return `${head}<div class="card center muted small" style="padding:22px">No tienes productos por comprar.<br>Toca <b>Elegir productos</b> para armar tu compra.</div>`;
  }
  const b = basket(list);
  if (!b.ranking.length) {
    return `${head}<div class="card center muted small" style="padding:22px">Aún no hay precios de otras tiendas para estos productos.<br>El robot los busca en línea varias veces al día.</div>`;
  }
  const top = b.ranking.slice(0, 5);
  const best = b.best;
  const worst = b.ranking.reduce((a, x) => (x.planTotal > a.planTotal ? x : a));
  const restLine = (s) => s.rest.length ? ` y ${esc(s.rest.map((x) => x.p.name).slice(0, 2).join(', '))}${s.rest.length > 2 ? '…' : ''} en ${esc([...new Set(s.rest.map((x) => x.store))].join(', '))}` : '';
  const splitSave = best.planTotal - b.splitTotal;
  const extraSplit = b.splitStores - 1 - best.extraStores.length;
  return `${head}
    <div class="hero compare-hero">
      <div class="label">Te conviene ir a</div>
      <div class="big">${esc(best.store)}</div>
      <div class="small" style="opacity:.9;margin-top:2px">${best.rest.length ? `Compra ahí ${best.covered} de ${b.priced}${restLine(best)}` : `Tiene los ${b.priced} productos`}</div>
      <div class="split">
        <div><div class="l">Total estimado</div><div class="v num">${money(best.planTotal)}</div></div>
        <div><div class="l">Ahorro vs peor opción</div><div class="v num">${money(Math.max(0, worst.planTotal - best.planTotal))}</div></div>
      </div>
    </div>
    <div class="list" style="margin-top:10px">
      ${top.map((s, i) => `<div class="list-item no-thumb">
        <div class="medal">${medal(i)}</div>
        <div class="grow"><div class="title">${esc(s.store)}</div>
          <div class="sub">${s.rest.length ? `${s.covered} de ${b.priced} aquí${restLine(s)}` : `Tiene los ${s.covered}`}</div></div>
        <div class="trail right"><div class="bold num">${money(s.planTotal)}</div>${i ? (s.planTotal >= best.planTotal ? `<div class="xs neg">+${money(s.planTotal - best.planTotal)}</div>` : `<div class="xs faint">${s.extraStores.length + 1} tiendas</div>`) : ''}</div>
      </div>`).join('')}
    </div>
    ${b.splitStores > 1 && splitSave > 0.5 ? `<div class="card" style="margin-top:10px">
      <div class="row between"><div class="bold">✂️ Si vas a ${b.splitStores} tiendas</div><div class="bold num">${money(b.splitTotal)}</div></div>
      <div class="sub muted small" style="margin:2px 0 8px">Cada producto donde está más barato: ahorras <b class="pos">${money(splitSave)}</b> más${extraSplit > 0 ? `, pero es ${extraSplit === 1 ? 'una tienda' : extraSplit + ' tiendas'} más` : ''}.</div>
      ${groupSplit(b.split)}
    </div>` : ''}
    ${b.unknown.length ? `<p class="faint xs" style="margin-top:8px">Sin precios con tienda: ${esc(b.unknown.map((p) => p.name).join(', '))}.</p>` : ''}
    <p class="faint xs" style="margin-top:6px">Se usa el último precio de cada tienda (máx. ${MAX_AGE / 30} meses). Cantidad: 1, o lo que falte para tu mínimo. Cada tienda extra cuenta como ${money(TRIP_COST)} de tiempo y traslado al recomendar.</p>`;
}

function groupSplit(split) {
  const g = new Map();
  for (const x of split) { const k = x.store; g.set(k, [...(g.get(k) || []), x]); }
  return [...g.entries()].map(([store, items]) => `
    <div class="split-store"><div class="small bold">📍 ${esc(store)}</div>
      ${items.map((x) => `<div class="row between small"><span class="ellipsis">${x.qty > 1 ? `${x.qty} × ` : ''}${x.similar ? '≈ ' : ''}${esc(x.p.name)}</span><span class="num">${money(x.price * x.qty)}</span></div>`).join('')}
    </div>`).join('');
}

function dealsHTML() {
  const ds = deals();
  if (!ds.length) return '';
  return `<div class="section-title">🔥 Buenos precios recientes</div>
    <div class="list">${ds.map((d) => `<a class="list-item tap" href="#/productos/${d.p.id}">
      ${thumb(d.p, '', catEmoji(d.p.category))}
      <div class="grow"><div class="title ellipsis">${esc(d.p.name)}</div>
        <div class="sub">📍 ${esc(d.entry.store ? storeLabel(d.entry.store) : 'Sin tienda')} · ${d.online ? '🌐 en línea' : d.entry.kind === 'visto' ? 'visto' : 'comprado'} ${relDays(d.entry.date)}</div></div>
      <div class="trail right"><div class="bold num">${money(d.entry.price)}</div><div class="xs pos">−${d.pct.toFixed(0)}% ${d.online ? 'antes' : 'vs'} ${money(d.avg)}</div></div>
    </a>`).join('')}</div>`;
}

function perProductHTML() {
  const rows = state.products.map((p) => ({ p, b: bestOf(p) })).sort((a, b) => (!!b.b - !!a.b) || (b.b?.savePct || 0) - (a.b?.savePct || 0) || a.p.name.localeCompare(b.p.name, 'es'));
  if (!rows.length) return '';
  return `<div class="section-title">Mejor tienda por producto</div>
    <div class="list">${rows.map(({ p, b }) => {
      const u = b ? unitPrice(p, b.best.last) : null;
      return `<a class="list-item tap" href="#/productos/${p.id}">
        ${thumb(p, '', catEmoji(p.category))}
        <div class="grow"><div class="title ellipsis">${esc(p.name)}</div>
          <div class="sub ellipsis">${b ? `📍 ${b.best.lastKind === 'similar' ? '≈ ' : ''}${esc(b.best.store)}${b.list.length > 1 ? ` · ${b.list.length} tiendas · hasta ${b.savePct.toFixed(0)}% menos` : ' · 1 tienda'}` : 'Sin precios con tienda'}</div></div>
        <div class="trail right">${b ? `<div class="bold num">${money(b.best.last)}</div>${u ? `<div class="xs faint">${money(u.value)}/${u.base}</div>` : ''}` : '<span class="faint">—</span>'}</div>
      </a>`;
    }).join('')}</div>`;
}

function openPicker() {
  const cur = basketProducts().list.map((p) => p.id);
  const prods = [...state.products].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  openSheet({
    title: 'Elegir productos',
    saveLabel: 'Listo',
    body: `<div class="row" style="gap:8px;margin-bottom:10px">
        <button type="button" class="btn secondary small" data-all>Todos</button>
        <button type="button" class="btn secondary small" data-tobuy>Solo "Por comprar"</button>
      </div>
      <div class="list">${prods.map((p) => `<label class="list-item tap">
        ${thumb(p, '', catEmoji(p.category))}
        <div class="grow"><div class="title ellipsis">${esc(p.name)}</div><div class="sub">${fmtQty(p.stock)} ${esc(p.unit || 'pz')} en casa${productNeedsBuy(p) ? ' · <span class="warn">por comprar</span>' : ''}</div></div>
        <input type="checkbox" class="check" value="${p.id}" ${cur.includes(p.id) ? 'checked' : ''}>
      </label>`).join('')}</div>`,
    onMount(sheet) {
      const boxes = () => [...sheet.querySelectorAll('input[type=checkbox]')];
      sheet.querySelector('[data-all]').onclick = () => boxes().forEach((b) => { b.checked = true; });
      sheet.querySelector('[data-tobuy]').onclick = () => boxes().forEach((b) => { b.checked = productNeedsBuy(state.products.find((p) => p.id === b.value)); });
    },
    onSave(sheet) {
      const ids = [...sheet.querySelectorAll('input[type=checkbox]:checked')].map((b) => b.value);
      const tobuy = state.products.filter((p) => productNeedsBuy(p)).map((p) => p.id);
      const same = ids.length === tobuy.length && ids.every((i) => tobuy.includes(i));
      saveSel(same ? null : ids);
      if (!ids.length) toast('Sin productos: se usará tu lista "Por comprar"');
      window.dispatchEvent(new Event('rerender'));
    }
  });
}

export function render() {
  const empty = !state.products.length;
  return {
    title: 'Comparar precios',
    back: '#/productos',
    actions: '<button class="icon-btn filled" data-seen aria-label="Anotar precio visto">👀</button>',
    html: empty ? `<div class="empty"><div class="em">⚖️</div><h3>Sin productos todavía</h3><p>Registra tus compras con la tienda donde compraste para comparar precios.</p></div>` : `
      ${basketHTML()}
      ${dealsHTML()}
      ${perProductHTML()}
      <button class="btn secondary block" style="margin-top:16px" data-seen2>👀 Anotar precio visto</button>
      <p class="faint xs center" style="margin-top:8px">Los precios salen de tus compras, de los que anotas y de los que el robot revisa en Walmart, Bodega Aurrera, Chedraui, Costco y Amazon${onlineAgo()}. ≈ = producto similar de otra marca, con el precio ajustado a tu tamaño.</p>`,
    mount(root) {
      root.querySelector('[data-pick]')?.addEventListener('click', openPicker);
      root.querySelector('[data-seen2]')?.addEventListener('click', () => openSeenPrice());
    },
    topMount(top) { top.querySelector('[data-seen]')?.addEventListener('click', () => openSeenPrice()); }
  };
}
