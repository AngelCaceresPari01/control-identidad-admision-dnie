/** Rutas del panel web de la comisión de admisión. */
import express, { Router } from 'express';
import { HttpError, invalid, notFound, parseId } from '../http.js';
import { hashToken, newControllerToken, safeEqual } from '../auth.js';
import { parsePadronCsv } from '../csv.js';
import { broadcast } from '../broadcast.js';

const MAX_PADRON_BYTES = '25mb';
const cleanText = (v, min, max) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length >= min && s.length <= max ? s : null;
};

/** Valida los datos de un postulante que la comisión agrega o edita desde el panel. */
function parsePostulanteBody(b = {}, { withDni }) {
  const bad = (field) => invalid('solicitud_invalida', `Campo inválido: ${field}`);
  const need = (field, max) => cleanText(b[field], 1, max) ?? (() => { throw bad(field); })();
  const optional = (field, max) => {
    if (b[field] == null || String(b[field]).trim() === '') return null;
    return cleanText(b[field], 1, max) ?? (() => { throw bad(field); })();
  };
  const out = {};
  if (withDni) {
    if (typeof b.dni !== 'string' || !/^\d{8}$/.test(b.dni.trim())) throw bad('dni');
    out.dni = b.dni.trim();
  }
  out.apellidos = need('apellidos', 120);
  out.nombres = need('nombres', 120);
  out.pabellon = need('pabellon', 40);
  out.aula = need('aula', 40);
  out.carpeta = need('carpeta', 40);
  out.carrera = optional('carrera', 120);
  out.codigo = optional('codigo', 40);
  return out;
}

export function adminRoutes({ store, config, hub, clock, sessions, loginLimiter, requireAdmin }) {
  const r = Router();

  // ───────── Sesión ─────────
  r.post('/admin/login', (req, res) => {
    const key = req.ip;
    if (loginLimiter.blocked(key)) {
      throw new HttpError(429, 'demasiados_intentos', 'Demasiados intentos fallidos. Espera unos minutos.');
    }
    if (!safeEqual(req.body?.password ?? '', config.adminPassword)) {
      loginLimiter.add(key);
      throw new HttpError(401, 'credenciales_invalidas', 'Contraseña incorrecta');
    }
    loginLimiter.reset(key);
    const sid = sessions.create();
    res.cookie('sid', sid, {
      httpOnly: true,
      sameSite: 'strict',
      secure: config.cookieSecure,
      maxAge: config.sessionHours * 3600_000,
      path: '/',
    });
    res.json({ ok: true });
  });

  r.post('/admin/logout', requireAdmin, (req, res) => {
    sessions.destroy(req.sid);
    res.clearCookie('sid', { path: '/' });
    res.json({ ok: true });
  });

  r.get('/admin/session', requireAdmin, (_req, res) => res.json({ ok: true }));

  // ───────── Exámenes y padrón ─────────
  r.post('/exams', requireAdmin, (req, res) => {
    const name = cleanText(req.body?.name, 3, 120);
    if (!name) throw invalid('solicitud_invalida', 'El nombre del examen debe tener entre 3 y 120 caracteres');
    const examDate = req.body?.exam_date ?? null;
    if (examDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(examDate)) throw invalid('solicitud_invalida', 'Fecha inválida (use AAAA-MM-DD)');
    const id = store.createExam({ name, examDate }, clock());
    res.status(201).json({ id, name, exam_date: examDate });
  });

  /**
   * Carga del padrón (CSV en el cuerpo, Content-Type: text/csv).
   * Con ?dry_run=1 solo valida y devuelve una vista previa.
   */
  r.post(
    '/exams/:id/padron',
    requireAdmin,
    express.text({ type: ['text/csv', 'text/plain'], limit: MAX_PADRON_BYTES }),
    (req, res) => {
      const examId = parseId(req.params.id);
      if (!store.getExam(examId)) throw notFound('Examen');
      if (typeof req.body !== 'string') throw new HttpError(415, 'tipo_no_soportado', 'Envía el CSV con Content-Type: text/csv');

      const parsed = parsePadronCsv(req.body);
      const report = {
        total: parsed.total,
        validas: parsed.rows.length,
        con_ceros_agregados: parsed.padded,
        separador: parsed.delimiter === '\t' ? 'tab' : parsed.delimiter,
        errores: parsed.errors.slice(0, 100),
        total_errores: parsed.errors.length,
        ejemplo: parsed.rows.slice(0, 5),
      };
      if (req.query.dry_run === '1') return res.json({ ...report, aplicado: false });
      if (parsed.rows.length === 0) {
        return res.status(422).json({ error: 'padron_vacio', message: 'No hay filas válidas para importar', ...report, aplicado: false });
      }
      const { inserted, updated } = store.importPadron(examId, parsed.rows);
      broadcast(store, hub, examId, { now: clock() });
      res.json({ ...report, insertadas: inserted, actualizadas: updated, aplicado: true });
    },
  );

  // ───────── Padrón: ver, agregar, editar y eliminar postulantes ─────────
  r.get('/exams/:id/padron', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    const page = Math.max(1, Math.floor(Number(req.query.page)) || 1);
    const limit = Math.min(200, Math.max(1, Math.floor(Number(req.query.limit)) || 50));
    const { total, items } = store.listPadron(id, {
      q: cleanText(req.query.q, 2, 60),
      pabellon: cleanText(req.query.pabellon, 1, 40),
      aula: cleanText(req.query.aula, 1, 40),
      limit,
      offset: (page - 1) * limit,
    });
    res.json({ total, page, limit, items });
  });

  r.post('/exams/:id/padron/postulantes', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    const data = parsePostulanteBody(req.body, { withDni: true });
    const out = store.createPostulante(id, data, clock());
    if (out.conflict === 'dni') {
      const e = out.postulante;
      throw new HttpError(409, 'dni_ya_registrado', `El DNI ${data.dni} ya figura en el padrón: Pabellón ${e.pabellon}, aula ${e.aula}, carpeta ${e.carpeta}.`);
    }
    if (out.conflict === 'carpeta') {
      throw new HttpError(409, 'carpeta_ocupada', `La carpeta ${data.carpeta} del aula ${data.aula} ya está asignada a otro postulante.`);
    }
    broadcast(store, hub, id, { now: clock(), padronCambio: true });
    res.status(201).json({ id: out.id });
  });

  r.patch('/postulantes/:pid', requireAdmin, (req, res) => {
    const pid = parseId(req.params.pid);
    const data = parsePostulanteBody(req.body, { withDni: false });
    const out = store.updatePostulante(pid, data);
    if (out.notFound) throw notFound('Postulante');
    if (out.conflict === 'carpeta') {
      throw new HttpError(409, 'carpeta_ocupada', `La carpeta ${data.carpeta} del aula ${data.aula} ya está asignada a otro postulante.`);
    }
    broadcast(store, hub, out.examId, { now: clock(), padronCambio: true });
    res.json({ ok: true });
  });

  r.delete('/postulantes/:pid', requireAdmin, (req, res) => {
    const pid = parseId(req.params.pid);
    const out = store.deletePostulante(pid);
    if (out.notFound) throw notFound('Postulante');
    if (out.conflict === 'tiene_ingresos') {
      throw new HttpError(409, 'tiene_ingresos', 'No se puede eliminar: ya tiene intentos de ingreso registrados. Se conserva para la auditoría.');
    }
    broadcast(store, hub, out.examId, { now: clock(), padronCambio: true });
    res.json({ ok: true });
  });

  r.get('/exams/:id/summary', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json(store.summary(id, clock()));
  });

  r.get('/exams/:id/mapa', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json({ aulas: store.deskMap(id) });
  });

  /** Postulantes que un controlador inscribió en sitio desde la app (para revisión de la comisión). */
  r.get('/exams/:id/registros', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json(store.listRegistrosApp(id));
  });

  r.get('/exams/:id/alerts', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json(store.listAlerts(id, { open: req.query.estado !== 'todas', limit: 300 }));
  });

  r.get('/exams/:id/checkins', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json(store.recentCheckins(id, Math.min(Number(req.query.limit) || 50, 200)));
  });

  r.get('/exams/:id/postulantes', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    const q = cleanText(req.query.q, 2, 60);
    if (!q) return res.json([]);
    res.json(store.searchPostulantes(id, q));
  });

  /** Tiempo real: el panel recibe un evento "update" por cada ingreso registrado. */
  r.get('/exams/:id/stream', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no', // evita el buffer de nginx
    });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    hub.send(res, 'update', { summary: store.summary(id, clock()), checkin: null, alertas: [], alertaResuelta: null });
    const unsubscribe = hub.subscribe(id, res);
    req.on('close', unsubscribe);
  });

  // ───────── Alertas ─────────
  r.post('/alerts/:id/resolve', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    const alert = store.getAlert(id);
    if (!alert) throw notFound('Alerta');
    const note = cleanText(req.body?.note, 3, 500);
    if (!note) throw invalid('nota_requerida', 'Escribe una nota (mínimo 3 caracteres) para dejar constancia de la revisión.');
    if (!store.resolveAlert(id, note, clock())) throw new HttpError(409, 'ya_resuelta', 'La alerta ya fue resuelta');
    broadcast(store, hub, alert.exam_id, { resolvedAlertId: id, now: clock() });
    res.json({ ok: true });
  });

  // ───────── Controladores de aula ─────────
  r.get('/controllers', requireAdmin, (_req, res) => res.json(store.listControllers()));

  r.post('/controllers', requireAdmin, (req, res) => {
    const name = cleanText(req.body?.name, 3, 80);
    if (!name) throw invalid('solicitud_invalida', 'El nombre debe tener entre 3 y 80 caracteres');
    const token = newControllerToken();
    const id = store.createController(name, hashToken(token), clock());
    // El código se muestra UNA sola vez: en la base solo queda su hash.
    res.status(201).json({ id, name, token });
  });

  r.patch('/controllers/:id', requireAdmin, (req, res) => {
    const id = parseId(req.params.id);
    if (typeof req.body?.active !== 'boolean') throw invalid('solicitud_invalida', 'Indica active: true o false');
    if (!store.setControllerActive(id, req.body.active)) throw notFound('Controlador');
    res.json({ ok: true });
  });

  return r;
}
