export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** Llama a la API de la comisión. Una respuesta 401 avisa al resto del panel para volver al login. */
export async function api(path, { method = 'GET', body, csv } = {}) {
  let res;
  try {
    res = await fetch('/api' + path, {
      method,
      credentials: 'same-origin',
      headers: csv !== undefined ? { 'Content-Type': 'text/csv' } : body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: csv !== undefined ? csv : body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'sin_red', 'No hay conexión con el servidor');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && path !== '/admin/login') window.dispatchEvent(new Event('sesion-expirada'));
  if (!res.ok) throw new ApiError(res.status, data.error, data.message ?? `Error ${res.status}`);
  return data;
}
