// Inventario de productos: despensa, higiene, limpieza, insumos…
import { state, save, remove, find, deleteImage, saveImage, saveSettings, subscribe } from '../store.js';
import { openImageEditor, imageFromClipboard } from '../imageeditor.js';
import {
  money, esc, fmtDate, relDays, todayISO, uid, num, round2, currentMonthKey, freqLabel, normalize, monthShort, parseISO, daysFromToday
} from '../utils.js';
import { productStats, productNeedsBuy, productsSpentInMonth } from '../calc.js';
import {
  openSheet, toast, confirmSheet, actionSheet, thumb, photoPickerHTML, bindPhotoPicker, field, val, ICONS, hydrateImages, pickEmoji
} from '../ui.js';
import { lineChart } from '../charts.js';
import { payWithField, bindPayWith, cardName } from './meses.js';
import { storePrices, unitPrice, presentations, fmtSize, SIZE_UNITS, deals, storeKey, offersOf, sizeFromText } from '../prices.js';

const BASE_CATEGORIES = [
  ['despensa', 'Despensa', '🛒'],
  ['higiene', 'Higiene personal', '🧴'],
  ['limpieza', 'Limpieza', '🧽'],
  ['insumos', 'Insumos', '📦'],
  ['mascotas', 'Mascotas', '🐾'],
  ['farmacia', 'Farmacia', '💊'],
  ['bebe', 'Bebé', '👶'],
  ['otros', 'Otros', '🏷️']
];
/** Categorías de la app + las que crea el usuario (state.settings.customCats, se sincronizan). "Otros" siempre al final. */
export const CATEGORIES = [...BASE_CATEGORIES];
export function refreshCategories() {
  const custom = (state.settings.customCats || []).filter((c) => c?.id && c.name).map((c) => [c.id, c.name, c.emoji || '🏷️', true]);
  CATEGORIES.splice(0, CATEGORIES.length, ...BASE_CATEGORIES.slice(0, -1), ...custom, BASE_CATEGORIES[BASE_CATEGORIES.length - 1]);
}
subscribe(refreshCategories);
export const catName = (k) => { refreshCategories(); return CATEGORIES.find((c) => c[0] === k)?.[1] || 'Otros'; };
const catOptions = (cur) => { refreshCategories(); return `${CATEGORIES.map((c) => `<option value="${c[0]}" ${c[0] === cur ? 'selected' : ''}>${c[2]} ${esc(c[1])}</option>`).join('')}<option value="__new">＋ Nueva categoría…</option>`; };
export const catEmoji = (k) => CATEGORIES.find((c) => c[0] === k)?.[2] || '🏷️';
const isCustom = (k) => (state.settings.customCats || []).some((c) => c.id === k);

/** Hoja para crear categorías propias y borrar las que ya no uses. Devuelve el id creado (o null). */
export function openCategories() {
  return new Promise((resolve) => {
    let emoji = '🏷️';
    let created = null;
    const listHTML = () => {
      const custom = state.settings.customCats || [];
      return custom.length ? `<div class="form-label">Tus categorías</div><div class="list">${custom.map((c) => {
        const n = state.products.filter((p) => p.category === c.id).length;
        return `<div class="list-item"><div class="thumb">${esc(c.emoji || '🏷️')}</div>
          <div class="grow"><div class="title" style="font-size:15px">${esc(c.name)}</div><div class="sub">${n} producto${n === 1 ? '' : 's'}</div></div>
          <button type="button" class="icon-btn" data-delcat="${c.id}" aria-label="Borrar" style="color:var(--red)">${ICONS.trash}</button></div>`;
      }).join('')}</div>` : '';
    };
    const { sheet, close } = openSheet({
      title: 'Categorías',
      saveLabel: 'Agregar',
      body: `
        <div class="form-label">Nueva categoría</div>
        <div class="form-group">
          ${field('Ícono', '<button type="button" class="emoji-pick" data-emoji>🏷️</button>')}
          ${field('Nombre', '<input name="catname" placeholder="Ej. Papelería" autocomplete="off" maxlength="24">')}
        </div>
        <div data-custom>${listHTML()}</div>
        <p class="faint xs center" style="margin-top:10px">Se guardan en tu cuenta y aparecen en todos tus dispositivos.</p>`,
      onMount(sh) {
        sh.querySelector('[data-emoji]').onclick = async () => {
          const e = await pickEmoji(emoji);
          if (e) { emoji = e; sh.querySelector('[data-emoji]').textContent = e; }
        };
        const bindDel = () => sh.querySelectorAll('[data-delcat]').forEach((b) => { b.onclick = async () => {
          const c = (state.settings.customCats || []).find((x) => x.id === b.dataset.delcat);
          const prods = state.products.filter((p) => p.category === c.id);
          if (!await confirmSheet({ title: `¿Borrar "${c.name}"?`, message: prods.length ? `${prods.length} producto${prods.length === 1 ? '' : 's'} pasará${prods.length === 1 ? '' : 'n'} a "Otros".` : 'No tiene productos.', confirm: 'Borrar' })) return;
          for (const p of prods) await save('products', { ...p, category: 'otros' });
          await saveSettings({ customCats: (state.settings.customCats || []).filter((x) => x.id !== c.id) });
          if (catFilter === c.id) catFilter = 'todos';
          refreshCategories();
          sh.querySelector('[data-custom]').innerHTML = listHTML();
          bindDel();
          toast('Categoría borrada');
        }; });
        bindDel();
      },
      async onSave(sh) {
        const name = val(sh, 'catname').trim();
        if (!name) { toast('Escribe el nombre'); return false; }
        const all = CATEGORIES.map((c) => normalize(c[1]));
        if (all.includes(normalize(name))) { toast('Ya existe una categoría con ese nombre'); return false; }
        const id = 'c_' + uid();
        await saveSettings({ customCats: [...(state.settings.customCats || []), { id, name, emoji }] });
        refreshCategories();
        created = id;
        toast(`Categoría "${name}" creada`);
      }
    });
    // Resolver al cerrar la hoja (con o sin categoría nueva).
    new MutationObserver((_, obs) => { if (!sheet.isConnected) { obs.disconnect(); resolve(created); } }).observe(document.getElementById('sheetRoot'), { childList: true });
    void close;
  });
}
const UNITS = ['pz', 'kg', 'g', 'L', 'ml', 'paq', 'caja', 'bulto', 'rollo'];

let catFilter = 'todos';
let searchText = '';

/* ===================== Lista ===================== */
function row(p) {
  const st = productStats(p);
  const need = productNeedsBuy(p, st);
  const sub = [
    st.lastPrice != null ? `Último ${money(st.lastPrice)}` : 'Sin compras',
    st.last ? relDays(st.last.date) : null,
    st.freq ? freqLabel(st.freq) : null
  ].filter(Boolean).join(' · ');
  return `<div class="list-item tap" data-open="${p.id}" data-name="${esc(normalize(p.name))}">
    ${thumb(p, '', catEmoji(p.category))}
    <div class="grow">
      <div class="title ellipsis">${esc(p.name)}</div>
      <div class="sub ellipsis">${need ? '<span class="badge orange">Comprar</span> ' : ''}${sub}</div>
    </div>
    <div class="stock-box">
      <div class="stock-lbl">🏠 En casa</div>
      <div class="stepper" data-stepper="${p.id}" title="Cuántos tienes en casa">
        <button type="button" data-step="-1" aria-label="Usé uno">−</button>
        <span class="val ${Number(p.stock) <= 0 ? 'neg' : ''}" aria-label="En casa">${fmtQty(p.stock)}</span>
        <button type="button" data-step="1" aria-label="Agregar uno">+</button>
      </div>
    </div>
  </div>`;
}
export const fmtQty = (n) => { const v = Number(n) || 0; return Number.isInteger(v) ? v : v.toFixed(1); };

function renderList() {
  const all = state.products;
  if (!all.length) {
    return `<div class="empty">
      <div class="em">🛒</div>
      <h3>Tu inventario está vacío</h3>
      <p>Registra tu despensa, higiene personal e insumos. Lleva historial de precios, existencias y cada cuánto compras.</p>
      <button class="btn" data-quick>${ICONS.plus} Registrar compra</button>
    </div>`;
  }
  const month = productsSpentInMonth(currentMonthKey());
  const toBuy = all.filter((p) => productNeedsBuy(p));
  let list = all;
  if (catFilter === 'comprar') list = toBuy;
  else if (catFilter !== 'todos') list = all.filter((p) => p.category === catFilter);
  list = [...list].sort((a, b) => a.name.localeCompare(b.name, 'es'));

  refreshCategories();
  const usedCats = CATEGORIES.filter((c) => c[3] || all.some((p) => p.category === c[0]));

  return `
    <div class="hero">
      <div class="label">Gastado en productos este mes</div>
      <div class="big">${money(month)}</div>
      <div class="split">
        <div><div class="l">Por comprar</div><div class="v">${toBuy.length}</div></div>
        <div><div class="l">Productos registrados</div><div class="v">${all.length}</div></div>
      </div>
    </div>

    <a class="card tap compare-link" href="#/comparar" style="margin-top:12px">
      <div class="ic">⚖️</div>
      <div class="grow"><div class="bold">Comparar precios</div><div class="sub">¿Dónde conviene comprar esta vez?</div></div>
      ${(() => { const n = deals().length; return n ? `<span class="badge orange">🔥 ${n}</span>` : ''; })()}
      <span class="chev">›</span>
    </a>

    ${(() => { const n = missingSize().length; return n ? `<button class="alert blue tap" data-sizes style="margin-top:12px;width:100%;text-align:left"><div class="ic">📏</div><div class="grow small"><b>${n} producto${n === 1 ? '' : 's'} sin contenido</b><br>Ponlo (1 L, 500 g, 12 pz…) para comparar el precio por litro o kilo y encontrar similares más baratos.</div><span class="chev">›</span></button>` : ''; })()}

    <div style="margin-top:12px" class="search">${ICONS.search}<input type="search" placeholder="Buscar producto" data-search value="${esc(searchText)}"></div>
    <div class="chips" style="margin-bottom:12px">
      <button class="chip ${catFilter === 'todos' ? 'active' : ''}" data-cat="todos">Todos<span class="count">${all.length}</span></button>
      <button class="chip ${catFilter === 'comprar' ? 'active' : ''}" data-cat="comprar">🛍️ Por comprar<span class="count">${toBuy.length}</span></button>
      ${usedCats.map((c) => `<button class="chip ${catFilter === c[0] ? 'active' : ''}" data-cat="${c[0]}">${c[2]} ${esc(c[1])}</button>`).join('')}
      <button class="chip add" data-newcat>＋ Categoría</button>
    </div>

    ${list.length ? `<div class="list" data-list>${list.map(row).join('')}</div>` : `<p class="muted center" style="padding:24px">${isCustom(catFilter) ? 'Aún no hay productos en esta categoría.<br><span class="small">Elígela al registrar una compra o en Editar producto.</span>' : 'Nada por aquí.'}</p>`}
    <p class="faint xs center" style="margin-top:10px">Usa − cuando consumas un producto para llevar tu existencia al día.</p>
  `;
}

/* ===================== Detalle ===================== */
function storeSection(p) {
  const sp = storePrices(p);
  const best = sp[0];
  const unit = (price) => { const u = unitPrice(p, price); return u ? `<span class="faint"> · ${money(u.value)}/${u.base}</span>` : ''; };
  const pres = presentations(p);
  const seen = [...(p.seen || [])].sort((a, b) => (a.date < b.date ? 1 : -1));
  return `
    <div class="section-title">Precios por tienda ${fmtSize(p) ? `<span class="muted">· ${esc(fmtSize(p))}</span>` : ''}</div>
    ${sp.length ? `<div class="list">${sp.map((s, i) => {
      const diff = i && best.last ? ((s.last - best.last) / best.last) * 100 : 0;
      return `<div class="list-item no-thumb">
        <div class="grow"><div class="title" style="font-size:15px">${esc(s.store)} ${i === 0 && sp.length > 1 ? '<span class="badge green">Más barato</span>' : ''}</div>
          <div class="sub">${{ visto: '👀 Visto', linea: '🌐 En línea', similar: '≈ Similar en línea' }[s.lastKind] || '🧾 Comprado'} ${relDays(s.lastDate)}${s.count > 1 ? ` · mín ${money(s.min)}` : ''}</div></div>
        <div class="trail right"><div class="bold num">${money(s.last)}</div><div class="xs">${i ? `<span class="neg">+${diff.toFixed(0)}%</span>` : ''}${unit(s.last)}</div></div>
      </div>`;
    }).join('')}</div>` : '<p class="muted small">Registra compras con tienda o anota precios que veas para comparar.</p>'}
    <button class="btn secondary block" style="margin-top:10px" data-seen>👀 Anotar precio visto</button>
    ${pres.length ? `<div class="section-title">Otras presentaciones</div><div class="list">
      ${[{ p, best: { best }, unit: best ? unitPrice(p, best.last) : null, me: true }, ...pres].filter((x) => x.unit).sort((a, b) => a.unit.value - b.unit.value).map((x, i) => `
        <a class="list-item no-thumb ${x.me ? '' : 'tap'}" ${x.me ? '' : `href="#/productos/${x.p.id}"`}>
          <div class="grow"><div class="title" style="font-size:15px">${esc(x.p.name)} ${x.me ? '<span class="badge">Este</span>' : ''} ${i === 0 ? '<span class="badge green">Rinde más</span>' : ''}</div>
            <div class="sub">${esc(fmtSize(x.p))} · ${money(x.best.best.last)} en ${esc(x.best.best.store)}</div></div>
          <div class="trail bold num">${money(x.unit.value)}/${x.unit.base}</div>
        </a>`).join('')}</div>` : ''}
    ${seen.length ? `<div class="section-title">Precios vistos <span class="muted">${seen.length}</span></div><div class="list">${seen.map((x) => `
      <div class="list-item no-thumb tap" data-seenid="${x.id}">
        <div class="grow"><div class="title" style="font-size:15px">${esc(x.store || 'Sin tienda')}</div><div class="sub">${fmtDate(x.date, true)}${x.note ? ' · ' + esc(x.note) : ''}</div></div>
        <div class="trail bold num">${money(x.price)}</div>
      </div>`).join('')}</div>` : ''}`;
}

/* ---------- Precios en línea (robot) ---------- */
const ONLINE_STORES = { walmart: 'Walmart', bodega: 'Bodega Aurrera', chedraui: 'Chedraui', costco: 'Costco', amazon: 'Amazon' };
const MATCH_LABEL = { auto: 'Mismo producto', manual: 'Elegido por ti', similar: 'Similar', pending: 'Por confirmar', none: 'No lo encontré' };
const ago = (iso) => {
  if (!iso) return '';
  const h = (Date.now() - new Date(iso)) / 3600e3;
  return h < 1 ? 'hace un momento' : h < 24 ? `hace ${Math.round(h)} h` : `hace ${Math.round(h / 24)} d`;
};
const extImg = (src, cls = '') => src ? `<img class="ext-img ${cls}" src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '<div class="ext-img ext-none">🛒</div>';

function onlineSection(p) {
  if (p.watch === false) {
    return `<div class="section-title">En tiendas en línea</div>
      <div class="card row between"><span class="muted small">No se vigila el precio de este producto.</span><button class="link-btn" data-watch-on>Vigilar</button></div>`;
  }
  const rows = offersOf(p);
  const byStore = Object.keys(ONLINE_STORES).map((k) => rows.find((o) => o.store === k) || { store: k, storeName: ONLINE_STORES[k], match: 'wait' });
  const checked = rows.map((o) => o.checkedAt).sort().pop();
  const needSize = rows.some((o) => o.needSize) && !(Number(p.size) > 0);
  return `<div class="section-title">En tiendas en línea ${checked ? `<span class="muted">· revisado ${ago(checked)}</span>` : ''}</div>
    ${needSize ? `<div class="alert blue tap" data-edit2 style="margin-bottom:8px"><div class="ic">📏</div><div class="small">Agrega el <b>contenido</b> (ej. 850 ml, 400 g) y buscaré productos <b>similares más baratos</b> cuando tu marca no esté en la tienda.</div></div>` : ''}
    <div class="list">${byStore.map((o) => {
      const has = o.item?.price > 0 && ['auto', 'manual', 'similar'].includes(o.match);
      const sub = o.match === 'wait' ? 'Se revisará en la próxima vuelta del robot'
        : has ? `${o.match === 'similar' ? '≈ ' : ''}${esc(o.item.title)}${o.match === 'similar' && o.similars?.length > 1 ? ` · +${o.similars.length - 1} ${o.similars.length > 2 ? 'opciones' : 'opción'}` : ''}`
        : o.match === 'pending' ? `${o.candidates?.length || 0} posibles · toca para elegir` : 'Sin resultados';
      const badge = o.match === 'similar' ? '<span class="badge blue">Similar</span>' : o.match === 'pending' ? '<span class="badge orange">Por confirmar</span>' : o.match === 'manual' ? '<span class="badge green">Elegido</span>' : '';
      return `<div class="list-item tap online-row" data-offer="${o.store}">
        ${has ? extImg(o.item.img) : `<div class="ext-img ext-none">${o.match === 'pending' ? '❓' : '🛒'}</div>`}
        <div class="grow"><div class="title" style="font-size:15px">${esc(o.storeName)} ${badge}</div>
          <div class="sub ellipsis">${sub}</div></div>
        <div class="trail right">${has ? `<div class="bold num">${money(o.match === 'similar' && o.equivPrice ? o.equivPrice : o.item.price)}</div>${o.item.listPrice > o.item.price ? `<div class="xs faint"><s>${money(o.item.listPrice)}</s></div>` : o.match === 'similar' && o.equivPrice ? `<div class="xs faint">${money(o.item.price)} su tamaño</div>` : ''}` : '<span class="faint">—</span>'}</div>
      </div>`;
    }).join('')}</div>
    <p class="faint xs" style="margin-top:6px">El robot revisa estas tiendas varias veces al día. "Similar" es otra marca del mismo tipo y en tu rango de precio, ajustado a tu tamaño cuando lo conozco.</p>`;
}

async function openOffer(p, storeKey_) {
  const o = offersOf(p).find((x) => x.store === storeKey_);
  const name = ONLINE_STORES[storeKey_];
  if (!o) { toast('El robot aún no revisa esta tienda'); return; }
  const cands = (o.candidates || []).filter((c) => c.price > 0);
  const sims = (o.similars || []).filter((c) => c.price > 0);
  const cur = o.item?.id;
  openSheet({
    title: name,
    saveLabel: 'Listo',
    body: `
      ${o.item?.price > 0 && o.match !== 'pending' && o.match !== 'none' ? `<div class="form-label">Ahora usa</div>
        <div class="list"><a class="list-item tap" href="${esc(o.item.url || '#')}" target="_blank" rel="noopener">${extImg(o.item.img)}
          <div class="grow"><div class="title" style="font-size:15px">${esc(o.item.title)}</div><div class="sub">${MATCH_LABEL[o.match] || ''} · ver en la tienda ↗</div></div>
          <div class="trail bold num">${money(o.item.price)}</div></a></div>` : ''}
      ${sims.length ? `<div class="form-label">Parecidos en tu rango de precio</div>
        <div class="list">${sims.map((c, i) => `<div class="list-item cand ${c.id === cur ? 'sel' : ''}">
          ${extImg(c.img)}
          <div class="grow"><a href="${esc(c.url || '#')}" target="_blank" rel="noopener" class="title" style="font-size:14.5px;line-height:1.25;color:inherit;display:block">${esc(c.title)} ↗</a>
            ${c.equivPrice ? `<div class="xs muted">≈ ${money(c.equivPrice)} en tu tamaño</div>` : '<div class="xs muted">Tamaño sin comparar</div>'}
            ${c.id !== cur ? `<button type="button" class="btn secondary small" style="margin-top:6px" data-usesim="${i}">Usar este</button>` : '<span class="badge blue" style="margin-top:6px">En uso</span>'}</div>
          <div class="trail bold num">${money(c.price)}</div>
        </div>`).join('')}</div>` : ''}
      ${cands.length || !sims.length ? `<div class="form-label">${cands.length ? '¿Cuál es tu producto?' : 'No encontré resultados'}</div>` : ''}
      ${cands.length ? `<div class="list">${cands.map((c, i) => `<div class="list-item cand ${c.id === cur ? 'sel' : ''}" data-cand="${i}">
        ${extImg(c.img)}
        <div class="grow"><div class="title" style="font-size:14.5px;line-height:1.25">${esc(c.title)}</div>
          <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="btn small" data-same="${i}">Es este</button><button type="button" class="btn secondary small" data-sim="${i}">Similar</button></div></div>
        <div class="trail bold num">${money(c.price)}</div>
      </div>`).join('')}</div>` : ''}
      <div class="btn-row" style="margin-top:14px">
        ${p.links?.[storeKey_] ? '<button type="button" class="btn secondary" data-auto>Volver a automático</button>' : ''}
        <button type="button" class="btn secondary" data-none>No lo vende</button>
      </div>
      <p class="faint xs center" style="margin-top:10px">Buscado como "${esc(o.query || p.name)}". Puedes cambiar el texto de búsqueda en Editar producto.</p>`,
    onMount(sheet, close) {
      const setLink = async (link, msg) => {
        const fresh = find('products', p.id);
        const links = { ...(fresh.links || {}) };
        if (link == null) delete links[storeKey_]; else links[storeKey_] = link;
        // Se ve al instante; el robot lo confirma en su siguiente vuelta.
        const k = `${p.id}:${storeKey_}`;
        if (state.offers[k]) {
          if (link === 'none') delete state.offers[k];
          else if (link?.id) {
            const c = cands.find((x) => x.id === link.id) || sims.find((x) => x.id === link.id);
            state.offers[k] = { ...state.offers[k], match: link.kind === 'similar' ? 'similar' : 'manual', item: c, equivPrice: link.kind === 'similar' ? equivFor(fresh, c) : 0 };
          }
        }
        close();
        await save('products', { ...fresh, links });
        toast(msg);
      };
      sheet.querySelectorAll('[data-same]').forEach((b) => { b.onclick = () => { const c = cands[+b.dataset.same]; setLink({ id: c.id, title: c.title }, 'Listo: ese es tu producto'); }; });
      sheet.querySelectorAll('[data-sim]').forEach((b) => { b.onclick = () => { const c = cands[+b.dataset.sim]; setLink({ id: c.id, title: c.title, kind: 'similar' }, 'Guardado como similar'); }; });
      sheet.querySelectorAll('[data-usesim]').forEach((b) => { b.onclick = () => { const c = sims[+b.dataset.usesim]; setLink({ id: c.id, title: c.title, kind: 'similar' }, 'Usaré ese similar'); }; });
      sheet.querySelector('[data-none]').onclick = () => setLink('none', `${name}: no se comparará`);
      const auto = sheet.querySelector('[data-auto]');
      if (auto) auto.onclick = () => setLink(null, 'El robot volverá a buscarlo solo');
    }
  });
}
/** Precio de un similar ajustado al tamaño del producto (si ambos tamaños se conocen). */
function equivFor(p, c) {
  const a = Number(p.size) > 0 ? { L: [1, 'L'], ml: [1000, 'L'], kg: [1, 'kg'], g: [1000, 'kg'], pz: [1, 'pz'] }[p.sizeUnit] : null;
  const m = String(c.title).toLowerCase().match(/(\d+(?:[.,]\d+)?)\s*(ml|l|lt|kg|g|gr|pz|piezas)\b/);
  if (!a || !m) return 0;
  const div = { ml: [1000, 'L'], l: [1, 'L'], lt: [1, 'L'], kg: [1, 'kg'], g: [1000, 'kg'], gr: [1000, 'kg'], pz: [1, 'pz'], piezas: [1, 'pz'] }[m[2]];
  if (div[1] !== a[1]) return 0;
  const mine = Number(p.size) / a[0];
  const theirs = Number(m[1].replace(',', '.')) / div[0];
  return Math.round((c.price / theirs) * mine * 100) / 100;
}

/** Hoja para anotar un precio visto en una tienda (sin comprar). */
export function openSeenPrice(product) {
  const stores = [...new Map(state.products.flatMap((x) => [...(x.purchases || []), ...(x.seen || [])]).map((x) => (x.store || '').trim()).filter(Boolean).map((s) => [storeKey(s), s])).values()];
  const prods = [...state.products].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  openSheet({
    title: 'Precio visto',
    body: `
      <div class="form-group">
        ${product ? field('Producto', `<span class="muted ellipsis" style="max-width:60%">${esc(product.name)}</span>`)
          : field('Producto', `<select name="pid"><option value="">Elige…</option>${prods.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select>`)}
        ${field('Tienda', `<input name="store" list="seenStores" placeholder="Ej. Walmart" autocomplete="off"><datalist id="seenStores">${stores.map((x) => `<option value="${esc(x)}">`).join('')}</datalist>`)}
        ${field('Precio', '<input name="price" inputmode="decimal" placeholder="$0.00">')}
        ${field('Fecha', `<input type="date" name="date" value="${todayISO()}">`)}
      </div>
      <div class="form-group"><div class="field stacked"><label>Nota (opcional)</label><input name="note" placeholder="Ej. oferta 2x1, precio con tarjeta…"></div></div>
      <p class="faint xs center">No cambia tu inventario: solo sirve para comparar dónde conviene comprar.</p>`,
    async onSave(sheet) {
      const p = product ? find('products', product.id) : find('products', val(sheet, 'pid'));
      if (!p) { toast('Elige el producto'); return false; }
      const store = val(sheet, 'store');
      const price = num(val(sheet, 'price'));
      if (!store) { toast('Escribe la tienda'); return false; }
      if (!(price > 0)) { toast('Escribe el precio'); return false; }
      await save('products', { ...p, seen: [...(p.seen || []), { id: uid(), date: val(sheet, 'date') || todayISO(), price, store, note: val(sheet, 'note') }] });
      toast('Precio anotado');
    }
  });
}

function renderDetail(id) {
  const p = find('products', id);
  if (!p) return { title: 'No encontrado', html: '<p class="muted">Este producto ya no existe.</p>', back: '#/productos' };
  const st = productStats(p);
  const ch = st.change;
  const points = st.purchases.map((x) => { const d = parseISO(x.date); return { label: `${d.getDate()} ${monthShort(d.getMonth())}`, v: Number(x.price) || 0 }; });

  const html = `
    <div class="row" style="gap:14px;align-items:center">
      ${thumb(p, 'lg', catEmoji(p.category))}
      <div class="grow">
        <div class="bold" style="font-size:20px;line-height:1.2">${esc(p.name)}</div>
        <div class="row" style="gap:6px;margin-top:4px;flex-wrap:wrap"><span class="badge">${catEmoji(p.category)} ${catName(p.category)}</span>${productNeedsBuy(p, st) ? '<span class="badge orange">Por comprar</span>' : ''}</div>
      </div>
    </div>

    <div class="card" style="margin-top:14px">
      <div class="row between">
        <div><div class="muted small">🏠 Tienes en casa</div><div class="bold" style="font-size:24px">${fmtQty(p.stock)} <span class="muted" style="font-size:15px;font-weight:500">${esc(p.unit || 'pz')}</span></div>
        ${Number(p.minStock) > 0 ? `<div class="xs muted">Mínimo deseado: ${fmtQty(p.minStock)}</div>` : ''}</div>
        <div class="stepper" style="height:40px" data-stepper="${p.id}">
          <button type="button" data-step="-1" style="width:44px;height:40px">−</button>
          <span class="val" style="min-width:20px"></span>
          <button type="button" data-step="1" style="width:44px;height:40px">+</button>
        </div>
      </div>
    </div>

    <div class="grid-2" style="margin-top:10px">
      <div class="stat"><div class="label">Último precio</div><div class="value num">${st.lastPrice != null ? money(st.lastPrice) : '—'}</div>
        <div class="hint">${ch == null ? (st.last ? fmtDate(st.last.date) : '') : `<span class="${ch > 0 ? 'neg' : ch < 0 ? 'pos' : ''}">${ch > 0 ? '▲' : ch < 0 ? '▼' : '='} ${Math.abs(ch).toFixed(1)}%</span> vs anterior`}</div></div>
      <div class="stat"><div class="label">Precio promedio</div><div class="value num">${st.avgPrice != null ? money(st.avgPrice) : '—'}</div>
        <div class="hint">${st.minPrice != null ? `mín ${money(st.minPrice)} · máx ${money(st.maxPrice)}` : ''}</div></div>
      <div class="stat"><div class="label">Frecuencia</div><div class="value sm">${st.freq ? freqLabel(st.freq) : '—'}</div>
        <div class="hint">${st.freq ? `≈ cada ${Math.round(st.freq)} días` : 'Necesito 2+ compras'}</div></div>
      <div class="stat"><div class="label">Próxima compra</div><div class="value sm ${st.next && daysFromToday(st.next) < 0 ? 'warn' : ''}">${st.next ? fmtDate(st.next) : '—'}</div>
        <div class="hint">${st.next ? relDays(st.next) : 'Estimación'}</div></div>
    </div>
    <div class="grid-2" style="margin-top:10px">
      <div class="stat"><div class="label">Total gastado</div><div class="value sm num">${money(st.totalSpent)}</div></div>
      <div class="stat"><div class="label">Veces comprado</div><div class="value sm">${st.count}</div><div class="hint">${fmtQty(st.totalQty)} ${esc(p.unit || 'pz')} en total</div></div>
    </div>

    ${storeSection(p)}
    ${onlineSection(p)}

    <div class="section-title">Historial de precios</div>
    <div class="card">${lineChart(points)}</div>

    <div class="section-title">Compras <span class="muted">${st.count}</span></div>
    ${st.count ? `<div class="list">${[...st.purchases].reverse().map((x) => `
      <div class="list-item no-thumb tap" data-purchase="${x.id}">
        <div class="grow"><div class="title" style="font-size:15px">${fmtDate(x.date, true)}</div><div class="sub">${fmtQty(x.qty)} ${esc(p.unit || 'pz')} × ${money(x.price)}${x.store ? ' · ' + esc(x.store) : ''}${x.cardId && cardName(x.cardId) ? ` · 💳 ${esc(cardName(x.cardId))}` : ''}</div></div>
        <div class="trail bold num">${money((Number(x.qty) || 1) * (Number(x.price) || 0))}</div>
      </div>`).join('')}</div>` : '<p class="muted small">Aún no hay compras registradas.</p>'}

    <button class="btn block" style="margin-top:18px" data-buy>${ICONS.cart} Registrar compra</button>
    <div class="btn-row" style="margin-top:10px">
      <button class="btn secondary" data-edit>${ICONS.edit} Editar</button>
      <button class="btn danger" data-del>${ICONS.trash} Eliminar</button>
    </div>
    ${p.notes ? `<p class="muted small" style="margin-top:14px">📝 ${esc(p.notes)}</p>` : ''}
  `;
  return { title: p.name, html, back: '#/productos' };
}

async function step(id, delta) {
  const p = find('products', id);
  if (!p) return;
  p.stock = Math.max(0, round2((Number(p.stock) || 0) + delta));
  await save('products', p);
}

/* ===================== Compra rápida (ticket) ===================== */
export function openQuickPurchase(preselectId) {
  const stores = [...new Set(state.products.flatMap((p) => (p.purchases || []).map((x) => x.store)).filter(Boolean))];
  const lines = [];

  const body = `
    <div class="form-group">
      ${field('Tienda', `<input name="store" list="storeList" placeholder="Opcional" autocomplete="off"><datalist id="storeList">${stores.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>`)}
      ${field('Fecha', `<input type="date" name="date" value="${todayISO()}">`)}
      ${payWithField(state.cards.some((c) => c.id === localStorage.getItem('mf-paywith')) ? localStorage.getItem('mf-paywith') : '')}
    </div>
    <div data-lines></div>
    <button type="button" class="btn secondary block" data-addline>${ICONS.plus} Agregar otro producto</button>
    <div class="ticket-total" style="margin-top:14px"><span>Total</span><span class="num" data-total>$0.00</span></div>
    <p class="faint xs center">Escribe para buscar productos ya registrados; si no existe se creará automáticamente.</p>`;

  openSheet({
    title: 'Registrar compra',
    body,
    onMount(sheet) {
      bindPayWith(sheet);
      const box = sheet.querySelector('[data-lines]');
      const totalEl = sheet.querySelector('[data-total]');
      const updateTotal = () => {
        const t = lines.reduce((a, l) => a + (num(l.el.querySelector('[data-qty]').value) || 0) * (num(l.el.querySelector('[data-price]').value) || 0), 0);
        totalEl.textContent = money(t);
      };

      const addLine = (product) => {
        const l = { key: uid(), productId: product?.id || null, category: 'despensa', unit: product?.unit || 'pz' };
        const el = document.createElement('div');
        el.className = 'ticket-line';
        const st = product ? productStats(product) : null;
        el.innerHTML = `
          <div class="tl-head">
            <label class="tl-media" aria-label="Foto del producto"><span data-media></span>
              <span class="cam"><svg viewBox="0 0 24 24"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg></span>
              <input type="file" accept="image/*" hidden></label>
            <div class="grow" style="min-width:0">
              <input class="name-in" placeholder="Producto (ej. Leche 1L)" value="${esc(product?.name || '')}" autocomplete="off" autocapitalize="sentences">
              <div class="tl-acts"><button type="button" data-photo>Foto</button><button type="button" data-icon>Ícono</button><button type="button" data-paste>Pegar</button><button type="button" data-rmphoto hidden>Quitar foto</button></div>
            </div>
          </div>
          <button type="button" class="rm" aria-label="Quitar">✕</button>
          <div class="grid">
            <div><label>Cantidad</label><input data-qty inputmode="decimal" value="1"></div>
            <div><label>Precio unitario</label><input data-price inputmode="decimal" placeholder="$0.00" value="${st?.lastPrice ?? ''}"></div>
            <div><label>Unidad</label><select data-unit>${UNITS.map((u) => `<option ${u === l.unit ? 'selected' : ''}>${u}</option>`).join('')}</select></div>
          </div>
          <div class="sizerow" data-sizerow hidden><label>📏 Contenido</label><input data-size inputmode="decimal" placeholder="Ej. 1"><select data-sunit>${SIZE_UNITS.map((u) => `<option>${u}</option>`).join('')}</select><span>para comparar precios</span></div>
          <div class="hintline" data-hint></div>
          <div class="catrow" data-cats hidden>${CATEGORIES.map((c) => `<button type="button" data-c="${c[0]}" class="${c[0] === l.category ? 'active' : ''}">${c[2]} ${esc(c[1])}</button>`).join('')}<button type="button" class="add" data-addcat>＋ Nueva</button></div>`;
        l.el = el;
        lines.push(l);
        box.append(el);

        const nameIn = el.querySelector('.name-in');
        const hint = el.querySelector('[data-hint]');
        // ---- Foto o ícono de la línea ----
        const mediaEl = el.querySelector('[data-media]');
        const fileIn = el.querySelector('.tl-media input');
        const rmPhoto = el.querySelector('[data-rmphoto]');
        l.blob = null; l.emoji = null; l.removed = false;
        const current = () => (l.productId ? find('products', l.productId) : null);
        const renderMedia = () => {
          const p = current();
          let html;
          if (l.blob) html = `<img src="${URL.createObjectURL(l.blob)}" alt="">`;
          else if (!l.removed && !l.emoji && p?.imageId) html = `<img data-img="${esc(p.imageId)}" alt="">`;
          else html = esc(l.emoji || p?.emoji || catEmoji(p?.category || l.category));
          mediaEl.innerHTML = html;
          hydrateImages(mediaEl);
          rmPhoto.hidden = !(l.blob || (!l.removed && !l.emoji && p?.imageId));
        };
        l.renderMedia = renderMedia;
        const editPhoto = async (f) => {
          const blob = await openImageEditor(f);
          if (blob) { l.blob = blob; l.emoji = null; l.removed = false; renderMedia(); }
        };
        fileIn.addEventListener('change', () => { const f = fileIn.files?.[0]; fileIn.value = ''; if (f) editPhoto(f); });
        el.querySelector('[data-photo]').addEventListener('click', () => fileIn.click());
        el.querySelector('[data-paste]').addEventListener('click', async () => {
          try { await editPhoto(await imageFromClipboard()); } catch (e) { toast(e.message); }
        });
        el.querySelector('[data-icon]').addEventListener('click', async () => {
          const e = await pickEmoji(l.emoji || current()?.emoji);
          if (e) { l.emoji = e; l.blob = null; if (current()?.imageId) l.removed = true; renderMedia(); }
        });
        rmPhoto.addEventListener('click', () => { l.blob = null; if (current()?.imageId) l.removed = true; renderMedia(); });
        const cats = el.querySelector('[data-cats]');
        let sug = null;
        // ---- Contenido (para comparar precios): se pide en productos nuevos o que aún no lo tienen ----
        const sizeRow = el.querySelector('[data-sizerow]');
        const sizeIn = el.querySelector('[data-size]');
        const sunitIn = el.querySelector('[data-sunit]');
        l.sizeTouched = false;
        sizeIn.addEventListener('input', () => { l.sizeTouched = true; });
        sunitIn.addEventListener('change', () => { l.sizeTouched = true; });
        const refreshSize = () => {
          const p = current();
          const named = sizeFromText(nameIn.value);
          const has = p && Number(p.size) > 0;
          sizeRow.hidden = !nameIn.value.trim() || has;
          if (!l.sizeTouched) {
            sizeIn.value = named ? named.size : '';
            if (named) sunitIn.value = named.unit;
          }
        };
        l.refreshSize = refreshSize;

        const refreshHint = () => {
          const p = l.productId ? find('products', l.productId) : null;
          if (p) {
            const s = productStats(p);
            hint.innerHTML = `<span>${thumbMini(p)} 🏠 En casa: ${fmtQty(p.stock)} ${esc(p.unit || 'pz')}</span>${s.lastPrice != null ? `<span>· Último: ${money(s.lastPrice)}</span>` : ''}`;
            cats.hidden = true;
          } else if (nameIn.value.trim()) {
            hint.innerHTML = '<span class="tagnew">＋ Producto nuevo</span><span>Elige categoría:</span>';
            cats.hidden = false;
          } else { hint.innerHTML = ''; cats.hidden = true; }
          refreshSize();
        };
        const closeSug = () => { sug?.remove(); sug = null; };
        const choose = (p) => {
          l.productId = p.id; l.unit = p.unit || 'pz';
          if (!l.blob && !l.emoji) { l.removed = false; }
          nameIn.value = p.name;
          renderMedia();
          const s = productStats(p);
          if (s.lastPrice != null) el.querySelector('[data-price]').value = s.lastPrice;
          el.querySelector('[data-unit]').value = l.unit;
          closeSug(); refreshHint(); updateTotal();
          el.querySelector('[data-qty]').focus();
          el.querySelector('[data-qty]').select();
        };
        nameIn.addEventListener('input', () => {
          const q = normalize(nameIn.value);
          const exact = state.products.find((p) => normalize(p.name) === q);
          const prevId = l.productId;
          l.productId = exact ? exact.id : null;
          if (prevId !== l.productId) renderMedia();
          closeSug();
          if (q.length >= 1) {
            const matches = state.products.filter((p) => normalize(p.name).includes(q)).slice(0, 6);
            if (matches.length && !(matches.length === 1 && exact)) {
              sug = document.createElement('div');
              sug.className = 'suggest';
              sug.innerHTML = matches.map((p) => `<button type="button" data-id="${p.id}">${thumb(p, '', catEmoji(p.category))}<span class="grow">${esc(p.name)}</span><span class="muted small">${productStats(p).lastPrice != null ? money(productStats(p).lastPrice) : ''}</span></button>`).join('');
              sug.querySelectorAll('button').forEach((b) => b.addEventListener('mousedown', (e) => e.preventDefault()));
              sug.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => choose(find('products', b.dataset.id))));
              el.append(sug);
              hydrateImages(sug);
            }
          }
          refreshHint();
        });
        nameIn.addEventListener('blur', () => setTimeout(closeSug, 150));
        el.querySelector('.rm').addEventListener('click', () => {
          if (lines.length === 1) { nameIn.value = ''; l.productId = null; refreshHint(); return; }
          lines.splice(lines.indexOf(l), 1); el.remove(); updateTotal();
        });
        el.querySelectorAll('[data-qty],[data-price]').forEach((x) => x.addEventListener('input', updateTotal));
        el.querySelector('[data-unit]').addEventListener('change', (e) => { l.unit = e.target.value; });
        const bindCats = () => cats.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => {
          l.category = b.dataset.c;
          cats.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('active', x === b));
          renderMedia();
        }));
        bindCats();
        cats.querySelector('[data-addcat]').addEventListener('click', async () => {
          const id = await openCategories();
          if (!id) return;
          l.category = id;
          const c = CATEGORIES.find((x) => x[0] === id);
          const nb = document.createElement('button');
          nb.type = 'button'; nb.dataset.c = id; nb.textContent = `${c[2]} ${c[1]}`;
          cats.querySelector('[data-addcat]').before(nb);
          cats.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('active', x === nb));
          nb.addEventListener('click', () => { l.category = id; cats.querySelectorAll('[data-c]').forEach((x) => x.classList.toggle('active', x === nb)); renderMedia(); });
          renderMedia();
        });
        refreshHint(); updateTotal(); renderMedia();
        if (!product) setTimeout(() => nameIn.focus(), 350);
      };

      addLine(preselectId ? find('products', preselectId) : null);
      sheet.querySelector('[data-addline]').addEventListener('click', () => addLine(null));
    },
    async onSave(sheet) {
      const store = val(sheet, 'store');
      const date = val(sheet, 'date') || todayISO();
      const payWith = ['', '__new'].includes(val(sheet, 'payWith')) ? '' : val(sheet, 'payWith');
      localStorage.setItem('mf-paywith', payWith);
      const valid = lines.filter((l) => l.el.querySelector('.name-in').value.trim());
      if (!valid.length) { toast('Agrega al menos un producto'); return false; }
      let created = 0;
      for (const l of valid) {
        const name = l.el.querySelector('.name-in').value.trim();
        const qty = num(l.el.querySelector('[data-qty]').value) || 1;
        const price = num(l.el.querySelector('[data-price]').value);
        const unit = l.el.querySelector('[data-unit]').value;
        const purchase = { id: uid(), date, qty, price, store, ...(payWith ? { cardId: payWith } : {}) };
        const sizeRowEl = l.el.querySelector('[data-sizerow]');
        const size = !sizeRowEl.hidden ? num(l.el.querySelector('[data-size]').value) : 0;
        const sizeUnit = l.el.querySelector('[data-sunit]').value;
        let p = l.productId ? find('products', l.productId) : state.products.find((x) => normalize(x.name) === normalize(name));
        const newImage = l.blob ? await saveImage(l.blob) : null;
        let oldImage = null;
        if (p) {
          p = { ...p, unit, stock: round2((Number(p.stock) || 0) + qty), purchases: [...(p.purchases || []), purchase] };
          if (newImage || l.removed) { oldImage = p.imageId || null; p.imageId = newImage; }
          if (l.emoji) p.emoji = l.emoji;
          if (size > 0 && !(Number(p.size) > 0)) { p.size = size; p.sizeUnit = sizeUnit; }
        } else {
          p = { name, category: l.category, unit, stock: qty, minStock: 0, emoji: l.emoji || catEmoji(l.category), imageId: newImage, purchases: [purchase], ...(size > 0 ? { size, sizeUnit } : {}) };
          created++;
        }
        await save('products', p);
        if (oldImage && oldImage !== p.imageId) await deleteImage(oldImage);
      }
      toast(`${valid.length} producto${valid.length > 1 ? 's' : ''} registrado${valid.length > 1 ? 's' : ''}${created ? ` (${created} nuevo${created > 1 ? 's' : ''})` : ''}`);
    }
  });
}
/** Productos a los que les falta el contenido (ni en el campo ni en el nombre). */
const missingSize = () => state.products.filter((p) => !(Number(p.size) > 0) && !sizeFromText(p.name));

/** Hoja para poner el contenido a varios productos de una vez. */
export function openSizes() {
  const list = missingSize().sort((a, b) => a.name.localeCompare(b.name, 'es'));
  if (!list.length) { toast('Todos tus productos ya tienen contenido 👌'); return; }
  openSheet({
    title: 'Contenido de productos',
    body: `<p class="small muted" style="margin:0 4px 10px">Mira el empaque: cuánto trae (litros, gramos, piezas…). Deja vacío lo que no sepas.</p>
      <div class="list">${list.map((p) => `<div class="list-item size-item" data-pid="${p.id}">
        ${thumb(p, '', catEmoji(p.category))}
        <div class="grow" style="min-width:0"><div class="title ellipsis" style="font-size:15px">${esc(p.name)}</div>
          <div class="row" style="gap:6px;margin-top:6px"><input data-size inputmode="decimal" placeholder="Ej. 1"><select data-sunit>${SIZE_UNITS.map((u) => `<option ${u === (p.unit === 'kg' ? 'kg' : p.unit === 'L' ? 'L' : '') ? 'selected' : ''}>${u}</option>`).join('')}</select></div></div>
      </div>`).join('')}</div>`,
    onMount(sheet) { hydrateImages(sheet); },
    async onSave(sheet) {
      let n = 0;
      for (const row of sheet.querySelectorAll('[data-pid]')) {
        const size = num(row.querySelector('[data-size]').value);
        if (!(size > 0)) continue;
        const p = find('products', row.dataset.pid);
        if (!p) continue;
        await save('products', { ...p, size, sizeUnit: row.querySelector('[data-sunit]').value });
        n++;
      }
      toast(n ? `📏 Contenido guardado en ${n} producto${n === 1 ? '' : 's'}` : 'Sin cambios');
    }
  });
}
const thumbMini = (p) => (p.emoji && !p.imageId ? p.emoji : '');

/* ===================== Formulario de producto ===================== */
export function openProductForm(existing) {
  const p = existing ? structuredClone(existing) : { category: 'despensa', unit: 'pz', stock: 0, minStock: 0, purchases: [] };
  openSheet({
    title: existing ? 'Editar producto' : 'Nuevo producto',
    body: `
      ${photoPickerHTML(p, catEmoji(p.category))}
      <div class="form-group">
        ${field('Nombre', `<input name="name" placeholder="Ej. Leche entera 1L" value="${esc(p.name || '')}" autocomplete="off">`)}
        ${field('Categoría', `<select name="category">${catOptions(p.category)}</select>`)}
        ${field('Unidad', `<select name="unit">${UNITS.map((u) => `<option ${u === p.unit ? 'selected' : ''}>${u}</option>`).join('')}</select>`)}
        ${field('📏 Contenido', `<div class="row" style="gap:6px;justify-content:flex-end"><input name="size" inputmode="decimal" placeholder="Ej. 1.4" value="${p.size ?? ''}" style="width:70px;text-align:right"><select name="sizeUnit">${SIZE_UNITS.map((u) => `<option ${u === (p.sizeUnit || 'L') ? 'selected' : ''}>${u}</option>`).join('')}</select></div>`)}
      </div>
      <div class="form-hint">El contenido (1.4 L, 900 g, 80 pz…) permite comparar el precio por litro o kilo y buscar similares más baratos.</div>
      <div class="form-group">
        ${field('Vigilar precio en línea', `<label class="switch"><input type="checkbox" name="watch" ${p.watch === false ? '' : 'checked'}><span></span></label>`)}
        ${field('Buscar como', `<input name="watchQuery" placeholder="Igual que el nombre" value="${esc(p.watchQuery || '')}" autocomplete="off">`)}
      </div>
      <div class="form-hint">El robot busca este producto en Walmart, Bodega Aurrera, Chedraui, Costco y Amazon. Cambia "Buscar como" si no lo encuentra (ej. "Suavitel primavera 850 ml").</div>
      <div class="form-group">
        ${field('🏠 En casa', `<input name="stock" inputmode="decimal" value="${p.stock ?? 0}">`)}
        ${field('Mínimo deseado', `<input name="minStock" inputmode="decimal" value="${p.minStock ?? 0}">`)}
      </div>
      <div class="form-hint">Cuando lo que tienes en casa llegue al mínimo, el producto aparecerá en "Por comprar".</div>
      ${!existing ? `<div class="form-label">Primera compra (opcional)</div>
      <div class="form-group">
        ${field('Precio unitario', '<input name="price" inputmode="decimal" placeholder="$0.00">')}
        ${field('Fecha', `<input type="date" name="date" value="${todayISO()}">`)}
      </div>` : ''}
      <div class="form-group"><div class="field stacked"><label>Notas</label><textarea name="notes" rows="2" placeholder="Marca, presentación, dónde conviene comprarlo…">${esc(p.notes || '')}</textarea></div></div>`,
    onMount(sheet) {
      sheet._picker = bindPhotoPicker(sheet, p);
      // Si el nombre trae el contenido ("Detergente 5kg"), se llena solo mientras no lo escribas a mano.
      const sizeIn = sheet.querySelector('[name=size]'), sunit = sheet.querySelector('[name=sizeUnit]');
      let touched = !!sizeIn.value;
      sizeIn.addEventListener('input', () => { touched = true; });
      sheet.querySelector('[name=name]').addEventListener('input', (e) => {
        if (touched) return;
        const z = sizeFromText(e.target.value);
        sizeIn.value = z ? z.size : '';
        if (z) sunit.value = z.unit;
      });
      const sel = sheet.querySelector('[name=category]');
      let prev = sel.value;
      sel.addEventListener('change', async () => {
        if (sel.value !== '__new') { prev = sel.value; return; }
        const id = await openCategories();
        sel.innerHTML = catOptions(id || prev);
        prev = sel.value;
      });
    },
    async onSave(sheet) {
      const name = val(sheet, 'name');
      if (!name) { toast('Escribe el nombre del producto'); return false; }
      const picker = sheet._picker;
      const imageId = await picker.commit();
      const old = picker.oldToDelete;
      const category = val(sheet, 'category');
      const obj = {
        ...p, name, category, unit: val(sheet, 'unit'),
        stock: num(val(sheet, 'stock')), minStock: num(val(sheet, 'minStock')),
        notes: val(sheet, 'notes'), imageId,
        size: num(val(sheet, 'size')) || null, sizeUnit: val(sheet, 'sizeUnit'),
        watch: sheet.querySelector('[name=watch]').checked, watchQuery: val(sheet, 'watchQuery'),
        emoji: picker.emoji && picker.emoji !== '📷' ? picker.emoji : catEmoji(category)
      };
      if (!existing && num(val(sheet, 'price'))) {
        obj.purchases = [{ id: uid(), date: val(sheet, 'date') || todayISO(), qty: obj.stock || 1, price: num(val(sheet, 'price')), store: '' }];
      }
      await save('products', obj);
      if (old) await deleteImage(old);
      toast(existing ? 'Cambios guardados' : 'Producto agregado');
    }
  });
}

/* ===================== Vista ===================== */
export function render({ id }) {
  if (id) {
    const d = renderDetail(id);
    return {
      ...d,
      mount(root) {
        const p = find('products', id);
        if (!p) return;
        root.querySelectorAll('[data-stepper] [data-step]').forEach((b) => b.addEventListener('click', () => step(id, Number(b.dataset.step))));
        root.querySelector('[data-buy]').addEventListener('click', () => openQuickPurchase(id));
        root.querySelector('[data-seen]')?.addEventListener('click', () => openSeenPrice(p));
        root.querySelectorAll('[data-seenid]').forEach((el) => el.addEventListener('click', async () => {
          const r = await actionSheet('Precio visto', [{ label: 'Eliminar este precio', value: 'del', destructive: true }]);
          if (r === 'del') { await save('products', { ...p, seen: (p.seen || []).filter((y) => y.id !== el.dataset.seenid) }); toast('Precio eliminado'); }
        }));
        root.querySelector('[data-edit]').addEventListener('click', () => openProductForm(p));
        root.querySelector('[data-edit2]')?.addEventListener('click', () => openProductForm(p));
        root.querySelectorAll('[data-offer]').forEach((el) => el.addEventListener('click', () => openOffer(p, el.dataset.offer)));
        root.querySelector('[data-watch-on]')?.addEventListener('click', async () => { await save('products', { ...p, watch: true }); toast('Se vigilará en la próxima vuelta del robot'); });
        root.querySelector('[data-del]').addEventListener('click', async () => {
          if (await confirmSheet({ title: `¿Eliminar "${p.name}"?`, message: 'Se borrará el producto y su historial de compras.' })) {
            await remove('products', id); location.hash = '#/productos'; toast('Producto eliminado');
          }
        });
        root.querySelectorAll('[data-purchase]').forEach((el) => el.addEventListener('click', async () => {
          const r = await actionSheet('Registro de compra', [{ label: 'Eliminar este registro', value: 'del', destructive: true }]);
          if (r === 'del') {
            const x = p.purchases.find((y) => y.id === el.dataset.purchase);
            p.purchases = p.purchases.filter((y) => y.id !== el.dataset.purchase);
            p.stock = Math.max(0, round2((Number(p.stock) || 0) - (Number(x?.qty) || 0)));
            await save('products', p); toast('Registro eliminado');
          }
        }));
      }
    };
  }
  return {
    title: 'Productos',
    html: renderList(),
    actions: `<button class="icon-btn filled" data-newprod aria-label="Nuevo producto">${ICONS.plus}</button>`,
    fab: () => openQuickPurchase(),
    mount(root) {
      root.querySelector('[data-quick]')?.addEventListener('click', () => openQuickPurchase());
      root.querySelector('[data-sizes]')?.addEventListener('click', () => openSizes());
      root.querySelectorAll('[data-open]').forEach((el) => el.addEventListener('click', (e) => {
        if (e.target.closest('[data-stepper]')) return;
        location.hash = `#/productos/${el.dataset.open}`;
      }));
      root.querySelectorAll('[data-stepper] [data-step]').forEach((b) => b.addEventListener('click', (e) => {
        e.stopPropagation();
        step(b.closest('[data-stepper]').dataset.stepper, Number(b.dataset.step));
      }));
      root.querySelectorAll('[data-cat]').forEach((b) => b.addEventListener('click', () => { catFilter = b.dataset.cat; window.dispatchEvent(new Event('rerender')); }));
      const activeChip = root.querySelector('.chips .chip.active');
      if (activeChip && catFilter !== 'todos') { const row = activeChip.parentElement; row.style.scrollBehavior = 'auto'; row.scrollLeft = activeChip.offsetLeft - row.clientWidth / 2 + activeChip.offsetWidth / 2; row.style.scrollBehavior = ''; }
      root.querySelector('[data-newcat]')?.addEventListener('click', async () => { const id = await openCategories(); if (id) catFilter = id; window.dispatchEvent(new Event('rerender')); });
      const search = root.querySelector('[data-search]');
      const applySearch = () => {
        searchText = search.value;
        const q = normalize(searchText);
        root.querySelectorAll('[data-list] [data-name]').forEach((el) => { el.hidden = q && !el.dataset.name.includes(q); });
      };
      search?.addEventListener('input', applySearch);
      if (search) applySearch();
    },
    topMount(top) { top.querySelector('[data-newprod]')?.addEventListener('click', () => openProductForm()); }
  };
}

