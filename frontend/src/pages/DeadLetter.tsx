import { useEffect, useState } from 'react';
import { RefreshCw, Skull, RotateCcw, Trash2, Eye, X, Copy } from 'lucide-react';
import { useQueueStore } from '../stores/queueStore';
import { useJobStore } from '../stores/jobStore';
import { useAuthStore } from '../stores/authStore';
import './Queues.css';

export default function DeadLetter() {
  const { queues, fetchQueues } = useQueueStore();
  const { dlqJobs, fetchDLQJobs, retryDLQJob, deleteDLQJob, bulkRetryDLQJobs, isLoading } = useJobStore();
  const { user } = useAuthStore();
  const [selectedQueue, setSelectedQueue] = useState<string>('');
  const [selectedJobs, setSelectedJobs] = useState<Set<string>>(new Set());
  const [inspectJob, setInspectJob] = useState<any | null>(null);
  const [copied, setCopied] = useState(false);

  const canManage = user && ['OWNER', 'ADMIN', 'DEVELOPER'].includes(user.role);

  useEffect(() => {
    fetchQueues();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (selectedQueue) {
      fetchDLQJobs(selectedQueue, { limit: 100 });
      setSelectedJobs(new Set());
    }
  }, [selectedQueue]); // eslint-disable-line react-hooks/exhaustive-deps

  const toggleSelect = (id: string) => {
    setSelectedJobs((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (selectedJobs.size === dlqJobs.length) {
      setSelectedJobs(new Set());
    } else {
      setSelectedJobs(new Set(dlqJobs.map((j) => j.id)));
    }
  };

  const handleBulkRetry = async () => {
    if (!selectedQueue || selectedJobs.size === 0) return;
    if (!window.confirm(`Retry ${selectedJobs.size} job(s)?`)) return;
    await bulkRetryDLQJobs(selectedQueue, Array.from(selectedJobs));
    setSelectedJobs(new Set());
  };

  const handleDelete = async (jobId: string) => {
    if (!selectedQueue || !window.confirm('Delete this DLQ job?')) return;
    await deleteDLQJob(selectedQueue, jobId);
    if (inspectJob?.id === jobId) setInspectJob(null);
  };

  const handleRetry = async (jobId: string) => {
    if (!selectedQueue) return;
    await retryDLQJob(selectedQueue, jobId);
    if (inspectJob?.id === jobId) setInspectJob(null);
  };

  const handleCopyPayload = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="page animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Dead Letter Queue</h2>
          <p className="page-subtitle">Manage failed jobs that exhausted their retry attempts</p>
        </div>
        <button
          className="btn btn-secondary"
          onClick={() => selectedQueue && fetchDLQJobs(selectedQueue, { limit: 100 })}
          disabled={!selectedQueue || isLoading}
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {/* Queue Selector */}
      <div className="card" style={{ padding: '16px 20px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <label className="input-label" style={{ margin: 0, whiteSpace: 'nowrap' }}>Select Queue</label>
          <select
            className="input-field"
            style={{ flex: 1, maxWidth: 360 }}
            value={selectedQueue}
            onChange={(e) => setSelectedQueue(e.target.value)}
          >
            <option value="">— Pick a queue —</option>
            {queues.map((q) => (
              <option key={q.id} value={q.id}>{q.name}</option>
            ))}
          </select>
        </div>
      </div>

      {!selectedQueue ? (
        <div className="empty-state">
          <Skull size={48} className="empty-icon" />
          <p>Select a queue to view DLQ jobs</p>
        </div>
      ) : isLoading && dlqJobs.length === 0 ? (
        <div className="loading-placeholder">
          <div className="loading-spinner" />
          <p>Loading DLQ jobs...</p>
        </div>
      ) : dlqJobs.length === 0 ? (
        <div className="empty-state">
          <Skull size={48} className="empty-icon" />
          <p>No dead letter jobs</p>
          <span>This queue has no jobs awaiting attention</span>
        </div>
      ) : (
        <>
          {/* Bulk Actions */}
          {canManage && selectedJobs.size > 0 && (
            <div className="bulk-actions">
              <span>{selectedJobs.size} selected</span>
              <button className="btn btn-primary" onClick={handleBulkRetry}>
                <RotateCcw size={15} /> Retry Selected
              </button>
            </div>
          )}

          <div className="table-container">
            <table className="custom-table">
              <thead>
                <tr>
                  {canManage && (
                    <th style={{ width: 40 }}>
                      <input
                        type="checkbox"
                        checked={selectedJobs.size === dlqJobs.length && dlqJobs.length > 0}
                        onChange={toggleSelectAll}
                      />
                    </th>
                  )}
                  <th>Job ID</th>
                  <th>Attempts Run</th>
                  <th>Last Error</th>
                  <th>Payload Preview</th>
                  <th>Moved to DLQ</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {dlqJobs.map((job) => (
                  <tr key={job.id} className="clickable-row" onClick={() => setInspectJob(job)}>
                    {canManage && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedJobs.has(job.id)}
                          onChange={() => toggleSelect(job.id)}
                        />
                      </td>
                    )}
                    <td><span className="mono-text">{job.jobId.slice(0, 14)}…</span></td>
                    <td>{job.totalAttempts}</td>
                    <td style={{ maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ color: 'var(--danger)', fontSize: '0.82rem' }}>{job.lastError || 'N/A'}</span>
                    </td>
                    <td>
                      <span className="dlq-payload-preview">
                        {JSON.stringify(job.payload).slice(0, 45)}
                        {JSON.stringify(job.payload).length > 45 ? '…' : ''}
                      </span>
                    </td>
                    <td>{new Date(job.movedAt).toLocaleString()}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="table-actions">
                        <button className="icon-btn" onClick={() => setInspectJob(job)} title="Inspect">
                          <Eye size={14} />
                        </button>
                        {canManage && (
                          <>
                            <button className="icon-btn icon-btn--success" onClick={() => handleRetry(job.id)} title="Retry">
                              <RotateCcw size={14} />
                            </button>
                            <button className="icon-btn icon-btn--danger" onClick={() => handleDelete(job.id)} title="Delete">
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {/* Inspect DLQ Job Modal */}
      {inspectJob && (
        <div className="modal-overlay" onClick={() => setInspectJob(null)}>
          <div className="modal-card" style={{ maxWidth: 600 }} onClick={(e) => e.stopPropagation()}>
            <div className="flex-row-between" style={{ marginBottom: 16 }}>
              <h3 className="modal-title" style={{ margin: 0 }}>Inspect DLQ Job</h3>
              <button className="drawer-close-btn" onClick={() => setInspectJob(null)}>
                <X size={18} />
              </button>
            </div>
            
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: '0.85rem' }}>
                <div>
                  <span style={{ color: 'var(--text-secondary)', display: 'block' }}>DLQ Entry ID</span>
                  <span className="mono-text">{inspectJob.id}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary)', display: 'block' }}>Original Job ID</span>
                  <span className="mono-text">{inspectJob.jobId}</span>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, fontSize: '0.85rem' }}>
                <div>
                  <span style={{ color: 'var(--text-secondary)', display: 'block' }}>Moved to DLQ</span>
                  <span>{new Date(inspectJob.movedAt).toLocaleString()}</span>
                </div>
                <div>
                  <span style={{ color: 'var(--text-secondary)', display: 'block' }}>Total Attempts</span>
                  <span>{inspectJob.totalAttempts}</span>
                </div>
              </div>

              {inspectJob.lastError && (
                <div>
                  <span style={{ color: 'var(--text-secondary)', display: 'block', marginBottom: 4, fontSize: '0.85rem' }}>Last Error Message</span>
                  <div className="stepper-error-box" style={{ marginTop: 0 }}>
                    {inspectJob.lastError}
                  </div>
                </div>
              )}

              <div>
                <div className="flex-row-between" style={{ marginBottom: 6 }}>
                  <span style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>Decrypted Payload</span>
                  <button
                    className="btn btn-secondary btn-sm"
                    style={{ padding: '2px 8px', fontSize: '0.72rem' }}
                    onClick={() => handleCopyPayload(JSON.stringify(inspectJob.payload, null, 2))}
                  >
                    <Copy size={11} /> {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <pre className="json-viewer" style={{ maxHeight: 220 }}>
                  {JSON.stringify(inspectJob.payload, null, 2)}
                </pre>
              </div>

              {canManage && (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                  <button className="btn btn-danger" onClick={() => handleDelete(inspectJob.id)}>
                    <Trash2 size={14} /> Delete
                  </button>
                  <button className="btn btn-primary" onClick={() => handleRetry(inspectJob.id)}>
                    <RotateCcw size={14} /> Retry
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
