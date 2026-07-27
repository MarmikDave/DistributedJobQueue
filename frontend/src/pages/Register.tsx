import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, Eye, EyeOff, Zap } from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import './Auth.css';

export default function Register() {
  const { register, isLoading, error, clearError } = useAuthStore();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '', tenantName: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    clearError();
    setForm((f) => ({ ...f, [e.target.name]: e.target.value }));
  };

  const derivedSlug = form.tenantName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const result = await register(form.email, form.password, form.tenantName);
      setSuccess(`Account created! Your workspace slug is "${result.tenantSlug}". You can now sign in.`);
      setTimeout(() => navigate('/login'), 3000);
    } catch {
      /* error shown from store */
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-bg-glow auth-bg-glow--secondary" />

      <div className="auth-card">
        {/* Logo */}
        <div className="auth-logo">
          <div className="auth-logo-icon">
            <Zap size={26} />
          </div>
          <div className="auth-logo-text">
            <h1>JobQueue</h1>
            <p>Distributed Job Processing Platform</p>
          </div>
        </div>

        <div className="auth-divider" />

        <h2 className="auth-title">Create workspace</h2>
        <p className="auth-subtitle">Start managing your distributed jobs in seconds</p>

        {error && (
          <div className="auth-error">
            <span>{error}</span>
          </div>
        )}

        {success && (
          <div className="auth-success">
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="auth-form">
          <div className="input-group">
            <label className="input-label" htmlFor="tenantName">Workspace Name</label>
            <input
              id="tenantName"
              name="tenantName"
              type="text"
              className="input-field"
              placeholder="My Company"
              value={form.tenantName}
              onChange={handleChange}
              required
              autoComplete="organization"
            />
            {derivedSlug && (
              <span className="input-hint">
                Slug: <code>{derivedSlug}</code>
              </span>
            )}
          </div>

          <div className="input-group">
            <label className="input-label" htmlFor="reg-email">Email Address</label>
            <input
              id="reg-email"
              name="email"
              type="email"
              className="input-field"
              placeholder="you@example.com"
              value={form.email}
              onChange={handleChange}
              required
              autoComplete="email"
            />
          </div>

          <div className="input-group">
            <label className="input-label" htmlFor="reg-password">Password</label>
            <div className="input-password-wrap">
              <input
                id="reg-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                className="input-field"
                placeholder="Min. 8 characters"
                value={form.password}
                onChange={handleChange}
                required
                minLength={8}
                autoComplete="new-password"
              />
              <button
                type="button"
                className="input-password-toggle"
                onClick={() => setShowPassword((v) => !v)}
                tabIndex={-1}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary auth-submit-btn"
            disabled={isLoading}
          >
            {isLoading ? (
              <span className="auth-spinner" />
            ) : (
              <>
                <UserPlus size={18} />
                Create Workspace
              </>
            )}
          </button>
        </form>

        <p className="auth-footer-text">
          Already have a workspace?{' '}
          <Link to="/login" className="auth-link">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
