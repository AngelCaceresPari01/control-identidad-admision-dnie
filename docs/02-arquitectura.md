# 2. Arquitectura

## Vista general

```mermaid
flowchart TB
  subgraph Telefono["Celular del controlador (Flutter)"]
    NFC["Lector NFC<br/>dmrtd + flutter_nfc_kit"]
    MRZ["Escáner de MRZ<br/>cámara + ML Kit (OCR)"]
    FACE["Comparación facial<br/>face_detection_tflite<br/>MobileFaceNet 192-d"]
    UI["Pantallas y decisión"]
    SS[("Sesión cifrada<br/>Keystore / Keychain")]
    MRZ --> NFC --> UI
    FACE --> UI
    UI --- SS
  end

  subgraph Servidor["Servidor (Node.js 24)"]
    API["API REST<br/>Express"]
    ENG["Motor de decisión<br/>verify.js"]
    DB[("SQLite<br/>WAL")]
    SSE["Difusión en vivo<br/>Server-Sent Events"]
    API --> ENG --> DB
    API --> SSE
  end

  PANEL["Panel web de la comisión<br/>HTML + CSS + JS, sin build"]

  UI -- "HTTPS/HTTP + código de acceso" --> API
  PANEL -- "cookie de sesión" --> API
  SSE -- "event: update" --> PANEL
```

## Tecnologías y por qué

| Pieza | Tecnología | Motivo |
|---|---|---|
| App móvil | **Flutter** (Dart 3.10) | Un solo código para Android e iOS; acceso a NFC y cámara. |
| Lectura del chip | `dmrtd` + `flutter_nfc_kit` | Implementa el protocolo ICAO 9303 (BAC, lectura de DG1/DG2) sobre ISO-DEP. |
| OCR de la MRZ | `google_mlkit_text_recognition` | Funciona sin internet, en el dispositivo. |
| Foto JPEG2000 | `j2k` (Dart puro) | El chip del DNIe guarda la foto en JPEG2000, que Flutter no sabe mostrar. Se convierte a PNG en un *isolate*. |
| Comparación facial | `face_detection_tflite` | Detección de rostro, alineación por los ojos y *embeddings* MobileFaceNet de 192 dimensiones con los modelos incluidos en el paquete (Apache 2.0). |
| Almacenamiento seguro | `flutter_secure_storage` | El código de acceso del controlador es una credencial. |
| Servidor | **Node.js 24** + Express | SQLite viene integrado (`node:sqlite`): no hay base de datos que instalar ni compilar. |
| Tiempo real | **Server-Sent Events** | Una conexión HTTP unidireccional por panel abierto; más simple que WebSockets y suficiente (el panel solo escucha). |
| Panel | HTML + CSS + JS nativos | Sin *build*, sin CDN ni recursos externos: funciona en una red cerrada y permite una política de seguridad de contenido estricta. |

## Decisiones de diseño

**La comparación facial ocurre en el teléfono.** La foto del chip y la foto en vivo son datos biométricos de una persona. Si nunca salen del celular, no se pueden filtrar desde el servidor ni interceptar en la red. El servidor recibe solo un número (la similitud).

**El servidor decide el estado.** La app envía lo que verificó (`dni`, aula escaneada, similitud, decisión); el servidor aplica las reglas con el padrón y los ingresos previos y devuelve el estado definitivo. Así la lógica está en un solo lugar y es auditable. La app replica la regla de umbrales solo para mostrar al controlador las opciones correctas; las pruebas comprueban que ambas coinciden.

**Idempotencia en el registro de ingresos.** Cada verificación lleva un `client_id` único. Si la red falla y la app reintenta, el servidor reconoce el identificador y no duplica el ingreso. En un salón con WiFi irregular esto evita contar dos veces.

**Consistencia del plano en tiempo real.** El panel carga el estado completo una vez y después aplica cada evento SSE de forma incremental. Si pierde la conexión, al reconectar vuelve a cargar todo.

**Un solo proceso.** Las sesiones y los limitadores de intentos viven en memoria. Es suficiente para una sede; para varias instancias haría falta un almacén compartido (ver [hoja de ruta](07-roadmap-y-limitaciones.md)).

## Modelo de datos

```mermaid
erDiagram
  exams ||--o{ postulantes : "padrón"
  exams ||--o{ checkins : ""
  postulantes ||--o{ checkins : "0..n"
  controllers ||--o{ checkins : "registra"
  checkins ||--o{ alerts : "0..n"

  exams { int id PK  text name  text exam_date }
  postulantes { int id PK  text dni  text apellidos  text nombres  text pabellon  text aula  text carpeta  text origen  int registrado_por }
  controllers { int id PK  text name  text token_hash  int active }
  checkins { int id PK  text client_id UK  text dni  text status  real face_score  text note }
  alerts { int id PK  text code  text severity  text message  text resolved_note }
```

- `postulantes` tiene clave única `(exam_id, dni)`: volver a cargar el padrón actualiza sin duplicar. `origen` vale `csv` (cargado por la comisión), `panel` (agregado a mano en el panel) o `app` (inscrito en sitio por un controlador, con `registrado_por` y `registrado_en`). Solo `app` genera la alerta `REGISTRADO_EN_SITIO`. Las bases creadas con versiones anteriores se migran solas al arrancar.
- `checkins` guarda **cada intento** (también los redirigidos y denegados), no solo los ingresos.
- `controllers.token_hash` guarda el SHA-256 del código; el código en claro se muestra una sola vez al crearlo.
- Los índices cubren las consultas del panel: `(exam_id, dni)`, `(exam_id, status)`, `(postulante_id)` y `(exam_id, resolved_at)`.

El esquema completo está en [`server/src/db.js`](../server/src/db.js).

## Código de la app móvil

```
lib/
  main.dart                 Arranque y selección de pantalla según la sesión
  core/
    api_client.dart         Cliente HTTP con errores tipados (sin red, 401, nota requerida)
    models.dart             Modelos que coinciden con el JSON del servidor
    session.dart            Sesión cifrada + estado global (AppState)
    text_utils.dart         Normalización de texto (tildes, Ñ)
  dnie/
    dnie_reader.dart        Lectura del chip: BAC → DG1 (nombres) → DG2 (foto), con reintentos
    dnie_nfc_provider.dart  Proveedor NFC ajustado al DNIe (sin sondeo NDEF, tiempos largos)
    mrz_parser.dart         Interpreta la MRZ y valida los dígitos de control
    mrz_scanner.dart        Escaneo con la cámara
    foto.dart               JPEG2000 → PNG
    name_match.dart         Compara nombres del chip con los del padrón
  face/
    face_service.dart       Detección, alineación, embeddings y similitud
    decision_logic.dart     Qué acciones se ofrecen según lo verificado (lógica pura)
  ui/                       Pantallas (inicio con Asistencia y Registro, verificación, registro, cámara)
```
