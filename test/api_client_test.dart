import 'dart:convert';
import 'dart:io';

import 'package:dnie_nfc/core/api_client.dart';
import 'package:dnie_nfc/core/models.dart';
import 'package:dnie_nfc/core/session.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

ApiClient client(MockClientHandler h) => ApiClient(baseUrl: '192.168.1.39:3000/', token: 'ABCD-EFGH-JKLM', client: MockClient(h));

http.Response json(Object body, [int status = 200]) =>
    http.Response(jsonEncode(body), status, headers: {'content-type': 'application/json; charset=utf-8'});

CheckinRequest request({Decision d = Decision.admit}) => CheckinRequest(
      clientId: 'abc12345def67890',
      dni: '45678912',
      scannedPabellon: 'A',
      scannedAula: '101',
      decision: d,
      faceScore: 0.82,
      chipVerified: true,
      docExpiry: DateTime(2031, 8, 5),
      nameMatch: true,
    );

void main() {
  test('normaliza la dirección del servidor', () {
    expect(ApiClient.normalizeBaseUrl('192.168.1.39:3000/'), 'http://192.168.1.39:3000');
    expect(ApiClient.normalizeBaseUrl(' https://examen.unsa.example//'), 'https://examen.unsa.example');
  });

  test('envía el código como Bearer y usa la ruta /api', () async {
    late http.Request seen;
    final c = client((r) async {
      seen = r;
      return json({'id': 3, 'name': 'Controlador A-101'});
    });
    expect(await c.me(), 'Controlador A-101');
    expect(seen.url.toString(), 'http://192.168.1.39:3000/api/controller/me');
    expect(seen.headers['Authorization'], 'Bearer ABCD-EFGH-JKLM');
  });

  test('lee listas (exámenes y aulas) y umbrales', () async {
    final c = client((r) async {
      if (r.url.path.endsWith('/exams')) {
        return json([
          {'id': 1, 'name': 'Admisión 2026-II', 'exam_date': '2026-12-06', 'empadronados': 240}
        ]);
      }
      if (r.url.path.endsWith('/aulas')) {
        return json([
          {'pabellon': 'A', 'aula': '101', 'total': 20}
        ]);
      }
      return json({'thresholds': {'match': 0.5, 'reject': 0.3}});
    });
    final exams = await c.exams();
    expect(exams.single.name, 'Admisión 2026-II');
    expect((await c.aulas(1)).single.aula, '101');
    expect((await c.thresholds()).reject, 0.3);
  });

  test('lookup: encontrado y no encontrado', () async {
    var found = true;
    final c = client((r) async {
      expect(jsonDecode(r.body), {'dni': '45678912'});
      return found
          ? json({
              'encontrado': true,
              'postulante': {'dni': '45678912', 'apellidos': 'QUISPE', 'nombres': 'JUAN', 'carrera': null, 'pabellon': 'A', 'aula': '101', 'carpeta': '12'},
              'ya_ingreso': true,
              'ingreso_en': {'pabellon': 'A', 'aula': '101', 'hora': '2026-12-06T13:15:00.000Z'},
            })
          : json({'encontrado': false});
    });
    final hit = await c.lookup(1, '45678912');
    expect(hit.postulante!.carpeta, '12');
    expect(hit.yaIngreso, isTrue);
    expect(hit.ingresoEn!.aula, '101');
    found = false;
    expect((await c.lookup(1, '45678912')).encontrado, isFalse);
  });

  test('checkin: serializa el cuerpo con los nombres que espera el servidor', () async {
    late Map<String, dynamic> body;
    final c = client((r) async {
      body = jsonDecode(r.body) as Map<String, dynamic>;
      return json({
        'id': 9,
        'status': 'ADMITIDO',
        'flags': [
          {'code': 'REINGRESO', 'severity': 'info', 'message': 'ya había ingresado'}
        ],
        'postulante': null,
      }, 201);
    });
    final res = await c.checkin(1, request());
    expect(body, {
      'client_id': 'abc12345def67890',
      'dni': '45678912',
      'scanned_pabellon': 'A',
      'scanned_aula': '101',
      'decision': 'admit',
      'face_score': 0.82,
      'chip_verified': true,
      'doc_expiry': '2031-08-05',
      'name_match': true,
    });
    expect(res.status, 'ADMITIDO');
    expect(res.flags.single.code, 'REINGRESO');
  });

  test('la nota solo se envía si tiene texto', () {
    expect(request().toJson().containsKey('note'), isFalse);
    expect(request().withNote('  se parece  ').toJson()['note'], 'se parece');
  });

  test('errores del servidor llegan con código y mensaje', () async {
    final c = client((_) async => json({'error': 'nota_requerida', 'message': 'Este caso requiere una nota'}, 422));
    await expectLater(
      c.checkin(1, request()),
      throwsA(isA<ApiException>().having((e) => e.needsNote, 'needsNote', isTrue).having((e) => e.message, 'message', contains('nota'))),
    );
  });

  test('401 se reconoce como código inválido o desactivado', () async {
    final c = client((_) async => json({'error': 'codigo_invalido', 'message': 'Código de acceso inválido o desactivado'}, 401));
    await expectLater(c.me(), throwsA(isA<ApiException>().having((e) => e.isUnauthorized, 'unauthorized', isTrue)));
  });

  test('sin red: ApiException con isNetwork', () async {
    final c = client((_) async => throw const SocketException('sin ruta'));
    await expectLater(c.me(), throwsA(isA<ApiException>().having((e) => e.isNetwork, 'isNetwork', isTrue)));
  });

  test('respuesta que no es JSON no rompe la app', () async {
    final c = client((_) async => http.Response('<html>Bad gateway</html>', 502));
    await expectLater(c.me(), throwsA(isA<ApiException>().having((e) => e.status, 'status', 502)));
  });

  test('la sesión se serializa y conserva los umbrales', () {
    const s = Session(serverUrl: 'http://x:3000', token: 'ABCD-EFGH-JKLM', controllerName: 'C1', examId: 2, examName: 'Ex', pabellon: 'A', aula: '101', thresholds: Thresholds(match: 0.55, reject: 0.25));
    final back = Session.fromJson(jsonDecode(jsonEncode(s.toJson())) as Map<String, dynamic>);
    expect(back.ready, isTrue);
    expect(back.thresholds.match, 0.55);
    expect(back.copyWith(aula: '102').aula, '102');
    expect(const Session(serverUrl: 'u', token: 't', controllerName: 'c').ready, isFalse);
  });
}
