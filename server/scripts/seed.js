/**
 * Deja listo un examen de demostración para probar con un celular:
 * crea el examen, carga el padrón sintético (sample/padron-demo.csv) y crea un código de controlador.
 *
 *   node scripts/seed.js --password <clave-de-la-comisión> [--url http://localhost:3000]
 *
 * Los datos de acceso se escriben en server/data/acceso-demo.txt (carpeta ignorada por git),
 * no se imprimen, para no dejar el código de acceso en el historial de la terminal.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const base = arg('url', 'http://localhost:3000').replace(/\/$/, '');
const password = arg('password', process.env.ADMIN_PASSWORD);
if (!password) {
  console.error('Falta --password (la contraseña de la comisión).');
  process.exit(1);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function api(path, { method = 'GET', body, csv, cookie } = {}) {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(csv !== undefined ? { 'Content-Type': 'text/csv' } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: csv ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data.message ?? ''}`);
  return { data, res };
}

const login = await api('/admin/login', { method: 'POST', body: { password } });
const cookie = login.res.headers.get('set-cookie').split(';')[0];

const fecha = new Date().toISOString().slice(0, 10);
const { data: exam } = await api('/exams', { method: 'POST', cookie, body: { name: `Demostración ${fecha}`, exam_date: fecha } });
const csv = readFileSync(join(root, 'sample', 'padron-demo.csv'), 'utf8');
const imp = await api(`/exams/${exam.id}/padron`, { method: 'POST', cookie, csv });
const { data: ctl } = await api('/controllers', { method: 'POST', cookie, body: { name: 'Controlador de prueba' } });

const port = new URL(base).port || '80';
const lan = Object.values(networkInterfaces())
  .flat()
  .filter((i) => i && i.family === 'IPv4' && !i.internal)
  .map((i) => `${i.address}:${port}`);

const out = join(root, 'data', 'acceso-demo.txt');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(
  out,
  [
    'Datos de acceso para probar la app móvil (demostración, datos sintéticos)',
    '',
    `Examen:              ${exam.name} (${imp.data.insertadas} postulantes)`,
    `Código de acceso:    ${ctl.token}`,
    `Dirección del servidor (prueba una de estas en el celular):`,
    ...lan.map((a) => `    ${a}`),
    '',
    `Panel de la comisión: ${base}  (contraseña: la que imprimió el servidor al arrancar)`,
    '',
    'Pabellones A, B y C; aulas 101 a 104; 20 carpetas por aula.',
    'Los DNI del padrón (rango 90000000-99999999) no existen, así que Asistencia dirá',
    '"no figura en el padrón" con tu DNIe real: úsalo para probar Registro.',
    '',
  ].join('\n'),
  'utf8',
);
console.log(`Listo: examen #${exam.id} con ${imp.data.insertadas} postulantes y un código de controlador.`);
console.log(`Datos de acceso guardados en ${out}`);
