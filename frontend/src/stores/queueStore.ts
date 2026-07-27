import { create } from 'zustand';
import { apiClient } from '../api/client';

export interface QueueInfo {
  id: string;
  tenantId: string;
  name: string;
  maxConcurrency: number;
  defaultPriority: number;
  maxRetries: number;
  backoffType: 'fixed' | 'linear' | 'exponential';
  backoffBaseMs: number;
  backoffMaxMs: number;
  rateLimitRpm: number | null;
  maxDepth: number | null;
  paused: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface QueueMetrics {
  depth: number;
  throughputRate: number;
  errorRate: number;
  activeWorkers: number;
  processedCount: number;
  failedCount: number;
}

interface QueueState {
  queues: QueueInfo[];
  currentQueue: QueueInfo | null;
  currentMetrics: QueueMetrics | null;
  isLoading: boolean;
  error: string | null;

  fetchQueues: (status?: 'active' | 'paused' | 'deleted') => Promise<void>;
  fetchQueueById: (id: string) => Promise<QueueInfo>;
  fetchQueueMetrics: (id: string) => Promise<QueueMetrics>;
  createQueue: (dto: Omit<QueueInfo, 'id' | 'tenantId' | 'paused' | 'createdAt' | 'updatedAt' | 'deletedAt'>) => Promise<QueueInfo>;
  updateQueue: (id: string, dto: Partial<Omit<QueueInfo, 'id' | 'tenantId' | 'paused' | 'createdAt' | 'updatedAt' | 'deletedAt'>>) => Promise<QueueInfo>;
  deleteQueue: (id: string) => Promise<void>;
  pauseQueue: (id: string) => Promise<void>;
  resumeQueue: (id: string) => Promise<void>;
  
  // Local real-time state updates (called from WebSocket hook)
  setQueuePausedState: (id: string, paused: boolean) => void;
  addOrUpdateQueue: (queue: QueueInfo) => void;
}

export const useQueueStore = create<QueueState>((set, get) => ({
  queues: [],
  currentQueue: null,
  currentMetrics: null,
  isLoading: false,
  error: null,

  fetchQueues: async (status) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get('/api/v1/queues', {
        params: status ? { status } : undefined,
      });
      set({ queues: response.data, isLoading: false });
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch queues', isLoading: false });
    }
  },

  fetchQueueById: async (id) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get(`/api/v1/queues/${id}`);
      set({ currentQueue: response.data, isLoading: false });
      return response.data;
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch queue details', isLoading: false });
      throw err;
    }
  },

  fetchQueueMetrics: async (id) => {
    try {
      const response = await apiClient.get(`/api/v1/queues/${id}/metrics`);
      set({ currentMetrics: response.data });
      return response.data;
    } catch (err: any) {
      throw err;
    }
  },

  createQueue: async (dto) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.post('/api/v1/queues', dto);
      const queueId = response.data.queueId || response.data.id;
      
      // Fetch full QueueInfo details
      const getRes = await apiClient.get(`/api/v1/queues/${queueId}`);
      const newQueue = getRes.data;

      set((state) => ({
        queues: [...state.queues, newQueue],
        isLoading: false,
      }));
      return newQueue;
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to create queue';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  updateQueue: async (id, dto) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.patch(`/api/v1/queues/${id}`, dto);
      set((state) => ({
        queues: state.queues.map((q) => (q.id === id ? { ...q, ...response.data } : q)),
        currentQueue: state.currentQueue?.id === id ? { ...state.currentQueue, ...response.data } : state.currentQueue,
        isLoading: false,
      }));
      return response.data;
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to update queue';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  deleteQueue: async (id) => {
    set({ isLoading: true, error: null });
    try {
      await apiClient.delete(`/api/v1/queues/${id}`);
      set((state) => ({
        queues: state.queues.filter((q) => q.id !== id),
        currentQueue: state.currentQueue?.id === id ? null : state.currentQueue,
        isLoading: false,
      }));
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to delete queue';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  pauseQueue: async (id) => {
    try {
      await apiClient.post(`/api/v1/queues/${id}/pause`);
      get().setQueuePausedState(id, true);
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to pause queue' });
      throw err;
    }
  },

  resumeQueue: async (id) => {
    try {
      await apiClient.post(`/api/v1/queues/${id}/resume`);
      get().setQueuePausedState(id, false);
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to resume queue' });
      throw err;
    }
  },

  setQueuePausedState: (id, paused) => {
    set((state) => ({
      queues: state.queues.map((q) => (q.id === id ? { ...q, paused } : q)),
      currentQueue: state.currentQueue?.id === id ? { ...state.currentQueue, paused } : state.currentQueue,
    }));
  },

  addOrUpdateQueue: (queue) => {
    set((state) => {
      const exists = state.queues.some((q) => q.id === queue.id);
      if (exists) {
        return {
          queues: state.queues.map((q) => (q.id === queue.id ? queue : q)),
          currentQueue: state.currentQueue?.id === queue.id ? queue : state.currentQueue,
        };
      } else {
        return {
          queues: [...state.queues, queue],
        };
      }
    });
  },
}));
