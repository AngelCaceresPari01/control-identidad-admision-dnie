import 'dart:isolate';
import 'dart:typed_data';

import 'package:image/image.dart' as img;
import 'package:j2k/j2k.dart';

/// Devuelve la foto del DNIe en un formato que Flutter puede mostrar.
///
/// El chip del DNIe peruano guarda la foto en JPEG2000, que Android/Flutter
/// no decodifican; se convierte a PNG en un isolate para no congelar la UI.
Future<Uint8List> fotoMostrable(Uint8List bytes) async {
  final esJpeg = bytes.length > 2 && bytes[0] == 0xFF && bytes[1] == 0xD8;
  if (esJpeg) return bytes;

  return Isolate.run(() {
    final j2k = decodeJpeg2000(
      bytes,
      options: Jpeg2000DecodeOptions(maxPixels: 4 * 1024 * 1024),
    );
    final imagen = img.Image.fromBytes(
      width: j2k.width,
      height: j2k.height,
      bytes: Uint8List.fromList(j2k.pixels).buffer,
      numChannels: j2k.components,
    );
    return img.encodePng(imagen);
  });
}
