import 'dart:io';
import 'dart:typed_data';

import 'package:camera/camera.dart';
import 'package:flutter/material.dart';

import 'theme.dart';

/// Toma una foto del postulante y la devuelve como bytes JPEG (`Navigator.pop`).
/// La imagen vive solo en memoria: el archivo temporal de la cámara se borra al instante.
class FaceCapturePage extends StatefulWidget {
  const FaceCapturePage({super.key});

  @override
  State<FaceCapturePage> createState() => _FaceCapturePageState();
}

class _FaceCapturePageState extends State<FaceCapturePage> {
  List<CameraDescription> _cams = [];
  CameraController? _ctrl;
  int _index = 0;
  bool _taking = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _init();
  }

  Future<void> _init() async {
    try {
      _cams = await availableCameras();
      final back = _cams.indexWhere((c) => c.lensDirection == CameraLensDirection.back);
      _index = back >= 0 ? back : 0;
      await _start();
    } on CameraException catch (e) {
      setState(() => _error = e.code == 'CameraAccessDenied' ? 'Permiso de cámara denegado. Actívalo en Ajustes.' : 'Error de cámara: ${e.description}');
    }
  }

  Future<void> _start() async {
    final old = _ctrl;
    setState(() => _ctrl = null);
    await old?.dispose();
    final ctrl = CameraController(_cams[_index], ResolutionPreset.high, enableAudio: false, imageFormatGroup: ImageFormatGroup.jpeg);
    await ctrl.initialize();
    if (!mounted) {
      await ctrl.dispose();
      return;
    }
    setState(() => _ctrl = ctrl);
  }

  Future<void> _switch() async {
    if (_cams.length < 2) return;
    _index = (_index + 1) % _cams.length;
    await _start();
  }

  Future<void> _shoot() async {
    final c = _ctrl;
    if (c == null || _taking) return;
    setState(() => _taking = true);
    try {
      final file = await c.takePicture();
      final Uint8List bytes = await file.readAsBytes();
      try {
        await File(file.path).delete();
      } catch (_) {}
      if (mounted) Navigator.of(context).pop(bytes);
    } on CameraException catch (e) {
      if (mounted) {
        setState(() => _taking = false);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('No se pudo tomar la foto: ${e.description}')));
      }
    }
  }

  @override
  void dispose() {
    _ctrl?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final c = _ctrl;
    return Scaffold(
      backgroundColor: Colors.black,
      appBar: AppBar(title: const Text('Foto del postulante')),
      body: _error != null
          ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_error!, style: const TextStyle(color: Colors.white), textAlign: TextAlign.center)))
          : c == null || !c.value.isInitialized
              ? const Center(child: CircularProgressIndicator())
              : Stack(fit: StackFit.expand, children: [
                  Center(child: CameraPreview(c)),
                  const IgnorePointer(child: CustomPaint(painter: _OvalGuide())),
                  Positioned(
                    left: 16,
                    right: 16,
                    top: 12,
                    child: Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                      decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(6)),
                      child: const Text('Rostro de frente, centrado en el óvalo, sin gorra ni lentes oscuros y con buena luz.', textAlign: TextAlign.center, style: TextStyle(color: Colors.white)),
                    ),
                  ),
                  Positioned(
                    left: 0,
                    right: 0,
                    bottom: 24,
                    child: Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                      IconButton(
                        iconSize: 30,
                        color: Colors.white,
                        tooltip: 'Cambiar de cámara',
                        onPressed: _cams.length > 1 ? _switch : null,
                        icon: const Icon(Icons.cameraswitch),
                      ),
                      GestureDetector(
                        onTap: _shoot,
                        child: Container(
                          width: 76,
                          height: 76,
                          decoration: BoxDecoration(shape: BoxShape.circle, color: _taking ? Colors.grey : Colors.white, border: Border.all(color: Palette.cobalt, width: 5)),
                        ),
                      ),
                      TextButton(
                        onPressed: () => Navigator.of(context).pop(null),
                        child: const Text('Omitir', style: TextStyle(color: Colors.white)),
                      ),
                    ]),
                  ),
                ]),
    );
  }
}

class _OvalGuide extends CustomPainter {
  const _OvalGuide();

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Rect.fromCenter(center: Offset(size.width / 2, size.height * 0.45), width: size.width * 0.66, height: size.height * 0.48);
    canvas.drawOval(
      rect,
      Paint()
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..color = Colors.white70,
    );
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}
