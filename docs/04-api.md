# 4. Referencia de la API

Todas las rutas cuelgan de `/api`. Las respuestas son JSON. Los errores tienen siempre esta forma:

```json
{ "error": "nota_requerida", "message": "Este caso requiere una nota del controlador explicando la decisión." }
```

`error` es un código estable para programas y `message` un texto en español para personas.

## Autenticación

| Quién | Cómo |
|---|---|
| **Comisión** (panel) | `POST /admin/login` entrega la cookie `sid` (`HttpOnly`, `SameSite=Strict`, y `Secure` con `COOKIE_SECURE=true`). |
| **Controlador** (app) | Cabecera `Authorization: Bearer XXXX-XXXX-XXXX` con el código que le crea la comisión. Tolera minúsculas y separadores. |

Códigos de estado habituales: `401` sin sesión o código inválido, `404` recurso inexistente, `409` alerta ya resuelta, `413` cuerpo demasiado grande, `415` tipo de contenido no soportado, `422` datos inválidos, `429` demasiados intentos.

## Comisión

| Método y ruta | Descripción |
|---|---|
| `POST /admin/login` | Cuerpo `{ "password": "…" }`. Máximo 5 fallos cada 10 minutos por IP (`429`). |
| `POST /admin/logout` | Cierra la sesión. |
| `GET /admin/session` | `200` si la sesión es válida. |
| `POST /exams` | `{ "name": "…", "exam_date": "2026-12-06" }` → `201 { id, name, exam_date }`. |
| `POST /exams/:id/padron` | Cuerpo CSV con `Content-Type: text/csv`. Con `?dry_run=1` solo valida. |
| `GET /exams/:id/padron` | Lista **paginada** del padrón: `?q=` (DNI, apellido o nombre), `?pabellon=`, `?aula=`, `?page=`, `?limit=` (máx. 200). |
| `POST /exams/:id/padron/postulantes` | Agrega un postulante a mano. |
| `PATCH /postulantes/:id` | Edita los datos y la ubicación de un postulante (el DNI no cambia). |
| `DELETE /postulantes/:id` | Elimina a un postulante **sin** ingresos registrados. |
| `GET /exams/:id/summary` | Totales y desglose por pabellón y aula. |
| `GET /exams/:id/mapa` | Estado de cada carpeta para dibujar el plano. |
| `GET /exams/:id/alerts` | Alertas abiertas; `?estado=todas` incluye las resueltas. |
| `GET /exams/:id/checkins?limit=50` | Últimos intentos de ingreso (máx. 200). |
| `GET /exams/:id/postulantes?q=…` | Busca por DNI o apellido (mínimo 2 caracteres, hasta 30 resultados). |
| `GET /exams/:id/registros` | Postulantes inscritos en sitio desde la app, con quién y cuándo. |
| `GET /exams/:id/stream` | **SSE**: evento `update` por cada cambio. |
| `POST /alerts/:id/resolve` | `{ "note": "…" }` (mínimo 3 caracteres). `409` si ya estaba resuelta. |
| `GET /controllers` | Lista de controladores (sin códigos). |
| `POST /controllers` | `{ "name": "…" }` → `201 { id, name, token }`. **El código se devuelve una sola vez.** |
| `PATCH /controllers/:id` | `{ "active": false }` desactiva un código. |

### Lista y edición del padrón

```http
GET /api/exams/1/padron?q=quispe&pabellon=A&page=1&limit=50
```

```json
{
  "total": 3, "page": 1, "limit": 50,
  "items": [
    { "id": 12, "dni": "45678912", "apellidos": "QUISPE MAMANI", "nombres": "JUAN CARLOS",
      "carrera": "Medicina", "codigo": null, "pabellon": "A", "aula": "101", "carpeta": "1",
      "origen": "csv", "ingreso": 1, "con_historial": 1 }
  ]
}
```

`origen` es `csv` (cargado por la comisión), `panel` (agregado a mano en el panel) o `app` (inscrito en sitio por un controlador). `ingreso` indica si ya está dentro y `con_historial` si tiene algún intento de ingreso registrado. Se ordena por pabellón, aula y carpeta.

`POST /exams/:id/padron/postulantes` recibe `{ dni, apellidos, nombres, pabellon, aula, carpeta, carrera?, codigo? }`; `PATCH /postulantes/:id` recibe los mismos campos sin `dni`.

| Respuesta | Cuándo |
|---|---|
| `201 { "id": 57 }` / `200 { "ok": true }` | Alta o cambio correcto. |
| `409 dni_ya_registrado` | El DNI ya está en el padrón de ese examen. |
| `409 carpeta_ocupada` | Esa carpeta del aula ya la tiene otro postulante (ignora mayúsculas). |
| `409 tiene_ingresos` | (`DELETE`) Ya tiene intentos de ingreso; se conserva para la auditoría. |
| `422 solicitud_invalida` | Campo vacío, DNI que no tiene 8 dígitos o texto demasiado largo. |

Los cambios se difunden a los paneles abiertos (el plano y los totales se actualizan solos).

### Carga del padrón

```http
POST /api/exams/1/padron?dry_run=1
Content-Type: text/csv

dni,apellidos,nombres,pabellon,aula,carpeta,codigo,carrera
90000001,QUISPE MAMANI,JUAN CARLOS,A,101,1,P26-00001,Medicina
```

```json
{
  "total": 1, "validas": 1, "con_ceros_agregados": 0, "separador": ",",
  "errores": [], "total_errores": 0, "ejemplo": [ { "dni": "90000001" } ],
  "aplicado": false
}
```

Sin `dry_run`, además devuelve `insertadas` y `actualizadas`. Las filas con problemas se informan con su número de línea y **no se importan**; las demás sí. Detalles del formato en el [manual de la comisión](manual-comision.md#formato-del-padrón).

### Resumen (`GET /exams/:id/summary`)

```json
{
  "examId": 1,
  "generatedAt": "2026-12-06T13:20:11.402Z",
  "ultimoIngreso": "2026-12-06T13:20:09.118Z",
  "totals": {
    "empadronados": 240, "ingresaron": 156, "pendientes": 84, "porcentaje": 65,
    "redirigidos": 8, "denegados": 9, "observados": 1
  },
  "alertas": { "criticas": 15, "advertencias": 10 },
  "pabellones": [
    { "pabellon": "A", "total": 80, "ingresaron": 55,
      "aulas": [ { "aula": "101", "total": 20, "ingresaron": 16 } ] }
  ]
}
```

### Mapa de carpetas (`GET /exams/:id/mapa`)

```json
{ "aulas": [ { "pabellon": "A", "aula": "101", "carpetas": [["1", 1], ["2", 3], ["3", 0]] } ] }
```

Estado de cada carpeta: `0` pendiente · `1` dentro · `2` dentro con observación · `3` sin ingresar y con alerta crítica abierta.

### Tiempo real (`GET /exams/:id/stream`)

Al conectarse el panel recibe un primer `update` con el resumen y luego uno por cada ingreso registrado, alerta resuelta o padrón importado:

```
retry: 3000

event: update
data: {"summary":{…},"checkin":{…},"alertas":[…],"alertaResuelta":null}
```

| Campo | Contenido |
|---|---|
| `summary` | El mismo objeto de `/summary`. |
| `checkin` | El ingreso recién registrado, con la carpeta asignada (`asignado_pabellon`, `asignado_aula`, `asignado_carpeta`), o `null`. |
| `alertas` | Alertas nuevas creadas por ese ingreso. |
| `alertaResuelta` | Id de la alerta que se acaba de resolver, o `null`. |

El servidor envía un comentario `: ping` cada 20 segundos para mantener viva la conexión.

## Controlador

| Método y ruta | Descripción |
|---|---|
| `GET /controller/me` | `{ id, name }`. Sirve para validar el código. |
| `GET /config` | `{ "thresholds": { "match": 0.5, "reject": 0.3 }, "registro_habilitado": true }` |
| `GET /exams` | Exámenes disponibles (también para la comisión). |
| `GET /exams/:id/aulas` | Pabellones y aulas del padrón con su cantidad de postulantes. |
| `POST /exams/:id/lookup` | Consulta previa; **no registra nada**. Máx. 120 por minuto por controlador. |
| `POST /exams/:id/checkins` | Registra el resultado de la verificación. |
| `GET /exams/:id/carpeta-sugerida?pabellon=A&aula=101` | `{ "carpeta": "13" }`: la siguiente carpeta libre del aula. |
| `POST /exams/:id/postulantes` | Inscribe en el padrón a alguien leído del chip (**Registro**). `403` si la comisión lo desactivó. |

### `POST /exams/:id/lookup`

```json
// petición
{ "dni": "45678912" }

// respuesta
{
  "encontrado": true,
  "postulante": { "dni": "45678912", "apellidos": "QUISPE MAMANI", "nombres": "JUAN CARLOS",
                  "carrera": "Medicina", "pabellon": "A", "aula": "101", "carpeta": "12" },
  "ya_ingreso": false,
  "ingreso_en": null
}
```

Si no figura: `{ "encontrado": false }`.

### `POST /exams/:id/checkins`

```json
{
  "client_id": "9f1c0e5ab27d4c30a6f1e2d3c4b5a697",
  "dni": "45678912",
  "scanned_pabellon": "A",
  "scanned_aula": "101",
  "decision": "admit",
  "face_score": 0.82,
  "chip_verified": true,
  "doc_expiry": "2031-08-20",
  "name_match": true,
  "note": null
}
```

| Campo | Tipo | Notas |
|---|---|---|
| `client_id` | texto 8–64 (`A-Za-z0-9-`) | Identifica la verificación; permite reintentar sin duplicar. |
| `dni` | 8 dígitos | |
| `scanned_pabellon`, `scanned_aula` | texto ≤ 40 | Dónde está el controlador. |
| `decision` | `admit` · `redirect` · `deny` | |
| `face_score` | número de -1 a 1, o `null` | `null` = no hubo comparación. |
| `chip_verified` | booleano | `false` si los datos no vinieron del chip. |
| `doc_expiry` | `AAAA-MM-DD` o `null` | Caducidad leída del chip. |
| `name_match` | booleano o `null` | Resultado de comparar nombres chip y padrón. |
| `note` | texto ≤ 500 o `null` | Obligatoria en ciertos casos (ver [reglas](03-flujo-de-verificacion.md#reglas-que-el-servidor-hace-cumplir)). |

Respuesta `201`:

```json
{
  "id": 412,
  "status": "ADMITIDO",
  "flags": [ { "code": "ROSTRO_DUDOSO", "severity": "warning", "message": "…" } ],
  "postulante": { "dni": "45678912", "pabellon": "A", "aula": "101", "carpeta": "12" }
}
```

Si el `client_id` ya existía, responde `200 { "id": 412, "status": "ADMITIDO", "repetida": true }`.

### `POST /exams/:id/postulantes`

```json
// petición
{
  "dni": "70999888",
  "apellidos": "MAMANI CRUZ",
  "nombres": "ROSA ELENA",
  "pabellon": "A",
  "aula": "101",
  "carpeta": "13",
  "carrera": "Derecho",
  "chip_verified": true
}
```

`chip_verified` debe ser `true` (`422 chip_requerido` en otro caso); `carrera` es opcional.

| Respuesta | Cuándo |
|---|---|
| `201 { "postulante": { … }, "repetida": false }` | Alta correcta. |
| `200 { "postulante": { … }, "repetida": true }` | Reintento del mismo registro por el mismo controlador. |
| `409 dni_ya_registrado` + `postulante` | El DNI ya figura en el padrón; el cuerpo trae su ubicación. |
| `409 carpeta_ocupada` | Esa carpeta del aula ya está asignada a otro. |
| `403 registro_deshabilitado` | `ALLOW_FIELD_REGISTRATION=false`. |
| `429 demasiados_registros` | Más de 60 por minuto. |

## Otras

| Ruta | Descripción |
|---|---|
| `GET /health` | `{ "ok": true, "hora": "…" }` para monitoreo. Sin autenticación. |

## Comprobar el contrato desde la app

[`tool/contract/contract_check.dart`](../tool/contract/contract_check.dart) usa el mismo `ApiClient` de la app contra un servidor real y verifica estos endpoints. Conviene ejecutarlo cada vez que se cambie el servidor o los modelos de la app.
