/**
 * Difusión en tiempo real con Server-Sent Events (SSE): una conexión HTTP
 * unidireccional por panel abierto, sin librerías ni WebSockets.
 */
export class Hub {
  /** @type {Map<number, Set<import('express').Response>>} */
  #clients = new Map();
  #timer = null;

  subscribe(examId, res) {
    if (!this.#clients.has(examId)) this.#clients.set(examId, new Set());
    this.#clients.get(examId).add(res);
    this.#ensureHeartbeat();
    return () => {
      const set = this.#clients.get(examId);
      set?.delete(res);
      if (set?.size === 0) this.#clients.delete(examId);
      if (this.#clients.size === 0 && this.#timer) {
        clearInterval(this.#timer);
        this.#timer = null;
      }
    };
  }

  send(res, event, data) {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  publish(examId, event, data) {
    for (const res of this.#clients.get(examId) ?? []) this.send(res, event, data);
  }

  count() {
    let n = 0;
    for (const set of this.#clients.values()) n += set.size;
    return n;
  }

  #ensureHeartbeat() {
    if (this.#timer) return;
    // Un comentario SSE cada 20 s evita que proxies y navegadores cierren la conexión inactiva.
    this.#timer = setInterval(() => {
      for (const set of this.#clients.values()) for (const res of set) res.write(': ping\n\n');
    }, 20_000);
    this.#timer.unref();
  }
}
