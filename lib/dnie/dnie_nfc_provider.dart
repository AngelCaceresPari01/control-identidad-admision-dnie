import 'dart:typed_data';

import 'package:dmrtd/dmrtd.dart';
import 'package:flutter_nfc_kit/flutter_nfc_kit.dart';
import 'package:logging/logging.dart';

/// Proveedor NFC ajustado para el DNIe.
///
/// Diferencias con `NfcProvider` de dmrtd:
/// - No hace la comprobación NDEF al detectar la tarjeta (envía comandos al
///   chip y en algunos teléfonos provoca "Tag was lost").
/// - Retrasa las comprobaciones de presencia de Android, que interrumpen
///   operaciones largas del chip (autenticación, lectura de la foto).
/// - Usa un timeout de transceive más largo.
class DnieNfcProvider extends ComProvider {
  DnieNfcProvider() : super(Logger('dnie.nfc'));

  NFCTag? _tag;
  Duration transceiveTimeout = const Duration(seconds: 15);

  @override
  Future<void> connect({
    Duration? timeout,
    String iosAlertMessage = 'Acerca tu DNIe',
  }) async {
    if (isConnected()) return;
    try {
      final tag = await FlutterNfcKit.poll(
        timeout: timeout ?? const Duration(seconds: 30),
        iosAlertMessage: iosAlertMessage,
        androidCheckNDEF: false,
        androidPlatformSound: true,
        readIso14443A: true,
        readIso14443B: true,
        readIso18092: false,
        readIso15693: false,
        extraReaderPresenceCheckDelay: const Duration(seconds: 5),
      );
      if (tag.type != NFCTagType.iso7816) {
        await FlutterNfcKit.finish();
        throw ComProviderError('La tarjeta detectada no es un DNIe (${tag.type}).');
      }
      _tag = tag;
    } on ComProviderError {
      rethrow;
    } on Exception catch (e) {
      throw ComProviderError(e.toString());
    }
  }

  @override
  Future<void> disconnect({String? iosAlertMessage, String? iosErrorMessage}) async {
    if (!isConnected()) return;
    _tag = null;
    try {
      await FlutterNfcKit.finish(
          iosAlertMessage: iosAlertMessage, iosErrorMessage: iosErrorMessage);
    } on Exception catch (e) {
      throw ComProviderError(e.toString());
    }
  }

  @override
  bool isConnected() => _tag != null;

  @override
  Future<Uint8List> transceive(final Uint8List data) async {
    try {
      return await FlutterNfcKit.transceive(data, timeout: transceiveTimeout);
    } on Exception catch (e) {
      throw ComProviderError(e.toString());
    }
  }
}
