import { apiRequest } from "./api";

export function getPatientActiveAssignment() {
  return apiRequest("/api/patients/me/assignment", { method: "GET" });
}

export function endAssignment(assignmentId, endedAt = null) {
  if (!assignmentId) {
    throw new Error("Assignment ID is required.");
  }

  return apiRequest(`/api/assignments/${assignmentId}/end`, {
    method: "PATCH",
    body: JSON.stringify(endedAt ? { ended_at: endedAt } : {}),
  });
}
