import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface WorkerInfo {
  id: string;
  tenantId: string;
  hostname: string;
  queueNames: string[];
  maxConcurrency: number;
  activeJobsCount: number;
  status: 'ACTIVE' | 'STALE' | 'PAUSED' | 'OFFLINE';
  version: string;
  lastHeartbeat: string;
  createdAt: string;
  updatedAt: string;
}

interface WorkerState {
  workers: WorkerInfo[];
  isLoading: boolean;
  error: string | null;

  fetchWorkers: () => Promise<void>;
  pauseWorker: (id: string) => Promise<void>;
  
  // Local real-time updates from WebSocket hook
  updateLocalWorker: (id: string, updates: Partial<WorkerInfo>) => void;
  addOrUpdateWorker: (worker: WorkerInfo) => void;
}

export const useWorkerStore = create<WorkerState>((set) => ({
  workers: [],
  isLoading: false,
  error: null,

  fetchWorkers: async () => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get('/api/v1/workers');
      set({ workers: response.data, isLoading: false });
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch workers', isLoading: false });
    }
  },

  pauseWorker: async (id) => {
    try {
      await apiClient.post(`/api/v1/workers/${id}/pause`);
      // Update local state immediately
      set((state) => ({
        workers: state.workers.map((w) => (w.id === id ? { ...w, status: 'PAUSED' } : w)),
      }));
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to pause worker' });
      throw err;
    }
  },

  updateLocalWorker: (id, updates) => {
    set((state) => ({
      workers: state.workers.map((w) => (w.id === id ? { ...w, ...updates } : w)),
    }));
  },

  addOrUpdateWorker: (worker) => {
    set((state) => {
      const exists = state.workers.some((w) => w.id === worker.id);
      if (exists) {
        return {
          workers: state.workers.map((w) => (w.id === worker.id ? worker : w)),
        };
      } else {
        return {
          workers: [...state.workers, worker],
        };
      }
    });
  },
}));
