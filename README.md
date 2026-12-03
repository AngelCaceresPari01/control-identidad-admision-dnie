# Control de identidad en exámenes de admisión (DNIe)

Sistema para **detectar la suplantación de postulantes** en exámenes de admisión (el clásico «cachimbo con reemplazo»), leyendo el chip del **DNI electrónico peruano** y comparando la foto del chip con el rostro de quien se presenta.

> **Prototipo académico.** Está pensado para el contexto de los exámenes de admisión de la Universidad Nacional de San Agustín de Arequipa (UNSA), pero **no es un producto oficial de la UNSA ni de RENIEC** y no usa sus marcas. Antes de usarlo con postulantes reales lee [privacidad y seguridad](docs/05-privacidad-y-seguridad.md) y [limitaciones](docs/07-roadmap-y-limitaciones.md).

![Panel de la comisión en vivo](docs/img/panel-en-vivo.jpg)

*Panel de la comisión con datos de demostración 100 % sintéticos. Cada cuadrado del plano es una carpeta que se llena cuando el postulante ingresa.*

## Qué hace

| | Quién lo usa | Qué resuelve |
|---|---|---|
| **App móvil** (Flutter) | Controlador de aula | Tiene **dos opciones**. **Asistencia:** lee el DNIe por NFC, compara la **foto del chip con la cara del postulante** (en el celular, sin enviar imágenes a ningún lado) y confirma que está en **su aula y carpeta** asignadas. **Registro:** inscribe en el padrón, leyendo su DNIe, a quien no figura. |
| **Panel web** (Node.js) | Comisión de admisión | Carga el **padrón** (CSV) y puede **verlo, buscarlo, agregar, editar y eliminar postulantes** uno por uno; ve **en tiempo real** cuántos ingresaron por pabellón y aula, y recibe **alertas** de casos sospechosos para revisarlas. |

Detecta y registra, entre otros: rostro que no coincide con el chip, DNI que no figura en el padrón, el mismo DNI ingresando a dos aulas, postulante en el aula equivocada, DNI vencido, nombres del chip distintos a los del padrón y personas inscritas en sitio (que la comisión debe revisar). Todo el detalle está en [flujo de verificación](docs/03-flujo-de-verificacion.md).

## Cómo funciona

```mermaid
flowchart LR
  subgraph Aula["Aula de examen"]
    C["Controlador<br/>(app Flutter)"] -- "NFC" --> D[("Chip del DNIe")]
    C -- "cámara" --> P["Postulante"]
  end
  C -- "HTTP: DNI, similitud, decisión<br/>(sin fotos)" --> S["Servidor Node.js<br/>+ SQLite"]
  S -- "SSE: tiempo real" --> W["Panel web<br/>de la comisión"]
  W -- "CSV: padrón" --> S
```

La foto del chip y la foto en vivo **nunca salen del celular**: el servidor solo recibe el DNI, la puntuación de similitud y la decisión. Ver [arquitectura](docs/02-arquitectura.md).

## Probarlo en 5 minutos (sin celular)

Requisitos: **Node.js 24 o superior**.

```bash
cd server
npm install
npm run padron:demo                       # genera un padrón sintético de 240 postulantes
ADMIN_PASSWORD=una-clave-larga npm start  # PowerShell: $env:ADMIN_PASSWORD='una-clave-larga'; npm start
```

Abre <http://localhost:3000>, entra con esa contraseña y, en otra terminal, simula controladores trabajando:

```bash
node scripts/demo.js --password una-clave-larga --ms 400
```

Verás el panel llenarse en vivo. Para usarlo en serio: carga tu propio padrón desde la sección **Padrón** (CSV, ver [formato](docs/manual-comision.md#formato-del-padrón)) y crea un código por cada controlador en **Controladores**.

## App móvil

Requisitos: Flutter 3.38 o superior, un celular Android con NFC (iOS requiere cuenta de desarrollador, ver [despliegue](docs/06-despliegue.md)) y estar en la misma red WiFi que el servidor.

```bash
flutter pub get
flutter run
```

En la app: dirección del servidor (por ejemplo `192.168.1.39:3000`) + código de acceso → elegir examen, pabellón y aula → **Asistencia** (verificar a quien llega) o **Registro** (inscribir en el padrón a quien no figura). Guía completa: [manual del controlador](docs/manual-controlador.md).

## Estructura del repositorio

```
lib/                 App móvil (Flutter)
  core/              Cliente HTTP, sesión cifrada, modelos
  dnie/              Lectura NFC del DNIe, escáner de MRZ, foto JPEG2000
  face/              Comparación facial y reglas de decisión
  ui/                Pantallas
server/              API, base de datos SQLite y panel web
  src/               Servidor (Express) y motor de decisión
  public/            Panel de la comisión (HTML/CSS/JS sin dependencias)
  scripts/           Padrón sintético y simulador de controladores
test/  server/test/  Pruebas de la app y del servidor
tool/contract/       Verifica que la app entiende al servidor real
docs/                Documentación
```

## Pruebas

```bash
cd server && npm test            # 58 pruebas: decisión, CSV, API, gestión del padrón, registro en sitio, tiempo real, seguridad, migración
flutter test                     # 41 pruebas: decisión, cliente HTTP, registro, nombres, MRZ, fotos
cd tool/contract && dart run contract_check.dart --url http://localhost:3000 --code <código> --dni <dni> --pabellon A --aula 101
```

## Documentación

1. [Visión y alcance](docs/01-vision-y-alcance.md)
2. [Arquitectura](docs/02-arquitectura.md)
3. [Flujo de verificación y reglas de decisión](docs/03-flujo-de-verificacion.md)
4. [Referencia de la API](docs/04-api.md)
5. [Privacidad y seguridad](docs/05-privacidad-y-seguridad.md)
6. [Despliegue](docs/06-despliegue.md)
7. [Limitaciones y hoja de ruta](docs/07-roadmap-y-limitaciones.md)
8. Manuales: [controlador de aula](docs/manual-controlador.md) · [comisión de admisión](docs/manual-comision.md)

## Datos de demostración

Todo dato de ejemplo es sintético. Los DNI del padrón de demostración están en el rango 90 000 000 a 99 999 999, que RENIEC todavía no ha emitido, y los nombres se combinan al azar. **No subas nunca padrones, fotos ni DNI reales a este repositorio.**

## Licencia

[MIT](LICENSE). La fuente Archivo del panel se distribuye bajo la [SIL Open Font License](server/public/fonts/OFL.txt).
