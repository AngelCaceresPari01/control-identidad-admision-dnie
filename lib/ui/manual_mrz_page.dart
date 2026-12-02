import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../dnie/mrz_parser.dart';

/// Alternativa a la cámara: el controlador escribe el DNI y las fechas del reverso del documento.
class ManualMrzPage extends StatefulWidget {
  const ManualMrzPage({super.key});

  @override
  State<ManualMrzPage> createState() => _ManualMrzPageState();
}

class _ManualMrzPageState extends State<ManualMrzPage> {
  final _form = GlobalKey<FormState>();
  final _dni = TextEditingController();
  DateTime? _nacimiento;
  DateTime? _caducidad;
  String? _error;

  @override
  void dispose() {
    _dni.dispose();
    super.dispose();
  }

  String _f(DateTime? d) => d == null ? 'Elegir' : '${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}/${d.year}';

  Future<void> _pick(bool nacimiento) async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: nacimiento ? DateTime(2005) : now,
      firstDate: DateTime(1900),
      lastDate: DateTime(now.year + 15),
      helpText: nacimiento ? 'Fecha de nacimiento' : 'Fecha de caducidad',
    );
    if (d != null) setState(() => nacimiento ? _nacimiento = d : _caducidad = d);
  }

  void _accept() {
    if (!_form.currentState!.validate()) return;
    if (_nacimiento == null || _caducidad == null) {
      setState(() => _error = 'Elige la fecha de nacimiento y la de caducidad.');
      return;
    }
    Navigator.of(context).pop(MrzDatos(numeroDocumento: _dni.text.trim(), fechaNacimiento: _nacimiento!, fechaCaducidad: _caducidad!));
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Escribir datos del DNIe')),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(20), children: [
          Form(
            key: _form,
            child: TextFormField(
              controller: _dni,
              keyboardType: TextInputType.number,
              maxLength: 8,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              decoration: const InputDecoration(labelText: 'Número de DNI (8 dígitos)', helperText: 'Sin el dígito verificador'),
              validator: (v) => RegExp(r'^\d{8}$').hasMatch(v ?? '') ? null : 'El DNI debe tener 8 dígitos',
            ),
          ),
          const SizedBox(height: 8),
          OutlinedButton.icon(onPressed: () => _pick(true), icon: const Icon(Icons.cake), label: Text('Nacimiento: ${_f(_nacimiento)}')),
          const SizedBox(height: 12),
          OutlinedButton.icon(onPressed: () => _pick(false), icon: const Icon(Icons.event), label: Text('Caducidad: ${_f(_caducidad)}')),
          if (_error != null) Padding(padding: const EdgeInsets.only(top: 12), child: Text(_error!, style: const TextStyle(color: Colors.red))),
          const SizedBox(height: 24),
          FilledButton(onPressed: _accept, child: const Text('Continuar')),
        ]),
      ),
    );
  }
}
