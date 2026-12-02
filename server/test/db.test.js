import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Store, openDb } from '../src/db.js';

test('migración: una base creada antes del registro en sitio recibe las columnas nuevas sin perder datos', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctl-db-'));
  const path = join(dir, 'vieja.db');
  try {
    // Esquema anterior: postulantes sin origen / registrado_por / registrado_en.
    const old = new DatabaseSync(path);
    old.exec(`
      CREATE TABLE exams (id INTEGER PRIMARY KEY, name TEXT NOT NULL, exam_date TEXT, created_at TEXT NOT NULL);
      CREATE TABLE postulantes (
        id INTEGER PRIMARY KEY, exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
        dni TEXT NOT NULL, apellidos TEXT NOT NULL, nombres TEXT NOT NULL, codigo TEXT, carrera TEXT,
        pabellon TEXT NOT NULL, aula TEXT NOT NULL, carpeta TEXT NOT NULL, UNIQUE (exam_id, dni));
      INSERT INTO exams VALUES (1, 'Examen viejo', NULL, '2026-01-01T00:00:00Z');
      INSERT INTO postulantes (exam_id, dni, apellidos, nombres, pabellon, aula, carpeta)
        VALUES (1, '45678912', 'QUISPE', 'JUAN', 'A', '101', '1');
    `);
    old.close();

    const db = openDb(path);
    const store = new Store(db);
    const p = store.findPostulante(1, '45678912');
    assert.equal(p.origen, 'csv', 'los registros anteriores quedan como oficiales');
    assert.equal(p.registrado_por, null);

    // Y ya se puede registrar en sitio sobre esa base.
    store.createController('Ctl', 'hash', new Date());
    const out = store.registerPostulante(1, { dni: '70111222', apellidos: 'RIOS', nombres: 'ANA', pabellon: 'A', aula: '101', carpeta: '2' }, 1, new Date());
    assert.ok(out.id);
    assert.equal(store.findPostulante(1, '70111222').origen, 'app');
    db.close();

    // Abrirla otra vez (migración ya aplicada) no falla.
    openDb(path).close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('suggestCarpeta ignora carpetas no numéricas y suma uno al mayor', () => {
  const store = new Store(openDb(':memory:'));
  const ex = store.createExam({ name: 'X' }, new Date());
  store.importPadron(ex, [
    { dni: '1', apellidos: 'a', nombres: 'b', pabellon: 'A', aula: '1', carpeta: '4', codigo: null, carrera: null },
    { dni: '2', apellidos: 'a', nombres: 'b', pabellon: 'A', aula: '1', carpeta: 'B-7', codigo: null, carrera: null },
    { dni: '3', apellidos: 'a', nombres: 'b', pabellon: 'A', aula: '1', carpeta: '11', codigo: null, carrera: null },
  ]);
  assert.equal(store.suggestCarpeta(ex, 'a', '1'), '12');
});
