import { randomBytes } from 'node:crypto';

const num = (v, def) => (v === undefined || v === '' ? def : Number(v));

/**
 * Lee la configuración desde variables de entorno.
 * @param {Record<string, string | undefined>} env
 */
export function loadConfig(env = process.env) {
  const production = env.NODE_ENV === 'production';

  let adminPassword = env.ADMIN_PASSWORD;
  let adminPasswordGenerated = false;
  if (!adminPassword) {
    if (production) {
      throw new Error('ADMIN_PASSWORD es obligatorio cuando NODE_ENV=production');
    }
    // En desarrollo se genera una contraseña aleatoria y se muestra al arrancar.
    adminPassword = randomBytes(9).toString('base64url');
    adminPasswordGenerated = true;
  }
  if (production && adminPassword.length < 12) {
    throw new Error('ADMIN_PASSWORD debe tener al menos 12 caracteres en producción');
  }

  const thresholds = {
    // Similitud coseno >= match → rostro coincide.
    match: num(env.FACE_MATCH_THRESHOLD, 0.5),
    // Similitud coseno < reject → rostro NO coincide (alerta crítica).
    reject: num(env.FACE_REJECT_THRESHOLD, 0.3),
  };
  const okRange = (x) => Number.isFinite(x) && x >= -1 && x <= 1;
  if (!okRange(thresholds.match) || !okRange(thresholds.reject) || thresholds.reject >= thresholds.match) {
    throw new Error('Umbrales faciales inválidos: se exige -1 <= FACE_REJECT_THRESHOLD < FACE_MATCH_THRESHOLD <= 1');
  }

  return {
    production,
    port: num(env.PORT, 3000),
    host: env.HOST ?? '0.0.0.0',
    dbPath: env.DB_PATH ?? 'data/control.db',
    adminPassword,
    adminPasswordGenerated,
    // Poner COOKIE_SECURE=true cuando el sitio se sirve por HTTPS.
    cookieSecure: env.COOKIE_SECURE === 'true',
    // TRUST_PROXY=true si hay un proxy inverso (nginx, Caddy) delante.
    trustProxy: env.TRUST_PROXY === 'true',
    sessionHours: num(env.SESSION_HOURS, 8),
    // ALLOW_FIELD_REGISTRATION=false impide que los controladores den de alta postulantes desde la app.
    allowFieldRegistration: env.ALLOW_FIELD_REGISTRATION !== 'false',
    thresholds,
  };
}
