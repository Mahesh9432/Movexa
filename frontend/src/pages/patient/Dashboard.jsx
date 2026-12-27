import { useCallback, useEffect, useState } from "react";
import {
  ArrowRight,
  Bell,
  CalendarClock,
  ChevronRight,
  Play,
  RefreshCw,
} from "lucide-react";
import { clearApiCache, peekApiCache } from "../../api/api";
import { getAppointments } from "../../api/appointments";
import { getConnectionRequests } from "../../api/connections";
import { getPatientDashboard } from "../../api/dashboard";
import PortalShell from "../../components/common/PortalShell";
import StatCard from "../../components/common/StatCard";
import StatusBadge from "../../components/common/StatusBadge";

function formatDate(value) {
  if (!value) return "Not available";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Not available";

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function LoadingState() {
  return (
    <div className="space-y-6">
      <div className="animate-pulse space-y-2.5">
        <div className="h-8 w-64 bg-slate-200 rounded-lg" />
        <div className="h-4 w-80 bg-slate-200 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[1, 2, 3].map((item) => (
          <div
            key={item}
            className="h-28 bg-white border border-[#D9E3ED] rounded-2xl animate-pulse"
          />
        ))}
      </div>

      <div className="h-52 bg-white border border-[#D9E3ED] rounded-2xl animate-pulse" />
    </div>
  );
}

function ErrorState({ message, onRetry }) {
  return (
    <div className="bg-white border border-red-200 rounded-2xl p-6 text-center">
      <h2 className="font-bold text-[#193B62]">Unable to load dashboard</h2>
      <p className="text-sm text-gray-500 mt-2">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-4 bg-[#087F73] hover:bg-[#06655c] text-white px-5 py-2 rounded-xl text-sm font-semibold cursor-pointer"
      >
        Try Again
      </button>
    </div>
  );
}

export default function PatientDashboard({ onLogout, onNavigate }) {
  const cachedDashboard = peekApiCache("/api/patients/me/dashboard");
  const [dashboard, setDashboard] = useState(cachedDashboard || null);
  const [pendingRequests, setPendingRequests] = useState(
    () => peekApiCache("/api/patients/me/connection-requests") || []
  );
  const [appointments, setAppointments] = useState(
    () => peekApiCache("/api/appointments") || []
  );
  const [loading, setLoading] = useState(!cachedDashboard);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }

    try {
      const [response, requests, appts] = await Promise.all([
        getPatientDashboard(),
        getConnectionRequests().catch(() => []),
        getAppointments().catch(() => []),
      ]);
      setDashboard(response);
      setPendingRequests(Array.isArray(requests) ? requests : []);
      setAppointments(Array.isArray(appts) ? appts : []);
      setError("");
    } catch (err) {
      if (!cachedDashboard) setDashboard(null);
      setError(
        err.message || "Something went wrong while loading your dashboard."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cachedDashboard]);

  useEffect(() => {
    let cancelled = false;

    Promise.resolve().then(() => {
      if (!cancelled) return loadDashboard();
      return undefined;
    });

    return () => {
      cancelled = true;
    };
  }, [loadDashboard]);

  const patientName = dashboard?.patient?.full_name || "Patient";
  const summary = dashboard?.summary || {};
  const prescriptions = dashboard?.active_prescriptions || [];
  const sessions = dashboard?.recent_sessions || [];
  const inProgressSession = sessions.find(
    (s) => String(s.status || "").toUpperCase() === "IN_PROGRESS"
  );

  const totalRepetitions = summary.total_repetitions || 0;
  const assessedRepetitions = summary.assessed_repetitions || 0;
  const assessmentRate =
    totalRepetitions > 0
      ? Math.round((assessedRepetitions / totalRepetitions) * 100)
      : null;

  return (
    <PortalShell
      role="PATIENT"
      activeView="dashboard"
      title="Dashboard Overview"
      subtitle="Your rehabilitation journey"
      onNavigate={onNavigate}
      onLogout={onLogout}
      maxWidth="max-w-5xl"
      headerActions={
        <button
          type="button"
          onClick={() => loadDashboard({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E3ED] bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      {loading ? (
        <LoadingState />
      ) : error && !dashboard ? (
        <ErrorState message={error} onRetry={() => loadDashboard({ bypassCache: true })} />
      ) : (
        <>
          {/* Welcome */}
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                Welcome back, {patientName}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                {[
                  dashboard?.patient?.affected_area,
                  dashboard?.patient?.injury,
                ]
                  .filter(Boolean)
                  .join(" • ") || "Your rehabilitation activity and progress overview."}
              </p>
            </div>

            {inProgressSession ? (
              <button
                type="button"
                onClick={() => onNavigate?.("session")}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 hover:bg-blue-700 px-4 py-2.5 text-xs font-bold text-white shadow-sm cursor-pointer shrink-0"
              >
                <Play size={14} />
                Resume Active Session
              </button>
            ) : prescriptions.length > 0 ? (
              <button
                type="button"
                onClick={() => onNavigate?.("session", prescriptions[0].id)}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#087F73] hover:bg-[#06655c] px-4 py-2.5 text-xs font-bold text-white shadow-sm cursor-pointer shrink-0"
              >
                <Play size={14} />
                Start Next Exercise
              </button>
            ) : null}
          </div>

          {/* Pending Physiotherapist Invite Banner -> opens Profile Care section directly */}
          {pendingRequests.length > 0 && (
            <section className="rounded-2xl border border-teal-200 bg-teal-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-[#087F73] p-2 text-white shrink-0">
                  <Bell size={16} />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#193B62]">
                    {pendingRequests.length === 1
                      ? `${pendingRequests[0].full_name} wants to connect with you`
                      : `${pendingRequests.length} physiotherapist connection requests pending`}
                  </p>
                  <p className="text-xs text-teal-900/80 mt-0.5">
                    Review and accept or decline on your Profile before sharing injury details or progress.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.("profile-care")}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#087F73] hover:bg-[#06655c] px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Review Request{pendingRequests.length === 1 ? "" : "s"}
                <ArrowRight size={13} />
              </button>
            </section>
          )}

          {/* Rescheduled Appointment Banner */}
          {appointments.some((a) => a.status === "RESCHEDULE_REQUESTED") && (
            <section className="rounded-2xl border border-sky-200 bg-sky-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-sky-600 p-2 text-white shrink-0">
                  <CalendarClock size={16} />
                </div>
                <div>
                  <p className="text-sm font-bold text-[#0F2742]">
                    Your physiotherapist proposed a new appointment time
                  </p>
                  <p className="text-xs text-sky-900/80 mt-0.5">
                    Review the updated slot and accept or decline in Appointments.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate?.("appointments")}
                className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
              >
                Review Time
                <ArrowRight size={13} />
              </button>
            </section>
          )}

          {/* Statistics (clickable) */}
          <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => onNavigate?.("exercises")}
              className="text-left rounded-xl transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <StatCard
                label="Active Prescriptions"
                value={summary.active_prescriptions ?? 0}
                description="Click to view & start exercises"
              />
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.("progress")}
              className="text-left rounded-xl transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <StatCard
                label="Completed Sessions"
                value={summary.completed_sessions ?? 0}
                description={`${summary.total_sessions ?? 0} total sessions`}
              />
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.("progress")}
              className="text-left rounded-xl transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <StatCard
                label="Repetition Assessment Rate"
                value={assessmentRate === null ? "—" : `${assessmentRate}%`}
                description={
                  totalRepetitions > 0
                    ? `${assessedRepetitions} of ${totalRepetitions} reps assessed`
                    : "No repetition data recorded yet"
                }
              />
            </button>
          </section>

          {/* Prescribed Exercises (every card launches the session directly!) */}
          <section className="bg-white border border-[#D9E3ED] rounded-2xl p-5 shadow-sm">
            <div className="flex justify-between items-center mb-4">
              <div>
                <h3 className="font-bold text-sm">
                  Today's Prescribed Routine
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any exercise to jump straight into a live camera session
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate?.("exercises")}
                className="text-xs text-[#087F73] font-semibold hover:underline cursor-pointer"
              >
                View All →
              </button>
            </div>

            {prescriptions.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm font-semibold text-slate-600">
                  No active prescriptions yet
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Your physiotherapist's prescribed exercises will appear here once assigned.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {prescriptions.map((prescription) => (
                  <button
                    key={prescription.id}
                    type="button"
                    onClick={() => onNavigate?.("session", prescription.id)}
                    className="w-full text-left flex flex-wrap justify-between items-center gap-3 border border-[#D9E3ED] hover:border-[#087F73] hover:bg-[#F5FBFA] rounded-xl p-4 transition cursor-pointer group"
                  >
                    <div>
                      <p className="text-sm font-bold text-[#193B62] group-hover:text-[#087F73]">
                        {prescription.exercise_name || "Exercise"}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {prescription.target_sets} sets × {prescription.target_reps} reps
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-bold px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 inline-flex items-center gap-1">
                        <Play size={11} />
                        Start
                      </span>
                      <ChevronRight
                        size={16}
                        className="text-slate-400 group-hover:text-[#087F73]"
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* Recent Sessions (clickable rows) */}
          <section className="bg-white border border-[#D9E3ED] rounded-2xl p-5 shadow-sm">
            <div className="flex justify-between items-center mb-3">
              <div>
                <h3 className="font-bold text-sm">Recent Sessions</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Your latest recorded rehabilitation sessions
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate?.("progress")}
                className="text-xs text-[#087F73] font-semibold hover:underline cursor-pointer"
              >
                View Progress →
              </button>
            </div>

            {sessions.length === 0 ? (
              <div className="text-center py-8">
                <p className="text-sm font-semibold text-slate-600">
                  No sessions recorded yet
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Your completed rehabilitation sessions will appear here.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-[#E8EEF4]">
                {sessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onNavigate?.("session")}
                    className="w-full text-left py-3.5 px-2 -mx-2 rounded-xl hover:bg-slate-50 flex flex-wrap justify-between items-center gap-3 transition cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-semibold text-[#193B62]">
                        {session.exercise_name || "Rehabilitation Session"}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatDate(session.started_at)} •{" "}
                        {session.assessed_repetitions ?? 0} assessed /{" "}
                        {session.total_repetitions ?? 0} reps
                      </p>
                    </div>

                    <StatusBadge status={session.status} />
                  </button>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </PortalShell>
  );
}
