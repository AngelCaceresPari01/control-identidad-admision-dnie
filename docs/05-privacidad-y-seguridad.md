# 5. Privacidad y seguridad

Este sistema maneja **datos personales y datos biométricos** de postulantes, la mayoría de ellos jóvenes y algunos menores de edad. Antes de usarlo con personas reales, estas decisiones deben pasar por la oficina legal de la universidad.

> Este documento describe qué hace el software. **No es asesoría legal.** En el Perú rige la Ley N.° 29733, de Protección de Datos Personales, y su reglamento vigente. Los datos biométricos que identifican a una persona se consideran **datos sensibles**.

## Qué datos se manejan y dónde

| Dato | Dónde se procesa | ¿Se guarda? |
|---|---|---|
| Foto del chip (JPEG2000) | Solo en el celular | **No.** Vive en memoria mientras dura la verificación. |
| Foto en vivo del postulante | Solo en el celular | **No.** El archivo temporal de la cámara se borra al instante y la imagen vive en memoria. |
| Vectores faciales (*embeddings*) | Solo en el celular | **No.** Se calculan, se comparan y se descartan. |
| Puntuación de similitud | Celular → servidor | **Sí**, como un número por intento (`face_score`). |
| DNI, apellidos y nombres | Padrón (servidor) | **Sí**, los carga la comisión. |
| Carrera, código, pabellón, aula, carpeta | Padrón (servidor) | **Sí.** |
| Datos de la MRZ (DNI, fechas) | Solo en el celular | **No.** Se usan para abrir el chip y se descartan. |
| Registro de cada ingreso (DNI, aula, decisión, nota, hora, controlador) | Servidor | **Sí**, para auditoría. |
| Postulantes inscritos en sitio (DNI, nombres del chip, ubicación, quién y cuándo) | Servidor | **Sí.** Son datos del mismo tipo que los del padrón; no se guarda la foto del chip. |
| Código de acceso del controlador | Celular | **Sí, cifrado** (Android Keystore / iOS Keychain). |
| Código de acceso del controlador | Servidor | **Solo su hash SHA-256.** |

**Lo que nunca llega al servidor:** ninguna imagen del rostro ni del documento, ni ningún vector facial.

## Minimización y retención

- El servidor no necesita la fecha de nacimiento ni la dirección del postulante: no las pide ni las guarda.
- La base de datos (`server/data/control.db`) contiene DNI y nombres. **Defina cuánto tiempo se conserva** (por ejemplo, hasta cerrar el proceso de admisión y sus reclamos) y bórrela o anonímicela después. Hoy no hay una función automática de borrado.
- El padrón sintético de este repositorio usa DNI no emitidos; **no suba nunca datos reales al repositorio**. El `.gitignore` excluye `*.db` y `.env`.

## Qué debería resolver la institución antes de usarlo

1. **Base legal y finalidad:** informar al postulante, antes de inscribirse, que se verificará su identidad con su DNIe y su rostro, para qué y por cuánto tiempo.
2. **Consentimiento o fundamento aplicable** para el tratamiento de datos sensibles.
3. **Registro del banco de datos** ante la Autoridad Nacional de Protección de Datos Personales, si corresponde.
4. **Alternativa para quien no pueda usar el DNIe** (chip dañado, sin DNIe electrónico, discapacidad): el sistema debe permitir una verificación manual con constancia, sin discriminar.
5. **Procedimiento de reclamo** para el postulante al que se deniega el ingreso por un falso rechazo.
6. **Responsables y accesos:** quién puede ver el panel, quién crea controladores y cómo se audita su uso.

## Modelo de amenazas

| Amenaza | Qué se hace hoy | Qué falta |
|---|---|---|
| Suplantación con un DNI ajeno | Comparación de rostro chip vs. persona; alerta y nota obligatoria si no coincide. | Calibrar umbrales con un piloto. |
| Doble ingreso con el mismo DNI | Alerta crítica `INGRESO_DUPLICADO`. | — |
| Persona fuera del padrón | Siempre denegada; alerta crítica. | — |
| Foto o video frente a la cámara (*spoofing*) | El controlador, presente, ve a la persona. | Detección de vida (*liveness*). Ver [limitaciones](07-roadmap-y-limitaciones.md). |
| **Chip clonado o manipulado** | Nada. | **Autenticación pasiva:** verificar la firma del SOD contra los certificados de la entidad emisora (RENIEC). Hoy se confía en los datos del chip sin verificar su firma. |
| **Controlador que inscribe a un suplantador** en el padrón desde la app (opción *Registro*) | Solo se registra a quien se leyó del chip (hace falta tener el documento físico); cada alta queda con quién y cuándo, **se lista para la comisión**, y cuando esa persona ingresa se genera la alerta `REGISTRADO_EN_SITIO`. La comisión puede **desactivar la función** (`ALLOW_FIELD_REGISTRATION=false`). Máx. 60 altas por minuto por controlador. | Aprobación previa de la comisión antes de que el alta valga; hoy la revisión es posterior. |
| Controlador deshonesto que admite a un suplantador | Toda decisión queda registrada con nota, aula y hora; las admisiones con alerta crítica quedan como `OBSERVADO`. | Revisión de la comisión; análisis de patrones por controlador. |
| Código de acceso robado | Se desactiva desde el panel; límite de 120 consultas por minuto y 20 intentos fallidos cada 5 minutos. | Vincular el código al dispositivo. |
| Fuerza bruta a la contraseña de la comisión | Máx. 5 fallos cada 10 minutos por IP. Comparación en tiempo constante. | Autenticación en dos pasos. |
| Escucha en la red | Los códigos viajan en claro si se usa `http://`. | **Usar HTTPS en producción** (ver [despliegue](06-despliegue.md)). |
| XSS en el panel (nombres del CSV con HTML) | Todo texto se inserta con `textContent`; la política de contenido solo permite scripts y estilos propios. | — |
| CSRF contra el panel | Cookie `SameSite=Strict`; las peticiones con cuerpo exigen `application/json` o `text/csv`, que el navegador no envía entre sitios sin permiso. | — |
| Inyección SQL | Todas las consultas son preparadas con parámetros nombrados. | — |

## Controles implementados

**Servidor**

- Códigos de controlador de 12 caracteres (~60 bits) generados con `crypto.randomInt`; solo se guarda el hash.
- Cookie de sesión `HttpOnly` + `SameSite=Strict` (+ `Secure` con HTTPS), sesiones de duración limitada y aleatorias de 256 bits.
- Cabeceras: `Content-Security-Policy` estricta (`default-src 'self'`, sin `unsafe-inline`), `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `Cache-Control: no-store` en la API.
- Validación estricta de entradas y tamaños máximos de cuerpo.
- En producción exige `ADMIN_PASSWORD` de al menos 12 caracteres y no arranca sin ella.
- El panel no carga recursos externos (fuente incluida localmente): no hay terceros que reciban información de la comisión.

**App móvil**

- El código de acceso se guarda en el almacén seguro del sistema operativo.
- Las versiones de producción de Android solo aceptan `https://`; el tráfico `http://` está permitido únicamente en la variante de desarrollo (`android/app/src/debug`).
- Los datos de la MRZ y las imágenes no se escriben en disco.
- El reconocimiento de texto de la MRZ (ML Kit) se ejecuta en el dispositivo. La biblioteca de Google puede enviar **estadísticas de uso** a Google; no incluyen la imagen ni el texto leído, pero es una conexión saliente que debe conocerse y, si la política institucional lo exige, evaluarse.

## Pruebas de seguridad

Las 53 pruebas del servidor verifican, entre otras cosas: rechazo de rutas sin sesión, cookie `HttpOnly`/`SameSite`, que el código del controlador no aparezca en ninguna respuesta de listado, que un código desactivado pierda acceso, la validación de entradas y las cabeceras de seguridad. **No se ha realizado una auditoría de seguridad independiente.**
