import { api } from './api.js';
import { fechaHora, h, relTime, toast } from './dom.js';

export function mountControladores(ctx) {
  const { main } = ctx;
  const tokenSlot = h('div', { 'aria-live': 'polite' });
  const tableSlot = h('div');

  const name = h('input', { class: 'input', id: 'ctl-nombre', placeholder: 'Controlador Pabellón A, aula 101', required: true, minlength: 3, maxlength: 80 });
  const btn = h('button', { class: 'btn', type: 'submit' }, 'Crear controlador');

  const form = h(
    'form',
    {
      class: 'form-row',
      onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true;
        try {
          const c = await api('/controllers', { method: 'POST', body: { name: name.value } });
          name.value = '';
          showToken(c);
          await load();
        } catch (ex) {
          toast(ex.message);
        } finally {
          btn.disabled = false;
        }
      },
    },
    h('label', { class: 'field', for: 'ctl-nombre', style: { flex: '1 1 320px' } }, h('span', {}, 'Nombre del controlador'), name),
    btn,
  );

  function showToken(c) {
    const code = h('p', { class: 'token', id: 'codigo-nuevo' }, c.token);
    tokenSlot.replaceChildren(
      h(
        'div',
        { class: 'token-box' },
        h('p', {}, h('b', {}, `Código de acceso de ${c.name}`)),
        code,
        h('p', { class: 'small' }, `Cópialo ahora: no se vuelve a mostrar. En la app móvil escribe este código y la dirección del servidor: ${location.origin}`),
        h(
          'div',
          {},
          h(
            'button',
            {
              class: 'btn small',
              onclick: async () => {
                try {
                  await navigator.clipboard.writeText(c.token);
                  toast('Código copiado');
                } catch {
                  // El portapapeles solo existe en HTTPS o localhost.
                  getSelection().selectAllChildren(code);
                  toast('Selecciona el código y cópialo con Ctrl+C');
                }
              },
            },
            'Copiar código',
          ),
        ),
      ),
    );
  }

  async function load() {
    const list = await api('/controllers');
    tableSlot.replaceChildren(
      list.length
        ? h(
            'table',
            {},
            h('thead', {}, h('tr', {}, ['Nombre', 'Estado', 'Creado', 'Última actividad', ''].map((t) => h('th', { scope: 'col' }, t)))),
            h(
              'tbody',
              {},
              list.map((c) =>
                h(
                  'tr',
                  {},
                  h('td', {}, h('b', {}, c.name)),
                  h('td', { class: c.active ? '' : 'muted' }, c.active ? 'Activo' : 'Desactivado'),
                  h('td', { class: 'small muted' }, fechaHora(c.created_at)),
                  h('td', { class: 'small muted' }, c.last_seen_at ? relTime(c.last_seen_at) : 'Nunca'),
                  h(
                    'td',
                    {},
                    h(
                      'button',
                      {
                        class: 'btn quiet small',
                        onclick: async () => {
                          await api(`/controllers/${c.id}`, { method: 'PATCH', body: { active: !c.active } });
                          toast(c.active ? 'Controlador desactivado' : 'Controlador activado');
                          load();
                        },
                      },
                      c.active ? 'Desactivar' : 'Activar',
                    ),
                  ),
                ),
              ),
            ),
          )
        : h('p', { class: 'muted' }, 'Todavía no hay controladores. Crea uno por cada aula; su código le permite usar la app móvil.'),
    );
  }

  main.append(
    h(
      'div',
      { class: 'stack' },
      h('h1', { class: 'page-title' }, 'Controladores de aula'),
      h(
        'section',
        { class: 'panel' },
        h('p', { class: 'muted small', style: { 'margin-bottom': '12px' } }, 'Cada controlador usa la app móvil con su propio código. Si pierde el celular, desactiva su código aquí.'),
        form,
        tokenSlot,
      ),
      h('section', { class: 'panel' }, tableSlot),
    ),
  );
  load().catch((e) => toast(e.message));
  return {};
}
