import 'dart:convert';

import 'package:flutter/widgets.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'api_client.dart';
import 'models.dart';

/// Lo que la app recuerda entre usos: a qué servidor se conecta y en qué aula está.
@immutable
class Session {
  const Session({
    required this.serverUrl,
    required this.token,
    required this.controllerName,
    this.examId,
    this.examName,
    this.pabellon,
    this.aula,
    this.thresholds = Thresholds.defaults,
  });

  final String serverUrl;
  final String token;
  final String controllerName;
  final int? examId;
  final String? examName;
  final String? pabellon;
  final String? aula;
  final Thresholds thresholds;

  /// Ya eligió examen, pabellón y aula: puede empezar a controlar.
  bool get ready => examId != null && pabellon != null && aula != null;

  Session copyWith({int? examId, String? examName, String? pabellon, String? aula, Thresholds? thresholds}) => Session(
        serverUrl: serverUrl,
        token: token,
        controllerName: controllerName,
        examId: examId ?? this.examId,
        examName: examName ?? this.examName,
        pabellon: pabellon ?? this.pabellon,
        aula: aula ?? this.aula,
        thresholds: thresholds ?? this.thresholds,
      );

  Map<String, dynamic> toJson() => {
        'serverUrl': serverUrl,
        'token': token,
        'controllerName': controllerName,
        'examId': examId,
        'examName': examName,
        'pabellon': pabellon,
        'aula': aula,
        'match': thresholds.match,
        'reject': thresholds.reject,
      };

  factory Session.fromJson(Map<String, dynamic> j) => Session(
        serverUrl: j['serverUrl'] as String,
        token: j['token'] as String,
        controllerName: j['controllerName'] as String,
        examId: j['examId'] as int?,
        examName: j['examName'] as String?,
        pabellon: j['pabellon'] as String?,
        aula: j['aula'] as String?,
        thresholds: Thresholds(
          match: (j['match'] as num?)?.toDouble() ?? Thresholds.defaults.match,
          reject: (j['reject'] as num?)?.toDouble() ?? Thresholds.defaults.reject,
        ),
      );
}

/// Guarda la sesión cifrada (Android Keystore / iOS Keychain): el código de acceso es una credencial.
class SessionStore {
  SessionStore([FlutterSecureStorage? storage]) : _s = storage ?? const FlutterSecureStorage();
  final FlutterSecureStorage _s;
  static const _key = 'sesion_controlador';

  Future<Session?> load() async {
    try {
      final raw = await _s.read(key: _key);
      if (raw == null) return null;
      return Session.fromJson(jsonDecode(raw) as Map<String, dynamic>);
    } catch (_) {
      return null; // dato corrupto: se vuelve a pedir la configuración
    }
  }

  Future<void> save(Session s) => _s.write(key: _key, value: jsonEncode(s.toJson()));
  Future<void> clear() => _s.delete(key: _key);
}

/// Estado global mínimo: sesión actual y su cliente HTTP.
class AppState extends ChangeNotifier {
  AppState(this.store);
  final SessionStore store;

  Session? _session;
  ApiClient? _api;
  bool loaded = false;

  Session? get session => _session;
  ApiClient get api => _api!;

  /// Contadores de esta jornada (solo en memoria, no se guardan en el celular).
  final Map<String, int> tally = {};

  Future<void> load() async {
    _set(await store.load());
    loaded = true;
    notifyListeners();
  }

  void _set(Session? s) {
    _api?.close();
    _session = s;
    _api = s == null ? null : ApiClient(baseUrl: s.serverUrl, token: s.token);
  }

  Future<void> update(Session s) async {
    final urlOrTokenChanged = _session?.serverUrl != s.serverUrl || _session?.token != s.token;
    await store.save(s);
    if (urlOrTokenChanged) {
      _set(s);
    } else {
      _session = s;
    }
    notifyListeners();
  }

  /// La comisión puede desactivar el registro de postulantes desde la app.
  bool registroHabilitado = true;

  /// Vuelve a pedir la configuración al servidor (umbrales y si el registro está habilitado).
  /// Sin red conserva lo último conocido.
  Future<void> refreshConfig() async {
    final s = _session;
    if (s == null) return;
    try {
      final cfg = await api.config();
      registroHabilitado = cfg.registroHabilitado;
      final t = cfg.thresholds;
      if (t.match != s.thresholds.match || t.reject != s.thresholds.reject) {
        await update(s.copyWith(thresholds: t));
      } else {
        notifyListeners();
      }
    } on ApiException {
      // se conserva la configuración guardada
    }
  }

  Future<void> signOut() async {
    await store.clear();
    tally.clear();
    registroHabilitado = true;
    _set(null);
    notifyListeners();
  }

  void count(String status) {
    tally[status] = (tally[status] ?? 0) + 1;
    notifyListeners();
  }
}

/// Acceso al [AppState] desde cualquier pantalla.
class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child}) : super(notifier: state);

  static AppState of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<AppScope>()!.notifier!;
}
