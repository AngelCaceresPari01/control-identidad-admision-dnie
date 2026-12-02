import 'package:dnie_nfc/dnie/name_match.dart';
import 'package:flutter_test/flutter_test.dart';

bool? m(String ca, String cn, String pa, String pn) =>
    namesMatch(chipApellidos: ca, chipNombres: cn, padronApellidos: pa, padronNombres: pn);

void main() {
  test('nombres iguales', () => expect(m('QUISPE MAMANI', 'JUAN CARLOS', 'QUISPE MAMANI', 'JUAN CARLOS'), isTrue));

  test('el chip no tiene tildes ni Ñ', () {
    expect(m('NUNEZ PENA', 'JOSE', 'Núñez Peña', 'José'), isTrue);
  });

  test('el padrón puede traer solo un nombre y el chip dos (o al revés)', () {
    expect(m('QUISPE MAMANI', 'JUAN CARLOS', 'QUISPE MAMANI', 'JUAN'), isTrue);
    expect(m('QUISPE MAMANI', 'JUAN', 'QUISPE MAMANI', 'JUAN CARLOS'), isTrue);
  });

  test('palabras en otro orden', () {
    expect(m('MAMANI QUISPE', 'JUAN', 'QUISPE MAMANI', 'JUAN'), isTrue);
  });

  test('nombre recortado por la MRZ (30 caracteres)', () {
    expect(m('QUISPE MAMANI', 'JUAN CARL', 'QUISPE MAMANI', 'JUAN CARLOS'), isTrue);
  });

  test('personas distintas no coinciden', () {
    expect(m('QUISPE MAMANI', 'JUAN', 'HUAMAN RIOS', 'ANA'), isFalse);
    expect(m('QUISPE MAMANI', 'JUAN', 'QUISPE MAMANI', 'LUIS'), isFalse);
  });

  test('falta información → null (no se marca discrepancia)', () {
    expect(namesMatch(chipApellidos: null, chipNombres: 'JUAN', padronApellidos: 'Q', padronNombres: 'J'), isNull);
    expect(m('', '', 'QUISPE', 'JUAN'), isNull);
  });
}
