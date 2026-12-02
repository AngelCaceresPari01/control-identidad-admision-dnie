import 'dart:typed_data';

import 'package:dnie_nfc/dnie/foto.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:j2k/j2k.dart';

void main() {
  test('convierte JPEG2000 (tamaño foto DNIe) a PNG', () async {
    const w = 240, h = 320;
    final rgb = Uint8List(w * h * 3);
    for (var i = 0; i < rgb.length; i++) {
      rgb[i] = (i * 7) % 256;
    }
    final jp2 = encodeJpeg2000Pixels(rgb,
        width: w,
        height: h,
        components: 3,
        options: const Jpeg2000EncodeOptions(wrapInJp2: true, lossless: false, rate: 1.0));
    final png = await fotoMostrable(jp2);
    final dec = img.decodePng(png)!;
    expect(dec.width, w);
    expect(dec.height, h);
  });

  test('deja pasar JPEG sin cambios', () async {
    final jpg = img.encodeJpg(img.Image(width: 4, height: 4));
    expect(await fotoMostrable(jpg), same(jpg));
  });
}
