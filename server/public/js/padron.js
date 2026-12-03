import { api } from './api.js';
import { fechaHora, h, nf, toast } from './dom.js';
import { postulantesSection } from './postulantes.js';

const PLANTILLA =
  'dni,apellidos,nombres,pabellon,aula,carpeta,codigo,carrera\n' +
  '90000001,APELLIDO PATERNO APELLIDO MATERNO,NOMBRES,A,101,1,P26-00001,Carrera\n' +
  '90000002,APELLIDO PATERNO APELLIDO MATERNO,NOMBRES,A,101,2,P26-00002,Carrera\n';

export function mountPadron(ctx) {
  const { main, state } = ctx;

  // ───────── Crear examen ─────────
  const name = h('input', { class: 'input', id: 'ex-nombre', placeholder: 'Examen de admisión 2026-II', required: true, minlength: 3, maxlength: 120 });
  const date = h('input', { class: 'input', id: 'ex-fecha', type: 'date' });
  const createBtn = h('button', { class: 'btn', type: 'submit' }, 'Crear examen');
  const createForm = h(
    'form',
    {
      class: 'form-row',
      onsubmit: async (e) => {
        e.preventDefault();
        createBtn.disabled = true;
        try {
          const ex = await api('/exams', { method: 'POST', body: { name: name.value, exam_date: date.value || null } });
          state.examId = ex.id;
          localStorage.setItem('examId', ex.id);
          await ctx.loadExams();
          toast('Examen creado. Ahora carga su padrón.');
          ctx.reroute();
        } catch (ex) {
          toast(ex.message);
          createBtn.disabled = false;
        }
      },
    },
    h('label', { class: 'field', for: 'ex-nombre', style: { flex: '1 1 280px' } }, h('span', {}, 'Nombre del examen'), name),
    h('label', { class: 'field', for: 'ex-fecha' }, h('span', {}, 'Fecha'), date),
    createBtn,
  );

  // ───────── Cargar padrón ─────────
  const exam = ctx.exam;
  const reportEl = h('div', { 'aria-live': 'polite' });
  let csvText = null;

  const file = h('input', {
    class: 'input',
    type: 'file',
    accept: '.csv,text/csv,text/plain',
    id: 'archivo',
    onchange: async () => {
      const f = file.files[0];
      reportEl.replaceChildren();
      csvText = null;
      if (!f) return;
      csvText = await f.text();
      try {
        const r = await api(`/exams/${exam.id}/padron?dry_run=1`, { method: 'POST', csv: csvText });
        renderReport(r, false);
      } catch (e) {
        reportEl.replaceChildren(h('p', { class: 'error' }, e.message));
      }
    },
  });

  function renderReport(r, applied) {
    const apply = h(
      'button',
      {
        class: 'btn',
        onclick: async () => {
          apply.disabled = true;
          try {
            const res = await api(`/exams/${exam.id}/padron`, { method: 'POST', csv: csvText });
            renderReport(res, true);
            await ctx.loadExams();
            lista?.reload();
            toast('Padrón importado');
          } catch (e) {
            toast(e.message);
            apply.disabled = false;
          }
        },
      },
      `Importar ${nf.format(r.validas)} postulantes`,
    );
    reportEl.replaceChildren(
      h(
        'div',
        { class: 'report' },
        h(
          'p',
          {},
          applied
            ? h('b', {}, `Listo: se agregaron ${nf.format(r.insertadas)} y se actualizaron ${nf.format(r.actualizadas)} postulantes.`)
            : h('b', {}, `${nf.format(r.validas)} filas válidas de ${nf.format(r.total)}.`),
        ),
        r.con_ceros_agregados > 0 && h('p', { class: 'muted small' }, `A ${nf.format(r.con_ceros_agregados)} DNI se les agregó el cero inicial que Excel había quitado.`),
        r.total_errores > 0 &&
          h(
            'div',
            {},
            h('p', { class: 'error' }, `${nf.format(r.total_errores)} filas con problemas (no se importarán)${r.total_errores > r.errores.length ? `; se muestran las primeras ${r.errores.length}` : ''}:`),
            h('ul', {}, r.errores.map((e) => h('li', {}, `Línea ${e.line}: ${e.message}`))),
          ),
        !applied && r.validas > 0 && h('div', {}, apply),
      ),
    );
  }

  const plantilla = h('a', { href: '#', onclick: (e) => {
    e.preventDefault();
    const url = URL.createObjectURL(new Blob([PLANTILLA], { type: 'text/csv' }));
    const a = h('a', { href: url, download: 'plantilla-padron.csv' });
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } }, 'Descargar plantilla CSV');

  // ───────── Registrados en sitio desde la app ─────────
  const registrosSlot = h('div');
  async function loadRegistros() {
    if (!exam) return;
    const rows = await api(`/exams/${exam.id}/registros`);
    registrosSlot.replaceChildren(
      rows.length
        ? h(
            'table',
            {},
            h('thead', {}, h('tr', {}, ['Postulante', 'DNI', 'Ubicación', 'Registrado por', 'Cuándo', 'Ingresó'].map((t) => h('th', { scope: 'col' }, t)))),
            h(
              'tbody',
              {},
              rows.map((r) =>
                h(
                  'tr',
                  {},
                  h('td', {}, h('b', {}, `${r.apellidos}, ${r.nombres}`)),
                  h('td', { class: 'num' }, r.dni),
                  h('td', {}, `Pabellón ${r.pabellon}, aula ${r.aula}, carpeta ${r.carpeta}`),
                  h('td', {}, r.controller ?? '—'),
                  h('td', { class: 'small muted' }, fechaHora(r.registrado_en)),
                  h('td', {}, r.ingreso ? 'Sí' : 'No'),
                ),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'Ningún controlador ha registrado postulantes en sitio.'),
    );
  }
  loadRegistros().catch((e) => toast(e.message));

  // ───────── Lista de postulantes: ver, agregar, editar, eliminar ─────────
  const lista = exam ? postulantesSection({ exam, onChange: () => loadRegistros().catch(() => {}) }) : null;

  main.append(
    h(
      'div',
      { class: 'stack' },
      h('h1', { class: 'page-title' }, 'Padrón de postulantes'),
      lista?.el,
      h('section', { class: 'panel' }, h('h2', { class: 'page-title', style: { 'font-size': '19px' } }, 'Crear un examen'), h('p', { class: 'muted small', style: { 'margin-bottom': '12px' } }, 'Cada examen tiene su propio padrón. Después de crearlo, carga el archivo de postulantes.'), createForm),
      exam
        ? h(
            'section',
            { class: 'panel' },
            h('h2', { class: 'page-title', style: { 'font-size': '19px' } }, `Cargar padrón de «${exam.name}»`),
            h('p', { class: 'muted small', style: { 'margin-bottom': '4px' } }, `Hoy tiene ${nf.format(exam.empadronados)} postulantes. Si vuelves a cargar un archivo, se actualizan los DNI existentes y se agregan los nuevos; los ingresos ya registrados no se pierden.`),
            h('p', { class: 'small', style: { 'margin-bottom': '14px' } }, 'Columnas obligatorias: dni, apellidos, nombres, pabellon, aula, carpeta. Opcionales: codigo, carrera. Acepta coma o punto y coma. ', plantilla, '.'),
            h('label', { class: 'field', for: 'archivo' }, h('span', {}, 'Archivo CSV'), file),
            reportEl,
          )
        : h('p', { class: 'muted' }, 'Crea un examen para poder cargar su padrón.'),
      exam &&
        h(
          'section',
          { class: 'panel', style: { 'max-width': '1100px' } },
          h('h2', { class: 'page-title', style: { 'font-size': '19px' } }, 'Registrados en sitio desde la app'),
          h('p', { class: 'muted small', style: { 'margin-bottom': '12px' } }, 'Los controladores pueden inscribir a quien no figura en el padrón leyendo su DNIe. Revísalos: cuando ingresen, aparecerá una alerta. Si cargas un padrón que los incluya, dejan de listarse aquí.'),
          registrosSlot,
        ),
    ),
  );
  return {};
}
