# Manual del controlador de aula

Esta guía es para quien verifica a los postulantes en la puerta del aula con la app móvil.

## Antes de empezar

- El celular debe tener **NFC activado** (Ajustes → busca «NFC»).
- **Quita la funda** si es gruesa: bloquea la lectura de la tarjeta.
- Conéctate a la **WiFi del examen**, la misma que usa el servidor.
- La comisión te entrega: la **dirección del servidor** y tu **código de acceso personal** (formato `XXXX-XXXX-XXXX`). No lo compartas: todo lo que registres queda a tu nombre.

## 1. Conectar la app (una sola vez)

1. Abre **Control DNIe**.
2. Escribe la dirección del servidor (por ejemplo `192.168.1.39:3000`) y tu código de acceso.
3. Pulsa **Conectar**. Si el código es inválido o fue desactivado, pídele uno nuevo a la comisión.

## 2. Elegir tu aula

Selecciona el **examen**, el **pabellón** y el **aula** donde estás. Todo lo que verifiques se compara con esa aula: quien llegue a otra será redirigido a la suya. Puedes cambiarla después desde el menú ⋮ → *Cambiar de aula*.

## 3. Las dos opciones

La pantalla de inicio tiene dos botones:

| Opción | Para qué sirve |
|---|---|
| **Asistencia** | Verificar a quien llega: identidad, aula y carpeta. Es lo que harás casi siempre. |
| **Registro** | Inscribir en el padrón a quien **no figura** en él. Ver [más abajo](#4-registrar-a-quien-no-figura-en-el-padrón). |

Si la comisión desactivó el registro, ese botón aparece apagado.

## Asistencia: verificar a un postulante

### Paso 1. Escanear el reverso

Pulsa **Asistencia** y apunta la cámara a las **3 líneas con `<<<`** del reverso del DNIe, dentro del recuadro verde. Se leen solas cuando son correctas.

Consejos: buena luz, sin reflejos sobre la tarjeta, la tarjeta plana y sin cubrir con el dedo. Si no logra leer, toca **Escribir datos** y escribe el DNI (8 dígitos) y las fechas de nacimiento y de caducidad.

### Paso 2. Acercar el DNIe

Apoya la tarjeta en el **centro de la parte trasera** del celular y **no la muevas** hasta que la app te avise. La lectura tarda unos segundos; la foto es lo más lento. Si se corta, la app lo reintenta sola hasta 3 veces: vuelve a acercar la tarjeta sin moverla.

### Paso 3. Foto del postulante

Fotografía a la persona **de frente, centrada en el óvalo**, sin gorra ni lentes oscuros y con buena luz. Si sale mal, podrás **repetir la foto** en el paso siguiente.

### Paso 4. Decidir

La pantalla muestra una **banda de color** con el veredicto:

| Banda | Qué significa | Qué haces |
|---|---|---|
| **Azul** «Identidad verificada» | El rostro coincide con la foto del chip y está en su aula. | Pulsa **Admitir** y dile su carpeta. |
| **Amarilla** «Rostro dudoso» | Se parece pero no es concluyente. | Compara las dos fotos con atención. Admite o deniega según tu criterio. |
| **Amarilla** «Está en el aula equivocada» | Le toca otra aula. | Pulsa **Registrar redirección** y muéstrale el pabellón, el aula y la carpeta que aparecen en grande. |
| **Roja** «El rostro NO coincide» | Posible suplantación. | **Deniega** y avisa a la comisión. Si decides admitirlo, la app te pide una nota y queda **observado**. |
| **Roja** «El DNI no figura en el padrón» | No está inscrito en este examen. | Pulsa **Denegar ingreso**. |

Debajo de la banda ves las **dos fotos lado a lado**, la **similitud** y avisos adicionales: ya ingresó antes, nombres distintos, DNI vencido.

**Cuando la app pide una nota**, escribe qué observaste y por qué decides así. Es obligatoria al denegar a un postulante empadronado y al admitir con una alerta roja; queda a disposición de la comisión.

### Paso 5. Resultado

Una pantalla grande te dice el resultado y la carpeta. Pulsa **Siguiente postulante** para continuar.

## 4. Registrar a quien no figura en el padrón

Úsalo cuando alguien llega con su DNIe y **no está en el padrón** (la app te lo dice al verificarlo: «El DNI no figura en el padrón»), y la comisión autorizó inscribirlo.

1. En el inicio pulsa **Registro**.
2. Escanea el reverso y acerca el DNIe, igual que en Asistencia. Los **nombres se toman del chip**: no se escriben a mano.
3. Si la persona **ya figuraba**, la app te muestra su pabellón, aula y carpeta y no registra nada.
4. Si **no figura**, aparece el formulario: la foto del chip y sus nombres, para que confirmes que es la persona. Revisa el **pabellón, el aula y la carpeta** (se propone tu aula y la siguiente carpeta libre) y, si quieres, la carrera.
5. Pulsa **Registrar en el padrón**. Verás su ubicación en grande.
6. Después pasa por **Asistencia** para verificar su rostro y dejarlo ingresar.

Si la carpeta que elegiste ya está ocupada, la app te lo avisa y propone otra. Si se corta el WiFi, reintenta: no se duplica el registro.

> **Importante:** todo registro queda a tu nombre y **la comisión lo ve**. Cuando esa persona ingrese por Asistencia, la comisión recibirá una alerta para revisarlo. Registra solo a quien la comisión autorizó.

## Casos especiales

| Situación | Qué hacer |
|---|---|
| «El chip no aceptó los datos de la MRZ» | El DNI o las fechas leídas no son los de la tarjeta. Pulsa **Escanear de nuevo** o escríbelos a mano. |
| La lectura NFC falla varias veces | Quita la funda, prueba con el otro lado del celular, centra la tarjeta y no la muevas. Si el chip está dañado, **avisa a la comisión**: se necesita verificación manual con constancia. |
| «No se detectó un rostro» | Acércate, enfoca la cara de frente y mejora la luz. |
| «Hay varias personas en la foto» | Encuadra solo al postulante. |
| Se pierde el WiFi al registrar | Pulsa **Reintentar envío**. No se duplica el registro. |
| Escaneaste la tarjeta equivocada | Pulsa **Cancelar sin registrar**: no queda nada guardado. |

## Buenas prácticas

- **No confíes ciegamente en la máquina.** Un «coincide» no reemplaza tu observación; un «no coincide» no es una acusación: puede ser mala luz o una foto muy antigua. Por eso decides tú.
- Si dudas, **deniega o consulta a la comisión**, y deja una nota clara.
- Protege tu celular y tu código. Si lo pierdes, avisa de inmediato para que lo desactiven.
