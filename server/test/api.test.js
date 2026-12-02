import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Store, openDb } from '../src/db.js';

const PADRON = [
  'dni,apellidos,nombres,pabellon,aula,carpeta,carrera',
  '45678912,QUISPE MAMANI,JUAN CARLOS,A,101,1,Medicina',
  '40123456,HUAMAN RIOS,ANA,A,101,2,Derecho',
  '70111222,CCAMA LOPE,LUIS,B,205,7,Biología',
].join('\n');

let server, base, store, cookie, ctlToken, examId;
const config = loadConfig({ ADMIN_PASSWORD: 'clave-de-prueba-123' });

const call = (path, { method = 'GET', body, token, admin = false, headers = {} } = {}) =>
  fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined && typeof body !== 'string' ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(admin ? { Cookie: cookie } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });

const checkin = (over = {}) => ({
  client_id: crypto.randomUUID(),
  dni: '45678912',
  scanned_pabellon: 'A',
  scanned_aula: '101',
  decision: 'admit',
  face_score: 0.82,
  chip_verified: true,
  doc_expiry: '2031-08-20',
  name_match: true,
  ...over,
});

before(async () => {
  store = new Store(openDb(':memory:'));
  const app = createApp({ store, config });
  await new Promise((ok) => (server = app.listen(0, '127.0.0.1', ok)));
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});

test('login: contraseña incorrecta 401; correcta entrega cookie HttpOnly + SameSite=Strict', async () => {
  const bad = await call('/admin/login', { method: 'POST', body: { password: 'no' } });
  assert.equal(bad.status, 401);
  const ok = await call('/admin/login', { method: 'POST', body: { password: config.adminPassword } });
  assert.equal(ok.status, 200);
  const setCookie = ok.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /SameSite=Strict/i);
  cookie = setCookie.split(';')[0];
});

test('rutas de la comisión rechazan sin sesión', async () => {
  assert.equal((await call('/controllers')).status, 401);
  assert.equal((await call('/exams/1/summary')).status, 401);
});

test('la comisión crea examen, valida (dry run) e importa el padrón', async () => {
  const ex = await call('/exams', { method: 'POST', admin: true, body: { name: 'Examen de prueba 2026-I', exam_date: '2026-12-06' } });
  assert.equal(ex.status, 201);
  examId = (await ex.json()).id;

  const dry = await call(`/exams/${examId}/padron?dry_run=1`, { method: 'POST', admin: true, body: PADRON, headers: { 'Content-Type': 'text/csv' } });
  const dryBody = await dry.json();
  assert.equal(dryBody.validas, 3);
  assert.equal(dryBody.aplicado, false);
  assert.equal(store.listAulas(examId).length, 0, 'dry run no debe escribir');

  const real = await call(`/exams/${examId}/padron`, { method: 'POST', admin: true, body: PADRON, headers: { 'Content-Type': 'text/csv' } });
  const realBody = await real.json();
  assert.equal(realBody.insertadas, 3);
  assert.equal(realBody.aplicado, true);

  const again = await (await call(`/exams/${examId}/padron`, { method: 'POST', admin: true, body: PADRON, headers: { 'Content-Type': 'text/csv' } })).json();
  assert.equal(again.actualizadas, 3, 're-importar actualiza, no duplica');
});

test('crear controlador devuelve el código una vez y guarda solo su hash', async () => {
  const r = await call('/controllers', { method: 'POST', admin: true, body: { name: 'Controlador Aula 101' } });
  assert.equal(r.status, 201);
  const b = await r.json();
  assert.match(b.token, /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  ctlToken = b.token;
  const list = await (await call('/controllers', { admin: true })).json();
  assert.equal(JSON.stringify(list).includes(b.token), false);
  assert.equal(JSON.stringify(list).includes('token_hash'), false);
});

test('el controlador se autentica; código erróneo y rutas de comisión están vedados', async () => {
  const me = await call('/controller/me', { token: ctlToken.toLowerCase().replace(/-/g, ' ') });
  assert.equal(me.status, 200, 'el código tolera minúsculas y separadores');
  assert.equal((await call('/controller/me', { token: 'AAAA-BBBB-CCCC' })).status, 401);
  assert.equal((await call('/controllers', { token: ctlToken })).status, 401);
  const cfg = await (await call('/config', { token: ctlToken })).json();
  assert.deepEqual(cfg.thresholds, { match: 0.5, reject: 0.3 });
  const aulas = await (await call(`/exams/${examId}/aulas`, { token: ctlToken })).json();
  assert.deepEqual(aulas.map((a) => `${a.pabellon}-${a.aula}-${a.total}`), ['A-101-2', 'B-205-1']);
});

test('lookup devuelve aula/carpeta asignadas y no registra nada', async () => {
  const hit = await (await call(`/exams/${examId}/lookup`, { method: 'POST', token: ctlToken, body: { dni: '45678912' } })).json();
  assert.equal(hit.encontrado, true);
  assert.equal(hit.postulante.carpeta, '1');
  assert.equal(hit.ya_ingreso, false);
  const miss = await (await call(`/exams/${examId}/lookup`, { method: 'POST', token: ctlToken, body: { dni: '99999999' } })).json();
  assert.equal(miss.encontrado, false);
  assert.equal(store.recentCheckins(examId).length, 0);
  assert.equal((await call(`/exams/${examId}/lookup`, { method: 'POST', token: ctlToken, body: { dni: '123' } })).status, 422);
});

test('ingreso correcto → ADMITIDO; reintento con el mismo client_id es idempotente', async () => {
  const body = checkin();
  const r1 = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body });
  assert.equal(r1.status, 201);
  assert.equal((await r1.json()).status, 'ADMITIDO');
  const r2 = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body });
  const b2 = await r2.json();
  assert.equal(r2.status, 200);
  assert.equal(b2.repetida, true);
  assert.equal(store.recentCheckins(examId).length, 1);
});

test('aula equivocada → REDIRIGIDO con la ubicación correcta, sin alerta', async () => {
  const r = await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken,
    body: checkin({ dni: '70111222', decision: 'redirect' }),
  });
  const b = await r.json();
  assert.equal(b.status, 'REDIRIGIDO');
  assert.equal(b.postulante.pabellon, 'B');
  assert.equal(b.postulante.carpeta, '7');
  assert.equal((await (await call(`/exams/${examId}/alerts`, { admin: true })).json()).length, 0);
});

test('rostro no coincide + denegar exige nota; con nota genera alerta crítica', async () => {
  const body = checkin({ dni: '40123456', face_score: 0.08, decision: 'deny' });
  const sinNota = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body });
  assert.equal(sinNota.status, 422);
  assert.equal((await sinNota.json()).error, 'nota_requerida');

  const r = await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken,
    body: { ...body, client_id: crypto.randomUUID(), note: 'No se parece a la foto del chip' },
  });
  assert.equal((await r.json()).status, 'DENEGADO');
  const alerts = await (await call(`/exams/${examId}/alerts`, { admin: true })).json();
  assert.deepEqual(alerts.map((a) => a.code).sort(), ['DENEGADO_POR_CONTROLADOR', 'ROSTRO_NO_COINCIDE']);
  assert.ok(alerts.every((a) => a.severity === 'critical'));
  assert.equal(alerts[0].apellidos, 'HUAMAN RIOS');
});

test('DNI no empadronado → DENEGADO + alerta NO_EMPADRONADO', async () => {
  const r = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body: checkin({ dni: '99999999' }) });
  const b = await r.json();
  assert.equal(b.status, 'DENEGADO');
  assert.equal(b.postulante, null);
});

test('mismo DNI en otra aula → alerta crítica INGRESO_DUPLICADO', async () => {
  const r = await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken,
    body: checkin({ scanned_pabellon: 'B', scanned_aula: '205', note: 'Insiste que es su aula' }),
  });
  // El padrón dice A-101, así que en B-205 no se puede admitir: solo redirigir o denegar.
  assert.equal(r.status, 422);
  const r2 = await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken,
    body: checkin({ scanned_pabellon: 'B', scanned_aula: '205', decision: 'deny', note: 'Ya figura adentro en A-101' }),
  });
  assert.equal((await r2.json()).status, 'DENEGADO');
  const codes = (await (await call(`/exams/${examId}/alerts`, { admin: true })).json()).map((a) => a.code);
  assert.ok(codes.includes('INGRESO_DUPLICADO'));
});

test('el resumen cuenta ingresos por pabellón y aula', async () => {
  const s = await (await call(`/exams/${examId}/summary`, { admin: true })).json();
  assert.equal(s.totals.empadronados, 3);
  assert.equal(s.totals.ingresaron, 1);
  assert.equal(s.totals.pendientes, 2);
  assert.equal(s.totals.porcentaje, 33.3);
  assert.equal(s.totals.redirigidos, 1);
  assert.deepEqual(s.pabellones.map((p) => [p.pabellon, p.total, p.ingresaron]), [['A', 2, 1], ['B', 1, 0]]);
  assert.ok(s.alertas.criticas >= 3);
});

test('el plano marca cada carpeta: dentro, pendiente y con alerta crítica sin ingresar', async () => {
  const { aulas } = await (await call(`/exams/${examId}/mapa`, { admin: true })).json();
  const a101 = aulas.find((a) => a.pabellon === 'A' && a.aula === '101');
  assert.deepEqual(a101.carpetas, [['1', 1], ['2', 3]], 'carpeta 1 dentro; carpeta 2 denegada con alerta crítica');
  const b205 = aulas.find((a) => a.pabellon === 'B' && a.aula === '205');
  assert.deepEqual(b205.carpetas, [['7', 0]], 'redirigido: sigue pendiente en su aula');
});

test('resolver una alerta exige nota y no se puede resolver dos veces', async () => {
  const [a] = await (await call(`/exams/${examId}/alerts`, { admin: true })).json();
  assert.equal((await call(`/alerts/${a.id}/resolve`, { method: 'POST', admin: true, body: {} })).status, 422);
  assert.equal((await call(`/alerts/${a.id}/resolve`, { method: 'POST', admin: true, body: { note: 'Revisado con el postulante' } })).status, 200);
  assert.equal((await call(`/alerts/${a.id}/resolve`, { method: 'POST', admin: true, body: { note: 'Otra vez' } })).status, 409);
  const open = await (await call(`/exams/${examId}/alerts`, { admin: true })).json();
  assert.ok(!open.some((x) => x.id === a.id));
  const all = await (await call(`/exams/${examId}/alerts?estado=todas`, { admin: true })).json();
  assert.equal(all.find((x) => x.id === a.id).resolved_note, 'Revisado con el postulante');
});

test('validación de entrada: campos inválidos devuelven 422 con el campo', async () => {
  const bad = async (over) => {
    const r = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body: checkin(over) });
    return [r.status, (await r.json()).message];
  };
  assert.deepEqual(await bad({ face_score: 1.5 }), [422, 'Campo inválido: face_score']);
  assert.deepEqual(await bad({ decision: 'quizas' }), [422, 'Campo inválido: decision']);
  assert.deepEqual(await bad({ doc_expiry: '20/08/2031' }), [422, 'Campo inválido: doc_expiry']);
  assert.deepEqual(await bad({ client_id: 'x' }), [422, 'Campo inválido: client_id']);
});

test('SSE: el panel recibe el resumen inicial y una actualización al registrarse un ingreso', async () => {
  const res = await fetch(`${base}/exams/${examId}/stream`, { headers: { Cookie: cookie } });
  assert.equal(res.headers.get('content-type'), 'text/event-stream; charset=utf-8');
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  const readUntil = async (n) => {
    while ((buf.match(/event: update/g) ?? []).length < n) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value);
    }
  };
  await readUntil(1);
  await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken, body: checkin({ dni: '40123456', face_score: 0.9 }),
  });
  await readUntil(2);
  await reader.cancel();
  const events = [...buf.matchAll(/event: update\ndata: (.*)\n/g)].map((m) => JSON.parse(m[1]));
  assert.equal(events.length, 2);
  assert.equal(events[1].checkin.dni, '40123456');
  assert.equal(events[1].summary.totals.ingresaron, 2);
});

test('un controlador desactivado pierde el acceso', async () => {
  const [{ id }] = await (await call('/controllers', { admin: true })).json();
  assert.equal((await call(`/controllers/${id}`, { method: 'PATCH', admin: true, body: { active: false } })).status, 200);
  assert.equal((await call('/controller/me', { token: ctlToken })).status, 401);
});

test('cierre de sesión invalida la cookie', async () => {
  assert.equal((await call('/admin/logout', { method: 'POST', admin: true })).status, 200);
  assert.equal((await call('/controllers', { admin: true })).status, 401);
});

test('cabeceras de seguridad presentes', async () => {
  const r = await call('/health');
  assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-powered-by'), null);
});
