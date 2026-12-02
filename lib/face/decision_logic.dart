import '../core/models.dart';
import '../core/text_utils.dart';

/// Resultado de comparar la foto del chip con el rostro de la persona.
enum FaceVerdict {
  /// Similitud >= umbral de coincidencia.
  match,

  /// Entre ambos umbrales: decide el criterio del controlador.
  doubtful,

  /// Similitud por debajo del umbral de rechazo.
  mismatch,

  /// No hubo comparación (falló la cámara, no se detectó rostro, etc.).
  unavailable,
}

/// Misma regla que `evaluateCheckin` en el servidor (server/src/verify.js).
FaceVerdict classifyFace(double? score, Thresholds t) {
  if (score == null) return FaceVerdict.unavailable;
  if (score < t.reject) return FaceVerdict.mismatch;
  if (score < t.match) return FaceVerdict.doubtful;
  return FaceVerdict.match;
}

/// Qué acciones se le ofrecen al controlador según lo verificado.
class DecisionPlan {
  const DecisionPlan({
    required this.notFound,
    required this.wrongRoom,
    required this.canAdmit,
    required this.canRedirect,
    required this.canDeny,
    required this.admitNeedsNote,
    required this.denyNeedsNote,
    required this.recommended,
  });

  final bool notFound;
  final bool wrongRoom;
  final bool canAdmit;
  final bool canRedirect;
  final bool canDeny;

  /// Admitir pese a una alerta crítica exige nota (queda como OBSERVADO).
  final bool admitNeedsNote;
  final bool denyNeedsNote;
  final Decision recommended;
}

DecisionPlan planDecision({
  required LookupResult lookup,
  required String pabellon,
  required String aula,
  required FaceVerdict verdict,
}) {
  final p = lookup.postulante;
  if (!lookup.encontrado || p == null) {
    return const DecisionPlan(
      notFound: true,
      wrongRoom: false,
      canAdmit: false,
      canRedirect: false,
      canDeny: true,
      admitNeedsNote: false,
      denyNeedsNote: false,
      recommended: Decision.deny,
    );
  }

  bool same(String a, String b) => normRoom(a) == normRoom(b);
  final wrongRoom = !same(p.pabellon, pabellon) || !same(p.aula, aula);

  if (wrongRoom) {
    final canRedirect = verdict != FaceVerdict.mismatch;
    return DecisionPlan(
      notFound: false,
      wrongRoom: true,
      canAdmit: false,
      canRedirect: canRedirect,
      canDeny: true,
      admitNeedsNote: false,
      denyNeedsNote: true,
      recommended: canRedirect ? Decision.redirect : Decision.deny,
    );
  }

  // Ya ingresó a OTRA aula: el servidor lo marca como crítico (INGRESO_DUPLICADO).
  final prev = lookup.ingresoEn;
  final duplicateElsewhere = lookup.yaIngreso && prev != null && !(same(prev.pabellon, pabellon) && same(prev.aula, aula));
  final mismatch = verdict == FaceVerdict.mismatch;

  return DecisionPlan(
    notFound: false,
    wrongRoom: false,
    canAdmit: true,
    canRedirect: false,
    canDeny: true,
    admitNeedsNote: mismatch || duplicateElsewhere,
    denyNeedsNote: true,
    recommended: (mismatch || duplicateElsewhere) ? Decision.deny : Decision.admit,
  );
}
