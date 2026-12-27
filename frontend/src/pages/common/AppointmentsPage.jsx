import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowRight,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  Check,
  Clock,
  RefreshCw,
  X,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import {
  getAppointments,
  requestAppointment,
  respondToAppointment,
} from "../../api/appointments";
import PageHeader from "../../components/common/PageHeader";
import PortalShell from "../../components/common/PortalShell";
import StatusBadge from "../../components/common/StatusBadge";

function defaultDateTimeValue(daysAhead = 1, hour = 10) {
  const date = new Date();
  date.setDate(date.getDate() + daysAhead);
  date.setHours(hour, 0, 0, 0);
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60000);
  return local.toISOString().slice(0, 16);
}

function toLocalDateTimeInput(value) {
  if (!value) return defaultDateTimeValue(1, 10);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return defaultDateTimeValue(1, 10);
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

function formatDateTime(value) {
  if (!value) return "Not scheduled";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  return date.toLocaleString("en-IN", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function isFutureDate(localValue) {
  if (!localValue) return false;
  const parsed = new Date(localValue);
  return !Number.isNaN(parsed.getTime()) && parsed.getTime() > Date.now();
}

export default function AppointmentsPage({
  role = "PATIENT",
  onLogout,
  onNavigate,
}) {
  const isPhysio = role === "PHYSIOTHERAPIST";
  const cached = peekApiCache("/api/appointments");

  const [appointments, setAppointments] = useState(() =>
    Array.isArray(cached) ? cached : []
  );
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Patient request form
  const [scheduledAt, setScheduledAt] = useState(() => defaultDateTimeValue(1, 10));
  const [duration, setDuration] = useState("30");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [needsConnection, setNeedsConnection] = useState(false);

  // Per-card action UI state
  const [busyId, setBusyId] = useState(null);
  const [rescheduleId, setRescheduleId] = useState(null);
  const [proposedAt, setProposedAt] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [rejectId, setRejectId] = useState(null);
  const [rejectNote, setRejectNote] = useState("");

  const loadAppointments = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }
    setError("");
    try {
      const data = await getAppointments();
      setAppointments(Array.isArray(data) ? data : []);
    } catch (err) {
      setError(err?.message || "Unable to load appointments.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.resolve().then(() => {
      if (!cancelled) return loadAppointments();
      return undefined;
    });
    return () => {
      cancelled = true;
    };
  }, [loadAppointments]);

  const handleRequestSubmit = async (event) => {
    event.preventDefault();
    setError("");
    setNotice("");
    setNeedsConnection(false);

    if (!isFutureDate(scheduledAt)) {
      setError("Please choose a future date and time.");
      return;
    }

    setSubmitting(true);
    try {
      await requestAppointment({
        scheduled_at: new Date(scheduledAt).toISOString(),
        duration_minutes: Number(duration),
        reason,
      });
      setReason("");
      setScheduledAt(defaultDateTimeValue(1, 10));
      setNotice(
        "Appointment request sent. Your physiotherapist can accept, decline, or propose a new time."
      );
      await loadAppointments({ bypassCache: true });
    } catch (err) {
      const msg = err?.message || "Unable to send appointment request.";
      setError(msg);
      if (msg.toLowerCase().includes("connect with a physiotherapist")) {
        setNeedsConnection(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleRespond = async (appointmentId, payload, successText) => {
    setBusyId(appointmentId);
    setError("");
    setNotice("");
    try {
      await respondToAppointment(appointmentId, payload);
      setRescheduleId(null);
      setRejectId(null);
      setActionNote("");
      setRejectNote("");
      setNotice(successText);
      await loadAppointments({ bypassCache: true });
    } catch (err) {
      setError(err?.message || "Unable to update this appointment.");
    } finally {
      setBusyId(null);
    }
  };

  const handleRescheduleSubmit = async (appointmentId) => {
    if (!isFutureDate(proposedAt)) {
      setError("Proposed time must be in the future.");
      return;
    }
    await handleRespond(
      appointmentId,
      {
        action: "RESCHEDULE",
        proposed_at: new Date(proposedAt).toISOString(),
        note: actionNote,
      },
      "New time proposed. Waiting for the patient to accept."
    );
  };

  const groups = useMemo(() => {
    const actionRequired = [];
    const upcoming = [];
    const waiting = [];
    const history = [];

    for (const appt of appointments) {
      if (isPhysio) {
        if (appt.status === "PENDING_PHYSIO") actionRequired.push(appt);
        else if (appt.status === "CONFIRMED") upcoming.push(appt);
        else if (appt.status === "RESCHEDULE_REQUESTED") waiting.push(appt);
        else history.push(appt);
      } else {
        if (appt.status === "RESCHEDULE_REQUESTED") actionRequired.push(appt);
        else if (appt.status === "CONFIRMED") upcoming.push(appt);
        else if (appt.status === "PENDING_PHYSIO") waiting.push(appt);
        else history.push(appt);
      }
    }

    return { actionRequired, upcoming, waiting, history };
  }, [appointments, isPhysio]);

  const renderCard = (appt, highlight = false) => {
    const isBusy = busyId === appt.id;
    const isRescheduling = rescheduleId === appt.id;
    const isRejecting = rejectId === appt.id;
    const canCancel = ["PENDING_PHYSIO", "RESCHEDULE_REQUESTED", "CONFIRMED"].includes(
      appt.status
    );
    const counterpartName = isPhysio
      ? appt.patient_name
      : appt.physiotherapist_name;
    const counterpartSub = isPhysio
      ? appt.patient_email
      : appt.clinic_name || "Assigned Physiotherapist";

    return (
      <article
        key={appt.id}
        className={`rounded-2xl border p-5 sm:p-6 transition space-y-4 ${
          highlight
            ? "bg-sky-50/50 border-sky-200 shadow-sm"
            : "bg-white border-[#E2E8F0] shadow-[var(--shadow-movexa)]"
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-bold text-[#0F2742]">
                {counterpartName}
              </h3>
              <StatusBadge status={appt.status} />
            </div>
            <p className="text-xs text-[#64748B]">{counterpartSub}</p>
          </div>

          <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F1F5F9] px-2.5 py-1 text-[11px] font-semibold text-[#4B5E73] shrink-0 self-start">
            <Clock size={12} />
            {appt.duration_minutes} min
          </span>
        </div>

        {/* Time details */}
        {appt.status === "RESCHEDULE_REQUESTED" && appt.proposed_at ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="rounded-xl border border-[#E2E8F0] bg-white p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#7C8EA1]">
                Original Time
              </p>
              <p className="mt-1 text-sm font-medium text-[#64748B] line-through">
                {formatDateTime(appt.scheduled_at)}
              </p>
            </div>
            <div className="rounded-xl border border-sky-200 bg-white p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-sky-700">
                Proposed New Time
              </p>
              <p className="mt-1 text-sm font-bold text-[#0F2742]">
                {formatDateTime(appt.proposed_at)}
              </p>
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-[#F6F8FB] border border-[#E2E8F0]/70 px-4 py-3 flex items-center gap-2.5">
            <CalendarDays size={16} className="text-[#0A7C72] shrink-0" />
            <span className="text-sm font-semibold text-[#0F2742]">
              {formatDateTime(appt.scheduled_at)}
            </span>
          </div>
        )}

        {(appt.reason || appt.response_note) && (
          <div className="space-y-1.5 text-xs text-[#4B5E73]">
            {appt.reason && (
              <p>
                <span className="font-semibold text-[#0F2742]">Reason:</span>{" "}
                {appt.reason}
              </p>
            )}
            {appt.response_note && (
              <p>
                <span className="font-semibold text-[#0F2742]">Note:</span>{" "}
                {appt.response_note}
              </p>
            )}
          </div>
        )}

        {/* Physio actions for PENDING_PHYSIO */}
        {isPhysio && appt.status === "PENDING_PHYSIO" && (
          <div className="pt-3 border-t border-[#E2E8F0]/80 space-y-3">
            {!isRescheduling && !isRejecting && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() =>
                    handleRespond(
                      appt.id,
                      { action: "ACCEPT" },
                      "Appointment confirmed."
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                >
                  <Check size={14} />
                  {isBusy ? "Saving..." : "Accept"}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setRejectId(null);
                    setRescheduleId(appt.id);
                    setProposedAt(toLocalDateTimeInput(appt.scheduled_at));
                    setActionNote("");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#CBD5E1] bg-white hover:bg-[#F6F8FB] px-4 py-2 text-xs font-bold text-[#0F2742] disabled:opacity-50"
                >
                  <CalendarClock size={14} />
                  Propose New Time
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setRescheduleId(null);
                    setRejectId(appt.id);
                    setRejectNote("");
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 px-3.5 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"
                >
                  <X size={14} />
                  Reject
                </button>
              </div>
            )}

            {isRescheduling && (
              <div className="rounded-xl border border-[#CBD5E1] bg-white p-4 space-y-3">
                <p className="text-xs font-bold text-[#0F2742]">
                  Propose an alternative time for {appt.patient_name}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#4B5E73] mb-1">
                      New date &amp; time
                    </label>
                    <input
                      type="datetime-local"
                      value={proposedAt}
                      onChange={(e) => setProposedAt(e.target.value)}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#4B5E73] mb-1">
                      Note (optional)
                    </label>
                    <input
                      type="text"
                      value={actionNote}
                      onChange={(e) => setActionNote(e.target.value)}
                      placeholder="e.g. Earlier slot opened up"
                      className="movexa-input"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => handleRescheduleSubmit(appt.id)}
                    className="rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {isBusy ? "Sending..." : "Send New Time"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRescheduleId(null)}
                    className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-[#4B5E73]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {isRejecting && (
              <div className="rounded-xl border border-rose-200 bg-white p-4 space-y-3">
                <label className="block text-xs font-bold text-[#0F2742]">
                  Reason for rejecting (optional)
                </label>
                <input
                  type="text"
                  value={rejectNote}
                  onChange={(e) => setRejectNote(e.target.value)}
                  placeholder="e.g. Fully booked that day"
                  className="movexa-input"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() =>
                      handleRespond(
                        appt.id,
                        { action: "REJECT", note: rejectNote },
                        "Appointment request declined."
                      )
                    }
                    className="rounded-xl bg-rose-600 hover:bg-rose-700 px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    {isBusy ? "Declining..." : "Confirm Reject"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRejectId(null)}
                    className="rounded-xl border border-[#E2E8F0] bg-white px-4 py-2 text-xs font-semibold text-[#4B5E73]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Patient actions for RESCHEDULE_REQUESTED */}
        {!isPhysio && appt.status === "RESCHEDULE_REQUESTED" && (
          <div className="pt-3 border-t border-sky-200/70 flex flex-wrap gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                handleRespond(
                  appt.id,
                  { action: "ACCEPT" },
                  "New appointment time accepted and confirmed."
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            >
              <Check size={14} />
              {isBusy ? "Confirming..." : "Accept New Time"}
            </button>

            <button
              type="button"
              disabled={isBusy}
              onClick={() =>
                handleRespond(
                  appt.id,
                  { action: "REJECT" },
                  "Proposed time declined."
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-white hover:bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 disabled:opacity-50"
            >
              <X size={14} />
              Decline
            </button>
          </div>
        )}

        {/* Cancel action for open/confirmed slots (when not in physio review box above) */}
        {canCancel &&
          !(isPhysio && appt.status === "PENDING_PHYSIO") &&
          !(!isPhysio && appt.status === "RESCHEDULE_REQUESTED") && (
            <div className="pt-3 border-t border-[#F1F5F9] flex justify-end">
              <button
                type="button"
                disabled={isBusy}
                onClick={() =>
                  handleRespond(
                    appt.id,
                    { action: "CANCEL" },
                    "Appointment cancelled."
                  )
                }
                className="text-xs font-semibold text-rose-600 hover:text-rose-700 hover:underline disabled:opacity-50"
              >
                Cancel appointment
              </button>
            </div>
          )}
      </article>
    );
  };

  const renderSection = (title, items, emptyText, highlight = false) => {
    if (items.length === 0 && !emptyText) return null;
    return (
      <section className="space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#64748B]">
            {title}{" "}
            <span className="ml-1 text-[#0F2742]">{items.length}</span>
          </h2>
        </div>

        {items.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white p-8 text-center text-xs text-[#64748B]">
            {emptyText}
          </div>
        ) : (
          <div className="space-y-3">
            {items.map((appt) => renderCard(appt, highlight))}
          </div>
        )}
      </section>
    );
  };

  return (
    <PortalShell
      role={role}
      activeView="appointments"
      title="Appointments"
      subtitle={
        isPhysio
          ? "Review patient requests, confirm slots, or propose a new time"
          : "Request a visit with your physiotherapist and confirm updates"
      }
      onNavigate={onNavigate}
      onLogout={onLogout}
      maxWidth="max-w-4xl"
      headerActions={
        <button
          type="button"
          onClick={() => loadAppointments({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#4B5E73] hover:bg-[#F6F8FB] disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      <PageHeader
        category={isPhysio ? "Clinic Schedule" : "Care Visits"}
        title="Appointments"
        subtitle={
          isPhysio
            ? "Accept, reject, or reschedule incoming appointment requests from your patients."
            : "Request a session slot with your assigned physiotherapist."
        }
      />

      {notice && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertCircle size={15} className="shrink-0" />
            {error}
          </span>
          {needsConnection && (
            <button
              type="button"
              onClick={() => onNavigate?.("profile-care")}
              className="inline-flex items-center gap-1 font-bold underline"
            >
              Open Profile
              <ArrowRight size={13} />
            </button>
          )}
        </div>
      )}

      {/* Patient Request Form */}
      {!isPhysio && (
        <section className="movexa-card p-5 sm:p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#EBF6F4] text-[#0A7C72]">
              <CalendarPlus size={18} />
            </span>
            <div>
              <h2 className="text-sm font-bold text-[#0F2742]">
                Request an Appointment
              </h2>
              <p className="text-xs text-[#64748B]">
                Sent directly to your active physiotherapist for approval.
              </p>
            </div>
          </div>

          <form onSubmit={handleRequestSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="appt-datetime"
                  className="block text-xs font-semibold text-[#0F2742] mb-1.5"
                >
                  Preferred date &amp; time
                </label>
                <input
                  id="appt-datetime"
                  type="datetime-local"
                  required
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="movexa-input"
                />
              </div>

              <div>
                <label
                  htmlFor="appt-duration"
                  className="block text-xs font-semibold text-[#0F2742] mb-1.5"
                >
                  Duration
                </label>
                <select
                  id="appt-duration"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="movexa-input"
                >
                  <option value="30">30 minutes</option>
                  <option value="45">45 minutes</option>
                  <option value="60">60 minutes</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="appt-reason"
                className="block text-xs font-semibold text-[#0F2742] mb-1.5"
              >
                Reason / focus (optional)
              </label>
              <input
                id="appt-reason"
                type="text"
                maxLength={500}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Review knee mobility and next week's plan"
                className="movexa-input"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-2 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-5 py-2.5 text-xs font-bold text-white shadow-sm disabled:opacity-60"
              >
                <CalendarPlus size={14} />
                {submitting ? "Sending request..." : "Request Appointment"}
              </button>
            </div>
          </form>
        </section>
      )}

      {loading ? (
        <div className="movexa-card p-12 text-center">
          <RefreshCw className="mx-auto animate-spin text-[#0A7C72]" size={24} />
          <p className="mt-3 text-sm text-[#64748B]">Loading appointments...</p>
        </div>
      ) : (
        <div className="space-y-6">
          {renderSection(
            isPhysio ? "Pending Patient Requests" : "Action Required — New Time Proposed",
            groups.actionRequired,
            null,
            true
          )}

          {renderSection(
            "Confirmed Upcoming",
            groups.upcoming,
            appointments.length === 0
              ? isPhysio
                ? "No appointment requests yet. Requests from your assigned patients will appear here."
                : "No appointments scheduled yet. Use the form above to request a visit."
              : "No confirmed upcoming appointments."
          )}

          {renderSection(
            isPhysio ? "Awaiting Patient Confirmation" : "Pending Clinic Review",
            groups.waiting,
            null
          )}

          {renderSection("Past & Closed", groups.history, null)}
        </div>
      )}
    </PortalShell>
  );
}
