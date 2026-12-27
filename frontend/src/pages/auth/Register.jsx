import { useState } from "react";
import { Eye, EyeOff, Stethoscope, UserRound } from "lucide-react";
import MovexaLogo from "../../components/common/MovexaLogo";
import { useAuth } from "../../context/useAuth";

export default function Register({ onSwitchToLogin, onRegisterSuccess }) {
  const { register } = useAuth();

  const [role, setRole] = useState("patient");
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState("");

  const [formData, setFormData] = useState({
    fullName: "",
    email: "",
    password: "",

    // Patient details
    date_of_birth: "",
    gender: "",
    injury: "",
    affected_area: "",
    treatment_start_date: "",
    emergency_contact_name: "",
    emergency_contact_relationship: "",
    emergency_contact_phone: "",

    // Physiotherapist details
    qualification: "",
    registration_number: "",
    specialization: "",
    years_experience: "0",
    clinic_name: "",
    clinic_address: "",
    professional_bio: "",
  });

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    setError("");
    setIsSubmitting(true);

    try {
      const commonData = {
        full_name: formData.fullName.trim(),
        email: formData.email.trim(),
        password: formData.password,
      };

      let authenticatedUser;

      if (role === "patient") {
        const patientData = {
          ...commonData,
          date_of_birth: formData.date_of_birth,
          gender: formData.gender,
          injury: formData.injury.trim(),
          affected_area: formData.affected_area.trim(),
          treatment_start_date: formData.treatment_start_date,
          emergency_contact_name: formData.emergency_contact_name.trim(),
          emergency_contact_relationship:
            formData.emergency_contact_relationship.trim(),
          emergency_contact_phone: formData.emergency_contact_phone.trim(),
        };
        authenticatedUser = await register("patient", patientData);
      } else {
        const experience = Number(formData.years_experience);
        if (!Number.isInteger(experience) || experience < 0) {
          throw new Error(
            "Years of experience must be a valid non-negative whole number."
          );
        }

        const physiotherapistData = {
          ...commonData,
          qualification: formData.qualification.trim(),
          registration_number: formData.registration_number.trim(),
          specialization: formData.specialization.trim() || null,
          years_experience: experience,
          clinic_name: formData.clinic_name.trim() || null,
          clinic_address: formData.clinic_address.trim() || null,
          professional_bio: formData.professional_bio.trim() || null,
        };
        authenticatedUser = await register("physio", physiotherapistData);
      }

      onRegisterSuccess?.(authenticatedUser);
    } catch (err) {
      setError(err.message || "Registration failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const labelClass = "block text-xs font-semibold text-[#0F2742] mb-1.5";

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-xl">
        <div className="flex justify-center mb-6">
          <MovexaLogo />
        </div>

        <div
          className="bg-white border border-[#E2E8F0] rounded-2xl p-6 sm:p-9"
          style={{ boxShadow: "var(--shadow-movexa-lg)" }}
        >
          <div className="text-center mb-6">
            <h1 className="text-[22px] font-extrabold text-[#0F2742] tracking-tight">
              Create your account
            </h1>
            <p className="text-[13px] text-[#64748B] mt-1">
              Register as a patient or licensed physiotherapist.
            </p>
          </div>

          <div
            className="grid grid-cols-2 gap-1 bg-[#F1F5F9] p-1 rounded-xl mb-6 border border-[#E2E8F0]/60"
            role="tablist"
            aria-label="Account type"
          >
            <button
              type="button"
              role="tab"
              aria-selected={role === "patient"}
              disabled={isSubmitting}
              onClick={() => {
                setRole("patient");
                setError("");
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-lg transition-all ${
                role === "patient"
                  ? "bg-white text-[#0A7C72] shadow-sm ring-1 ring-[#E2E8F0]"
                  : "text-[#64748B] hover:text-[#0F2742]"
              }`}
            >
              <UserRound size={14} />
              Patient
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={role === "physio"}
              disabled={isSubmitting}
              onClick={() => {
                setRole("physio");
                setError("");
              }}
              className={`flex items-center justify-center gap-2 py-2.5 text-xs font-bold rounded-lg transition-all ${
                role === "physio"
                  ? "bg-white text-[#0A7C72] shadow-sm ring-1 ring-[#E2E8F0]"
                  : "text-[#64748B] hover:text-[#0F2742]"
              }`}
            >
              <Stethoscope size={14} />
              Physiotherapist
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700"
            >
              {error}
            </div>
          )}

          <form onSubmit={handleRegister} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label htmlFor="fullName" className={labelClass}>
                  Full Name
                </label>
                <input
                  id="fullName"
                  name="fullName"
                  required
                  disabled={isSubmitting}
                  value={formData.fullName}
                  onChange={handleChange}
                  placeholder="Enter your full name"
                  className="movexa-input"
                />
              </div>

              <div>
                <label htmlFor="email" className={labelClass}>
                  Email Address
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  disabled={isSubmitting}
                  value={formData.email}
                  onChange={handleChange}
                  placeholder="you@example.com"
                  className="movexa-input"
                />
              </div>

              <div>
                <label htmlFor="password" className={labelClass}>
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password"
                    name="password"
                    type={showPassword ? "text" : "password"}
                    required
                    disabled={isSubmitting}
                    value={formData.password}
                    onChange={handleChange}
                    placeholder="Create a password"
                    className="movexa-input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-[#7C8EA1] hover:text-[#0F2742] hover:bg-slate-100 transition"
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>
              </div>
            </div>

            {role === "patient" ? (
              <div className="space-y-4 pt-5 border-t border-[#E2E8F0]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C8EA1]">
                  Recovery Details
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="date_of_birth" className={labelClass}>
                      Date of Birth
                    </label>
                    <input
                      id="date_of_birth"
                      name="date_of_birth"
                      type="date"
                      required
                      disabled={isSubmitting}
                      value={formData.date_of_birth}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="gender" className={labelClass}>
                      Gender
                    </label>
                    <select
                      id="gender"
                      name="gender"
                      required
                      disabled={isSubmitting}
                      value={formData.gender}
                      onChange={handleChange}
                      className="movexa-input"
                    >
                      <option value="">Select gender</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Other">Other</option>
                      <option value="Prefer not to say">Prefer not to say</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="injury" className={labelClass}>
                      Injury / Condition
                    </label>
                    <input
                      id="injury"
                      name="injury"
                      required
                      disabled={isSubmitting}
                      value={formData.injury}
                      onChange={handleChange}
                      placeholder="e.g. ACL recovery"
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="affected_area" className={labelClass}>
                      Affected Area
                    </label>
                    <input
                      id="affected_area"
                      name="affected_area"
                      required
                      disabled={isSubmitting}
                      value={formData.affected_area}
                      onChange={handleChange}
                      placeholder="e.g. Right knee"
                      className="movexa-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="treatment_start_date" className={labelClass}>
                      Treatment Start Date
                    </label>
                    <input
                      id="treatment_start_date"
                      name="treatment_start_date"
                      type="date"
                      required
                      disabled={isSubmitting}
                      value={formData.treatment_start_date}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                </div>

                <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C8EA1] pt-2">
                  Emergency Contact
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="emergency_contact_name" className={labelClass}>
                      Contact Name
                    </label>
                    <input
                      id="emergency_contact_name"
                      name="emergency_contact_name"
                      required
                      disabled={isSubmitting}
                      value={formData.emergency_contact_name}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="emergency_contact_relationship"
                      className={labelClass}
                    >
                      Relationship
                    </label>
                    <input
                      id="emergency_contact_relationship"
                      name="emergency_contact_relationship"
                      required
                      disabled={isSubmitting}
                      value={formData.emergency_contact_relationship}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="emergency_contact_phone" className={labelClass}>
                      Phone
                    </label>
                    <input
                      id="emergency_contact_phone"
                      name="emergency_contact_phone"
                      required
                      disabled={isSubmitting}
                      value={formData.emergency_contact_phone}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-4 pt-5 border-t border-[#E2E8F0]">
                <p className="text-[11px] font-bold uppercase tracking-wider text-[#7C8EA1]">
                  Clinical Credentials
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="qualification" className={labelClass}>
                      Qualification
                    </label>
                    <input
                      id="qualification"
                      name="qualification"
                      required
                      disabled={isSubmitting}
                      value={formData.qualification}
                      onChange={handleChange}
                      placeholder="e.g. MPT, BPT"
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="registration_number" className={labelClass}>
                      Registration Number
                    </label>
                    <input
                      id="registration_number"
                      name="registration_number"
                      required
                      disabled={isSubmitting}
                      value={formData.registration_number}
                      onChange={handleChange}
                      placeholder="License / council ID"
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="specialization" className={labelClass}>
                      Specialization (optional)
                    </label>
                    <input
                      id="specialization"
                      name="specialization"
                      disabled={isSubmitting}
                      value={formData.specialization}
                      onChange={handleChange}
                      placeholder="e.g. Sports Rehab"
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="years_experience" className={labelClass}>
                      Years of Experience
                    </label>
                    <input
                      id="years_experience"
                      name="years_experience"
                      type="number"
                      min="0"
                      disabled={isSubmitting}
                      value={formData.years_experience}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="clinic_name" className={labelClass}>
                      Clinic Name (optional)
                    </label>
                    <input
                      id="clinic_name"
                      name="clinic_name"
                      disabled={isSubmitting}
                      value={formData.clinic_name}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div>
                    <label htmlFor="clinic_address" className={labelClass}>
                      Clinic Address (optional)
                    </label>
                    <input
                      id="clinic_address"
                      name="clinic_address"
                      disabled={isSubmitting}
                      value={formData.clinic_address}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label htmlFor="professional_bio" className={labelClass}>
                      Professional Bio (optional)
                    </label>
                    <textarea
                      id="professional_bio"
                      name="professional_bio"
                      rows={3}
                      disabled={isSubmitting}
                      value={formData.professional_bio}
                      onChange={handleChange}
                      className="movexa-input"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full rounded-xl bg-[#0A7C72] hover:bg-[#07635B] py-3 text-sm font-bold text-white shadow-sm transition focus:outline-none focus:ring-4 focus:ring-[#0A7C72]/20 disabled:opacity-60"
            >
              {isSubmitting ? "Creating account..." : "Create Account"}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#F1F5F9] text-center">
            <p className="text-xs text-[#64748B]">
              Already have an account?{" "}
              <button
                type="button"
                onClick={onSwitchToLogin}
                className="font-bold text-[#0A7C72] hover:underline"
              >
                Sign in
              </button>
            </p>
          </div>
        </div>

        <p className="mt-6 text-center text-[11px] text-[#94A3B8]">
          Movexa Physiotherapy &amp; Rehabilitation
        </p>
      </div>
    </div>
  );
}
