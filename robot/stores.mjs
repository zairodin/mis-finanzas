// Lectores de precios por tienda. Cada uno busca un texto y devuelve
// [{ id, title, price, listPrice, url, img }] (precios en MXN, listPrice = "antes" si hay oferta).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const HEADERS = { 'User-Agent': UA, 'Accept-Language': 'es-MX,es;q=0.9', Accept: 'text/html,application/json;q=0.9,*/*;q=0.8' };

export class Blocked extends Error {}

async function get(url) {
  const res = await fetch(url, { headers: HEADERS, redirect: 'follow', signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  if (res.status === 403 || res.status === 412 || res.status === 429 || /Verify Your Identity|suspicious-traffic|api-services-support@amazon|captcha/i.test(text.slice(0, 20000)) && text.length < 60000) {
    throw new Blocked(`bloqueado (HTTP ${res.status})`);
  }
  if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
  return text;
}
const money = (s) => {
  if (typeof s === 'number') return s;
  const m = String(s || '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return m ? Number(m[0]) : 0;
};
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

/* ---------- Walmart y Bodega Aurrera (misma plataforma) ---------- */
function nextData(html) {
  const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) throw new Error('página sin datos');
  const out = [];
  const seen = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (o.name && o.priceInfo && (o.usItemId || o.id)) {
      const id = String(o.usItemId || o.id);
      if (!seen.has(id) && !o.isSponsoredFlag) {
        seen.add(id);
        out.push({
          id, title: decode(o.name),
          price: money(o.priceInfo.linePrice || o.priceInfo.currentPrice?.price || o.price),
          listPrice: money(o.priceInfo.wasPrice) || 0,
          url: o.canonicalUrl || '', img: o.image || o.imageInfo?.thumbnailUrl || '',
          available: o.availabilityStatusV2?.value !== 'OUT_OF_STOCK'
        });
      }
      return;
    }
    for (const v of Object.values(o)) walk(v);
  };
  walk(JSON.parse(m[1]));
  return out;
}
const walmartLike = (base) => async (q) => nextData(await get(`${base}/search?q=${encodeURIComponent(q)}`))
  .map((x) => ({ ...x, url: x.url ? base + x.url.split('?')[0] : '' }));

/* ---------- Chedraui (VTEX) ---------- */
async function chedraui(q) {
  const t = await get(`https://www.chedraui.com.mx/api/catalog_system/pub/products/search?ft=${encodeURIComponent(q)}&_from=0&_to=19`);
  return JSON.parse(t).map((p) => {
    const it = p.items?.[0] || {};
    const off = it.sellers?.[0]?.commertialOffer || {};
    return {
      id: String(p.productId), title: decode(p.productName),
      price: Number(off.Price) || 0, listPrice: Number(off.ListPrice) > Number(off.Price) ? Number(off.ListPrice) : 0,
      url: p.link || '', img: it.images?.[0]?.imageUrl || '', available: (off.AvailableQuantity ?? 1) > 0
    };
  });
}

/* ---------- Costco ---------- */
async function costco(q) {
  const t = await get(`https://www.costco.com.mx/rest/v2/mexico/products/search?query=${encodeURIComponent(q)}&pageSize=20&fields=FULL`);
  return (JSON.parse(t).products || []).map((p) => ({
    id: String(p.code), title: decode(p.name),
    price: Number(p.price?.value) || 0,
    listPrice: Number(p.basePrice?.value) > Number(p.price?.value) ? Number(p.basePrice.value) : 0,
    url: p.url ? 'https://www.costco.com.mx' + p.url : '',
    img: p.images?.[0]?.url ? (p.images[0].url.startsWith('http') ? p.images[0].url : 'https://www.costco.com.mx' + p.images[0].url) : '',
    available: p.stock?.stockLevelStatus !== 'outOfStock'
  }));
}

/* ---------- Amazon México ---------- */
async function amazon(q) {
  const html = await get(`https://www.amazon.com.mx/s?k=${encodeURIComponent(q)}`);
  const starts = [...html.matchAll(/<div[^>]*data-asin="([A-Z0-9]{10})"[^>]*data-component-type="s-search-result"/g)];
  const out = [];
  for (let i = 0; i < starts.length; i++) {
    const asin = starts[i][1];
    const chunk = html.slice(starts[i].index, starts[i + 1]?.index ?? starts[i].index + 40000);
    if (/AdHolder|Anuncio patrocinado|puis-sponsored/i.test(chunk)) continue;
    const title = decode(chunk.match(/<h2[^>]*aria-label="([^"]+)"/)?.[1] || chunk.match(/<h2[^>]*>\s*(?:<[^>]+>\s*)*([^<]{6,})</)?.[1]);
    const prices = [...chunk.matchAll(/<span class="a-offscreen">([^<]+)<\/span>/g)].map((m) => money(m[1]));
    const list = chunk.match(/a-text-price"[^>]*>\s*<span class="a-offscreen">([^<]+)</)?.[1];
    const img = chunk.match(/class="s-image"[^>]*src="([^"]+)"/)?.[1] || '';
    if (!asin || !title || !prices[0]) continue;
    out.push({ id: asin, title, price: prices[0], listPrice: list && money(list) > prices[0] ? money(list) : 0, url: `https://www.amazon.com.mx/dp/${asin}`, img, available: true });
  }
  return out;
}

export const STORES = {
  walmart: { name: 'Walmart', search: walmartLike('https://www.walmart.com.mx') },
  bodega: { name: 'Bodega Aurrera', search: walmartLike('https://despensa.bodegaaurrera.com.mx') },
  chedraui: { name: 'Chedraui', search: chedraui },
  costco: { name: 'Costco', search: costco },
  amazon: { name: 'Amazon', search: amazon }
};
