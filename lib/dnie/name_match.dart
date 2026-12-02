/// Compara los nombres leídos del chip con los del padrón.
///
/// La MRZ del chip no tiene tildes ni "Ñ" y recorta los nombres largos, así que se compara
/// por palabras: cada palabra del nombre más corto debe aparecer (completa o como inicio
/// de una palabra recortada) en el más largo.
library;

import '../core/text_utils.dart';

String _norm(String s) =>
    foldAccents(s).toUpperCase().replaceAll(RegExp(r'[^A-Z0-9 ]'), ' ').replaceAll(RegExp(r'\s+'), ' ').trim();

List<String> _tokens(String apellidos, String nombres) =>
    _norm('$apellidos $nombres').split(' ').where((t) => t.isNotEmpty).toList();

/// `true` si los nombres coinciden; `null` si falta algún dato para decidir.
bool? namesMatch({
  required String? chipApellidos,
  required String? chipNombres,
  required String padronApellidos,
  required String padronNombres,
}) {
  if (chipApellidos == null || chipNombres == null) return null;
  final a = _tokens(chipApellidos, chipNombres);
  final b = _tokens(padronApellidos, padronNombres);
  if (a.isEmpty || b.isEmpty) return null;

  final short = a.length <= b.length ? a : b;
  final long = a.length <= b.length ? b : a;
  bool inLong(String t) =>
      long.any((u) => u == t || (t.length >= 3 && u.startsWith(t)) || (u.length >= 3 && t.startsWith(u)));
  return short.every(inLong);
}
