/**
 * Motor de decisión del control de identidad.
 *
 * Es una función pura: recibe lo que el controlador de aula verificó en campo
 * y devuelve el estado del ingreso y las banderas (flags) que se convierten en
 * alertas para la comisión. No toca la base de datos, así se prueba a fondo.
 */
import { invalid } from './http.js';

export const STATUS = Object.freeze({
  ADMITIDO: 'ADMITIDO', //     identidad verificada y en su aula
  OBSERVADO: 'OBSERVADO', //   admitido por el controlador pese a una bandera crítica
  REDIRIGIDO: 'REDIRIGIDO', // identidad verificada, pero debe ir a otra aula
  DENEGADO: 'DENEGADO', //     no ingresa
});

/** Estados en los que la persona queda dentro del aula. */
export const INSIDE = Object.freeze([STATUS.ADMITIDO, STATUS.OBSERVADO]);

export const DECISIONS = Object.freeze(['admit', 'redirect', 'deny']);

/** Normaliza para comparar (sin tildes, mayúsculas ni espacios de más). */
export const norm = (s) =>
  String(s ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

/** Fecha de hoy (YYYY-MM-DD) en hora de Perú (UTC-5, sin horario de verano). */
export function limaToday(now = new Date()) {
  return new Date(now.getTime() - 5 * 3600_000).toISOString().slice(0, 10);
}

/**
 * @typedef {{code:string, severity:'info'|'warning'|'critical', message:string}} Flag
 *
 * @param {object} args
 * @param {object|null} args.postulante  fila del padrón o null si el DNI no figura
 * @param {object[]} args.prior          ingresos previos de ese DNI en este examen
 * @param {object} args.input            lo enviado por la app (ya validado)
 * @param {{match:number, reject:number}} args.thresholds
 * @param {string} args.today            YYYY-MM-DD
 * @returns {{status:string, flags:Flag[], wrongRoom:boolean, requiresNote:boolean}}
 */
export function evaluateCheckin({ postulante, prior, input, thresholds, today }) {
  /** @type {Flag[]} */
  const flags = [];
  const add = (code, severity, message) => flags.push({ code, severity, message });

  const scanned = `Pabellón ${input.scanned_pabellon}, Aula ${input.scanned_aula}`;
  const wrongRoom =
    !!postulante &&
    (norm(postulante.pabellon) !== norm(input.scanned_pabellon) ||
      norm(postulante.aula) !== norm(input.scanned_aula));

  // 1) Padrón y ubicación
  if (!postulante) {
    add('NO_EMPADRONADO', 'critical', `El DNI ${input.dni} no figura en el padrón de este examen.`);
  } else if (wrongRoom) {
    add(
      'AULA_INCORRECTA',
      'info',
      `Le corresponde Pabellón ${postulante.pabellon}, Aula ${postulante.aula}, Carpeta ${postulante.carpeta}; se presentó en ${scanned}.`,
    );
  }

  // 2) Ingresos previos del mismo DNI
  const earlier = prior.find((p) => INSIDE.includes(p.status));
  if (earlier) {
    const where = `Pabellón ${earlier.scanned_pabellon}, Aula ${earlier.scanned_aula}`;
    const sameRoom =
      norm(earlier.scanned_pabellon) === norm(input.scanned_pabellon) &&
      norm(earlier.scanned_aula) === norm(input.scanned_aula);
    if (sameRoom) {
      add('REINGRESO', 'info', `El DNI ya había ingresado a esta aula (${where}).`);
    } else {
      add(
        'INGRESO_DUPLICADO',
        'critical',
        `El DNI ${input.dni} ya ingresó en ${where}. Podría haber dos personas usando el mismo documento.`,
      );
    }
  }

  // 3) Comparación facial (similitud coseno entre la foto del chip y el rostro en vivo)
  const score = input.face_score;
  if (score === null || score === undefined) {
    add('SIN_COMPARACION_FACIAL', 'warning', 'No se realizó la comparación facial automática.');
  } else if (score < thresholds.reject) {
    add('ROSTRO_NO_COINCIDE', 'critical', `El rostro no coincide con la foto del chip (similitud ${score.toFixed(2)}).`);
  } else if (score < thresholds.match) {
    add('ROSTRO_DUDOSO', 'warning', `Similitud facial dudosa (${score.toFixed(2)}): requiere criterio del controlador.`);
  }

  // 4) Documento
  if (!input.chip_verified) {
    add('CHIP_NO_VERIFICADO', 'warning', 'Los datos no se leyeron del chip del DNIe (verificación solo visual).');
  }
  if (input.doc_expiry && input.doc_expiry < today) {
    add('DNI_VENCIDO', 'warning', `El DNI venció el ${input.doc_expiry}.`);
  }
  if (input.name_match === false) {
    add('NOMBRE_NO_COINCIDE', 'warning', 'Los nombres del chip no coinciden con los del padrón.');
  }
  // Quien se inscribió en sitio no vino del padrón oficial: la comisión debe enterarse cuando ingresa.
  if (postulante?.origen === 'app') {
    add('REGISTRADO_EN_SITIO', 'warning', 'Fue registrado en sitio desde la app; no figuraba en el padrón cargado por la comisión.');
  }

  // 5) Decisión del controlador → estado final
  let status;
  if (!postulante) {
    status = STATUS.DENEGADO; // sin carpeta asignada nunca se admite
  } else if (input.decision === 'deny') {
    status = STATUS.DENEGADO;
    add('DENEGADO_POR_CONTROLADOR', 'critical', 'El controlador denegó el ingreso.');
  } else if (input.decision === 'redirect') {
    if (!wrongRoom) throw invalid('decision_invalida', 'No hay nada que redirigir: el postulante está en su aula.');
    status = STATUS.REDIRIGIDO;
  } else {
    if (wrongRoom) throw invalid('decision_invalida', 'No se puede admitir: el postulante pertenece a otra aula.');
    status = flags.some((f) => f.severity === 'critical') ? STATUS.OBSERVADO : STATUS.ADMITIDO;
  }

  const requiresNote =
    (!!postulante && input.decision === 'deny') || status === STATUS.OBSERVADO || !input.chip_verified;

  return { status, flags, wrongRoom, requiresNote };
}
