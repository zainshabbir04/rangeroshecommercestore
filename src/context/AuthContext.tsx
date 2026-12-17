import React, { createContext, useContext, useState, useEffect } from 'react';
import { api, getAdminToken, setAdminToken } from '../services/api';

interface AdminUser {
  id: number;
  email: string;
  name: string;
  role: string;
}

interface AuthContextValue {
  admin: AdminUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [admin, setAdmin] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  useEffect(() => {
    const isAdminRoute =
      typeof window !== 'undefined' && window.location.pathname.startsWith('/admin');
    if (!isAdminRoute && !getAdminToken()) {
      setLoading(false);
      return;
    }
    // Verify active HttpOnly admin session cookie (or bearer fallback) on admin routes
    api
      .adminMe()
      .then((res) => {
        setAdmin(res.admin);
      })
      .catch(() => {
        setAdminToken(null);
        setAdmin(null);
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    const handleUnauthorized = () => {
      setAdminToken(null);
      setAdmin(null);
    };
    window.addEventListener('rer-admin-unauthorized', handleUnauthorized);
    return () => {
      window.removeEventListener('rer-admin-unauthorized', handleUnauthorized);
    };
  }, []);

  const login = async (email: string, password: string) => {
    const res = await api.adminLogin(email, password);
    // Session is stored in an HttpOnly, Secure, SameSite=Lax cookie set by the server.
    // Clear any legacy localStorage token so credentials are never kept in JS-readable storage.
    setAdminToken(null);
    setAdmin(res.admin);
  };

  const logout = () => {
    setAdminToken(null);
    setAdmin(null);
    api.adminLogout().catch(() => {});
  };

  return (
    <AuthContext.Provider value={{ admin, loading, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
