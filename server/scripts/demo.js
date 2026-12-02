/**
 * Simula controladores de aula verificando postulantes contra un servidor en marcha,
 * para ver el panel de la comisión moverse en tiempo real sin necesidad de celulares.
 *
 *   node scripts/demo.js --password <clave> [--url http://localhost:3000] [--ms 700] [--n 150]
 *
 * Crea un examen "Demo", importa sample/padron-demo.csv y registra ingresos con una
 * mezcla realista: la mayoría correctos y algunos casos sospechosos.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : def;
};
const url = arg('url', 'http://localhost:3000').replace(/\/$/, '') + '/api';
const password = arg('password', process.env.ADMIN_PASSWORD);
const delay = Number(arg('ms', 700));
const count = Number(arg('n', 150));
if (!password) {
  console.error('Falta --password (la contraseña de la comisión que imprime el servidor al arrancar).');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let cookie = '';
async function api(path, { method = 'GET', body, token, csv } = {}) {
  const res = await fetch(url + path, {
    method,
    headers: {
      ...(csv ? { 'Content-Type': 'text/csv' } : body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(!token && cookie ? { Cookie: cookie } : {}),
    },
    body: csv ?? (body ? JSON.stringify(body) : undefined),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} → ${res.status} ${data.message ?? ''}`);
  return { data, res };
}

// 1) Preparación
const login = await api('/admin/login', { method: 'POST', body: { password } });
cookie = login.res.headers.get('set-cookie').split(';')[0];
const { data: exam } = await api('/exams', { method: 'POST', body: { name: `Demo ${new Date().toLocaleTimeString('es-PE')}`, exam_date: new Date().toISOString().slice(0, 10) } });
const csv = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'sample', 'padron-demo.csv'), 'utf8');
const imp = await api(`/exams/${exam.id}/padron`, { method: 'POST', csv });
console.log(`Examen #${exam.id} creado con ${imp.data.insertadas} postulantes. Abre el panel y elígelo.`);

const lines = csv.trim().split('\n').slice(1).map((l) => l.split(','));
const people = lines.map(([dni, , , pabellon, aula, carpeta]) => ({ dni, pabellon, aula, carpeta }));
const aulas = [...new Map(people.map((p) => [`${p.pabellon}|${p.aula}`, p])).values()];

const controllers = [];
for (const a of aulas) {
  const { data } = await api('/controllers', { method: 'POST', body: { name: `Controlador ${a.pabellon}-${a.aula}` } });
  controllers.push({ token: data.token, pabellon: a.pabellon, aula: a.aula });
}

// 2) Simulación
const pool = [...people].sort(() => Math.random() - 0.5);
const inside = [];
const stats = {};
for (let i = 0; i < Math.min(count, pool.length); i++) {
  const p = pool[i];
  const own = controllers.find((c) => c.pabellon === p.pabellon && c.aula === p.aula);
  // ~5 % de los postulantes se equivoca de aula y es redirigido.
  const ctl = Math.random() < 0.05 ? controllers[Math.floor(Math.random() * controllers.length)] : own;
  const r = Math.random();
  const base = {
    client_id: crypto.randomUUID(),
    dni: p.dni,
    scanned_pabellon: ctl.pabellon,
    scanned_aula: ctl.aula,
    decision: 'admit',
    face_score: +(0.62 + Math.random() * 0.3).toFixed(3),
    chip_verified: true,
    doc_expiry: '2031-05-20',
    name_match: true,
  };
  let body = base;
  const wrongRoom = !(ctl.pabellon === p.pabellon && ctl.aula === p.aula);
  if (wrongRoom) body = { ...base, decision: 'redirect' };
  else if (r < 0.04) body = { ...base, face_score: 0.08, decision: 'deny', note: 'El rostro no coincide con la foto del chip' }; // suplantación
  else if (r < 0.08) body = { ...base, face_score: 0.41 }; // dudoso
  else if (r < 0.1) body = { ...base, doc_expiry: '2026-01-15' }; // DNI vencido
  else if (r < 0.12) body = { ...base, dni: String(98000000 + Math.floor(Math.random() * 999999)), decision: 'deny', note: 'No figura en el padrón' }; // no empadronado
  else if (r < 0.14 && inside.length) {
    const other = inside[Math.floor(Math.random() * inside.length)]; // mismo DNI en otra aula
    const ctl2 = controllers.find((c) => c.aula !== other.aula) ?? ctl;
    body = { ...base, dni: other.dni, scanned_pabellon: ctl2.pabellon, scanned_aula: ctl2.aula, decision: 'deny', note: 'Este DNI ya ingresó en otra aula' };
  }
  try {
    const { data } = await api(`/exams/${exam.id}/checkins`, { method: 'POST', token: ctl.token, body });
    stats[data.status] = (stats[data.status] ?? 0) + 1;
    if (data.status === 'ADMITIDO') inside.push(p);
    process.stdout.write(`\r${i + 1}/${Math.min(count, pool.length)}  ${JSON.stringify(stats)}   `);
  } catch (e) {
    console.error(`\n${e.message}`);
  }
  await sleep(delay * (0.4 + Math.random() * 1.2));
}
console.log('\nSimulación terminada.');
