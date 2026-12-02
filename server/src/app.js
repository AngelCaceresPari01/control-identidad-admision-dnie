import express from 'express';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RateLimiter, SessionStore, hashToken, parseCookies } from './auth.js';
import { HttpError, errorHandler } from './http.js';
import { Hub } from './realtime.js';
import { adminRoutes } from './routes/admin.js';
import { fieldRoutes } from './routes/field.js';

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');

/**
 * Crea la aplicación Express. Todas las dependencias se inyectan para poder
 * probarla con una base en memoria y un reloj falso.
 */
export function createApp({ store, config, clock = () => new Date() }) {
  const app = express();
  const hub = new Hub();
  const sessions = new SessionStore(config.sessionHours * 3600_000);
  const loginLimiter = new RateLimiter({ max: 5, windowMs: 10 * 60_000 });
  const tokenLimiter = new RateLimiter({ max: 20, windowMs: 5 * 60_000 });
  const lookupLimiter = new RateLimiter({ max: 120, windowMs: 60_000 });
  const registerLimiter = new RateLimiter({ max: 60, windowMs: 60_000 });

  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', 1);

  // Cabeceras de seguridad. El panel no usa scripts ni estilos en línea ni recursos externos.
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; " +
        "frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
    });
    next();
  });

  // ───────── Autenticación ─────────
  const adminSid = (req) => {
    const sid = parseCookies(req.headers.cookie).sid;
    return sid && sessions.isValid(sid) ? sid : null;
  };

  const requireAdmin = (req, _res, next) => {
    const sid = adminSid(req);
    if (!sid) return next(new HttpError(401, 'no_autenticado', 'Inicia sesión como comisión de admisión'));
    req.sid = sid;
    next();
  };

  const requireController = (req, _res, next) => {
    const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
    if (!m) return next(new HttpError(401, 'no_autenticado', 'Falta el código de acceso del controlador'));
    if (tokenLimiter.blocked(req.ip)) {
      return next(new HttpError(429, 'demasiados_intentos', 'Demasiados intentos fallidos. Espera unos minutos.'));
    }
    const ctl = store.findControllerByHash(hashToken(m[1]));
    if (!ctl || !ctl.active) {
      tokenLimiter.add(req.ip);
      return next(new HttpError(401, 'codigo_invalido', 'Código de acceso inválido o desactivado'));
    }
    store.touchController(ctl.id, clock());
    req.controller = ctl;
    next();
  };

  const requireAny = (req, res, next) => (adminSid(req) ? next() : requireController(req, res, next));

  // ───────── API ─────────
  const api = express.Router();
  api.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  api.use(express.json({ limit: '200kb' }));
  api.get('/health', (_req, res) => res.json({ ok: true, hora: clock().toISOString() }));
  api.use(adminRoutes({ store, config, hub, clock, sessions, loginLimiter, requireAdmin }));
  api.use(fieldRoutes({ store, config, hub, clock, requireController, requireAny, lookupLimiter, registerLimiter }));
  api.use((_req, _res, next) => next(new HttpError(404, 'no_encontrado', 'Ruta no encontrada')));
  app.use('/api', api);

  // ───────── Panel web (archivos estáticos) ─────────
  app.use(express.static(publicDir, { index: 'index.html', maxAge: 0 }));

  app.use(errorHandler);
  app.locals.hub = hub;
  return app;
}
