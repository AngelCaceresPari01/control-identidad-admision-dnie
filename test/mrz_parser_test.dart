import 'package:dnie_nfc/dnie/mrz_parser.dart';
import 'package:flutter_test/flutter_test.dart';

String _l1(String doc) {
  final campo = doc.padRight(9, '<');
  return 'I<PER$campo${digitoControl(campo)}'.padRight(30, '<');
}

String _l2(String nac, String sexo, String cad) {
  final cuerpo = '$nac${digitoControl(nac)}$sexo$cad${digitoControl(cad)}PER'.padRight(29, '<');
  return '${cuerpo}0';
}

void main() {
  test('dígito de control ICAO (ejemplo del estándar)', () {
    expect(digitoControl('L898902C3'), 6);
    expect(digitoControl('740812'), 2);
  });

  test('MRZ TD1 peruana limpia', () {
    final txt = '${_l1('45678912')}\n${_l2('900515', 'M', '310820')}\nQUISPE<MAMANI<<JUAN<CARLOS<<<<<<';
    final r = parsearMrz(txt)!;
    expect(r.numeroDocumento, '45678912');
    expect(r.fechaNacimiento, DateTime(1990, 5, 15));
    expect(r.fechaCaducidad, DateTime(2031, 8, 20));
  });

  test('tolera ruido del OCR (espacios, O por 0, «)', () {
    final l1 = _l1('40123456').replaceAll('0', 'O').replaceFirst('<<<<', '«<<');
    final l2 = _l2('050102', 'F', '290101').replaceAll('0', 'O');
    final txt = 'REPUBLICA DEL PERU\n${l1.substring(0, 12)} ${l1.substring(12)}\n$l2';
    final r = parsearMrz(txt)!;
    expect(r.numeroDocumento, '40123456');
    expect(r.fechaNacimiento, DateTime(2005, 1, 2));
  });

  test('rechaza dígito de control incorrecto', () {
    final l1 = _l1('45678912').replaceFirst('45678912', '45678913');
    expect(parsearMrz('$l1\n${_l2('900515', 'M', '310820')}'), isNull);
  });
}
