/** Rutas que usa la app móvil del controlador de aula. */
import { Router } from 'express';
import { HttpError, invalid, notFound, parseId } from '../http.js';
import { DECISIONS, INSIDE, evaluateCheckin, limaToday } from '../verify.js';
import { broadcast } from '../broadcast.js';

const DNI = /^\d{8}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const text = (v, max) => (typeof v === 'string' && v.trim() && v.trim().length <= max ? v.trim() : null);

/** Valida el cuerpo de POST /checkins. Lanza 422 con el campo problemático. */
export function parseCheckinBody(b = {}) {
  const bad = (field) => invalid('solicitud_invalida', `Campo inválido: ${field}`);
  if (typeof b.client_id !== 'string' || !/^[A-Za-z0-9-]{8,64}$/.test(b.client_id)) throw bad('client_id');
  if (typeof b.dni !== 'string' || !DNI.test(b.dni)) throw bad('dni');
  const scanned_pabellon = text(b.scanned_pabellon, 40);
  const scanned_aula = text(b.scanned_aula, 40);
  if (!scanned_pabellon) throw bad('scanned_pabellon');
  if (!scanned_aula) throw bad('scanned_aula');
  if (!DECISIONS.includes(b.decision)) throw bad('decision');
  const face_score = b.face_score ?? null;
  if (face_score !== null && !(typeof face_score === 'number' && Number.isFinite(face_score) && face_score >= -1 && face_score <= 1)) {
    throw bad('face_score');
  }
  if (typeof b.chip_verified !== 'boolean') throw bad('chip_verified');
  const doc_expiry = b.doc_expiry ?? null;
  if (doc_expiry !== null && !(typeof doc_expiry === 'string' && DATE.test(doc_expiry))) throw bad('doc_expiry');
  const name_match = b.name_match ?? null;
  if (name_match !== null && typeof name_match !== 'boolean') throw bad('name_match');
  const note = b.note == null ? null : text(b.note, 500);
  if (b.note != null && note === null && String(b.note).trim() !== '') throw bad('note');
  return {
    client_id: b.client_id,
    dni: b.dni,
    scanned_pabellon,
    scanned_aula,
    decision: b.decision,
    face_score,
    chip_verified: b.chip_verified,
    doc_expiry,
    name_match,
    note,
  };
}

const publicPostulante = (p) => ({
  dni: p.dni,
  apellidos: p.apellidos,
  nombres: p.nombres,
  carrera: p.carrera,
  pabellon: p.pabellon,
  aula: p.aula,
  carpeta: p.carpeta,
});

export function fieldRoutes({ store, config, hub, clock, requireController, requireAny, lookupLimiter }) {
  const r = Router();

  r.get('/controller/me', requireController, (req, res) => {
    res.json({ id: req.controller.id, name: req.controller.name });
  });

  r.get('/config', requireController, (_req, res) => {
    res.json({ thresholds: config.thresholds });
  });

  r.get('/exams', requireAny, (_req, res) => {
    res.json(store.listExams());
  });

  r.get('/exams/:id/aulas', requireAny, (req, res) => {
    const id = parseId(req.params.id);
    if (!store.getExam(id)) throw notFound('Examen');
    res.json(store.listAulas(id));
  });

  /** Consulta previa: ¿a qué aula y carpeta corresponde este DNI? No registra nada. */
  r.post('/exams/:id/lookup', requireController, (req, res) => {
    const examId = parseId(req.params.id);
    if (!store.getExam(examId)) throw notFound('Examen');
    const dni = req.body?.dni;
    if (typeof dni !== 'string' || !DNI.test(dni)) throw invalid('solicitud_invalida', 'Campo inválido: dni');

    // Evita que un código robado se use para recorrer el padrón completo.
    const key = `c${req.controller.id}`;
    if (lookupLimiter.blocked(key)) throw new HttpError(429, 'demasiadas_consultas', 'Demasiadas consultas por minuto');
    lookupLimiter.add(key);

    const p = store.findPostulante(examId, dni);
    if (!p) return res.json({ encontrado: false });
    const earlier = store.priorCheckins(examId, dni).find((c) => INSIDE.includes(c.status));
    res.json({
      encontrado: true,
      postulante: publicPostulante(p),
      ya_ingreso: !!earlier,
      ingreso_en: earlier
        ? { pabellon: earlier.scanned_pabellon, aula: earlier.scanned_aula, hora: earlier.created_at }
        : null,
    });
  });

  /** Registra el resultado de la verificación. El servidor decide el estado y las alertas. */
  r.post('/exams/:id/checkins', requireController, (req, res) => {
    const examId = parseId(req.params.id);
    if (!store.getExam(examId)) throw notFound('Examen');
    const input = parseCheckinBody(req.body);

    // Idempotencia: si la app reintenta tras un corte de red no se duplica el ingreso.
    const dup = store.findCheckinByClientId(input.client_id);
    if (dup) return res.json({ id: dup.id, status: dup.status, repetida: true });

    const now = clock();
    const postulante = store.findPostulante(examId, input.dni);
    const prior = store.priorCheckins(examId, input.dni);
    const result = evaluateCheckin({
      postulante,
      prior,
      input,
      thresholds: config.thresholds,
      today: limaToday(now),
    });
    if (result.requiresNote && !input.note) {
      throw invalid('nota_requerida', 'Este caso requiere una nota del controlador explicando la decisión.');
    }

    const { checkinId, alertIds } = store.recordCheckin(
      {
        client_id: input.client_id,
        exam_id: examId,
        postulante_id: postulante?.id ?? null,
        dni: input.dni,
        controller_id: req.controller.id,
        scanned_pabellon: input.scanned_pabellon,
        scanned_aula: input.scanned_aula,
        decision: input.decision,
        status: result.status,
        face_score: input.face_score,
        chip_verified: input.chip_verified ? 1 : 0,
        doc_expiry: input.doc_expiry,
        note: input.note,
      },
      result.flags,
      now,
    );

    broadcast(store, hub, examId, { checkinId, alertIds, now });
    res.status(201).json({
      id: checkinId,
      status: result.status,
      flags: result.flags,
      postulante: postulante ? publicPostulante(postulante) : null,
    });
  });

  return r;
}
