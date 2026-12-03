import { api } from './api.js';
import { h, nf, toast } from './dom.js';

const PAGE = 50;

/**
 * Lista del padrón con búsqueda y filtros, y formulario para agregar, editar y eliminar postulantes.
 * Devuelve { el, reload } para insertarla en la página.
 */
export function postulantesSection({ exam, onChange = () => {} }) {
  const st = { q: '', pabellon: '', aula: '', page: 1, data: null, facets: [] };

  const root = h('section', { class: 'panel wide' });
  const formSlot = h('div');
  const tableSlot = h('div', { class: 'table-wrap' });
  const pagerSlot = h('div', { class: 'pager' });

  // ───────── Barra de herramientas ─────────
  const search = h('input', { class: 'input', type: 'search', id: 'pad-buscar', placeholder: 'DNI, apellido o nombre', autocomplete: 'off' });
  const pabSel = h('select', { class: 'input', id: 'pad-pab', 'aria-label': 'Filtrar por pabellón' });
  const aulaSel = h('select', { class: 'input', id: 'pad-aula', 'aria-label': 'Filtrar por aula' });
  const addBtn = h('button', { class: 'btn', type: 'button', onclick: () => showForm(null) }, 'Agregar postulante');

  let searchTimer;
  search.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      st.q = search.value;
      st.page = 1;
      load();
    }, 250);
  });
  pabSel.addEventListener('change', () => {
    st.pabellon = pabSel.value;
    st.aula = '';
    st.page = 1;
    fillAulas();
    load();
  });
  aulaSel.addEventListener('change', () => {
    st.aula = aulaSel.value;
    st.page = 1;
    load();
  });

  function fillSelects() {
    pabSel.replaceChildren(h('option', { value: '' }, 'Todos los pabellones'), ...st.facets.map((p) => h('option', { value: p.pabellon, selected: p.pabellon === st.pabellon }, `Pabellón ${p.pabellon}`)));
    fillAulas();
  }
  function fillAulas() {
    const p = st.facets.find((x) => x.pabellon === st.pabellon);
    aulaSel.replaceChildren(h('option', { value: '' }, 'Todas las aulas'), ...(p?.aulas ?? []).map((a) => h('option', { value: a.aula, selected: a.aula === st.aula }, `Aula ${a.aula}`)));
    aulaSel.disabled = !p;
  }

  // ───────── Tabla ─────────
  function renderTable() {
    const { total, items } = st.data;
    if (!items.length) {
      tableSlot.replaceChildren(h('p', { class: 'muted' }, total === 0 && !st.q && !st.pabellon ? 'El padrón de este examen está vacío. Carga un archivo CSV o agrega postulantes uno por uno.' : 'No hay postulantes que coincidan con la búsqueda.'));
    } else {
      tableSlot.replaceChildren(
        h(
          'table',
          {},
          h('thead', {}, h('tr', {}, ['DNI', 'Apellidos y nombres', 'Pabellón', 'Aula', 'Carpeta', 'Carrera', 'Estado', ''].map((t) => h('th', { scope: 'col' }, t)))),
          h('tbody', {}, items.map(rowEl)),
        ),
      );
    }
    const from = total ? (st.data.page - 1) * st.data.limit + 1 : 0;
    const to = Math.min(total, st.data.page * st.data.limit);
    const last = Math.max(1, Math.ceil(total / st.data.limit));
    pagerSlot.replaceChildren(
      h('span', { class: 'muted small' }, `Mostrando ${nf.format(from)} a ${nf.format(to)} de ${nf.format(total)}`),
      h('button', { class: 'btn quiet small', disabled: st.data.page <= 1, onclick: () => { st.page--; load(); } }, 'Anterior'),
      h('button', { class: 'btn quiet small', disabled: st.data.page >= last, onclick: () => { st.page++; load(); } }, 'Siguiente'),
    );
  }

  function rowEl(p) {
    return h(
      'tr',
      {},
      h('td', { class: 'num' }, p.dni),
      h('td', {}, h('b', {}, `${p.apellidos}, ${p.nombres}`)),
      h('td', {}, p.pabellon),
      h('td', {}, p.aula),
      h('td', { class: 'num' }, p.carpeta),
      h('td', { class: 'small muted' }, p.carrera ?? ''),
      h(
        'td',
        {},
        p.ingreso ? h('span', { class: 'badge in' }, 'Ingresó') : h('span', { class: 'badge' }, 'Pendiente'),
        p.origen === 'app' && h('span', { class: 'badge warn', title: 'Lo inscribió un controlador desde la app', style: { 'margin-left': '6px' } }, 'En sitio'),
        p.origen === 'panel' && h('span', { class: 'badge', title: 'Agregado desde el panel', style: { 'margin-left': '6px' } }, 'Manual'),
      ),
      h(
        'td',
        { class: 'actions' },
        h('button', { class: 'btn quiet small', onclick: () => showForm(p) }, 'Editar'),
        ' ',
        p.con_historial
          ? h('span', { class: 'muted small', title: 'Tiene intentos de ingreso registrados: se conserva para la auditoría' }, 'Con historial')
          : h('button', { class: 'btn quiet small danger', onclick: () => remove(p) }, 'Eliminar'),
      ),
    );
  }

  async function remove(p) {
    if (!confirm(`¿Eliminar a ${p.apellidos}, ${p.nombres} (DNI ${p.dni}) del padrón?\n\nNo se puede deshacer.`)) return;
    try {
      await api(`/postulantes/${p.id}`, { method: 'DELETE' });
      toast('Postulante eliminado');
      await refreshAll();
    } catch (e) {
      toast(e.message);
    }
  }

  // ───────── Formulario de alta y edición ─────────
  function showForm(row) {
    const editing = !!row;
    const val = (k, d = '') => (row?.[k] ?? d) || '';
    const input = (id, label, value, attrs = {}) => {
      const el = h('input', { class: 'input', id: `pf-${id}`, value, autocomplete: 'off', ...attrs });
      return { el, wrap: h('label', { class: 'field', for: `pf-${id}` }, h('span', {}, label), el) };
    };
    const dni = input('dni', 'DNI (8 dígitos)', val('dni'), { inputmode: 'numeric', maxlength: 8, ...(editing ? { disabled: true } : { required: true }) });
    const apellidos = input('apellidos', 'Apellidos', val('apellidos'), { required: true, maxlength: 120 });
    const nombres = input('nombres', 'Nombres', val('nombres'), { required: true, maxlength: 120 });
    const pabellon = input('pabellon', 'Pabellón', val('pabellon', st.pabellon), { required: true, maxlength: 40 });
    const aula = input('aula', 'Aula', val('aula', st.aula), { required: true, maxlength: 40 });
    const carpeta = input('carpeta', 'Carpeta', val('carpeta'), { required: true, maxlength: 40 });
    const carrera = input('carrera', 'Carrera (opcional)', val('carrera'), { maxlength: 120 });
    const codigo = input('codigo', 'Código de postulante (opcional)', val('codigo'), { maxlength: 40 });
    const error = h('p', { class: 'error', role: 'alert' });
    const save = h('button', { class: 'btn', type: 'submit' }, editing ? 'Guardar cambios' : 'Agregar al padrón');

    // Al elegir el aula se propone la siguiente carpeta libre.
    async function suggest() {
      if (editing || carpeta.el.value.trim() || !pabellon.el.value.trim() || !aula.el.value.trim()) return;
      try {
        const q = new URLSearchParams({ pabellon: pabellon.el.value.trim(), aula: aula.el.value.trim() });
        carpeta.el.value = (await api(`/exams/${exam.id}/carpeta-sugerida?${q}`)).carpeta;
      } catch {}
    }
    aula.el.addEventListener('change', suggest);
    pabellon.el.addEventListener('change', suggest);

    const form = h(
      'form',
      {
        class: 'edit-form',
        onsubmit: async (e) => {
          e.preventDefault();
          error.textContent = '';
          save.disabled = true;
          const body = {
            apellidos: apellidos.el.value, nombres: nombres.el.value,
            pabellon: pabellon.el.value, aula: aula.el.value, carpeta: carpeta.el.value,
            carrera: carrera.el.value, codigo: codigo.el.value,
          };
          try {
            if (editing) await api(`/postulantes/${row.id}`, { method: 'PATCH', body });
            else await api(`/exams/${exam.id}/padron/postulantes`, { method: 'POST', body: { dni: dni.el.value.trim(), ...body } });
            toast(editing ? 'Cambios guardados' : 'Postulante agregado');
            formSlot.replaceChildren();
            await refreshAll();
          } catch (ex) {
            error.textContent = ex.message;
            save.disabled = false;
          }
        },
      },
      h('h3', { class: 'page-title', style: { 'font-size': '17px' } }, editing ? `Editar a ${row.apellidos}, ${row.nombres}` : 'Agregar un postulante'),
      editing && h('p', { class: 'muted small' }, 'El DNI no se puede cambiar. Si se escribió mal, elimina a la persona (si no tiene ingresos) y agrégala de nuevo.'),
      h('div', { class: 'form-grid' }, dni.wrap, apellidos.wrap, nombres.wrap, pabellon.wrap, aula.wrap, carpeta.wrap, carrera.wrap, codigo.wrap),
      error,
      h('div', { class: 'form-row' }, save, h('button', { class: 'btn quiet', type: 'button', onclick: () => formSlot.replaceChildren() }, 'Cancelar')),
    );
    formSlot.replaceChildren(form);
    (editing ? apellidos : dni).el.focus();
    form.scrollIntoView({ block: 'nearest' });
  }

  // ───────── Carga de datos ─────────
  async function load() {
    const qs = new URLSearchParams({ page: st.page, limit: PAGE });
    if (st.q.trim().length >= 2) qs.set('q', st.q.trim());
    if (st.pabellon) qs.set('pabellon', st.pabellon);
    if (st.aula) qs.set('aula', st.aula);
    try {
      st.data = await api(`/exams/${exam.id}/padron?${qs}`);
      renderTable();
    } catch (e) {
      toast(e.message);
    }
  }
  async function loadFacets() {
    try {
      st.facets = (await api(`/exams/${exam.id}/summary`)).pabellones;
      fillSelects();
    } catch {}
  }
  async function refreshAll() {
    await Promise.all([load(), loadFacets()]);
    onChange();
  }

  root.append(
    h('h2', { class: 'page-title', style: { 'font-size': '19px', 'margin-bottom': '12px' } }, 'Postulantes del padrón'),
    h(
      'div',
      { class: 'toolbar' },
      h('label', { class: 'field grow', for: 'pad-buscar' }, h('span', {}, 'Buscar'), search),
      h('label', { class: 'field', for: 'pad-pab' }, h('span', {}, 'Pabellón'), pabSel),
      h('label', { class: 'field', for: 'pad-aula' }, h('span', {}, 'Aula'), aulaSel),
      addBtn,
    ),
    formSlot,
    tableSlot,
    pagerSlot,
  );

  load();
  loadFacets();
  return { el: root, reload: refreshAll };
}
