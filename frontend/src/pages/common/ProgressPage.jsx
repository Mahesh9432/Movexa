import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { clearApiCache, peekApiCache } from "../../api/api";
import {
  getMyProgress,
  getPatientProgress,
  getPhysiotherapistPatients,
} from "../../api/dashboard";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import StatCard from "../../components/common/StatCard";
import StatusBadge from "../../components/common/StatusBadge";

function formatShortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

function formatDateTime(value) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function averageRom(reps = []) {
  const values = reps
    .map((r) => r?.range_of_motion)
    .filter((v) => typeof v === "number" && Number.isFinite(v));
  if (values.length === 0) return null;
  return Number((values.reduce((sum, v) => sum + v, 0) / values.length).toFixed(1));
}

export default function ProgressPage({
  role = "PATIENT",
  onLogout,
  onNavigate,
}) {
  const isPhysio = role === "PHYSIOTHERAPIST";
  const [searchParams, setSearchParams] = useSearchParams();
  const requestedPatientId = searchParams.get("patient") || "";

  const cachedPatients = isPhysio
    ? peekApiCache("/api/physiotherapists/me/patients")
    : null;

  const [patients, setPatients] = useState(() =>
    Array.isArray(cachedPatients) ? cachedPatients : []
  );
  const [selectedPatientId, setSelectedPatientId] = useState(
    () => requestedPatientId || (Array.isArray(cachedPatients) ? cachedPatients[0]?.patient_id || "" : "")
  );
  const [progress, setProgress] = useState(() =>
    !isPhysio ? peekApiCache("/api/patients/me/progress") || null : null
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [expandedSessionId, setExpandedSessionId] = useState(null);

  const loadData = useCallback(
    async ({ bypassCache = false, patientOverride = null } = {}) => {
      if (bypassCache) {
        clearApiCache();
        setRefreshing(true);
      }
      setError("");

      try {
        if (!isPhysio) {
          const data = await getMyProgress();
          setProgress(data);
        } else {
          const patientList = await getPhysiotherapistPatients();
          const safeList = Array.isArray(patientList) ? patientList : [];
          setPatients(safeList);

          const candidate =
            patientOverride ||
            (selectedPatientId &&
              safeList.some((p) => p.patient_id === selectedPatientId) &&
              selectedPatientId) ||
            (requestedPatientId &&
              safeList.some((p) => p.patient_id === requestedPatientId) &&
              requestedPatientId) ||
            safeList[0]?.patient_id ||
            "";

          setSelectedPatientId(candidate);

          if (candidate) {
            const data = await getPatientProgress(candidate);
            setProgress(data);
          } else {
            setProgress(null);
          }
        }
      } catch (err) {
        setError(err?.message || "Unable to load progress data.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [isPhysio, requestedPatientId, selectedPatientId]
  );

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

  const handleSelectPatient = async (nextId) => {
    setSelectedPatientId(nextId);
    setExpandedSessionId(null);
    setSearchParams(nextId ? { patient: nextId } : {});
    if (!nextId) {
      setProgress(null);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const data = await getPatientProgress(nextId);
      setProgress(data);
    } catch (err) {
      setError(err?.message || "Unable to load this patient's progress.");
    } finally {
      setLoading(false);
    }
  };

  const summary = progress?.summary || {};
  const sessions = useMemo(() => progress?.sessions || [], [progress]);

  const chartData = useMemo(() => {
    return [...sessions]
      .reverse()
      .map((session, idx) => ({
        label: `${formatShortDate(session.started_at)} #${idx + 1}`,
        shortDate: formatShortDate(session.started_at),
        exercise: session.exercise_name || "Session",
        avgRom: averageRom(session.repetitions_data),
        assessed: session.assessed_repetitions ?? 0,
        unable: session.unable_to_assess_repetitions ?? 0,
      }));
  }, [sessions]);

  const romPoints = useMemo(
    () => chartData.filter((item) => item.avgRom !== null),
    [chartData]
  );

  const overallAvgRom = useMemo(() => {
    if (romPoints.length === 0) return null;
    const sum = romPoints.reduce((acc, item) => acc + item.avgRom, 0);
    return Number((sum / romPoints.length).toFixed(1));
  }, [romPoints]);

  const totalReps = summary.total_repetitions ?? 0;
  const assessedReps = summary.assessed_repetitions ?? 0;
  const assessmentRate =
    totalReps > 0 ? Math.round((assessedReps / totalReps) * 100) : null;

  return (
    <PortalShell
      role={role}
      activeView="progress"
      title="Progress & Analytics"
      subtitle={
        isPhysio
          ? "Review range-of-motion trends and session details by patient"
          : "Track your range of motion and completed sessions over time"
      }
      onNavigate={onNavigate}
      onLogout={onLogout}
      maxWidth="max-w-5xl"
      headerActions={
        <button
          type="button"
          onClick={() =>
            loadData({ bypassCache: true, patientOverride: selectedPatientId || null })
          }
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4B5E73] hover:bg-[#F6F8FB] disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          category={isPhysio ? "Clinical Progress" : "Recovery Trends"}
          title="Progress & Analytics"
          subtitle={
            isPhysio
              ? "Select any assigned patient to inspect ROM trends and repetition quality."
              : "See how your range of motion and session consistency are evolving."
          }
        />

        {isPhysio && patients.length > 0 && (
          <div className="w-full sm:w-72 shrink-0">
            <label
              htmlFor="progress-patient"
              className="block text-[11px] font-bold uppercase tracking-wider text-[#64748B] mb-1.5"
            >
              Patient
            </label>
            <select
              id="progress-patient"
              value={selectedPatientId}
              onChange={(e) => handleSelectPatient(e.target.value)}
              className="movexa-input"
            >
              {patients.map((p) => (
                <option key={p.patient_id} value={p.patient_id}>
                  {p.full_name}
                  {p.affected_area ? ` — ${p.affected_area}` : ""}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 flex items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          {error}
        </div>
      )}

      {loading ? (
        <div className="movexa-card p-12 text-center">
          <RefreshCw className="mx-auto animate-spin text-[#0A7C72]" size={24} />
          <p className="mt-3 text-sm text-[#64748B]">Loading progress charts...</p>
        </div>
      ) : isPhysio && patients.length === 0 ? (
        <div className="movexa-card p-10 text-center space-y-3">
          <TrendingUp className="mx-auto text-slate-300" size={30} />
          <h2 className="text-sm font-bold text-[#0F2742]">
            No assigned patients yet
          </h2>
          <p className="text-xs text-[#64748B]">
            Invite a patient and wait for them to accept before viewing progress reports.
          </p>
          <button
            type="button"
            onClick={() => onNavigate?.("physio-patients")}
            className="rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-5 py-2.5 text-xs font-bold text-white"
          >
            Go to Patients
          </button>
        </div>
      ) : (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <StatCard
              label="Total Sessions"
              value={summary.total_sessions ?? 0}
              icon={Activity}
              description="All recorded sessions"
            />
            <StatCard
              label="Completed"
              value={summary.completed_sessions ?? 0}
              icon={CheckCircle2}
              description="Marked finished"
            />
            <StatCard
              label="Assessment Rate"
              value={assessmentRate === null ? "—" : `${assessmentRate}%`}
              description={
                totalReps > 0
                  ? `${assessedReps} / ${totalReps} reps`
                  : "No reps yet"
              }
            />
            <StatCard
              label="Avg ROM"
              value={overallAvgRom === null ? "—" : `${overallAvgRom}°`}
              icon={TrendingUp}
              description="Across assessed sessions"
            />
          </div>

          {/* Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <section className="movexa-card p-5">
              <h2 className="text-sm font-bold text-[#0F2742]">
                Range of Motion Trend
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Average peak ROM (degrees) per session
              </p>

              {romPoints.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-[#7C8EA1] border border-dashed border-[#E2E8F0] rounded-xl mt-4">
                  Complete a session with camera tracking to plot ROM.
                </div>
              ) : (
                <div className="h-60 mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={romPoints} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <defs>
                        <linearGradient id="movexaRomFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="5%" stopColor="#0A7C72" stopOpacity={0.22} />
                          <stop offset="95%" stopColor="#0A7C72" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} unit="°" />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          border: "1px solid #E2E8F0",
                          fontSize: 12,
                        }}
                        formatter={(val) => [`${val}°`, "Avg ROM"]}
                      />
                      <Area
                        type="monotone"
                        dataKey="avgRom"
                        stroke="#0A7C72"
                        strokeWidth={2.5}
                        fill="url(#movexaRomFill)"
                        dot={{ r: 3.5, fill: "#0A7C72", strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            <section className="movexa-card p-5">
              <h2 className="text-sm font-bold text-[#0F2742]">
                Repetition Quality
              </h2>
              <p className="text-xs text-[#64748B] mt-0.5">
                Assessed vs unable-to-assess reps per session
              </p>

              {chartData.length === 0 ? (
                <div className="h-56 flex items-center justify-center text-xs text-[#7C8EA1] border border-dashed border-[#E2E8F0] rounded-xl mt-4">
                  Session repetition totals will appear here once recorded.
                </div>
              ) : (
                <div className="h-60 mt-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                      <XAxis dataKey="shortDate" tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "#64748B" }} axisLine={false} tickLine={false} />
                      <Tooltip
                        contentStyle={{
                          borderRadius: 12,
                          border: "1px solid #E2E8F0",
                          fontSize: 12,
                        }}
                      />
                      <Bar dataKey="assessed" name="Assessed" stackId="reps" fill="#0A7C72" radius={[0, 0, 4, 4]} />
                      <Bar dataKey="unable" name="Unable to Assess" stackId="reps" fill="#F59E0B" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          </div>

          {/* Single-column Session History */}
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B] px-0.5">
              Session History ({sessions.length})
            </h2>

            {sessions.length === 0 ? (
              <div className="movexa-card p-10 text-center space-y-2">
                <p className="text-sm font-bold text-[#0F2742]">
                  No sessions recorded yet
                </p>
                <p className="text-xs text-[#64748B]">
                  {isPhysio
                    ? "Once this patient completes an exercise session, it will appear here."
                    : "Start a prescribed exercise from My Exercises to see your progress history."}
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {sessions.map((session) => {
                  const reps = Array.isArray(session.repetitions_data)
                    ? session.repetitions_data
                    : [];
                  const expanded = expandedSessionId === session.id;
                  const sessionRom = averageRom(reps);

                  return (
                    <article
                      key={session.id}
                      className="movexa-card overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedSessionId(expanded ? null : session.id)
                        }
                        className="w-full text-left p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#F8FAFC] transition"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-bold text-[#0F2742]">
                              {session.exercise_name || "Rehabilitation Session"}
                            </h3>
                            <StatusBadge status={session.status} />
                          </div>
                          <p className="text-xs text-[#64748B]">
                            {formatDateTime(session.started_at)}
                          </p>
                        </div>

                        <div className="flex items-center gap-5 shrink-0">
                          <div className="text-right text-xs">
                            <p className="font-bold text-[#0F2742] tabular-nums">
                              {session.assessed_repetitions ?? 0}/{session.total_repetitions ?? 0} reps
                            </p>
                            <p className="text-[11px] text-[#7C8EA1] tabular-nums">
                              {sessionRom !== null ? `Avg ${sessionRom}°` : "No ROM"}
                            </p>
                          </div>
                          {expanded ? (
                            <ChevronUp size={16} className="text-[#64748B]" />
                          ) : (
                            <ChevronDown size={16} className="text-[#64748B]" />
                          )}
                        </div>
                      </button>

                      {expanded && (
                        <div className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-4 sm:p-5">
                          {reps.length === 0 ? (
                            <p className="text-xs text-[#64748B]">
                              No individual repetition metrics were saved for this session.
                            </p>
                          ) : (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-xs border-collapse">
                                <thead>
                                  <tr className="text-[10px] uppercase tracking-wider text-[#64748B] border-b border-[#E2E8F0]">
                                    <th className="py-2 pr-3">Set</th>
                                    <th className="py-2 pr-3">Rep</th>
                                    <th className="py-2 pr-3">Status</th>
                                    <th className="py-2 pr-3">ROM</th>
                                    <th className="py-2 pr-3">Confidence</th>
                                    <th className="py-2">Feedback</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-[#E2E8F0]/70">
                                  {reps.map((rep) => {
                                    const setNum =
                                      rep.movement_data?.set_number ?? "—";
                                    const mode = rep.movement_data?.angle_mode;
                                    const conf =
                                      typeof rep.confidence === "number"
                                        ? `${Math.round(rep.confidence * 100)}%`
                                        : "—";
                                    const rom =
                                      typeof rep.range_of_motion === "number"
                                        ? `${rep.range_of_motion.toFixed(1)}°`
                                        : "—";
                                    return (
                                      <tr key={rep.id || rep.rep_number}>
                                        <td className="py-2.5 pr-3 font-medium tabular-nums">
                                          {setNum}
                                        </td>
                                        <td className="py-2.5 pr-3 font-bold text-[#0F2742] tabular-nums">
                                          #{rep.rep_number}
                                          {mode ? (
                                            <span className="ml-1.5 text-[10px] font-semibold text-[#7C8EA1]">
                                              {mode}
                                            </span>
                                          ) : null}
                                        </td>
                                        <td className="py-2.5 pr-3">
                                          <StatusBadge status={rep.assessment_status} />
                                        </td>
                                        <td className="py-2.5 pr-3 font-semibold text-[#0A7C72] tabular-nums">
                                          {rom}
                                        </td>
                                        <td className="py-2.5 pr-3 tabular-nums text-[#4B5E73]">
                                          {conf}
                                        </td>
                                        <td className="py-2.5 text-[#4B5E73]">
                                          {rep.feedback || "—"}
                                        </td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </PortalShell>
  );
}
