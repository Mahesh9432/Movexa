import { useState } from "react";
import {
  BookOpen,
  CalendarDays,
  ClipboardList,
  LayoutDashboard,
  LogOut,
  Menu,
  TrendingUp,
  UserRound,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "../../context/useAuth";
import MovexaLogo from "./MovexaLogo";

// Patients only see exercises prescribed by their physiotherapist.
const PATIENT_NAV = [
  { name: "Dashboard", icon: LayoutDashboard, view: "dashboard" },
  { name: "My Exercises", icon: ClipboardList, view: "exercises" },
  { name: "Progress", icon: TrendingUp, view: "progress" },
  { name: "Appointments", icon: CalendarDays, view: "appointments" },
  { name: "Profile", icon: UserRound, view: "profile" },
];

// Clinicians browse, create, edit, and archive exercises in Exercise Library.
const PHYSIO_NAV = [
  { name: "Dashboard", icon: LayoutDashboard, view: "physio-dashboard" },
  { name: "Patients", icon: Users, view: "physio-patients" },
  { name: "Prescriptions", icon: ClipboardList, view: "physio-prescriptions" },
  { name: "Exercise Library", icon: BookOpen, view: "library" },
  { name: "Progress", icon: TrendingUp, view: "progress" },
  { name: "Appointments", icon: CalendarDays, view: "appointments" },
  { name: "Profile", icon: UserRound, view: "physio-profile" },
];

function getInitials(name = "", fallback = "U") {
  return (
    name
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0].toUpperCase())
      .join("") || fallback
  );
}

export default function PortalShell({
  role,
  activeView,
  title,
  subtitle,
  onNavigate,
  onLogout,
  headerActions = null,
  maxWidth = "max-w-6xl",
  children,
}) {
  const { user } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const effectiveRole = role || user?.role || "PATIENT";
  const isPhysio = effectiveRole === "PHYSIOTHERAPIST";
  const navItems = isPhysio ? PHYSIO_NAV : PATIENT_NAV;
  const profileView = isPhysio ? "physio-profile" : "profile";
  const dashboardView = isPhysio ? "physio-dashboard" : "dashboard";
  const displayName =
    user?.full_name || (isPhysio ? "Physiotherapist" : "Patient");
  const initials = getInitials(displayName, isPhysio ? "PT" : "P");

  const handleNav = (view) => {
    setMobileMenuOpen(false);
    onNavigate?.(view);
  };

  const renderNav = () => (
    <nav className="space-y-1">
      {navItems.map((item) => {
        const Icon = item.icon;
        const active =
          item.view === activeView ||
          (activeView === "session" && item.view === "exercises");

        return (
          <button
            key={item.view}
            type="button"
            onClick={() => handleNav(item.view)}
            className={`relative w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-[13px] font-semibold transition-all ${
              active
                ? "bg-[#EBF6F4] text-[#0A7C72]"
                : "text-[#526477] hover:bg-[#F5F7FA] hover:text-[#0F2742]"
            }`}
          >
            {active && (
              <span
                className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-[#0A7C72]"
                aria-hidden="true"
              />
            )}
            <Icon size={17} strokeWidth={active ? 2.2 : 1.8} />
            <span>{item.name}</span>
          </button>
        );
      })}
    </nav>
  );

  return (
    <div className="min-h-screen bg-[#F5F7FA] flex text-[#0F2742]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex flex-col w-[248px] shrink-0 bg-white border-r border-[#E4EAF0] p-5 sticky top-0 h-screen justify-between">
        <div>
          <button
            type="button"
            onClick={() => handleNav(dashboardView)}
            className="mb-9 px-1.5 text-left"
          >
            <MovexaLogo badge={isPhysio ? "Clinic" : "Care"} />
          </button>

          <p className="px-3.5 mb-2 text-[10px] font-bold uppercase tracking-widest text-[#7C8EA1]">
            Workspace
          </p>
          {renderNav()}
        </div>

        <div className="pt-4 border-t border-[#E4EAF0] space-y-2">
          <button
            type="button"
            onClick={() => handleNav(profileView)}
            className="w-full flex items-center gap-3 rounded-xl p-2 hover:bg-[#F5F7FA] transition text-left"
          >
            <span className="w-9 h-9 rounded-full bg-[#0F2742] text-white flex items-center justify-center text-xs font-bold shrink-0">
              {initials}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-xs font-bold text-[#0F2742]">
                {displayName}
              </span>
              <span className="block truncate text-[11px] text-[#7C8EA1]">
                {user?.email || (isPhysio ? "Clinician" : "Patient")}
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-transparent hover:border-rose-200 hover:bg-rose-50 text-[#64748B] hover:text-rose-600 text-xs font-semibold py-2 transition"
          >
            <LogOut size={14} />
            Sign Out
          </button>
        </div>
      </aside>

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Mobile Header */}
        <header className="md:hidden bg-white/90 backdrop-blur-md border-b border-[#E4EAF0] px-4 py-3 flex justify-between items-center sticky top-0 z-40">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation"
              className="p-1.5 rounded-lg hover:bg-[#F5F7FA] text-[#0F2742]"
            >
              <Menu size={20} />
            </button>
            <button type="button" onClick={() => handleNav(dashboardView)}>
              <MovexaLogo compact={false} />
            </button>
          </div>
          <button
            type="button"
            onClick={() => handleNav(profileView)}
            className="w-8 h-8 rounded-full bg-[#0F2742] text-white text-xs font-bold"
            aria-label="Open profile"
          >
            {initials}
          </button>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 md:hidden flex">
            <div
              className="absolute inset-0 bg-slate-950/40 backdrop-blur-[2px]"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative w-72 max-w-[85vw] bg-white h-full shadow-2xl p-5 flex flex-col justify-between">
              <div>
                <div className="flex justify-between items-center mb-8 px-1">
                  <MovexaLogo badge={isPhysio ? "Clinic" : "Care"} />
                  <button
                    type="button"
                    onClick={() => setMobileMenuOpen(false)}
                    aria-label="Close navigation"
                    className="p-1.5 rounded-lg hover:bg-[#F5F7FA] text-[#64748B]"
                  >
                    <X size={19} />
                  </button>
                </div>
                {renderNav()}
              </div>
              <button
                type="button"
                onClick={onLogout}
                className="w-full flex items-center justify-center gap-2 bg-rose-50 text-rose-600 border border-rose-200 text-xs font-semibold py-2.5 rounded-xl"
              >
                <LogOut size={14} />
                Sign Out
              </button>
            </div>
          </div>
        )}

        {/* Desktop Header */}
        <header className="hidden md:flex bg-white/85 backdrop-blur-md border-b border-[#E4EAF0] px-8 py-4 justify-between items-center sticky top-0 z-20 gap-4">
          <div className="min-w-0">
            <h1 className="text-[13px] font-bold text-[#0F2742] truncate">
              {title}
            </h1>
            {subtitle && (
              <p className="text-[11px] text-[#7C8EA1] truncate">{subtitle}</p>
            )}
          </div>
          <div className="flex items-center gap-3 shrink-0">
            {headerActions}
          </div>
        </header>

        <main className={`p-4 md:p-8 w-full ${maxWidth} mx-auto space-y-6 flex-1`}>
          {children}
        </main>
      </div>
    </div>
  );
}
