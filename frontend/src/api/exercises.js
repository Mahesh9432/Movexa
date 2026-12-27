import { apiRequest } from "./api";

export function getExercises() {
  return apiRequest("/api/exercises", { method: "GET" });
}

export function createExercise(data) {
  return apiRequest("/api/exercises", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export function updateExercise(exerciseId, data) {
  if (!exerciseId) {
    throw new Error("Exercise ID is required.");
  }

  return apiRequest(`/api/exercises/${exerciseId}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export function deleteExercise(exerciseId) {
  if (!exerciseId) {
    throw new Error("Exercise ID is required.");
  }

  return apiRequest(`/api/exercises/${exerciseId}`, {
    method: "DELETE",
  });
}