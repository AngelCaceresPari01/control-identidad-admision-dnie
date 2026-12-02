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

  group('registro en el padrón', () {
    const req = RegisterRequest(dni: '70999888', apellidos: 'MAMANI CRUZ', nombres: 'ROSA', pabellon: 'A', aula: '101', carpeta: '3', carrera: '  ');

    test('config() entiende registro_habilitado y asume habilitado si no viene', () async {
      var body = <String, dynamic>{'thresholds': {'match': 0.5, 'reject': 0.3}, 'registro_habilitado': false};
      final c = client((_) async => json(body));
      expect((await c.config()).registroHabilitado, isFalse);
      body = {'thresholds': {'match': 0.5, 'reject': 0.3}};
      expect((await c.config()).registroHabilitado, isTrue, reason: 'servidores anteriores no envían el campo');
    });

    test('el cuerpo exige chip_verified y omite la carrera vacía', () {
      final j = req.toJson();
      expect(j['chip_verified'], isTrue);
      expect(j.containsKey('carrera'), isFalse);
      expect(const RegisterRequest(dni: '1', apellidos: 'a', nombres: 'b', pabellon: 'A', aula: '1', carpeta: '1', carrera: ' Derecho ').toJson()['carrera'], 'Derecho');
    });

    test('suggestSeat codifica pabellón y aula en la consulta', () async {
      late Uri seen;
      final c = client((r) async {
        seen = r.url;
        return json({'carpeta': '8'});
      });
      expect(await c.suggestSeat(1, 'Ingeniería 1', '2 B'), '8');
      expect(seen.queryParameters, {'pabellon': 'Ingeniería 1', 'aula': '2 B'});
      expect(seen.path, '/api/exams/1/carpeta-sugerida');
    });

    test('alta correcta (201) devuelve la ubicación asignada', () async {
      late Map<String, dynamic> sent;
      final c = client((r) async {
        sent = jsonDecode(r.body) as Map<String, dynamic>;
        return json({
          'postulante': {'dni': '70999888', 'apellidos': 'MAMANI CRUZ', 'nombres': 'ROSA', 'carrera': null, 'pabellon': 'A', 'aula': '101', 'carpeta': '3'},
          'repetida': false,
        }, 201);
      });
      final res = await c.register(1, req);
      expect(sent['dni'], '70999888');
      expect(res.postulante.carpeta, '3');
      expect(res.repetida, isFalse);
    });

    test('409 dni_ya_registrado expone dónde está registrado', () async {
      final c = client((_) async => json({
            'error': 'dni_ya_registrado',
            'message': 'El DNI ya figura en el padrón',
            'postulante': {'dni': '70999888', 'apellidos': 'MAMANI', 'nombres': 'ROSA', 'pabellon': 'B', 'aula': '205', 'carpeta': '7'},
          }, 409));
      await expectLater(
        c.register(1, req),
        throwsA(isA<ApiException>().having((e) => e.isDniAlreadyRegistered, 'dni ya registrado', isTrue).having((e) => e.existing?.carpeta, 'carpeta', '7')),
      );
    });

    test('409 carpeta_ocupada y 403 registro_deshabilitado se distinguen', () async {
      var code = 'carpeta_ocupada';
      var status = 409;
      final c = client((_) async => json({'error': code, 'message': 'x'}, status));
      await expectLater(c.register(1, req), throwsA(isA<ApiException>().having((e) => e.isSeatTaken, 'ocupada', isTrue)));
      code = 'registro_deshabilitado';
      status = 403;
      await expectLater(c.register(1, req), throwsA(isA<ApiException>().having((e) => e.registrationDisabled, 'deshabilitado', isTrue)));
    });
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
