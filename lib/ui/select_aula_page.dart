import 'package:flutter/material.dart';

import '../core/api_client.dart';
import '../core/models.dart';
import '../core/session.dart';
import 'theme.dart';

/// El controlador indica en qué examen, pabellón y aula está. Todo lo que verifique se
/// compara contra esa aula: quien llegue a otra será redirigido a la suya.
class SelectAulaPage extends StatefulWidget {
  const SelectAulaPage({super.key, this.embedded = false});

  /// `true` cuando se abre desde el inicio para cambiar de aula (se cierra al guardar).
  final bool embedded;

  @override
  State<SelectAulaPage> createState() => _SelectAulaPageState();
}

class _SelectAulaPageState extends State<SelectAulaPage> {
  List<ExamInfo> _exams = [];
  List<AulaInfo> _aulas = [];
  ExamInfo? _exam;
  String? _pabellon;
  String? _aula;
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadExams());
  }

  Future<void> _loadExams() async {
    final app = AppScope.of(context);
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final exams = await app.api.exams();
      final saved = app.session?.examId;
      setState(() {
        _exams = exams;
        _exam = exams.where((e) => e.id == saved).firstOrNull ?? exams.firstOrNull;
      });
      if (_exam != null) await _loadAulas(keep: true);
    } on ApiException catch (e) {
      setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _loadAulas({bool keep = false}) async {
    final app = AppScope.of(context);
    final aulas = await app.api.aulas(_exam!.id);
    final s = app.session;
    setState(() {
      _aulas = aulas;
      _pabellon = keep && aulas.any((a) => a.pabellon == s?.pabellon) ? s!.pabellon : aulas.firstOrNull?.pabellon;
      _aula = keep && aulas.any((a) => a.pabellon == _pabellon && a.aula == s?.aula) ? s!.aula : null;
    });
  }

  Future<void> _save() async {
    final app = AppScope.of(context);
    final nav = Navigator.of(context);
    await app.update(app.session!.copyWith(examId: _exam!.id, examName: _exam!.name, pabellon: _pabellon, aula: _aula));
    if (widget.embedded && mounted) nav.pop();
  }

  @override
  Widget build(BuildContext context) {
    final pabellones = _aulas.map((a) => a.pabellon).toSet().toList();
    final aulas = _aulas.where((a) => a.pabellon == _pabellon).toList();
    return Scaffold(
      appBar: AppBar(
        title: const Text('¿En qué aula estás?'),
        actions: [
          if (!widget.embedded)
            TextButton(onPressed: () => AppScope.of(context).signOut(), child: const Text('Salir')),
        ],
      ),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : _error != null
                ? Padding(
                    padding: const EdgeInsets.all(20),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(_error!, textAlign: TextAlign.center, style: const TextStyle(color: Palette.flag, fontWeight: FontWeight.w600)),
                        const SizedBox(height: 16),
                        FilledButton(onPressed: _loadExams, child: const Text('Reintentar')),
                      ],
                    ),
                  )
                : _exams.isEmpty
                    ? const Padding(
                        padding: EdgeInsets.all(20),
                        child: Center(child: Text('La comisión todavía no creó ningún examen. Vuelve a intentarlo cuando cargue el padrón.', textAlign: TextAlign.center)),
                      )
                    : ListView(
                        padding: const EdgeInsets.all(20),
                        children: [
                          DropdownButtonFormField<ExamInfo>(
                            initialValue: _exam,
                            isExpanded: true,
                            decoration: const InputDecoration(labelText: 'Examen'),
                            items: [for (final e in _exams) DropdownMenuItem(value: e, child: Text(e.name, overflow: TextOverflow.ellipsis))],
                            onChanged: (e) async {
                              setState(() => _exam = e);
                              await _loadAulas();
                            },
                          ),
                          const SizedBox(height: 16),
                          DropdownButtonFormField<String>(
                            key: ValueKey('pab-${_exam?.id}-$_pabellon'),
                            initialValue: _pabellon,
                            decoration: const InputDecoration(labelText: 'Pabellón'),
                            items: [for (final p in pabellones) DropdownMenuItem(value: p, child: Text('Pabellón $p'))],
                            onChanged: (p) => setState(() {
                              _pabellon = p;
                              _aula = null;
                            }),
                          ),
                          const SizedBox(height: 16),
                          DropdownButtonFormField<String>(
                            key: ValueKey('aula-$_pabellon-$_aula'),
                            initialValue: _aula,
                            decoration: const InputDecoration(labelText: 'Aula'),
                            items: [for (final a in aulas) DropdownMenuItem(value: a.aula, child: Text('Aula ${a.aula}  (${a.total} postulantes)'))],
                            onChanged: (a) => setState(() => _aula = a),
                          ),
                          const SizedBox(height: 28),
                          FilledButton(onPressed: _exam != null && _pabellon != null && _aula != null ? _save : null, child: const Text('Empezar a controlar')),
                        ],
                      ),
      ),
    );
  }
}
