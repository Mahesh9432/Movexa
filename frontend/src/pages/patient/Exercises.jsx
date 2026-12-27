import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ClipboardList,
  Play,
  RefreshCw,
  Search,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import { getExercises } from "../../api/exercises";
import { getPrescriptions } from "../../api/prescriptions";
import ExerciseVideo from "../../components/common/ExerciseVideo";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import { useAuth } from "../../context/useAuth";

function getList(response, key) {
  if (Array.isArray(response)) return response;
  if (Array.isArray(response?.[key])) return response[key];
  return [];
}

function readOpenSession(userId) {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(`movexa_patient_active_session:${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const status = String(parsed?.status || "").toUpperCase();
    if (parsed?.id && (status === "IN_PROGRESS" || status === "PENDING_SYNC")) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

export default function PatientExercises({ onLogout, onNavigate }) {
  const { user } = useAuth();
  const cachedRx = peekApiCache("/api/prescriptions");
  const cachedEx = peekApiCache("/api/exercises");

  const [prescriptions, setPrescriptions] = useState(
    () => getList(cachedRx, "prescriptions")
  );
  const [exercises, setExercises] = useState(
    () => getList(cachedEx, "exercises")
  );
  const [loading, setLoading] = useState(!(cachedRx && cachedEx));
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [showInactive, setShowInactive] = useState(false);

  const openSession = useMemo(() => readOpenSession(user?.id), [user?.id]);

  const loadData = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }
    setError("");
    try {
      const [prescriptionRes, exerciseRes] = await Promise.all([
        getPrescriptions(),
        getExercises(),
      ]);
      setPrescriptions(getList(prescriptionRes, "prescriptions"));
      setExercises(getList(exerciseRes, "exercises"));
    } catch (err) {
      setError(
        err?.message || "Something went wrong while loading your exercises."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) return loadData();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadData]);

  const exerciseMap = useMemo(
    () => new Map(exercises.map((ex) => [String(ex.id), ex])),
    [exercises]
  );

  const activeCount = useMemo(
    () => prescriptions.filter((p) => p.is_active === true).length,
    [prescriptions]
  );

  const filteredPrescriptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return prescriptions.filter((prescription) => {
      if (!showInactive && prescription.is_active !== true) return false;
      if (!q) return true;
      const ex = exerciseMap.get(String(prescription.exercise_id));
      return [
        prescription.exercise_name,
        ex?.name,
        ex?.target_joint,
        ex?.instructions,
      ]
        .filter(Boolean)
        .some((val) => String(val).toLowerCase().includes(q));
    });
  }, [exerciseMap, prescriptions, searchQuery, showInactive]);

  return (
    <PortalShell
      role="PATIENT"
      activeView="exercises"
      title="My Exercises"
      subtitle="Start a live camera session straight from any prescribed exercise"
      onNavigate={onNavigate}
      onLogout={onLogout}
      headerActions={
        <button
          type="button"
          onClick={() => loadData({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E3ED] bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          category="My Rehabilitation Plan"
          title="My Exercises"
          subtitle="Click Start Session on any card to jump straight into the Live Camera Studio."
        />

        <div className="bg-white border border-[#D9E3ED] rounded-xl px-4 py-3 min-w-36 shadow-sm">
          <p className="text-[10px] uppercase tracking-wider text-slate-400 font-bold">
            Active Plans
          </p>
          <p className="text-2xl font-bold text-[#087F73] mt-0.5">
            {loading ? "—" : activeCount}
          </p>
        </div>
      </div>

      {/* Resume Active Session Banner (replaces separate Sessions tab) */}
      {openSession && (
        <section className="rounded-2xl border border-blue-200 bg-blue-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Session In Progress
            </p>
            <p className="text-sm font-bold text-[#193B62] mt-0.5">
              {openSession.exercise_name || "Rehabilitation session"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate?.("session")}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white cursor-pointer shrink-0"
          >
            <Play size={14} />
            Resume Session
          </button>
        </section>
      )}

      {/* Search & inactive toggle */}
      <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-white border border-[#D9E3ED] rounded-2xl p-3 shadow-sm">
        <div className="relative flex-1">
          <Search
            size={16}
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search prescribed exercises..."
            className="w-full rounded-xl bg-[#F4F7FB] pl-9 pr-3 py-2 text-sm text-[#193B62] outline-none focus:ring-2 focus:ring-[#087F73]/25"
          />
        </div>

        <label className="inline-flex items-center gap-2 px-2 text-xs font-semibold text-slate-600 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
            className="rounded border-slate-300 text-[#087F73]"
          />
          Show past / inactive
        </label>
      </div>

      {loading ? (
        <div className="rounded-2xl border border-[#D9E3ED] bg-white p-12 text-center">
          <RefreshCw className="mx-auto animate-spin text-[#087F73]" size={24} />
          <p className="mt-3 text-sm text-slate-500">Loading your exercises...</p>
        </div>
      ) : error && prescriptions.length === 0 ? (
        <div className="rounded-2xl border border-red-200 bg-white p-6 text-center space-y-3">
          <AlertCircle className="mx-auto text-red-500" size={24} />
          <p className="text-sm font-semibold text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => loadData({ bypassCache: true })}
            className="rounded-xl bg-[#087F73] hover:bg-[#06655c] px-5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : filteredPrescriptions.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#D9E3ED] bg-white p-10 text-center">
          <ClipboardList className="mx-auto text-slate-300" size={30} />
          <h2 className="mt-3 text-sm font-bold text-[#193B62]">
            {activeCount === 0
              ? "No active exercises assigned"
              : "No matching exercises"}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {activeCount === 0
              ? "Once your physiotherapist assigns exercises, they will show up here ready to start."
              : "Try clearing your search filter."}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPrescriptions.map((prescription) => {
            const exercise = exerciseMap.get(String(prescription.exercise_id));
            const isActive = prescription.is_active === true;
            const hasVideo = Boolean(exercise?.video_url);

            return (
              <article
                key={prescription.id}
                className="movexa-card p-5 sm:p-6 transition hover:border-[#0A7C72]/45"
              >
                <div
                  className={
                    hasVideo
                      ? "grid grid-cols-1 md:grid-cols-12 gap-5 items-start"
                      : "space-y-4"
                  }
                >
                  <div
                    className={`${
                      hasVideo ? "md:col-span-7" : ""
                    } flex flex-col justify-between gap-4 h-full`}
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                          <h2 className="text-base font-bold text-[#0F2742]">
                            {prescription.exercise_name ||
                              exercise?.name ||
                              "Prescribed Exercise"}
                          </h2>
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            {exercise?.target_joint && (
                              <span className="rounded-full bg-[#EAF1F8] px-2.5 py-0.5 text-[10px] font-bold text-[#0F2742]">
                                {exercise.target_joint}
                              </span>
                            )}
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                                isActive
                                  ? "bg-emerald-50 text-emerald-700"
                                  : "bg-slate-100 text-slate-500"
                              }`}
                            >
                              {isActive ? "Active" : "Inactive"}
                            </span>
                          </div>
                        </div>

                        <div className="rounded-xl bg-[#EBF6F4] px-3.5 py-2 text-right shrink-0">
                          <p className="text-sm font-extrabold text-[#0A7C72] tabular-nums">
                            {prescription.target_sets} × {prescription.target_reps}
                          </p>
                          <p className="text-[10px] text-[#0A7C72]/75 font-semibold uppercase tracking-wide">
                            Sets × Reps
                          </p>
                        </div>
                      </div>

                      {exercise?.instructions && (
                        <p className="whitespace-pre-line text-xs leading-6 text-[#4B5E73]">
                          {exercise.instructions}
                        </p>
                      )}
                    </div>

                    {isActive && (
                      <div>
                        <button
                          type="button"
                          onClick={() => onNavigate?.("session", prescription.id)}
                          className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-5 py-2.5 text-xs font-bold text-white shadow-sm transition cursor-pointer"
                        >
                          <Play size={14} />
                          Start Session
                        </button>
                      </div>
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
              </article>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}