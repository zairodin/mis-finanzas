// Robot de precios de Mis Finanzas.
// Lee los productos de la cuenta, busca cada uno en las tiendas, elige el resultado que corresponde
// y guarda precio + historial en la nube (colección "offers"). La app los usa en el comparador y para avisar ofertas.
//
// Uso:  node robot/robot.mjs --stores chedraui,costco,amazon      (lo corre GitHub cada pocas horas)
//       node robot/robot.mjs --stores walmart,bodega              (lo corre tu PC: esas tiendas bloquean la nube)
//       node robot/robot.mjs --stores walmart --dry               (prueba: muestra resultados sin guardar)
// Necesita la llave del robot en la variable ROBOT_TOKEN o en robot/.env (ROBOT_TOKEN=...).
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { STORES, Blocked } from './stores.mjs';
import { score, weights, queryOf, fallbackQueries, genericWords, similars, typeWords, tokens, productSize, sizeOf, AUTO_OK } from './match.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? def : (process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[i + 1] : true); };
const DRY = !!arg('dry', false);
const ONLY = String(arg('stores', Object.keys(STORES).join(','))).split(',').map((s) => s.trim()).filter((s) => STORES[s]);
const PAUSE = Number(arg('pause', 2500));
const HISTORY_MAX = 180;

// Configuración: dirección pública de Supabase (la misma de la app) + llave del robot.
const cfg = readFileSync(join(HERE, '../js/config.js'), 'utf8');
const SUPABASE_URL = cfg.match(/SUPABASE_URL\s*=\s*'([^']+)'/)[1].replace(/\/$/, '');
const SUPABASE_KEY = cfg.match(/SUPABASE_KEY\s*=\s*'([^']+)'/)[1];
let TOKEN = process.env.ROBOT_TOKEN || '';
if (!TOKEN && existsSync(join(HERE, '.env'))) TOKEN = readFileSync(join(HERE, '.env'), 'utf8').match(/ROBOT_TOKEN\s*=\s*(\S+)/)?.[1] || '';
if (!TOKEN) { console.error('Falta la llave del robot (ROBOT_TOKEN).'); process.exit(1); }

async function rpc(fn, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_token: TOKEN, ...body })
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Supabase ${fn}: ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const today = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10); // hora del centro de México
const brief = (x) => x && { id: x.id, title: x.title, price: x.price, listPrice: x.listPrice || 0, url: x.url, img: x.img };

async function main() {
  const rows = await rpc('robot_state', {});
  const products = rows.filter((r) => r.collection === 'products' && r.data);
  const offers = new Map(rows.filter((r) => r.collection === 'offers' && r.data).map((r) => [`${r.user_id}|${r.id}`, r.data]));
  const watched = products.filter((r) => r.data.watch !== false && r.data.name);
  console.log(`${watched.length} productos vigilados · tiendas: ${ONLY.join(', ')}${DRY ? ' · prueba (no guarda)' : ''}`);

  const out = [];
  // Productos borrados o sin vigilancia: quitar sus precios de estas tiendas.
  const alive = new Set(watched.map((r) => `${r.user_id}|${r.id}`));
  for (const [k, d] of offers) {
    const [uid] = k.split('|');
    if (ONLY.includes(d.store) && !alive.has(`${uid}|${d.productId}`)) out.push({ user_id: uid, id: k.split('|')[1], data: null, deleted: true });
  }

  await Promise.all(ONLY.map(async (key) => {
    const store = STORES[key];
    const cache = new Map();
    const search = async (q) => {
      if (!cache.has(q)) { cache.set(q, await store.search(q)); await sleep(PAUSE + Math.random() * 1500); }
      return cache.get(q);
    };
    for (const r of watched) {
      const p = r.data;
      const id = `${p.id}:${key}`;
      const prev = offers.get(`${r.user_id}|${id}`) || null;
      const link = p.links?.[key];
      if (link === 'none') { if (prev) out.push({ user_id: r.user_id, id, data: null, deleted: true }); continue; }
      const query = queryOf(p);
      const data = { productId: p.id, store: key, storeName: store.name, query, history: prev?.history || [], checkedAt: new Date().toISOString() };
      try {
        let results = await search(query);
        for (const fq of fallbackQueries(p)) { if (results.length) break; results = await search(fq); }
        const ws = weights(p, results);
        const ranked = results.map((x) => ({ ...x, score: score(p, x, ws) })).sort((a, b) => b.score - a.score);
        let item = null;
        if (link?.id) {
          item = results.find((x) => x.id === link.id);
          if (!item && link.title) item = (await search(link.title)).find((x) => x.id === link.id);
          data.match = link.kind === 'similar' ? 'similar' : 'manual';
          if (!item) { data.item = prev?.item || { id: link.id, title: link.title, price: 0 }; data.error = 'No apareció hoy en la tienda (quizá agotado)'; }
        } else if (ranked[0] && ranked[0].score >= AUTO_OK) {
          item = ranked[0]; data.match = 'auto'; data.score = ranked[0].score;
        } else {
          // No está el mismo producto: buscar similares (mismo tipo, tamaño parecido y tu rango de precio).
          let generic = genericWords(p, ws);
          const size = productSize(p);
          const amount = !size ? '' : size.base === 'L' && size.amount < 1 ? `${Math.round(size.amount * 1000)} ml` : size.base === 'kg' && size.amount < 1 ? `${Math.round(size.amount * 1000)} g` : `${size.amount} ${size.base}`;
          const tw = typeWords(p, generic);
          let pool = results;
          if (tw.length) {
            let extra = await search(`${tw.join(' ')} ${amount}`.trim());
            if (!extra.length && tw.length > 1) extra = await search(tw[0]); // "higienico sublime" no da nada → "higienico"
            pool = [...results, ...extra];
            // Con la búsqueda por tipo se sabe mejor qué palabras son genéricas (aparecen en varias marcas).
            if (!generic.length && extra.length) {
              const sets = extra.map((x) => new Set(tokens(x.title)));
              generic = tokens(p.watchQuery || p.name).filter((w) => sets.filter((st) => st.has(w)).length >= 2).slice(0, 4);
            }
          }
          const sims = similars(p, pool, generic, 3);
          if (sims.length) {
            item = sims[0]; data.match = 'similar'; data.equivPrice = sims[0].sized ? sims[0].equivPrice : 0;
            data.similars = sims.map((x) => ({ ...brief(x), equivPrice: x.sized ? x.equivPrice : 0 }));
          } else data.match = ranked.length ? 'pending' : 'none';
          if (!size) data.needSize = true;
        }
        data.candidates = ranked.slice(0, 8).map((x) => ({ ...brief(x), score: x.score }));
        if (item) {
          data.item = brief(item);
          if (data.match === 'similar' && !data.equivPrice) {
            const a = productSize(p); const b = sizeOf(item.title);
            if (a && b && a.base === b.base) data.equivPrice = Math.round((item.price / b.amount) * a.amount * 100) / 100;
          }
          const h = data.history.filter((x) => x[0] !== today() && x[2] === item.id).slice(-(HISTORY_MAX - 1));
          h.push([today(), item.price, item.id]);
          data.history = h;
        }
      } catch (e) {
        if (e instanceof Blocked) { console.warn(`${store.name}: ${e.message}. Se intenta en la próxima vuelta.`); return; }
        console.warn(`${store.name} · ${p.name}: ${e.message}`);
        if (!prev) continue;
        Object.assign(data, prev, { checkedAt: data.checkedAt, error: e.message });
      }
      out.push({ user_id: r.user_id, id, data });
      const i = data.item;
      console.log(`${store.name.padEnd(15)} ${p.name.slice(0, 32).padEnd(32)} → ${data.match.padEnd(7)} ${i ? `${data.equivPrice ? `≈$${data.equivPrice} ` : ''}$${i.price}${i.listPrice ? ` (antes $${i.listPrice})` : ''} · ${i.title.slice(0, 60)}` : (data.candidates?.[0] ? `mejor: ${data.candidates[0].score} ${data.candidates[0].title.slice(0, 50)}` : 'sin resultados')}`);
    }
  }));

  if (DRY) { console.log(`(prueba) ${out.length} filas sin guardar`); return; }
  for (let i = 0; i < out.length; i += 100) await rpc('robot_put', { p_rows: out.slice(i, i + 100) });
  console.log(`Guardadas ${out.length} filas.`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
