import React, { useEffect, useState } from 'react';
import { apiClient, getCookie } from '../services/apiClient.js';
import type { User } from '../types/user.js';
import type { ApiResponse } from '../types/api.js';
import { AuthContext } from './authContextValue.js';

let csrfInitialization: Promise<void> | null = null;
let authInitialization: Promise<User | null> | null = null;

async function initializeCsrfToken(): Promise<void> {
  const existingToken = getCookie('apnavault_csrf');
  if (existingToken) {
    apiClient.setCsrfToken(existingToken);
    return;
  }

  if (!csrfInitialization) {
    csrfInitialization = (async () => {
      const csrfRes = await apiClient.get<ApiResponse<{ csrfToken: string }>>('/auth/csrf-token');
      const csrfToken = csrfRes?.data?.csrfToken;
      if (!csrfToken) {
        throw new Error('Unable to initialize request security. Please refresh and try again.');
      }
      apiClient.setCsrfToken(csrfToken);
    })();
  }

  try {
    await csrfInitialization;
  } finally {
    csrfInitialization = null;
  }
}

async function initializeAuth(): Promise<User | null> {
  if (!authInitialization) {
    authInitialization = (async () => {
      try {
        try {
          await initializeCsrfToken();
        } catch {
          // Continue session initialization if the CSRF endpoint is unavailable.
        }

        const meRes = await apiClient.get<ApiResponse<{ user: User }>>('/auth/me');
        return meRes?.success && meRes.data?.user ? meRes.data.user : null;
      } catch {
        return null;
      }
    })();
  }

  try {
    return await authInitialization;
  } finally {
    authInitialization = null;
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isActive = true;

    void initializeAuth().then((initialUser) => {
      if (isActive) {
        setUser(initialUser);
        setIsLoading(false);
      }
    });

    return () => {
      isActive = false;
    };
  }, []);

  const login = async (email: string, password: string): Promise<void> => {
    await initializeCsrfToken();
    const res = await apiClient.post<ApiResponse<{ user: User }>>('/auth/login', {
      email,
      password,
    });
    if (res?.data?.user) {
      setUser(res.data.user);
    }
  };

  const register = async (
    name: string,
    email: string,
    password: string
  ): Promise<{ emailDelivery?: { delivered: boolean; reason?: string } }> => {
    await initializeCsrfToken();
    const res = await apiClient.post<
      ApiResponse<{ user: User; emailDelivery?: { delivered: boolean; reason?: string } }>
    >('/auth/register', {
      name,
      email,
      password,
    });
    if (res?.data?.user) {
      setUser(res.data.user);
    }
    return {
      emailDelivery: res.data?.emailDelivery,
    };
  };

  const logout = async (): Promise<void> => {
    await apiClient.post('/auth/logout');
    apiClient.setCsrfToken(null);
    setUser(null);
  };

  const refreshUser = async (): Promise<void> => {
    try {
      const res = await apiClient.get<ApiResponse<{ user: User }>>('/auth/me');
      if (res?.data?.user) {
        setUser(res.data.user);
      }
    } catch {
      setUser(null);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        isLoading,
        isAuthenticated: Boolean(user),
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
