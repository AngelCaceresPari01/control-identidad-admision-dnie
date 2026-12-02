import 'package:flutter/material.dart';

import '../core/session.dart';
import '../face/face_service.dart';
import 'select_aula_page.dart';
import 'theme.dart';
import 'verify_page.dart';

class HomePage extends StatefulWidget {
  const HomePage({super.key});

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  @override
  void initState() {
    super.initState();
    // Carga los modelos faciales mientras el controlador se prepara.
    FaceService.instance.warmUp();
  }

  @override
  Widget build(BuildContext context) {
    final app = AppScope.of(context);
    final s = app.session!;
    Widget tally(String label, String key, {Color? color}) => Expanded(
          child: Column(children: [
            Text('${app.tally[key] ?? 0}', style: TextStyle(fontSize: 34, fontWeight: FontWeight.w800, color: color ?? Palette.ink)),
            Text(label, style: const TextStyle(fontSize: 12, color: Palette.ink2)),
          ]),
        );

    return Scaffold(
      appBar: AppBar(
        title: const Text('Control de ingreso'),
        actions: [
          PopupMenuButton<String>(
            onSelected: (v) async {
              if (v == 'aula') {
                await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SelectAulaPage(embedded: true)));
              } else if (v == 'salir') {
                final ok = await showDialog<bool>(
                  context: context,
                  builder: (c) => AlertDialog(
                    title: const Text('Cerrar sesión'),
                    content: const Text('Tendrás que volver a escribir el código de acceso.'),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancelar')),
                      TextButton(onPressed: () => Navigator.pop(c, true), child: const Text('Cerrar sesión')),
                    ],
                  ),
                );
                if (ok == true) await app.signOut();
              }
            },
            itemBuilder: (_) => const [
              PopupMenuItem(value: 'aula', child: Text('Cambiar de aula')),
              PopupMenuItem(value: 'salir', child: Text('Cerrar sesión')),
            ],
          ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(20),
          children: [
            Text(s.examName ?? '', style: const TextStyle(color: Palette.ink2, fontWeight: FontWeight.w600)),
            const SizedBox(height: 4),
            Text('Pabellón ${s.pabellon}, aula ${s.aula}', style: const TextStyle(fontSize: 30, fontWeight: FontWeight.w800, color: Palette.ink, height: 1.1)),
            const SizedBox(height: 4),
            Text('Controlador: ${s.controllerName}', style: const TextStyle(color: Palette.ink2)),
            const SizedBox(height: 28),
            FilledButton.icon(
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(72)),
              icon: const Icon(Icons.nfc, size: 28),
              label: const Text('Verificar postulante', style: TextStyle(fontSize: 19)),
              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const VerifyPage())),
            ),
            const SizedBox(height: 8),
            const Text('Escanea el reverso del DNIe, acerca la tarjeta al celular y fotografía al postulante.', style: TextStyle(color: Palette.ink2), textAlign: TextAlign.center),
            const SizedBox(height: 32),
            const Text('Esta jornada en este celular', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Row(children: [
              tally('Admitidos', 'ADMITIDO', color: Palette.cobalt),
              tally('Redirigidos', 'REDIRIGIDO'),
              tally('Denegados', 'DENEGADO', color: Palette.flag),
              tally('Observados', 'OBSERVADO', color: Palette.flag),
            ]),
          ],
        ),
      ),
    );
  }
}
