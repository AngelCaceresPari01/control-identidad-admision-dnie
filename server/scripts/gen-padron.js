/**
 * Genera un padrón de demostración 100% sintético (server/sample/padron-demo.csv).
 *
 * Los DNI usan el rango 90000000–99999999, que RENIEC todavía no ha emitido, y
 * los nombres se combinan al azar: ninguna fila corresponde a una persona real.
 *
 *   node scripts/gen-padron.js [cantidad]   (por defecto 240)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const total = Number(process.argv[2]) || 240;
const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'sample', 'padron-demo.csv');

// PRNG determinista (mulberry32) para que el archivo sea reproducible.
let seed = 20261206;
const rnd = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pick = (a) => a[Math.floor(rnd() * a.length)];

const apellidos = ['QUISPE', 'MAMANI', 'HUAMAN', 'CCAMA', 'FLORES', 'CONDORI', 'CHOQUE', 'APAZA', 'RAMOS', 'TICONA', 'COAQUIRA', 'VARGAS', 'CALLA', 'PEREZ', 'GUTIERREZ', 'SALAS', 'RIOS', 'MENDOZA', 'CHAMBI', 'PARI', 'TORRES', 'ARIAS', 'LOPE', 'CRUZ'];
const nombresM = ['JUAN CARLOS', 'LUIS ALBERTO', 'JOSE MIGUEL', 'DIEGO ARMANDO', 'CESAR', 'RENATO', 'EDWIN', 'MARCO ANTONIO', 'JORGE', 'PAUL'];
const nombresF = ['ANA MARIA', 'LUCIA', 'ROSA ELENA', 'MILAGROS', 'CAMILA', 'SOFIA', 'KAREN', 'DIANA CAROLINA', 'FIORELA', 'YESENIA'];
const carreras = ['Medicina Humana', 'Ingeniería de Sistemas', 'Derecho', 'Enfermería', 'Biología', 'Ingeniería Civil', 'Administración', 'Contabilidad', 'Arquitectura', 'Psicología'];

const pabellones = ['A', 'B', 'C'];
const aulasPorPabellon = 4;
const carpetasPorAula = 20;

const usados = new Set();
const filas = ['dni,apellidos,nombres,pabellon,aula,carpeta,codigo,carrera'];
for (let i = 0; i < total; i++) {
  let dni;
  do dni = String(90000000 + Math.floor(rnd() * 10000000));
  while (usados.has(dni));
  usados.add(dni);

  const slot = Math.floor(i / carpetasPorAula); // aula consecutiva
  const pabellon = pabellones[Math.floor(slot / aulasPorPabellon) % pabellones.length];
  const aula = String(101 + (slot % aulasPorPabellon) + 100 * Math.floor(slot / (aulasPorPabellon * pabellones.length)));
  const carpeta = String((i % carpetasPorAula) + 1);
  const nombre = pick(rnd() < 0.5 ? nombresM : nombresF);
  filas.push(
    [dni, `${pick(apellidos)} ${pick(apellidos)}`, nombre, pabellon, aula, carpeta, `P26-${String(i + 1).padStart(5, '0')}`, pick(carreras)].join(','),
  );
}

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, filas.join('\n') + '\n', 'utf8');
console.log(`Padrón sintético generado: ${total} postulantes → ${out}`);
