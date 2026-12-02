# 6. Despliegue

## Opción A: red local en la sede (recomendada para el piloto)

Un computador de la sede ejecuta el servidor y los celulares de los controladores se conectan por WiFi. No necesita internet.

### 1. Servidor

```bash
cd server
npm install
cp .env.example .env        # edite ADMIN_PASSWORD (mínimo 12 caracteres)
npm run start:env           # equivale a: node --env-file=.env src/index.js
```

Al arrancar, el servidor imprime las direcciones por las que lo alcanzarán los celulares, por ejemplo `http://192.168.1.39:3000`.

### 2. Red y cortafuegos

- El computador y los celulares deben estar en **la misma red** y la red no debe aislar a los clientes entre sí (algunos WiFi de invitados lo hacen).
- En Windows, la primera vez aparece el aviso del cortafuegos: **permita Node.js en redes privadas**. Si no apareció, abra el puerto manualmente (PowerShell como administrador):

```powershell
New-NetFirewallRule -DisplayName "Control de identidad" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow -Profile Private
```

- Use una IP fija (o reserva DHCP) para el computador del servidor, para que la dirección no cambie el día del examen.

### 3. Celulares

La app de **desarrollo** puede hablar con `http://` en la red local. Para instalar una versión de producción en los celulares se necesita HTTPS (ver opción B) o un cambio de configuración documentado abajo.

```bash
flutter devices                 # lista los celulares conectados por USB
flutter run -d <id-del-celular>
```

> Una compilación *release* de Android **no acepta `http://`**. Si el piloto es solo en red local y no hay certificado, ejecute la variante *debug* (como arriba) o configure HTTPS con un certificado interno.

## Opción B: producción con HTTPS

El servidor no maneja TLS por sí mismo: se coloca detrás de un proxy inverso. Ejemplo con **Caddy**, que obtiene y renueva el certificado solo:

```caddyfile
examen.ejemplo.edu.pe {
    reverse_proxy 127.0.0.1:3000 {
        flush_interval -1        # imprescindible para el tiempo real (SSE)
    }
}
```

Variables del servidor:

```ini
NODE_ENV=production
ADMIN_PASSWORD=<una-frase-larga-y-única>
HOST=127.0.0.1
COOKIE_SECURE=true
TRUST_PROXY=true
```

Con **nginx**, el bloque de la API necesita desactivar el búfer para que los eventos en vivo lleguen al instante:

```nginx
location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_buffering off;
    proxy_read_timeout 1h;
}
```

### Mantener el servidor encendido

Con **systemd** (Linux):

```ini
[Unit]
Description=Control de identidad
After=network.target

[Service]
WorkingDirectory=/opt/control-identidad/server
EnvironmentFile=/opt/control-identidad/server/.env
ExecStart=/usr/bin/node src/index.js
Restart=always
User=control

[Install]
WantedBy=multi-user.target
```

Cuando el servidor se reinicia, las sesiones de la comisión se pierden (hay que volver a entrar) pero **ningún dato**: todo está en SQLite.

## Copias de seguridad

La base es un solo archivo (`DB_PATH`, por defecto `server/data/control.db`) en modo WAL. Para copiarla **en caliente y de forma consistente**:

```bash
sqlite3 server/data/control.db ".backup 'respaldo-$(date +%H%M).db'"
```

Haga una copia antes de abrir, cada hora durante el examen y al cerrar. Guárdelas cifradas: contienen DNI y nombres.

## Capacidad

No se ha medido con carga real. Como referencia de diseño: un solo proceso, SQLite con índices en las consultas calientes y difusión SSE solo cuando hay paneles abiertos. Una sede con decenas de controladores y un puñado de paneles no debería tener problemas; **antes de un examen grande, haga una prueba de carga** con `node scripts/demo.js --ms 50` y varios paneles abiertos.

## iOS

La app incluye los permisos de cámara y NFC en `Info.plist` y un archivo `Runner.entitlements`, pero **iOS no se ha probado**. Para compilarla hace falta una cuenta de Apple Developer, activar la capacidad *Near Field Communication Tag Reading* en Xcode y vincular `Runner.entitlements` al destino. El identificador AID del DNIe (`A0000002471001`) ya está declarado.

## Lista de verificación del día del examen

- [ ] Servidor encendido, con IP fija y contraseña de la comisión definida.
- [ ] Padrón cargado y revisado (cantidad de postulantes, pabellones y aulas).
- [ ] Un código de acceso por controlador, entregado en privado, y probado desde su celular.
- [ ] Celulares con batería, NFC activado, **sin funda** y con permiso de cámara concedido.
- [ ] Copia de seguridad inicial hecha.
- [ ] Al menos un panel abierto en la sala de la comisión; sonido de alertas probado.
- [ ] Plan B para quien no pueda usar el DNIe (procedimiento manual con constancia).
- [ ] Una persona de la comisión asignada a revisar y resolver las alertas.
