# 7. Limitaciones y hoja de ruta

Este es un **prototipo**. Aquí se dice con claridad qué se probó, qué no, y qué falta antes de usarlo en un examen real.

## Qué se ha verificado

| Qué | Cómo | Resultado |
|---|---|---|
| Motor de decisión, CSV, API, gestión del padrón, registro en sitio, migración, tiempo real, seguridad del servidor | 58 pruebas automáticas (`npm test`) | Pasan |
| Lógica de decisión de la app, cliente HTTP, registro, nombres, MRZ, fotos | 41 pruebas automáticas (`flutter test`) | Pasan |
| La app entiende al servidor real | `tool/contract` contra un servidor en marcha | Pasa |
| Panel en el navegador con datos simulados | Ejecución manual: plano, alertas, revisión, tiempo real | Funciona |
| Lectura de MRZ por cámara → NFC → nombres y foto del chip | Prueba manual con un **DNIe peruano real** en un Xiaomi (Android 13) | Funciona |

## Qué NO se ha verificado

| Qué | Consecuencia |
|---|---|
| **La comparación facial con fotos reales de DNIe.** Se integró y su lógica está probada, pero no se ha medido su precisión con personas reales. | Los umbrales (`0.50` y `0.30`) son **valores iniciales**, no calibrados. Hacen falta falsos rechazos y falsas aceptaciones medidos en un piloto. |
| **La instalación y ejecución en un teléfono** de la versión con comparación facial y con el flujo de Registro. El APK de debug **sí compila** para Android (verificado), pero el celular de pruebas se desconectó antes de poder instalarlo. | La comparación facial y la pantalla de Registro no se han visto funcionando en un dispositivo. |
| iOS | No hay certeza de que funcione. |
| Carga con cientos de controladores o decenas de miles de postulantes | No medido. |
| Otros modelos de celular | El NFC varía mucho entre fabricantes y modelos. |

## Limitaciones conocidas

**Seguridad del documento**

- **No se verifica la firma del chip** (Passive Authentication, ICAO 9303). Un chip manipulado o clonado con datos distintos no se detectaría. Es la mejora de seguridad más importante pendiente: requiere los certificados de la entidad emisora (RENIEC).
- No se usa Active Authentication ni Chip Authentication.
- **PACE y el CAN no funcionan** con el DNIe peruano usando la biblioteca `dmrtd`: en las pruebas falló con un error interno (`NoSuchMethodError … hex`) y dejaba inestable la conexión. La app usa **BAC** con los datos de la MRZ, que funciona.

**Reconocimiento facial**

- **No hay detección de vida (*liveness*).** Una foto o un video frente a la cámara no se detectarían automáticamente; se confía en que el controlador ve a la persona.
- La foto del chip es pequeña y de calidad limitada; el envejecimiento (DNI de hace años), los lentes, la barba y la iluminación afectan la similitud. Habrá falsos rechazos: por eso el rechazo nunca es automático.
- Solo se compara el rostro principal. Si hay varias personas en el cuadro, la app pide encuadrar solo al postulante.

**Operación**

- **Requiere conexión** al servidor: sin red no se puede consultar el padrón ni registrar. No hay modo sin conexión.
- Un solo servidor y un solo proceso; las sesiones de la comisión están en memoria.
- No hay borrado automático de datos ni exportación de reportes.
- **Las ediciones del padrón hechas desde el panel no dejan bitácora** (no se registra quién cambió qué). Los ingresos y las alertas sí quedan registrados.
- Una sola contraseña para toda la comisión; sin roles ni autenticación en dos pasos.
- El OCR de la MRZ depende de la cámara y la luz; la entrada manual es el respaldo.
- La foto del chip tarda unos segundos en convertirse de JPEG2000 a PNG en el teléfono.

## Hoja de ruta propuesta

**Antes de un piloto**

1. Probar la app en dispositivos reales y corregir lo que aparezca al compilar.
2. **Piloto de calibración:** 50 a 100 personas con su DNIe, medir las similitudes de coincidencia y de no coincidencia, y fijar los umbrales con una tasa de error aceptable. Incluir distintas edades de la foto, lentes y condiciones de luz.
3. Revisión legal ([privacidad](05-privacidad-y-seguridad.md)) y aviso al postulante.

**Seguridad**

4. Autenticación pasiva del chip (verificar SOD y cadena de certificados).
5. Detección de vida (parpadeo o giro de cabeza guiado) o un modelo anti-*spoofing*.
6. Vincular cada código de controlador a un dispositivo.
7. Roles en el panel (lectura / gestión) y contraseña individual por usuario.

**Operación**

8. **Modo sin conexión** con cola local y sincronización: la app descarga el padrón de su aula y registra localmente; el `client_id` ya hace seguros los reenvíos.
9. Exportación de reportes (CSV/PDF) y bitácora de auditoría descargable.
10. Emparejado por código QR (el panel muestra la dirección y el código; la app los escanea).
11. Borrado programado de datos tras el cierre del proceso.
12. Soporte iOS completo y publicación de la app.

**Análisis**

13. Panel de patrones: controladores con más admisiones observadas, aulas con más redirecciones, picos de alertas.
14. Re-entrenamiento o cambio del modelo facial si el piloto muestra que MobileFaceNet no alcanza con fotos de DNIe.
