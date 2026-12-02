import 'dart:isolate';
import 'dart:math' as math;

import 'package:face_detection_tflite/face_detection_tflite.dart' as fdt;
import 'package:flutter/foundation.dart';
import 'package:image/image.dart' as img;

/// Motivos por los que no se pudo comparar los rostros.
enum FaceIssue {
  noFaceInChip('No se encontró un rostro en la foto del chip.'),
  noFaceLive('No se detectó un rostro en la foto. Enfoca la cara de frente y con buena luz.'),
  severalFaces('Hay varias personas en la foto. Encuadra solo al postulante.'),
  faceTooSmall('El rostro se ve muy pequeño. Acércate más al postulante.'),
  failed('No se pudo procesar la imagen.');

  const FaceIssue(this.message);
  final String message;
}

class FaceCompareResult {
  const FaceCompareResult.ok(this.score) : issue = null;
  const FaceCompareResult.issue(this.issue) : score = null;

  /// Similitud coseno entre -1 y 1 (más alto = más parecido).
  final double? score;
  final FaceIssue? issue;
}

/// Compara el rostro de la foto del chip con el de la foto en vivo, todo dentro del celular.
///
/// Usa MobileFaceNet (embeddings de 192 dimensiones) del paquete `face_detection_tflite`,
/// con los modelos incluidos en el propio paquete. Ninguna imagen sale del teléfono.
class FaceService {
  FaceService._();
  static final instance = FaceService._();

  fdt.FaceDetector? _detector;
  Future<fdt.FaceDetector>? _starting;

  /// Un rostro más pequeño que esta fracción del ancho de la foto da embeddings poco fiables.
  static const minFaceWidthRatio = 0.12;

  /// El rostro principal debe ser claramente mayor que el siguiente para no confundir personas.
  static const dominanceRatio = 1.6;

  /// Carga los modelos con antelación para que la primera comparación no se demore.
  Future<void> warmUp() async {
    try {
      await _ensure();
    } catch (e) {
      debugPrint('FaceService.warmUp: $e');
    }
  }

  Future<fdt.FaceDetector> _ensure() {
    final ready = _detector;
    if (ready != null) return Future.value(ready);
    return _starting ??= fdt.FaceDetector.create(model: fdt.FaceDetectionModel.backCamera).then((d) {
      _detector = d;
      return d;
    }).catchError((Object e) {
      _starting = null; // permite reintentar
      throw e;
    });
  }

  Future<void> dispose() async {
    final d = _detector;
    _detector = null;
    _starting = null;
    await d?.dispose();
  }

  Future<FaceCompareResult> compare({required Uint8List chipPhoto, required Uint8List livePhoto}) async {
    try {
      final detector = await _ensure();
      final chip = await _normalizeAsync(chipPhoto, 800);
      final live = await _normalizeAsync(livePhoto, 1280);

      final chipFaces = await detector.detectFacesFromBytes(chip.bytes, mode: fdt.FaceDetectionMode.full);
      if (chipFaces.isEmpty) return const FaceCompareResult.issue(FaceIssue.noFaceInChip);
      final liveFaces = await detector.detectFacesFromBytes(live.bytes, mode: fdt.FaceDetectionMode.full);
      if (liveFaces.isEmpty) return const FaceCompareResult.issue(FaceIssue.noFaceLive);

      double area(fdt.Face f) => f.boundingBox.width * f.boundingBox.height;
      final byArea = [...liveFaces]..sort((a, b) => area(b).compareTo(area(a)));
      final main = byArea.first;
      if (byArea.length > 1 && area(main) < area(byArea[1]) * dominanceRatio) {
        return const FaceCompareResult.issue(FaceIssue.severalFaces);
      }
      if (main.boundingBox.width / live.width < minFaceWidthRatio) {
        return const FaceCompareResult.issue(FaceIssue.faceTooSmall);
      }
      final chipFace = ([...chipFaces]..sort((a, b) => area(b).compareTo(area(a)))).first;

      final a = await detector.getFaceEmbedding(chipFace, chip.bytes);
      final b = await detector.getFaceEmbedding(main, live.bytes);
      final score = fdt.FaceDetector.compareFaces(a, b);
      return FaceCompareResult.ok(score.clamp(-1.0, 1.0).toDouble());
    } catch (e, st) {
      debugPrint('FaceService.compare falló: $e\n$st');
      return const FaceCompareResult.issue(FaceIssue.failed);
    }
  }
}

class _Normalized {
  _Normalized(this.bytes, this.width, this.height);
  final Uint8List bytes;
  final int width;
  final int height;
}

// Función de nivel superior: el closure no puede capturar el estado del servicio al enviarse al isolate.
Future<_Normalized> _normalizeAsync(Uint8List input, int maxSide) => Isolate.run(() => _normalize(input, maxSide));

/// Aplica la orientación EXIF, limita el tamaño y recodifica como JPEG limpio.
_Normalized _normalize(Uint8List input, int maxSide) {
  final decoded = img.decodeImage(input);
  if (decoded == null) throw const FormatException('Imagen no válida');
  var im = img.bakeOrientation(decoded);
  final longest = math.max(im.width, im.height);
  if (longest > maxSide) {
    im = im.width >= im.height ? img.copyResize(im, width: maxSide) : img.copyResize(im, height: maxSide);
  }
  return _Normalized(Uint8List.fromList(img.encodeJpg(im, quality: 92)), im.width, im.height);
}
