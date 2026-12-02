import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parsePadronCsv } from '../src/csv.js';

test('parseCsv maneja comillas, comas internas, comillas escapadas y saltos de línea', () => {
  const rows = parseCsv('a,"b,1","c ""x"""\n"l1\nl2",2,3\n', ',').map((r) => r.cells);
  assert.deepEqual(rows, [
    ['a', 'b,1', 'c "x"'],
    ['l1\nl2', '2', '3'],
  ]);
});

test('padrón válido con separador ;, BOM, encabezados con tildes y CRLF', () => {
  const csv =
    '﻿DNI;Apellidos;Nombres;Pabellón;Aula;Carpeta;Carrera\r\n' +
    '45678912;QUISPE MAMANI;JUAN CARLOS;A;101;1;Medicina\r\n' +
    '40123456;HUAMAN RIOS;ANA;A;101;2;\r\n';
  const r = parsePadronCsv(csv);
  assert.equal(r.errors.length, 0);
  assert.equal(r.delimiter, ';');
  assert.equal(r.rows.length, 2);
  assert.deepEqual(r.rows[0], {
    dni: '45678912', apellidos: 'QUISPE MAMANI', nombres: 'JUAN CARLOS',
    pabellon: 'A', aula: '101', carpeta: '1', codigo: null, carrera: 'Medicina',
  });
  assert.equal(r.rows[1].carrera, null);
});

test('rellena con ceros los DNI a los que Excel quitó el cero inicial', () => {
  const r = parsePadronCsv('dni,apellidos,nombres,pabellon,aula,carpeta\n4123456,P,Q,A,1,1\n');
  assert.equal(r.rows[0].dni, '04123456');
  assert.equal(r.padded, 1);
});

test('reporta DNI inválido, campos vacíos y repetidos con su número de línea', () => {
  const csv = [
    'dni,apellidos,nombres,pabellon,aula,carpeta',
    '45678912,P,Q,A,1,1', //   línea 2 ok
    '1234567X,P,Q,A,1,2', //   línea 3 DNI inválido
    '123456789,P,Q,A,1,3', //   línea 4 demasiado largo
    '45678913,P,Q,,1,4', //     línea 5 sin pabellón
    '45678912,P,Q,A,1,5', //    línea 6 repetido
  ].join('\n');
  const r = parsePadronCsv(csv);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(r.errors.map((e) => e.line), [3, 4, 5, 6]);
  assert.match(r.errors[3].message, /repetido/);
});

test('faltan columnas obligatorias → error claro y ninguna fila', () => {
  const r = parsePadronCsv('dni,nombres\n45678912,JUAN\n');
  assert.equal(r.rows.length, 0);
  assert.match(r.errors[0].message, /apellidos, pabellon, aula, carpeta/);
});

test('archivo vacío', () => {
  assert.equal(parsePadronCsv('').errors.length, 1);
});
