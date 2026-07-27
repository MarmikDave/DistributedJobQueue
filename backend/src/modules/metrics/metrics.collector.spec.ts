import { MetricsCollector } from './metrics.collector';
import {
  JobEnqueuedEvent,
  JobStartedEvent,
  JobCompletedEvent,
  JobFailedEvent,
  JobMovedToDLQEvent,
  JobRequeuedFromDLQEvent,
  DLQJobDeletedEvent,
} from '../jobs/events/job-events';
import {
  WorkerHeartbeatEvent,
  WorkerStaleEvent,
} from '../workers/events/worker-events';
import { Counter, Gauge, Histogram } from 'prom-client';

function makeMocks() {
  const queueDepth = {
    inc: jest.fn(),
    dec: jest.fn(),
    set: jest.fn(),
  } as unknown as Gauge<string>;
  const jobsProcessed = { inc: jest.fn() } as unknown as Counter<string>;
  const processingDuration = {
    observe: jest.fn(),
  } as unknown as Histogram<string>;
  const workerActiveJobs = { set: jest.fn() } as unknown as Gauge<string>;
  const dlqDepth = {
    inc: jest.fn(),
    dec: jest.fn(),
    set: jest.fn(),
  } as unknown as Gauge<string>;
  const streamLength = { set: jest.fn() } as unknown as Gauge<string>;
  const endToEndLatency = {
    observe: jest.fn(),
  } as unknown as Histogram<string>;
  return {
    queueDepth,
    jobsProcessed,
    processingDuration,
    workerActiveJobs,
    dlqDepth,
    streamLength,
    endToEndLatency,
  };
}

describe('MetricsCollector', () => {
  let collector: MetricsCollector;
  let mocks: ReturnType<typeof makeMocks>;

  beforeEach(() => {
    mocks = makeMocks();
    collector = new MetricsCollector(
      mocks.queueDepth,
      mocks.jobsProcessed,
      mocks.processingDuration,
      mocks.workerActiveJobs,
      mocks.dlqDepth,
      mocks.streamLength,
      mocks.endToEndLatency,
    );
  });

  describe('JobEnqueuedEvent', () => {
    it('should increment queue depth for QUEUED status using queueName', () => {
      const event = new JobEnqueuedEvent(
        't1',
        'j1',
        'q1',
        'my-queue',
        5,
        'QUEUED',
        'normal',
      );
      collector.handle(event);
      expect(mocks.queueDepth.inc).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
        tier: 'normal',
      });
    });

    it('should NOT increment queue depth for DELAYED status', () => {
      const event = new JobEnqueuedEvent(
        't1',
        'j1',
        'q1',
        'my-queue',
        5,
        'DELAYED',
        'normal',
      );
      collector.handle(event);
      expect(mocks.queueDepth.inc).not.toHaveBeenCalled();
    });
  });

  describe('JobStartedEvent', () => {
    it('should decrement queue depth and set worker active jobs', () => {
      const event = new JobStartedEvent(
        't1',
        'j1',
        'my-queue',
        'high',
        'w1',
        3,
      );
      collector.handle(event);
      expect(mocks.queueDepth.dec).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
        tier: 'high',
      });
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'my-queue' },
        3,
      );
    });
  });

  describe('JobCompletedEvent', () => {
    it('should increment completed counter, observe duration, update worker jobs, and observe end-to-end latency', () => {
      const enqueuedAt = Date.now() - 5000; // 5 seconds ago
      const event = new JobCompletedEvent(
        't1',
        'j1',
        'my-queue',
        250,
        'w1',
        2,
        enqueuedAt,
      );
      collector.handle(event);
      expect(mocks.jobsProcessed.inc).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
        status: 'completed',
      });
      expect(mocks.processingDuration.observe).toHaveBeenCalledWith(
        { tenant: 't1', queue: 'my-queue' },
        250,
      );
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'my-queue' },
        2,
      );
      expect(mocks.endToEndLatency.observe).toHaveBeenCalledWith(
        { tenant: 't1', queue: 'my-queue' },
        expect.any(Number),
      );
    });
  });

  describe('JobFailedEvent', () => {
    it('should increment failed counter and update worker active jobs', () => {
      const event = new JobFailedEvent(
        't1',
        'j1',
        'my-queue',
        'w1',
        1,
        'timeout',
      );
      collector.handle(event);
      expect(mocks.jobsProcessed.inc).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
        status: 'failed',
      });
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'my-queue' },
        1,
      );
    });
  });

  describe('JobMovedToDLQEvent', () => {
    it('should increment DLQ depth', () => {
      const event = new JobMovedToDLQEvent('t1', 'j1', 'my-queue');
      collector.handle(event);
      expect(mocks.dlqDepth.inc).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
      });
    });
  });

  describe('JobRequeuedFromDLQEvent', () => {
    it('should decrement DLQ depth', () => {
      const event = new JobRequeuedFromDLQEvent(
        't1',
        'j1',
        'my-queue',
        'operator',
      );
      collector.handle(event);
      expect(mocks.dlqDepth.dec).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
      });
    });
  });

  describe('DLQJobDeletedEvent', () => {
    it('should decrement DLQ depth', () => {
      const event = new DLQJobDeletedEvent('t1', 'j1', 'my-queue');
      collector.handle(event);
      expect(mocks.dlqDepth.dec).toHaveBeenCalledWith({
        tenant: 't1',
        queue: 'my-queue',
      });
    });
  });

  describe('WorkerHeartbeatEvent', () => {
    it('should set worker active jobs for each queue the worker serves', () => {
      const event = new WorkerHeartbeatEvent('t1', 'w1', ['q-a', 'q-b'], 4);
      collector.handle(event);
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledTimes(2);
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'q-a' },
        4,
      );
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'q-b' },
        4,
      );
    });

    it('should handle empty queueNames gracefully', () => {
      const event = new WorkerHeartbeatEvent('t1', 'w1', [], 0);
      collector.handle(event);
      expect(mocks.workerActiveJobs.set).not.toHaveBeenCalled();
    });
  });

  describe('WorkerStaleEvent', () => {
    it('should zero out active jobs for each queue the stale worker served', () => {
      const event = new WorkerStaleEvent('t1', 'w1', ['q-a'], 2);
      collector.handle(event);
      expect(mocks.workerActiveJobs.set).toHaveBeenCalledWith(
        { tenant: 't1', worker_id: 'w1', queue: 'q-a' },
        0,
      );
    });
  });

  describe('unknown event', () => {
    it('should do nothing for unrecognised events', () => {
      collector.handle({ constructor: { name: 'SomeUnknownEvent' } });
      expect(mocks.queueDepth.inc).not.toHaveBeenCalled();
      expect(mocks.jobsProcessed.inc).not.toHaveBeenCalled();
    });
  });
});
