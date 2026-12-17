// Nieve de temporada: copos que caen sobre la app. Solo hasta el 2 de enero de 2027 (incluido).
// No bloquea toques, se pausa con la app en segundo plano y respeta "Reducir movimiento".
import { todayISO } from './utils.js';

export const SNOW_UNTIL = '2027-01-02';
const KEY = 'mf-snow-off';

export const snowSeason = () => todayISO() <= SNOW_UNTIL;
export const snowEnabled = () => snowSeason() && localStorage.getItem(KEY) !== '1';

let canvas = null;
let raf = 0;
let flakes = [];

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = innerWidth * dpr;
  canvas.height = innerHeight * dpr;
  canvas.getContext('2d').setTransform(dpr, 0, 0, dpr, 0, 0);
  const n = Math.round(Math.min(70, Math.max(28, (innerWidth * innerHeight) / 14000)));
  while (flakes.length < n) flakes.push(newFlake(true));
  flakes.length = n;
}

function newFlake(anywhere) {
  const r = 1 + Math.random() * 2.6;
  return {
    x: Math.random() * innerWidth,
    y: anywhere ? Math.random() * innerHeight : -10,
    r,
    vy: 0.35 + r * 0.28 + Math.random() * 0.3, // los grandes caen un poco más rápido
    sway: 0.4 + Math.random() * 0.9,
    phase: Math.random() * Math.PI * 2,
    a: 0.45 + Math.random() * 0.45
  };
}

function frame(t) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  for (const f of flakes) {
    f.y += f.vy;
    f.x += Math.sin(t / 1400 + f.phase) * f.sway * 0.35;
    if (f.y > innerHeight + 10) Object.assign(f, newFlake(false));
    if (f.x > innerWidth + 10) f.x = -10; else if (f.x < -10) f.x = innerWidth + 10;
    ctx.beginPath();
    ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
    // En modo claro el copo lleva un borde azulado para que se vea sobre fondo blanco.
    ctx.fillStyle = `rgba(255,255,255,${f.a})`;
    ctx.fill();
    if (!dark) { ctx.strokeStyle = `rgba(120,160,210,${f.a * 0.55})`; ctx.lineWidth = 0.7; ctx.stroke(); }
  }
  raf = requestAnimationFrame(frame);
}

function start() {
  // Con "Reducir movimiento" solo aparece si la encendiste tú en Ajustes.
  if (canvas || !snowEnabled() || (matchMedia('(prefers-reduced-motion: reduce)').matches && localStorage.getItem(KEY) !== '0')) return;
  canvas = document.createElement('canvas');
  canvas.className = 'snow';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  resize();
  raf = requestAnimationFrame(frame);
}

function stop() {
  cancelAnimationFrame(raf); raf = 0;
  canvas?.remove(); canvas = null; flakes = [];
}

export function setSnow(on) {
  localStorage.setItem(KEY, on ? '0' : '1');
  if (on) start(); else stop();
}

export function initSnow() {
  start();
  addEventListener('resize', () => { if (canvas) resize(); });
  document.addEventListener('visibilitychange', () => {
    if (!canvas) { if (!document.hidden) start(); return; } // al volver revisa si ya pasó la fecha
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; }
    else if (!snowEnabled()) stop();
    else if (!raf) raf = requestAnimationFrame(frame);
  });
}
