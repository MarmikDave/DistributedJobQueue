import React, { useEffect } from 'react';
import {
  LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Legend,
} from 'recharts';
import { Activity, CheckCircle2, XCircle, Layers, Users, TrendingUp } from 'lucide-react';
import { useMetricsStore } from '../stores/metricsStore';
import { useQueueStore } from '../stores/queueStore';
import { useWorkerStore } from '../stores/workerStore';
import { useAuthStore } from '../stores/authStore';
import { apiClient } from '../api/client';
import './Overview.css';

function StatCard({
  icon: Icon,
  label,
  value,
  color,
  delta,
}: {
  icon: React.ElementType;
  label: string;
  value: string | number;
  color: 'primary' | 'success' | 'danger' | 'warning' | 'info';
  delta?: string;
}) {
  return (
    <div className={`stat-card stat-card--${color}`}>
      <div className="stat-card-icon">
        <Icon size={20} />
      </div>
      <div className="stat-card-body">
        <span className="stat-card-label">{label}</span>
        <span className="stat-card-value">{value}</span>
        {delta && <span className="stat-card-delta">{delta}</span>}
      </div>
    </div>
  );
}

const CHART_TOOLTIP_STYLE = {
  backgroundColor: 'var(--bg-surface-solid)',
  border: '1px solid var(--border-color)',
  borderRadius: '8px',
  color: 'var(--text-primary)',
  fontSize: '0.8rem',
};

export default function Overview() {
  const { history, latestTick } = useMetricsStore();
  const { queues, fetchQueues } = useQueueStore();
  const { workers, fetchWorkers } = useWorkerStore();
  const { user } = useAuthStore();
  const [isRotating, setIsRotating] = React.useState(false);

  useEffect(() => {
    fetchQueues();
    fetchWorkers();
  }, []);

  const handleRotateKey = async () => {
    if (!window.confirm('Are you sure you want to rotate the database encryption key? This will decrypt and re-encrypt all active and dead-letter job payloads.')) return;
    setIsRotating(true);
    try {
      await apiClient.post('/api/v1/tenants/rotate-key');
      alert('Database encryption key rotated successfully!');
    } catch (err: any) {
      alert(err.response?.data?.message || err.message || 'Key rotation failed');
    } finally {
      setIsRotating(false);
    }
  };

  const activeQueues = queues.filter((q) => !q.paused && !q.deletedAt).length;
  const pausedQueues = queues.filter((q) => q.paused).length;
  const activeWorkers = workers.filter((w) => w.status === 'ACTIVE').length;
  const staleWorkers = workers.filter((w) => w.status === 'STALE').length;

  const totalCompleted = latestTick
    ? Math.round(latestTick.throughput.completedPerSec * 5)
    : 0;
  const totalFailed = latestTick
    ? Math.round(latestTick.throughput.failedPerSec * 5)
    : 0;

  // Build chart data from history
  const throughputData = history.map((tick, i) => ({
    tick: i + 1,
    completed: parseFloat(tick.throughput.completedPerSec.toFixed(2)),
    failed: parseFloat(tick.throughput.failedPerSec.toFixed(2)),
    label: new Date(tick.timestamp).toLocaleTimeString(),
  }));

  // Build queue depth bar chart from latest tick
  const depthData = latestTick
    ? Object.entries(latestTick.queueDepths)
        .map(([queueId, depths]) => {
          const queue = queues.find((q) => q.id === queueId);
          return {
            name: queue?.name || queueId.slice(0, 8),
            high: depths.high,
            normal: depths.normal,
            low: depths.low,
            total: depths.total,
          };
        })
        .filter((d) => d.total > 0)
        .slice(0, 8)
    : [];

  return (
    <div className="overview-page animate-fade-in">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h2 className="page-title">Overview</h2>
          <p className="page-subtitle">Real-time metrics &amp; system health</p>
        </div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {user && user.role === 'OWNER' && (
            <button
              className="btn btn-secondary"
              onClick={handleRotateKey}
              disabled={isRotating}
              style={{ fontSize: '0.85rem' }}
            >
              {isRotating ? 'Rotating Key...' : 'Rotate Encryption Key'}
            </button>
          )}
          <div className="live-badge">
            <span className="live-pulse" />
            Live
          </div>
        </div>
      </div>

      {/* Stat Cards */}
      <div className="stats-grid">
        <StatCard
          icon={Activity}
          label="Completed/sec"
          value={latestTick?.throughput.completedPerSec.toFixed(2) ?? '—'}
          color="success"
          delta={totalCompleted > 0 ? `+${totalCompleted} last tick` : undefined}
        />
        <StatCard
          icon={XCircle}
          label="Failed/sec"
          value={latestTick?.throughput.failedPerSec.toFixed(2) ?? '—'}
          color="danger"
          delta={totalFailed > 0 ? `${totalFailed} last tick` : undefined}
        />
        <StatCard
          icon={Layers}
          label="Active Queues"
          value={activeQueues}
          color="primary"
          delta={pausedQueues > 0 ? `${pausedQueues} paused` : undefined}
        />
        <StatCard
          icon={Users}
          label="Active Workers"
          value={activeWorkers}
          color="info"
          delta={staleWorkers > 0 ? `${staleWorkers} stale` : undefined}
        />
        <StatCard
          icon={TrendingUp}
          label="Error Rate"
          value={latestTick ? `${(latestTick.errorRate * 100).toFixed(1)}%` : '—'}
          color="warning"
        />
        <StatCard
          icon={CheckCircle2}
          label="Total Queues"
          value={queues.length}
          color="primary"
        />
      </div>

      {/* Charts Row */}
      <div className="charts-row">
        {/* Throughput Chart */}
        <div className="card chart-card">
          <div className="chart-header">
            <h3 className="chart-title">Throughput (jobs/sec)</h3>
            <span className="chart-period">Last 5 minutes</span>
          </div>
          {throughputData.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <LineChart data={throughputData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} interval="preserveStartEnd" />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }} />
                <Line
                  type="monotone"
                  dataKey="completed"
                  name="Completed"
                  stroke="#10b981"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
                <Line
                  type="monotone"
                  dataKey="failed"
                  name="Failed"
                  stroke="#ef4444"
                  strokeWidth={2}
                  dot={false}
                  activeDot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          ) : (
            <div className="chart-empty">
              <Activity size={32} className="chart-empty-icon" />
              <p>Waiting for real-time metrics data...</p>
              <span>Metrics update every 5 seconds</span>
            </div>
          )}
        </div>

        {/* Queue Depth Chart */}
        <div className="card chart-card">
          <div className="chart-header">
            <h3 className="chart-title">Queue Depths</h3>
            <span className="chart-period">Current snapshot</span>
          </div>
          {depthData.length > 0 ? (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={depthData} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-color)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                <YAxis tick={{ fontSize: 11, fill: 'var(--text-muted)' }} />
                <Tooltip contentStyle={CHART_TOOLTIP_STYLE} />
                <Legend wrapperStyle={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }} />
                <Bar dataKey="high" name="High" stackId="a" fill="#ef4444" radius={[0, 0, 0, 0]} />
                <Bar dataKey="normal" name="Normal" stackId="a" fill="#6366f1" radius={[0, 0, 0, 0]} />
                <Bar dataKey="low" name="Low" stackId="a" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className="chart-empty">
              <Layers size={32} className="chart-empty-icon" />
              <p>No queue depth data yet</p>
              <span>Create queues and enqueue jobs to see depth</span>
            </div>
          )}
        </div>
      </div>

      {/* Workers Status */}
      <div className="card">
        <div className="flex-row-between" style={{ marginBottom: 16 }}>
          <h3 style={{ margin: 0, fontSize: '1rem' }}>Workers Health</h3>
          <span className="badge badge-info">{workers.length} total</span>
        </div>
        {workers.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>No workers registered yet.</p>
        ) : (
          <div className="workers-health-grid">
            {workers.slice(0, 8).map((w) => (
              <div key={w.id} className="worker-health-card">
                <div className={`worker-status-dot worker-status-dot--${w.status.toLowerCase()}`} />
                <div className="worker-health-info">
                  <span className="worker-health-host">{w.hostname}</span>
                  <span className="worker-health-detail">
                    {w.activeJobsCount}/{w.maxConcurrency} jobs · {w.queueNames.slice(0, 2).join(', ')}
                    {w.queueNames.length > 2 ? ` +${w.queueNames.length - 2}` : ''}
                  </span>
                </div>
                <span className={`badge badge-${w.status === 'ACTIVE' ? 'success' : w.status === 'STALE' ? 'warning' : 'danger'}`}>
                  {w.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
