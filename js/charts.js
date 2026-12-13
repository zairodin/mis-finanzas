// Gráficas SVG ligeras (sin librerías).
import { moneyShort, esc } from './utils.js';

/** Anillo de progreso (0..1). */
export function ring(value, { size = 104, stroke = 11, color = 'var(--accent)' } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value || 0));
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--fill)" stroke-width="${stroke}"/>
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-linecap="round"
      stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - v)}" transform="rotate(-90 ${size / 2} ${size / 2})" style="transition:stroke-dashoffset .6s ease"/>
  </svg>`;
}

/** Barras apiladas. data: [{label, values:{k:n}}], series: [{key, color, name}] */
export function stackedBars(data, series, { height = 170, highlight = -1 } = {}) {
  const W = 340, H = height, padL = 34, padB = 20, padT = 8;
  const totals = data.map((d) => series.reduce((a, s) => a + (d.values[s.key] || 0), 0));
  const max = niceMax(Math.max(1, ...totals));
  const bw = (W - padL) / data.length;
  const barW = Math.min(30, bw * 0.56);
  const y = (v) => padT + (H - padT - padB) * (1 - v / max);
  let grid = '';
  for (let k = 0; k <= 3; k++) {
    const v = (max / 3) * k;
    grid += `<line x1="${padL}" x2="${W}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 6}" y="${y(v) + 3}" text-anchor="end">${moneyShort(v)}</text>`;
  }
  let bars = '';
  data.forEach((d, i) => {
    const x = padL + bw * i + (bw - barW) / 2;
    let acc = 0;
    const segs = series.filter((s) => (d.values[s.key] || 0) > 0);
    segs.forEach((s, k) => {
      const v = d.values[s.key];
      const y1 = y(acc + v), y0 = y(acc);
      const h = Math.max(0, y0 - y1);
      const top = k === segs.length - 1;
      bars += `<rect x="${x}" y="${y1}" width="${barW}" height="${h}" fill="${s.color}" ${top ? 'rx="5"' : ''} opacity="${highlight >= 0 && highlight !== i ? 0.45 : 1}"/>`;
      if (top && h > 5) bars += `<rect x="${x}" y="${y1 + h - Math.min(5, h)}" width="${barW}" height="${Math.min(5, h)}" fill="${s.color}" opacity="${highlight >= 0 && highlight !== i ? 0.45 : 1}"/>`;
      acc += v;
    });
    bars += `<text x="${x + barW / 2}" y="${H - 5}" text-anchor="middle" ${i === highlight ? 'style="font-weight:700;fill:var(--text)"' : ''}>${esc(d.label)}</text>`;
  });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}"><g class="grid">${grid}</g>${bars}</svg>
    <div class="legend">${series.map((s) => `<span><i class="dot" style="background:${s.color}"></i>${esc(s.name)}</span>`).join('')}</div>`;
}

/** Línea (historial de precios). points: [{label, v}] */
export function lineChart(points, { height = 150, color = 'var(--accent)', fmt = moneyShort } = {}) {
  if (points.length < 2) return '<p class="muted small center" style="padding:20px 0">Registra al menos 2 compras para ver la gráfica.</p>';
  const W = 340, H = height, padL = 40, padR = 10, padB = 20, padT = 14;
  const vals = points.map((p) => p.v);
  let min = Math.min(...vals), max = Math.max(...vals);
  if (min === max) { min = min * 0.9; max = max * 1.1 || 1; }
  const span = max - min; min -= span * 0.15; max += span * 0.15;
  const x = (i) => padL + ((W - padL - padR) * i) / (points.length - 1);
  const y = (v) => padT + (H - padT - padB) * (1 - (v - min) / (max - min));
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
  const area = `${d} L${x(points.length - 1)},${H - padB} L${x(0)},${H - padB} Z`;
  let grid = '';
  for (let k = 0; k <= 2; k++) {
    const v = min + ((max - min) / 2) * k;
    grid += `<line x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${padL - 6}" y="${y(v) + 3}" text-anchor="end">${fmt(v)}</text>`;
  }
  const step = Math.ceil(points.length / 6);
  const labels = points.map((p, i) => (i % step === 0 || i === points.length - 1) ? `<text x="${x(i)}" y="${H - 5}" text-anchor="middle">${esc(p.label)}</text>` : '').join('');
  const dots = points.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="${i === points.length - 1 ? 4.5 : 3}" fill="${i === points.length - 1 ? color : 'var(--bg-elev)'}" stroke="${color}" stroke-width="2"/>`).join('');
  const gid = 'g' + Math.random().toString(36).slice(2, 7);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}">
    <defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".25"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    <g class="grid">${grid}</g>
    <path d="${area}" fill="url(#${gid})"/>
    <path d="${d}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
    ${dots}${labels}
  </svg>`;
}

/** Dona. items: [{name, value, color}] */
export function donut(items, { size = 128, stroke = 20, center = '' } = {}) {
  const total = items.reduce((a, x) => a + x.value, 0);
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  let off = 0, arcs = '';
  if (total > 0) {
    items.filter((x) => x.value > 0).forEach((x) => {
      const len = (x.value / total) * c;
      arcs += `<circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${x.color}" stroke-width="${stroke}"
        stroke-dasharray="${Math.max(0, len - 2)} ${c}" stroke-dashoffset="${-off}" transform="rotate(-90 ${size / 2} ${size / 2})"/>`;
      off += len;
    });
  }
  return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
    <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="var(--fill)" stroke-width="${stroke}"/>
    ${arcs}
    <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" style="font-size:14px;font-weight:700;fill:var(--text)">${esc(center)}</text>
  </svg>`;
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return m * p;
}
