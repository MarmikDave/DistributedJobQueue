import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Pause, Play, Trash2, RefreshCw, Layers } from 'lucide-react';
import { useQueueStore } from '../stores/queueStore';
import type { QueueInfo } from '../stores/queueStore';

import { useAuthStore } from '../stores/authStore';
import './Queues.css';

function CreateQueueModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const { createQueue, isLoading, error } = useQueueStore();
  const [form, setForm] = useState({
    name: '',
    maxConcurrency: 5,
    defaultPriority: 5,
    maxRetries: 3,
    backoffType: 'exponential' as const,
    backoffBaseMs: 1000,
    backoffMaxMs: 60000,
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value, type } = e.target;
    setForm((f) => ({
      ...f,
      [name]: type === 'number' ? parseInt(value, 10) : value,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createQueue({
        name: form.name,
        maxConcurrency: form.maxConcurrency,
        defaultPriority: form.defaultPriority,
        maxRetries: form.maxRetries,
        backoffType: form.backoffType,
        backoffBaseMs: form.backoffBaseMs,
        backoffMaxMs: form.backoffMaxMs,
        rateLimitRpm: null,
        maxDepth: null,
      });
      onCreated();
      onClose();
    } catch {}
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">Create Queue</h3>
        {error && <div className="auth-error">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="input-group">
            <label className="input-label">Name</label>
            <input name="name" className="input-field" value={form.name} onChange={handleChange} required placeholder="email-notifications" />
          </div>
          <div className="modal-row">
            <div className="input-group">
              <label className="input-label">Max Concurrency</label>
              <input name="maxConcurrency" type="number" min={1} max={100} className="input-field" value={form.maxConcurrency} onChange={handleChange} />
            </div>
            <div className="input-group">
              <label className="input-label">Max Retries</label>
              <input name="maxRetries" type="number" min={0} max={10} className="input-field" value={form.maxRetries} onChange={handleChange} />
            </div>
          </div>
          <div className="input-group">
            <label className="input-label">Backoff Strategy</label>
            <select name="backoffType" className="input-field" value={form.backoffType} onChange={handleChange}>
              <option value="fixed">Fixed</option>
              <option value="linear">Linear</option>
              <option value="exponential">Exponential</option>
            </select>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={isLoading}>
              {isLoading ? <span className="auth-spinner" /> : 'Create Queue'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function QueuesList() {
  const { queues, fetchQueues, pauseQueue, resumeQueue, deleteQueue, isLoading } = useQueueStore();
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [filter, setFilter] = useState<'all' | 'active' | 'paused'>('all');

  const canManage = user && ['OWNER', 'ADMIN', 'DEVELOPER'].includes(user.role);

  useEffect(() => {
    fetchQueues();
  }, []);

  const filtered = queues.filter((q) => {
    if (filter === 'active') return !q.paused;
    if (filter === 'paused') return q.paused;
    return true;
  });

  const handleTogglePause = async (q: QueueInfo, e: React.MouseEvent) => {
    e.stopPropagation();
    if (q.paused) await resumeQueue(q.id);
    else await pauseQueue(q.id);
  };

  const handleDelete = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!window.confirm('Delete this queue? This cannot be undone.')) return;
    await deleteQueue(id);
  };

  return (
    <div className="page animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Queues</h2>
          <p className="page-subtitle">{queues.length} total · {queues.filter(q => !q.paused).length} active</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-secondary" onClick={() => fetchQueues()} title="Refresh">
            <RefreshCw size={16} />
          </button>
          {canManage && (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              <Plus size={16} /> New Queue
            </button>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="filter-tabs">
        {(['all', 'active', 'paused'] as const).map((f) => (
          <button
            key={f}
            className={`filter-tab ${filter === f ? 'filter-tab--active' : ''}`}
            onClick={() => setFilter(f)}
          >
            {f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      {isLoading && queues.length === 0 ? (
        <div className="loading-placeholder">
          <div className="loading-spinner" />
          <p>Loading queues...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <Layers size={48} className="empty-icon" />
          <p>No queues found</p>
          <span>Create your first queue to get started</span>
        </div>
      ) : (
        <div className="table-container">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Concurrency</th>
                <th>Backoff</th>
                <th>Max Retries</th>
                <th>Created</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((q) => (
                <tr
                  key={q.id}
                  className="clickable-row"
                  onClick={() => navigate(`/queues/${q.id}`)}
                >
                  <td>
                    <span className="queue-name">{q.name}</span>
                    <span className="queue-id">{q.id.slice(0, 8)}…</span>
                  </td>
                  <td>
                    <span className={`badge badge-${q.paused ? 'warning' : 'success'}`}>
                      {q.paused ? 'Paused' : 'Active'}
                    </span>
                  </td>
                  <td>{q.maxConcurrency}</td>
                  <td><span className="mono-text">{q.backoffType}</span></td>
                  <td>{q.maxRetries}</td>
                  <td>{new Date(q.createdAt).toLocaleDateString()}</td>
                  {canManage && (
                    <td>
                      <div className="table-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          className={`icon-btn ${q.paused ? 'icon-btn--success' : 'icon-btn--warning'}`}
                          onClick={(e) => handleTogglePause(q, e)}
                          title={q.paused ? 'Resume' : 'Pause'}
                        >
                          {q.paused ? <Play size={15} /> : <Pause size={15} />}
                        </button>
                        <button
                          className="icon-btn icon-btn--danger"
                          onClick={(e) => handleDelete(q.id, e)}
                          title="Delete"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {showCreate && (
        <CreateQueueModal
          onClose={() => setShowCreate(false)}
          onCreated={() => fetchQueues()}
        />
      )}
    </div>
  );
}
