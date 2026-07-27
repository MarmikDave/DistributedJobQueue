import { useState, useEffect } from 'react';
import { ScrollText, Download, RefreshCw, Search } from 'lucide-react';
import { apiClient } from '../api/client';
import './Queues.css';

interface AuditLogEntry {
  id: string;
  actorEmail: string;
  action: string;
  resourceType: string;
  resourceId: string;
  ipAddress: string | null;
  createdAt: string;
  beforeState?: any;
  afterState?: any;
}

const ACTION_COLOR: Record<string, string> = {
  CREATE: 'success',
  UPDATE: 'info',
  DELETE: 'danger',
  PAUSE: 'warning',
  RESUME: 'success',
  LOGIN: 'info',
  LOGOUT: 'info',
  RETRY: 'warning',
};

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [resourceFilter, setResourceFilter] = useState('all');

  const fetchLogs = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const response = await apiClient.get('/api/v1/audit-logs');
      const logsData = Array.isArray(response.data) ? response.data : (response.data?.data || []);
      setLogs(logsData);
    } catch (err: any) {
      if (err.response?.status === 404) {
        setError('Audit logs API endpoint is not yet available.');
      } else {
        setError(err.response?.data?.message || err.message || 'Failed to load audit logs');
      }
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchLogs();
  }, []);

  const filtered = logs.filter((log) => {
    const actorEmail = log.actorEmail || '';
    const action = log.action || '';
    const resourceType = log.resourceType || '';
    const resourceId = log.resourceId || '';

    const matchSearch =
      !search ||
      actorEmail.toLowerCase().includes(search.toLowerCase()) ||
      action.toLowerCase().includes(search.toLowerCase()) ||
      resourceType.toLowerCase().includes(search.toLowerCase()) ||
      resourceId.toLowerCase().includes(search.toLowerCase());

    const matchResource =
      resourceFilter === 'all' ||
      resourceType.toLowerCase() === resourceFilter.toLowerCase();

    return matchSearch && matchResource;
  });

  const resourceTypes = Array.from(new Set(logs.map((l) => l.resourceType).filter(Boolean)));

  const exportCSV = () => {
    const header = ['Time', 'Actor', 'Action', 'Resource Type', 'Resource ID', 'IP'];
    const rows = filtered.map((l) => [
      new Date(l.createdAt).toISOString(),
      l.actorEmail,
      l.action,
      l.resourceType,
      l.resourceId,
      l.ipAddress || '',
    ]);
    const csv = [header, ...rows].map((r) => r.map((v) => `"${v}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `audit-logs-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="page animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Audit Logs</h2>
          <p className="page-subtitle">Track all actions performed in your workspace</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {logs.length > 0 && (
            <button className="btn btn-secondary" onClick={exportCSV} title="Export CSV">
              <Download size={16} /> Export CSV
            </button>
          )}
          <button className="btn btn-secondary" onClick={fetchLogs} disabled={isLoading}>
            <RefreshCw size={16} />
          </button>
        </div>
      </div>

      {/* Search & Filter */}
      <div className="card" style={{ padding: '14px 18px' }}>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1 }}>
            <Search size={16} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
            <input
              className="input-field"
              placeholder="Search by actor, action, or resource..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={{ flex: 1, marginBottom: 0 }}
            />
          </div>
          <select
            className="input-field"
            value={resourceFilter}
            onChange={(e) => setResourceFilter(e.target.value)}
            style={{ maxWidth: 200, marginBottom: 0 }}
          >
            <option value="all">All Resources</option>
            {resourceTypes.map((rt) => (
              <option key={rt} value={rt}>{rt}</option>
            ))}
          </select>
        </div>
      </div>

      {error ? (
        <div className="card" style={{ textAlign: 'center', padding: '48px 24px' }}>
          <ScrollText size={48} style={{ color: 'var(--text-muted)', opacity: 0.4, marginBottom: 12 }} />
          <p style={{ color: 'var(--text-secondary)', fontWeight: 600, marginBottom: 8 }}>
            Audit Logs Unavailable
          </p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.875rem' }}>{error}</p>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: 12 }}>
            The audit logs API endpoint (<code style={{ fontFamily: 'var(--font-mono)', background: 'var(--bg-card)', padding: '2px 6px', borderRadius: 4 }}>GET /api/v1/audit-logs</code>) needs to be implemented in the backend.
          </p>
        </div>
      ) : isLoading && logs.length === 0 ? (
        <div className="loading-placeholder">
          <div className="loading-spinner" />
          <p>Loading audit logs...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <ScrollText size={48} className="empty-icon" />
          <p>{logs.length === 0 ? 'No audit logs yet' : 'No logs match your search'}</p>
          <span>Actions performed in your workspace will appear here</span>
        </div>
      ) : (
        <div className="table-container">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Resource</th>
                <th>Resource ID</th>
                <th>IP Address</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((log) => {
                const actionKey = log.action.split('_')[0] || log.action;
                return (
                  <tr key={log.id}>
                    <td>
                      <span style={{ fontSize: '0.82rem', fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
                        {new Date(log.createdAt).toLocaleString()}
                      </span>
                    </td>
                    <td>
                      <span style={{ fontSize: '0.88rem', fontWeight: 500 }}>{log.actorEmail}</span>
                    </td>
                    <td>
                      <span className={`badge badge-${ACTION_COLOR[actionKey] || 'info'}`}>
                        {log.action}
                      </span>
                    </td>
                    <td>{log.resourceType}</td>
                    <td>
                      <span className="mono-text">
                        {log.resourceId ? `${log.resourceId.slice(0, 12)}…` : '—'}
                      </span>
                    </td>
                    <td>
                      <span className="mono-text" style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        {log.ipAddress || '—'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
