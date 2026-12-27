import { useCallback } from "react";
import {
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import Login from "./pages/auth/Login";
import Register from "./pages/auth/Register";

import PatientDashboard from "./pages/patient/Dashboard";
import PatientExercises from "./pages/patient/Exercises";
import PatientSession from "./pages/patient/Session";
import PatientProfile from "./pages/patient/Profile";

import PhysioDashboard from "./pages/physiotherapist/Dashboard";
import PhysioPatients from "./pages/physiotherapist/Patients";
import PhysioPrescriptions from "./pages/physiotherapist/Prescriptions";
import PhysioProfile from "./pages/physiotherapist/Profile";

import AppointmentsPage from "./pages/common/AppointmentsPage";
import ExerciseLibrary from "./pages/common/ExerciseLibrary";
import ProgressPage from "./pages/common/ProgressPage";

import { useAuth } from "./context/useAuth";

const VIEW_TO_PATH = {
  login: "/login",
  register: "/register",
  dashboard: "/dashboard",
  exercises: "/exercises",
  session: "/session",
  library: "/library",
  progress: "/progress",
  appointments: "/appointments",
  profile: "/profile",
  "profile-care": "/profile#care-connection",
  "physio-dashboard": "/physio/dashboard",
  "physio-patients": "/physio/patients",
  "physio-prescriptions": "/physio/prescriptions",
  "physio-profile": "/physio/profile",
};

function SessionRoute({ onLogout, onNavigate }) {
  const { prescriptionId } = useParams();
  const [searchParams] = useSearchParams();
  const autoStart = searchParams.get("autostart") === "1";

  return (
    <PatientSession
      onLogout={onLogout}
      onNavigate={onNavigate}
      initialPrescriptionId={prescriptionId || ""}
      autoStart={autoStart}
    />
  );
}

export default function App() {
  const { user, loading, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();

  const isPhysio = user?.role === "PHYSIOTHERAPIST";
  const homePath = isPhysio ? "/physio/dashboard" : "/dashboard";

  const handleLogout = useCallback(() => {
    logout();
    navigate("/login", { replace: true });
  }, [logout, navigate]);

  const handleNavigate = useCallback(
    (view, param = null) => {
      if (view === "session" && param) {
        navigate(`/session/${param}?autostart=1`);
        return;
      }

      if (view === "progress" && param) {
        navigate(`/progress?patient=${encodeURIComponent(param)}`);
        return;
      }

      const target = VIEW_TO_PATH[view];
      if (target) {
        navigate(target);
        return;
      }

      navigate(homePath);
    },
    [homePath, navigate]
  );

  const handleLoginSuccess = useCallback(
    (authenticatedUser) => {
      navigate(
        authenticatedUser?.role === "PHYSIOTHERAPIST"
          ? "/physio/dashboard"
          : "/dashboard",
        { replace: true }
      );
    },
    [navigate]
  );

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F6F8FB]">
        <div className="text-center">
          <div className="w-9 h-9 border-4 border-[#087F73] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="mt-3 text-xs font-semibold text-slate-500">
            Loading Movexa...
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F6F8FB]">
      <Routes>
        {/* Public Auth Routes */}
        <Route
          path="/login"
          element={
            isAuthenticated ? (
              <Navigate to={homePath} replace />
            ) : (
              <Login
                onSwitchToRegister={() => navigate("/register")}
                onLoginSuccess={handleLoginSuccess}
              />
            )
          }
        />
        <Route
          path="/register"
          element={
            isAuthenticated ? (
              <Navigate to={homePath} replace />
            ) : (
              <Register
                onSwitchToLogin={() => navigate("/login")}
                onRegisterSuccess={handleLoginSuccess}
              />
            )
          }
        />

        {/* Authenticated Shared Routes */}
        <Route
          path="/library"
          element={
            isAuthenticated && isPhysio ? (
              <ExerciseLibrary
                role={user?.role}
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate
                to={isAuthenticated ? "/exercises" : "/login"}
                replace
              />
            )
          }
        />
        <Route
          path="/progress"
          element={
            isAuthenticated ? (
              <ProgressPage
                role={user?.role}
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />
        <Route
          path="/appointments"
          element={
            isAuthenticated ? (
              <AppointmentsPage
                role={user?.role}
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to="/login" replace />
            )
          }
        />

        {/* Patient Routes */}
        <Route
          path="/dashboard"
          element={
            isAuthenticated && !isPhysio ? (
              <PatientDashboard
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/exercises"
          element={
            isAuthenticated && !isPhysio ? (
              <PatientExercises
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/session"
          element={
            isAuthenticated && !isPhysio ? (
              <SessionRoute onLogout={handleLogout} onNavigate={handleNavigate} />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/session/:prescriptionId"
          element={
            isAuthenticated && !isPhysio ? (
              <SessionRoute onLogout={handleLogout} onNavigate={handleNavigate} />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/profile"
          element={
            isAuthenticated && !isPhysio ? (
              <PatientProfile
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />

        {/* Physiotherapist Routes */}
        <Route
          path="/physio/dashboard"
          element={
            isAuthenticated && isPhysio ? (
              <PhysioDashboard
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/physio/patients"
          element={
            isAuthenticated && isPhysio ? (
              <PhysioPatients
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/physio/prescriptions"
          element={
            isAuthenticated && isPhysio ? (
              <PhysioPrescriptions
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />
        <Route
          path="/physio/profile"
          element={
            isAuthenticated && isPhysio ? (
              <PhysioProfile
                onLogout={handleLogout}
                onNavigate={handleNavigate}
              />
            ) : (
              <Navigate to={isAuthenticated ? homePath : "/login"} replace />
            )
          }
        />

        {/* Fallback */}
        <Route
          path="*"
          element={<Navigate to={isAuthenticated ? homePath : "/login"} replace />}
        />
      </Routes>
    </div>
  );
}
