# Manual de la comisión de admisión

Esta guía es para quien administra el examen desde el panel web.

## Entrar al panel

Abre la dirección del servidor en un navegador (por ejemplo `http://192.168.1.39:3000`) y escribe la contraseña de la comisión. La sesión dura 8 horas. Tras 5 intentos fallidos desde un mismo equipo, el acceso se bloquea 10 minutos.

El panel tiene tres secciones: **En vivo**, **Padrón** y **Controladores**.

## Preparar el examen

### 1. Crear el examen

En **Padrón → Crear un examen** escribe un nombre (por ejemplo «Admisión 2026-II, primera fecha») y, si quieres, la fecha. Cada examen tiene su propio padrón. El selector de la barra superior cambia entre exámenes.

### 2. Cargar el padrón

En **Padrón → Cargar padrón** elige un archivo CSV. El panel lo **revisa antes de importarlo** y te muestra cuántas filas son válidas y qué filas tienen problemas, con su número de línea. Recién al pulsar **Importar** se guarda.

Puedes volver a cargar el archivo cuantas veces quieras: los DNI que ya existen se **actualizan** y los nuevos se **agregan**. Los ingresos ya registrados no se pierden.

#### Formato del padrón

Un archivo CSV (Excel → *Guardar como* → «CSV UTF-8»). Acepta separador coma o punto y coma. El orden de las columnas no importa; las tildes y mayúsculas del encabezado tampoco.

| Columna | ¿Obligatoria? | Ejemplo | Notas |
|---|---|---|---|
| `dni` | Sí | `45678912` | 8 dígitos. Si Excel quitó un cero inicial, se vuelve a poner. |
| `apellidos` | Sí | `QUISPE MAMANI` | |
| `nombres` | Sí | `JUAN CARLOS` | |
| `pabellon` | Sí | `A` | |
| `aula` | Sí | `101` | |
| `carpeta` | Sí | `12` | El número del pupitre asignado. |
| `codigo` | No | `P26-00123` | Código de postulante. |
| `carrera` | No | `Medicina Humana` | |

```csv
dni,apellidos,nombres,pabellon,aula,carpeta,codigo,carrera
90000001,QUISPE MAMANI,JUAN CARLOS,A,101,1,P26-00001,Medicina Humana
90000002,HUAMAN RIOS,ANA MARIA,A,101,2,P26-00002,Derecho
```

La sección Padrón incluye un enlace para descargar una plantilla. Estos DNI son de ejemplo (no existen).

Se rechazan las filas con DNI que no tenga 8 dígitos, con algún campo obligatorio vacío o con un DNI repetido en el archivo (se conserva la primera).

### 3. Ver, agregar, editar y eliminar postulantes

En **Padrón → Postulantes del padrón** ves la lista completa, no solo lo que cargaste por CSV.

- **Buscar:** escribe un DNI, apellido o nombre. Con los filtros **Pabellón** y **Aula** ves una sola aula. La lista se pagina de 50 en 50.
- **Estado:** cada fila indica si el postulante **ya ingresó** y de dónde vino: sin etiqueta si lo cargó la comisión por CSV, **Manual** si lo agregaste aquí y **En sitio** si lo inscribió un controlador desde la app.
- **Agregar postulante:** abre un formulario. Escribe el DNI (8 dígitos), apellidos, nombres, pabellón, aula y carpeta. Al elegir el aula, el panel propone la **siguiente carpeta libre**. Carrera y código son opcionales.
- **Editar:** cambia los nombres, la carrera o la ubicación (pabellón, aula, carpeta). **El DNI no se puede cambiar**, porque con él se enlazan sus ingresos; si se escribió mal, elimina a la persona y agrégala de nuevo.
- **Eliminar:** solo si **nunca intentó ingresar**. Quien ya tiene intentos registrados aparece como «Con historial» y no se puede borrar: se conserva para la auditoría. La app pide confirmación antes de borrar.

Si cambias de aula a alguien, el plano y los totales de los paneles abiertos se actualizan solos. Una carpeta no puede tener dos postulantes: el panel avisa si ya está ocupada.

> Las ediciones hechas aquí **no dejan registro de quién las hizo**. Si varias personas administran el padrón, coordínense para no pisarse.

### 4. Decidir si los controladores pueden registrar postulantes

Los controladores tienen una opción **Registro** que inscribe en el padrón, leyendo su DNIe, a quien no figura. Es útil ante errores de inscripción de última hora, pero también es una puerta al padrón. Por eso:

- Cada alta queda con **quién** la hizo y **cuándo**, y se lista en **Padrón → Registrados en sitio desde la app**.
- Cuando uno de esos postulantes **ingresa**, aparece la alerta **Registrado en sitio desde la app**.
- Si prefieres que el padrón solo cambie desde este panel, **desactiva la función**: el administrador del servidor pone `ALLOW_FIELD_REGISTRATION=false` y reinicia. Los celulares la verán apagada la próxima vez que abran el inicio.
- Si cargas después un padrón que incluye a esa persona, deja de aparecer como registro en sitio.

### 5. Crear los controladores

En **Controladores** escribe un nombre (por ejemplo «Controlador A-101») y pulsa **Crear controlador**. Aparece su **código de acceso**:

- Se muestra **una sola vez**. Cópialo y entrégalo en privado.
- En la base de datos solo se guarda un resumen cifrado: no se puede recuperar después.
- Si un celular se pierde o un controlador deja el cargo, pulsa **Desactivar**: su código deja de funcionar al instante.

Entrégale también la dirección del servidor que aparece en el recuadro.

## Durante el examen: sección «En vivo»

### Cifras

- El número grande son los postulantes que **ya están dentro** sobre el total del padrón.
- A la derecha: **pendientes**, **redirigidos** (llegaron al aula equivocada), **denegados** y **observados** (admitidos con una alerta crítica; revísalos).
- La barra se divide en un tramo por **pabellón**, proporcional a su tamaño y relleno según cuántos ingresaron.

### Plano de carpetas

Cada aula es una matriz de pupitres; cada cuadro es una carpeta. Se actualiza solo cuando alguien ingresa.

| Forma | Significado |
|---|---|
| Cuadrado azul lleno | Dentro |
| Círculo rojo lleno | Dentro con observación |
| Círculo rojo hueco | Sin ingresar, con alerta crítica abierta |
| Cuadrado hueco | Pendiente |

Las formas se distinguen aunque no se vean bien los colores. Con muchos pabellones, usa los botones de arriba para ver solo uno.

### Alertas

Las alertas críticas aparecen primero, con barra roja; las advertencias, con barra ámbar. Cada una muestra quién, dónde, qué controlador lo registró, el motivo y la nota que escribió el controlador.

Para cerrarla: **Marcar como revisada**, escribe qué verificaste y qué decidiste, y **Guardar revisión**. La nota es obligatoria: deja constancia para la auditoría. Las alertas resueltas dejan de contarse pero siguen guardadas.

**Activar sonido** hace sonar un aviso cuando llega una alerta crítica (el navegador exige que lo actives tú).

| Alerta | Qué sugiere |
|---|---|
| Rostro no coincide con el chip | Posible suplantación. Acudir al aula. |
| DNI ya ingresó en otra aula | Dos personas con el mismo DNI, o un error de lectura. Verificar de inmediato. |
| DNI fuera del padrón | Persona no inscrita, o error en el padrón. |
| Ingreso denegado por el controlador | Revisar la nota. |
| Rostro dudoso / Sin comparación facial | Revisión a criterio; suele ser mala luz. |
| DNI vencido | Decidir según el reglamento del examen. |
| Nombre distinto al del padrón | Revisar el padrón (puede ser un error de digitación). |
| Registrado en sitio desde la app | Quien ingresa no estaba en el padrón de la comisión: lo inscribió un controlador. Confirmar que estaba autorizado (ver la lista en Padrón). |

### Buscar un postulante

La casilla **Buscar DNI o apellido** muestra el pabellón, aula y carpeta de un postulante y si ya ingresó. Útil para atender consultas en la puerta.

### Si el panel dice «Sin conexión, reintentando»

El panel perdió la conexión con el servidor. Se reconecta solo; al volver recarga todo el estado. Si no vuelve, revisa que el servidor siga encendido.

## Después del examen

- Revisa que no queden alertas críticas abiertas.
- Haz una copia de seguridad de la base de datos (ver [despliegue](06-despliegue.md#copias-de-seguridad)).
- Aplica el plazo de retención de datos que defina la institución ([privacidad](05-privacidad-y-seguridad.md)).
