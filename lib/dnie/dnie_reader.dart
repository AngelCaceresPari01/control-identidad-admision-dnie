
import 'package:dmrtd/dmrtd.dart';
import 'package:flutter/foundation.dart';

import 'dnie_nfc_provider.dart';
import 'foto.dart';
import 'mrz_parser.dart';

/// Datos leídos del chip del DNIe.
class DatosDni {
  String? nombres;
  String? apellidos;
  String? numeroDocumento;
  String? nacionalidad;
  String? sexo;
  DateTime? fechaNacimiento;
  DateTime? fechaVencimiento;

  /// Foto tal como está en el chip (en el DNIe peruano suele ser JPEG2000).
  Uint8List? fotoOriginal;

  /// Foto convertida a un formato que Flutter y el modelo facial pueden leer (JPEG/PNG).
  Uint8List? foto;
  String? errorFoto;

  /// DNI de 8 dígitos tal como figura en el padrón.
  String? get dni {
    final m = RegExp(r'\d{8}').firstMatch(numeroDocumento ?? '');
    return m?.group(0);
  }
}

class DnieReadException implements Exception {
  const DnieReadException(this.message, {this.wrongKeys = false});
  final String message;

  /// El chip rechazó la clave: el DNI o las fechas de la MRZ no son los del documento.
  final bool wrongKeys;

  @override
  String toString() => message;
}

/// Lee nombres y foto del chip del DNIe por NFC.
///
/// Usa BAC con los datos de la MRZ. PACE no se usa: el de `dmrtd` falla con el DNIe peruano
/// y deja la conexión inestable (ver docs/07-roadmap-y-limitaciones.md).
class DnieReader {
  Future<DatosDni> read(
    MrzDatos mrz, {
    void Function(String mensaje)? onStatus,
    int attempts = 3,
  }) async {
    Object? last;
    for (var intento = 1; intento <= attempts; intento++) {
      final nfc = DnieNfcProvider();
      var etapa = 'conexión';
      try {
        onStatus?.call(intento == 1
            ? 'Acerca el DNIe al centro de la parte trasera del teléfono y no lo muevas.'
            : 'Se perdió la conexión. Vuelve a acercar el DNIe sin moverlo (intento $intento de $attempts).');
        await nfc.connect(
          timeout: const Duration(seconds: 30),
          iosAlertMessage: 'Acerca tu DNIe a la parte superior del iPhone',
        );
        final passport = Passport(nfc);

        etapa = 'bac';
        onStatus?.call('Autenticando con el chip…');
        await passport.startSession(DBAKey(mrz.numeroDocumento, mrz.fechaNacimiento, mrz.fechaCaducidad));

        etapa = 'lectura';
        final d = DatosDni();

        onStatus?.call('Leyendo nombres…');
        final m = (await passport.readEfDG1()).mrz;
        d
          ..nombres = m.firstName
          ..apellidos = m.lastName
          ..numeroDocumento = m.documentNumber
          ..nacionalidad = m.nationality
          ..sexo = m.gender
          ..fechaNacimiento = m.dateOfBirth
          ..fechaVencimiento = m.dateOfExpiry;

        onStatus?.call('Leyendo la foto… no muevas el DNIe.');
        final dg2 = await passport.readEfDG2();
        d.fotoOriginal = dg2.imageData;

        // Se suelta la tarjeta antes de convertir la foto, que tarda unos segundos.
        await nfc.disconnect(iosAlertMessage: 'Lectura completada');

        if (d.fotoOriginal != null) {
          onStatus?.call('Procesando la foto. Ya puedes retirar el DNIe.');
          try {
            d.foto = await fotoMostrable(d.fotoOriginal!);
          } catch (e) {
            d.errorFoto = '$e';
          }
        }
        return d;
      } catch (e) {
        last = e;
        debugPrint('DNIe intento $intento falló en etapa "$etapa": $e');
        try {
          await nfc.disconnect(iosErrorMessage: 'Error de lectura');
        } catch (_) {}
        // Clave equivocada: reintentar no sirve.
        if (e is PassportError && etapa == 'bac') {
          throw const DnieReadException(
            'El chip no aceptó los datos de la MRZ. Verifica el número de DNI y las fechas, o vuelve a escanear el reverso.',
            wrongKeys: true,
          );
        }
        if (intento < attempts) await Future<void>.delayed(const Duration(milliseconds: 800));
      }
    }
    throw DnieReadException(
      'No se pudo leer el DNIe. Quita la funda del celular, centra la tarjeta en la parte trasera y no la muevas. ($last)',
    );
  }
}
