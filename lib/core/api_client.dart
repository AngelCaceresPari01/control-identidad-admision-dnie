import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'models.dart';

class ApiException implements Exception {
  const ApiException(this.status, this.code, this.message, [this.body]);

  /// 0 = no hubo respuesta del servidor (sin red, tiempo agotado).
  final int status;
  final String code;
  final String message;

  /// Cuerpo completo del error, por si trae datos extra (p. ej. la ubicación del DNI ya registrado).
  final Map<String, dynamic>? body;

  bool get isNetwork => status == 0;
  bool get isUnauthorized => status == 401;
  bool get needsNote => code == 'nota_requerida';
  bool get isDniAlreadyRegistered => code == 'dni_ya_registrado';
  bool get isSeatTaken => code == 'carpeta_ocupada';
  bool get registrationDisabled => code == 'registro_deshabilitado';

  /// Ubicación asignada que acompaña a `dni_ya_registrado`.
  Assigned? get existing {
    final p = body?['postulante'];
    return p is Map<String, dynamic> ? Assigned.fromJson(p) : null;
  }

  @override
  String toString() => message;
}

/// Cliente de la API de los controladores de aula (ver docs/04-api.md).
class ApiClient {
  ApiClient({
    required String baseUrl,
    required this.token,
    http.Client? client,
    this.timeout = const Duration(seconds: 12),
  })  : baseUrl = normalizeBaseUrl(baseUrl),
        _http = client ?? http.Client();

  final String baseUrl;
  final String token;
  final Duration timeout;
  final http.Client _http;

  /// "192.168.1.39:3100/" → "http://192.168.1.39:3100"
  static String normalizeBaseUrl(String raw) {
    var u = raw.trim();
    if (!u.contains('://')) u = 'http://$u';
    while (u.endsWith('/')) {
      u = u.substring(0, u.length - 1);
    }
    return u;
  }

  Future<Map<String, dynamic>> _json(String method, String path, {Object? body}) async {
    final uri = Uri.parse('$baseUrl/api$path');
    final headers = {
      'Authorization': 'Bearer $token',
      'Accept': 'application/json',
      if (body != null) 'Content-Type': 'application/json',
    };
    http.Response res;
    try {
      final payload = body == null ? null : jsonEncode(body);
      res = method == 'POST'
          ? await _http.post(uri, headers: headers, body: payload).timeout(timeout)
          : await _http.get(uri, headers: headers).timeout(timeout);
    } on TimeoutException {
      throw const ApiException(0, 'sin_red', 'El servidor no responde. Revisa el WiFi y la dirección del servidor.');
    } on SocketException {
      throw const ApiException(0, 'sin_red', 'No hay conexión con el servidor. Revisa el WiFi.');
    } on http.ClientException {
      throw const ApiException(0, 'sin_red', 'No hay conexión con el servidor. Revisa el WiFi.');
    } on FormatException {
      throw const ApiException(0, 'direccion_invalida', 'La dirección del servidor no es válida.');
    }

    Object? decoded;
    try {
      decoded = res.body.isEmpty ? <String, dynamic>{} : jsonDecode(utf8.decode(res.bodyBytes));
    } on FormatException {
      throw ApiException(res.statusCode, 'respuesta_invalida', 'El servidor respondió algo inesperado (HTTP ${res.statusCode}).');
    }
    if (res.statusCode < 200 || res.statusCode >= 300) {
      final m = decoded is Map<String, dynamic> ? decoded : const <String, dynamic>{};
      throw ApiException(
        res.statusCode,
        (m['error'] as String?) ?? 'error',
        (m['message'] as String?) ?? 'Error del servidor (HTTP ${res.statusCode}).',
        m,
      );
    }
    return decoded is Map<String, dynamic> ? decoded : {'data': decoded};
  }

  /// Valida el código de acceso y devuelve el nombre del controlador.
  Future<String> me() async => (await _json('GET', '/controller/me'))['name'] as String;

  Future<ServerConfig> config() async => ServerConfig.fromJson(await _json('GET', '/config'));

  Future<Thresholds> thresholds() async => (await config()).thresholds;

  /// Siguiente carpeta libre del aula, para proponerla al registrar a alguien.
  Future<String> suggestSeat(int examId, String pabellon, String aula) async {
    final q = 'pabellon=${Uri.encodeQueryComponent(pabellon)}&aula=${Uri.encodeQueryComponent(aula)}';
    return (await _json('GET', '/exams/$examId/carpeta-sugerida?$q'))['carpeta'] as String;
  }

  /// Inscribe en el padrón a un postulante leído del chip. Queda marcado como "registro en sitio".
  Future<RegisterResult> register(int examId, RegisterRequest req) async =>
      RegisterResult.fromJson(await _json('POST', '/exams/$examId/postulantes', body: req.toJson()));

  Future<List<ExamInfo>> exams() async => [
        for (final e in (await _json('GET', '/exams'))['data'] as List) ExamInfo.fromJson(e as Map<String, dynamic>),
      ];

  Future<List<AulaInfo>> aulas(int examId) async => [
        for (final a in (await _json('GET', '/exams/$examId/aulas'))['data'] as List) AulaInfo.fromJson(a as Map<String, dynamic>),
      ];

  Future<LookupResult> lookup(int examId, String dni) async =>
      LookupResult.fromJson(await _json('POST', '/exams/$examId/lookup', body: {'dni': dni}));

  Future<CheckinResult> checkin(int examId, CheckinRequest req) async =>
      CheckinResult.fromJson(await _json('POST', '/exams/$examId/checkins', body: req.toJson()));

  void close() => _http.close();
}
