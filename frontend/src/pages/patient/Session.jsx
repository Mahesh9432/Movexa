import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ExerciseVideo from "../../components/common/ExerciseVideo";
import {
    AlertCircle,
    CheckCircle2,
    ClipboardList,
    Clock3,
    Dumbbell,
    RefreshCw,
    XCircle,
    BarChart3,
    ChevronDown,
    ChevronUp,
    Camera,
    Maximize2,
    Save,
} from "lucide-react";

import { getPrescriptions } from "../../api/prescriptions";
import { getExercises } from "../../api/exercises";
import {
    createSession,
    getSession,
    completeSession,
} from "../../api/sessions";
import { getSessionMetrics, saveSessionMetrics } from "../../api/metrics";
import PortalShell from "../../components/common/PortalShell";
import { useAuth } from "../../context/useAuth";
import CameraCoach from "../../components/session/CameraCoach";

const LEGACY_ACTIVE_SESSION_KEY = "movexa_patient_active_session";

function getSessionStorageKey(userId) {
    return userId ? `${LEGACY_ACTIVE_SESSION_KEY}:${userId}` : null;
}

function getList(response, key) {
    if (Array.isArray(response)) return response;
    if (Array.isArray(response?.[key])) return response[key];
    return [];
}

function getMetricList(response) {
    if (Array.isArray(response)) return response;

    if (Array.isArray(response?.repetitions_data)) {
        return response.repetitions_data;
    }

    if (Array.isArray(response?.metrics)) {
        return response.metrics;
    }

    if (Array.isArray(response?.items)) {
        return response.items;
    }

    return [];
}

function formatDateTime(value) {
    if (!value) return "Not available";

    const date = new Date(value);

    if (Number.isNaN(date.getTime())) return "Not available";

    return date.toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit",
    });
}

function formatValue(value) {
    if (value === null || value === undefined || value === "") {
        return "Not available";
    }

    if (typeof value === "object") {
        return JSON.stringify(value, null, 2);
    }

    return String(value);
}

function formatConfidence(value) {
    if (value === null || value === undefined || value === "") {
        return "Not available";
    }

    const numericValue = Number(value);

    if (!Number.isFinite(numericValue)) return "Not available";

    return `${(numericValue * 100).toFixed(1)}%`;
}

function makeClientSessionId() {
    if (typeof crypto !== "undefined" && crypto.randomUUID) {
        return crypto.randomUUID();
    }

    return `movexa-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function readStoredSession(storageKey) {
    if (!storageKey) return null;

    try {
        const value = localStorage.getItem(storageKey);
        return value ? JSON.parse(value) : null;
    } catch {
        return null;
    }
}

function saveStoredSession(storageKey, session) {
    if (!storageKey) return;

    try {
        if (session) {
            localStorage.setItem(storageKey, JSON.stringify(session));
        } else {
            localStorage.removeItem(storageKey);
        }
    } catch {
        // The server remains the source of truth if browser storage is unavailable.
    }
}

function ErrorNotice({ message, onRetry }) {
    return (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
            <div className="flex items-start gap-2">
                <AlertCircle size={18} className="mt-0.5 shrink-0" />

                <div className="flex-1">
                    <p className="font-semibold">Something needs attention</p>
                    <p className="mt-1 text-xs">{message}</p>

                    {onRetry && (
                        <button
                            onClick={onRetry}
                            className="mt-3 text-xs font-bold underline"
                        >
                            Retry
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

function MetricDetail({ label, value }) {
    return (
        <div className="rounded-lg bg-white p-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                {label}
            </p>

            <p className="mt-1 break-words text-sm font-semibold text-[#193B62]">
                {value}
            </p>
        </div>
    );
}

function MetricJsonDetail({ label, value }) {
    if (
        value === null ||
        value === undefined ||
        (Array.isArray(value) && value.length === 0) ||
        (typeof value === "object" &&
            !Array.isArray(value) &&
            Object.keys(value).length === 0)
    ) {
        return null;
    }

    return (
        <div className="mt-3">
            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                {label}
            </p>

            <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words rounded-lg bg-white p-3 text-xs leading-5 text-gray-700">
                {formatValue(value)}
            </pre>
        </div>
    );
}

function RepetitionMetricCard({ metric }) {
    const [expanded, setExpanded] = useState(false);

    const status = String(
        metric.assessment_status || "UNKNOWN"
    ).toUpperCase();

    const isAssessed = status === "ASSESSED";
    const setNumber =
        metric.movement_data?.set_number ?? metric.set_number ?? null;

    return (
        <article className="rounded-xl border border-[#D9E3ED] bg-[#F8FAFC] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                    <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                        {setNumber ? `Set ${setNumber} • Repetition` : "Repetition"}
                    </p>

                    <h3 className="mt-1 text-lg font-bold text-[#193B62]">
                        #{metric.rep_number ?? "—"}
                    </h3>
                </div>

                <span
                    className={`rounded-full px-3 py-1 text-[10px] font-bold ${isAssessed
                            ? "bg-emerald-50 text-emerald-700"
                            : status === "UNABLE_TO_ASSESS"
                                ? "bg-amber-50 text-amber-800"
                                : "bg-gray-100 text-gray-600"
                        }`}
                >
                    {status.replaceAll("_", " ")}
                </span>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                <MetricDetail
                    label="Range of motion"
                    value={
                        metric.range_of_motion === null ||
                            metric.range_of_motion === undefined
                            ? "Not available"
                            : `${metric.range_of_motion}°`
                    }
                />

                <MetricDetail
                    label="Confidence"
                    value={formatConfidence(metric.confidence)}
                />

                <MetricDetail
                    label={setNumber ? "Set / Rep" : "Repetition"}
                    value={
                        setNumber
                            ? `Set ${setNumber} • #${metric.rep_number ?? "—"}`
                            : (metric.rep_number ?? "—")
                    }
                />
            </div>

            <button
                onClick={() => setExpanded((current) => !current)}
                className="mt-4 flex w-full items-center justify-between border-t border-[#D9E3ED] pt-3 text-xs font-bold text-[#087F73]"
            >
                {expanded ? "Hide assessment details" : "View assessment details"}

                {expanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {expanded && (
                <div className="mt-3 space-y-3">
                    <MetricJsonDetail
                        label="Movement data"
                        value={metric.movement_data}
                    />

                    <MetricJsonDetail
                        label="Compensation flags"
                        value={metric.compensation_flags}
                    />

                    <MetricJsonDetail
                        label="Detected issues"
                        value={metric.detected_issues}
                    />

                    {metric.feedback && (
                        <div>
                            <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">
                                Feedback
                            </p>

                            <p className="mt-1 rounded-lg bg-white p-3 text-sm leading-6 text-gray-700">
                                {metric.feedback}
                            </p>
                        </div>
                    )}
                </div>
            )}
        </article>
    );
}
export default function PatientSession({
    onLogout,
    onNavigate,
    initialPrescriptionId = "",
    autoStart = false,
}) {
    const { user } = useAuth();
    const sessionStorageKey = getSessionStorageKey(user?.id);
    const autoStartedRef = useRef(false);

    useEffect(() => {
        try {
            // Remove the old shared key; it cannot be safely attributed to an account.
            localStorage.removeItem(LEGACY_ACTIVE_SESSION_KEY);
        } catch {
            // Browser storage may be unavailable.
        }
    }, []);

    const [prescriptions, setPrescriptions] = useState([]);
    const [exercises, setExercises] = useState([]);

    const [selectedPrescriptionId, setSelectedPrescriptionId] = useState(
        initialPrescriptionId ? String(initialPrescriptionId) : ""
    );

    const [activeSession, setActiveSession] = useState(() =>
        readStoredSession(sessionStorageKey)
    );

    const [metrics, setMetrics] = useState([]);
    const [recordedReps, setRecordedReps] = useState([]);
    const [savingReps, setSavingReps] = useState(false);
    const [metricsLoading, setMetricsLoading] = useState(false);
    const [metricsError, setMetricsError] = useState("");

    const [loading, setLoading] = useState(true);
    const [restoring, setRestoring] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [studioOpen, setStudioOpen] = useState(false);
    const [userClosedStudio, setUserClosedStudio] = useState(false);

    const [error, setError] = useState("");
    const [actionError, setActionError] = useState("");
    const [successMessage, setSuccessMessage] = useState("");

    const loadData = useCallback(async () => {

        try {
            const [prescriptionResponse, exerciseResponse] = await Promise.all([
                getPrescriptions(),
                getExercises(),
            ]);

            const prescriptionList = getList(
                prescriptionResponse,
                "prescriptions"
            ).filter((item) => item.is_active === true);

            const exerciseList = getList(exerciseResponse, "exercises");

            setPrescriptions(prescriptionList);
            setExercises(exerciseList);

            setSelectedPrescriptionId((current) => {
                const preferredId = initialPrescriptionId
                    ? String(initialPrescriptionId)
                    : current;

                if (
                    preferredId &&
                    prescriptionList.some(
                        (item) => String(item.id) === preferredId
                    )
                ) {
                    return preferredId;
                }

                return prescriptionList[0]?.id
                    ? String(prescriptionList[0].id)
                    : "";
            });
        } catch (err) {
            setError(
                err?.message || "Unable to load your active prescriptions."
            );
        } finally {
            setLoading(false);
        }
    }, [initialPrescriptionId]);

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

    // Restore the saved session from the backend after a page refresh.
    const activeSessionId = activeSession?.id;
    const activeSessionExerciseName = activeSession?.exercise_name;

    useEffect(() => {
        let cancelled = false;

        const restore = async () => {
            if (!activeSessionId) return;

            setRestoring(true);

            try {
                const response = await getSession(activeSessionId);

                if (cancelled) return;

                const restored = {
                    ...response,
                    id: activeSessionId,
                    exercise_name:
                        activeSessionExerciseName ||
                        response.exercise_name ||
                        "Prescribed exercise",
                };

                setActiveSession(restored);

                // Keep the most recent session locally, including terminal sessions.
                // This allows its saved metrics to remain accessible after a refresh.
                saveStoredSession(sessionStorageKey, restored);
            } catch (err) {
                if (!cancelled) {
                    setActionError(
                        `The saved session could not be refreshed from the server: ${err?.message || "Unknown error"
                        }. The locally saved session details are still shown.`
                    );
                }
            } finally {
                if (!cancelled) setRestoring(false);
            }
        };

        restore();

        return () => {
            cancelled = true;
        };
    }, [activeSessionId, activeSessionExerciseName, sessionStorageKey]);

    // Retrieve actual saved repetition metrics for the current session.
    const loadMetrics = useCallback(async () => {
        if (!activeSession?.id) {
            return;
        }

        const sessionId = activeSession.id;

        try {
            const response = await getSessionMetrics(sessionId);
            setMetrics(getMetricList(response));
        } catch (err) {
            setMetrics([]);
            setMetricsError(
                err?.message || "Unable to retrieve repetition metrics."
            );
        } finally {
            setMetricsLoading(false);
        }
    }, [activeSession]);

    useEffect(() => {
        let cancelled = false;

        Promise.resolve().then(() => {
            if (!cancelled) return loadMetrics();
            return undefined;
        });

        return () => {
            cancelled = true;
        };
    }, [loadMetrics]);

    const exerciseMap = useMemo(
        () =>
            new Map(
                exercises.map((exercise) => [String(exercise.id), exercise])
            ),
        [exercises]
    );

    const selectedPrescription = prescriptions.find(
        (item) => String(item.id) === String(selectedPrescriptionId)
    );

    const selectedExercise = selectedPrescription
        ? exerciseMap.get(String(selectedPrescription.exercise_id))
        : null;

    const activeExerciseId =
        activeSession?.exercise_id ||
        prescriptions.find(
            (item) => String(item.id) === String(activeSession?.prescription_id)
        )?.exercise_id;

    const activeExercise = activeExerciseId
        ? exerciseMap.get(String(activeExerciseId)) || null
        : null;

    const sessionIsOpen =
        activeSession &&
        ["IN_PROGRESS", "PENDING_SYNC"].includes(
            String(activeSession.status || "").toUpperCase()
        );

    const isInProgress =
        activeSession &&
        String(activeSession.status || "").toUpperCase() === "IN_PROGRESS";

    const assessedCount = metrics.filter(
        (item) => item.assessment_status === "ASSESSED"
    ).length;

    const unableToAssessCount = metrics.filter(
        (item) => item.assessment_status === "UNABLE_TO_ASSESS"
    ).length;

    const unsavedReps = useMemo(() => {
        const savedNumbers = new Set(metrics.map((item) => item.rep_number));
        return recordedReps.filter(
            (rep) => !savedNumbers.has(rep.rep_number)
        );
    }, [metrics, recordedReps]);

    const handleRepRecorded = useCallback((repMetric) => {
        setRecordedReps((prev) => {
            if (prev.some((item) => item.rep_number === repMetric.rep_number)) {
                return prev;
            }
            return [...prev, repMetric];
        });
    }, []);

    const handleAllSetsComplete = useCallback(() => {
        setSuccessMessage(
            "All target sets and repetitions are complete! Click Mark Completed to save your metrics and finish."
        );
    }, []);

    const savePendingReps = async () => {
        if (!activeSession?.id || unsavedReps.length === 0) {
            return 0;
        }

        const savedResponse = await saveSessionMetrics(
            activeSession.id,
            unsavedReps
        );
        const savedList = getMetricList(savedResponse);

        setMetrics((prev) => {
            const byRep = new Map(prev.map((item) => [item.rep_number, item]));
            savedList.forEach((item) => byRep.set(item.rep_number, item));
            return Array.from(byRep.values()).sort(
                (a, b) => a.rep_number - b.rep_number
            );
        });
        setRecordedReps([]);
        return savedList.length || unsavedReps.length;
    };

    const handleSaveRepsNow = async () => {
        if (!isInProgress || unsavedReps.length === 0) {
            return { ok: false, error: "No unsaved reps to save." };
        }

        setSavingReps(true);
        setActionError("");
        setSuccessMessage("");

        try {
            const count = await savePendingReps();
            setSuccessMessage(
                `Saved ${count} repetition metric${count === 1 ? "" : "s"} to the server.`
            );
            return { ok: true, count };
        } catch (err) {
            const msg =
                err?.message || "Unable to save recorded repetition metrics.";
            setActionError(msg);
            return { ok: false, error: msg };
        } finally {
            setSavingReps(false);
        }
    };

    const handleStartSession = useCallback(async () => {
        setActionError("");
        setSuccessMessage("");

        if (!selectedPrescription) {
            setActionError(
                "Choose an active prescription before starting a session."
            );
            return;
        }

        if (sessionIsOpen) {
            setActionError(
                "Finish or mark the current session incomplete before starting another."
            );
            return;
        }

        setSubmitting(true);

        const clientSessionId = makeClientSessionId();
        const startedAt = new Date().toISOString();

        try {
            const response = await createSession({
                prescription_id: selectedPrescription.id,
                client_session_id: clientSessionId,
                started_at: startedAt,
            });

            const session = {
                ...response,
                client_session_id:
                    response?.client_session_id || clientSessionId,
                started_at: response?.started_at || startedAt,
                exercise_id: selectedPrescription.exercise_id,
                exercise_name:
                    selectedPrescription.exercise_name ||
                    selectedExercise?.name ||
                    "Prescribed exercise",
                target_sets: selectedPrescription.target_sets,
                target_reps: selectedPrescription.target_reps,
            };

            setActiveSession(session);
            setMetrics([]);
            setRecordedReps([]);
            saveStoredSession(sessionStorageKey, session);
            setUserClosedStudio(false);
            setStudioOpen(true);

            setSuccessMessage(
                "Your session has started. Allow camera access in Live Camera Studio to begin pose tracking."
            );
        } catch (err) {
            setActionError(
                err?.message || "Unable to start your session. Please try again."
            );
        } finally {
            setSubmitting(false);
        }
    }, [
        selectedExercise,
        selectedPrescription,
        sessionIsOpen,
        sessionStorageKey,
    ]);

    // One-click start from My Exercises / Dashboard / Exercise Library.
    useEffect(() => {
        if (
            !autoStart ||
            autoStartedRef.current ||
            userClosedStudio ||
            loading ||
            restoring ||
            submitting
        ) {
            return;
        }

        // If an open session already exists for this exact prescription, jump straight back into camera.
        if (sessionIsOpen) {
            if (
                initialPrescriptionId &&
                String(activeSession?.prescription_id) === String(initialPrescriptionId)
            ) {
                autoStartedRef.current = true;
                Promise.resolve().then(() => setStudioOpen(true));
            }
            return;
        }

        if (
            !selectedPrescription ||
            String(selectedPrescription.id) !== String(initialPrescriptionId)
        ) {
            return;
        }
        autoStartedRef.current = true;
        Promise.resolve().then(() => handleStartSession());
    }, [
        activeSession?.prescription_id,
        autoStart,
        handleStartSession,
        initialPrescriptionId,
        loading,
        restoring,
        selectedPrescription,
        sessionIsOpen,
        submitting,
        userClosedStudio,
    ]);

    const handleFinishSession = async (status) => {
        if (!activeSession?.id) {
            setActionError("No active session is available to update.");
            return;
        }

        setSubmitting(true);
        setActionError("");
        setSuccessMessage("");

        let savedCount = 0;

        try {
            if (isInProgress && unsavedReps.length > 0) {
                savedCount = await savePendingReps();
            }

            const response = await completeSession(
                activeSession.id,
                status
            );

            const updatedSession = {
                ...activeSession,
                ...response,
                status: response?.status || status,
                completed_at:
                    response?.completed_at || new Date().toISOString(),
            };

            setActiveSession(updatedSession);
            setStudioOpen(false);
            // Preserve the last session so its metrics remain available after refresh.
            saveStoredSession(sessionStorageKey, updatedSession);

            if (autoStart) {
                onNavigate?.(status === "COMPLETED" ? "progress" : "exercises");
                return;
            }

            await loadMetrics();

            if (status === "COMPLETED") {
                setSuccessMessage(
                    savedCount > 0
                        ? `Session completed and ${savedCount} repetition metric${savedCount === 1 ? "" : "s"} saved.`
                        : "Session marked as completed."
                );
            } else {
                setSuccessMessage(
                    savedCount > 0
                        ? `Session marked as incomplete (${savedCount} repetition metric${savedCount === 1 ? "" : "s"} saved).`
                        : "Session marked as incomplete."
                );
            }
        } catch (err) {
            setStudioOpen(false);
            setUserClosedStudio(true);
            setActionError(
                err?.message || "Unable to update the session. Please try again."
            );
        } finally {
            setSubmitting(false);
        }
    };

    const handleExitStudio = useCallback(() => {
        setStudioOpen(false);
        setUserClosedStudio(true);
        if (autoStart && unsavedReps.length === 0) {
            onNavigate?.("exercises");
        }
    }, [autoStart, onNavigate, unsavedReps.length]);

    const isAutoLaunching =
        autoStart &&
        !userClosedStudio &&
        !actionError &&
        !error &&
        !studioOpen &&
        (loading ||
            restoring ||
            submitting ||
            (sessionIsOpen &&
                String(activeSession?.prescription_id) ===
                    String(initialPrescriptionId)) ||
            (!sessionIsOpen &&
                selectedPrescription &&
                String(selectedPrescription.id) ===
                    String(initialPrescriptionId)));

    if (isAutoLaunching) {
        return (
            <div className="fixed inset-0 z-50 bg-[#070D17] text-white flex items-center justify-center">
                <div className="text-center space-y-3 px-6">
                    <RefreshCw
                        className="mx-auto animate-spin text-teal-300"
                        size={30}
                    />
                    <p className="text-sm font-bold">
                        Starting Movexa AI Coach…
                    </p>
                    <p className="text-xs text-slate-400">
                        Opening your camera session.
                    </p>
                </div>
            </div>
        );
    }

    return (
        <>
            <PortalShell
                role="PATIENT"
                activeView="session"
                title="Exercise Session"
                subtitle="Start and review a guided session against your prescriptions"
                onNavigate={onNavigate}
                onLogout={onLogout}
                maxWidth="max-w-4xl"
            >
                    <section>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#087F73]">
                            Guided Rehabilitation
                        </p>

                        <h1 className="mt-1 text-2xl font-bold text-[#20252B] md:text-3xl">
                            Exercise Session
                        </h1>

                        <p className="mt-1 text-sm text-gray-500">
                            Start and review a session against one of your prescriptions.
                        </p>
                    </section>

                    {successMessage && (
                        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                            {successMessage}
                        </div>
                    )}

                    {actionError && <ErrorNotice message={actionError} />}

                    {error && <ErrorNotice message={error} onRetry={loadData} />}

                    {loading ? (
                        <div className="rounded-xl border border-[#D9E3ED] bg-white p-10 text-center">
                            <RefreshCw
                                className="mx-auto animate-spin text-[#087F73]"
                                size={24}
                            />

                            <p className="mt-3 text-sm text-gray-500">
                                Loading your active prescriptions...
                            </p>
                        </div>
                    ) : (
                        <section className="rounded-2xl border border-[#D9E3ED] bg-white p-5 shadow-sm md:p-7">
                            <div className="flex items-center gap-3">
                                <div className="rounded-xl bg-[#EAF1F8] p-2.5 text-[#087F73]">
                                    <Dumbbell size={21} />
                                </div>

                                <div>
                                    <h2 className="text-base font-bold">
                                        Choose your prescribed exercise
                                    </h2>

                                    <p className="mt-1 text-xs text-gray-500">
                                        Only active prescriptions can start a new session.
                                    </p>
                                </div>
                            </div>

                            {prescriptions.length === 0 ? (
                                <div className="mt-6 rounded-xl border border-dashed border-[#D9E3ED] bg-[#F8FAFC] p-8 text-center">
                                    <ClipboardList
                                        className="mx-auto text-gray-300"
                                        size={28}
                                    />

                                    <p className="mt-3 text-sm font-semibold text-[#193B62]">
                                        No active prescriptions available
                                    </p>

                                    <p className="mt-1 text-xs text-gray-500">
                                        Ask your physiotherapist to assign an exercise before
                                        starting a session.
                                    </p>
                                </div>
                            ) : (
                                <>
                                    <label className="mt-6 block text-xs font-bold text-[#193B62]">
                                        Active prescription
                                    </label>

                                    <select
                                        value={selectedPrescriptionId}
                                        onChange={(event) =>
                                            setSelectedPrescriptionId(event.target.value)
                                        }
                                        disabled={Boolean(sessionIsOpen)}
                                        className="mt-2 w-full rounded-xl border border-[#D9E3ED] bg-[#F4F7FB] p-3 text-sm text-[#193B62] outline-none focus:border-[#087F73] disabled:opacity-60"
                                    >
                                        {prescriptions.map((prescription) => {
                                            const exercise = exerciseMap.get(
                                                String(prescription.exercise_id)
                                            );

                                            return (
                                                <option
                                                    key={prescription.id}
                                                    value={prescription.id}
                                                >
                                                    {prescription.exercise_name ||
                                                        exercise?.name ||
                                                        "Prescribed exercise"}{" "}
                                                    — {prescription.target_sets} sets ×{" "}
                                                    {prescription.target_reps} reps
                                                </option>
                                            );
                                        })}
                                    </select>

                                    {selectedPrescription && (
                                        <div className="mt-4 rounded-xl bg-[#F4F7FB] p-4">
                                            <h3 className="text-sm font-bold text-[#193B62]">
                                                {selectedPrescription.exercise_name ||
                                                    selectedExercise?.name ||
                                                    "Prescribed exercise"}
                                            </h3>

                                            <div className="mt-3 grid grid-cols-2 gap-3">
                                                <div className="rounded-lg bg-white p-3">
                                                    <p className="text-[10px] font-bold uppercase text-gray-500">
                                                        Target sets
                                                    </p>

                                                    <p className="mt-1 text-xl font-bold">
                                                        {selectedPrescription.target_sets}
                                                    </p>
                                                </div>

                                                <div className="rounded-lg bg-white p-3">
                                                    <p className="text-[10px] font-bold uppercase text-gray-500">
                                                        Repetitions per set
                                                    </p>

                                                    <p className="mt-1 text-xl font-bold">
                                                        {selectedPrescription.target_reps}
                                                    </p>
                                                </div>
                                            </div>

                                            {selectedExercise?.instructions && (
                                                <p className="mt-3 whitespace-pre-line text-xs leading-5 text-gray-600">
                                                    {selectedExercise.instructions}
                                                </p>
                                            )}

                                            {selectedExercise?.video_url && (
                                                <div className="mt-3">
                                                    <ExerciseVideo
                                                        videoUrl={selectedExercise.video_url}
                                                        title={selectedExercise.name || "Exercise demo video"}
                                                        label="Demo Video"
                                                        compact
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    <button
                                        onClick={handleStartSession}
                                        disabled={
                                            submitting ||
                                            !selectedPrescription ||
                                            Boolean(sessionIsOpen)
                                        }
                                        className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl bg-[#087F73] px-5 py-3 text-sm font-bold text-white hover:bg-[#06655c] disabled:cursor-not-allowed disabled:opacity-50"
                                    >
                                        {submitting && (
                                            <RefreshCw size={15} className="animate-spin" />
                                        )}

                                        {submitting ? "Starting session..." : "Start Session"}
                                    </button>
                                </>
                            )}
                        </section>
                    )}

                    {activeSession && (
                        <section className="rounded-2xl border border-[#D9E3ED] bg-white p-5 shadow-sm md:p-7">
                            <div className="flex flex-wrap items-start justify-between gap-3">
                                <div>
                                    <p className="text-[10px] font-bold uppercase tracking-wider text-[#087F73]">
                                        Session record
                                    </p>

                                    <h2 className="mt-1 text-lg font-bold text-[#193B62]">
                                        {activeSession.exercise_name ||
                                            "Rehabilitation session"}
                                    </h2>

                                    <p className="mt-1 text-xs text-gray-500">
                                        Session ID: {activeSession.id}
                                    </p>
                                </div>

                                <span
                                    className={`rounded-full px-3 py-1 text-[10px] font-bold ${sessionIsOpen
                                            ? "bg-blue-50 text-blue-700"
                                            : activeSession.status === "COMPLETED"
                                                ? "bg-emerald-50 text-emerald-700"
                                                : "bg-amber-50 text-amber-700"
                                        }`}
                                >
                                    {String(activeSession.status || "UNKNOWN").replaceAll(
                                        "_",
                                        " "
                                    )}
                                </span>
                            </div>

                            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                <div className="rounded-xl bg-[#F4F7FB] p-3">
                                    <p className="text-[10px] font-bold uppercase text-gray-500">
                                        Started at
                                    </p>

                                    <p className="mt-1 text-sm font-semibold">
                                        {formatDateTime(activeSession.started_at)}
                                    </p>
                                </div>

                                <div className="rounded-xl bg-[#F4F7FB] p-3">
                                    <p className="text-[10px] font-bold uppercase text-gray-500">
                                        Target
                                    </p>

                                    <p className="mt-1 text-sm font-semibold">
                                        {activeSession.target_sets ?? "—"} sets ×{" "}
                                        {activeSession.target_reps ?? "—"} reps
                                    </p>
                                </div>
                            </div>

                            {restoring && (
                                <p className="mt-3 text-xs text-gray-500">
                                    Refreshing saved session from the server...
                                </p>
                            )}

                            {sessionIsOpen ? (
                                <>
                                    {String(activeSession.status || "").toUpperCase() === "PENDING_SYNC" ? (
                                        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                                            This session is marked as pending synchronization. The
                                            complete offline recording and metric-upload workflow is
                                            not implemented yet. Do not assume locally recorded
                                            analysis has reached the server.
                                        </div>
                                    ) : (
                                        <div className="mt-5 flex flex-col gap-4 rounded-2xl border border-[#BFE3DF] bg-gradient-to-br from-[#0F172A] via-[#12263F] to-[#0B4F4A] p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between">
                                            <div className="flex items-start gap-3">
                                                <div className="rounded-xl bg-teal-400/20 p-2.5 text-teal-300 ring-1 ring-teal-400/30">
                                                    <Camera size={22} />
                                                </div>
                                                <div>
                                                    <h3 className="text-sm font-bold text-white">
                                                        Live Camera Studio
                                                    </h3>
                                                    <p className="mt-1 max-w-md text-xs leading-5 text-slate-300">
                                                        Opens a full-screen workout view with corner
                                                        rep/set counters, pop-up feedback, body-points
                                                        visibility toggle, and 2D/3D hybrid angle
                                                        tracking.
                                                    </p>
                                                    <p className="mt-1.5 text-[11px] font-semibold text-teal-200">
                                                        Saved reps: {metrics.length}
                                                        {unsavedReps.length > 0
                                                            ? ` • Unsaved reps: ${unsavedReps.length}`
                                                            : ""}
                                                    </p>
                                                </div>
                                            </div>

                                            <button
                                                type="button"
                                                onClick={() => setStudioOpen(true)}
                                                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-teal-400 px-5 py-3 text-sm font-bold text-slate-950 transition hover:bg-teal-300"
                                            >
                                                <Maximize2 size={16} />
                                                Open Live Studio
                                            </button>
                                        </div>
                                    )}

                                    <div className="mt-5 flex flex-col gap-3 sm:flex-row">
                                        {isInProgress && unsavedReps.length > 0 && (
                                            <button
                                                onClick={handleSaveRepsNow}
                                                disabled={savingReps || submitting}
                                                className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-[#087F73] bg-white px-4 py-3 text-sm font-bold text-[#087F73] hover:bg-[#EAF1F8] disabled:opacity-50"
                                            >
                                                <Save size={16} />
                                                {savingReps
                                                    ? "Saving reps..."
                                                    : `Save Reps (${unsavedReps.length})`}
                                            </button>
                                        )}

                                        <button
                                            onClick={() => handleFinishSession("COMPLETED")}
                                            disabled={submitting || savingReps}
                                            className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#087F73] px-4 py-3 text-sm font-bold text-white hover:bg-[#06655c] disabled:opacity-50"
                                        >
                                            <CheckCircle2 size={16} />
                                            {unsavedReps.length > 0
                                                ? "Save & Complete"
                                                : "Mark Completed"}
                                        </button>

                                        <button
                                            onClick={() => handleFinishSession("INCOMPLETE")}
                                            disabled={submitting || savingReps}
                                            className="flex flex-1 items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-bold text-amber-800 hover:bg-amber-100 disabled:opacity-50"
                                        >
                                            <XCircle size={16} />
                                            Mark Incomplete
                                        </button>
                                    </div>
                                </>
                            ) : (
                                <div className="mt-4 rounded-xl border border-[#D9E3ED] bg-[#F8FAFC] p-3 text-xs leading-5 text-gray-600">
                                    This session is no longer active. Its saved assessment results
                                    remain available below. You can start another session using
                                    an active prescription.
                                </div>
                            )}
                        </section>
                    )}
                    {/* Saved repetition metrics */}
                    {activeSession?.id && (
                        <section className="rounded-2xl border border-[#D9E3ED] bg-white p-5 shadow-sm md:p-7">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                                <div className="flex items-center gap-3">
                                    <div className="rounded-xl bg-[#EAF1F8] p-2.5 text-[#087F73]">
                                        <BarChart3 size={21} />
                                    </div>

                                    <div>
                                        <h2 className="text-base font-bold text-[#193B62]">
                                            Repetition Assessment
                                        </h2>

                                        <p className="mt-1 text-xs text-gray-500">
                                            Saved assessment results for this session.
                                        </p>
                                    </div>
                                </div>

                                <button
                                    onClick={loadMetrics}
                                    disabled={metricsLoading}
                                    className="flex items-center gap-2 rounded-lg border border-[#D9E3ED] px-3 py-2 text-xs font-bold text-[#087F73] hover:bg-gray-50 disabled:opacity-50"
                                >
                                    <RefreshCw
                                        size={13}
                                        className={metricsLoading ? "animate-spin" : ""}
                                    />
                                    Refresh
                                </button>
                            </div>

                            {metricsLoading ? (
                                <div className="py-10 text-center">
                                    <RefreshCw
                                        className="mx-auto animate-spin text-[#087F73]"
                                        size={22}
                                    />

                                    <p className="mt-3 text-xs text-gray-500">
                                        Loading saved repetition metrics...
                                    </p>
                                </div>
                            ) : metricsError ? (
                                <div className="mt-5 rounded-xl border border-red-200 bg-red-50 p-4">
                                    <p className="text-sm font-semibold text-red-700">
                                        Unable to load repetition metrics
                                    </p>

                                    <p className="mt-1 text-xs text-red-600">
                                        {metricsError}
                                    </p>
                                </div>
                            ) : metrics.length === 0 ? (
                                <div className="mt-5 rounded-xl border border-dashed border-[#D9E3ED] bg-[#F8FAFC] p-8 text-center">
                                    <BarChart3
                                        className="mx-auto text-gray-300"
                                        size={28}
                                    />

                                    <p className="mt-3 text-sm font-semibold text-[#193B62]">
                                        {unsavedReps.length > 0
                                            ? `${unsavedReps.length} live rep${unsavedReps.length === 1 ? "" : "s"} recorded (not saved yet)`
                                            : "No repetition metrics saved"}
                                    </p>

                                    <p className="mt-1 text-xs leading-5 text-gray-500">
                                        {unsavedReps.length > 0
                                            ? "Click Save Reps or Save & Complete above to persist these metrics to the server."
                                            : "Assessment results will appear here after you complete reps with the camera tracker and save them."}
                                    </p>
                                </div>
                            ) : (
                                <>
                                    <div className="mt-5 grid grid-cols-2 gap-3">
                                        <div className="rounded-xl bg-[#F4F7FB] p-3">
                                            <p className="text-[10px] font-bold uppercase text-gray-500">
                                                Assessed repetitions
                                            </p>

                                            <p className="mt-1 text-2xl font-bold text-emerald-700">
                                                {assessedCount}
                                            </p>
                                        </div>

                                        <div className="rounded-xl bg-[#F4F7FB] p-3">
                                            <p className="text-[10px] font-bold uppercase text-gray-500">
                                                Unable to assess
                                            </p>

                                            <p className="mt-1 text-2xl font-bold text-amber-700">
                                                {unableToAssessCount}
                                            </p>
                                        </div>
                                    </div>

                                    <div className="mt-5 space-y-3">
                                        {metrics.map((metric, index) => (
                                            <RepetitionMetricCard
                                                key={metric.id || metric.rep_number || index}
                                                metric={metric}
                                            />
                                        ))}
                                    </div>
                                </>
                            )}
                        </section>
                    )}

                    <section className="rounded-2xl border border-[#D9E3ED] bg-white p-5">
                        <div className="flex items-start gap-3">
                            <Clock3 className="mt-0.5 text-[#087F73]" size={19} />

                            <div>
                                <h3 className="text-sm font-bold text-[#193B62]">
                                    Assessment data &amp; privacy
                                </h3>

                                <p className="mt-1 text-xs leading-5 text-gray-500">
                                    Live pose tracking runs locally in your browser using MediaPipe
                                    Pose—no camera video is uploaded. Repetition counts, joint
                                    angles, confidence scores, and posture cues are saved to the
                                    backend when you click Save Reps or finish the session.
                                    Results are guidance cues for your prototype, not a clinical
                                    diagnosis.
                                </p>
                            </div>
                        </div>
                    </section>
            </PortalShell>

            {studioOpen && isInProgress && (
                <CameraCoach
                    key={activeSession.id}
                    sessionId={activeSession.id}
                    exercise={activeExercise}
                    exerciseName={
                        activeSession.exercise_name ||
                        activeExercise?.name ||
                        "Rehabilitation session"
                    }
                    targetSets={activeSession.target_sets ?? 3}
                    targetReps={activeSession.target_reps ?? 10}
                    existingRepCount={metrics.length + unsavedReps.length}
                    unsavedCount={unsavedReps.length}
                    savingReps={savingReps}
                    submitting={submitting}
                    onRepRecorded={handleRepRecorded}
                    onAllSetsComplete={handleAllSetsComplete}
                    onSaveReps={handleSaveRepsNow}
                    onFinishSession={handleFinishSession}
                    onExit={handleExitStudio}
                />
            )}
        </>
    );
}