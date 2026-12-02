import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/api_client.dart';
import '../core/session.dart';
import 'theme.dart';

/// Primera pantalla: dirección del servidor y código de acceso que entrega la comisión.
class ConfigPage extends StatefulWidget {
  const ConfigPage({super.key});

  @override
  State<ConfigPage> createState() => _ConfigPageState();
}

class _ConfigPageState extends State<ConfigPage> {
  final _form = GlobalKey<FormState>();
  final _url = TextEditingController();
  final _code = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _url.dispose();
    _code.dispose();
    super.dispose();
  }

  Future<void> _connect() async {
    if (!_form.currentState!.validate()) return;
    final app = AppScope.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    final api = ApiClient(baseUrl: _url.text, token: _code.text.trim());
    try {
      final name = await api.me();
      final thresholds = await api.thresholds();
      await app.update(Session(
        serverUrl: api.baseUrl,
        token: _code.text.trim(),
        controllerName: name,
        thresholds: thresholds,
      ));
    } on ApiException catch (e) {
      setState(() => _error = e.isUnauthorized ? 'El código de acceso no es válido o fue desactivado.' : e.message);
    } finally {
      api.close();
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Conectar con la comisión')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text('Control de identidad', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800, color: Palette.ink)),
            const SizedBox(height: 8),
            const Text('Pide a la comisión de admisión la dirección del servidor y tu código de acceso personal.', style: TextStyle(color: Palette.ink2)),
            const SizedBox(height: 24),
            Form(
              key: _form,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  TextFormField(
                    controller: _url,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    decoration: const InputDecoration(labelText: 'Dirección del servidor', hintText: '192.168.1.39:3000'),
                    validator: (v) => (v == null || v.trim().length < 4) ? 'Escribe la dirección del servidor' : null,
                  ),
                  const SizedBox(height: 16),
                  TextFormField(
                    controller: _code,
                    autocorrect: false,
                    textCapitalization: TextCapitalization.characters,
                    inputFormatters: [FilteringTextInputFormatter.allow(RegExp(r'[A-Za-z0-9-]')), _UpperCase()],
                    decoration: const InputDecoration(labelText: 'Código de acceso', hintText: 'XXXX-XXXX-XXXX'),
                    validator: (v) => (v == null || v.replaceAll('-', '').length != 12) ? 'El código tiene 12 caracteres' : null,
                  ),
                  if (_error != null) ...[
                    const SizedBox(height: 16),
                    Text(_error!, style: const TextStyle(color: Palette.flag, fontWeight: FontWeight.w600)),
                  ],
                  const SizedBox(height: 24),
                  FilledButton(
                    onPressed: _busy ? null : _connect,
                    child: _busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : const Text('Conectar'),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _UpperCase extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) =>
      newValue.copyWith(text: newValue.text.toUpperCase());
}
