// Pantalla de inicio de sesión / registro / recuperación de contraseña.
import { signIn, signUp, recoverPassword, updatePassword } from '../sync.js';
import { ALLOW_SIGNUP } from '../config.js';
import { esc } from '../utils.js';
import { toast } from '../ui.js';

let mode = 'login'; // login | signup | forgot | newpass

const TEXT = {
  login: { title: 'Inicia sesión', sub: 'Usa tu cuenta para ver tus finanzas en todos tus dispositivos.', btn: 'Entrar' },
  signup: { title: 'Crea tu cuenta', sub: 'Con ella entrarás desde tu celular y tu computadora.', btn: 'Crear cuenta' },
  forgot: { title: 'Recuperar contraseña', sub: 'Te enviaremos un enlace a tu correo para crear una nueva.', btn: 'Enviar enlace' },
  newpass: { title: 'Nueva contraseña', sub: 'Escribe la contraseña que usarás a partir de ahora.', btn: 'Guardar contraseña' }
};

export function showAuth(onDone, startMode) {
  if (startMode) mode = startMode;
  let root = document.getElementById('authScreen');
  if (!root) {
    root = document.createElement('div');
    root.id = 'authScreen';
    root.className = 'auth-screen';
    document.body.append(root);
  }
  document.body.classList.add('auth-open');
  draw(root, onDone);
}
export function hideAuth() {
  document.getElementById('authScreen')?.remove();
  document.body.classList.remove('auth-open');
}

function draw(root, onDone, msg = '') {
  const t = TEXT[mode];
  root.innerHTML = `
    <div class="auth-card">
      <img src="./icons/icon-192.png" alt="" class="auth-logo">
      <h1>${t.title}</h1>
      <p class="muted">${t.sub}</p>
      ${msg ? `<div class="alert green" style="text-align:left"><div class="ic">📧</div><div class="small">${msg}</div></div>` : ''}
      <form novalidate>
        <div class="form-group">
          ${mode !== 'newpass' ? `<div class="field full"><input name="email" type="email" inputmode="email" autocomplete="username" placeholder="Correo electrónico" required></div>` : ''}
          ${mode !== 'forgot' ? `<div class="field full"><input name="password" type="password" autocomplete="${mode === 'login' ? 'current-password' : 'new-password'}" placeholder="Contraseña${mode === 'login' ? '' : ' (mínimo 8 caracteres)'}" required></div>` : ''}
          ${mode === 'signup' || mode === 'newpass' ? '<div class="field full"><input name="password2" type="password" autocomplete="new-password" placeholder="Repite la contraseña" required></div>' : ''}
        </div>
        <div class="auth-error" hidden></div>
        <button class="btn block" type="submit">${t.btn}</button>
      </form>
      <div class="auth-links">
        ${mode === 'login' ? '<button type="button" class="link-btn" data-m="forgot">¿Olvidaste tu contraseña?</button>' + (ALLOW_SIGNUP ? '<button type="button" class="link-btn" data-m="signup">Crear una cuenta</button>' : '') : ''}
        ${mode === 'signup' || mode === 'forgot' ? '<button type="button" class="link-btn" data-m="login">Ya tengo cuenta: iniciar sesión</button>' : ''}
      </div>
      <p class="faint xs" style="margin-top:22px">Tus datos se guardan cifrados en tránsito y solo tu cuenta puede verlos.</p>
    </div>`;

  root.querySelectorAll('[data-m]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; draw(root, onDone); }));
  const form = root.querySelector('form');
  const errEl = root.querySelector('.auth-error');
  const btn = form.querySelector('button[type=submit]');
  const showErr = (m) => { errEl.textContent = m; errEl.hidden = !m; };
  setTimeout(() => form.querySelector('input')?.focus(), 200);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showErr('');
    const email = form.email?.value.trim().toLowerCase();
    const pass = form.password?.value || '';
    const pass2 = form.password2?.value;
    if (mode !== 'newpass' && !/^\S+@\S+\.\S+$/.test(email || '')) return showErr('Escribe un correo válido.');
    if ((mode === 'signup' || mode === 'newpass') && pass.length < 8) return showErr('La contraseña debe tener al menos 8 caracteres.');
    if ((mode === 'signup' || mode === 'newpass') && pass !== pass2) return showErr('Las contraseñas no coinciden.');
    if (mode === 'login' && !pass) return showErr('Escribe tu contraseña.');
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Un momento…';
    try {
      if (mode === 'login') {
        await signIn(email, pass);
        hideAuth(); onDone();
      } else if (mode === 'signup') {
        const r = await signUp(email, pass);
        if (r.loggedIn) { hideAuth(); onDone(); toast('¡Cuenta creada!'); }
        else { mode = 'login'; draw(root, onDone, `Te enviamos un correo a <b>${esc(email)}</b>. Abre el enlace para confirmar tu cuenta y después inicia sesión.`); }
      } else if (mode === 'forgot') {
        await recoverPassword(email);
        mode = 'login';
        draw(root, onDone, `Si <b>${esc(email)}</b> tiene una cuenta, te llegará un enlace para crear una nueva contraseña.`);
      } else if (mode === 'newpass') {
        await updatePassword(pass);
        mode = 'login';
        hideAuth(); onDone(); toast('Contraseña actualizada');
      }
    } catch (err) {
      showErr(err.message || 'Ocurrió un error');
    } finally {
      btn.disabled = false; btn.textContent = label;
    }
  });
}
