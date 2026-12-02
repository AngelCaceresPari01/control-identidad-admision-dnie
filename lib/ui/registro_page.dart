import 'package:flutter/material.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/session.dart';
import '../dnie/dnie_reader.dart';
import '../dnie/mrz_parser.dart';
import '../dnie/mrz_scanner.dart';
import 'theme.dart';

enum _Step { working, failed, form, exists, done }

/// Registro: inscribe en el padrón a quien no figura, leyendo su DNIe.
/// Escanear MRZ → leer chip (NFC) → ¿ya está en el padrón? → elegir carpeta → registrar.
class RegistroPage extends StatefulWidget {
  const RegistroPage({super.key});

  @override
  State<RegistroPage> createState() => _RegistroPageState();
}

class _RegistroPageState extends State<RegistroPage> {
  _Step _step = _Step.working;
  String _message = 'Preparando…';
  String? _error;
  String _retryLabel = 'Reintentar';
  VoidCallback? _onRetry;
  bool _started = false;

  MrzDatos? _mrz;
  DatosDni? _datos;
  Assigned? _existing; // si ya figuraba en el padrón
  Assigned? _created;
  bool _sending = false;
  String? _formError;

  final _pabellon = TextEditingController();
  final _aula = TextEditingController();
  final _carpeta = TextEditingController();
  final _carrera = TextEditingController();

  AppState get _app => AppScope.of(context);

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    final s = _app.session!;
    _pabellon.text = s.pabellon ?? '';
    _aula.text = s.aula ?? '';
    WidgetsBinding.instance.addPostFrameCallback((_) => _scan());
  }

  @override
  void dispose() {
    _pabellon.dispose();
    _aula.dispose();
    _carpeta.dispose();
    _carrera.dispose();
    super.dispose();
  }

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

  // ───────── Pasos ─────────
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
      _fail(e.message, retryLabel: e.wrongKeys ? 'Escanear de nuevo' : 'Reintentar lectura', retry: e.wrongKeys ? _scan : _readChip);
    }
  }

  Future<void> _checkPadron() async {
    _work('Consultando el padrón…');
    final s = _app.session!;
    try {
      final lk = await _app.api.lookup(s.examId!, _datos!.dni!);
      if (!mounted) return;
      if (lk.encontrado) {
        setState(() {
          _existing = lk.postulante;
          _step = _Step.exists;
        });
        return;
      }
      await _suggestSeat();
      if (mounted) setState(() => _step = _Step.form);
    } on ApiException catch (e) {
      _fail(e.message, retry: _checkPadron);
    }
  }

  /// Propone la siguiente carpeta libre del aula indicada.
  Future<void> _suggestSeat() async {
    final s = _app.session!;
    final pab = _pabellon.text.trim();
    final aula = _aula.text.trim();
    if (pab.isEmpty || aula.isEmpty) return;
    try {
      final c = await _app.api.suggestSeat(s.examId!, pab, aula);
      if (mounted) setState(() => _carpeta.text = c);
    } on ApiException {
      // se deja la carpeta como esté; el servidor valida igual al registrar
    }
  }

  Future<void> _register() async {
    final pab = _pabellon.text.trim();
    final aula = _aula.text.trim();
    final carpeta = _carpeta.text.trim();
    if (pab.isEmpty || aula.isEmpty || carpeta.isEmpty) {
      setState(() => _formError = 'Indica pabellón, aula y carpeta.');
      return;
    }
    final d = _datos!;
    setState(() {
      _sending = true;
      _formError = null;
    });
    try {
      final res = await _app.api.register(
        _app.session!.examId!,
        RegisterRequest(
          dni: d.dni!,
          apellidos: d.apellidos ?? '',
          nombres: d.nombres ?? '',
          pabellon: pab,
          aula: aula,
          carpeta: carpeta,
          carrera: _carrera.text,
        ),
      );
      if (!mounted) return;
      _app.count('REGISTRADO');
      setState(() {
        _created = res.postulante;
        _step = _Step.done;
      });
    } on ApiException catch (e) {
      if (!mounted) return;
      if (e.isDniAlreadyRegistered) {
        setState(() {
          _existing = e.existing;
          _step = _Step.exists;
        });
      } else if (e.isSeatTaken) {
        setState(() => _formError = e.message);
        await _suggestSeat();
      } else if (e.registrationDisabled) {
        _fail(e.message, retryLabel: 'Volver', retry: () => Navigator.of(context).pop());
      } else if (e.isNetwork) {
        setState(() => _formError = '${e.message} Puedes reintentar: no se duplica el registro.');
      } else {
        setState(() => _formError = e.message);
      }
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  // ───────── Pantallas ─────────
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Registro en el padrón')),
      body: SafeArea(
        child: switch (_step) {
          _Step.working => _working(),
          _Step.failed => _failed(),
          _Step.form => _form(),
          _Step.exists => _exists(),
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

  Widget _form() {
    final d = _datos!;
    final name = '${d.apellidos ?? ''}, ${d.nombres ?? ''}';
    return ListView(padding: const EdgeInsets.all(16), children: [
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: Palette.warnSoft, borderRadius: BorderRadius.circular(6), border: const Border(left: BorderSide(color: Palette.warn, width: 6))),
        child: const Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('No figura en el padrón', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: Palette.warn)),
          SizedBox(height: 4),
          Text('Puedes inscribirlo ahora. El registro queda marcado «en sitio» y la comisión lo revisará.', style: TextStyle(color: Palette.ink)),
        ]),
      ),
      const SizedBox(height: 16),
      Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(6)),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          if (d.foto != null)
            ClipRRect(
              borderRadius: BorderRadius.circular(6),
              child: Image.memory(d.foto!, width: 84, height: 112, fit: BoxFit.cover, cacheWidth: 300, errorBuilder: (_, _, _) => const SizedBox(width: 84, height: 112, child: Icon(Icons.person))),
            ),
          if (d.foto != null) const SizedBox(width: 14),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: Palette.ink)),
              Text('DNI ${d.dni}', style: const TextStyle(color: Palette.ink2)),
              const SizedBox(height: 6),
              const Text('Datos leídos del chip', style: TextStyle(fontSize: 12, color: Palette.ink2)),
            ]),
          ),
        ]),
      ),
      const SizedBox(height: 16),
      const Text('¿Dónde se sentará?', style: TextStyle(fontWeight: FontWeight.w700, color: Palette.ink)),
      const SizedBox(height: 8),
      Row(children: [
        Expanded(child: TextField(controller: _pabellon, decoration: const InputDecoration(labelText: 'Pabellón'), onEditingComplete: _suggestSeat)),
        const SizedBox(width: 12),
        Expanded(child: TextField(controller: _aula, decoration: const InputDecoration(labelText: 'Aula'), onEditingComplete: _suggestSeat)),
      ]),
      const SizedBox(height: 12),
      TextField(
        controller: _carpeta,
        decoration: InputDecoration(
          labelText: 'Carpeta',
          helperText: 'Se propone la siguiente carpeta libre del aula',
          suffixIcon: IconButton(tooltip: 'Proponer carpeta libre', icon: const Icon(Icons.autorenew), onPressed: _suggestSeat),
        ),
      ),
      const SizedBox(height: 12),
      TextField(controller: _carrera, decoration: const InputDecoration(labelText: 'Carrera (opcional)')),
      if (_formError != null) ...[
        const SizedBox(height: 12),
        Text(_formError!, style: const TextStyle(color: Palette.flag, fontWeight: FontWeight.w600)),
      ],
      const SizedBox(height: 20),
      FilledButton(
        onPressed: _sending ? null : _register,
        child: _sending ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : const Text('Registrar en el padrón'),
      ),
      const SizedBox(height: 8),
      TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Cancelar sin registrar')),
    ]);
  }

  Widget _exists() {
    final p = _existing;
    return Column(children: [
      Expanded(
        child: Container(
          width: double.infinity,
          color: Palette.cobaltSoft,
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.how_to_reg, size: 88, color: Palette.cobalt),
            const SizedBox(height: 16),
            const Text('Ya figura en el padrón', textAlign: TextAlign.center, style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Palette.cobalt)),
            if (p != null) ...[
              const SizedBox(height: 12),
              Text('${p.apellidos}, ${p.nombres}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Palette.ink)),
              const SizedBox(height: 8),
              Text('Pabellón ${p.pabellon}, aula ${p.aula}, carpeta ${p.carpeta}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Palette.cobalt, height: 1.25)),
            ],
            const SizedBox(height: 12),
            const Text('No hace falta registrarlo. Usa «Asistencia» para verificarlo.', textAlign: TextAlign.center, style: TextStyle(color: Palette.ink2)),
          ]),
        ),
      ),
      _nextButtons(),
    ]);
  }

  Widget _done() {
    final p = _created!;
    return Column(children: [
      Expanded(
        child: Container(
          width: double.infinity,
          color: Palette.cobaltSoft,
          padding: const EdgeInsets.all(28),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
            const Icon(Icons.check_circle, size: 96, color: Palette.cobalt),
            const SizedBox(height: 16),
            const Text('Registrado en el padrón', textAlign: TextAlign.center, style: TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Palette.cobalt)),
            const SizedBox(height: 12),
            Text('${p.apellidos}, ${p.nombres}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: Palette.ink)),
            const SizedBox(height: 8),
            Text('Pabellón ${p.pabellon}, aula ${p.aula}, carpeta ${p.carpeta}', textAlign: TextAlign.center, style: const TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: Palette.cobalt, height: 1.25)),
          ]),
        ),
      ),
      _nextButtons(),
    ]);
  }

  Widget _nextButtons() => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(children: [
          FilledButton(
            onPressed: () => Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => const RegistroPage())),
            child: const Text('Registrar a otro postulante'),
          ),
          const SizedBox(height: 8),
          OutlinedButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Terminar')),
        ]),
      );
}
