// Utilidades generales: dinero, fechas, texto e imágenes.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

const moneyFmt = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const moneyFmt0 = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 0, maximumFractionDigits: 0 });

export function money(n, compact = false) {
  const v = Number(n) || 0;
  if (compact && Math.abs(v) >= 1000) return moneyFmt0.format(Math.round(v));
  return moneyFmt.format(v);
}
export function moneyShort(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e6) return '$' + (v / 1e6).toFixed(1).replace('.0', '') + 'M';
  if (Math.abs(v) >= 1e3) return '$' + (v / 1e3).toFixed(1).replace('.0', '') + 'k';
  if (Math.abs(v) < 100) return '$' + Math.round(v * 10) / 10;
  return '$' + Math.round(v);
}
export const pct = (n, d = 0) => `${(Number(n) || 0).toFixed(d)}%`;
export const num = (v) => {
  if (typeof v === 'number') return v;
  const n = parseFloat(String(v ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
export const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
export const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- Fechas (siempre como 'AAAA-MM-DD' en hora local) ---------- */
const pad = (n) => String(n).padStart(2, '0');
export function toISO(d) { return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; }
export function parseISO(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}
export const todayISO = () => toISO(new Date());

export function addDays(iso, n) {
  const d = parseISO(iso); d.setDate(d.getDate() + Math.round(n)); return toISO(d);
}
/** Suma meses respetando fin de mes (31 ene + 1 mes = 28/29 feb). */
export function addMonths(iso, n, dayOverride) {
  const d = parseISO(iso);
  const day = dayOverride || d.getDate();
  const target = new Date(d.getFullYear(), d.getMonth() + n, 1);
  const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  target.setDate(Math.min(day, last));
  return toISO(target);
}
export function diffDays(a, b) {
  // b - a en días
  const A = parseISO(a), B = parseISO(b);
  return Math.round((B - A) / 86400000);
}
export const daysFromToday = (iso) => diffDays(todayISO(), iso);

const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const MES_L = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function fmtDate(iso, withYear) {
  if (!iso) return '—';
  const d = parseISO(iso);
  const y = withYear ?? d.getFullYear() !== new Date().getFullYear();
  return `${d.getDate()} ${MES[d.getMonth()]}${y ? ' ' + d.getFullYear() : ''}`;
}
export const monthName = (m) => MES_L[m];
export const monthShort = (m) => MES[m];
export function monthKey(iso) { return iso ? iso.slice(0, 7) : ''; }
export function monthLabel(key) {
  const [y, m] = key.split('-').map(Number);
  return `${MES_L[m - 1]} ${y}`;
}
export function shiftMonthKey(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}
export const currentMonthKey = () => monthKey(todayISO());

/** "hoy", "mañana", "en 5 días", "hace 3 días" */
export function relDays(iso) {
  if (!iso) return '';
  const n = daysFromToday(iso);
  if (n === 0) return 'hoy';
  if (n === 1) return 'mañana';
  if (n === -1) return 'ayer';
  if (n > 1) return n < 60 ? `en ${n} días` : `en ${Math.round(n / 30)} meses`;
  const a = -n;
  return a < 60 ? `hace ${a} días` : `hace ${Math.round(a / 30)} meses`;
}
export function freqLabel(days) {
  if (!days || !Number.isFinite(days)) return '—';
  const d = Math.round(days);
  if (d <= 1) return 'diario';
  if (d >= 6 && d <= 8) return 'semanal';
  if (d >= 13 && d <= 16) return 'quincenal';
  if (d >= 27 && d <= 33) return 'mensual';
  if (d >= 55 && d <= 65) return 'bimestral';
  if (d < 60) return `cada ${d} días`;
  return `cada ${(d / 30).toFixed(1).replace('.0', '')} meses`;
}

/* ---------- Imágenes ---------- */
/** Reduce y comprime una foto para guardarla (máx 900px, JPEG). Devuelve un Blob. */
export async function compressImage(file, max = 900, quality = 0.78) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('No se pudo leer la imagen'));
      i.src = url;
    });
    const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return await new Promise((res) => c.toBlob(res, 'image/jpeg', quality));
  } finally {
    URL.revokeObjectURL(url);
  }
}
export const blobToDataURL = (blob) => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob);
});
export async function dataURLToBlob(dataURL) { return (await fetch(dataURL)).blob(); }

export function debounce(fn, ms = 200) {
  let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
}
export const sum = (arr, f = (x) => x) => arr.reduce((a, x) => a + (Number(f(x)) || 0), 0);
export const normalize = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
