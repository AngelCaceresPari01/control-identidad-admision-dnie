// Verifica que el ApiClient de la app móvil entiende al servidor REAL.
// Las pruebas unitarias usan respuestas simuladas; esto detecta si los nombres de campos
// o los códigos de estado de app y servidor se desalinean.
//
//   dart run contract_check.dart --url http://localhost:3000 --code XXXX-XXXX-XXXX \
//        --dni 90000001 --pabellon A --aula 101
//
// Registra UN ingreso real en el examen más reciente: úsalo contra un servidor de pruebas.
// ignore_for_file: avoid_relative_lib_imports
// (importa el código de la app por ruta relativa para no arrastrar sus dependencias nativas)
import 'dart:io';
import 'dart:math';

import '../../lib/core/api_client.dart';
import '../../lib/core/models.dart';

String arg(List<String> a, String name) {
  final i = a.indexOf('--$name');
  if (i < 0 || i + 1 >= a.length) {
    stderr.writeln('Falta --$name');
    exit(64);
  }
  return a[i + 1];
}

int failures = 0;
void check(String what, bool ok, [Object? detail]) {
  if (!ok) failures++;
  stdout.writeln('${ok ? 'OK   ' : 'FALLA'} $what${ok || detail == null ? '' : '  → $detail'}');
}

Future<void> main(List<String> args) async {
  final api = ApiClient(baseUrl: arg(args, 'url'), token: arg(args, 'code'));
  final dni = arg(args, 'dni');
  final pab = arg(args, 'pabellon');
  final aula = arg(args, 'aula');

  try {
    check('me() devuelve el nombre del controlador', (await api.me()).isNotEmpty);

    final th = await api.thresholds();
    check('umbrales coherentes (reject < match)', th.reject < th.match, '${th.reject} / ${th.match}');

    final exams = await api.exams();
    check('hay al menos un examen', exams.isNotEmpty);
    final exam = exams.first;

    final aulas = await api.aulas(exam.id);
    check('el aula $pab-$aula existe en el padrón', aulas.any((a) => a.pabellon == pab && a.aula == aula));

    final hit = await api.lookup(exam.id, dni);
    check('lookup encuentra el DNI $dni', hit.encontrado && hit.postulante != null);
    check('lookup devuelve la carpeta asignada', (hit.postulante?.carpeta ?? '').isNotEmpty, hit.postulante?.carpeta);

    final miss = await api.lookup(exam.id, '99999999');
    check('lookup de un DNI inexistente → encontrado=false', !miss.encontrado);

    final id = List.generate(16, (_) => Random.secure().nextInt(256).toRadixString(16).padLeft(2, '0')).join();
    final req = CheckinRequest(
      clientId: id,
      dni: dni,
      scannedPabellon: pab,
      scannedAula: aula,
      decision: Decision.admit,
      faceScore: 0.9,
      chipVerified: true,
      docExpiry: DateTime(2031, 1, 1),
      nameMatch: true,
    );
    final first = await api.checkin(exam.id, req);
    check('checkin admitido (ADMITIDO)', first.status == 'ADMITIDO', first.status);
    check('checkin devuelve la ubicación asignada', first.postulante != null);

    final again = await api.checkin(exam.id, req);
    check('reintento con el mismo client_id es idempotente', again.repetida && again.id == first.id);

    try {
      await api.checkin(exam.id, CheckinRequest(
        clientId: '${id}x', dni: dni, scannedPabellon: pab, scannedAula: aula, decision: Decision.deny,
        faceScore: 0.9, chipVerified: true,
      ));
      check('denegar sin nota debe ser rechazado', false);
    } on ApiException catch (e) {
      check('denegar sin nota → 422 nota_requerida', e.needsNote, '${e.status} ${e.code}');
    }

    // Registro en sitio (crea UN postulante sintético por ejecución).
    final cfg = await api.config();
    check('config() informa si el registro está habilitado', true, cfg.registroHabilitado);
    if (cfg.registroHabilitado) {
      final seat = await api.suggestSeat(exam.id, pab, aula);
      check('sugiere una carpeta libre', seat.isNotEmpty, seat);
      final n = (DateTime.now().millisecondsSinceEpoch % 9000000) + 91000000; // rango no emitido por RENIEC
      final nuevoDni = '$n';
      final reg = RegisterRequest(dni: nuevoDni, apellidos: 'PRUEBA CONTRATO', nombres: 'APP', pabellon: pab, aula: aula, carpeta: seat);
      final created = await api.register(exam.id, reg);
      check('registra al postulante en la carpeta propuesta', created.postulante.carpeta == seat && !created.repetida);
      check('reintento del mismo registro es idempotente', (await api.register(exam.id, reg)).repetida);
      try {
        await api.register(exam.id, RegisterRequest(dni: dni, apellidos: 'X', nombres: 'Y', pabellon: pab, aula: aula, carpeta: '9999'));
        check('un DNI ya existente debe ser rechazado', false);
      } on ApiException catch (e) {
        check('DNI ya existente → 409 con su ubicación', e.isDniAlreadyRegistered && e.existing != null, '${e.status} ${e.code}');
      }
      try {
        await api.register(exam.id, RegisterRequest(dni: '${n + 1}', apellidos: 'X', nombres: 'Y', pabellon: pab, aula: aula, carpeta: seat));
        check('una carpeta ocupada debe ser rechazada', false);
      } on ApiException catch (e) {
        check('carpeta ocupada → 409', e.isSeatTaken, '${e.status} ${e.code}');
      }
    }

    try {
      await ApiClient(baseUrl: arg(args, 'url'), token: 'AAAA-BBBB-CCCC').me();
      check('un código inválido debe ser rechazado', false);
    } on ApiException catch (e) {
      check('código inválido → 401', e.isUnauthorized, '${e.status}');
    }
  } on ApiException catch (e) {
    check('el servidor respondió', false, '${e.status} ${e.code}: ${e.message}');
  } finally {
    api.close();
  }

  stdout.writeln(failures == 0 ? '\nContrato app ⇄ servidor: TODO OK' : '\n$failures comprobaciones fallaron');
  exit(failures == 0 ? 0 : 1);
}
