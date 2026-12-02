import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCheckin, limaToday, norm } from '../src/verify.js';

const thresholds = { match: 0.5, reject: 0.3 };
const today = '2026-12-02';
const P = { id: 1, dni: '45678912', pabellon: 'A', aula: '101', carpeta: '12' };

const base = {
  dni: '45678912',
  scanned_pabellon: 'A',
  scanned_aula: '101',
  decision: 'admit',
  face_score: 0.8,
  chip_verified: true,
  doc_expiry: '2031-08-20',
  name_match: true,
  note: null,
};
const run = (over = {}, { postulante = P, prior = [] } = {}) =>
  evaluateCheckin({ postulante, prior, input: { ...base, ...over }, thresholds, today });
const codes = (r) => r.flags.map((f) => f.code);

test('caso feliz: en su aula, rostro coincide → ADMITIDO sin alertas', () => {
  const r = run();
  assert.equal(r.status, 'ADMITIDO');
  assert.deepEqual(r.flags, []);
  assert.equal(r.requiresNote, false);
});

test('DNI que no figura en el padrón → DENEGADO aunque el controlador diga admitir', () => {
  const r = run({}, { postulante: null });
  assert.equal(r.status, 'DENEGADO');
  assert.ok(codes(r).includes('NO_EMPADRONADO'));
  assert.equal(r.flags.find((f) => f.code === 'NO_EMPADRONADO').severity, 'critical');
});

test('aula equivocada + redirigir → REDIRIGIDO, bandera informativa (no alerta)', () => {
  const r = run({ scanned_aula: '205', decision: 'redirect' });
  assert.equal(r.status, 'REDIRIGIDO');
  const f = r.flags.find((x) => x.code === 'AULA_INCORRECTA');
  assert.equal(f.severity, 'info');
  assert.match(f.message, /Pabellón A, Aula 101, Carpeta 12/);
});

test('aula equivocada + admitir → error de decisión', () => {
  assert.throws(() => run({ scanned_aula: '205' }), { code: 'decision_invalida' });
});

test('redirigir a quien ya está en su aula → error de decisión', () => {
  assert.throws(() => run({ decision: 'redirect' }), { code: 'decision_invalida' });
});

test('la comparación de aula ignora tildes, mayúsculas y espacios', () => {
  const r = run({ scanned_pabellon: ' a ', scanned_aula: '101' }, { postulante: { ...P, pabellon: 'A' } });
  assert.equal(r.status, 'ADMITIDO');
  assert.equal(norm('  Ingeniería   1 '), 'ingenieria 1');
});

test('rostro por debajo del umbral de rechazo → crítica y OBSERVADO si el controlador admite', () => {
  const r = run({ face_score: 0.12, note: 'Se parece, usa lentes' });
  assert.equal(r.status, 'OBSERVADO');
  assert.ok(codes(r).includes('ROSTRO_NO_COINCIDE'));
  assert.equal(r.requiresNote, true);
});

test('rostro dudoso (entre umbrales) → advertencia, sigue ADMITIDO', () => {
  const r = run({ face_score: 0.4 });
  assert.equal(r.status, 'ADMITIDO');
  assert.deepEqual(codes(r), ['ROSTRO_DUDOSO']);
  assert.equal(r.flags[0].severity, 'warning');
});

test('umbrales son inclusivos hacia arriba: 0.5 coincide y 0.3 es dudoso', () => {
  assert.deepEqual(codes(run({ face_score: 0.5 })), []);
  assert.deepEqual(codes(run({ face_score: 0.3 })), ['ROSTRO_DUDOSO']);
});

test('sin comparación facial → advertencia SIN_COMPARACION_FACIAL', () => {
  const r = run({ face_score: null });
  assert.deepEqual(codes(r), ['SIN_COMPARACION_FACIAL']);
  assert.equal(r.status, 'ADMITIDO');
});

test('el controlador deniega → DENEGADO, crítica y nota obligatoria', () => {
  const r = run({ decision: 'deny', face_score: 0.1 });
  assert.equal(r.status, 'DENEGADO');
  assert.ok(codes(r).includes('DENEGADO_POR_CONTROLADOR'));
  assert.equal(r.requiresNote, true);
});

test('mismo DNI ya ingresó en OTRA aula → INGRESO_DUPLICADO crítico', () => {
  const prior = [{ status: 'ADMITIDO', scanned_pabellon: 'B', scanned_aula: '300' }];
  const r = run({ note: 'Verificado con la comisión' }, { prior });
  assert.ok(codes(r).includes('INGRESO_DUPLICADO'));
  assert.equal(r.status, 'OBSERVADO');
});

test('reingreso a la MISMA aula (p. ej. fue al baño) → solo informativo', () => {
  const prior = [{ status: 'ADMITIDO', scanned_pabellon: 'A', scanned_aula: '101' }];
  const r = run({}, { prior });
  assert.deepEqual(codes(r), ['REINGRESO']);
  assert.equal(r.status, 'ADMITIDO');
});

test('un intento previo REDIRIGIDO o DENEGADO no cuenta como ingreso', () => {
  const prior = [{ status: 'REDIRIGIDO', scanned_pabellon: 'C', scanned_aula: '9' }, { status: 'DENEGADO', scanned_pabellon: 'A', scanned_aula: '101' }];
  assert.deepEqual(codes(run({}, { prior })), []);
});

test('DNI vencido → advertencia; vence hoy no está vencido', () => {
  assert.deepEqual(codes(run({ doc_expiry: '2026-12-01' })), ['DNI_VENCIDO']);
  assert.deepEqual(codes(run({ doc_expiry: '2026-12-02' })), []);
});

test('datos sin leer del chip → advertencia y nota obligatoria', () => {
  const r = run({ chip_verified: false, face_score: null });
  assert.ok(codes(r).includes('CHIP_NO_VERIFICADO'));
  assert.equal(r.requiresNote, true);
});

test('nombres del chip distintos al padrón → advertencia; null no es discrepancia', () => {
  assert.deepEqual(codes(run({ name_match: false })), ['NOMBRE_NO_COINCIDE']);
  assert.deepEqual(codes(run({ name_match: null })), []);
});

test('rostro no coincide + aula equivocada + redirigir deja alerta crítica registrada', () => {
  const r = run({ face_score: 0.05, scanned_aula: '205', decision: 'redirect' });
  assert.equal(r.status, 'REDIRIGIDO');
  assert.ok(r.flags.some((f) => f.severity === 'critical'));
});

test('limaToday usa UTC-5: a las 02:00 UTC todavía es el día anterior en Perú', () => {
  assert.equal(limaToday(new Date('2026-12-02T02:00:00Z')), '2026-12-01');
  assert.equal(limaToday(new Date('2026-12-02T05:00:00Z')), '2026-12-02');
});
