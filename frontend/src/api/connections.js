import { apiRequest } from "./api";

export const sendConnectionRequest = (email) =>
  apiRequest("/api/connection-requests", { method: "POST", body: JSON.stringify({ email }) });

export const getConnectionRequests = () => apiRequest("/api/patients/me/connection-requests");

export const answerConnectionRequest = (id, action) =>
  apiRequest(`/api/patients/me/connection-requests/${id}`, {
    method: "POST",
    body: JSON.stringify({ action }),
  });
