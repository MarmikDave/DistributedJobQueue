import { useEffect } from 'react';
import { RefreshCw, Users, Cpu, Clock } from 'lucide-react';
import { useWorkerStore } from '../stores/workerStore';
import type { WorkerInfo } from '../stores/workerStore';
import { useAuthStore } from '../stores/authStore';
import './Queues.css';
import './Workers.css';

const STATUS_COLOR: Record<string, string> = {
  ACTIVE: 'success',
  STALE: 'warning',
  PAUSED: 'info',
  OFFLINE: 'danger',
};

function WorkerCard({ worker, onPause, canManage }: {
  worker: WorkerInfo;
  onPause: (id: string) => void;
  canManage: boolean;
}) {
  const utilizationPct = worker.maxConcurrency > 0
    ? Math.round((worker.activeJobsCount / worker.maxConcurrency) * 100)
    : 0;

  const timeSinceHeartbeat = worker.lastHeartbeat
    ? Math.round((Date.now() - new Date(worker.lastHeartbeat).getTime()) / 1000)
    : null;

  return (
    <div className="worker-card">
      <div className="worker-card-header">
        <div className={`worker-status-dot worker-status-dot--${worker.status.toLowerCase()}`} />
        <div className="worker-card-title">
          <span className="worker-hostname">{worker.hostname}</span>
          <span className="worker-id mono-text">{worker.id.slice(0, 10)}…</span>
        </div>
        <span className={`badge badge-${STATUS_COLOR[worker.status] || 'info'}`}>
          {worker.status}
        </span>
      </div>

      {/* Utilization bar */}
      <div className="worker-util">
        <div className="worker-util-header">
          <span><Cpu size={12} /> {worker.activeJobsCount}/{worker.maxConcurrency} jobs</span>
          <span>{utilizationPct}%</span>
        </div>
        <div className="worker-util-bar">
          <div
            className={`worker-util-fill ${utilizationPct > 80 ? 'worker-util-fill--danger' : utilizationPct > 50 ? 'worker-util-fill--warning' : ''}`}
            style={{ width: `${utilizationPct}%` }}
          />
        </div>
      </div>

      <div className="worker-meta">
        <div className="worker-meta-item">
          <span className="worker-meta-label">Queues</span>
          <span className="worker-meta-value">
            {worker.queueNames.slice(0, 3).join(', ')}
            {worker.queueNames.length > 3 ? ` +${worker.queueNames.length - 3}` : ''}
          </span>
        </div>
        <div className="worker-meta-item">
          <span className="worker-meta-label"><Clock size={11} /> Last heartbeat</span>
          <span className="worker-meta-value">
            {timeSinceHeartbeat != null ? `${timeSinceHeartbeat}s ago` : 'Unknown'}
          </span>
        </div>
        {worker.version && (
          <div className="worker-meta-item">
            <span className="worker-meta-label">Version</span>
            <span className="worker-meta-value mono-text">{worker.version}</span>
          </div>
        )}
      </div>

      {canManage && worker.status === 'ACTIVE' && (
        <button
          className="btn btn-secondary worker-pause-btn"
          onClick={() => onPause(worker.id)}
        >
          Pause Worker
        </button>
      )}
    </div>
  );
}

export default function WorkersList() {
  const { workers, fetchWorkers, pauseWorker, isLoading } = useWorkerStore();
  const { user } = useAuthStore();
  const canManage = user && ['OWNER', 'ADMIN'].includes(user.role);

  useEffect(() => {
    fetchWorkers();
  }, []);

  const byStatus: Record<string, WorkerInfo[]> = {
    ACTIVE: workers.filter((w) => w.status === 'ACTIVE'),
    STALE: workers.filter((w) => w.status === 'STALE'),
    PAUSED: workers.filter((w) => w.status === 'PAUSED'),
    OFFLINE: workers.filter((w) => w.status === 'OFFLINE'),
  };

  return (
    <div className="page animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Workers</h2>
          <p className="page-subtitle">
            {byStatus.ACTIVE.length} active · {byStatus.STALE.length} stale · {byStatus.PAUSED.length} paused
          </p>
        </div>
        <button className="btn btn-secondary" onClick={fetchWorkers} disabled={isLoading}>
          <RefreshCw size={16} />
        </button>
      </div>

      {isLoading && workers.length === 0 ? (
        <div className="loading-placeholder">
          <div className="loading-spinner" />
          <p>Loading workers...</p>
        </div>
      ) : workers.length === 0 ? (
        <div className="empty-state">
          <Users size={48} className="empty-icon" />
          <p>No workers registered</p>
          <span>Workers register themselves via the Workers API</span>
        </div>
      ) : (
        <div>
          {Object.entries(byStatus).filter(([, list]) => list.length > 0).map(([status, list]) => (
            <div key={status} style={{ marginBottom: 28 }}>
              <h3 className="workers-section-title">
                <span className={`worker-status-dot worker-status-dot--${status.toLowerCase()}`} />
                {status}
                <span className="workers-section-count">{list.length}</span>
              </h3>
              <div className="workers-grid">
                {list.map((w) => (
                  <WorkerCard
                    key={w.id}
                    worker={w}
                    onPause={pauseWorker}
                    canManage={!!canManage}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
