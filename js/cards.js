// Diseño visual de tarjetas: la app reconoce la tarjeta por su nombre ("BBVA Azul", "Nu", "LikeU"…)
// y la dibuja con los colores de su banco. Sin imágenes externas: funciona sin internet.
import { esc, normalize } from './utils.js';

// [id, nombre, banco (texto de la marca), fondo, color del texto, red, palabras para reconocerla (*palabra = genérica del banco)]
const CATALOG = [
  ['bbva-azul', 'BBVA Azul', 'BBVA', 'linear-gradient(135deg,#072146 0%,#1464d2 100%)', '#fff', 'visa', ['bbva azul', 'azul bbva', '*bbva']],
  ['bbva-oro', 'BBVA Oro', 'BBVA', 'linear-gradient(135deg,#8a6420 0%,#e4c46e 55%,#a7802e 100%)', '#1b1404', 'visa', ['bbva oro', 'oro bbva']],
  ['bbva-platinum', 'BBVA Platinum', 'BBVA', 'linear-gradient(135deg,#55595f 0%,#c9cdd3 55%,#6c7077 100%)', '#111', 'visa', ['bbva platinum', 'platinum bbva']],
  ['bbva-infinite', 'BBVA Infinite', 'BBVA', 'linear-gradient(135deg,#0b0b0d 0%,#2b2f36 100%)', '#e9e9ea', 'visa', ['bbva infinite']],
  ['bbva-educacion', 'BBVA Educación', 'BBVA', 'linear-gradient(135deg,#00a6a0 0%,#1464d2 100%)', '#fff', 'visa', ['bbva educacion']],
  ['nu', 'Nu', 'nu', 'linear-gradient(135deg,#5b0a9c 0%,#8a1ee3 100%)', '#fff', 'mastercard', ['nu', 'nubank', 'nu mexico', 'tarjeta nu']],
  ['banamex-clasica', 'Banamex Clásica', 'Banamex', 'linear-gradient(135deg,#0a2a5c 0%,#1d5fae 100%)', '#fff', 'visa', ['banamex clasica', 'citibanamex clasica', '*banamex', '*citibanamex']],
  ['banamex-oro', 'Banamex Oro', 'Banamex', 'linear-gradient(135deg,#8c6b26 0%,#dcc27c 60%,#9e7d33 100%)', '#1b1404', 'visa', ['banamex oro', 'citibanamex oro']],
  ['banamex-simplicity', 'Banamex Simplicity', 'Banamex', 'linear-gradient(135deg,#00a7b5 0%,#2b6fd6 100%)', '#fff', 'mastercard', ['simplicity']],
  ['banamex-costco', 'Costco Banamex', 'COSTCO', 'linear-gradient(135deg,#005daa 0%,#1b78c9 60%,#e31837 100%)', '#fff', 'mastercard', ['costco']],
  ['banamex-joy', 'Banamex Joy', 'Banamex', 'linear-gradient(135deg,#ff5b7e 0%,#ffb13b 100%)', '#fff', 'mastercard', ['joy']],
  ['santander-likeu', 'Santander LikeU', 'Santander', 'linear-gradient(135deg,#b80000 0%,#ec0000 50%,#ff5a3c 100%)', '#fff', 'mastercard', ['likeu', 'like u']],
  ['santander-free', 'Santander Free', 'Santander', 'linear-gradient(135deg,#1c1c1c 0%,#ec0000 140%)', '#fff', 'visa', ['santander free']],
  ['santander-oro', 'Santander Oro', 'Santander', 'linear-gradient(135deg,#8a6420 0%,#e0c06a 60%,#a7802e 100%)', '#1b1404', 'visa', ['santander oro']],
  ['santander', 'Santander', 'Santander', 'linear-gradient(135deg,#c10000 0%,#ec0000 100%)', '#fff', 'visa', ['*santander']],
  ['hsbc-2now', 'HSBC 2Now', 'HSBC', 'linear-gradient(135deg,#db0011 0%,#7a0010 100%)', '#fff', 'visa', ['2now', '2 now']],
  ['hsbc-zero', 'HSBC Zero', 'HSBC', 'linear-gradient(135deg,#2e2e2e 0%,#5a5a5a 100%)', '#fff', 'visa', ['hsbc zero']],
  ['hsbc', 'HSBC', 'HSBC', 'linear-gradient(135deg,#ffffff 0%,#e9e9e9 100%)', '#db0011', 'visa', ['*hsbc']],
  ['banorte', 'Banorte Clásica', 'BANORTE', 'linear-gradient(135deg,#a50e24 0%,#eb0029 100%)', '#fff', 'visa', ['*banorte']],
  ['banorte-oro', 'Banorte Oro', 'BANORTE', 'linear-gradient(135deg,#8a6420 0%,#e4c46e 60%,#a7802e 100%)', '#5a0a14', 'visa', ['banorte oro']],
  ['amex-gold', 'American Express Gold', 'AMERICAN EXPRESS', 'linear-gradient(135deg,#a77d2d 0%,#e8cc85 55%,#b58a35 100%)', '#2a1d05', '*amex', ['amex gold', 'american express gold', 'gold card']],
  ['amex-platinum', 'The Platinum Card', 'AMERICAN EXPRESS', 'linear-gradient(135deg,#9ca3ab 0%,#e7eaee 55%,#a3a9b0 100%)', '#1d1f22', '*amex', ['amex platinum', 'platinum card', 'american express platinum']],
  ['amex', 'American Express', 'AMERICAN EXPRESS', 'linear-gradient(135deg,#006fcf 0%,#00a6e3 100%)', '#fff', '*amex', ['*amex', '*american express']],
  ['mercadopago', 'Mercado Pago', 'mercado pago', 'linear-gradient(135deg,#0094d8 0%,#00b1ea 100%)', '#fff', 'mastercard', ['mercado pago', 'mercadopago']],
  ['stori', 'Stori', 'stori', 'linear-gradient(135deg,#0b5d58 0%,#15a39a 100%)', '#fff', 'mastercard', ['stori']],
  ['klar', 'Klar', 'klar', 'linear-gradient(135deg,#0d0d0d 0%,#262626 100%)', '#d7ff3c', 'mastercard', ['klar']],
  ['hey', 'Hey Banco', 'hey,', 'linear-gradient(135deg,#000 0%,#1f1f1f 100%)', '#fff', 'visa', ['hey banco', 'hey']],
  ['rappi', 'RappiCard', 'rappicard', 'linear-gradient(135deg,#ff441f 0%,#ff7a59 100%)', '#fff', 'visa', ['rappi']],
  ['didi', 'DiDi Card', 'DiDi', 'linear-gradient(135deg,#ff6b00 0%,#ffa046 100%)', '#fff', 'mastercard', ['didi']],
  ['plata', 'Plata Card', 'plata', 'linear-gradient(135deg,#ff5a00 0%,#ff8f3a 100%)', '#fff', 'mastercard', ['plata']],
  ['liverpool', 'Liverpool', 'Liverpool', 'linear-gradient(135deg,#c4007a 0%,#ff2fa8 100%)', '#fff', 'visa', ['liverpool']],
  ['palacio', 'El Palacio de Hierro', 'EL PALACIO DE HIERRO', 'linear-gradient(135deg,#111 0%,#3a3a3a 100%)', '#d9c08b', 'none', ['palacio']],
  ['invex-volaris', 'Volaris Invex', 'volaris', 'linear-gradient(135deg,#6a1b6e 0%,#a12385 100%)', '#fff', 'visa', ['volaris', 'invex']],
  ['azteca', 'Banco Azteca', 'Banco Azteca', 'linear-gradient(135deg,#006b3a 0%,#00a651 100%)', '#fff', 'visa', ['azteca']],
  ['bancoppel', 'BanCoppel', 'BanCoppel', 'linear-gradient(135deg,#0054a6 0%,#1f74d1 100%)', '#ffd200', 'visa', ['bancoppel', 'coppel']],
  ['scotiabank', 'Scotiabank', 'Scotiabank', 'linear-gradient(135deg,#a30010 0%,#ec111a 100%)', '#fff', 'visa', ['scotia']],
  ['inbursa', 'Inbursa', 'INBURSA', 'linear-gradient(135deg,#00335f 0%,#0a5ea8 100%)', '#fff', 'visa', ['inbursa']],
  ['afirme', 'Afirme', 'Afirme', 'linear-gradient(135deg,#00543c 0%,#00875f 100%)', '#fff', 'visa', ['afirme']],
  ['banregio', 'Banregio', 'banregio', 'linear-gradient(135deg,#f26b21 0%,#ff9150 100%)', '#fff', 'visa', ['banregio']],
  ['vexi', 'Vexi', 'vexi', 'linear-gradient(135deg,#ff2d6f 0%,#7a3cff 100%)', '#fff', 'visa', ['vexi']],
  ['openbank', 'Openbank', 'openbank', 'linear-gradient(135deg,#e50046 0%,#ff4d6d 100%)', '#fff', 'visa', ['openbank']]
].map(([id, name, brand, bg, fg, net, words]) => ({ id, name, brand, bg, fg, net, words }));

export const CARD_DESIGNS = CATALOG;
export const designById = (id) => CATALOG.find((d) => d.id === id) || null;

/** Diseño que corresponde a un nombre escrito por el usuario (la coincidencia más específica gana). */
export function detectDesign(name) {
  const n = ` ${normalize(name).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')} `;
  let best = null;
  for (const d of CATALOG) for (const raw of d.words) {
    // "*banco" = palabra genérica del banco: solo gana si no hay una tarjeta más específica.
    const generic = raw.startsWith('*');
    const w = generic ? raw.slice(1) : raw;
    const score = generic ? 1 : 10 + w.length;
    if (n.includes(` ${w} `) && (!best || score > best.score)) best = { d, score };
  }
  return best?.d || null;
}

/** Diseño de una tarjeta guardada: el elegido, el reconocido por el nombre, o uno con su color. */
export function cardDesign(c) {
  if (c?.design === 'color') return null;
  return designById(c?.design) || detectDesign(c?.name || '');
}

const NETWORK = {
  visa: '<span class="cc-visa">VISA</span>',
  mastercard: '<span class="cc-mc"><i></i><i></i></span>',
  amex: '<span class="cc-amex">AMEX</span>',
  none: ''
};

/** Tarjeta dibujada. size: 'mini' (listas), 'md' o 'lg' (vista previa). */
export function cardArt(c, size = 'mini') {
  const d = cardDesign(c);
  const bg = d ? d.bg : `linear-gradient(135deg, ${c?.color || '#0a5fd6'} 0%, color-mix(in srgb, ${c?.color || '#0a5fd6'} 55%, #000) 100%)`;
  const fg = d ? d.fg : '#fff';
  const brand = d ? d.brand : (c?.name || 'Tarjeta').split(' ')[0];
  const label = c?.name || d?.name || '';
  return `<div class="ccard ${size}" style="background:${bg};color:${fg}" aria-label="${esc(label)}">
    <span class="cc-brand">${esc(brand)}</span>
    <span class="cc-chip"></span>
    ${size !== 'mini' ? `<span class="cc-name">${esc(label)}</span>` : ''}
    ${NETWORK[d ? d.net : 'none'] || ''}
  </div>`;
}
