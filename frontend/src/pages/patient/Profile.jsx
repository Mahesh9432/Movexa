import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Pencil,
  Phone,
  RefreshCw,
  Siren,
  Stethoscope,
  UserRound,
  X,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import { getPatientProfile, updatePatientProfile } from "../../api/profile";
import PortalShell from "../../components/common/PortalShell";
import StatusBadge from "../../components/common/StatusBadge";
import ConnectionRequests from "./ConnectionRequests";

const emptyProfile = {
  full_name: "",
  email: "",
  phone_number: "",
  date_of_birth: "",
  gender: "",
  injury: "",
  affected_area: "",
  treatment_start_date: "",
  emergency_contact_name: "",
  emergency_contact_relationship: "",
  emergency_contact_phone: "",
};

function toDateInput(value) {
  if (!value) return "";
  return String(value).slice(0, 10);
}

function formatDate(value) {
  if (!value) return "Not provided";
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function mapProfileResponse(response) {
  const user = response?.user ?? {};
  const profile = response?.profile ?? {};
  return {
    full_name: user.full_name ?? "",
    email: user.email ?? "",
    phone_number: user.phone_number ?? "",
    date_of_birth: toDateInput(profile.date_of_birth),
    gender: profile.gender ?? "",
    injury: profile.injury ?? "",
    affected_area: profile.affected_area ?? "",
    treatment_start_date: toDateInput(profile.treatment_start_date),
    emergency_contact_name: profile.emergency_contact_name ?? "",
    emergency_contact_relationship:
      profile.emergency_contact_relationship ?? "",
    emergency_contact_phone: profile.emergency_contact_phone ?? "",
  };
}

function getInitials(name = "") {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || "P"
  );
}

function ProfileField({
  label,
  name,
  value,
  type = "text",
  editable = true,
  isEditing,
  onChange,
}) {
  const shown =
    type === "date"
      ? formatDate(value)
      : value?.trim()
        ? value
        : "Not provided";

  return (
    <div>
      <label
        htmlFor={name}
        className="block text-[10px] font-bold uppercase tracking-wider text-[#7C8EA1] mb-1.5"
      >
        {label}
      </label>

      {isEditing && editable ? (
        type === "select-gender" ? (
          <select
            id={name}
            name={name}
            value={value ?? ""}
            onChange={onChange}
            className="w-full rounded-xl border border-[#DCE4EC] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F2742] outline-none focus:border-[#0A7C72] focus:bg-white focus:ring-4 focus:ring-[#0A7C72]/10"
          >
            <option value="">Select gender</option>
            <option value="Male">Male</option>
            <option value="Female">Female</option>
            <option value="Other">Other</option>
            <option value="Prefer not to say">Prefer not to say</option>
          </select>
        ) : (
          <input
            id={name}
            name={name}
            type={type}
            value={value ?? ""}
            onChange={onChange}
            className="w-full rounded-xl border border-[#DCE4EC] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F2742] outline-none focus:border-[#0A7C72] focus:bg-white focus:ring-4 focus:ring-[#0A7C72]/10"
          />
        )
      ) : (
        <p className="text-sm font-semibold text-[#0F2742] break-words">
          {shown}
        </p>
      )}
    </div>
  );
}

export default function PatientProfile({ onLogout, onNavigate }) {
  const cached = peekApiCache("/api/patients/me");

  const [isEditing, setIsEditing] = useState(false);
  const [profileData, setProfileData] = useState(() =>
    cached ? mapProfileResponse(cached) : emptyProfile
  );
  const [originalData, setOriginalData] = useState(() =>
    cached ? mapProfileResponse(cached) : emptyProfile
  );
  const [assignedPhysiotherapist, setAssignedPhysiotherapist] = useState(
    () => cached?.assigned_physiotherapist ?? null
  );
  const [patientId, setPatientId] = useState(() => cached?.profile?.id ?? "");

  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const loadProfile = useCallback(async ({ bypassCache = false } = {}) => {
    if (bypassCache) {
      clearApiCache();
      setRefreshing(true);
    }
    setError("");
    try {
      const response = await getPatientProfile();
      const mapped = mapProfileResponse(response);
      setProfileData(mapped);
      setOriginalData(mapped);
      setAssignedPhysiotherapist(response?.assigned_physiotherapist ?? null);
      setPatientId(response?.profile?.id ?? "");
    } catch (err) {
      setError(err.message || "Unable to load your profile.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) return loadProfile();
      return undefined;
    });
    return () => {
      active = false;
    };
  }, [loadProfile]);

  useEffect(() => {
    if (!loading && window.location.hash === "#care-connection") {
      document
        .getElementById("care-connection")
        ?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [loading]);

  const handleInputChange = (event) => {
    const { name, value } = event.target;
    setProfileData((prev) => ({ ...prev, [name]: value }));
    setError("");
    setSuccess("");
  };

  const handleCancel = () => {
    setProfileData(originalData);
    setIsEditing(false);
    setError("");
    setSuccess("");
  };

  const handleSave = async () => {
    if (!profileData.full_name.trim()) {
      setError("Full name is required.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await updatePatientProfile({
        full_name: profileData.full_name.trim(),
        phone_number: profileData.phone_number.trim() || null,
        date_of_birth: profileData.date_of_birth || null,
        gender: profileData.gender || null,
        emergency_contact_name:
          profileData.emergency_contact_name.trim() || null,
        emergency_contact_relationship:
          profileData.emergency_contact_relationship.trim() || null,
        emergency_contact_phone:
          profileData.emergency_contact_phone.trim() || null,
      });
      const mapped = mapProfileResponse(response);
      setProfileData(mapped);
      setOriginalData(mapped);
      setAssignedPhysiotherapist(response?.assigned_physiotherapist ?? null);
      setPatientId(response?.profile?.id ?? patientId);
      setIsEditing(false);
      setSuccess("Your profile has been updated.");
    } catch (err) {
      setError(err.message || "Unable to save your profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PortalShell
      role="PATIENT"
      activeView="profile"
      title="My Profile"
      subtitle="Personal details, recovery info, and physiotherapist connection"
      onNavigate={onNavigate}
      onLogout={onLogout}
      maxWidth="max-w-5xl"
      headerActions={
        <button
          type="button"
          onClick={() => loadProfile({ bypassCache: true })}
          disabled={refreshing}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E4EAF0] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#526477] hover:bg-[#F5F7FA] disabled:opacity-50"
        >
          <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      }
    >
      {loading ? (
        <div className="space-y-5 animate-pulse">
          <div className="h-32 rounded-2xl bg-white border border-[#E4EAF0]" />
          <div className="h-52 rounded-2xl bg-white border border-[#E4EAF0]" />
          <div className="h-44 rounded-2xl bg-white border border-[#E4EAF0]" />
        </div>
      ) : (
        <>
          {/* Profile Hero Card */}
          <section className="movexa-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-16 h-16 rounded-2xl bg-[#0F2742] text-white text-xl font-extrabold flex items-center justify-center shrink-0">
                {getInitials(profileData.full_name)}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-extrabold text-[#0F2742] truncate">
                  {profileData.full_name || "Patient"}
                </h2>
                <p className="text-xs text-[#64748B] truncate mt-0.5">
                  {profileData.email || "No email"}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <span className="rounded-full bg-[#EBF6F4] px-2.5 py-0.5 text-[10px] font-bold text-[#0A7C72]">
                    Patient
                  </span>
                  {profileData.affected_area && (
                    <span className="rounded-full bg-[#F0F4F8] px-2.5 py-0.5 text-[10px] font-semibold text-[#526477]">
                      {profileData.affected_area}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isEditing ? (
                <>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleCancel}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCE4EC] bg-white px-4 py-2 text-xs font-semibold text-[#526477] hover:bg-[#F5F7FA]"
                  >
                    <X size={14} />
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleSave}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#0A7C72] hover:bg-[#07635B] px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
                  >
                    <Check size={14} />
                    {saving ? "Saving..." : "Save Changes"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setError("");
                    setSuccess("");
                    setIsEditing(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#0F2742] hover:bg-[#193B62] px-4 py-2 text-xs font-bold text-white"
                >
                  <Pencil size={13} />
                  Edit Profile
                </button>
              )}
            </div>
          </section>

          {success && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800">
              {success}
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-semibold text-rose-700">
              {error}
            </div>
          )}

          {/* Assigned Physiotherapist / Pending Requests */}
          <section
            id="care-connection"
            className="scroll-mt-24 movexa-card p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#E4EAF0]">
              <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742]">
                <Stethoscope size={16} className="text-[#0A7C72]" />
                Assigned Physiotherapist
              </h3>
              {assignedPhysiotherapist && (
                <StatusBadge
                  status={assignedPhysiotherapist.assignment_status || "ACTIVE"}
                />
              )}
            </div>

            {assignedPhysiotherapist ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <h4 className="text-base font-bold text-[#0F2742]">
                    {assignedPhysiotherapist.full_name}
                  </h4>
                  {(assignedPhysiotherapist.qualification ||
                    assignedPhysiotherapist.specialization) && (
                    <p className="text-xs text-[#526477]">
                      {[
                        assignedPhysiotherapist.qualification,
                        assignedPhysiotherapist.specialization,
                      ]
                        .filter(Boolean)
                        .join(" • ")}
                    </p>
                  )}
                  {assignedPhysiotherapist.clinic_name && (
                    <p className="text-xs text-[#7C8EA1]">
                      {assignedPhysiotherapist.clinic_name}
                    </p>
                  )}
                  {assignedPhysiotherapist.phone_number && (
                    <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A7C72] pt-1">
                      <Phone size={13} />
                      {assignedPhysiotherapist.phone_number}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <ConnectionRequests
                onConnected={() => loadProfile({ bypassCache: true })}
              />
            )}
          </section>

          {/* Personal & Recovery Details */}
          <section className="movexa-card p-6 space-y-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742] pb-3 border-b border-[#E4EAF0]">
              <UserRound size={16} className="text-[#0A7C72]" />
              Personal &amp; Recovery Details
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <ProfileField
                label="Full Name"
                name="full_name"
                value={profileData.full_name}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Email"
                name="email"
                value={profileData.email}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Phone Number"
                name="phone_number"
                value={profileData.phone_number}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Date of Birth"
                name="date_of_birth"
                type="date"
                value={profileData.date_of_birth}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Gender"
                name="gender"
                type="select-gender"
                value={profileData.gender}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Condition / Injury"
                name="injury"
                value={profileData.injury}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Affected Area"
                name="affected_area"
                value={profileData.affected_area}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Treatment Start Date"
                name="treatment_start_date"
                type="date"
                value={profileData.treatment_start_date}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
            </div>

            {patientId && (
              <p className="pt-3 border-t border-[#E4EAF0] text-[11px] font-mono text-[#7C8EA1]">
                Patient ID: {patientId}
              </p>
            )}
          </section>

          {/* Emergency Contact */}
          <section className="movexa-card p-6 space-y-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742] pb-3 border-b border-[#E4EAF0]">
              <Siren size={16} className="text-[#0A7C72]" />
              Emergency Contact
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
              <ProfileField
                label="Contact Name"
                name="emergency_contact_name"
                value={profileData.emergency_contact_name}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Relationship"
                name="emergency_contact_relationship"
                value={profileData.emergency_contact_relationship}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Contact Phone"
                name="emergency_contact_phone"
                value={profileData.emergency_contact_phone}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
            </div>
          </section>
        </>
      )}
    </PortalShell>
  );
}
