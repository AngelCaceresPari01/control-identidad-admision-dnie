/** Utilidades de DOM. Todo el texto entra por textContent: nunca se interpreta HTML. */

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style') for (const [p, val] of Object.entries(v)) el.style.setProperty(p, val);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const nf = new Intl.NumberFormat('es-PE');
export const nf1 = new Intl.NumberFormat('es-PE', { maximumFractionDigits: 1 });

export function hora(iso) {
  return new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function fechaHora(iso) {
  return new Date(iso).toLocaleString('es-PE', { dateStyle: 'short', timeStyle: 'short', hour12: false });
}

/** "ahora", "hace 5 min", "hace 2 h" */
export function relTime(iso) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 45) return 'ahora';
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 86400) return `hace ${Math.round(s / 3600)} h`;
  return fechaHora(iso);
}

/** Texto que se refresca solo (ver refreshTimes). */
export function timeEl(iso, tag = 'span') {
  return h(tag, { class: 'muted small', dataset: { t: iso } }, relTime(iso));
}

export function refreshTimes(root = document) {
  for (const el of root.querySelectorAll('[data-t]')) el.textContent = relTime(el.dataset.t);
}

let toastTimer;
export function toast(msg) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, msg);
  document.body.append(el);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.remove(), 3500);
}

export const STATUS_LABEL = {
  ADMITIDO: 'Admitido',
  REDIRIGIDO: 'Redirigido',
  DENEGADO: 'Denegado',
  OBSERVADO: 'Observado',
};

export const CODE_LABEL = {
  NO_EMPADRONADO: 'DNI fuera del padrón',
  INGRESO_DUPLICADO: 'DNI ya ingresó en otra aula',
  ROSTRO_NO_COINCIDE: 'Rostro no coincide con el chip',
  ROSTRO_DUDOSO: 'Rostro dudoso',
  SIN_COMPARACION_FACIAL: 'Sin comparación facial',
  DENEGADO_POR_CONTROLADOR: 'Ingreso denegado por el controlador',
  CHIP_NO_VERIFICADO: 'Datos sin leer del chip',
  DNI_VENCIDO: 'DNI vencido',
  NOMBRE_NO_COINCIDE: 'Nombre distinto al del padrón',
  REGISTRADO_EN_SITIO: 'Registrado en sitio desde la app',
};
