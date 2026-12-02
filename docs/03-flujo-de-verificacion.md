# 3. Flujo de verificación y reglas de decisión

## Secuencia

```mermaid
sequenceDiagram
  autonumber
  actor Ctl as Controlador
  participant App as App móvil
  participant Chip as DNIe (NFC)
  participant Srv as Servidor
  participant Web as Panel

  Ctl->>App: Verificar postulante
  App->>App: Escanea la MRZ del reverso (OCR + dígitos de control)
  App->>Chip: BAC con DNI + fecha de nacimiento + caducidad
  Chip-->>App: Nombres (DG1) y foto (DG2)
  App->>Srv: POST /lookup {dni}
  Srv-->>App: Aula, pabellón y carpeta asignados · ¿ya ingresó?
  App->>Ctl: Foto del postulante
  App->>App: Compara rostro del chip vs rostro en vivo (en el teléfono)
  App->>Ctl: Veredicto y acciones permitidas
  Ctl->>App: Admitir / Redirigir / Denegar (+ nota si hace falta)
  App->>Srv: POST /checkins {dni, similitud, decisión, nota, client_id}
  Srv->>Srv: Aplica las reglas, guarda el ingreso y crea alertas
  Srv-->>App: Estado final y ubicación
  Srv--)Web: event: update (resumen, ingreso, alertas)
```

Las imágenes (foto del chip y foto en vivo) **no viajan** en ningún paso.

## Paso a paso para el controlador

1. **Escanear el reverso.** La cámara lee las 3 líneas de la MRZ y solo continúa si los dígitos de control cuadran, así un error de lectura nunca llega al chip. Si no logra leer, «Escribir datos» permite teclear DNI y fechas.
2. **Acercar el DNIe** al centro de la parte trasera del celular y no moverlo. La app reintenta hasta 3 veces si la conexión se corta.
3. **Consulta al padrón.** La app muestra a qué aula y carpeta corresponde. Si el DNI no figura, el flujo termina ahí con la única opción de denegar.
4. **Foto del postulante** (cámara trasera, de frente, con buena luz). Se puede repetir o, en último caso, omitir.
5. **Decisión.** La pantalla muestra una banda de color con el veredicto, las dos fotos, la similitud y los avisos.
6. **Resultado.** Pantalla grande con el estado y la carpeta o el aula a la que debe ir.

## Qué se compara con qué

| Comprobación | Fuente A | Fuente B |
|---|---|---|
| Rostro | Foto del **chip** (firmada por RENIEC) | Foto en **vivo** del postulante |
| Aula | Aula del **padrón** | Aula donde está el controlador |
| Identidad documental | Datos del **chip** | Datos del **padrón** (nombres) |
| Vigencia | Fecha de caducidad del **chip** | Fecha de hoy (hora de Perú) |
| Doble ingreso | Ingresos previos del DNI | Aula actual |

## Similitud facial y umbrales

La similitud es el **coseno entre dos vectores de 192 dimensiones** (de -1 a 1; más alto = más parecido). Los umbrales por defecto se configuran en el servidor (`FACE_MATCH_THRESHOLD`, `FACE_REJECT_THRESHOLD`) y la app los descarga al conectarse:

| Similitud | Veredicto | Qué ofrece la app |
|---|---|---|
| `>= 0.50` | **Coincide** | Admitir (recomendado). |
| `0.30` a `< 0.50` | **Dudoso** | Admitir o denegar a criterio del controlador. Queda una advertencia para la comisión. |
| `< 0.30` | **No coincide** | Denegar (recomendado). Admitir exige nota y queda **observado**. |
| sin comparación | **No disponible** | Admitir o denegar; queda una advertencia. |

> **Los umbrales son un punto de partida.** Siguen la guía del paquete de reconocimiento facial, pensada para fotos de buena calidad. La foto del chip es pequeña y de baja resolución, y la iluminación de un salón varía. **Hay que calibrarlos con un piloto** (personas reales con su propio DNIe) antes de confiar en ellos. Ver [limitaciones](07-roadmap-y-limitaciones.md).

## Estados de un ingreso

| Estado | Significado | ¿Cuenta como «ingresó»? |
|---|---|---|
| `ADMITIDO` | Identidad verificada y en su aula. | Sí |
| `OBSERVADO` | El controlador lo admitió pese a una bandera **crítica** (con nota). | Sí |
| `REDIRIGIDO` | Identidad verificada, pero le corresponde otra aula. | No |
| `DENEGADO` | No ingresa. | No |

## Banderas y alertas

Cada verificación puede generar banderas. Las de severidad `warning` y `critical` crean una **alerta** en el panel; las `info` solo quedan en el registro.

| Código | Severidad | Cuándo |
|---|---|---|
| `NO_EMPADRONADO` | crítica | El DNI no figura en el padrón. Nunca se admite. |
| `ROSTRO_NO_COINCIDE` | crítica | Similitud menor al umbral de rechazo. |
| `INGRESO_DUPLICADO` | crítica | El DNI ya ingresó en **otra** aula. |
| `DENEGADO_POR_CONTROLADOR` | crítica | El controlador denegó el ingreso. |
| `ROSTRO_DUDOSO` | advertencia | Similitud entre ambos umbrales. |
| `SIN_COMPARACION_FACIAL` | advertencia | No hubo comparación automática. |
| `CHIP_NO_VERIFICADO` | advertencia | Los datos no se leyeron del chip. |
| `DNI_VENCIDO` | advertencia | La fecha de caducidad ya pasó. |
| `NOMBRE_NO_COINCIDE` | advertencia | Los nombres del chip difieren de los del padrón. |
| `AULA_INCORRECTA` | info | Está en un aula que no le corresponde (se le redirige). |
| `REINGRESO` | info | Vuelve a entrar a la **misma** aula (por ejemplo, tras ir al baño). |

`AULA_INCORRECTA` y `REINGRESO` no generan alerta a propósito: son situaciones normales y, en un examen grande, inundarían el panel. La cantidad de redirigidos sí aparece como cifra.

## Reglas que el servidor hace cumplir

Aunque la app ya limita las opciones, el servidor valida todo y responde `422` si algo no cuadra:

1. Un DNI que no está en el padrón termina siempre en `DENEGADO`.
2. **No se puede admitir en un aula que no es la asignada** (`decision_invalida`): solo redirigir o denegar.
3. **No se puede redirigir** a quien ya está en su aula.
4. **Se exige una nota** (`nota_requerida`) al denegar a un postulante empadronado, al admitir con una bandera crítica y cuando los datos no vienen del chip.
5. Un `client_id` repetido devuelve el resultado anterior sin crear otro registro.

## Ejemplos

| Situación | Resultado |
|---|---|
| En su aula, similitud 0.82 | `ADMITIDO`, sin alertas |
| En su aula, similitud 0.41 | `ADMITIDO` + advertencia `ROSTRO_DUDOSO` |
| En su aula, similitud 0.10, el controlador lo admite con nota | `OBSERVADO` + alerta crítica `ROSTRO_NO_COINCIDE` |
| En su aula, similitud 0.10, el controlador deniega con nota | `DENEGADO` + alertas críticas `ROSTRO_NO_COINCIDE` y `DENEGADO_POR_CONTROLADOR` |
| En el Pabellón B, le toca el A | `REDIRIGIDO` (la app muestra pabellón, aula y carpeta correctos) |
| Mismo DNI en dos aulas distintas | Alerta crítica `INGRESO_DUPLICADO` en el segundo intento |
| DNI fuera del padrón | `DENEGADO` + alerta crítica `NO_EMPADRONADO` |
