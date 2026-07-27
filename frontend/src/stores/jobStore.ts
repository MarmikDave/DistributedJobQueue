import { create } from 'zustand';
import { apiClient } from '../api/client';

export type JobStatus =
  | 'QUEUED'
  | 'DELAYED'
  | 'RESERVED'
  | 'PROCESSING'
  | 'COMPLETED'
  | 'RETRY_SCHEDULED'
  | 'DEAD_LETTER'
  | 'CANCELLED'
  | 'EXPIRED';

export interface JobInfo {
  id: string;
  queueId: string;
  status: JobStatus;
  priority: number;
  payload: any;
  result: any | null;
  idempotencyKey: string | null;
  maxAttempts: number;
  attemptCount: number;
  scheduledAt: string | null;
  executeAt: string | null;
  ttlSeconds: number | null;
  workerId: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
  attempts?: JobAttemptInfo[];
}

export interface JobAttemptInfo {
  id: string;
  jobId: string;
  workerId: string;
  attemptNumber: number;
  status: string;
  error: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

interface JobState {
  jobs: JobInfo[];
  dlqJobs: any[];
  currentJob: JobInfo | null;
  totalJobs: number;
  totalDlqJobs: number;
  isLoading: boolean;
  error: string | null;

  fetchJobs: (
    queueId: string,
    params: {
      page?: number;
      limit?: number;
      status?: JobStatus;
      priority?: number;
    }
  ) => Promise<void>;
  
  fetchDLQJobs: (
    queueId: string,
    params: {
      page?: number;
      limit?: number;
    }
  ) => Promise<void>;

  fetchJobById: (jobId: string) => Promise<JobInfo>;
  enqueueJob: (
    queueId: string,
    dto: {
      payload: any;
      priority?: number;
      delayMs?: number;
      scheduledAt?: string;
      ttlSeconds?: number;
      idempotencyKey?: string;
      maxAttempts?: number;
    }
  ) => Promise<JobInfo>;
  
  cancelJob: (jobId: string) => Promise<void>;
  retryDLQJob: (queueId: string, jobId: string, payload?: any) => Promise<void>;
  deleteDLQJob: (queueId: string, jobId: string) => Promise<void>;
  bulkRetryDLQJobs: (queueId: string, jobIds: string[]) => Promise<void>;

  // Local state modifiers for real-time WebSockets events
  updateLocalJob: (jobId: string, updates: Partial<JobInfo>) => void;
  addLocalJob: (job: JobInfo) => void;
}

export const useJobStore = create<JobState>((set, get) => ({
  jobs: [],
  dlqJobs: [],
  currentJob: null,
  totalJobs: 0,
  totalDlqJobs: 0,
  isLoading: false,
  error: null,

  fetchJobs: async (queueId, params) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get(`/api/v1/queues/${queueId}/jobs`, { params });
      // The response payload should contain { data: JobInfo[], total: number } or similar
      const data = response.data;
      if (Array.isArray(data)) {
        set({ jobs: data, totalJobs: data.length, isLoading: false });
      } else {
        set({
          jobs: data.data || [],
          totalJobs: data.total || 0,
          isLoading: false,
        });
      }
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch jobs', isLoading: false });
    }
  },

  fetchDLQJobs: async (queueId, params) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get(`/api/v1/queues/${queueId}/dlq`, { params });
      const data = response.data;
      if (Array.isArray(data)) {
        set({ dlqJobs: data, totalDlqJobs: data.length, isLoading: false });
      } else {
        set({
          dlqJobs: data.data || [],
          totalDlqJobs: data.total || 0,
          isLoading: false,
        });
      }
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch DLQ jobs', isLoading: false });
    }
  },

  fetchJobById: async (jobId) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.get(`/api/v1/jobs/${jobId}`);
      set({ currentJob: response.data, isLoading: false });
      return response.data;
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to fetch job details', isLoading: false });
      throw err;
    }
  },

  enqueueJob: async (queueId, dto) => {
    set({ isLoading: true, error: null });
    try {
      const response = await apiClient.post(`/api/v1/queues/${queueId}/jobs`, dto);
      const jobId = response.data.jobId || response.data.id;

      // Fetch the full JobInfo details
      const getRes = await apiClient.get(`/api/v1/jobs/${jobId}`);
      const newJob = getRes.data;

      set((state) => ({
        jobs: [newJob, ...state.jobs],
        isLoading: false,
      }));
      return newJob;
    } catch (err: any) {
      const message = err.response?.data?.message || err.message || 'Failed to enqueue job';
      set({ error: message, isLoading: false });
      throw err;
    }
  },

  cancelJob: async (jobId) => {
    try {
      await apiClient.delete(`/api/v1/jobs/${jobId}`);
      get().updateLocalJob(jobId, { status: 'CANCELLED' });
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to cancel job' });
      throw err;
    }
  },

  retryDLQJob: async (queueId, jobId, payload) => {
    try {
      await apiClient.post(`/api/v1/queues/${queueId}/dlq/${jobId}/retry`, { payload });
      set((state) => ({
        dlqJobs: state.dlqJobs.filter((j) => j.id !== jobId),
      }));
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to retry DLQ job' });
      throw err;
    }
  },

  deleteDLQJob: async (queueId, jobId) => {
    try {
      await apiClient.delete(`/api/v1/queues/${queueId}/dlq/${jobId}`);
      set((state) => ({
        dlqJobs: state.dlqJobs.filter((j) => j.id !== jobId),
      }));
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed to delete DLQ job' });
      throw err;
    }
  },

  bulkRetryDLQJobs: async (queueId, jobIds) => {
    try {
      await apiClient.post(`/api/v1/queues/${queueId}/dlq/bulk-retry`, { jobIds });
      set((state) => ({
        dlqJobs: state.dlqJobs.filter((j) => !jobIds.includes(j.id)),
      }));
    } catch (err: any) {
      set({ error: err.response?.data?.message || err.message || 'Failed bulk retry' });
      throw err;
    }
  },

  updateLocalJob: (jobId, updates) => {
    set((state) => {
      const updatedJobs = state.jobs.map((j) => (j.id === jobId ? { ...j, ...updates } : j));
      const updatedDlq = updates.status !== 'DEAD_LETTER' 
        ? state.dlqJobs.filter((j) => j.id !== jobId)
        : state.dlqJobs;
      const updatedCurrent = state.currentJob?.id === jobId ? { ...state.currentJob, ...updates } : state.currentJob;

      return {
        jobs: updatedJobs,
        dlqJobs: updatedDlq,
        currentJob: updatedCurrent,
      };
    });
  },

  addLocalJob: (job) => {
    set((state) => {
      // Avoid duplicate enqueues
      if (state.jobs.some((j) => j.id === job.id)) {
        return state;
      }
      return {
        jobs: [job, ...state.jobs].slice(0, 100), // Cap local state list to 100 entries for performance
        totalJobs: state.totalJobs + 1,
      };
    });
  },
}));
