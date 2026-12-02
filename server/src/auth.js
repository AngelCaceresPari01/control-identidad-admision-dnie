import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// Sin 0/O/1/I para evitar confusiones al teclear el código en el celular.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Código de acceso del controlador: 12 caracteres (~60 bits), formato XXXX-XXXX-XXXX. */
export function newControllerToken() {
  let s = '';
  for (let i = 0; i < 12; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s.match(/.{4}/g).join('-');
}

export const normalizeToken = (t) => String(t ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Solo se guarda el hash: el código en claro se muestra una única vez al crearlo. */
export const hashToken = (t) => createHash('sha256').update(normalizeToken(t)).digest('hex');

/** Comparación en tiempo constante (compara hashes para igualar longitudes). */
export function safeEqual(a, b) {
  const ha = createHash('sha256').update(String(a)).digest();
  const hb = createHash('sha256').update(String(b)).digest();
  return timingSafeEqual(ha, hb);
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

/** Sesiones de la comisión, en memoria (al reiniciar el servidor hay que volver a entrar). */
export class SessionStore {
  #sessions = new Map();
  constructor(ttlMs) {
    this.ttlMs = ttlMs;
  }
  create(now = Date.now()) {
    const id = randomBytes(32).toString('base64url');
    this.#sessions.set(id, now + this.ttlMs);
    return id;
  }
  isValid(id, now = Date.now()) {
    const exp = this.#sessions.get(id);
    if (!exp) return false;
    if (exp < now) {
      this.#sessions.delete(id);
      return false;
    }
    return true;
  }
  destroy(id) {
    this.#sessions.delete(id);
  }
}

/** Ventana deslizante en memoria: máximo `max` eventos por `windowMs` y clave. */
export class RateLimiter {
  #hits = new Map();
  constructor({ max, windowMs }) {
    this.max = max;
    this.windowMs = windowMs;
  }
  #prune(key, now) {
    const list = (this.#hits.get(key) ?? []).filter((t) => t > now - this.windowMs);
    if (list.length) this.#hits.set(key, list);
    else this.#hits.delete(key);
    return list;
  }
  blocked(key, now = Date.now()) {
    return this.#prune(key, now).length >= this.max;
  }
  add(key, now = Date.now()) {
    const list = this.#prune(key, now);
    list.push(now);
    this.#hits.set(key, list);
  }
  reset(key) {
    this.#hits.delete(key);
  }
}
