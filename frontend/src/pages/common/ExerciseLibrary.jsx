import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Dumbbell,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import { deleteExercise, getExercises } from "../../api/exercises";
import { getPrescriptions } from "../../api/prescriptions";
import ExerciseVideo from "../../components/common/ExerciseVideo";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import ExerciseForm from "../physiotherapist/ExerciseForm";

function toList(response, key) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.[key])) return response[key];
  return [];
}

export default function ExerciseLibrary({
  role = "PATIENT",
  onLogout,
  onNavigate,
}) {
  const isPhysio = role === "PHYSIOTHERAPIST";
  const cachedEx = peekApiCache("/api/exercises");
  const cachedRx = isPhysio ? null : peekApiCache("/api/prescriptions");

  const [exercises, setExercises] = useState(() => toList(cachedEx, "exercises"));
  const [prescriptions, setPrescriptions] = useState(() =>
    toList(cachedRx, "prescriptions").filter((item) => item.is_active === true)
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedJoint, setSelectedJoint] = useState("All");
  const [loading, setLoading] = useState(!cachedEx);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Physio create / edit / delete state
  const [formTarget, setFormTarget] = useState(null); // null | "create" | exercise object
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);
  const [busyExerciseId, setBusyExerciseId] = useState(null);

  const loadLibrary = useCallback(
    async ({ bypassCache = false } = {}) => {
      if (bypassCache) {
        clearApiCache();
        setRefreshing(true);
      }
      setError("");
      try {
        const [exerciseRes, prescriptionRes] = await Promise.all([
          getExercises(),
          isPhysio ? Promise.resolve([]) : getPrescriptions().catch(() => []),
        ]);

        setExercises(toList(exerciseRes, "exercises"));
        setPrescriptions(
          toList(prescriptionRes, "prescriptions").filter(
            (item) => item.is_active === true
          )
        );
      } catch (err) {
        setError(err?.message || "Unable to load the exercise library.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isPhysio]
  );

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) return loadLibrary();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadLibrary]);

  const activePrescriptionByExercise = useMemo(() => {
    const map = new Map();
    prescriptions.forEach((item) => {
      const key = String(item.exercise_id);
      if (!map.has(key)) map.set(key, item);
    });
    return map;
  }, [prescriptions]);

  const jointOptions = useMemo(() => {
    const joints = new Set();
    exercises.forEach((ex) => {
      if (ex.is_active !== false && ex.target_joint?.trim()) {
        joints.add(ex.target_joint.trim());
      }
    });
    return ["All", ...Array.from(joints).sort((a, b) => a.localeCompare(b))];
  }, [exercises]);

  const filteredExercises = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (ex.is_active === false) return false;

      if (
        selectedJoint !== "All" &&
        String(ex.target_joint || "").trim().toLowerCase() !==
          selectedJoint.toLowerCase()
      ) {
        return false;
      }

      if (!q) return true;
      return [ex.name, ex.target_joint, ex.instructions]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [exercises, searchQuery, selectedJoint]);

  const handleDeleteExercise = async (exercise) => {
    setBusyExerciseId(exercise.id);
    setError("");
    setNotice("");
    try {
      const res = await deleteExercise(exercise.id);
      setConfirmDeleteId(null);
      setNotice(res?.message || `"${exercise.name}" deleted.`);
      await loadLibrary({ bypassCache: true });
    } catch (err) {
      setError(err?.message || "Unable to delete this exercise.");
    } finally {
      setBusyExerciseId(null);
    }
  };

  return (
    <PortalShell
      role={role}
      activeView="library"
      title="Exercise Library"
      subtitle={
        isPhysio
          ? "Create, edit, delete, and preview rehabilitation exercises"
          : "Browse exercise instructions, target joints, and video demos"
      }
      onNavigate={onNavigate}
      onLogout={onLogout}
      headerActions={
        <button
          type="button"
          onClick={() => loadLibrary({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4B5E73] hover:bg-[#F6F8FB] cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          category={isPhysio ? "Clinical Library" : "Guided Library"}
          title="Exercise Library"
          subtitle={
            isPhysio
              ? "Add new exercises, update demo videos, or delete ones you no longer need."
              : "Explore exercise instructions and video demos. Start prescribed ones directly."
          }
        />

        {isPhysio && (
          <button
            type="button"
            onClick={() =>
              setFormTarget((prev) => (prev === "create" ? null : "create"))
            }
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2.5 text-xs font-bold text-white cursor-pointer shrink-0 shadow-sm"
          >
            <Plus size={15} />
            New Exercise
          </button>
        )}
      </div>

      {isPhysio && formTarget && (
        <ExerciseForm
          exercise={formTarget === "create" ? null : formTarget}
          onCancel={() => setFormTarget(null)}
          onSaved={async () => {
            const wasEdit = formTarget !== "create";
            setFormTarget(null);
            setNotice(wasEdit ? "Exercise updated." : "New exercise added.");
            await loadLibrary({ bypassCache: true });
          }}
        />
      )}

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      {/* Search & Joint Filters */}
      <section className="movexa-card p-4 space-y-3">
        <div className="relative">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
            placeholder="Search by exercise name, joint, or instruction..."
            className="movexa-input pl-9"
          />
        </div>

        <div className="flex flex-wrap gap-2">
          {jointOptions.map((joint) => (
            <button
              key={joint}
              type="button"
              onClick={() => setSelectedJoint(joint)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                selectedJoint === joint
                  ? "bg-[#0A7C72] text-white"
                  : "bg-[#F1F5F9] text-[#4B5E73] hover:bg-[#EAF1F8] hover:text-[#0F2742]"
              }`}
            >
              {joint}
            </button>
          ))}
        </div>
      </section>

      {loading ? (
        <div className="movexa-card p-12 text-center">
          <RefreshCw className="mx-auto animate-spin text-[#0A7C72]" size={24} />
          <p className="mt-3 text-sm text-[#64748B]">Loading exercises...</p>
        </div>
      ) : filteredExercises.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-10 text-center">
          <Dumbbell className="mx-auto text-slate-300" size={30} />
          <h2 className="mt-3 text-sm font-bold text-[#0F2742]">
            No matching exercises found
          </h2>
          <p className="mt-1 text-xs text-[#64748B]">
            {exercises.length === 0
              ? "No exercises have been added yet."
              : "Try clearing your search or choosing a different joint filter."}
          </p>
          {(searchQuery || selectedJoint !== "All") && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery("");
                setSelectedJoint("All");
              }}
              className="mt-4 text-xs font-bold text-[#0A7C72] hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          )}
        </div>
      ) : (
        <>
          <p className="text-xs text-[#64748B] px-0.5">
            Showing{" "}
            <span className="font-bold text-[#0F2742]">
              {filteredExercises.length}
            </span>{" "}
            exercise{filteredExercises.length === 1 ? "" : "s"}
          </p>

          <div className="space-y-4">
            {filteredExercises.map((exercise) => {
              const matchingPrescription = activePrescriptionByExercise.get(
                String(exercise.id)
              );
              const isConfirming = confirmDeleteId === exercise.id;
              const isBusy = busyExerciseId === exercise.id;
              const hasVideo = Boolean(exercise.video_url);
              const hasRange =
                typeof exercise.min_angle_threshold === "number" &&
                typeof exercise.max_angle_threshold === "number";

              return (
                <article
                  key={exercise.id}
                  className="movexa-card p-5 sm:p-6 space-y-4"
                >
                  <div
                    className={
                      hasVideo
                        ? "grid grid-cols-1 md:grid-cols-12 gap-5 items-start"
                        : "space-y-3"
                    }
                  >
                    <div className={hasVideo ? "md:col-span-7 space-y-3" : "space-y-3"}>
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 className="text-base font-bold text-[#0F2742]">
                            {exercise.name}
                          </h2>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {exercise.target_joint && (
                              <span className="rounded-full bg-[#EAF1F8] px-2.5 py-0.5 text-[10px] font-bold text-[#0F2742]">
                                {exercise.target_joint}
                              </span>
                            )}
                            {matchingPrescription && (
                              <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                                Assigned • {matchingPrescription.target_sets}×
                                {matchingPrescription.target_reps}
                              </span>
                            )}
                            {hasRange && (
                              <span className="rounded-full bg-[#F1F5F9] px-2.5 py-0.5 text-[10px] font-semibold text-[#4B5E73] tabular-nums">
                                {exercise.min_angle_threshold}°–
                                {exercise.max_angle_threshold}°
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {exercise.instructions ? (
                        <p className="whitespace-pre-line text-xs leading-6 text-[#4B5E73]">
                          {exercise.instructions}
                        </p>
                      ) : (
                        <p className="text-xs italic text-slate-400">
                          No instructions added yet.
                        </p>
                      )}
                    </div>

                    {hasVideo && (
                      <div className="md:col-span-5">
                        <ExerciseVideo
                          videoUrl={exercise.video_url}
                          title={exercise.name || "Exercise demo video"}
                          label="Demo Video"
                          compact
                        />
                      </div>
                    )}
                  </div>

                  {!isPhysio && matchingPrescription && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate?.("session", matchingPrescription.id)
                      }
                      className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-5 py-2.5 text-xs font-bold text-white cursor-pointer"
                    >
                      <Play size={14} />
                      Start Session ({matchingPrescription.target_sets} ×{" "}
                      {matchingPrescription.target_reps})
                    </button>
                  )}

                  {isPhysio && (
                    <div className="pt-3 border-t border-[#E2E8F0]/80 space-y-2.5">
                      {!isConfirming ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setFormTarget(exercise);
                              window.scrollTo({ top: 0, behavior: "smooth" });
                            }}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F2742] hover:bg-[#F6F8FB] cursor-pointer"
                          >
                            <Pencil size={13} />
                            Edit
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(exercise.id)}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-100 cursor-pointer disabled:opacity-50"
                          >
                            <Trash2 size={13} />
                            Delete
                          </button>
                        </div>
                      ) : (
                        <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 flex flex-col gap-2">
                          <p className="flex items-start gap-2 text-xs text-rose-900">
                            <AlertTriangle
                              size={14}
                              className="mt-0.5 shrink-0 text-rose-600"
                            />
                            <span>
                              Delete <strong>{exercise.name}</strong>? If no
                              patient uses it, it is deleted permanently. If
                              past sessions depend on it, it is removed from the
                              library while keeping session history safe.
                            </span>
                          </p>
                          <div className="flex gap-2">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteExercise(exercise)}
                              className="rounded-lg bg-rose-600 hover:bg-rose-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                            >
                              {isBusy ? "Deleting..." : "Confirm Delete"}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </PortalShell>
  );
}
