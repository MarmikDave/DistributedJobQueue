import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Pause, Play, Trash2, PlusCircle, RefreshCw } from 'lucide-react';
import { useQueueStore } from '../stores/queueStore';
import { useJobStore } from '../stores/jobStore';
import type { JobStatus } from '../stores/jobStore';
import { useVirtualScroll } from '../hooks/useVirtualScroll';
import JobDetailDrawer from '../components/JobDetailDrawer';

import { useAuthStore } from '../stores/authStore';
import './Queues.css';

const STATUS_COLORS: Record<string, string> = {
  QUEUED: 'info',
  DELAYED: 'warning',
  RESERVED: 'info',
  PROCESSING: 'primary',
  COMPLETED: 'success',
  RETRY_SCHEDULED: 'warning',
  DEAD_LETTER: 'danger',
  CANCELLED: 'danger',
  EXPIRED: 'danger',
};

type TabType = 'jobs' | 'metrics' | 'settings';

export default function QueueDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { currentQueue, fetchQueueById, pauseQueue, resumeQueue, deleteQueue, currentMetrics, fetchQueueMetrics } = useQueueStore();
  const { jobs, fetchJobs, enqueueJob, cancelJob, isLoading } = useJobStore();
  const { user } = useAuthStore();
  const [activeTab, setActiveTab] = useState<TabType>('jobs');
  const [statusFilter, setStatusFilter] = useState<JobStatus | 'all'>('all');
  const [showEnqueue, setShowEnqueue] = useState(false);
  const [enqueuePayload, setEnqueuePayload] = useState('{\n  "key": "value"\n}');
  const [enqueueError, setEnqueueError] = useState<string | null>(null);

  // Enqueue Options States
  const [priority, setPriority] = useState<number>(5);
  const [delaySec, setDelaySec] = useState<string>('');
  const [scheduledAt, setScheduledAt] = useState<string>('');
  const [ttlSeconds, setTtlSeconds] = useState<string>('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [maxAttempts, setMaxAttempts] = useState<string>('');
  const [cron, setCron] = useState<string>('');
  const [timeoutSeconds, setTimeoutSeconds] = useState<string>('');

  // Selected Job ID for drawer
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);

  const canManage = user && ['OWNER', 'ADMIN', 'DEVELOPER'].includes(user.role);

  useEffect(() => {
    if (id) {
      fetchQueueById(id);
      fetchJobs(id, { limit: 150 });
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (id && activeTab === 'metrics') {
      fetchQueueMetrics(id);
      const interval = setInterval(() => {
        fetchQueueMetrics(id);
      }, 5000);
      return () => clearInterval(interval);
    }
  }, [id, activeTab]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleTogglePause = async () => {
    if (!id) return;
    if (currentQueue?.paused) await resumeQueue(id);
    else await pauseQueue(id);
  };

  const handleDelete = async () => {
    if (!id || !window.confirm('Delete this queue? This cannot be undone.')) return;
    await deleteQueue(id);
    navigate('/queues');
  };

  const handleEnqueue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id) return;
    setEnqueueError(null);
    try {
      const parsed = JSON.parse(enqueuePayload);
      const dto: any = { payload: parsed };

      if (priority !== 5) dto.priority = Number(priority);
      if (delaySec) dto.delayMs = Number(delaySec) * 1000;
      if (scheduledAt) dto.scheduledAt = new Date(scheduledAt).toISOString();
      if (ttlSeconds) dto.ttlSeconds = Number(ttlSeconds);
      if (idempotencyKey.trim()) dto.idempotencyKey = idempotencyKey.trim();
      if (maxAttempts) dto.maxAttempts = Number(maxAttempts);
      if (cron.trim()) dto.cron = cron.trim();
      if (timeoutSeconds) dto.timeoutSeconds = Number(timeoutSeconds);

      await enqueueJob(id, dto);
      setShowEnqueue(false);
      setEnqueuePayload('{\n  "key": "value"\n}');
      setPriority(5);
      setDelaySec('');
      setScheduledAt('');
      setTtlSeconds('');
      setIdempotencyKey('');
      setMaxAttempts('');
      setCron('');
      setTimeoutSeconds('');
    } catch (err: any) {
      setEnqueueError(err.message || 'Failed to enqueue job');
    }
  };

  const filteredJobs = statusFilter === 'all'
    ? jobs
    : jobs.filter((j) => j.status === statusFilter);

  // Virtual Scroll setup for jobs list (fixed container height 400px, item height 52px)
  const { handleScroll, visibleItems, topSpacerHeight, bottomSpacerHeight } = useVirtualScroll({
    items: filteredJobs,
    rowHeight: 52,
    containerHeight: 400,
    overscan: 5,
  });

  if (!currentQueue) {
    return (
      <div className="loading-placeholder">
        <div className="loading-spinner" />
        <p>Loading queue details...</p>
      </div>
    );
  }

  return (
    <div className="page animate-fade-in">
      {/* Header */}
      <div className="page-header">
        <div className="page-header-left">
          <button className="btn btn-secondary icon-only" onClick={() => navigate('/queues')}>
            <ArrowLeft size={18} />
          </button>
          <div>
            <h2 className="page-title">{currentQueue.name}</h2>
            <p className="page-subtitle mono-text">{currentQueue.id}</p>
          </div>
        </div>
        {canManage && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              className={`btn ${currentQueue.paused ? 'btn-primary' : 'btn-secondary'}`}
              onClick={handleTogglePause}
            >
              {currentQueue.paused ? <><Play size={15} /> Resume</> : <><Pause size={15} /> Pause</>}
            </button>
            <button className="btn btn-danger" onClick={handleDelete}>
              <Trash2 size={15} /> Delete
            </button>
          </div>
        )}
      </div>

      {/* Info Cards */}
      <div className="queue-info-grid">
        <div className="queue-info-card">
          <span className="queue-info-label">Status</span>
          <span className={`badge badge-${currentQueue.paused ? 'warning' : 'success'}`}>
            {currentQueue.paused ? 'Paused' : 'Active'}
          </span>
        </div>
        <div className="queue-info-card">
          <span className="queue-info-label">Concurrency</span>
          <span className="queue-info-value">{currentQueue.maxConcurrency}</span>
        </div>
        <div className="queue-info-card">
          <span className="queue-info-label">Max Retries</span>
          <span className="queue-info-value">{currentQueue.maxRetries}</span>
        </div>
        <div className="queue-info-card">
          <span className="queue-info-label">Backoff</span>
          <span className="queue-info-value mono-text">{currentQueue.backoffType}</span>
        </div>
        <div className="queue-info-card">
          <span className="queue-info-label">Rate Limit</span>
          <span className="queue-info-value">{currentQueue.rateLimitRpm ?? 'Unlimited'} RPM</span>
        </div>
        <div className="queue-info-card">
          <span className="queue-info-label">Max Depth</span>
          <span className="queue-info-value">{currentQueue.maxDepth ?? '∞'}</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="filter-tabs">
        {(['jobs', 'metrics', 'settings'] as TabType[]).map((tab) => (
          <button
            key={tab}
            className={`filter-tab ${activeTab === tab ? 'filter-tab--active' : ''}`}
            onClick={() => setActiveTab(tab)}
          >
            {tab.charAt(0).toUpperCase() + tab.slice(1)}
          </button>
        ))}
      </div>

      {/* Jobs Tab */}
      {activeTab === 'jobs' && (
        <div>
          <div className="flex-row-between" style={{ marginBottom: 14 }}>
            <div className="filter-tabs" style={{ border: 'none', padding: 0, gap: 6 }}>
              {(['all', 'QUEUED', 'PROCESSING', 'COMPLETED', 'DEAD_LETTER', 'CANCELLED'] as const).map((s) => (
                <button
                  key={s}
                  className={`filter-tab filter-tab--sm ${statusFilter === s ? 'filter-tab--active' : ''}`}
                  onClick={() => setStatusFilter(s as any)}
                >
                  {s === 'all' ? 'All' : s.replace('_', ' ')}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-secondary" onClick={() => id && fetchJobs(id, { limit: 150 })}>
                <RefreshCw size={15} />
              </button>
              {canManage && (
                <button className="btn btn-primary" onClick={() => setShowEnqueue(true)}>
                  <PlusCircle size={15} /> Enqueue Job
                </button>
              )}
            </div>
          </div>

          {filteredJobs.length === 0 ? (
            <div className="empty-state" style={{ padding: '40px 0' }}>
              <p>No jobs found</p>
              <span>Enqueue a job to get started</span>
            </div>
          ) : (
            <div className="table-container" style={{ maxHeight: 400, overflowY: 'auto' }} onScroll={handleScroll}>
              <table className="custom-table">
                <thead>
                  <tr style={{ position: 'sticky', top: 0, background: 'var(--bg-card)', zIndex: 2 }}>
                    <th>ID</th>
                    <th>Status</th>
                    <th>Priority</th>
                    <th>Attempts</th>
                    <th>Created</th>
                    {canManage && <th>Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {topSpacerHeight > 0 && <tr style={{ height: topSpacerHeight }}><td colSpan={6} style={{ padding: 0 }} /></tr>}
                  {visibleItems.map(({ item: job }) => (
                    <tr key={job.id} className="clickable-row" onClick={() => setSelectedJobId(job.id)}>
                      <td><span className="mono-text">{job.id.slice(0, 12)}…</span></td>
                      <td>
                        <span className={`badge badge-${STATUS_COLORS[job.status] || 'info'}`}>
                          {job.status.replace('_', ' ')}
                        </span>
                      </td>
                      <td>{job.priority}</td>
                      <td>{job.attemptCount}/{job.maxAttempts}</td>
                      <td>{new Date(job.createdAt).toLocaleString()}</td>
                      {canManage && (
                        <td onClick={(e) => e.stopPropagation()}>
                          {['QUEUED', 'DELAYED', 'PROCESSING'].includes(job.status) && (
                            <button
                              className="icon-btn icon-btn--danger"
                              onClick={() => cancelJob(job.id)}
                              title="Cancel"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {bottomSpacerHeight > 0 && <tr style={{ height: bottomSpacerHeight }}><td colSpan={6} style={{ padding: 0 }} /></tr>}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Metrics Tab */}
      {activeTab === 'metrics' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {!currentMetrics ? (
            <div className="loading-placeholder" style={{ padding: '32px 0' }}>
              <div className="loading-spinner" />
              <p>Fetching metrics...</p>
            </div>
          ) : (
            <div className="metrics-grid">
              <div className="metric-card">
                <span className="metric-label">Queue Depth</span>
                <span className="metric-value">
                  {typeof currentMetrics.depth === 'object'
                    ? (currentMetrics.depth as any).total
                    : currentMetrics.depth}
                </span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Throughput (Job/s)</span>
                <span className="metric-value">{currentMetrics.throughputRate.toFixed(2)}</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Error Rate (%)</span>
                <span className="metric-value">{(currentMetrics.errorRate * 100).toFixed(1)}%</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Active Workers</span>
                <span className="metric-value">{currentMetrics.activeWorkers}</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Processed Total</span>
                <span className="metric-value">{currentMetrics.processedCount}</span>
              </div>
              <div className="metric-card">
                <span className="metric-label">Failed Total</span>
                <span className="metric-value">{currentMetrics.failedCount}</span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Settings Tab */}
      {activeTab === 'settings' && (
        <div className="card">
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            Queue settings editing coming soon. Use the API to update queue configuration.
          </p>
        </div>
      )}

      {/* Enqueue Modal */}
      {showEnqueue && (
        <div className="modal-overlay" onClick={() => setShowEnqueue(false)}>
          <div className="modal-card" style={{ maxWidth: 540 }} onClick={(e) => e.stopPropagation()}>
            <h3 className="modal-title">Enqueue Job</h3>
            {enqueueError && <div className="auth-error">{enqueueError}</div>}
            <form onSubmit={handleEnqueue} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="input-group" style={{ marginBottom: 0 }}>
                <label className="input-label">JSON Payload</label>
                <textarea
                  className="input-field"
                  style={{ minHeight: 90, fontFamily: 'var(--font-mono)', fontSize: '0.85rem' }}
                  value={enqueuePayload}
                  onChange={(e) => setEnqueuePayload(e.target.value)}
                />
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Priority (1-10)</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    className="input-field"
                    value={priority}
                    onChange={(e) => setPriority(Number(e.target.value))}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Delay (Seconds)</label>
                  <input
                    type="number"
                    min="0"
                    placeholder="e.g. 5"
                    className="input-field"
                    value={delaySec}
                    onChange={(e) => setDelaySec(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Scheduled At</label>
                  <input
                    type="datetime-local"
                    className="input-field"
                    value={scheduledAt}
                    onChange={(e) => setScheduledAt(e.target.value)}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">TTL (Seconds)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 3600"
                    className="input-field"
                    value={ttlSeconds}
                    onChange={(e) => setTtlSeconds(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Max Attempts</label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    placeholder="e.g. 3"
                    className="input-field"
                    value={maxAttempts}
                    onChange={(e) => setMaxAttempts(e.target.value)}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Timeout (Seconds)</label>
                  <input
                    type="number"
                    min="1"
                    placeholder="e.g. 60"
                    className="input-field"
                    value={timeoutSeconds}
                    onChange={(e) => setTimeoutSeconds(e.target.value)}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Idempotency Key</label>
                  <input
                    type="text"
                    placeholder="Optional unique key"
                    className="input-field"
                    value={idempotencyKey}
                    onChange={(e) => setIdempotencyKey(e.target.value)}
                  />
                </div>
                <div className="input-group" style={{ marginBottom: 0 }}>
                  <label className="input-label">Cron Schedule</label>
                  <input
                    type="text"
                    placeholder="e.g. */5 * * * *"
                    className="input-field"
                    value={cron}
                    onChange={(e) => setCron(e.target.value)}
                  />
                </div>
              </div>

              <div className="modal-actions" style={{ marginTop: 8 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setShowEnqueue(false)}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={isLoading}>
                  {isLoading ? <span className="auth-spinner" /> : 'Enqueue'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Side Drawer details */}
      <JobDetailDrawer jobId={selectedJobId} onClose={() => setSelectedJobId(null)} />
    </div>
  );
}
