import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  Plus,
  RefreshCw,
  Users,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import { getAppointments } from "../../api/appointments";
import {
  getPhysiotherapistDashboard,
  getPhysiotherapistPatients,
} from "../../api/dashboard";
import EmptyState from "../../components/common/EmptyState";
import PortalShell from "../../components/common/PortalShell";
import StatCard from "../../components/common/StatCard";
import StatusBadge from "../../components/common/StatusBadge";

const formatDate = (value) => {
  if (!value) return "No sessions yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
};

export default function PhysioDashboard({ onLogout, onNavigate }) {
  const cachedDash = peekApiCache("/api/physiotherapists/me/dashboard");
  const cachedPatients = peekApiCache("/api/physiotherapists/me/patients");

  const [dashboard, setDashboard] = useState(cachedDash || null);
  const [patients, setPatients] = useState(() =>
    Array.isArray(cachedPatients) ? cachedPatients : []
  );
  const [appointments, setAppointments] = useState(
    () => peekApiCache("/api/appointments") || []
  );
  const [loading, setLoading] = useState(!cachedDash);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");

  const loadDashboard = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }
    setError("");
    try {
      const [dashboardData, patientsData, apptsData] = await Promise.all([
        getPhysiotherapistDashboard(),
        getPhysiotherapistPatients(),
        getAppointments().catch(() => []),
      ]);
      setDashboard(dashboardData);
      setPatients(Array.isArray(patientsData) ? patientsData : []);
      setAppointments(Array.isArray(apptsData) ? apptsData : []);
    } catch (err) {
      setError(err?.message || "Unable to load your dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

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

  const summary = dashboard?.summary || {};
  const physiotherapist = dashboard?.physiotherapist || {};
  const recentSessions = dashboard?.recent_sessions || [];
  const assessmentTotal = summary.total_repetitions ?? 0;
  const assessmentRate =
    assessmentTotal > 0
      ? Math.round(((summary.assessed_repetitions ?? 0) / assessmentTotal) * 100)
      : 0;

  return (
    <PortalShell
      role="PHYSIOTHERAPIST"
      activeView="physio-dashboard"
      title="Clinical Dashboard"
      subtitle="Overview of your assigned patients and sessions"
      onNavigate={onNavigate}
      onLogout={onLogout}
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
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-28 rounded-2xl border border-[#D9E3ED] bg-white animate-pulse"
              />
            ))}
          </div>
          <div className="h-56 rounded-2xl border border-[#D9E3ED] bg-white animate-pulse" />
        </div>
      ) : error && !dashboard ? (
        <div className="rounded-2xl border border-red-200 bg-white p-8 text-center space-y-3">
          <AlertCircle className="mx-auto text-red-500" size={26} />
          <p className="text-sm font-semibold text-red-600">{error}</p>
          <button
            type="button"
            onClick={() => loadDashboard({ bypassCache: true })}
            className="rounded-xl bg-[#087F73] hover:bg-[#06655c] px-5 py-2 text-xs font-bold text-white cursor-pointer"
          >
            Try Again
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                Welcome back{physiotherapist.full_name ? `, ${physiotherapist.full_name}` : ""}
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                Status:{" "}
                <strong className="text-[#087F73]">
                  {physiotherapist.verification_status || "PENDING"}
                </strong>
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onNavigate?.("physio-patients")}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#D9E3ED] bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-bold text-[#193B62] cursor-pointer"
              >
                <Users size={14} />
                Invite Patient
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.("physio-prescriptions")}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#087F73] hover:bg-[#06655c] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
              >
                <Plus size={14} />
                New Prescription
              </button>
            </div>
          </div>

          {(() => {
            const pendingCount = appointments.filter(
              (a) => a.status === "PENDING_PHYSIO"
            ).length;
            if (pendingCount === 0) return null;
            return (
              <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="rounded-xl bg-amber-600 p-2 text-white shrink-0">
                    <CalendarClock size={16} />
                  </div>
                  <div>
                    <p className="text-sm font-bold text-[#0F2742]">
                      {pendingCount === 1
                        ? "1 pending appointment request"
                        : `${pendingCount} pending appointment requests`}
                    </p>
                    <p className="text-xs text-amber-900/80 mt-0.5">
                      Accept, decline, or propose a new time in Appointments.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate?.("appointments")}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 px-4 py-2 text-xs font-bold text-white cursor-pointer"
                >
                  Review Request{pendingCount === 1 ? "" : "s"}
                  <ArrowRight size={13} />
                </button>
              </section>
            );
          })()}

          {/* Clickable Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => onNavigate?.("physio-patients")}
              className="text-left rounded-xl transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <StatCard
                label="Active Patients"
                value={summary.active_patients ?? patients.length}
                icon={Users}
                description="View & manage assignments"
              />
            </button>
            <button
              type="button"
              onClick={() => onNavigate?.("physio-prescriptions")}
              className="text-left rounded-xl transition hover:-translate-y-0.5 hover:shadow-md cursor-pointer"
            >
              <StatCard
                label="Active Prescriptions"
                value={summary.active_prescriptions ?? 0}
                icon={ClipboardList}
                description="Manage assigned plans"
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
                icon={CheckCircle2}
                description={`${summary.total_sessions ?? 0} total recorded`}
              />
            </button>
          </div>

          {/* Repetition Assessment */}
          <section className="bg-white border border-[#D9E3ED] rounded-2xl p-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <div>
                <h2 className="font-bold text-sm text-[#193B62]">
                  Repetition Assessment
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assessment quality across your patients' recorded repetitions
                </p>
              </div>
              <span className="text-xl font-bold text-[#087F73]">
                {assessmentTotal > 0 ? `${assessmentRate}%` : "—"}
              </span>
            </div>

            <div className="h-2 bg-[#EAF1F8] rounded-full overflow-hidden mt-4">
              <div
                className="h-full bg-[#087F73] rounded-full transition-all"
                style={{ width: `${assessmentRate}%` }}
              />
            </div>

            <div className="flex flex-wrap gap-x-5 gap-y-2 mt-3 text-[11px] text-slate-500">
              <span>
                Assessed:{" "}
                <strong className="text-[#193B62]">
                  {summary.assessed_repetitions ?? 0}
                </strong>
              </span>
              <span>
                Unable to assess:{" "}
                <strong className="text-[#193B62]">
                  {summary.unable_to_assess_repetitions ?? 0}
                </strong>
              </span>
              <span>
                Total repetitions:{" "}
                <strong className="text-[#193B62]">{assessmentTotal}</strong>
              </span>
            </div>
          </section>

          {/* Clickable Assigned Patients */}
          <section className="bg-white border border-[#D9E3ED] rounded-2xl overflow-hidden shadow-sm">
            <div className="p-5 border-b border-[#E8EEF4] flex flex-col sm:flex-row sm:justify-between sm:items-center gap-3">
              <div>
                <h2 className="font-bold text-sm text-[#193B62]">
                  Assigned Patients
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Click any patient to manage their assignment or prescriptions
                </p>
              </div>

              <button
                type="button"
                onClick={() => onNavigate?.("physio-patients")}
                className="text-xs font-bold text-[#087F73] hover:underline whitespace-nowrap cursor-pointer"
              >
                View All ({patients.length}) →
              </button>
            </div>

            {patients.length === 0 ? (
              <EmptyState message="No patients are currently assigned to you. Send an invite from Patients." />
            ) : (
              <div className="divide-y divide-[#E8EEF4]">
                {patients.map((patient) => (
                  <button
                    key={patient.patient_id}
                    type="button"
                    onClick={() => onNavigate?.("physio-patients")}
                    className="w-full text-left p-4 md:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition cursor-pointer group"
                  >
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold text-[#193B62] group-hover:text-[#087F73]">
                        {patient.full_name || "Unnamed patient"}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {patient.affected_area || "Affected area not specified"}
                        {patient.injury ? ` • ${patient.injury}` : ""}
                      </p>
                      <p className="text-[11px] text-slate-400 mt-0.5">
                        {patient.email || "No email available"}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                      <span>
                        <strong className="text-[#193B62]">
                          {patient.active_prescriptions ?? 0}
                        </strong>{" "}
                        active rx
                      </span>
                      <span>
                        <strong className="text-[#193B62]">
                          {patient.total_sessions ?? 0}
                        </strong>{" "}
                        sessions
                      </span>
                      <span className="text-[11px]">
                        Last: {formatDate(patient.last_session_at)}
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

          {/* Clickable Recent Sessions */}
          <section className="bg-white border border-[#D9E3ED] rounded-2xl overflow-hidden shadow-sm">
            <div className="p-5 border-b border-[#E8EEF4]">
              <h2 className="font-bold text-sm text-[#193B62]">
                Recent Sessions
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Latest rehabilitation activity
              </p>
            </div>

            {recentSessions.length === 0 ? (
              <EmptyState message="No rehabilitation sessions have been recorded yet." />
            ) : (
              <div className="divide-y divide-[#E8EEF4]">
                {recentSessions.map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    onClick={() => onNavigate?.("physio-patients")}
                    className="w-full text-left p-4 md:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 transition cursor-pointer"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-[#193B62]">
                        {session.exercise_name || "Rehabilitation session"}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {formatDate(session.started_at)}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3">
                      <span className="text-xs text-slate-500 inline-flex items-center gap-1">
                        <Activity size={13} />
                        {session.total_repetitions ?? 0} reps
                      </span>
                      <StatusBadge status={session.status} />
                    </div>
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
