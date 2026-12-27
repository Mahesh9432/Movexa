const statusStyles = {
  ACTIVE: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  COMPLETED: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  ON_TRACK: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  VERIFIED: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  APPROVED: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  IN_PROGRESS: {
    pill: "bg-sky-50 text-sky-700 ring-1 ring-sky-600/15",
    dot: "bg-sky-500",
  },
  PENDING: {
    pill: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20",
    dot: "bg-amber-500",
  },
  PENDING_SYNC: {
    pill: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20",
    dot: "bg-amber-500",
  },
  INCOMPLETE: {
    pill: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20",
    dot: "bg-amber-500",
  },
  UNABLE_TO_ASSESS: {
    pill: "bg-orange-50 text-orange-700 ring-1 ring-orange-600/20",
    dot: "bg-orange-500",
  },
  QUEUED: {
    pill: "bg-slate-100 text-slate-600 ring-1 ring-slate-500/15",
    dot: "bg-slate-400",
  },
  CANCELLED: {
    pill: "bg-rose-50 text-rose-700 ring-1 ring-rose-600/15",
    dot: "bg-rose-500",
  },
  REJECTED: {
    pill: "bg-rose-50 text-rose-700 ring-1 ring-rose-600/15",
    dot: "bg-rose-500",
  },
  CONFIRMED: {
    pill: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-600/15",
    dot: "bg-emerald-500",
  },
  PENDING_PHYSIO: {
    pill: "bg-amber-50 text-amber-700 ring-1 ring-amber-600/20",
    dot: "bg-amber-500",
  },
  RESCHEDULE_REQUESTED: {
    pill: "bg-sky-50 text-sky-700 ring-1 ring-sky-600/20",
    dot: "bg-sky-500",
  },
  FAILED: {
    pill: "bg-rose-50 text-rose-700 ring-1 ring-rose-600/15",
    dot: "bg-rose-500",
  },
};

const statusLabels = {
  PENDING_PHYSIO: "Pending Review",
  RESCHEDULE_REQUESTED: "New Time Proposed",
  UNABLE_TO_ASSESS: "Unable to Assess",
  PENDING_SYNC: "Pending Sync",
};

function normalizeStatus(status) {
  return String(status ?? "")
    .trim()
    .replace(/([a-z])([A-Z])/g, "$1_$2")
    .replace(/[\s-]+/g, "_")
    .toUpperCase();
}

function formatStatus(status) {
  const normalized = normalizeStatus(status);
  if (statusLabels[normalized]) return statusLabels[normalized];

  return String(status ?? "Unknown")
    .trim()
    .replace(/_/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

export default function StatusBadge({ status, className = "" }) {
  const normalized = normalizeStatus(status);
  const style = statusStyles[normalized] || {
    pill: "bg-slate-100 text-slate-600 ring-1 ring-slate-500/15",
    dot: "bg-slate-400",
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-bold tracking-wide whitespace-nowrap ${style.pill} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {formatStatus(status)}
    </span>
  );
}
