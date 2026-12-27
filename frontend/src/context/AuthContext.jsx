import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import {
  clearStoredToken,
  getStoredToken,
  storeToken,
} from "../api/api";

import {
  loginUser,
  registerPatient,
  registerPhysiotherapist,
  getCurrentUser,
} from "../api/auth";

import AuthContext from "./authContext";

const UNAUTHORIZED_EVENT = "movexa:unauthorized";
const USER_CACHE_KEY = "movexa_cached_user";

function readCachedUser() {
  try {
    const raw = window.localStorage.getItem(USER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.id && parsed.role) return parsed;
    return null;
  } catch {
    return null;
  }
}

function writeCachedUser(user) {
  try {
    if (!user) {
      window.localStorage.removeItem(USER_CACHE_KEY);
      return;
    }
    window.localStorage.setItem(
      USER_CACHE_KEY,
      JSON.stringify({
        id: user.id,
        full_name: user.full_name,
        email: user.email,
        role: user.role,
      })
    );
  } catch {
    // Non-fatal if storage is blocked.
  }
}

export function AuthProvider({ children }) {
  const initialToken = useMemo(() => getStoredToken(), []);
  const initialUser = useMemo(
    () => (initialToken ? readCachedUser() : null),
    [initialToken]
  );

  const [user, setUser] = useState(initialUser);
  const [token, setToken] = useState(initialToken);
  // Render immediately when we have a cached user; verify /api/auth/me in the background.
  const [loading, setLoading] = useState(Boolean(initialToken && !initialUser));

  const logout = useCallback(() => {
    clearStoredToken();
    writeCachedUser(null);
    setToken(null);
    setUser(null);
  }, []);

  const acceptAuthentication = useCallback((result) => {
    if (!result?.access_token || !result?.user) {
      throw new Error("The server returned an incomplete login response.");
    }

    storeToken(result.access_token);
    writeCachedUser(result.user);
    setToken(result.access_token);
    setUser(result.user);

    return result.user;
  }, []);

  const login = useCallback(
    async (credentials) => {
      const result = await loginUser(credentials);
      return acceptAuthentication(result);
    },
    [acceptAuthentication]
  );

  const register = useCallback(
    async (role, data) => {
      let result;

      if (role === "patient") {
        result = await registerPatient(data);
      } else if (role === "physio") {
        result = await registerPhysiotherapist(data);
      } else {
        throw new Error("Invalid registration role.");
      }

      return acceptAuthentication(result);
    },
    [acceptAuthentication]
  );

  useEffect(() => {
    const handleUnauthorized = () => {
      logout();
    };

    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);

    return () => {
      window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    };
  }, [logout]);

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      const savedToken = getStoredToken();

      if (!savedToken) {
        if (active) {
          writeCachedUser(null);
          setToken(null);
          setUser(null);
          setLoading(false);
        }
        return;
      }

      try {
        const currentUser = await getCurrentUser();

        if (active) {
          writeCachedUser(currentUser);
          setUser(currentUser);
          setToken(savedToken);
        }
      } catch {
        if (active) {
          clearStoredToken();
          writeCachedUser(null);
          setToken(null);
          setUser(null);
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    restoreSession();

    return () => {
      active = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      user,
      token,
      loading,
      isAuthenticated: Boolean(user && token),
      login,
      register,
      logout,
    }),
    [user, token, loading, login, register, logout]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
}
