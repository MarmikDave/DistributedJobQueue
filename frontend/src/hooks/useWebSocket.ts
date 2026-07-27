import { useEffect, useRef, useCallback } from 'react';
import { io, Socket } from 'socket.io-client';
import { useAuthStore } from '../stores/authStore';
import { useQueueStore } from '../stores/queueStore';
import { useJobStore } from '../stores/jobStore';
import { useWorkerStore } from '../stores/workerStore';
import { useMetricsStore } from '../stores/metricsStore';
import { apiClient } from '../api/client';

const BACKEND_URL = import.meta.env.VITE_API_URL || '';


export function useWebSocket() {
  const { accessToken, isAuthenticated } = useAuthStore();
  const { addOrUpdateQueue, setQueuePausedState } = useQueueStore();
  const { updateLocalJob } = useJobStore();
  const { addOrUpdateWorker } = useWorkerStore();
  const { addTick, updateQueueDepth, recordJobEvent } = useMetricsStore();

  const socketRef = useRef<Socket | null>(null);
  const joinedRef = useRef(false);

  const fetchMissedEvents = useCallback(async (since: number) => {
    try {
      const response = await apiClient.get('/api/v1/dashboard/events', {
        params: { since },
      });
      const rawEvents: any[] = response.data || [];
      const events = rawEvents.map((e) => ({
        event: e.event,
        data: e.payload !== undefined ? e.payload : e.data,
        timestamp: e.timestamp,
      }));
      // Replay events in chronological order
      events.sort((a, b) => a.timestamp - b.timestamp);
      events.forEach(({ event, data }) => {
        handleEvent(event, data);
      });
    } catch (err) {
      console.warn('[WebSocket] Failed to fetch missed events', err);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Central event dispatcher — processes all real-time socket events
  function handleEvent(event: string, data: any) {
    switch (event) {
      case 'job.enqueued':
      case 'job.started':
      case 'job.completed':
      case 'job.failed':
      case 'job.dlq':
      case 'job.deleted':
        if (data?.jobId || data?.id) {
          updateLocalJob(data.jobId || data.id, {
            status: mapEventToStatus(event),
            ...(data.workerId ? { workerId: data.workerId } : {}),
            ...(data.completedAt ? { completedAt: data.completedAt } : {}),
          });
        }
        if (event === 'job.completed') {
          recordJobEvent('completed');
        } else if (event === 'job.failed') {
          recordJobEvent('failed');
        }
        break;

      case 'queue.created':
        if (data?.queue) addOrUpdateQueue(data.queue);
        break;

      case 'queue.paused':
        if (data?.queueId) setQueuePausedState(data.queueId, true);
        break;

      case 'queue.resumed':
        if (data?.queueId) setQueuePausedState(data.queueId, false);
        break;

      case 'worker.heartbeat':
      case 'worker.stale':
        if (data?.worker || data?.workerId) {
          addOrUpdateWorker({
            id: data.workerId || data.worker?.id,
            tenantId: data.tenantId || '',
            hostname: data.worker?.hostname || '',
            queueNames: data.worker?.queueNames || [],
            maxConcurrency: data.worker?.maxConcurrency || 0,
            activeJobsCount: data.activeJobs ?? data.worker?.activeJobsCount ?? 0,
            status: event === 'worker.stale' ? 'STALE' : 'ACTIVE',
            version: data.worker?.version || '',
            lastHeartbeat: new Date().toISOString(),
            createdAt: data.worker?.createdAt || '',
            updatedAt: new Date().toISOString(),
          });
        }
        break;

      case 'metrics.tick':
        addTick(data);
        break;

      case 'queue.depthUpdate':
        // Real-time depth update — patch the queue depth in the metrics store
        if (data?.queueId !== undefined && data?.depth !== undefined) {
          updateQueueDepth(data.queueId, data.depth);
        }
        break;

      default:
        break;
    }
  }

  function mapEventToStatus(event: string): any {
    const map: Record<string, string> = {
      'job.enqueued': 'QUEUED',
      'job.started': 'PROCESSING',
      'job.completed': 'COMPLETED',
      'job.failed': 'RETRY_SCHEDULED',
      'job.dlq': 'DEAD_LETTER',
      'job.deleted': 'CANCELLED',
    };
    return map[event] || 'QUEUED';
  }

  useEffect(() => {
    if (!isAuthenticated || !accessToken) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        joinedRef.current = false;
      }
      return;
    }

    // Reuse existing socket if connected
    if (socketRef.current?.connected) return;

    const socket = io(BACKEND_URL, {
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 2000,
      reconnectionDelayMax: 10000,
      transports: ['websocket', 'polling'],
      auth: {
        token: accessToken,
      },
    });

    socketRef.current = socket;

    socket.on('connect', () => {
      console.log('[WebSocket] Connected:', socket.id);
      joinedRef.current = true;
    });

    socket.on('joined', ({ tenantId }: { tenantId: string }) => {
      console.log('[WebSocket] Joined room for tenant:', tenantId);
      joinedRef.current = true;
    });

    socket.on('reconnect', async () => {
      console.log('[WebSocket] Reconnected — fetching missed events');
      // Give the server a moment to accept the connection before fetching
      await new Promise((r) => setTimeout(r, 500));
      const since = Date.now() - 60_000; // last 60 seconds
      await fetchMissedEvents(since);
    });

    socket.on('error', (err: any) => {
      console.error('[WebSocket] Error:', err);
    });

    socket.on('disconnect', (reason) => {
      console.log('[WebSocket] Disconnected:', reason);
      joinedRef.current = false;
    });

    // Register all domain event listeners
    const events = [
      'job.enqueued', 'job.started', 'job.completed', 'job.failed',
      'job.dlq', 'job.deleted', 'queue.created', 'queue.paused',
      'queue.resumed', 'worker.heartbeat', 'worker.stale', 'metrics.tick',
      'queue.depthUpdate',
    ];

    events.forEach((event) => {
      socket.on(event, (data: any) => handleEvent(event, data));
    });

    return () => {
      events.forEach((event) => socket.off(event));
      socket.off('connect');
      socket.off('joined');
      socket.off('reconnect');
      socket.off('error');
      socket.off('disconnect');
      socket.disconnect();
      socketRef.current = null;
      joinedRef.current = false;
    };
  }, [isAuthenticated, accessToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const pauseQueue = useCallback((queueId: string) => {
    socketRef.current?.emit('pause_queue', { queueId });
  }, []);

  const resumeQueue = useCallback((queueId: string) => {
    socketRef.current?.emit('resume_queue', { queueId });
  }, []);

  return {
    isConnected: socketRef.current?.connected ?? false,
    pauseQueue,
    resumeQueue,
  };
}
