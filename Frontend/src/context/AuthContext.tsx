'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import api from '../lib/api';
import type { User, Workspace } from '../types';

interface AuthContextType {
  user: User | null;
  workspaces: Workspace[];
  activeWorkspace: Workspace | null;
  isLoading: boolean;
  login: (token: string, user: User, workspaces?: Workspace[]) => void;
  logout: () => Promise<void>;
  setActiveWorkspace: (ws: Workspace) => void;
  refreshUserData: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [activeWorkspace, setActiveWorkspace] = useState<Workspace | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const fetchUserData = async () => {
    try {
      const token = localStorage.getItem('synq_access_token');
      if (!token) {
        setIsLoading(false);
        return;
      }

      const [res, wsRes] = await Promise.all([
        api.get('/auth/me'),
        api.get('/workspaces'),
      ]);
      setUser(res.data.user);

      const wsList: Workspace[] = wsRes.data.workspaces || [];
      setWorkspaces(wsList);

      if (wsList.length > 0) {
        setActiveWorkspace(wsList[0]);
      }
    } catch {
      localStorage.removeItem('synq_access_token');
      setUser(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchUserData();
  }, []);

  const login = (token: string, userData: User, wsList?: Workspace[]) => {
    localStorage.setItem('synq_access_token', token);
    setUser(userData);
    if (wsList && wsList.length > 0) {
      setWorkspaces(wsList);
      setActiveWorkspace(wsList[0]);
    } else {
      fetchUserData();
    }
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch (e) {
      console.error('Logout error:', e);
    } finally {
      localStorage.removeItem('synq_access_token');
      setUser(null);
      setWorkspaces([]);
      setActiveWorkspace(null);
      window.location.href = '/login';
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        workspaces,
        activeWorkspace,
        isLoading,
        login,
        logout,
        setActiveWorkspace,
        refreshUserData: fetchUserData,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
