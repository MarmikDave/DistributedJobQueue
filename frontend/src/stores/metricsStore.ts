import { create } from 'zustand';

export interface ThroughputMetric {
  completedPerSec: number;
  failedPerSec: number;
}

export interface QueueDepthMetric {
  high: number;
  normal: number;
  low: number;
  total: number;
}

export interface MetricsTick {
  throughput: ThroughputMetric;
  errorRate: number;
  queueDepths: Record<string, QueueDepthMetric>;
  timestamp: number;
}

interface MetricsState {
  history: MetricsTick[];
  latestTick: MetricsTick | null;
  completedTimestamps: number[];
  failedTimestamps: number[];
  addTick: (tick: MetricsTick) => void;
  updateQueueDepth: (queueId: string, depth: QueueDepthMetric | number) => void;
  recordJobEvent: (type: 'completed' | 'failed') => void;
  clearHistory: () => void;
}

export const useMetricsStore = create<MetricsState>((set) => ({
  history: [],
  latestTick: null,
  completedTimestamps: [],
  failedTimestamps: [],

  addTick: (tick) =>
    set((state) => {
      // Keep last 60 ticks (5 minutes at 5s interval)
      const nextHistory = [...state.history, tick].slice(-60);
      return {
        history: nextHistory,
        latestTick: tick,
      };
    }),

  updateQueueDepth: (queueId, depth) =>
    set((state) => {
      if (!state.latestTick) return {};

      const currentVal = state.latestTick.queueDepths[queueId] || { high: 0, normal: 0, low: 0, total: 0 };
      const nextVal = typeof depth === 'number'
        ? { ...currentVal, total: depth }
        : depth;

      const nextQueueDepths = {
        ...state.latestTick.queueDepths,
        [queueId]: nextVal,
      };

      const nextTick = {
        ...state.latestTick,
        queueDepths: nextQueueDepths,
        timestamp: Date.now(),
      };

      const nextHistory = state.history.map((t, idx) =>
        idx === state.history.length - 1 ? nextTick : t
      );

      return {
        latestTick: nextTick,
        history: nextHistory,
      };
    }),

  recordJobEvent: (type) =>
    set((state) => {
      const now = Date.now();
      const cutoff = now - 5000; // 5 seconds sliding window

      const nextCompleted = type === 'completed'
        ? [...state.completedTimestamps, now]
        : state.completedTimestamps;
      const nextFailed = type === 'failed'
        ? [...state.failedTimestamps, now]
        : state.failedTimestamps;

      // Filter out timestamps older than 5 seconds
      const filteredCompleted = nextCompleted.filter((t) => t >= cutoff);
      const filteredFailed = nextFailed.filter((t) => t >= cutoff);

      const completedPerSec = filteredCompleted.length / 5;
      const failedPerSec = filteredFailed.length / 5;

      if (!state.latestTick) {
        return {
          completedTimestamps: filteredCompleted,
          failedTimestamps: filteredFailed,
        };
      }

      const nextTick = {
        ...state.latestTick,
        throughput: {
          completedPerSec,
          failedPerSec,
        },
        errorRate: completedPerSec > 0 ? failedPerSec / completedPerSec : 0,
        timestamp: now,
      };

      // Update the active/latest entry in history so the line chart updates dynamically
      const nextHistory = state.history.map((t, idx) =>
        idx === state.history.length - 1 ? nextTick : t
      );

      return {
        completedTimestamps: filteredCompleted,
        failedTimestamps: filteredFailed,
        latestTick: nextTick,
        history: nextHistory,
      };
    }),

  clearHistory: () =>
    set({
      history: [],
      latestTick: null,
      completedTimestamps: [],
      failedTimestamps: [],
    }),
}));
