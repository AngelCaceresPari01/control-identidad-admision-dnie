/// Modelos que viajan entre la app del controlador y el servidor.
/// Los nombres de los campos JSON coinciden con los de `server/src/routes/field.js`.
library;

class Thresholds {
  const Thresholds({required this.match, required this.reject});

  /// Similitud >= match → el rostro coincide.
  final double match;

  /// Similitud < reject → el rostro NO coincide.
  final double reject;

  static const defaults = Thresholds(match: 0.5, reject: 0.3);

  factory Thresholds.fromJson(Map<String, dynamic> j) =>
      Thresholds(match: (j['match'] as num).toDouble(), reject: (j['reject'] as num).toDouble());
}

/// Configuración que el servidor entrega a la app al conectarse.
class ServerConfig {
  const ServerConfig({required this.thresholds, this.registroHabilitado = true});
  final Thresholds thresholds;

  /// La comisión puede desactivar el alta de postulantes desde la app.
  final bool registroHabilitado;

  factory ServerConfig.fromJson(Map<String, dynamic> j) => ServerConfig(
        thresholds: Thresholds.fromJson(j['thresholds'] as Map<String, dynamic>),
        registroHabilitado: j['registro_habilitado'] != false,
      );
}

/// Datos para inscribir en el padrón a alguien que se leyó del chip del DNIe.
class RegisterRequest {
  const RegisterRequest({
    required this.dni,
    required this.apellidos,
    required this.nombres,
    required this.pabellon,
    required this.aula,
    required this.carpeta,
    this.carrera,
  });
  final String dni;
  final String apellidos;
  final String nombres;
  final String pabellon;
  final String aula;
  final String carpeta;
  final String? carrera;

  Map<String, dynamic> toJson() => {
        'dni': dni,
        'apellidos': apellidos,
        'nombres': nombres,
        'pabellon': pabellon,
        'aula': aula,
        'carpeta': carpeta,
        if (carrera != null && carrera!.trim().isNotEmpty) 'carrera': carrera!.trim(),
        // El servidor solo acepta altas cuyos datos se leyeron del chip.
        'chip_verified': true,
      };
}

class RegisterResult {
  const RegisterResult({required this.postulante, this.repetida = false});
  final Assigned postulante;

  /// El servidor ya tenía este mismo registro (reintento tras un corte de red).
  final bool repetida;

  factory RegisterResult.fromJson(Map<String, dynamic> j) => RegisterResult(
        postulante: Assigned.fromJson(j['postulante'] as Map<String, dynamic>),
        repetida: j['repetida'] == true,
      );
}

class ExamInfo {
  const ExamInfo({required this.id, required this.name, required this.empadronados, this.date});
  final int id;
  final String name;
  final String? date;
  final int empadronados;

  factory ExamInfo.fromJson(Map<String, dynamic> j) => ExamInfo(
        id: j['id'] as int,
        name: j['name'] as String,
        date: j['exam_date'] as String?,
        empadronados: (j['empadronados'] as num?)?.toInt() ?? 0,
      );
}

class AulaInfo {
  const AulaInfo({required this.pabellon, required this.aula, required this.total});
  final String pabellon;
  final String aula;
  final int total;

  factory AulaInfo.fromJson(Map<String, dynamic> j) => AulaInfo(
        pabellon: j['pabellon'] as String,
        aula: j['aula'] as String,
        total: (j['total'] as num).toInt(),
      );
}

/// Ubicación asignada a un postulante en el padrón.
class Assigned {
  const Assigned({
    required this.dni,
    required this.apellidos,
    required this.nombres,
    required this.pabellon,
    required this.aula,
    required this.carpeta,
    this.carrera,
  });
  final String dni;
  final String apellidos;
  final String nombres;
  final String? carrera;
  final String pabellon;
  final String aula;
  final String carpeta;

  factory Assigned.fromJson(Map<String, dynamic> j) => Assigned(
        dni: j['dni'] as String,
        apellidos: j['apellidos'] as String,
        nombres: j['nombres'] as String,
        carrera: j['carrera'] as String?,
        pabellon: j['pabellon'] as String,
        aula: j['aula'] as String,
        carpeta: j['carpeta'] as String,
      );
}

class LookupResult {
  const LookupResult({required this.encontrado, this.postulante, this.yaIngreso = false, this.ingresoEn});
  final bool encontrado;
  final Assigned? postulante;
  final bool yaIngreso;

  /// Dónde y cuándo ingresó antes, si `yaIngreso`.
  final PreviousEntry? ingresoEn;

  factory LookupResult.fromJson(Map<String, dynamic> j) {
    if (j['encontrado'] != true) return const LookupResult(encontrado: false);
    final prev = j['ingreso_en'] as Map<String, dynamic>?;
    return LookupResult(
      encontrado: true,
      postulante: Assigned.fromJson(j['postulante'] as Map<String, dynamic>),
      yaIngreso: j['ya_ingreso'] == true,
      ingresoEn: prev == null
          ? null
          : PreviousEntry(
              pabellon: prev['pabellon'] as String,
              aula: prev['aula'] as String,
              hora: DateTime.parse(prev['hora'] as String).toLocal(),
            ),
    );
  }
}

class PreviousEntry {
  const PreviousEntry({required this.pabellon, required this.aula, required this.hora});
  final String pabellon;
  final String aula;
  final DateTime hora;
}

enum Decision { admit, redirect, deny }

class CheckinRequest {
  const CheckinRequest({
    required this.clientId,
    required this.dni,
    required this.scannedPabellon,
    required this.scannedAula,
    required this.decision,
    required this.faceScore,
    required this.chipVerified,
    this.docExpiry,
    this.nameMatch,
    this.note,
  });

  /// Identificador único de esta verificación: permite reintentar sin duplicar el ingreso.
  final String clientId;
  final String dni;
  final String scannedPabellon;
  final String scannedAula;
  final Decision decision;
  final double? faceScore;
  final bool chipVerified;
  final DateTime? docExpiry;
  final bool? nameMatch;
  final String? note;

  CheckinRequest withNote(String note) => CheckinRequest(
        clientId: clientId,
        dni: dni,
        scannedPabellon: scannedPabellon,
        scannedAula: scannedAula,
        decision: decision,
        faceScore: faceScore,
        chipVerified: chipVerified,
        docExpiry: docExpiry,
        nameMatch: nameMatch,
        note: note,
      );

  Map<String, dynamic> toJson() => {
        'client_id': clientId,
        'dni': dni,
        'scanned_pabellon': scannedPabellon,
        'scanned_aula': scannedAula,
        'decision': decision.name,
        'face_score': faceScore,
        'chip_verified': chipVerified,
        'doc_expiry': docExpiry == null ? null : _ymd(docExpiry!),
        'name_match': nameMatch,
        if (note != null && note!.trim().isNotEmpty) 'note': note!.trim(),
      };

  static String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

class Flag {
  const Flag({required this.code, required this.severity, required this.message});
  final String code;
  final String severity; // info | warning | critical
  final String message;

  factory Flag.fromJson(Map<String, dynamic> j) =>
      Flag(code: j['code'] as String, severity: j['severity'] as String, message: j['message'] as String);
}

class CheckinResult {
  const CheckinResult({required this.id, required this.status, this.flags = const [], this.postulante, this.repetida = false});
  final int id;

  /// ADMITIDO | OBSERVADO | REDIRIGIDO | DENEGADO
  final String status;
  final List<Flag> flags;
  final Assigned? postulante;

  /// El servidor ya tenía este client_id (reintento tras un corte de red).
  final bool repetida;

  factory CheckinResult.fromJson(Map<String, dynamic> j) => CheckinResult(
        id: j['id'] as int,
        status: j['status'] as String,
        flags: [for (final f in (j['flags'] as List? ?? const [])) Flag.fromJson(f as Map<String, dynamic>)],
        postulante: j['postulante'] == null ? null : Assigned.fromJson(j['postulante'] as Map<String, dynamic>),
        repetida: j['repetida'] == true,
      );
}
