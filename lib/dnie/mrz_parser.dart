/// Parser de la MRZ del DNIe peruano (formato ICAO TD1: 3 líneas de 30).
///
///   Línea 1: I<PER + n° documento(9) + dígito + opcional(15)
///   Línea 2: nacimiento(6) + dígito + sexo + caducidad(6) + dígito + PER + ...
///   Línea 3: APELLIDOS<<NOMBRES
///
/// Solo devuelve un resultado cuando los 3 dígitos de control cuadran, para
/// que una lectura OCR errónea nunca llegue al chip.
class MrzDatos {
  const MrzDatos({
    required this.numeroDocumento,
    required this.fechaNacimiento,
    required this.fechaCaducidad,
  });

  final String numeroDocumento;
  final DateTime fechaNacimiento;
  final DateTime fechaCaducidad;

  @override
  String toString() =>
      'MrzDatos($numeroDocumento, $fechaNacimiento, $fechaCaducidad)';
}

int digitoControl(String s) {
  const pesos = [7, 3, 1];
  var suma = 0;
  for (var i = 0; i < s.length; i++) {
    final c = s.codeUnitAt(i);
    int v;
    if (c >= 0x30 && c <= 0x39) {
      v = c - 0x30; // 0-9
    } else if (c >= 0x41 && c <= 0x5A) {
      v = c - 0x41 + 10; // A-Z
    } else {
      v = 0; // '<'
    }
    suma += v * pesos[i % 3];
  }
  return suma % 10;
}

/// Corrige confusiones típicas del OCR en campos que deben ser numéricos.
String _aNumeros(String s) => s
    .replaceAll(RegExp('[OQDU]'), '0')
    .replaceAll(RegExp('[IL|]'), '1')
    .replaceAll('Z', '2')
    .replaceAll('S', '5')
    .replaceAll('G', '6')
    .replaceAll('B', '8');

/// Normaliza el texto del OCR: mayúsculas, sin espacios y con los
/// caracteres que ML Kit suele confundir con '<'.
String normalizarOcr(String texto) => texto
    .toUpperCase()
    .replaceAll('«', '<<')
    .replaceAll(RegExp(r'[‹＜〈]'), '<')
    .replaceAll(RegExp(r'[ \t]'), '');

// Clase de caracteres "parece dígito" (dígitos + letras que el OCR confunde).
const _d = r'[0-9OQDUILZSGB|]';

final _reLinea1 = RegExp('I[<A-Z0-9]?PER([0-9A-Z<]{9})($_d)');
final _reLinea2 = RegExp('($_d{6})($_d)([MFX<])($_d{6})($_d)PER');

MrzDatos? parsearMrz(String textoOcr) {
  final texto = normalizarOcr(textoOcr);
  // Buscar línea por línea y también en todo el texto unido (ML Kit a veces
  // parte una línea de la MRZ en varios bloques).
  final candidatos = [...texto.split('\n'), texto.replaceAll('\n', '')];

  String? doc;
  for (final l in candidatos) {
    for (final m in _reLinea1.allMatches(l)) {
      final campo = _aNumeros(m.group(1)!.replaceAll('<', '#')).replaceAll('#', '<');
      final cd = int.parse(_aNumeros(m.group(2)!));
      if (digitoControl(campo) == cd) {
        doc = campo.replaceAll('<', '');
        break;
      }
    }
    if (doc != null) break;
  }
  if (doc == null || doc.isEmpty) return null;

  for (final l in candidatos) {
    for (final m in _reLinea2.allMatches(l)) {
      final nac = _aNumeros(m.group(1)!);
      final cdNac = int.parse(_aNumeros(m.group(2)!));
      final cad = _aNumeros(m.group(4)!);
      final cdCad = int.parse(_aNumeros(m.group(5)!));
      if (digitoControl(nac) != cdNac || digitoControl(cad) != cdCad) continue;
      final fNac = _fecha(nac, futuro: false);
      final fCad = _fecha(cad, futuro: true);
      if (fNac == null || fCad == null) continue;
      return MrzDatos(
          numeroDocumento: doc, fechaNacimiento: fNac, fechaCaducidad: fCad);
    }
  }
  return null;
}

DateTime? _fecha(String yymmdd, {required bool futuro}) {
  final yy = int.parse(yymmdd.substring(0, 2));
  final mm = int.parse(yymmdd.substring(2, 4));
  final dd = int.parse(yymmdd.substring(4, 6));
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  final actual = DateTime.now().year % 100;
  // Nacimiento: nunca en el futuro. Caducidad: siempre siglo XXI.
  final anio = futuro ? 2000 + yy : (yy > actual ? 1900 + yy : 2000 + yy);
  return DateTime(anio, mm, dd);
}
