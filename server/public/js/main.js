import { api } from './api.js';
import { h, toast } from './dom.js';
import { mountVivo } from './vivo.js';
import { mountPadron } from './padron.js';
import { mountControladores } from './controladores.js';

const app = document.getElementById('app');
const state = { exams: [], examId: Number(localStorage.getItem('examId')) || null };

const VIEWS = {
  vivo: { label: 'En vivo', mount: mountVivo },
  padron: { label: 'Padrón', mount: mountPadron },
  controladores: { label: 'Controladores', mount: mountControladores },
};

let shell = null; // { main, live, select, tabs }
let view = null; // { unmount }

// ───────── Acceso ─────────
function showLogin(message = '') {
  view?.unmount?.();
  view = shell = null;
  const pass = h('input', { class: 'input', type: 'password', id: 'clave', autocomplete: 'current-password', required: true });
  const err = h('p', { class: 'error', role: 'alert' }, message);
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Entrar');
  const form = h(
    'form',
    {
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        err.textContent = '';
        try {
          await api('/admin/login', { method: 'POST', body: { password: pass.value } });
          await start();
        } catch (ex) {
          err.textContent = ex.message;
          btn.disabled = false;
          pass.select();
        }
      },
    },
    h('h1', {}, 'Control de identidad en admisión'),
    h('label', { class: 'field', for: 'clave' }, h('span', {}, 'Contraseña de la comisión'), pass),
    err,
    btn,
  );
  app.replaceChildren(h('div', { class: 'login' }, form));
  pass.focus();
}

// ───────── Estructura general ─────────
async function loadExams() {
  state.exams = await api('/exams');
  if (!state.exams.some((x) => x.id === state.examId)) state.examId = state.exams[0]?.id ?? null;
  if (state.examId) localStorage.setItem('examId', state.examId);
  else localStorage.removeItem('examId');
  renderExamSelect();
}

function renderExamSelect() {
  if (!shell) return;
  shell.select.replaceChildren(
    ...(state.exams.length
      ? state.exams.map((x) => h('option', { value: x.id, selected: x.id === state.examId }, x.name))
      : [h('option', { value: '' }, 'Sin exámenes')]),
  );
  shell.select.disabled = !state.exams.length;
}

function buildShell() {
  const select = h('select', {
    class: 'input',
    'aria-label': 'Examen',
    onchange: () => {
      state.examId = Number(select.value) || null;
      if (state.examId) localStorage.setItem('examId', state.examId);
      route();
    },
  });
  const live = h('span', { class: 'live', dataset: { on: 'true' }, hidden: true }, 'En vivo');
  const tabs = h(
    'nav',
    { class: 'tabs', 'aria-label': 'Secciones' },
    Object.entries(VIEWS).map(([key, v]) => h('a', { href: `#/${key}`, dataset: { key } }, v.label)),
  );
  const main = h('main', { id: 'contenido' });
  app.replaceChildren(
    h(
      'header',
      { class: 'bar' },
      h('span', { class: 'brand' }, 'Control de identidad'),
      select,
      tabs,
      h('span', { class: 'grow' }),
      live,
      h(
        'button',
        {
          class: 'btn quiet small',
          onclick: async () => {
            await api('/admin/logout', { method: 'POST' }).catch(() => {});
            showLogin();
          },
        },
        'Salir',
      ),
    ),
    main,
  );
  shell = { main, live, select, tabs };
  renderExamSelect();
}

function route() {
  if (!shell) return;
  view?.unmount?.();
  const key = location.hash.replace('#/', '') in VIEWS ? location.hash.replace('#/', '') : 'vivo';
  for (const a of shell.tabs.querySelectorAll('a')) {
    if (a.dataset.key === key) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  shell.main.replaceChildren();
  shell.live.hidden = true;
  view = VIEWS[key].mount({
    main: shell.main,
    state,
    exam: state.exams.find((x) => x.id === state.examId) ?? null,
    loadExams: async () => {
      await loadExams();
    },
    reroute: route,
    setLive(on) {
      shell.live.hidden = on === null;
      shell.live.dataset.on = String(!!on);
      shell.live.textContent = on ? 'En vivo' : 'Sin conexión, reintentando';
    },
  });
}

async function start() {
  buildShell();
  try {
    await loadExams();
  } catch (e) {
    toast(e.message);
  }
  route();
}

window.addEventListener('hashchange', route);
window.addEventListener('sesion-expirada', () => {
  if (shell) showLogin('Tu sesión terminó. Vuelve a entrar.');
});

(async () => {
  try {
    await api('/admin/session');
    await start();
  } catch {
    showLogin();
  }
})();
