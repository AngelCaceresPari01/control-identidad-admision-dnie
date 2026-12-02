# 1. Visión y alcance

## El problema

En los exámenes de admisión de las universidades públicas existe la **suplantación de postulantes**: una persona rinde el examen en lugar de otra. Las variantes más comunes son:

| Variante | Cómo ocurre | Qué la delata |
|---|---|---|
| **Reemplazo** | Otra persona, con el DNI del postulante, ingresa y rinde en su lugar. | El rostro no coincide con la foto del documento. |
| **Doble ingreso** | El mismo DNI aparece en dos aulas distintas. | Dos registros del mismo DNI en aulas diferentes. |
| **Persona no inscrita** | Alguien ingresa sin figurar en el padrón. | El DNI no está en el padrón. |
| **Aula equivocada o cambio de carpeta** | Un postulante se sienta donde no le corresponde. | La ubicación leída no coincide con la asignada. |
| **Documento alterado** | Un DNI físico falsificado o con la foto cambiada. | Los datos del **chip** (que no se puede editar como el plástico) no coinciden con lo impreso. |

La revisión manual con la vista es lenta, depende del cansancio y la atención del controlador, y no deja registro que la comisión pueda auditar.

## La solución

Dos sistemas que trabajan juntos:

1. **App móvil para el controlador de aula.** Lee el chip del DNIe por NFC (nombres y fotografía firmados por RENIEC), compara esa foto con el rostro de la persona que tiene delante y consulta el padrón para confirmar que está en su aula y carpeta. El controlador toma la decisión final con toda la información a la vista.
2. **Panel web para la comisión de admisión.** Carga el padrón, muestra en tiempo real cuántos ingresaron por pabellón y aula, y reúne las alertas de casos sospechosos para que la comisión las revise y deje constancia.

## Principios de diseño

- **El humano decide.** El sistema recomienda y alerta; el controlador admite o deniega. Un rostro que no coincide no bloquea automáticamente: exige una nota si se admite igual.
- **Lo biométrico no sale del celular.** Las fotos y los vectores faciales se procesan y se descartan en el teléfono. El servidor solo guarda la puntuación de similitud. Ver [privacidad](05-privacidad-y-seguridad.md).
- **El servidor es la autoridad** sobre el padrón, los ingresos y las alertas; la app es un cliente.
- **Todo deja rastro.** Cada verificación queda registrada con quién, dónde, cuándo y por qué, para auditoría posterior.
- **Funciona sin internet externo.** Basta una red local entre el servidor y los celulares.

## Alcance de este prototipo

**Incluido**

- Lectura del DNIe peruano por NFC (BAC con los datos de la MRZ) y de la foto JPEG2000 del chip.
- Escaneo de la MRZ con la cámara y entrada manual como alternativa.
- Comparación facial en el dispositivo (MobileFaceNet) con umbrales configurables.
- Reglas de decisión, notas obligatorias y alertas con severidad.
- Panel en tiempo real con plano de carpetas, resumen por pabellón, alertas, búsqueda y gestión de controladores.
- Carga del padrón por CSV con validación y vista previa.

**Fuera de alcance** (ver [limitaciones y hoja de ruta](07-roadmap-y-limitaciones.md))

- Verificación criptográfica de la autenticidad del chip (Passive/Active Authentication).
- Detección de ataques de presentación (foto o video frente a la cámara).
- Modo sin conexión con sincronización posterior.
- Integración con los sistemas de inscripción de la universidad.

## Cómo medir si funciona

Estas metas son **propuestas para un piloto**; no se han medido todavía.

| Indicador | Meta propuesta |
|---|---|
| Tiempo por postulante, de MRZ a decisión | menos de 20 segundos |
| Falsos rechazos (persona legítima marcada como no coincide) | menos de 3 % tras calibrar umbrales |
| Suplantaciones detectadas en pruebas simuladas | cercano a 100 % con rostros distintos |
| Lecturas NFC exitosas al primer intento | más de 90 % |
