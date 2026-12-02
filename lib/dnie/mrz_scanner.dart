import 'dart:io';

import 'package:camera/camera.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:google_mlkit_text_recognition/google_mlkit_text_recognition.dart';

import '../ui/manual_mrz_page.dart';
import 'mrz_parser.dart';

/// Pantalla que lee la MRZ (reverso del DNIe) con la cámara y devuelve
/// [MrzDatos] con `Navigator.pop` en cuanto los dígitos de control cuadran.
class MrzScannerPage extends StatefulWidget {
  const MrzScannerPage({super.key});

  @override
  State<MrzScannerPage> createState() => _MrzScannerPageState();
}

class _MrzScannerPageState extends State<MrzScannerPage> {
  CameraController? _camara;
  final _ocr = TextRecognizer(script: TextRecognitionScript.latin);
  bool _procesando = false;
  bool _terminado = false;
  String? _error;
  String _ultimoTexto = '';

  @override
  void initState() {
    super.initState();
    _iniciar();
  }

  Future<void> _iniciar() async {
    try {
      final camaras = await availableCameras();
      final trasera = camaras.firstWhere(
        (c) => c.lensDirection == CameraLensDirection.back,
        orElse: () => camaras.first,
      );
      final ctrl = CameraController(
        trasera,
        ResolutionPreset.high,
        enableAudio: false,
        imageFormatGroup:
            Platform.isAndroid ? ImageFormatGroup.nv21 : ImageFormatGroup.bgra8888,
      );
      await ctrl.initialize(); // pide el permiso de cámara
      await ctrl.setFocusMode(FocusMode.auto);
      if (!mounted) return;
      setState(() => _camara = ctrl);
      await ctrl.startImageStream((img) => _procesar(img, trasera));
    } on CameraException catch (e) {
      setState(() => _error = e.code == 'CameraAccessDenied'
          ? 'Permiso de cámara denegado. Actívalo en Ajustes.'
          : 'Error de cámara: ${e.description}');
    }
  }

  Future<void> _procesar(CameraImage img, CameraDescription cam) async {
    if (_procesando || _terminado) return;
    _procesando = true;
    try {
      final input = _aInputImage(img, cam);
      if (input == null) return;
      final texto = await _ocr.processImage(input);
      final mrz = parsearMrz(texto.text);
      if (mrz != null && !_terminado) {
        _terminado = true;
        await _camara?.stopImageStream();
        if (mounted) Navigator.of(context).pop(mrz);
        return;
      }
      if (kDebugMode && mounted) {
        setState(() => _ultimoTexto = texto.text
            .split('\n')
            .where((l) => l.contains('<'))
            .join('\n'));
      }
    } catch (e) {
      debugPrint('OCR error: $e');
    } finally {
      _procesando = false;
    }
  }

  InputImage? _aInputImage(CameraImage img, CameraDescription cam) {
    final rotacion = InputImageRotationValue.fromRawValue(cam.sensorOrientation);
    final formato = InputImageFormatValue.fromRawValue(img.format.raw as int);
    if (rotacion == null || formato == null || img.planes.length != 1) {
      return null; // se espera NV21 (Android) / BGRA8888 (iOS): un solo plano
    }
    final plano = img.planes.first;
    return InputImage.fromBytes(
      bytes: plano.bytes,
      metadata: InputImageMetadata(
        size: Size(img.width.toDouble(), img.height.toDouble()),
        rotation: rotacion,
        format: formato,
        bytesPerRow: plano.bytesPerRow,
      ),
    );
  }

  /// Alternativa cuando la cámara no logra leer: el controlador escribe los datos.
  Future<void> _escribirDatos() async {
    final datos = await Navigator.of(context).push<MrzDatos>(MaterialPageRoute(builder: (_) => const ManualMrzPage()));
    if (datos == null || !mounted || _terminado) return;
    _terminado = true;
    try {
      await _camara?.stopImageStream();
    } catch (_) {}
    if (mounted) Navigator.of(context).pop(datos);
  }

  @override
  void dispose() {
    _camara?.dispose();
    _ocr.close();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cam = _camara;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(
        title: const Text('Escanear reverso del DNIe'),
        actions: [TextButton(onPressed: _escribirDatos, child: const Text('Escribir datos'))],
      ),
      body: _error != null
          ? Center(
              child: Padding(
              padding: const EdgeInsets.all(24),
              child: Text(_error!,
                  style: const TextStyle(color: Colors.white),
                  textAlign: TextAlign.center),
            ))
          : cam == null || !cam.value.isInitialized
              ? const Center(child: CircularProgressIndicator())
              : Stack(fit: StackFit.expand, children: [
                  Center(child: CameraPreview(cam)),
                  // Guía: rectángulo donde debe caer la MRZ.
                  Align(
                    alignment: const Alignment(0, 0.25),
                    child: FractionallySizedBox(
                      widthFactor: 0.92,
                      child: AspectRatio(
                        aspectRatio: 3.2,
                        child: DecoratedBox(
                          decoration: BoxDecoration(
                            border: Border.all(color: Colors.greenAccent, width: 3),
                            borderRadius: BorderRadius.circular(8),
                          ),
                        ),
                      ),
                    ),
                  ),
                  Positioned(
                    left: 16,
                    right: 16,
                    bottom: 24,
                    child: Column(children: [
                      const Text(
                        'Encuadra las 3 líneas con «<<<» del reverso.\n'
                        'Buena luz, sin reflejos y el DNIe plano.',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: Colors.white, fontSize: 15),
                      ),
                      if (_ultimoTexto.isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Text(_ultimoTexto,
                            textAlign: TextAlign.center,
                            style: const TextStyle(
                                color: Colors.white54,
                                fontFamily: 'monospace',
                                fontSize: 11)),
                      ],
                    ]),
                  ),
                ]),
    );
  }
}
