/// Quita tildes y diéresis (incluida la Ñ): la MRZ del chip no las tiene.
String foldAccents(String s) {
  const from = 'ÁÀÄÂáàäâÉÈËÊéèëêÍÌÏÎíìïîÓÒÖÔóòöôÚÙÜÛúùüûÑñ';
  const to = 'AAAAaaaaEEEEeeeeIIIIiiiiOOOOooooUUUUuuuuNn';
  final b = StringBuffer();
  for (final r in s.runes) {
    final c = String.fromCharCode(r);
    final i = from.indexOf(c);
    b.write(i >= 0 ? to[i] : c);
  }
  return b.toString();
}

/// Misma normalización que el servidor usa para comparar pabellón y aula
/// (`norm` en server/src/verify.js): sin tildes, en minúsculas y sin espacios de más.
String normRoom(String s) => foldAccents(s).toLowerCase().replaceAll(RegExp(r'\s+'), ' ').trim();
