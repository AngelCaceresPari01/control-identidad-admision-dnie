import { api } from './api.js';
import { CODE_LABEL, STATUS_LABEL, h, hora, nf, nf1, refreshTimes, timeEl, toast } from './dom.js';

const MAX_DESKS_ALL = 5000; // por encima, el plano arranca filtrado por un pabellón
const key = (p, a, c) => `${p}\u0000${a}\u0000${c}`;

export function mountVivo(ctx) {
  const { main, state } = ctx;

  if (!state.examId) {
    main.append(
      h(
        'div',
        { class: 'empty' },
        h('h2', {}, 'Todavía no hay un examen'),
        h('p', { class: 'muted' }, 'Crea el examen y carga el padrón de postulantes para empezar a ver los ingresos.'),
        h('p', {}, h('a', { class: 'btn', href: '#/padron' }, 'Crear examen y cargar padrón')),
      ),
    );
    return {};
  }

  const examId = state.examId;
  const model = {
    summary: null,
    aulas: [],
    alerts: [],
    feed: [],
    filtro: null,
    sound: localStorage.getItem('sound') === '1',
  };
  const deskEls = new Map(); // "pab|aula|carpeta" → <i>
  const aulaEls = new Map(); // "pab|aula" → { count, desks: [<i>] }
  let es = null;
  let closed = false;
  let retry = null;
  let mapTimer = null;
  let audio = null;

  // ───────── Esqueleto ─────────
  const hero = h('section', { 'aria-label': 'Resumen de ingresos' });
  const planoBody = h('div');
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filtrar por pabellón' });
  const alertsEl = h('div', { 'aria-live': 'polite' });
  const alertCounts = h('span');
  const feedEl = h('ul', { class: 'feed' });
  const soundBtn = h('button', { class: 'btn quiet small sound', 'aria-pressed': String(model.sound), onclick: toggleSound });
  const results = h('div', { class: 'results hidden' });
  const searchInput = h('input', {
    class: 'input',
    type: 'search',
    placeholder: 'Buscar DNI o apellido',
    'aria-label': 'Buscar postulante por DNI o apellido',
    autocomplete: 'off',
  });

  main.append(
    hero,
    h(
      'div',
      { class: 'layout' },
      h(
        'section',
        { 'aria-label': 'Plano de carpetas' },
        h('div', { class: 'plano-head' }, h('h2', {}, 'Plano de carpetas'), chips, h('div', { class: 'search', style: { 'margin-left': 'auto' } }, searchInput, results)),
        h(
          'div',
          { class: 'legend' },
          h('span', {}, h('i', { class: 'desk', dataset: { s: '1' } }), 'Dentro'),
          h('span', {}, h('i', { class: 'desk', dataset: { s: '2' } }), 'Dentro con observación'),
          h('span', {}, h('i', { class: 'desk', dataset: { s: '3' } }), 'Sin ingresar, con alerta'),
          h('span', {}, h('i', { class: 'desk', dataset: { s: '0' } }), 'Pendiente'),
        ),
        planoBody,
      ),
      h(
        'aside',
        { class: 'rail' },
        h('section', {}, h('div', { class: 'rail-head' }, h('h2', {}, 'Alertas abiertas'), alertCounts, soundBtn), alertsEl),
        h('section', {}, h('div', { class: 'rail-head' }, h('h2', {}, 'Últimos ingresos')), feedEl),
      ),
    ),
  );

  // ───────── Resumen (cifras y barra por pabellón) ─────────
  function renderHero() {
    const s = model.summary;
    if (!s) return;
    const t = s.totals;
    const stat = (label, n, hot = false) => h('div', {}, h('dt', {}, label), h('dd', { class: hot && n > 0 ? 'hot' : '' }, nf.format(n)));
    hero.replaceChildren(
      h(
        'div',
        { class: 'hero' },
        h(
          'p',
          { class: 'hero-line' },
          h('span', { class: 'big' }, nf.format(t.ingresaron)),
          h('span', { class: 'of' }, 'de ', h('b', {}, nf.format(t.empadronados)), ` postulantes ya están dentro (${nf1.format(t.porcentaje)} %)`),
        ),
        h('dl', { class: 'stats' }, stat('Pendientes', t.pendientes), stat('Redirigidos', t.redirigidos), stat('Denegados', t.denegados, true), stat('Observados', t.observados, true)),
      ),
      h(
        'div',
        { class: 'segbar', role: 'img', 'aria-label': 'Ingresos por pabellón' },
        s.pabellones.map((p) =>
          h(
            'div',
            { class: 'seg', style: { flex: `${p.total} 1 0` } },
            h('div', { class: 'track' }, h('div', { class: 'fill', style: { '--p': `${p.total ? (p.ingresaron / p.total) * 100 : 0}%` } })),
            h('div', { class: 'cap' }, h('b', {}, p.pabellon), ` ${nf.format(p.ingresaron)}/${nf.format(p.total)}`),
          ),
        ),
      ),
    );
    const c = s.alertas;
    alertCounts.replaceChildren(
      ...(c.criticas ? [h('span', { class: 'count crit' }, `${c.criticas} ${c.criticas === 1 ? 'crítica' : 'críticas'}`)] : []),
      ...(c.advertencias ? [h('span', { class: 'count warn', style: { 'margin-left': '6px' } }, `${c.advertencias} ${c.advertencias === 1 ? 'advertencia' : 'advertencias'}`)] : []),
    );
  }

  // ───────── Plano ─────────
  function renderChips() {
    const pabs = [...new Set(model.aulas.map((a) => a.pabellon))];
    if (pabs.length < 2) return chips.replaceChildren();
    const mk = (label, value) =>
      h('button', { class: 'chip', 'aria-pressed': String(model.filtro === value), onclick: () => { model.filtro = value; renderChips(); renderPlano(); } }, label);
    chips.replaceChildren(mk('Todos', null), ...pabs.map((p) => mk(p, p)));
  }

  const aulaCount = (a) => a.carpetas.filter(([, s]) => s === 1 || s === 2).length;

  function renderPlano() {
    deskEls.clear();
    aulaEls.clear();
    const groups = new Map();
    for (const a of model.aulas) {
      if (model.filtro && a.pabellon !== model.filtro) continue;
      if (!groups.has(a.pabellon)) groups.set(a.pabellon, []);
      groups.get(a.pabellon).push(a);
    }
    if (!groups.size) {
      planoBody.replaceChildren(h('p', { class: 'muted' }, 'El padrón de este examen aún no tiene postulantes. Cárgalo en la sección Padrón.'));
      return;
    }
    planoBody.replaceChildren(
      ...[...groups].map(([pab, aulas]) => {
        const info = model.summary?.pabellones.find((p) => p.pabellon === pab);
        return h(
          'section',
          { class: 'pab' },
          h('div', { class: 'pab-head' }, h('h3', {}, `Pabellón ${pab}`), info && h('span', { class: 'muted num' }, `${nf.format(info.ingresaron)} de ${nf.format(info.total)}`)),
          h(
            'div',
            { class: 'aulas' },
            aulas.map((a) => {
              const count = h('span', { class: 'muted num' }, `${aulaCount(a)}/${a.carpetas.length}`);
              const desks = a.carpetas.map(([c, s]) => {
                const el = h('i', { class: 'desk', dataset: { s }, title: `Carpeta ${c}` });
                deskEls.set(key(a.pabellon, a.aula, c), el);
                return el;
              });
              aulaEls.set(`${a.pabellon}\u0000${a.aula}`, { count, aula: a });
              return h('div', { class: 'aula' }, h('div', { class: 'aula-head' }, h('b', {}, `Aula ${a.aula}`), count), h('div', { class: 'desks' }, desks));
            }),
          ),
        );
      }),
    );
  }

  function setDesk(pab, aula, carpeta, next) {
    const el = deskEls.get(key(pab, aula, carpeta));
    const a = model.aulas.find((x) => x.pabellon === pab && x.aula === aula);
    const row = a?.carpetas.find(([c]) => c === carpeta);
    if (!row || row[1] === next) return;
    row[1] = next;
    if (el) {
      el.dataset.s = next;
      el.classList.remove('nuevo');
      void el.offsetWidth; // reinicia la animación
      el.classList.add('nuevo');
      aulaEls.get(`${pab}\u0000${aula}`).count.textContent = `${aulaCount(a)}/${a.carpetas.length}`;
    }
  }

  function applyCheckin(c) {
    if (!c?.asignado_pabellon) return;
    const a = model.aulas.find((x) => x.pabellon === c.asignado_pabellon && x.aula === c.asignado_aula);
    const cur = a?.carpetas.find(([n]) => n === c.asignado_carpeta)?.[1];
    if (cur === undefined) return;
    if (c.status === 'OBSERVADO') setDesk(c.asignado_pabellon, c.asignado_aula, c.asignado_carpeta, 2);
    else if (c.status === 'ADMITIDO' && cur !== 2) setDesk(c.asignado_pabellon, c.asignado_aula, c.asignado_carpeta, 1);
  }

  function applyAlertDesk(al) {
    if (al.severity !== 'critical' || !al.pabellon) return;
    const a = model.aulas.find((x) => x.pabellon === al.pabellon && x.aula === al.aula);
    const cur = a?.carpetas.find(([n]) => n === al.carpeta)?.[1];
    if (cur === 0) setDesk(al.pabellon, al.aula, al.carpeta, 3);
  }

  async function refetchMap() {
    try {
      model.aulas = (await api(`/exams/${examId}/mapa`)).aulas;
      renderChips();
      renderPlano();
    } catch {}
  }
  const refetchMapSoon = () => {
    clearTimeout(mapTimer);
    mapTimer = setTimeout(refetchMap, 800);
  };

  // ───────── Alertas ─────────
  const sevRank = { critical: 0, warning: 1 };
  function renderAlerts() {
    model.alerts.sort((a, b) => sevRank[a.severity] - sevRank[b.severity] || b.id - a.id);
    alertsEl.replaceChildren(
      ...(model.alerts.length
        ? model.alerts.map((a) => alertNode(a))
        : [h('p', { class: 'muted' }, 'Sin alertas abiertas. Aparecerán aquí cuando un controlador registre un caso sospechoso.')]),
    );
  }

  function alertNode(a, isNew = false) {
    const quien = a.apellidos ? `${a.apellidos}, ${a.nombres}` : 'Persona no empadronada';
    const actions = h('div', { class: 'alert-actions' });
    const node = h(
      'article',
      { class: `alert${isNew ? ' nuevo' : ''}`, dataset: { sev: a.severity, id: a.id } },
      h('div', { class: 'alert-top' }, h('span', { class: 'alert-title' }, CODE_LABEL[a.code] ?? a.code), timeEl(a.created_at)),
      h('div', { class: 'alert-who' }, quien, h('span', { class: 'muted num' }, `  DNI ${a.dni}`)),
      h('div', { class: 'small' }, `Pabellón ${a.scanned_pabellon}, aula ${a.scanned_aula}. Controlador: ${a.controller}.`),
      h('div', { class: 'small muted' }, a.message),
      a.checkin_note && h('div', { class: 'alert-note' }, `Nota del controlador: ${a.checkin_note}`),
      actions,
    );
    const askNote = () => {
      const input = h('input', { class: 'input', placeholder: 'Qué se verificó y qué se decidió', 'aria-label': 'Nota de revisión', maxlength: 500 });
      const save = h('button', { class: 'btn small' }, 'Guardar revisión');
      const cancel = h('button', { class: 'btn quiet small', onclick: reset }, 'Cancelar');
      save.addEventListener('click', async () => {
        save.disabled = true;
        try {
          await api(`/alerts/${a.id}/resolve`, { method: 'POST', body: { note: input.value } });
          removeAlert(a.id);
          toast('Alerta marcada como revisada');
        } catch (e) {
          toast(e.message);
          save.disabled = false;
        }
      });
      actions.replaceChildren(input, save, cancel);
      input.focus();
    };
    function reset() {
      actions.replaceChildren(h('button', { class: 'btn quiet small', onclick: askNote }, 'Marcar como revisada'));
    }
    reset();
    return node;
  }

  function removeAlert(id) {
    model.alerts = model.alerts.filter((x) => x.id !== id);
    renderAlerts();
    refetchMapSoon();
  }

  // ───────── Últimos ingresos ─────────
  function renderFeed() {
    feedEl.replaceChildren(
      ...(model.feed.length
        ? model.feed.slice(0, 14).map((c) =>
            h(
              'li',
              {},
              h('span', { class: 'muted num' }, hora(c.created_at)),
              h('span', { class: 'who', title: `DNI ${c.dni}. Controlador: ${c.controller}.` }, c.apellidos ? `${c.apellidos}, ${c.nombres}` : `DNI ${c.dni}`),
              h('span', { class: 'st', dataset: { st: c.status } }, STATUS_LABEL[c.status] ?? c.status),
            ),
          )
        : [h('li', {}, h('span', { class: 'muted' }, 'Aún no hay ingresos registrados.'))]),
    );
  }

  // ───────── Sonido para alertas críticas ─────────
  function syncSoundBtn() {
    soundBtn.setAttribute('aria-pressed', String(model.sound));
    soundBtn.textContent = model.sound ? 'Sonido activado' : 'Activar sonido';
  }
  function toggleSound() {
    model.sound = !model.sound;
    localStorage.setItem('sound', model.sound ? '1' : '0');
    if (model.sound) beep();
    syncSoundBtn();
  }
  function beep() {
    try {
      audio ??= new AudioContext();
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.15, audio.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.5);
      o.connect(g).connect(audio.destination);
      o.start();
      o.stop(audio.currentTime + 0.5);
    } catch {}
  }

  // ───────── Búsqueda de postulantes ─────────
  let searchTimer = null;
  searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    const q = searchInput.value.trim();
    if (q.length < 2) return results.classList.add('hidden');
    searchTimer = setTimeout(async () => {
      try {
        const rows = await api(`/exams/${examId}/postulantes?q=${encodeURIComponent(q)}`);
        results.replaceChildren(
          rows.length
            ? h(
                'ul',
                {},
                rows.map((r) =>
                  h(
                    'li',
                    {},
                    h('div', { class: 'alert-who' }, `${r.apellidos}, ${r.nombres}`),
                    h('div', { class: 'small muted num' }, `DNI ${r.dni}`),
                    h('div', { class: 'small' }, `Pabellón ${r.pabellon}, aula ${r.aula}, carpeta ${r.carpeta}. ${r.ingreso ? 'Ya ingresó.' : 'Aún no ingresa.'}`),
                  ),
                ),
              )
            : h('p', { class: 'none muted' }, 'No hay postulantes con ese DNI o apellido.'),
        );
        results.classList.remove('hidden');
      } catch (e) {
        toast(e.message);
      }
    }, 250);
  });
  const closeResults = (e) => {
    if (e.type === 'keydown' ? e.key === 'Escape' : !e.target.closest('.search')) results.classList.add('hidden');
  };
  document.addEventListener('click', closeResults);
  document.addEventListener('keydown', closeResults);

  // ───────── Conexión en tiempo real ─────────
  function onUpdate(e) {
    const d = JSON.parse(e.data);
    // Si el padrón cambió (importación o registro en sitio), el plano necesita carpetas nuevas.
    const padronCambio = d.padronCambio || (model.summary && model.summary.totals.empadronados !== d.summary.totals.empadronados);
    model.summary = d.summary;
    if (padronCambio) refetchMapSoon();
    renderHero();
    if (d.checkin) {
      model.feed = [d.checkin, ...model.feed.filter((x) => x.id !== d.checkin.id)].slice(0, 30);
      renderFeed();
      applyCheckin(d.checkin);
    }
    if (d.alertas?.length) {
      for (const a of d.alertas) {
        if (!model.alerts.some((x) => x.id === a.id)) model.alerts.push(a);
        applyAlertDesk(a);
      }
      renderAlerts();
      const nodes = alertsEl.querySelectorAll('.alert');
      for (const n of nodes) if (d.alertas.some((a) => String(a.id) === n.dataset.id)) n.classList.add('nuevo');
      if (model.sound && d.alertas.some((a) => a.severity === 'critical')) beep();
    }
    if (d.alertaResuelta) removeAlert(d.alertaResuelta);
  }

  function connect() {
    if (closed) return;
    let wasDown = false;
    es = new EventSource(`/api/exams/${examId}/stream`);
    es.addEventListener('update', onUpdate);
    es.onopen = () => {
      ctx.setLive(true);
      if (wasDown) loadAll();
      wasDown = false;
    };
    es.onerror = async () => {
      wasDown = true;
      ctx.setLive(false);
      if (es.readyState === EventSource.CLOSED) {
        // El navegador no reintenta tras un error HTTP (p. ej. sesión vencida): se comprueba y se reconecta a mano.
        await api('/admin/session').catch(() => {});
        if (!closed) retry = setTimeout(connect, 3000);
      }
    };
  }

  async function loadAll() {
    const [summary, mapa, alerts, feed] = await Promise.all([
      api(`/exams/${examId}/summary`),
      api(`/exams/${examId}/mapa`),
      api(`/exams/${examId}/alerts`),
      api(`/exams/${examId}/checkins?limit=15`),
    ]);
    model.summary = summary;
    model.aulas = mapa.aulas;
    model.alerts = alerts;
    model.feed = feed;
    const total = model.aulas.reduce((n, a) => n + a.carpetas.length, 0);
    if (model.filtro === null && total > MAX_DESKS_ALL) model.filtro = model.aulas[0]?.pabellon ?? null;
    renderHero();
    renderChips();
    renderPlano();
    renderAlerts();
    renderFeed();
  }

  syncSoundBtn();
  loadAll()
    .then(connect)
    .catch((e) => {
      main.prepend(h('p', { class: 'error' }, e.message));
    });
  const ticker = setInterval(() => refreshTimes(main), 30_000);

  return {
    unmount() {
      closed = true;
      es?.close();
      clearTimeout(retry);
      clearTimeout(mapTimer);
      clearTimeout(searchTimer);
      clearInterval(ticker);
      document.removeEventListener('click', closeResults);
      document.removeEventListener('keydown', closeResults);
      audio?.close();
    },
  };
}
