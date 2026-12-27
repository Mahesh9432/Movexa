import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ClipboardList,
  RefreshCw,
  Search,
  TrendingUp,
  UserMinus,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import { endAssignment } from "../../api/assignments";
import { getPhysiotherapistPatients } from "../../api/dashboard";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import InvitePatient from "./InvitePatient";

function formatDate(value) {
  if (!value) return "No session recorded";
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

export default function PhysioPatients({ onLogout, onNavigate }) {
  const cachedPatients = peekApiCache("/api/physiotherapists/me/patients");

  const [patients, setPatients] = useState(() =>
    Array.isArray(cachedPatients) ? cachedPatients : []
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [confirmingId, setConfirmingId] = useState(null);
  const [endingId, setEndingId] = useState(null);
  const [loading, setLoading] = useState(!cachedPatients);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadPatients = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }
    setError("");
    try {
      const response = await getPhysiotherapistPatients();
      const patientList = Array.isArray(response)
        ? response
        : Array.isArray(response?.patients)
          ? response.patients
          : [];
      setPatients(patientList);
    } catch (err) {
      setError(
        err?.message || "Unable to load your assigned patients. Please try again."
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) return loadPatients();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadPatients]);

  const handleEndAssignment = async (patient) => {
    if (!patient.assignment_id) return;
    setEndingId(patient.assignment_id);
    setError("");
    setNotice("");
    try {
      await endAssignment(patient.assignment_id);
      setConfirmingId(null);
      setNotice(
        `Ended assignment with ${patient.full_name} and deactivated your active prescriptions for them.`
      );
      await loadPatients({ bypassCache: true });
    } catch (err) {
      setError(err?.message || "Unable to end this assignment.");
    } finally {
      setEndingId(null);
    }
  };

  const filteredPatients = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return patients;
    return patients.filter((patient) =>
      [
        patient.full_name,
        patient.email,
        patient.phone_number,
        patient.affected_area,
        patient.injury,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    );
  }, [patients, searchQuery]);

  return (
    <PortalShell
      role="PHYSIOTHERAPIST"
      activeView="physio-patients"
      title="Patient Management"
      subtitle="Invite patients, review assignments, and manage care access"
      onNavigate={onNavigate}
      onLogout={onLogout}
      headerActions={
        <button
          type="button"
          onClick={() => loadPatients({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#D9E3ED] bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      <InvitePatient />

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <PageHeader
          category="Clinical Workspace"
          title="My Patients"
          subtitle="Manage your assigned patients, jump to prescriptions, or end assignments."
        />

        <div className="bg-white border border-[#D9E3ED] rounded-xl px-4 py-3 min-w-32 shadow-sm">
          <p className="text-[10px] uppercase tracking-wide text-slate-400 font-bold">
            Assigned Patients
          </p>
          <p className="text-2xl font-bold text-[#087F73] mt-0.5">
            {loading ? "—" : patients.length}
          </p>
        </div>
      </div>

      <div className="relative bg-white border border-[#D9E3ED] rounded-2xl p-2 shadow-sm">
        <Search
          size={16}
          className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400"
        />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) => setSearchQuery(event.target.value)}
          placeholder="Search by patient name, email, condition or affected area..."
          className="w-full outline-none text-sm text-[#193B62] placeholder:text-slate-400 pl-9 pr-3 py-2"
        />
      </div>

      {loading ? (
        <div className="bg-white border border-[#D9E3ED] rounded-2xl p-12 text-center">
          <RefreshCw className="mx-auto animate-spin text-[#087F73]" size={24} />
          <p className="text-sm text-slate-500 mt-3">
            Loading assigned patients...
          </p>
        </div>
      ) : filteredPatients.length === 0 ? (
        <div className="bg-white border border-[#D9E3ED] rounded-2xl p-10 text-center">
          <h2 className="font-bold text-[#193B62]">
            {patients.length === 0
              ? "No assigned patients yet"
              : "No matching patients"}
          </h2>
          <p className="text-sm text-slate-500 mt-1.5">
            {patients.length === 0
              ? "Invite a patient above using their registered email."
              : "Try searching with a different name or condition."}
          </p>
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery("")}
              className="mt-4 text-xs font-semibold text-[#087F73] hover:underline cursor-pointer"
            >
              Clear search
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {filteredPatients.map((patient) => {
            const isConfirming =
              patient.assignment_id && confirmingId === patient.assignment_id;
            const isEnding =
              patient.assignment_id && endingId === patient.assignment_id;

            return (
              <article
                key={patient.patient_id || patient.user_id}
                className="bg-white border border-[#D9E3ED] rounded-2xl p-5 md:p-6 shadow-sm space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-full bg-[#EAF1F8] text-[#087F73] font-bold flex items-center justify-center shrink-0">
                      {getInitials(patient.full_name)}
                    </div>

                    <div className="min-w-0">
                      <h2 className="font-bold text-base text-[#193B62] truncate">
                        {patient.full_name || "Unnamed patient"}
                      </h2>
                      <p className="text-xs text-slate-500 mt-0.5 break-all">
                        {patient.email || "No email available"}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {patient.phone_number || "No phone number available"}
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate?.("progress", patient.patient_id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F6F8FB] px-3.5 py-2 text-xs font-bold text-[#0F2742] cursor-pointer"
                    >
                      <TrendingUp size={13} />
                      View Progress
                    </button>

                    <button
                      type="button"
                      onClick={() => onNavigate?.("physio-prescriptions")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-3.5 py-2 text-xs font-bold text-white cursor-pointer"
                    >
                      <ClipboardList size={13} />
                      Prescriptions
                    </button>

                    {patient.assignment_id && !isConfirming && (
                      <button
                        type="button"
                        onClick={() => setConfirmingId(patient.assignment_id)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 px-3 py-2 text-xs font-semibold text-red-700 cursor-pointer"
                      >
                        <UserMinus size={13} />
                        End Assignment
                      </button>
                    )}
                  </div>
                </div>

                {isConfirming && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <p className="flex items-start gap-2 text-xs text-amber-900">
                      <AlertTriangle
                        size={15}
                        className="mt-0.5 shrink-0 text-amber-600"
                      />
                      <span>
                        Ending this assignment removes access and{" "}
                        <strong>deactivates your active prescriptions</strong>{" "}
                        for {patient.full_name}.
                      </span>
                    </p>
                    <div className="flex gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={Boolean(isEnding)}
                        onClick={() => handleEndAssignment(patient)}
                        className="rounded-lg bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                      >
                        {isEnding ? "Ending..." : "Confirm End"}
                      </button>
                      <button
                        type="button"
                        disabled={Boolean(isEnding)}
                        onClick={() => setConfirmingId(null)}
                        className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-[#E8EEF4]">
                  <div className="bg-[#F7F9FC] rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-wide text-slate-400 font-bold">
                      Affected Area
                    </p>
                    <p className="text-sm font-semibold text-[#193B62] mt-1">
                      {patient.affected_area || "Not specified"}
                    </p>
                  </div>

                  <div className="bg-[#F7F9FC] rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-wide text-slate-400 font-bold">
                      Active Prescriptions
                    </p>
                    <p className="text-sm font-semibold text-[#193B62] mt-1">
                      {patient.active_prescriptions ?? 0}
                    </p>
                  </div>

                  <div className="bg-[#F7F9FC] rounded-xl p-3">
                    <p className="text-[10px] uppercase tracking-wide text-slate-400 font-bold">
                      Total Sessions
                    </p>
                    <p className="text-sm font-semibold text-[#193B62] mt-1">
                      {patient.total_sessions ?? 0}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500">
                  <span>
                    <strong className="text-[#193B62]">Condition:</strong>{" "}
                    {patient.injury || "Not specified"}
                  </span>
                  <span>
                    Assigned: {formatDate(patient.assigned_at)} • Last session:{" "}
                    {formatDate(patient.last_session_at)}
                  </span>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </PortalShell>
  );
}
