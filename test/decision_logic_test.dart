import 'package:dnie_nfc/core/models.dart';
import 'package:dnie_nfc/face/decision_logic.dart';
import 'package:flutter_test/flutter_test.dart';

const t = Thresholds(match: 0.5, reject: 0.3);

LookupResult found({String pab = 'A', String aula = '101', bool ya = false, PreviousEntry? prev}) => LookupResult(
      encontrado: true,
      postulante: Assigned(dni: '45678912', apellidos: 'QUISPE MAMANI', nombres: 'JUAN', pabellon: pab, aula: aula, carpeta: '12'),
      yaIngreso: ya,
      ingresoEn: prev,
    );

DecisionPlan plan(LookupResult lk, FaceVerdict v, {String pab = 'A', String aula = '101'}) =>
    planDecision(lookup: lk, pabellon: pab, aula: aula, verdict: v);

void main() {
  group('classifyFace (misma regla que el servidor)', () {
    test('umbrales', () {
      expect(classifyFace(0.9, t), FaceVerdict.match);
      expect(classifyFace(0.5, t), FaceVerdict.match, reason: 'el umbral de coincidencia es inclusivo');
      expect(classifyFace(0.49, t), FaceVerdict.doubtful);
      expect(classifyFace(0.3, t), FaceVerdict.doubtful, reason: 'el de rechazo es exclusivo');
      expect(classifyFace(0.29, t), FaceVerdict.mismatch);
      expect(classifyFace(null, t), FaceVerdict.unavailable);
    });
  });

  group('planDecision', () {
    test('DNI fuera del padrón: solo se puede denegar, sin nota', () {
      final p = plan(const LookupResult(encontrado: false), FaceVerdict.unavailable);
      expect(p.notFound, isTrue);
      expect(p.canAdmit || p.canRedirect, isFalse);
      expect(p.canDeny, isTrue);
      expect(p.denyNeedsNote, isFalse);
    });

    test('en su aula y rostro coincide: admitir recomendado, sin nota', () {
      final p = plan(found(), FaceVerdict.match);
      expect(p.canAdmit, isTrue);
      expect(p.admitNeedsNote, isFalse);
      expect(p.recommended, Decision.admit);
    });

    test('rostro dudoso: se puede admitir sin nota (queda como advertencia)', () {
      final p = plan(found(), FaceVerdict.doubtful);
      expect(p.recommended, Decision.admit);
      expect(p.admitNeedsNote, isFalse);
    });

    test('sin comparación facial: se puede admitir, el servidor lo marca como advertencia', () {
      final p = plan(found(), FaceVerdict.unavailable);
      expect(p.canAdmit, isTrue);
      expect(p.admitNeedsNote, isFalse);
    });

    test('rostro no coincide: denegar recomendado; admitir exige nota', () {
      final p = plan(found(), FaceVerdict.mismatch);
      expect(p.recommended, Decision.deny);
      expect(p.canAdmit, isTrue);
      expect(p.admitNeedsNote, isTrue);
      expect(p.denyNeedsNote, isTrue);
    });

    test('aula equivocada: solo redirigir o denegar, nunca admitir', () {
      final p = plan(found(pab: 'B', aula: '205'), FaceVerdict.match);
      expect(p.wrongRoom, isTrue);
      expect(p.canAdmit, isFalse);
      expect(p.canRedirect, isTrue);
      expect(p.recommended, Decision.redirect);
    });

    test('aula equivocada + rostro no coincide: no se redirige a un posible suplantador', () {
      final p = plan(found(pab: 'B', aula: '205'), FaceVerdict.mismatch);
      expect(p.canRedirect, isFalse);
      expect(p.recommended, Decision.deny);
    });

    test('la comparación de aula ignora tildes, mayúsculas y espacios', () {
      final p = plan(found(pab: 'Ingeniería 1', aula: '101'), FaceVerdict.match, pab: '  ingenieria   1 ');
      expect(p.wrongRoom, isFalse);
    });

    test('ya ingresó a OTRA aula: admitir exige nota (el servidor lo marca crítico)', () {
      final prev = PreviousEntry(pabellon: 'C', aula: '300', hora: DateTime(2026, 12, 6, 8, 15));
      final p = plan(found(ya: true, prev: prev), FaceVerdict.match);
      expect(p.admitNeedsNote, isTrue);
      expect(p.recommended, Decision.deny);
    });

    test('ya ingresó a ESTA aula (reingreso): se admite normalmente', () {
      final prev = PreviousEntry(pabellon: 'A', aula: '101', hora: DateTime(2026, 12, 6, 8, 15));
      final p = plan(found(ya: true, prev: prev), FaceVerdict.match);
      expect(p.admitNeedsNote, isFalse);
      expect(p.recommended, Decision.admit);
    });
  });
}
