import { apiRequest } from "./api";

export function getAppointments() {
  return apiRequest("/api/appointments", {
    method: "GET",
  });
}

export function requestAppointment({ scheduled_at, duration_minutes = 30, reason = null }) {
  return apiRequest("/api/appointments", {
    method: "POST",
    body: JSON.stringify({
      scheduled_at,
      duration_minutes,
      reason: reason?.trim() || null,
    }),
  });
}

export function respondToAppointment(appointmentId, { action, proposed_at = null, note = null }) {
  return apiRequest(`/api/appointments/${encodeURIComponent(appointmentId)}/respond`, {
    method: "POST",
    body: JSON.stringify({
      action,
      proposed_at: proposed_at || null,
      note: note?.trim() || null,
    }),
  });
}
