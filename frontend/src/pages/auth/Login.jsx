import { useState } from "react";
import { Eye, EyeOff, Stethoscope, UserRound } from "lucide-react";
import MovexaLogo from "../../components/common/MovexaLogo";
import { useAuth } from "../../context/useAuth";

export default function Login({ onSwitchToRegister, onLoginSuccess }) {
  const { login, logout } = useAuth();

  const [role, setRole] = useState("patient");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleLogin = async (e) => {
    e.preventDefault();
    if (isSubmitting) return;

    setError("");
    setIsSubmitting(true);

    try {
      const authenticatedUser = await login({
        email: email.trim(),
        password,
      });

      const expectedRole =
        role === "patient" ? "PATIENT" : "PHYSIOTHERAPIST";

      if (authenticatedUser.role !== expectedRole) {
        logout();
        throw new Error(
          `This account is registered as a ${
            authenticatedUser.role === "PATIENT"
              ? "Patient"
              : "Physiotherapist"
          }. Please select the matching portal above.`
        );
      }

      onLoginSuccess?.(authenticatedUser);
    } catch (err) {
      setError(err.message || "Login failed. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F6F8FB] flex flex-col items-center justify-center px-4 py-12">
      <div className="w-full max-w-[420px]">
        <div className="flex justify-center mb-7">
          <MovexaLogo />
        </div>

        <div
          className="bg-white border border-[#E2E8F0] rounded-2xl p-7 sm:p-9"
          style={{ boxShadow: "var(--shadow-movexa-lg)" }}
        >
          <div className="text-center mb-6">
            <h1 className="text-[22px] font-extrabold text-[#0F2742] tracking-tight">
              Welcome back
            </h1>
            <p className="text-[13px] text-[#64748B] mt-1">
              Sign in to continue to your care workspace.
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

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-[#0F2742] mb-1.5"
              >
                Email address
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="email"
                disabled={isSubmitting}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="movexa-input"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-[#0F2742] mb-1.5"
              >
                Password
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  disabled={isSubmitting}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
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

            <button
              type="submit"
              disabled={isSubmitting}
              className="mt-2 w-full rounded-xl bg-[#0A7C72] hover:bg-[#07635B] py-3 text-sm font-bold text-white shadow-sm transition focus:outline-none focus:ring-4 focus:ring-[#0A7C72]/20 disabled:opacity-60"
            >
              {isSubmitting
                ? "Signing in..."
                : `Sign in as ${role === "patient" ? "Patient" : "Physiotherapist"}`}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-[#F1F5F9] text-center">
            <p className="text-xs text-[#64748B]">
              New to Movexa?{" "}
              <button
                type="button"
                onClick={onSwitchToRegister}
                className="font-bold text-[#0A7C72] hover:underline"
              >
                Create an account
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
