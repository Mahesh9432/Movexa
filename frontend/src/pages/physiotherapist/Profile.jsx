import { useCallback, useEffect, useState } from "react";
import {
  BriefcaseMedical,
  Building2,
  Check,
  Pencil,
  RefreshCw,
  UserRound,
  X,
} from "lucide-react";

import { clearApiCache, peekApiCache } from "../../api/api";
import {
  getPhysiotherapistProfile,
  updatePhysiotherapistProfile,
} from "../../api/profile";
import PortalShell from "../../components/common/PortalShell";
import StatusBadge from "../../components/common/StatusBadge";

const emptyProfile = {
  full_name: "",
  email: "",
  phone_number: "",
  qualification: "",
  specialization: "",
  registration_number: "",
  years_experience: 0,
  clinic_name: "",
  clinic_address: "",
  professional_bio: "",
  verification_status: "",
};

function mapProfileResponse(response) {
  const user = response?.user ?? {};
  const profile = response?.profile ?? {};
  return {
    full_name: user.full_name ?? "",
    email: user.email ?? "",
    phone_number: user.phone_number ?? "",
    qualification: profile.qualification ?? "",
    specialization: profile.specialization ?? "",
    registration_number: profile.registration_number ?? "",
    years_experience: profile.years_experience ?? 0,
    clinic_name: profile.clinic_name ?? "",
    clinic_address: profile.clinic_address ?? "",
    professional_bio: profile.professional_bio ?? "",
    verification_status: profile.verification_status ?? "",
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
      .join("") || "PT"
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
  multiline = false,
}) {
  const display =
    value === 0 ? "0" : String(value ?? "").trim() ? value : "Not provided";

  return (
    <div className={multiline ? "sm:col-span-2 lg:col-span-3" : ""}>
      <label
        htmlFor={name}
        className="block text-[10px] font-bold uppercase tracking-wider text-[#7C8EA1] mb-1.5"
      >
        {label}
      </label>

      {isEditing && editable ? (
        multiline ? (
          <textarea
            id={name}
            name={name}
            rows={3}
            value={value ?? ""}
            onChange={onChange}
            className="w-full resize-y rounded-xl border border-[#DCE4EC] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F2742] outline-none focus:border-[#0A7C72] focus:bg-white focus:ring-4 focus:ring-[#0A7C72]/10"
          />
        ) : (
          <input
            id={name}
            name={name}
            type={type}
            min={type === "number" ? 0 : undefined}
            value={value ?? ""}
            onChange={onChange}
            className="w-full rounded-xl border border-[#DCE4EC] bg-[#F8FAFC] px-3.5 py-2.5 text-sm font-medium text-[#0F2742] outline-none focus:border-[#0A7C72] focus:bg-white focus:ring-4 focus:ring-[#0A7C72]/10"
          />
        )
      ) : (
        <p className="text-sm font-semibold text-[#0F2742] whitespace-pre-wrap break-words">
          {display}
        </p>
      )}
    </div>
  );
}

export default function PhysioProfile({ onLogout, onNavigate }) {
  const cached = peekApiCache("/api/physiotherapists/me");

  const [isEditing, setIsEditing] = useState(false);
  const [physioData, setPhysioData] = useState(() =>
    cached ? mapProfileResponse(cached) : emptyProfile
  );
  const [originalData, setOriginalData] = useState(() =>
    cached ? mapProfileResponse(cached) : emptyProfile
  );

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
      const response = await getPhysiotherapistProfile();
      const mapped = mapProfileResponse(response);
      setPhysioData(mapped);
      setOriginalData(mapped);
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

  const handleInputChange = (event) => {
    const { name, value } = event.target;
    setPhysioData((prev) => ({ ...prev, [name]: value }));
    setError("");
    setSuccess("");
  };

  const handleCancel = () => {
    setPhysioData(originalData);
    setIsEditing(false);
    setError("");
    setSuccess("");
  };

  const handleSave = async () => {
    if (!physioData.full_name.trim()) {
      setError("Full name is required.");
      return;
    }
    if (!physioData.qualification.trim()) {
      setError("Qualification is required.");
      return;
    }

    const experience = Number(physioData.years_experience);
    if (!Number.isInteger(experience) || experience < 0) {
      setError("Years of experience must be a non-negative whole number.");
      return;
    }

    setSaving(true);
    setError("");
    setSuccess("");

    try {
      const response = await updatePhysiotherapistProfile({
        full_name: physioData.full_name.trim(),
        phone_number: physioData.phone_number.trim() || null,
        qualification: physioData.qualification.trim(),
        specialization: physioData.specialization.trim() || null,
        years_experience: experience,
        clinic_name: physioData.clinic_name.trim() || null,
        clinic_address: physioData.clinic_address.trim() || null,
        professional_bio: physioData.professional_bio.trim() || null,
      });
      const mapped = mapProfileResponse(response);
      setPhysioData(mapped);
      setOriginalData(mapped);
      setIsEditing(false);
      setSuccess("Your profile has been updated.");
    } catch (err) {
      setError(err.message || "Unable to update your profile.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <PortalShell
      role="PHYSIOTHERAPIST"
      activeView="physio-profile"
      title="Profile & Credentials"
      subtitle="Manage your clinical details, verification status, and clinic info"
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
          <section className="movexa-card p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="flex items-center gap-4 min-w-0">
              <div className="w-16 h-16 rounded-2xl bg-[#0A7C72] text-white text-xl font-extrabold flex items-center justify-center shrink-0">
                {getInitials(physioData.full_name)}
              </div>
              <div className="min-w-0">
                <h2 className="text-xl font-extrabold text-[#0F2742] truncate">
                  {physioData.full_name || "Physiotherapist"}
                </h2>
                <p className="text-xs text-[#64748B] truncate mt-0.5">
                  {physioData.email || "No email"}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <StatusBadge
                    status={physioData.verification_status || "PENDING"}
                  />
                  {physioData.qualification && (
                    <span className="rounded-full bg-[#F0F4F8] px-2.5 py-0.5 text-[10px] font-semibold text-[#526477]">
                      {physioData.qualification}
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

          <section className="movexa-card p-6 space-y-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742] pb-3 border-b border-[#E4EAF0]">
              <UserRound size={16} className="text-[#0A7C72]" />
              Account Details
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <ProfileField
                label="Full Name"
                name="full_name"
                value={physioData.full_name}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Email"
                name="email"
                value={physioData.email}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Phone Number"
                name="phone_number"
                value={physioData.phone_number}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
            </div>
          </section>

          <section className="movexa-card p-6 space-y-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742] pb-3 border-b border-[#E4EAF0]">
              <BriefcaseMedical size={16} className="text-[#0A7C72]" />
              Clinical Credentials
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
              <ProfileField
                label="Qualification"
                name="qualification"
                value={physioData.qualification}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Specialization"
                name="specialization"
                value={physioData.specialization}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Registration Number"
                name="registration_number"
                value={physioData.registration_number}
                editable={false}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Years Experience"
                name="years_experience"
                type="number"
                value={physioData.years_experience}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Professional Bio"
                name="professional_bio"
                value={physioData.professional_bio}
                multiline
                isEditing={isEditing}
                onChange={handleInputChange}
              />
            </div>
          </section>

          <section className="movexa-card p-6 space-y-5">
            <h3 className="flex items-center gap-2 text-sm font-bold text-[#0F2742] pb-3 border-b border-[#E4EAF0]">
              <Building2 size={16} className="text-[#0A7C72]" />
              Clinic Information
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <ProfileField
                label="Clinic Name"
                name="clinic_name"
                value={physioData.clinic_name}
                isEditing={isEditing}
                onChange={handleInputChange}
              />
              <ProfileField
                label="Clinic Address"
                name="clinic_address"
                value={physioData.clinic_address}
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
