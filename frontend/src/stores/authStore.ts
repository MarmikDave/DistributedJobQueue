import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface UserInfo {
  id: string;
  tenantId: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
  tenantSlug: string;
}

interface AuthState {
  accessToken: string | null;
  refreshToken: string | null;
  user: UserInfo | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
  login: (email: string, password: string, tenantSlug: string) => Promise<void>;
  register: (email: string, password: string, tenantName: string) => Promise<{ userId: string; tenantId: string; tenantSlug: string }>;
  logout: () => Promise<void>;
  syncAuth: () => void;
  clearError: () => void;
}

// Decode JWT without external libraries
function decodeToken(token: string): any {
  try {
    const base64Url = token.split('.')[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      window
        .atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
}

export const useAuthStore = create<AuthState>((set, get) => {
  // Listen for the custom logout event from axios interceptor
  if (typeof window !== 'undefined') {
    window.addEventListener('auth-logout', () => {
      set({ accessToken: null, refreshToken: null, user: null, isAuthenticated: false });
    });
  }

  return {
    accessToken: null,
    refreshToken: null,
    user: null,
    isAuthenticated: false,
    isLoading: false,
    error: null,

    clearError: () => set({ error: null }),

    syncAuth: () => {
      const accessToken = localStorage.getItem('access_token');
      const refreshToken = localStorage.getItem('refresh_token');
      if (accessToken && refreshToken) {
        const decoded = decodeToken(accessToken);
        if (decoded && decoded.exp * 1000 > Date.now()) {
          const userStr = localStorage.getItem('user_info');
          const storedUser = userStr ? JSON.parse(userStr) : null;
          
          set({
            accessToken,
            refreshToken,
            user: storedUser || {
              id: decoded.sub,
              tenantId: decoded.tenantId,
              email: decoded.email,
              role: decoded.role,
              tenantSlug: localStorage.getItem('tenant_slug') || '',
            },
            isAuthenticated: true,
          });
          return;
        }
      }
      // Clean up if expired
      localStorage.removeItem('access_token');
      localStorage.removeItem('refresh_token');
      localStorage.removeItem('user_info');
      set({ accessToken: null, refreshToken: null, user: null, isAuthenticated: false });
    },

    login: async (email, password, tenantSlug) => {
      set({ isLoading: true, error: null });
      try {
        const response = await apiClient.post('/auth/login', {
          email,
          password,
          tenantSlug,
        });

        const { accessToken, refreshToken } = response.data;
        const decoded = decodeToken(accessToken);
        
        if (!decoded) {
          throw new Error('Failed to parse authentication response');
        }

        const user: UserInfo = {
          id: decoded.sub,
          tenantId: decoded.tenantId,
          email: decoded.email,
          role: decoded.role,
          tenantSlug,
        };

        localStorage.setItem('access_token', accessToken);
        localStorage.setItem('refresh_token', refreshToken);
        localStorage.setItem('user_info', JSON.stringify(user));
        localStorage.setItem('tenant_slug', tenantSlug);

        set({
          accessToken,
          refreshToken,
          user,
          isAuthenticated: true,
          isLoading: false,
        });
      } catch (err: any) {
        const message = err.response?.data?.message || err.message || 'Login failed';
        set({ error: message, isLoading: false });
        throw err;
      }
    },

    register: async (email, password, tenantName) => {
      set({ isLoading: true, error: null });
      try {
        const response = await apiClient.post('/auth/register', {
          email,
          password,
          tenantName,
        });

        set({ isLoading: false });
        const tenantSlug = tenantName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '');

        return {
          userId: response.data.userId,
          tenantId: response.data.tenantId,
          tenantSlug,
        };
      } catch (err: any) {
        const message = err.response?.data?.message || err.message || 'Registration failed';
        set({ error: message, isLoading: false });
        throw err;
      }
    },

    logout: async () => {
      const { accessToken } = get();
      try {
        if (accessToken) {
          await apiClient.post('/auth/logout');
        }
      } catch (e) {
        // Suppress network error during logout
      } finally {
        localStorage.removeItem('access_token');
        localStorage.removeItem('refresh_token');
        localStorage.removeItem('user_info');
        set({
          accessToken: null,
          refreshToken: null,
          user: null,
          isAuthenticated: false,
          error: null,
        });
      }
    },
  };
});
