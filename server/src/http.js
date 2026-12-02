export class HttpError extends Error {
  /**
   * @param {number} status
   * @param {string} code  código estable, legible por máquina
   * @param {string} message  texto en español para el usuario
   */
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const invalid = (code, message) => new HttpError(422, code, message);
export const notFound = (what = 'Recurso') => new HttpError(404, 'no_encontrado', `${what} no encontrado`);

/** Convierte un parámetro de ruta en id entero positivo o responde 404. */
export function parseId(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1) throw notFound();
  return n;
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, message: err.message });
  }
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'demasiado_grande', message: 'La solicitud es demasiado grande' });
  }
  if (err?.type === 'entity.parse.failed' || err instanceof SyntaxError) {
    return res.status(400).json({ error: 'json_invalido', message: 'El cuerpo de la solicitud no es JSON válido' });
  }
  console.error(err);
  return res.status(500).json({ error: 'error_interno', message: 'Error interno del servidor' });
}
