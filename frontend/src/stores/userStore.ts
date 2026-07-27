import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface UserInfo {
  id: string;
  tenantId: string;
  email: string;
  role: 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface UserState {
  users: UserInfo[];
  isLoading: boolean;
  error: string | null;

  fetchUsers: () => Promise<void>;
  createUser: (dto: { email: string; password?: string; role: string }) => Promise<UserInfo>;
  updateUser: (id: string, dto: { role?: string; isActive?: boolean }) => Promise<UserInfo>;
  deleteUser: (id: string) => Promise<void>;
}

export const useUserStore = create<UserState>((set) => ({
  users: [],
  isLoading: false,
  error: null,

  fetchUsers: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get('/api/v1/users');
      set({ users: response.data, isLoading: false });
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch users', isLoading: false });
    }
  },

  createUser: async (dto) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.post('/api/v1/users', dto);
      set((state) => ({
        users: [...state.users, response.data],
        isLoading: false,
      }));
      return response.data;
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to create user';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  updateUser: async (id, dto) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.patch(`/api/v1/users/${id}`, dto);
      set((state) => ({
        users: state.users.map((u) => (u.id === id ? response.data : u)),
        isLoading: false,
      }));
      return response.data;
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to update user';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  deleteUser: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await apiClient.delete(`/api/v1/users/${id}`);
      set((state) => ({
        users: state.users.filter((u) => u.id !== id),
        isLoading: false,
      }));
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to delete user';
      set({ error: message, isLoading: false });
      throw err;
    }
  },
}));
