import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  AlertTriangle,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Dumbbell,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Video,
  X,
} from "lucide-react";

import { clearApiCache } from "../../api/api";
import { getPhysiotherapistPatients } from "../../api/dashboard";
import { getExercises } from "../../api/exercises";
import {
  createPrescription,
  deletePrescription,
  getPrescriptions,
  updatePrescription,
} from "../../api/prescriptions";
import { getPhysiotherapistProfile } from "../../api/profile";
import ExerciseVideo from "../../components/common/ExerciseVideo";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import ExerciseForm from "./ExerciseForm";

function getList(response, key) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.[key])) return response[key];
  return [];
}

function formatDate(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function getInitials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "PT"
  );
}

function Field({ label, children }) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-bold text-[#0F2742]">{label}</label>
      {children}
    </div>
  );
}

export default function Prescriptions({ onLogout, onNavigate }) {
  const [patients, setPatients] = useState([]);
  const [exercises, setExercises] = useState([]);
  const [prescriptions, setPrescriptions] = useState([]);
  const [physiotherapistId, setPhysiotherapistId] = useState("");
  const [verificationStatus, setVerificationStatus] = useState("UNKNOWN");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [submitError, setSubmitError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const [isAdding, setIsAdding] = useState(false);
  const [exerciseFormMode, setExerciseFormMode] = useState(null);
  const [expandedItemId, setExpandedItemId] = useState(null);
  const [searchQuery, setSearchQuery] = useState("");

  const [editingRxId, setEditingRxId] = useState(null);
  const [editSets, setEditSets] = useState("");
  const [editReps, setEditReps] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyRxId, setBusyRxId] = useState(null);

  const [patientId, setPatientId] = useState("");
  const [exerciseId, setExerciseId] = useState("");
  const [sets, setSets] = useState("3");
  const [reps, setReps] = useState("12");

  const loadData = useCallback(
    async ({ preferredExerciseId = null, bypassCache = false } = {}) => {
      if (bypassCache) {
        clearApiCache();
        setRefreshing(true);
      }
      setError("");
      try {
        const [
          patientResponse,
          exerciseResponse,
          prescriptionResponse,
          profileResponse,
        ] = await Promise.all([
          getPhysiotherapistPatients(),
          getExercises(),
          getPrescriptions(),
          getPhysiotherapistProfile(),
        ]);

        const patientList = getList(patientResponse, "patients");
        const exerciseList = getList(exerciseResponse, "exercises");
        const prescriptionList = getList(prescriptionResponse, "prescriptions");

        setPatients(patientList);
        setExercises(exerciseList);
        setPrescriptions(prescriptionList);

        const profileId = profileResponse?.profile?.id;
        if (!profileId) {
          throw new Error(
            "Your physiotherapist profile ID could not be loaded. Please refresh your profile."
          );
        }

        setPhysiotherapistId(profileId);
        setVerificationStatus(
          String(
            profileResponse?.profile?.verification_status || "UNKNOWN"
          ).toUpperCase()
        );

        setPatientId((current) => {
          if (current && patientList.some((p) => p.patient_id === current)) {
            return current;
          }
          return patientList[0]?.patient_id || "";
        });

        setExerciseId((current) => {
          if (
            preferredExerciseId &&
            exerciseList.some((e) => String(e.id) === String(preferredExerciseId))
          ) {
            return preferredExerciseId;
          }
          if (
            current &&
            exerciseList.some((e) => String(e.id) === String(current))
          ) {
            return current;
          }
          return exerciseList[0]?.id || "";
        });
      } catch (err) {
        setError(err?.message || "Unable to load prescription data.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  const patientMap = useMemo(
    () => new Map(patients.map((p) => [String(p.patient_id), p])),
    [patients]
  );

  const exerciseMap = useMemo(
    () => new Map(exercises.map((ex) => [String(ex.id), ex])),
    [exercises]
  );

  const activePrescriptions = useMemo(
    () => prescriptions.filter((rx) => rx.is_active === true),
    [prescriptions]
  );

  // Track which exercises are already active for each patient
  const assignedExercisesByPatient = useMemo(() => {
    const map = new Map();
    for (const rx of activePrescriptions) {
      const key = String(rx.patient_id);
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(String(rx.exercise_id));
    }
    return map;
  }, [activePrescriptions]);

  // Group into ONE prescription plan card per patient
  const patientPlans = useMemo(() => {
    const grouped = new Map();

    for (const rx of activePrescriptions) {
      const key = String(rx.patient_id);
      const patient = patientMap.get(key);
      const exercise = exerciseMap.get(String(rx.exercise_id));

      if (!grouped.has(key)) {
        grouped.set(key, {
          patientId: rx.patient_id,
          patientName: patient?.full_name || "Patient record unavailable",
          affectedArea: patient?.affected_area || "",
          injury: patient?.injury || "",
          latestDate: rx.created_at,
          items: [],
        });
      }

      const plan = grouped.get(key);
      if (rx.created_at && (!plan.latestDate || rx.created_at > plan.latestDate)) {
        plan.latestDate = rx.created_at;
      }

      plan.items.push({
        ...rx,
        exercise: exercise || null,
        exerciseName: exercise?.name || "Exercise record unavailable",
      });
    }

    const q = searchQuery.trim().toLowerCase();
    const list = Array.from(grouped.values()).sort((a, b) =>
      a.patientName.localeCompare(b.patientName)
    );

    if (!q) return list;

    return list.filter(
      (plan) =>
        plan.patientName.toLowerCase().includes(q) ||
        plan.affectedArea.toLowerCase().includes(q) ||
        plan.injury.toLowerCase().includes(q) ||
        plan.items.some((item) => item.exerciseName.toLowerCase().includes(q))
    );
  }, [activePrescriptions, exerciseMap, patientMap, searchQuery]);

  const selectedPatientAssignedSet = useMemo(
    () => assignedExercisesByPatient.get(String(patientId)) || new Set(),
    [assignedExercisesByPatient, patientId]
  );

  const selectedExercise = exercises.find(
    (ex) => String(ex.id) === String(exerciseId)
  );
  const isDuplicateSelection =
    Boolean(exerciseId) && selectedPatientAssignedSet.has(String(exerciseId));

  const canCreatePrescription = verificationStatus === "VERIFIED";

  const openBuilderForPatient = (targetPatientId = null) => {
    setSubmitError("");
    setSuccessMessage("");
    const nextPatientId = targetPatientId || patientId || patients[0]?.patient_id || "";
    setPatientId(nextPatientId);

    const assignedSet =
      assignedExercisesByPatient.get(String(nextPatientId)) || new Set();
    const firstUnassigned = exercises.find(
      (ex) => !assignedSet.has(String(ex.id))
    );
    if (firstUnassigned) {
      setExerciseId(firstUnassigned.id);
    }

    setIsAdding(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const handleCreatePrescription = async (event) => {
    event.preventDefault();
    setSubmitError("");
    setSuccessMessage("");

    if (!canCreatePrescription) {
      setSubmitError(
        "Your physiotherapist account must be verified before you can create prescriptions."
      );
      return;
    }

    if (!patientId || !exerciseId || !physiotherapistId) {
      setSubmitError("Select a patient and exercise first.");
      return;
    }

    if (isDuplicateSelection) {
      setSubmitError(
        "This exercise is already in the patient's prescription plan. Edit its sets and reps below instead."
      );
      return;
    }

    const targetSets = Number(sets);
    const targetReps = Number(reps);
    if (
      !Number.isInteger(targetSets) ||
      !Number.isInteger(targetReps) ||
      targetSets < 1 ||
      targetReps < 1
    ) {
      setSubmitError("Sets and repetitions must be positive whole numbers.");
      return;
    }

    setSubmitting(true);
    try {
      await createPrescription({
        patient_id: patientId,
        physiotherapist_id: physiotherapistId,
        exercise_id: exerciseId,
        target_reps: targetReps,
        target_sets: targetSets,
        is_active: true,
      });

      setIsAdding(false);
      setSets("3");
      setReps("12");
      await loadData({ bypassCache: true });
      setSuccessMessage("Exercise added to patient's prescription plan.");
    } catch (err) {
      setSubmitError(
        err?.message || "Unable to add exercise. Please try again."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const startEditRx = (item) => {
    setConfirmDeleteId(null);
    setEditingRxId(item.id);
    setEditSets(String(item.target_sets ?? ""));
    setEditReps(String(item.target_reps ?? ""));
    setSubmitError("");
    setSuccessMessage("");
  };

  const handleSaveRxEdit = async (rxId) => {
    const nextSets = Number(editSets);
    const nextReps = Number(editReps);
    if (
      !Number.isInteger(nextSets) ||
      nextSets < 1 ||
      !Number.isInteger(nextReps) ||
      nextReps < 1
    ) {
      setSubmitError("Sets and reps must be positive whole numbers.");
      return;
    }

    setBusyRxId(rxId);
    setSubmitError("");
    setSuccessMessage("");
    try {
      await updatePrescription(rxId, {
        target_sets: nextSets,
        target_reps: nextReps,
      });
      setEditingRxId(null);
      setSuccessMessage("Sets and reps updated.");
      await loadData({ bypassCache: true });
    } catch (err) {
      setSubmitError(err?.message || "Unable to update prescription.");
    } finally {
      setBusyRxId(null);
    }
  };

  const handleDeleteRx = async (item) => {
    setBusyRxId(item.id);
    setSubmitError("");
    setSuccessMessage("");
    try {
      const res = await deletePrescription(item.id);
      setConfirmDeleteId(null);
      setSuccessMessage(res?.message || "Exercise deleted from plan.");
      await loadData({ bypassCache: true });
    } catch (err) {
      setSubmitError(err?.message || "Unable to delete this exercise.");
    } finally {
      setBusyRxId(null);
    }
  };

  const handleExerciseSaved = async (savedExercise, isEditing) => {
    setExerciseFormMode(null);
    setSubmitError("");
    await loadData({
      preferredExerciseId: savedExercise?.id ? String(savedExercise.id) : null,
      bypassCache: true,
    });
    setSuccessMessage(
      isEditing
        ? "Exercise description and video updated."
        : "Exercise added to library. You can assign it below."
    );
  };

  return (
    <PortalShell
      role="PHYSIOTHERAPIST"
      activeView="physio-prescriptions"
      title="Prescriptions"
      subtitle="One unified prescription plan per patient"
      onNavigate={onNavigate}
      onLogout={onLogout}
      maxWidth="max-w-5xl"
      headerActions={
        <button
          type="button"
          onClick={() => loadData({ bypassCache: true })}
          disabled={refreshing || loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4B5E73] hover:bg-[#F6F8FB] disabled:opacity-50"
        >
          <RefreshCw
            size={12}
            className={refreshing || loading ? "animate-spin" : ""}
          />
          Refresh
        </button>
      }
    >
      {successMessage && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {successMessage}
        </div>
      )}

      {!isAdding && submitError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {submitError}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-700">
          <div className="flex items-start gap-2">
            <AlertCircle size={18} className="shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="text-sm font-semibold">
                Prescription data could not be loaded
              </p>
              <p className="text-xs mt-1">{error}</p>
              <button
                type="button"
                onClick={() => loadData({ bypassCache: true })}
                className="text-xs font-bold underline mt-3"
              >
                Retry
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          category="Clinical Care Plans"
          title="Prescriptions"
          subtitle="Each patient has one prescription plan holding all of their assigned exercises."
        />

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {!exerciseFormMode && (
            <button
              type="button"
              onClick={() => {
                setSubmitError("");
                setSuccessMessage("");
                setExerciseFormMode("create");
              }}
              disabled={loading || !canCreatePrescription}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F6F8FB] px-4 py-2.5 text-xs font-bold text-[#0F2742] disabled:opacity-50"
            >
              <Plus size={14} />
              New Exercise
            </button>
          )}
          {!isAdding && (
            <button
              type="button"
              onClick={() => openBuilderForPatient()}
              disabled={loading || !canCreatePrescription || patients.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-50"
            >
              <Plus size={14} />
              Add Exercise to Plan
            </button>
          )}
        </div>
      </div>

      {!loading && !canCreatePrescription && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
          Prescription creation is disabled until your physiotherapist account is
          verified. Current status: {verificationStatus}.
        </p>
      )}

      {loading && (
        <div className="movexa-card p-10 text-center">
          <RefreshCw
            size={24}
            className="animate-spin text-[#0A7C72] mx-auto mb-3"
          />
          <p className="text-sm text-[#64748B]">
            Loading patients, exercises, and prescription plans...
          </p>
        </div>
      )}

      {!loading && !error && exerciseFormMode && (
        <ExerciseForm
          key={
            exerciseFormMode === "edit"
              ? selectedExercise?.id || "edit"
              : "create"
          }
          exercise={exerciseFormMode === "edit" ? selectedExercise : null}
          onSaved={handleExerciseSaved}
          onCancel={() => setExerciseFormMode(null)}
        />
      )}

      {!loading && !error && isAdding && (
        <section className="movexa-card p-5 sm:p-7 space-y-5">
          <div className="flex justify-between items-center border-b border-[#E2E8F0] pb-4">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#0A7C72]">
                Prescription Builder
              </p>
              <h2 className="text-lg font-bold text-[#0F2742] mt-0.5">
                Add Exercise to Patient Plan
              </h2>
            </div>

            <button
              type="button"
              onClick={() => setIsAdding(false)}
              className="text-xs font-semibold text-[#64748B] hover:text-[#0F2742] flex items-center gap-1"
            >
              <X size={15} />
              Close
            </button>
          </div>

          {submitError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {submitError}
            </div>
          )}

          <form onSubmit={handleCreatePrescription} className="space-y-5">
            <Field label="Patient">
              <select
                required
                value={patientId}
                onChange={(event) => setPatientId(event.target.value)}
                className="movexa-input"
              >
                {patients.length === 0 && (
                  <option value="">No assigned patients</option>
                )}
                {patients.map((patient) => (
                  <option key={patient.patient_id} value={patient.patient_id}>
                    {patient.full_name || "Unnamed patient"}
                    {patient.affected_area ? ` — ${patient.affected_area}` : ""}
                  </option>
                ))}
              </select>
            </Field>

            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="block text-xs font-bold text-[#0F2742]">
                  Exercise
                </label>
                <div className="flex items-center gap-3">
                  {selectedExercise && (
                    <button
                      type="button"
                      onClick={() => setExerciseFormMode("edit")}
                      className="text-xs font-semibold text-[#0A7C72] hover:underline inline-flex items-center gap-1"
                    >
                      <Pencil size={12} />
                      Edit description / video
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExerciseFormMode("create")}
                    className="text-xs font-semibold text-[#0A7C72] hover:underline inline-flex items-center gap-1"
                  >
                    <Plus size={12} />
                    New Exercise
                  </button>
                </div>
              </div>

              <select
                required
                value={exerciseId}
                onChange={(event) => setExerciseId(event.target.value)}
                className="movexa-input"
              >
                {exercises.length === 0 && (
                  <option value="">No exercises available</option>
                )}
                {exercises.map((exercise) => {
                  const alreadyInPlan = selectedPatientAssignedSet.has(
                    String(exercise.id)
                  );
                  return (
                    <option key={exercise.id} value={exercise.id}>
                      {exercise.name}
                      {exercise.target_joint ? ` (${exercise.target_joint})` : ""}
                      {alreadyInPlan ? " — Already in plan" : ""}
                    </option>
                  );
                })}
              </select>

              {isDuplicateSelection && (
                <p className="text-xs font-medium text-amber-700">
                  This exercise is already in this patient&apos;s plan. Pick a
                  different exercise or edit its sets &amp; reps on the card
                  below.
                </p>
              )}
            </div>

            {selectedExercise && (
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F6F8FB] p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Dumbbell size={16} className="text-[#0A7C72]" />
                    <h3 className="font-bold text-sm text-[#0F2742]">
                      {selectedExercise.name}
                    </h3>
                  </div>
                  <span className="text-[11px] font-medium text-[#64748B]">
                    {selectedExercise.target_joint || "General"}
                  </span>
                </div>

                {selectedExercise.instructions && (
                  <p className="whitespace-pre-line text-xs leading-5 text-[#4B5E73]">
                    {selectedExercise.instructions}
                  </p>
                )}

                {selectedExercise.video_url && (
                  <ExerciseVideo
                    videoUrl={selectedExercise.video_url}
                    title={selectedExercise.name}
                    label="Demo Video"
                    compact
                  />
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Target Sets">
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={sets}
                  onChange={(event) => setSets(event.target.value)}
                  className="movexa-input"
                />
              </Field>
              <Field label="Target Repetitions per Set">
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={reps}
                  onChange={(event) => setReps(event.target.value)}
                  className="movexa-input"
                />
              </Field>
            </div>

            <div className="pt-4 flex justify-end gap-2 border-t border-[#E2E8F0]">
              <button
                type="button"
                onClick={() => setIsAdding(false)}
                className="px-4 py-2.5 border border-[#CBD5E1] rounded-xl text-xs font-semibold text-[#4B5E73] hover:bg-[#F6F8FB]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  submitting ||
                  !patientId ||
                  !exerciseId ||
                  !physiotherapistId ||
                  !canCreatePrescription ||
                  isDuplicateSelection
                }
                className="px-5 py-2.5 bg-[#0A7C72] text-white rounded-xl text-xs font-bold hover:bg-[#07635B] disabled:opacity-50 flex items-center gap-2"
              >
                {submitting && <RefreshCw size={14} className="animate-spin" />}
                {submitting ? "Adding..." : "Add to Patient Plan"}
              </button>
            </div>
          </form>
        </section>
      )}

      {!loading && !error && (
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
                Patient Prescription Plans ({patientPlans.length})
              </h2>
            </div>

            <div className="relative w-full sm:w-80">
              <Search
                size={15}
                className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search patient or exercise..."
                className="movexa-input pl-9 py-2"
              />
            </div>
          </div>

          {patientPlans.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
              <ClipboardList size={28} className="mx-auto text-slate-300 mb-3" />
              <h3 className="font-bold text-sm text-[#0F2742]">
                {activePrescriptions.length === 0
                  ? "No active prescription plans yet"
                  : "No matching patient plans"}
              </h3>
              <p className="text-xs text-[#64748B] mt-1">
                {activePrescriptions.length === 0
                  ? "Add an exercise above to start a patient's prescription plan."
                  : "Try a different search term."}
              </p>
            </div>
          ) : (
            <div className="space-y-5">
              {patientPlans.map((plan) => (
                <article key={plan.patientId} className="movexa-card overflow-hidden">
                  {/* Single Patient Plan Header */}
                  <div className="p-5 sm:px-6 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-full bg-[#0F2742] text-white text-xs font-bold flex items-center justify-center shrink-0">
                        {getInitials(plan.patientName)}
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-bold text-[#0F2742] truncate">
                          {plan.patientName}
                        </h3>
                        <p className="text-xs text-[#64748B] flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                          <span>
                            {plan.items.length} exercise
                            {plan.items.length === 1 ? "" : "s"}
                          </span>
                          {(plan.affectedArea || plan.injury) && (
                            <span>
                              • {[plan.affectedArea, plan.injury].filter(Boolean).join(" — ")}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1">
                            • <CalendarDays size={11} /> Updated{" "}
                            {formatDate(plan.latestDate)}
                          </span>
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!canCreatePrescription}
                      onClick={() => openBuilderForPatient(plan.patientId)}
                      className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#0A7C72]/30 bg-[#EBF6F4] hover:bg-[#D9EFEA] px-3.5 py-2 text-xs font-bold text-[#0A7C72] shrink-0 disabled:opacity-50"
                    >
                      <Plus size={14} />
                      Add Exercise
                    </button>
                  </div>

                  {/* Exercises Inside This Patient's Plan */}
                  <div className="divide-y divide-[#E2E8F0]/80">
                    {plan.items.map((item) => {
                      const hasDetails = Boolean(
                        item.exercise?.instructions || item.exercise?.video_url
                      );
                      const isExpanded = expandedItemId === item.id;
                      const isEditing = editingRxId === item.id;
                      const isConfirmingDelete = confirmDeleteId === item.id;
                      const isBusy = busyRxId === item.id;

                      return (
                        <div key={item.id} className="p-4 sm:px-6 space-y-3">
                          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h4 className="text-sm font-bold text-[#0F2742]">
                                  {item.exerciseName}
                                </h4>
                                {item.exercise?.target_joint && (
                                  <span className="rounded-full bg-[#EAF1F8] px-2 py-0.5 text-[10px] font-bold text-[#0F2742]">
                                    {item.exercise.target_joint}
                                  </span>
                                )}
                                {item.exercise?.video_url && (
                                  <span className="rounded-full bg-[#EBF6F4] px-2 py-0.5 text-[10px] font-bold text-[#0A7C72] inline-flex items-center gap-1">
                                    <Video size={10} />
                                    Video
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-[#7C8EA1]">
                                Added {formatDate(item.created_at)}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <span className="rounded-lg bg-[#EBF6F4] px-3 py-1.5 text-xs font-extrabold text-[#0A7C72] tabular-nums">
                                {item.target_sets} × {item.target_reps}
                              </span>

                              {hasDetails && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedItemId(isExpanded ? null : item.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#4B5E73] hover:bg-[#F6F8FB]"
                                >
                                  {isExpanded ? (
                                    <>
                                      Hide <ChevronUp size={13} />
                                    </>
                                  ) : (
                                    <>
                                      Details <ChevronDown size={13} />
                                    </>
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() =>
                                  isEditing
                                    ? setEditingRxId(null)
                                    : startEditRx(item)
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F2742] hover:bg-[#F6F8FB]"
                              >
                                <Pencil size={12} />
                                Edit
                              </button>

                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => {
                                  setEditingRxId(null);
                                  setConfirmDeleteId(
                                    isConfirmingDelete ? null : item.id
                                  );
                                }}
                                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 disabled:opacity-50"
                              >
                                <Trash2 size={12} />
                                Delete
                              </button>
                            </div>
                          </div>

                          {isEditing && (
                            <div className="pt-3 border-t border-[#F1F5F9] flex flex-wrap items-end gap-3">
                              <label className="text-xs font-semibold text-[#4B5E73]">
                                Sets
                                <input
                                  type="number"
                                  min="1"
                                  value={editSets}
                                  onChange={(e) => setEditSets(e.target.value)}
                                  className="mt-1 block w-24 movexa-input py-1.5"
                                />
                              </label>
                              <label className="text-xs font-semibold text-[#4B5E73]">
                                Reps
                                <input
                                  type="number"
                                  min="1"
                                  value={editReps}
                                  onChange={(e) => setEditReps(e.target.value)}
                                  className="mt-1 block w-24 movexa-input py-1.5"
                                />
                              </label>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleSaveRxEdit(item.id)}
                                className="rounded-lg bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                              >
                                {isBusy ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingRxId(null)}
                                className="rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-xs font-semibold text-[#4B5E73]"
                              >
                                Cancel
                              </button>
                            </div>
                          )}

                          {isConfirmingDelete && (
                            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <p className="flex items-start gap-2 text-xs text-rose-900">
                                <AlertTriangle
                                  size={14}
                                  className="mt-0.5 shrink-0 text-rose-600"
                                />
                                <span>
                                  Delete <strong>{item.exerciseName}</strong>{" "}
                                  from {plan.patientName}&apos;s plan? Unused
                                  entries are deleted permanently; entries with
                                  past sessions are removed while keeping
                                  session history safe.
                                </span>
                              </p>
                              <div className="flex gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteRx(item)}
                                  className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                                >
                                  {isBusy ? "Deleting..." : "Confirm Delete"}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}

                          {isExpanded && hasDetails && (
                            <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
                              {item.exercise?.instructions && (
                                <p className="whitespace-pre-line text-xs leading-6 text-[#4B5E73]">
                                  {item.exercise.instructions}
                                </p>
                              )}
                              {item.exercise?.video_url && (
                                <ExerciseVideo
                                  videoUrl={item.exercise.video_url}
                                  title={item.exerciseName}
                                  label="Demo Video"
                                  compact
                                />
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </PortalShell>
  );
}