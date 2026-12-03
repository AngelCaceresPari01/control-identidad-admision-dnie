import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { INSIDE } from './verify.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS exams (
  id          INTEGER PRIMARY KEY,
  name        TEXT NOT NULL,
  exam_date   TEXT,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS postulantes (
  id          INTEGER PRIMARY KEY,
  exam_id     INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  dni         TEXT NOT NULL,
  apellidos   TEXT NOT NULL,
  nombres     TEXT NOT NULL,
  codigo      TEXT,
  carrera     TEXT,
  pabellon    TEXT NOT NULL,
  aula        TEXT NOT NULL,
  carpeta     TEXT NOT NULL,
  -- 'csv' = cargado por la comisión · 'app' = registrado en sitio por un controlador
  origen        TEXT NOT NULL DEFAULT 'csv',
  registrado_por INTEGER REFERENCES controllers(id),
  registrado_en  TEXT,
  UNIQUE (exam_id, dni)
);

CREATE TABLE IF NOT EXISTS controllers (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  token_hash    TEXT NOT NULL UNIQUE,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL,
  last_seen_at  TEXT
);

-- Un registro por cada vez que un controlador verifica a una persona.
-- NO se guarda ninguna imagen ni dato biométrico: solo la puntuación de similitud.
CREATE TABLE IF NOT EXISTS checkins (
  id                INTEGER PRIMARY KEY,
  client_id         TEXT NOT NULL UNIQUE,   -- idempotencia ante reintentos de la app
  exam_id           INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  postulante_id     INTEGER REFERENCES postulantes(id),
  dni               TEXT NOT NULL,
  controller_id     INTEGER NOT NULL REFERENCES controllers(id),
  scanned_pabellon  TEXT NOT NULL,
  scanned_aula      TEXT NOT NULL,
  decision          TEXT NOT NULL,
  status            TEXT NOT NULL,
  face_score        REAL,
  chip_verified     INTEGER NOT NULL,
  doc_expiry        TEXT,
  note              TEXT,
  created_at        TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_checkins_exam_dni ON checkins (exam_id, dni);
CREATE INDEX IF NOT EXISTS idx_checkins_exam_status ON checkins (exam_id, status);
CREATE INDEX IF NOT EXISTS idx_checkins_postulante ON checkins (postulante_id);

CREATE TABLE IF NOT EXISTS alerts (
  id            INTEGER PRIMARY KEY,
  exam_id       INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
  checkin_id    INTEGER NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
  dni           TEXT NOT NULL,
  code          TEXT NOT NULL,
  severity      TEXT NOT NULL,
  message       TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  resolved_at   TEXT,
  resolved_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_exam_open ON alerts (exam_id, resolved_at);
`;

export function openDb(path) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(SCHEMA);
  migrate(db);
  return db;
}

/** Agrega las columnas nuevas a bases de datos creadas con versiones anteriores. */
function migrate(db) {
  const have = new Set(db.prepare('PRAGMA table_info(postulantes)').all().map((c) => c.name));
  const wanted = {
    origen: "ALTER TABLE postulantes ADD COLUMN origen TEXT NOT NULL DEFAULT 'csv'",
    registrado_por: 'ALTER TABLE postulantes ADD COLUMN registrado_por INTEGER REFERENCES controllers(id)',
    registrado_en: 'ALTER TABLE postulantes ADD COLUMN registrado_en TEXT',
  };
  for (const [name, ddl] of Object.entries(wanted)) if (!have.has(name)) db.exec(ddl);
}

const natural = (a, b) => String(a).localeCompare(String(b), 'es', { numeric: true, sensitivity: 'base' });
const insideList = INSIDE.map((s) => `'${s}'`).join(',');

export class Store {
  #cache = new Map();
  constructor(db) {
    this.db = db;
  }

  #q(sql) {
    let st = this.#cache.get(sql);
    if (!st) {
      st = this.db.prepare(sql);
      this.#cache.set(sql, st);
    }
    return st;
  }
  #get = (sql, p = {}) => this.#q(sql).get(p) ?? null;
  #all = (sql, p = {}) => this.#q(sql).all(p);
  #run = (sql, p = {}) => this.#q(sql).run(p);

  tx(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const out = fn();
      this.db.exec('COMMIT');
      return out;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  // ───────── Exámenes y padrón ─────────
  createExam({ name, examDate }, now) {
    const r = this.#run('INSERT INTO exams (name, exam_date, created_at) VALUES (:name, :d, :now)', {
      name,
      d: examDate ?? null,
      now: now.toISOString(),
    });
    return Number(r.lastInsertRowid);
  }

  getExam(id) {
    return this.#get('SELECT * FROM exams WHERE id = :id', { id });
  }

  listExams() {
    return this.#all(`
      SELECT e.id, e.name, e.exam_date, e.created_at,
             (SELECT COUNT(*) FROM postulantes p WHERE p.exam_id = e.id) AS empadronados
      FROM exams e ORDER BY e.id DESC`);
  }

  /** Inserta o actualiza (por DNI) las filas del padrón. Conserva los ingresos ya registrados. */
  importPadron(examId, rows) {
    return this.tx(() => {
      let inserted = 0;
      let updated = 0;
      for (const r of rows) {
        const exists = this.#get('SELECT id FROM postulantes WHERE exam_id = :e AND dni = :dni', { e: examId, dni: r.dni });
        this.#run(
          `INSERT INTO postulantes (exam_id, dni, apellidos, nombres, codigo, carrera, pabellon, aula, carpeta)
           VALUES (:e, :dni, :apellidos, :nombres, :codigo, :carrera, :pabellon, :aula, :carpeta)
           ON CONFLICT (exam_id, dni) DO UPDATE SET
             apellidos = excluded.apellidos, nombres = excluded.nombres, codigo = excluded.codigo,
             carrera = excluded.carrera, pabellon = excluded.pabellon, aula = excluded.aula, carpeta = excluded.carpeta,
             origen = 'csv'`, // si la comisión carga a alguien registrado en sitio, pasa a ser oficial
          { e: examId, ...r },
        );
        if (exists) updated++;
        else inserted++;
      }
      return { inserted, updated };
    });
  }

  findPostulante(examId, dni) {
    return this.#get('SELECT * FROM postulantes WHERE exam_id = :e AND dni = :dni', { e: examId, dni });
  }

  /** Siguiente carpeta libre de un aula: el número más alto en uso más uno. */
  suggestCarpeta(examId, pabellon, aula) {
    const rows = this.#all(
      `SELECT carpeta FROM postulantes
       WHERE exam_id = :e AND pabellon = :p COLLATE NOCASE AND aula = :a COLLATE NOCASE`,
      { e: examId, p: pabellon, a: aula },
    );
    let max = 0;
    for (const r of rows) {
      const n = Number(r.carpeta);
      if (Number.isInteger(n) && n > max) max = n;
    }
    return String(max + 1);
  }

  /**
   * Alta de un postulante hecha en sitio por un controlador.
   * Devuelve { id } o { conflict: 'dni' | 'carpeta', postulante? } sin escribir nada.
   */
  registerPostulante(examId, p, controllerId, now) {
    return this.#addPostulante(examId, p, 'app', controllerId, now);
  }

  /** Alta hecha por la comisión desde el panel (origen "panel": cuenta como oficial). */
  createPostulante(examId, p, now) {
    return this.#addPostulante(examId, p, 'panel', null, now);
  }

  #addPostulante(examId, p, origen, controllerId, now) {
    return this.tx(() => {
      const existing = this.findPostulante(examId, p.dni);
      if (existing) return { conflict: 'dni', postulante: existing };
      if (this.#seatTaken(examId, p.pabellon, p.aula, p.carpeta)) return { conflict: 'carpeta' };
      const r = this.#run(
        `INSERT INTO postulantes (exam_id, dni, apellidos, nombres, codigo, carrera, pabellon, aula, carpeta, origen, registrado_por, registrado_en)
         VALUES (:e, :dni, :apellidos, :nombres, :codigo, :carrera, :pabellon, :aula, :carpeta, :origen, :by, :now)`,
        {
          e: examId,
          dni: p.dni,
          apellidos: p.apellidos,
          nombres: p.nombres,
          codigo: p.codigo ?? null,
          carrera: p.carrera ?? null,
          pabellon: p.pabellon,
          aula: p.aula,
          carpeta: p.carpeta,
          origen,
          by: controllerId,
          now: now.toISOString(),
        },
      );
      return { id: Number(r.lastInsertRowid) };
    });
  }

  /** ¿Esa carpeta del aula ya la ocupa otro postulante? (`exceptId` excluye al que se está editando). */
  #seatTaken(examId, pabellon, aula, carpeta, exceptId = 0) {
    return !!this.#get(
      `SELECT id FROM postulantes
       WHERE exam_id = :e AND pabellon = :p COLLATE NOCASE AND aula = :a COLLATE NOCASE
         AND carpeta = :c COLLATE NOCASE AND id <> :x`,
      { e: examId, p: pabellon, a: aula, c: carpeta, x: exceptId },
    );
  }

  getPostulanteById(id) {
    return this.#get('SELECT * FROM postulantes WHERE id = :id', { id });
  }

  /** Edita los datos de un postulante. El DNI no se cambia: es la clave con la que se enlazan sus ingresos. */
  updatePostulante(id, p) {
    return this.tx(() => {
      const cur = this.getPostulanteById(id);
      if (!cur) return { notFound: true };
      if (this.#seatTaken(cur.exam_id, p.pabellon, p.aula, p.carpeta, id)) return { conflict: 'carpeta' };
      this.#run(
        `UPDATE postulantes SET apellidos = :apellidos, nombres = :nombres, codigo = :codigo, carrera = :carrera,
                                pabellon = :pabellon, aula = :aula, carpeta = :carpeta
         WHERE id = :id`,
        { id, apellidos: p.apellidos, nombres: p.nombres, codigo: p.codigo ?? null, carrera: p.carrera ?? null, pabellon: p.pabellon, aula: p.aula, carpeta: p.carpeta },
      );
      return { ok: true, examId: cur.exam_id };
    });
  }

  /** Elimina del padrón a alguien SIN ingresos registrados (con historial se conserva para la auditoría). */
  deletePostulante(id) {
    return this.tx(() => {
      const cur = this.getPostulanteById(id);
      if (!cur) return { notFound: true };
      if (this.#get('SELECT 1 AS x FROM checkins WHERE postulante_id = :id LIMIT 1', { id })) return { conflict: 'tiene_ingresos' };
      this.#run('DELETE FROM postulantes WHERE id = :id', { id });
      return { ok: true, examId: cur.exam_id };
    });
  }

  /** Lista paginada del padrón con búsqueda por DNI/apellido/nombre y filtros por pabellón y aula. */
  listPadron(examId, { q = null, pabellon = null, aula = null, limit = 50, offset = 0 } = {}) {
    const like = q ? `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%` : null;
    const where = `p.exam_id = :e
      AND (:q IS NULL OR p.dni LIKE :q ESCAPE '\\' OR p.apellidos LIKE :q ESCAPE '\\' OR p.nombres LIKE :q ESCAPE '\\')
      AND (:pab IS NULL OR p.pabellon = :pab COLLATE NOCASE)
      AND (:aula IS NULL OR p.aula = :aula COLLATE NOCASE)`;
    const params = { e: examId, q: like, pab: pabellon, aula };
    const total = this.#get(`SELECT COUNT(*) AS n FROM postulantes p WHERE ${where}`, params).n;
    const items = this.#all(
      `SELECT p.id, p.dni, p.apellidos, p.nombres, p.codigo, p.carrera, p.pabellon, p.aula, p.carpeta, p.origen,
              EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id AND c.status IN (${insideList})) AS ingreso,
              EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id) AS con_historial
       FROM postulantes p WHERE ${where}
       ORDER BY p.pabellon COLLATE NOCASE, p.aula COLLATE NOCASE, CAST(p.carpeta AS INTEGER), p.carpeta, p.apellidos
       LIMIT :n OFFSET :o`,
      { ...params, n: limit, o: offset },
    );
    return { total, items };
  }

  /** Postulantes dados de alta desde la app (para que la comisión los revise). */
  listRegistrosApp(examId, limit = 300) {
    return this.#all(
      `SELECT p.dni, p.apellidos, p.nombres, p.pabellon, p.aula, p.carpeta, p.registrado_en,
              ct.name AS controller,
              EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id AND c.status IN (${insideList})) AS ingreso
       FROM postulantes p LEFT JOIN controllers ct ON ct.id = p.registrado_por
       WHERE p.exam_id = :e AND p.origen = 'app'
       ORDER BY p.registrado_en DESC LIMIT :n`,
      { e: examId, n: limit },
    );
  }

  searchPostulantes(examId, q, limit = 30) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    return this.#all(
      `SELECT p.dni, p.apellidos, p.nombres, p.pabellon, p.aula, p.carpeta,
              EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id AND c.status IN (${insideList})) AS ingreso
       FROM postulantes p
       WHERE p.exam_id = :e AND (p.dni LIKE :q ESCAPE '\\' OR p.apellidos LIKE :q ESCAPE '\\' OR p.nombres LIKE :q ESCAPE '\\')
       ORDER BY p.apellidos, p.nombres LIMIT :n`,
      { e: examId, q: like, n: limit },
    );
  }

  /** Pabellones y aulas existentes en el padrón (para que el controlador elija dónde está). */
  listAulas(examId) {
    return this.#all(
      `SELECT pabellon, aula, COUNT(*) AS total FROM postulantes WHERE exam_id = :e GROUP BY pabellon, aula`,
      { e: examId },
    ).sort((a, b) => natural(a.pabellon, b.pabellon) || natural(a.aula, b.aula));
  }

  // ───────── Controladores ─────────
  createController(name, tokenHash, now) {
    const r = this.#run('INSERT INTO controllers (name, token_hash, created_at) VALUES (:name, :h, :now)', {
      name,
      h: tokenHash,
      now: now.toISOString(),
    });
    return Number(r.lastInsertRowid);
  }
  listControllers() {
    return this.#all('SELECT id, name, active, created_at, last_seen_at FROM controllers ORDER BY id DESC');
  }
  findControllerByHash(hash) {
    return this.#get('SELECT id, name, active FROM controllers WHERE token_hash = :h', { h: hash });
  }
  setControllerActive(id, active) {
    return this.#run('UPDATE controllers SET active = :a WHERE id = :id', { a: active ? 1 : 0, id }).changes > 0;
  }
  touchController(id, now) {
    this.#run('UPDATE controllers SET last_seen_at = :now WHERE id = :id', { now: now.toISOString(), id });
  }

  // ───────── Ingresos y alertas ─────────
  priorCheckins(examId, dni) {
    return this.#all('SELECT * FROM checkins WHERE exam_id = :e AND dni = :dni ORDER BY id', { e: examId, dni });
  }
  findCheckinByClientId(clientId) {
    return this.#get('SELECT * FROM checkins WHERE client_id = :c', { c: clientId });
  }

  /** Guarda el ingreso y sus alertas de forma atómica. */
  recordCheckin(c, flags, now) {
    return this.tx(() => {
      const r = this.#run(
        `INSERT INTO checkins (client_id, exam_id, postulante_id, dni, controller_id, scanned_pabellon, scanned_aula,
                               decision, status, face_score, chip_verified, doc_expiry, note, created_at)
         VALUES (:client_id, :exam_id, :postulante_id, :dni, :controller_id, :scanned_pabellon, :scanned_aula,
                 :decision, :status, :face_score, :chip_verified, :doc_expiry, :note, :now)`,
        { ...c, now: now.toISOString() },
      );
      const checkinId = Number(r.lastInsertRowid);
      const alertIds = [];
      for (const f of flags) {
        if (f.severity === 'info') continue;
        const a = this.#run(
          `INSERT INTO alerts (exam_id, checkin_id, dni, code, severity, message, created_at)
           VALUES (:e, :c, :dni, :code, :sev, :msg, :now)`,
          { e: c.exam_id, c: checkinId, dni: c.dni, code: f.code, sev: f.severity, msg: f.message, now: now.toISOString() },
        );
        alertIds.push(Number(a.lastInsertRowid));
      }
      return { checkinId, alertIds };
    });
  }

  listAlerts(examId, { open = true, limit = 200 } = {}) {
    return this.#all(
      `SELECT a.id, a.checkin_id, a.dni, a.code, a.severity, a.message, a.created_at, a.resolved_at, a.resolved_note,
              c.scanned_pabellon, c.scanned_aula, c.face_score, c.status AS checkin_status, c.note AS checkin_note,
              ct.name AS controller, p.nombres, p.apellidos, p.pabellon, p.aula, p.carpeta
       FROM alerts a
       JOIN checkins c ON c.id = a.checkin_id
       JOIN controllers ct ON ct.id = c.controller_id
       LEFT JOIN postulantes p ON p.id = c.postulante_id
       WHERE a.exam_id = :e AND (:open = 0 OR a.resolved_at IS NULL)
       ORDER BY a.id DESC LIMIT :n`,
      { e: examId, open: open ? 1 : 0, n: limit },
    );
  }

  getAlert(id) {
    return this.#get('SELECT * FROM alerts WHERE id = :id', { id });
  }
  resolveAlert(id, note, now) {
    return (
      this.#run('UPDATE alerts SET resolved_at = :now, resolved_note = :note WHERE id = :id AND resolved_at IS NULL', {
        id,
        note,
        now: now.toISOString(),
      }).changes > 0
    );
  }

  recentCheckins(examId, limit = 50) {
    return this.#all(
      `SELECT c.id, c.dni, c.status, c.face_score, c.scanned_pabellon, c.scanned_aula, c.created_at,
              ct.name AS controller, p.nombres, p.apellidos,
              p.pabellon AS asignado_pabellon, p.aula AS asignado_aula, p.carpeta AS asignado_carpeta
       FROM checkins c
       JOIN controllers ct ON ct.id = c.controller_id
       LEFT JOIN postulantes p ON p.id = c.postulante_id
       WHERE c.exam_id = :e ORDER BY c.id DESC LIMIT :n`,
      { e: examId, n: limit },
    );
  }

  /**
   * Estado de cada carpeta para dibujar el plano del panel.
   * 0 pendiente · 1 dentro · 2 dentro con observación · 3 sin ingresar y con alerta crítica abierta
   */
  deskMap(examId) {
    const rows = this.#all(
      `SELECT p.pabellon, p.aula, p.carpeta,
         CASE
           WHEN EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id AND c.status = 'OBSERVADO') THEN 2
           WHEN EXISTS (SELECT 1 FROM checkins c WHERE c.postulante_id = p.id AND c.status = 'ADMITIDO') THEN 1
           WHEN EXISTS (SELECT 1 FROM alerts a JOIN checkins c ON c.id = a.checkin_id
                        WHERE c.postulante_id = p.id AND a.resolved_at IS NULL AND a.severity = 'critical') THEN 3
           ELSE 0
         END AS estado
       FROM postulantes p WHERE p.exam_id = :e`,
      { e: examId },
    );
    const aulas = new Map();
    for (const r of rows) {
      const key = `${r.pabellon}\u0000${r.aula}`;
      if (!aulas.has(key)) aulas.set(key, { pabellon: r.pabellon, aula: r.aula, carpetas: [] });
      aulas.get(key).carpetas.push([r.carpeta, r.estado]);
    }
    const out = [...aulas.values()];
    for (const a of out) a.carpetas.sort((x, y) => natural(x[0], y[0]));
    return out.sort((a, b) => natural(a.pabellon, b.pabellon) || natural(a.aula, b.aula));
  }

  // ───────── Resumen para el panel ─────────
  summary(examId, now = new Date()) {
    const rows = this.#all(
      `WITH inside AS (
         SELECT DISTINCT postulante_id FROM checkins
         WHERE exam_id = :e AND status IN (${insideList}) AND postulante_id IS NOT NULL
       )
       SELECT p.pabellon, p.aula, COUNT(*) AS total, COUNT(i.postulante_id) AS ingresaron
       FROM postulantes p LEFT JOIN inside i ON i.postulante_id = p.id
       WHERE p.exam_id = :e GROUP BY p.pabellon, p.aula`,
      { e: examId },
    );

    const byPabellon = new Map();
    for (const r of rows) {
      if (!byPabellon.has(r.pabellon)) byPabellon.set(r.pabellon, { pabellon: r.pabellon, total: 0, ingresaron: 0, aulas: [] });
      const p = byPabellon.get(r.pabellon);
      p.total += r.total;
      p.ingresaron += r.ingresaron;
      p.aulas.push({ aula: r.aula, total: r.total, ingresaron: r.ingresaron });
    }
    const pabellones = [...byPabellon.values()].sort((a, b) => natural(a.pabellon, b.pabellon));
    for (const p of pabellones) p.aulas.sort((a, b) => natural(a.aula, b.aula));

    const empadronados = pabellones.reduce((n, p) => n + p.total, 0);
    const ingresaron = pabellones.reduce((n, p) => n + p.ingresaron, 0);

    const status = Object.fromEntries(
      this.#all('SELECT status, COUNT(DISTINCT dni) AS n FROM checkins WHERE exam_id = :e GROUP BY status', { e: examId }).map((r) => [r.status, r.n]),
    );
    const sev = Object.fromEntries(
      this.#all('SELECT severity, COUNT(*) AS n FROM alerts WHERE exam_id = :e AND resolved_at IS NULL GROUP BY severity', { e: examId }).map((r) => [r.severity, r.n]),
    );
    const last = this.#get('SELECT MAX(created_at) AS t FROM checkins WHERE exam_id = :e', { e: examId });

    return {
      examId,
      generatedAt: now.toISOString(),
      ultimoIngreso: last?.t ?? null,
      totals: {
        empadronados,
        ingresaron,
        pendientes: empadronados - ingresaron,
        porcentaje: empadronados ? Math.round((ingresaron / empadronados) * 1000) / 10 : 0,
        redirigidos: status.REDIRIGIDO ?? 0,
        denegados: status.DENEGADO ?? 0,
        observados: status.OBSERVADO ?? 0,
      },
      alertas: { criticas: sev.critical ?? 0, advertencias: sev.warning ?? 0 },
      pabellones,
    };
  }
}
