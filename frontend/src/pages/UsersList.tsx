import React, { useEffect, useState } from 'react';
import { useUserStore } from '../stores/userStore';
import { useAuthStore } from '../stores/authStore';
import { RefreshCw, UserPlus, Trash2, Power } from 'lucide-react';
import './Queues.css';

function CreateUserModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: () => void;
}) {
  const { createUser, isLoading, error } = useUserStore();
  const [form, setForm] = useState({
    email: '',
    password: '',
    role: 'DEVELOPER',
  });

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createUser(form);
      onCreated();
      onClose();
    } catch {}
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <h3 className="modal-title">Add Workspace User</h3>
        {error && <div className="auth-error">{error}</div>}
        <form onSubmit={handleSubmit}>
          <div className="input-group">
            <label className="input-label">Email Address</label>
            <input
              name="email"
              type="email"
              className="input-field"
              value={form.email}
              onChange={handleChange}
              required
              placeholder="developer@company.com"
            />
          </div>
          <div className="input-group">
            <label className="input-label">Password</label>
            <input
              name="password"
              type="password"
              className="input-field"
              value={form.password}
              onChange={handleChange}
              required
              placeholder="••••••••"
              minLength={6}
            />
          </div>
          <div className="input-group">
            <label className="input-label">Workspace Role</label>
            <select
              name="role"
              className="input-field"
              value={form.role}
              onChange={handleChange}
              required
            >
              <option value="ADMIN">Admin</option>
              <option value="DEVELOPER">Developer</option>
              <option value="VIEWER">Viewer</option>
            </select>
          </div>
          <div className="modal-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={isLoading}>
              {isLoading ? <span className="auth-spinner" /> : 'Create User'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default function UsersList() {
  const { users, fetchUsers, updateUser, deleteUser, isLoading, error } = useUserStore();
  const { user: currentUser } = useAuthStore();
  const [showCreate, setShowCreate] = useState(false);

  useEffect(() => {
    fetchUsers();
  }, []);

  const handleToggleActive = async (id: string, currentActive: boolean) => {
    if (id === currentUser?.id) {
      alert('You cannot deactivate your own account!');
      return;
    }
    await updateUser(id, { isActive: !currentActive });
  };

  const handleRoleChange = async (id: string, newRole: string) => {
    if (id === currentUser?.id) {
      alert('You cannot change your own role!');
      return;
    }
    await updateUser(id, { role: newRole });
  };

  const handleDelete = async (id: string) => {
    if (id === currentUser?.id) {
      alert('You cannot delete your own account!');
      return;
    }
    if (!window.confirm('Are you sure you want to remove this user? This cannot be undone.')) return;
    await deleteUser(id);
  };

  const canManage = currentUser && ['OWNER', 'ADMIN'].includes(currentUser.role);

  return (
    <div className="page animate-fade-in">
      <div className="page-header">
        <div>
          <h2 className="page-title">Users</h2>
          <p className="page-subtitle">Manage member accounts and permissions in your workspace</p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button className="btn btn-secondary" onClick={() => fetchUsers()} title="Refresh">
            <RefreshCw size={16} />
          </button>
          {canManage && (
            <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
              <UserPlus size={16} /> Add User
            </button>
          )}
        </div>
      </div>

      {error && <div className="auth-error" style={{ marginBottom: 16 }}>{error}</div>}

      {isLoading && users.length === 0 ? (
        <div className="loading-placeholder">
          <div className="loading-spinner" />
          <p>Loading users...</p>
        </div>
      ) : (
        <div className="table-container">
          <table className="custom-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Created</th>
                {canManage && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {users.map((u) => (
                <tr key={u.id}>
                  <td>
                    <span style={{ fontWeight: 600 }}>{u.email}</span>
                    {u.id === currentUser?.id && (
                      <span className="badge badge-info" style={{ marginLeft: 8, fontSize: '0.7rem' }}>You</span>
                    )}
                  </td>
                  <td>
                    {u.id === currentUser?.id || !canManage ? (
                      <span className="badge badge-info" style={{ textTransform: 'uppercase' }}>
                        {u.role}
                      </span>
                    ) : (
                      <select
                        value={u.role}
                        onChange={(e) => handleRoleChange(u.id, e.target.value)}
                        className="input-field"
                        style={{ padding: '4px 8px', fontSize: '0.85rem', maxWidth: 130, marginBottom: 0 }}
                      >
                        <option value="ADMIN">ADMIN</option>
                        <option value="DEVELOPER">DEVELOPER</option>
                        <option value="VIEWER">VIEWER</option>
                      </select>
                    )}
                  </td>
                  <td>
                    <span className={`badge badge-${u.isActive ? 'success' : 'danger'}`}>
                      {u.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td>{new Date(u.createdAt).toLocaleDateString()}</td>
                  {canManage && (
                    <td>
                      <div className="table-actions" style={{ gap: 8 }}>
                        {u.id !== currentUser?.id && (
                          <>
                            <button
                              className={`icon-btn ${u.isActive ? 'icon-btn--warning' : 'icon-btn--success'}`}
                              onClick={() => handleToggleActive(u.id, u.isActive)}
                              title={u.isActive ? 'Deactivate User' : 'Activate User'}
                            >
                              <Power size={14} />
                            </button>
                            <button
                              className="icon-btn icon-btn--danger"
                              onClick={() => handleDelete(u.id)}
                              title="Delete User"
                            >
                              <Trash2 size={14} />
                            </button>
                          </>
                        )}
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
        <CreateUserModal
          onClose={() => setShowCreate(false)}
          onCreated={() => fetchUsers()}
        />
      )}
    </div>
  );
}
