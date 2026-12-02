import 'package:flutter/material.dart';

import '../core/session.dart';
import '../face/face_service.dart';
import 'registro_page.dart';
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
    // Pregunta al servidor si el registro sigue habilitado y si cambiaron los umbrales.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) AppScope.of(context).refreshConfig();
    });
  }

  /// Tarjeta grande de una de las dos opciones principales.
  Widget _option({
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback? onTap,
    bool primary = false,
  }) {
    final fg = primary ? Colors.white : Palette.ink;
    final disabled = onTap == null;
    return Material(
      color: disabled ? Palette.rule : (primary ? Palette.cobalt : Colors.white),
      borderRadius: BorderRadius.circular(8),
      child: InkWell(
        borderRadius: BorderRadius.circular(8),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(18),
          child: Row(children: [
            Icon(icon, size: 38, color: disabled ? Palette.ink2 : (primary ? Colors.white : Palette.cobalt)),
            const SizedBox(width: 16),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, color: disabled ? Palette.ink2 : fg)),
                const SizedBox(height: 2),
                Text(subtitle, style: TextStyle(fontSize: 14, color: disabled ? Palette.ink2 : (primary ? Colors.white70 : Palette.ink2))),
              ]),
            ),
            Icon(Icons.chevron_right, color: disabled ? Palette.ink2 : fg),
          ]),
        ),
      ),
    );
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
            _option(
              primary: true,
              icon: Icons.how_to_reg,
              title: 'Asistencia',
              subtitle: 'Verificar identidad, aula y carpeta de quien llega',
              onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const VerifyPage())),
            ),
            const SizedBox(height: 14),
            _option(
              icon: Icons.person_add_alt_1,
              title: 'Registro',
              subtitle: app.registroHabilitado
                  ? 'Inscribir en el padrón a quien no figura, leyendo su DNIe'
                  : 'Desactivado por la comisión',
              onTap: app.registroHabilitado
                  ? () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RegistroPage()))
                  : null,
            ),
            const SizedBox(height: 32),
            const Text('Esta jornada en este celular', style: TextStyle(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Row(children: [
              tally('Admitidos', 'ADMITIDO', color: Palette.cobalt),
              tally('Redirigidos', 'REDIRIGIDO'),
              tally('Denegados', 'DENEGADO', color: Palette.flag),
              tally('Observados', 'OBSERVADO', color: Palette.flag),
            ]),
            const SizedBox(height: 12),
            Row(children: [tally('Registrados', 'REGISTRADO'), const Expanded(child: SizedBox()), const Expanded(child: SizedBox()), const Expanded(child: SizedBox())]),
          ],
        ),
      ),
    );
  }
}
