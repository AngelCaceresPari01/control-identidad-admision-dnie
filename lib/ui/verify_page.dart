import 'dart:math';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_nfc_kit/flutter_nfc_kit.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../dnie/dnie_reader.dart';
import '../dnie/mrz_parser.dart';
import '../dnie/mrz_scanner.dart';
import '../dnie/name_match.dart';
import '../face/decision_logic.dart';
import '../face/face_service.dart';
import 'face_capture_page.dart';
import 'theme.dart';

enum _Step { working, failed, deciding, done }

enum _Tone { ok, warn, bad }

String _newClientId() {
  final r = Random.secure();
  return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
}

/// Verificación de un postulante, de punta a punta:
/// escanear MRZ → leer chip (NFC) → consultar padrón → foto → comparar rostros → decidir → registrar.
class VerifyPage extends StatefulWidget {
  const VerifyPage({super.key});

  @override
  State<VerifyPage> createState() => _VerifyPageState();
}

class _VerifyPageState extends State<VerifyPage> {
  /// Identifica esta verificación: si hay que reintentar el envío, el servidor no duplica el ingreso.
  final _clientId = _newClientId();

  _Step _step = _Step.working;
  String _message = 'Preparando…';
  String? _error;
  String _retryLabel = 'Reintentar';
  VoidCallback? _onRetry;
  bool _started = false;

  MrzDatos? _mrz;
  DatosDni? _datos;
  LookupResult? _lookup;
  bool? _nameMatch;
  Uint8List? _live;
  FaceCompareResult? _face;
  CheckinRequest? _pending;
  CheckinResult? _result;

  AppState get _app => AppScope.of(context);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    WidgetsBinding.instance.addPostFrameCallback((_) => _scan());
  }

  @override
  void dispose() {
    // Si se sale mientras espera la tarjeta, se libera el lector NFC.
    FlutterNfcKit.finish().catchError((Object _) {});
    super.dispose();
  }

  // ───────── Pasos del flujo ─────────
  void _work(String msg) {
    if (!mounted) return;
    setState(() {
      _step = _Step.working;
      _message = msg;
      _error = null;
    });
  }

  void _fail(String message, {required VoidCallback retry, String retryLabel = 'Reintentar'}) {
    if (!mounted) return;
    setState(() {
      _step = _Step.failed;
      _error = message;
      _retryLabel = retryLabel;
      _onRetry = retry;
    });
  }

  Future<void> _scan() async {
    final mrz = await Navigator.of(context).push<MrzDatos>(MaterialPageRoute(builder: (_) => const MrzScannerPage()));
    if (!mounted) return;
    if (mrz == null) {
      Navigator.of(context).pop();
      return;
    }
    _mrz = mrz;
    await _readChip();
  }

  Future<void> _readChip() async {
    _work('Acerca el DNIe al centro de la parte trasera del teléfono y no lo muevas.');
    try {
      final d = await DnieReader().read(_mrz!, onStatus: (m) {
        if (mounted) setState(() => _message = m);
      });
      if (!mounted) return;
      _datos = d;
      if (d.dni == null) {
        _fail('No se pudo obtener el número de DNI del chip.', retry: _readChip);
        return;
      }
      await _checkPadron();
    } on DnieReadException catch (e) {
      _fail(
        e.message,
        retryLabel: e.wrongKeys ? 'Escanear de nuevo' : 'Reintentar lectura',
        retry: e.wrongKeys ? _scan : _readChip,
      );
    }
  }

  Future<void> _checkPadron() async {
    _work('Consultando el padrón…');
    final s = _app.session!;
    try {
      final lk = await _app.api.lookup(s.examId!, _datos!.dni!);
      if (!mounted) return;
      _lookup = lk;
      final p = lk.postulante;
      _nameMatch = p == null
          ? null
          : namesMatch(chipApellidos: _datos!.apellidos, chipNombres: _datos!.nombres, padronApellidos: p.apellidos, padronNombres: p.nombres);
      if (!lk.encontrado) {
        setState(() => _step = _Step.deciding); // sin padrón no hay nada que comparar
        return;
      }
      await _captureFace();
    } on ApiException catch (e) {
      _fail(e.message, retry: _checkPadron);
    }
  }

  Future<void> _captureFace() async {
    final bytes = await Navigator.of(context).push<Uint8List>(MaterialPageRoute(builder: (_) => const FaceCapturePage()));
    if (!mounted) return;
    _live = bytes;
    await _compareFaces();
  }

  Future<void> _compareFaces() async {
    final chip = _datos?.foto;
    final live = _live;
    if (chip == null) {
      _face = const FaceCompareResult.issue(FaceIssue.noFaceInChip);
    } else if (live == null) {
      _face = null; // el controlador omitió la foto
    } else {
      _work('Comparando rostros…');
      _face = await FaceService.instance.compare(chipPhoto: chip, livePhoto: live);
    }
    if (mounted) setState(() => _step = _Step.deciding);
  }

  Future<String?> _askNote(String title) {
    final ctrl = TextEditingController();
    return showDialog<String>(
      context: context,
      builder: (c) => StatefulBuilder(
        builder: (c, setD) => AlertDialog(
          title: Text(title),
          content: TextField(
            controller: ctrl,
            autofocus: true,
            maxLines: 3,
            maxLength: 500,
            onChanged: (_) => setD(() {}),
            decoration: const InputDecoration(hintText: 'Escribe qué observaste y por qué decides así'),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(c), child: const Text('Cancelar')),
            TextButton(onPressed: ctrl.text.trim().length >= 3 ? () => Navigator.pop(c, ctrl.text.trim()) : null, child: const Text('Registrar')),
          ],
        ),
      ),
    );
  }

  Future<void> _decide(Decision d, DecisionPlan plan) async {
    String? note;
    final needsNote = d == Decision.deny ? plan.denyNeedsNote : (d == Decision.admit && plan.admitNeedsNote);
    if (needsNote) {
      note = await _askNote(d == Decision.deny ? 'Motivo de la denegación' : 'Motivo para admitirlo pese a la alerta');
      if (note == null) return;
    }
    final s = _app.session!;
    _pending = CheckinRequest(
      clientId: _clientId,
      dni: _datos!.dni!,
      scannedPabellon: s.pabellon!,
      scannedAula: s.aula!,
      decision: d,
      faceScore: _face?.score,
      chipVerified: true,
      docExpiry: _datos!.fechaVencimiento,
      nameMatch: _nameMatch,
      note: note,
    );
    await _send();
  }

  Future<void> _send() async {
    _work('Registrando…');
    try {
      final res = await _app.api.checkin(_app.session!.examId!, _pending!);
      if (!mounted) return;
      _app.count(res.status);
      setState(() {
        _result = res;
        _step = _Step.done;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.needsNote) {
        final note = await _askNote('El servidor pide una nota para este caso');
        if (note != null) {
          _pending = _pending!.withNote(note);
          return _send();
        }
        setState(() => _step = _Step.deciding);
      } else if (e.isNetwork) {
        _fail('${e.message}\n\nNo se perdió nada: al reintentar no se duplica el registro.', retryLabel: 'Reintentar envío', retry: _send);
      } else if (e.isUnauthorized) {
        _fail('Tu código de acceso fue desactivado. Pide uno nuevo a la comisión.', retryLabel: 'Cerrar sesión', retry: () async {
          await _app.signOut();
          if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
        });
      } else {
        _fail(e.message, retryLabel: 'Volver', retry: () => setState(() => _step = _Step.deciding));
      }
    }
  }

  // ───────── Pantallas ─────────
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Verificar postulante')),
      body: SafeArea(
        child: switch (_step) {
          _Step.working => _working(),
          _Step.failed => _failed(),
          _Step.deciding => _deciding(),
          _Step.done => _done(),
        },
      ),
    );
  }

  Widget _working() => Center(
        child: Padding(
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.nfc, size: 72, color: Palette.cobalt),
            const SizedBox(height: 20),
            const CircularProgressIndicator(),
            const SizedBox(height: 24),
            Text(_message, textAlign: TextAlign.center, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w600, color: Palette.ink)),
            const SizedBox(height: 24),
            TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar')),
          ]),
        ),
      );

  Widget _failed() => Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.stretch, children: [
            const Icon(Icons.error_outline, size: 64, color: Palette.flag),
            const SizedBox(height: 16),
            Text(_error ?? 'Ocurrió un error', textAlign: TextAlign.center, style: const TextStyle(fontSize: 17, color: Palette.ink)),
            const SizedBox(height: 24),
            FilledButton(onPressed: _onRetry, child: Text(_retryLabel)),
            const SizedBox(height: 8),
            TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar')),
          ]),
        ),
      );

  // ───────── Decisión ─────────
  Widget _deciding() {
    final s = _app.session!;
    final lk = _lookup!;
    final p = lk.postulante;
    final d = _datos!;
    final verdict = classifyFace(_face?.score, s.thresholds);
    final plan = planDecision(lookup: lk, pabellon: s.pabellon!, aula: s.aula!, verdict: verdict);

    final (tone, title, subtitle) = _headline(plan, verdict, p, d);
    final notices = _notices(lk, plan, d);

    Widget action(Decision dec, String label, {required bool primary, Color? color}) {
      void onTap() => _decide(dec, plan);
      return Padding(
        padding: const EdgeInsets.only(top: 10),
        child: primary
            ? FilledButton(style: FilledButton.styleFrom(backgroundColor: color ?? Palette.cobalt), onPressed: onTap, child: Text(label))
            : OutlinedButton(style: OutlinedButton.styleFrom(foregroundColor: color ?? Palette.ink, side: BorderSide(color: color ?? Palette.ink2)), onPressed: onTap, child: Text(label)),
      );
    }

    final buttons = <Widget>[
      if (plan.canAdmit)
        action(
          Decision.admit,
          plan.admitNeedsNote ? 'Admitir de todas formas (queda observado)' : 'Admitir. Carpeta ${p!.carpeta}',
          primary: plan.recommended == Decision.admit,
        ),
      if (plan.canRedirect) action(Decision.redirect, 'Registrar redirección', primary: plan.recommended == Decision.redirect),
      if (plan.canDeny) action(Decision.deny, 'Denegar ingreso', primary: plan.recommended == Decision.deny, color: Palette.flag),
    ];

    return ListView(padding: const EdgeInsets.all(16), children: [
      _Banner(tone: tone, title: title, subtitle: subtitle),
      const SizedBox(height: 16),
      if (!plan.notFound) _facePanel(s.thresholds, verdict),
      _personCard(d, p, plan),
      for (final n in notices) _Notice(text: n.$2, tone: n.$1),
      const SizedBox(height: 8),
      ...buttons,
      const SizedBox(height: 12),
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar sin registrar')),
    ]);
  }

  (_Tone, String, String?) _headline(DecisionPlan plan, FaceVerdict verdict, Assigned? p, DatosDni d) {
    if (plan.notFound) return (_Tone.bad, 'El DNI no figura en el padrón', 'DNI ${d.dni}. No tiene aula ni carpeta asignada en este examen.');
    if (plan.wrongRoom) {
      if (verdict == FaceVerdict.mismatch) return (_Tone.bad, 'El rostro NO coincide y está en otra aula', 'No lo redirijas: deniega el ingreso y avisa a la comisión.');
      return (_Tone.warn, 'Está en el aula equivocada', 'Debe ir a Pabellón ${p!.pabellon}, aula ${p.aula}, carpeta ${p.carpeta}.');
    }
    return switch (verdict) {
      FaceVerdict.match => (_Tone.ok, 'Identidad verificada', 'El rostro coincide con la foto del chip.'),
      FaceVerdict.doubtful => (_Tone.warn, 'Rostro dudoso', 'Compara las dos fotos con atención antes de decidir.'),
      FaceVerdict.mismatch => (_Tone.bad, 'El rostro NO coincide con el chip', 'Posible suplantación. Verifica con la comisión.'),
      FaceVerdict.unavailable => (_Tone.warn, 'No se pudo comparar el rostro', _face?.issue?.message ?? 'No se tomó la foto del postulante.'),
    };
  }

  List<(_Tone, String)> _notices(LookupResult lk, DecisionPlan plan, DatosDni d) {
    final out = <(_Tone, String)>[];
    final prev = lk.ingresoEn;
    if (lk.yaIngreso && prev != null) {
      final h = '${prev.hora.hour.toString().padLeft(2, '0')}:${prev.hora.minute.toString().padLeft(2, '0')}';
      out.add((plan.admitNeedsNote && !plan.wrongRoom ? _Tone.bad : _Tone.warn, 'Ya había ingresado a las $h en Pabellón ${prev.pabellon}, aula ${prev.aula}.'));
    }
    if (_nameMatch == false) out.add((_Tone.warn, 'Los nombres del chip no coinciden con los del padrón.'));
    final venc = d.fechaVencimiento;
    if (venc != null && venc.isBefore(DateTime.now().subtract(const Duration(days: 1)))) out.add((_Tone.warn, 'El DNI está vencido (venció el ${venc.day}/${venc.month}/${venc.year}).'));
    return out;
  }

  Widget _facePanel(Thresholds t, FaceVerdict verdict) {
    final score = _face?.score;
    Widget photo(Uint8List? bytes, String caption) => Expanded(
          child: Column(children: [
            AspectRatio(
              aspectRatio: 3 / 4,
              child: Container(
                decoration: BoxDecoration(color: Colors.white, border: Border.all(color: Palette.rule), borderRadius: BorderRadius.circular(6)),
                clipBehavior: Clip.antiAlias,
                child: bytes == null
                    ? const Center(child: Icon(Icons.no_photography_outlined, color: Palette.ink2, size: 36))
                    : Image.memory(bytes, fit: BoxFit.cover, cacheWidth: 500, gaplessPlayback: true, errorBuilder: (_, _, _) => const Center(child: Icon(Icons.broken_image_outlined))),
              ),
            ),
            const SizedBox(height: 4),
            Text(caption, style: const TextStyle(fontSize: 12, color: Palette.ink2)),
          ]),
        );

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
      child: Column(children: [
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [photo(_datos?.foto, 'Foto del chip'), const SizedBox(width: 12), photo(_live, 'Foto en vivo')]),
        const SizedBox(height: 10),
        if (score != null)
          Text('Similitud ${score.toStringAsFixed(2)}  (coincide desde ${t.match.toStringAsFixed(2)})', style: const TextStyle(fontWeight: FontWeight.w700, color: Palette.ink))
        else
          Text(_face?.issue?.message ?? 'Sin comparación facial', textAlign: TextAlign.center, style: const TextStyle(color: Palette.ink2)),
        TextButton.icon(onPressed: _captureFace, icon: const Icon(Icons.photo_camera_outlined), label: Text(_live == null ? 'Tomar foto' : 'Repetir foto')),
      ]),
    );
  }

  Widget _personCard(DatosDni d, Assigned? p, DecisionPlan plan) {
    final name = '${d.apellidos ?? ''}, ${d.nombres ?? ''}'.replaceAll(RegExp(r'^, |, $'), '');
    return Container(
      margin: const EdgeInsets.only(bottom: 4),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(name, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Palette.ink)),
        Text('DNI ${d.dni}', style: const TextStyle(color: Palette.ink2)),
        if (p?.carrera != null) Text(p!.carrera!, style: const TextStyle(color: Palette.ink2)),
        if (p != null) ...[
          const Divider(height: 24),
          Text(plan.wrongRoom ? 'Le corresponde' : 'Ubicación asignada', style: const TextStyle(fontSize: 12, color: Palette.ink2)),
          Text('Pabellón ${p.pabellon}, aula ${p.aula}, carpeta ${p.carpeta}', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: Palette.ink)),
        ],
      ]),
    );
  }

  // ───────── Resultado ─────────
  Widget _done() {
    final r = _result!;
    final p = r.postulante;
    final (tone, title, detail) = switch (r.status) {
      'ADMITIDO' => (_Tone.ok, 'Puede ingresar', p == null ? null : 'Carpeta ${p.carpeta}'),
      'OBSERVADO' => (_Tone.bad, 'Ingreso observado', 'Quedó registrado para revisión de la comisión.${p == null ? '' : '\nCarpeta ${p.carpeta}'}'),
      'REDIRIGIDO' => (_Tone.warn, 'Debe ir a otra aula', p == null ? null : 'Pabellón ${p.pabellon}, aula ${p.aula}, carpeta ${p.carpeta}'),
      _ => (_Tone.bad, 'Ingreso denegado', r.flags.where((f) => f.severity == 'critical').map((f) => f.message).join('\n')),
    };
    final (bg, fg) = _colors(tone);
    return Column(children: [
      Expanded(
        child: Container(
          width: double.infinity,
          color: bg,
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(tone == _Tone.ok ? Icons.check_circle : tone == _Tone.warn ? Icons.alt_route : Icons.block, size: 96, color: fg),
            const SizedBox(height: 16),
            Text(title, textAlign: TextAlign.center, style: TextStyle(fontSize: 32, fontWeight: FontWeight.w800, color: fg)),
            if (detail != null && detail.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(detail, textAlign: TextAlign.center, style: TextStyle(fontSize: 24, fontWeight: FontWeight.w700, color: fg, height: 1.25)),
            ],
            if (r.repetida) const Padding(padding: EdgeInsets.only(top: 12), child: Text('Este registro ya estaba guardado.', style: TextStyle(color: Palette.ink2))),
          ]),
        ),
      ),
      Padding(
        padding: const EdgeInsets.all(16),
        child: Column(children: [
          FilledButton(
            onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const VerifyPage())),
            child: const Text('Siguiente postulante'),
          ),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Terminar')),
        ]),
      ),
    ]);
  }
}

(Color, Color) _colors(_Tone t) => switch (t) {
      _Tone.ok => (Palette.cobaltSoft, Palette.cobalt),
      _Tone.warn => (Palette.warnSoft, Palette.warn),
      _Tone.bad => (Palette.flagSoft, Palette.flag),
    };

class _Banner extends StatelessWidget {
  const _Banner({required this.tone, required this.title, this.subtitle});
  final _Tone tone;
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = _colors(tone);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6), border: Border(left: BorderSide(color: fg, width: 6))),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: fg)),
        if (subtitle != null) Padding(padding: const EdgeInsets.only(top: 4), child: Text(subtitle!, style: const TextStyle(color: Palette.ink, fontSize: 15))),
      ]),
    );
  }
}

class _Notice extends StatelessWidget {
  const _Notice({required this.text, required this.tone});
  final String text;
  final _Tone tone;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = _colors(tone);
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(6)),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Icon(Icons.warning_amber_rounded, color: fg, size: 20),
        const SizedBox(width: 8),
        Expanded(child: Text(text, style: TextStyle(color: fg, fontWeight: FontWeight.w600))),
      ]),
    );
  }
}
