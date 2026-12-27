import { apiRequest } from "./api";

export function getPrescriptions() {
  return apiRequest("/api/prescriptions", { method: "GET" });
}

export function createPrescription(data) {
  return apiRequest("/api/prescriptions", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updatePrescription(prescriptionId, data) {
  if (!prescriptionId) {
    throw new Error("Prescription ID is required.");
  }

  return apiRequest(`/api/prescriptions/${prescriptionId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deletePrescription(prescriptionId) {
  if (!prescriptionId) {
    throw new Error("Prescription ID is required.");
  }

  return apiRequest(`/api/prescriptions/${prescriptionId}`, {
    method: "DELETE",
  });
}
