/**
 * Lectura y validación del padrón de postulantes en CSV.
 *
 * Columnas (el orden no importa; se ignoran tildes y mayúsculas):
 *   obligatorias: dni, apellidos, nombres, pabellon, aula, carpeta
 *   opcionales:   codigo, carrera
 * Acepta separador coma, punto y coma (Excel en español) o tabulador.
 */

const strip = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

const ALIASES = {
  dni: ['dni', 'documento', 'nro_dni', 'num_dni'],
  apellidos: ['apellidos', 'apellido', 'ape_nom'],
  nombres: ['nombres', 'nombre'],
  pabellon: ['pabellon', 'edificio'],
  aula: ['aula', 'salon'],
  carpeta: ['carpeta', 'asiento', 'carpeta_nro'],
  codigo: ['codigo', 'cod_postulante', 'codigo_postulante'],
  carrera: ['carrera', 'escuela', 'programa'],
};
const REQUIRED = ['dni', 'apellidos', 'nombres', 'pabellon', 'aula', 'carpeta'];
export const MAX_ROWS = 200_000;

function detectDelimiter(headerLine) {
  const counts = [',', ';', '\t'].map((d) => [d, headerLine.split(d).length - 1]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

/** Parser CSV (RFC 4180): comillas dobles, comillas escapadas ("") y saltos de línea dentro de campos. */
export function parseCsv(text, delimiter) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let rowLine = 1;
  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    if (!(row.length === 1 && row[0].trim() === '')) rows.push({ cells: row, line: rowLine });
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else {
        if (c === '\n') line++;
        field += c;
      }
    } else if (c === '"' && field === '') {
      inQuotes = true;
    } else if (c === delimiter) {
      pushField();
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      pushRow();
      line++;
      rowLine = line;
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) pushRow();
  return rows;
}

/**
 * @param {string} text contenido del CSV
 * @returns {{rows: object[], errors: {line:number, message:string}[], padded: number, total: number, delimiter: string}}
 */
export function parsePadronCsv(text) {
  const clean = String(text ?? '').replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? '';
  const delimiter = detectDelimiter(firstLine);
  const all = parseCsv(clean, delimiter);
  const errors = [];
  if (all.length === 0) {
    return { rows: [], errors: [{ line: 1, message: 'El archivo está vacío' }], padded: 0, total: 0, delimiter };
  }

  const header = all[0].cells.map(strip);
  const col = {};
  for (const [key, names] of Object.entries(ALIASES)) {
    const idx = header.findIndex((h) => names.includes(h));
    if (idx >= 0) col[key] = idx;
  }
  const missing = REQUIRED.filter((k) => col[k] === undefined);
  if (missing.length) {
    return {
      rows: [],
      errors: [{ line: all[0].line, message: `Faltan columnas obligatorias: ${missing.join(', ')}` }],
      padded: 0,
      total: all.length - 1,
      delimiter,
    };
  }

  const body = all.slice(1);
  if (body.length > MAX_ROWS) {
    return { rows: [], errors: [{ line: 1, message: `El padrón supera el máximo de ${MAX_ROWS} filas` }], padded: 0, total: body.length, delimiter };
  }

  const seen = new Set();
  const rows = [];
  let padded = 0;
  for (const { cells, line } of body) {
    const get = (k) => (col[k] === undefined ? '' : (cells[col[k]] ?? '').trim());

    let dni = get('dni').replace(/[\s.-]/g, '');
    if (!/^\d+$/.test(dni) || dni.length > 8) {
      errors.push({ line, message: `DNI inválido "${get('dni')}": debe tener 8 dígitos` });
      continue;
    }
    if (dni.length < 8) {
      // Excel suele quitar los ceros iniciales de los DNI (p. ej. 04123456 → 4123456).
      dni = dni.padStart(8, '0');
      padded++;
    }
    const missingField = ['apellidos', 'nombres', 'pabellon', 'aula', 'carpeta'].find((k) => !get(k));
    if (missingField) {
      errors.push({ line, message: `DNI ${dni}: falta "${missingField}"` });
      continue;
    }
    if (seen.has(dni)) {
      errors.push({ line, message: `DNI ${dni} repetido en el archivo (se conserva la primera fila)` });
      continue;
    }
    seen.add(dni);
    rows.push({
      dni,
      apellidos: get('apellidos'),
      nombres: get('nombres'),
      pabellon: get('pabellon'),
      aula: get('aula'),
      carpeta: get('carpeta'),
      codigo: get('codigo') || null,
      carrera: get('carrera') || null,
    });
  }
  return { rows, errors, padded, total: body.length, delimiter };
}
