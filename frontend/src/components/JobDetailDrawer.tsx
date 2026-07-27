import { useEffect, useState } from 'react';
import { X, Clock, AlertTriangle, CheckCircle, Copy } from 'lucide-react';
import { useJobStore } from '../stores/jobStore';
import type { JobInfo } from '../stores/jobStore';

interface JobDetailDrawerProps {
  jobId: string | null;
  onClose: () => void;
}

export default function JobDetailDrawer({ jobId, onClose }: JobDetailDrawerProps) {
  const { fetchJobById, isLoading } = useJobStore();
  const [job, setJob] = useState<JobInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'payload' | 'result' | 'id' | null>(null);

  useEffect(() => {
    if (jobId) {
      setError(null);
      setJob(null);
      fetchJobById(jobId)
        .then((data) => setJob(data))
        .catch((err) => setError(err.response?.data?.message || err.message || 'Failed to load job details'));
    }
  }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!jobId) return null;

  const handleCopy = (text: string, field: 'payload' | 'result' | 'id') => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const getStatusBadgeClass = (status: string) => {
    switch (status) {
      case 'COMPLETED': return 'badge-success';
      case 'PROCESSING': return 'badge-primary';
      case 'DELAYED': return 'badge-warning';
      case 'RETRY_SCHEDULED': return 'badge-warning';
      case 'DEAD_LETTER': return 'badge-danger';
      case 'CANCELLED': return 'badge-danger';
      case 'EXPIRED': return 'badge-danger';
      default: return 'badge-info';
    }
  };

  return (
    <div className={`drawer-overlay ${jobId ? 'drawer-overlay--open' : ''}`} onClick={onClose}>
      <div className="drawer-container" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="drawer-header">
          <div>
            <span className="drawer-subtitle">Job Detail View</span>
            <h3 className="drawer-title mono-text" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {jobId.slice(0, 18)}...
              <button
                className="icon-btn"
                style={{ padding: 4 }}
                onClick={() => handleCopy(jobId, 'id')}
                title="Copy full Job ID"
              >
                <Copy size={13} />
              </button>
              {copiedField === 'id' && <span className="copy-confirm">Copied!</span>}
            </h3>
          </div>
          <button className="drawer-close-btn" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        {/* Content */}
        <div className="drawer-content">
          {isLoading && !job ? (
            <div className="drawer-loading">
              <div className="loading-spinner" />
              <p>Fetching job information...</p>
            </div>
          ) : error ? (
            <div className="drawer-error">
              <AlertTriangle size={24} />
              <p>{error}</p>
            </div>
          ) : job ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Metadata Cards */}
              <div className="drawer-section">
                <h4 className="drawer-section-title">Overview</h4>
                <div className="drawer-meta-grid">
                  <div className="drawer-meta-card">
                    <span className="drawer-meta-label">Status</span>
                    <span className={`badge ${getStatusBadgeClass(job.status)}`}>
                      {job.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="drawer-meta-card">
                    <span className="drawer-meta-label">Priority</span>
                    <span className="drawer-meta-value">{job.priority}</span>
                  </div>
                  <div className="drawer-meta-card">
                    <span className="drawer-meta-label">Max Attempts</span>
                    <span className="drawer-meta-value">{job.maxAttempts}</span>
                  </div>
                  <div className="drawer-meta-card">
                    <span className="drawer-meta-label">Attempts Run</span>
                    <span className="drawer-meta-value">{job.attempts?.length || 0}</span>
                  </div>
                </div>
              </div>

              {/* Timing */}
              <div className="drawer-section">
                <h4 className="drawer-section-title">Timeline</h4>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: '0.85rem' }}>
                  <div className="flex-row-between">
                    <span style={{ color: 'var(--text-secondary)' }}>Created At</span>
                    <span>{new Date(job.createdAt).toLocaleString()}</span>
                  </div>
                  {job.startedAt && (
                    <div className="flex-row-between">
                      <span style={{ color: 'var(--text-secondary)' }}>Started At</span>
                      <span>{new Date(job.startedAt).toLocaleString()}</span>
                    </div>
                  )}
                  {job.completedAt && (
                    <div className="flex-row-between">
                      <span style={{ color: 'var(--text-secondary)' }}>Finished At</span>
                      <span>{new Date(job.completedAt).toLocaleString()}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Stepper Timeline of Attempts */}
              <div className="drawer-section">
                <h4 className="drawer-section-title">Execution Attempts</h4>
                {!job.attempts || job.attempts.length === 0 ? (
                  <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', fontStyle: 'italic' }}>
                    No attempts registered yet.
                  </p>
                ) : (
                  <div className="attempts-stepper">
                    {job.attempts.map((attempt: any, idx) => (
                      <div className="stepper-step" key={idx}>
                        <div className="stepper-line" />
                        <div className={`stepper-node ${attempt.status === 'COMPLETED' ? 'stepper-node--success' : 'stepper-node--danger'}`}>
                          {attempt.status === 'COMPLETED' ? <CheckCircle size={14} /> : <AlertTriangle size={14} />}
                        </div>
                        <div className="stepper-content">
                          <div className="flex-row-between">
                            <span className="stepper-attempt-title">Attempt #{attempt.attemptNum}</span>
                            <span className={`badge ${getStatusBadgeClass(attempt.status)}`} style={{ fontSize: '0.75rem', padding: '2px 6px' }}>
                              {attempt.status}
                            </span>
                          </div>
                          <div className="stepper-attempt-details">
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 4 }}>
                              <Clock size={12} />
                              <span>
                                {new Date(attempt.startedAt).toLocaleTimeString()}
                                {attempt.durationMs !== null && ` (${attempt.durationMs}ms)`}
                              </span>
                            </div>
                            {attempt.errorMessage && (
                              <div className="stepper-error-box">
                                {attempt.errorMessage}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Payload */}
              <div className="drawer-section">
                <div className="flex-row-between" style={{ marginBottom: 6 }}>
                  <h4 className="drawer-section-title" style={{ margin: 0 }}>Payload</h4>
                  <button
                    className="btn btn-secondary btn-sm"
                    onClick={() => handleCopy(JSON.stringify(job.payload, null, 2), 'payload')}
                  >
                    <Copy size={12} /> Copy
                  </button>
                </div>
                <pre className="json-viewer">
                  {JSON.stringify(job.payload, null, 2)}
                </pre>
              </div>

              {/* Result */}
              {job.result && (
                <div className="drawer-section">
                  <div className="flex-row-between" style={{ marginBottom: 6 }}>
                    <h4 className="drawer-section-title" style={{ margin: 0 }}>Result</h4>
                    <button
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy(JSON.stringify(job.result, null, 2), 'result')}
                    >
                      <Copy size={12} /> Copy
                    </button>
                  </div>
                  <pre className="json-viewer" style={{ borderColor: 'var(--success-border)', background: 'var(--success-bg-subtle)' }}>
                    {JSON.stringify(job.result, null, 2)}
                  </pre>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
