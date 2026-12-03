/**
 * Empuja a todos los paneles abiertos el resumen actualizado y, si lo hay,
 * el ingreso recién registrado con sus alertas nuevas.
 */
export function broadcast(store, hub, examId, { checkinId = null, alertIds = [], resolvedAlertId = null, padronCambio = false, now = new Date() } = {}) {
  if (hub.count() === 0) return; // nadie mirando: no gastar consultas
  const payload = { summary: store.summary(examId, now), checkin: null, alertas: [], alertaResuelta: resolvedAlertId, padronCambio };
  if (checkinId) {
    payload.checkin = store.recentCheckins(examId, 20).find((c) => c.id === checkinId) ?? null;
    if (alertIds.length) {
      payload.alertas = store.listAlerts(examId, { open: true, limit: 100 }).filter((a) => alertIds.includes(a.id));
    }
  }
  hub.publish(examId, 'update', payload);
}
