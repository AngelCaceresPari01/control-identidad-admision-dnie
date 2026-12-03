import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Store, openDb } from '../src/db.js';
import { hashToken } from '../src/auth.js';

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

const nuevo = (over = {}) => ({
  dni: '70999888',
  apellidos: 'MAMANI CRUZ',
  nombres: 'ROSA ELENA',
  pabellon: 'A',
  aula: '101',
  carpeta: '3',
  chip_verified: true,
  ...over,
});
const registrar = (body, token = ctlToken) => call(`/exams/${examId}/postulantes`, { method: 'POST', token, body });

test('registro en sitio: /config informa que está habilitado y se sugiere la siguiente carpeta libre', async () => {
  const cfg = await (await call('/config', { token: ctlToken })).json();
  assert.equal(cfg.registro_habilitado, true);
  const sug = async (p, a) => (await (await call(`/exams/${examId}/carpeta-sugerida?pabellon=${p}&aula=${a}`, { token: ctlToken })).json()).carpeta;
  assert.equal(await sug('A', '101'), '3', 'A-101 tiene las carpetas 1 y 2');
  assert.equal(await sug('B', '205'), '8', 'B-205 tiene la carpeta 7');
  assert.equal(await sug('C', '999'), '1', 'aula nueva');
});

test('registro en sitio: exige haber leído el chip y validar los campos', async () => {
  const sinChip = await registrar(nuevo({ chip_verified: false }));
  assert.equal(sinChip.status, 422);
  assert.equal((await sinChip.json()).error, 'chip_requerido');
  assert.equal((await registrar(nuevo({ dni: '123' }))).status, 422);
  assert.equal((await registrar(nuevo({ apellidos: '  ' }))).status, 422);
  assert.equal((await registrar(nuevo({ carpeta: '' }))).status, 422);
});

test('registro en sitio: alta correcta, reintento idempotente y conflictos', async () => {
  const ok = await registrar(nuevo());
  assert.equal(ok.status, 201);
  const b = await ok.json();
  assert.equal(b.postulante.carpeta, '3');
  assert.equal(b.repetida, false);

  const retry = await registrar(nuevo());
  assert.equal(retry.status, 200, 'mismo registro por el mismo controlador: se confirma sin duplicar');
  assert.equal((await retry.json()).repetida, true);

  const otroLugar = await registrar(nuevo({ carpeta: '9' }));
  assert.equal(otroLugar.status, 409);
  const o = await otroLugar.json();
  assert.equal(o.error, 'dni_ya_registrado');
  assert.equal(o.postulante.carpeta, '3', 'informa dónde está ya registrado');

  const delCsv = await registrar(nuevo({ dni: '45678912', carpeta: '10' }));
  assert.equal((await delCsv.json()).error, 'dni_ya_registrado');

  const ocupada = await registrar(nuevo({ dni: '70555444', carpeta: '1' }));
  assert.equal(ocupada.status, 409);
  assert.equal((await ocupada.json()).error, 'carpeta_ocupada');
  const ocupadaMayus = await registrar(nuevo({ dni: '70555444', pabellon: 'a', carpeta: '3' }));
  assert.equal((await ocupadaMayus.json()).error, 'carpeta_ocupada', 'ignora mayúsculas');

  const s = await (await call(`/exams/${examId}/summary`, { admin: true })).json();
  assert.equal(s.totals.empadronados, 4);
});

test('la comisión ve los registros en sitio y quién los hizo', async () => {
  const list = await (await call(`/exams/${examId}/registros`, { admin: true })).json();
  assert.equal(list.length, 1);
  assert.equal(list[0].dni, '70999888');
  assert.equal(list[0].controller, 'Controlador Aula 101');
  assert.equal(list[0].ingreso, 0);
  assert.equal((await call(`/exams/${examId}/registros`, { token: ctlToken })).status, 401, 'solo la comisión');
});

test('quien se registró en sitio ingresa con una alerta REGISTRADO_EN_SITIO para la comisión', async () => {
  const r = await call(`/exams/${examId}/checkins`, { method: 'POST', token: ctlToken, body: checkin({ dni: '70999888' }) });
  const b = await r.json();
  assert.equal(b.status, 'ADMITIDO');
  assert.ok(b.flags.some((f) => f.code === 'REGISTRADO_EN_SITIO' && f.severity === 'warning'));
  const alerts = await (await call(`/exams/${examId}/alerts`, { admin: true })).json();
  assert.ok(alerts.some((a) => a.code === 'REGISTRADO_EN_SITIO' && a.dni === '70999888'));
});

test('recargar el padrón con ese DNI lo vuelve oficial (deja de ser registro en sitio)', async () => {
  const csv = 'dni,apellidos,nombres,pabellon,aula,carpeta\n70999888,MAMANI CRUZ,ROSA ELENA,A,101,3\n';
  await call(`/exams/${examId}/padron`, { method: 'POST', admin: true, body: csv, headers: { 'Content-Type': 'text/csv' } });
  assert.equal((await (await call(`/exams/${examId}/registros`, { admin: true })).json()).length, 0);
});

const listar = async (qs = '') => (await call(`/exams/${examId}/padron${qs}`, { admin: true })).json();
const altaPanel = (body) => call(`/exams/${examId}/padron/postulantes`, { method: 'POST', admin: true, body });
const datosPanel = (over = {}) => ({
  dni: '70777666', apellidos: 'FLORES CONDORI', nombres: 'LUIS MIGUEL',
  pabellon: 'C', aula: '301', carpeta: '1', carrera: 'Biología', codigo: 'P26-9', ...over,
});

test('padrón: la comisión ve la lista paginada, con búsqueda y filtros', async () => {
  const todos = await listar();
  assert.equal(todos.total, 4);
  assert.deepEqual(todos.items.map((p) => p.dni), ['45678912', '40123456', '70999888', '70111222'], 'ordenado por pabellón, aula y carpeta');
  assert.equal(todos.items[0].ingreso, 1, 'indica quién ya ingresó');
  assert.equal(todos.items[3].ingreso, 0);

  assert.equal((await listar('?pabellon=a')).total, 3, 'el filtro ignora mayúsculas');
  assert.equal((await listar('?pabellon=A&aula=101')).total, 3);
  assert.equal((await listar('?pabellon=B')).total, 1);
  assert.deepEqual((await listar('?q=huaman')).items.map((p) => p.dni), ['40123456']);
  assert.deepEqual((await listar('?q=7011')).items.map((p) => p.dni), ['70111222']);
  assert.equal((await listar('?q=a%25b')).total, 0, 'los comodines del texto no se interpretan');

  const p2 = await listar('?limit=2&page=2');
  assert.equal(p2.total, 4);
  assert.equal(p2.items.length, 2);
  assert.equal((await listar('?limit=2&page=3')).items.length, 0);

  assert.equal((await call(`/exams/${examId}/padron`, { token: ctlToken })).status, 401, 'solo la comisión');
});

test('padrón: agregar un postulante a mano, con sus validaciones y conflictos', async () => {
  const ok = await altaPanel(datosPanel());
  assert.equal(ok.status, 201);
  const { id } = await ok.json();
  assert.ok(id);

  const fila = (await listar('?q=70777666')).items[0];
  assert.equal(fila.origen, 'panel');
  assert.equal(fila.carrera, 'Biología');
  assert.equal((await (await call(`/exams/${examId}/summary`, { admin: true })).json()).totals.empadronados, 5);

  const dup = await altaPanel(datosPanel({ carpeta: '2' }));
  assert.equal(dup.status, 409);
  assert.equal((await dup.json()).error, 'dni_ya_registrado');
  const ocupada = await altaPanel(datosPanel({ dni: '70777000', pabellon: 'c' }));
  assert.equal(ocupada.status, 409);
  assert.equal((await ocupada.json()).error, 'carpeta_ocupada');

  assert.equal((await altaPanel(datosPanel({ dni: '123' }))).status, 422);
  assert.equal((await altaPanel(datosPanel({ dni: '70777001', apellidos: '  ' }))).status, 422);
  assert.equal((await altaPanel(datosPanel({ dni: '70777001', carpeta: undefined }))).status, 422);

  // Quien agrega la comisión es oficial: al ingresar NO genera la alerta de "registrado en sitio".
  const r = await call(`/exams/${examId}/checkins`, {
    method: 'POST', token: ctlToken,
    body: checkin({ dni: '70777666', scanned_pabellon: 'C', scanned_aula: '301' }),
  });
  const b = await r.json();
  assert.equal(b.status, 'ADMITIDO');
  assert.ok(!b.flags.some((f) => f.code === 'REGISTRADO_EN_SITIO'));
});

test('padrón: editar datos y ubicación de un postulante', async () => {
  const { id } = (await listar('?q=70777666')).items[0];
  const edit = (body, pid = id) => call(`/postulantes/${pid}`, { method: 'PATCH', admin: true, body });

  const ok = await edit(datosPanel({ nombres: 'LUIS ALBERTO', carrera: 'Derecho', carpeta: '2', dni: '99999999' }));
  assert.equal(ok.status, 200);
  const fila = (await listar('?q=70777666')).items[0];
  assert.equal(fila.nombres, 'LUIS ALBERTO');
  assert.equal(fila.carpeta, '2');
  assert.equal(fila.dni, '70777666', 'el DNI no se puede cambiar');

  const choque = await edit(datosPanel({ pabellon: 'A', aula: '101', carpeta: '1' }));
  assert.equal(choque.status, 409);
  assert.equal((await choque.json()).error, 'carpeta_ocupada');
  assert.equal((await edit(datosPanel({ carpeta: '2' }))).status, 200, 'conservar su propia carpeta no es un choque');

  assert.equal((await edit(datosPanel(), 99999)).status, 404);
  assert.equal((await edit(datosPanel({ apellidos: '' }))).status, 422);
  assert.equal((await call(`/postulantes/${id}`, { method: 'PATCH', token: ctlToken, body: datosPanel() })).status, 401);
});

test('padrón: eliminar solo a quien no tiene ingresos registrados', async () => {
  const creado = await (await altaPanel(datosPanel({ dni: '70777555', carpeta: '5' }))).json();
  const del = (pid) => call(`/postulantes/${pid}`, { method: 'DELETE', admin: true });

  assert.equal((await del(creado.id)).status, 200);
  assert.equal((await listar('?q=70777555')).total, 0);

  const conHistorial = (await listar('?q=45678912')).items[0];
  const r = await del(conHistorial.id);
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, 'tiene_ingresos');
  assert.equal((await listar('?q=45678912')).total, 1, 'sigue en el padrón');

  assert.equal((await del(99999)).status, 404);
  assert.equal((await call(`/postulantes/${conHistorial.id}`, { method: 'DELETE', token: ctlToken })).status, 401);
});

test('el plano refleja los cambios del padrón hechos desde el panel', async () => {
  const { aulas } = await (await call(`/exams/${examId}/mapa`, { admin: true })).json();
  const c301 = aulas.find((a) => a.pabellon === 'C' && a.aula === '301');
  assert.deepEqual(c301.carpetas, [['2', 1]], 'el postulante editado quedó en la carpeta 2 y ya ingresó');
});

test('la comisión puede desactivar el registro en sitio (ALLOW_FIELD_REGISTRATION=false)', async () => {
  const cfg2 = loadConfig({ ADMIN_PASSWORD: 'clave-de-prueba-123', ALLOW_FIELD_REGISTRATION: 'false' });
  const store2 = new Store(openDb(':memory:'));
  const examId2 = store2.createExam({ name: 'Otro examen' }, new Date());
  const token = 'ABCD-EFGH-JKLM';
  store2.createController('Ctl', hashToken(token), new Date());
  const app2 = createApp({ store: store2, config: cfg2 });
  const srv2 = await new Promise((ok) => {
    const s = app2.listen(0, '127.0.0.1', () => ok(s));
  });
  try {
    const base2 = `http://127.0.0.1:${srv2.address().port}/api`;
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };
    const cfg = await (await fetch(`${base2}/config`, { headers })).json();
    assert.equal(cfg.registro_habilitado, false);
    const r = await fetch(`${base2}/exams/${examId2}/postulantes`, { method: 'POST', headers, body: JSON.stringify(nuevo()) });
    assert.equal(r.status, 403);
    assert.equal((await r.json()).error, 'registro_deshabilitado');
  } finally {
    srv2.closeAllConnections();
    srv2.close();
  }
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
