import React, { useState, useEffect } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  List,
  Users,
  Skull,
  ScrollText,
  LogOut,
  Menu,
  X,
  Wifi,
  WifiOff,
  ChevronRight,
  Sun,
  Moon,
  User,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore';
import { useWebSocket } from '../hooks/useWebSocket';
import './SidebarLayout.css';

interface SidebarLayoutProps {
  children: React.ReactNode;
}

export default function SidebarLayout({ children }: SidebarLayoutProps) {
  const { user, logout } = useAuthStore();
  const { isConnected } = useWebSocket();
  const navigate = useNavigate();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    return (localStorage.getItem('theme') as 'dark' | 'light') || 'dark';
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('theme', theme);
  }, [theme]);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const toggleTheme = () => setTheme((t) => (t === 'dark' ? 'light' : 'dark'));

  return (
    <div className="app-container">
      {/* Mobile Overlay */}
      {sidebarOpen && (
        <div
          className="sidebar-overlay"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside className={`sidebar ${sidebarOpen ? 'sidebar--open' : ''}`}>
        {/* Logo */}
        <div className="sidebar-logo">
          <div className="sidebar-logo-icon">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
              <path d="M12 2L2 7l10 5 10-5-10-5z" fill="currentColor" opacity="0.9"/>
              <path d="M2 17l10 5 10-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              <path d="M2 12l10 5 10-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </div>
          <div className="sidebar-logo-text">
            <span className="sidebar-logo-title">JobQueue</span>
            <span className="sidebar-logo-subtitle">Dashboard</span>
          </div>
          <button
            className="sidebar-close-btn"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Tenant Badge */}
        <div className="sidebar-tenant">
          <div className="sidebar-tenant-dot" />
          <span className="sidebar-tenant-name">{user?.tenantSlug || 'My Workspace'}</span>
        </div>

        {/* Nav */}
        <nav className="sidebar-nav">
          {[
            { to: '/dashboard', icon: LayoutDashboard, label: 'Overview' },
            { to: '/queues', icon: List, label: 'Queues' },
            { to: '/workers', icon: Users, label: 'Workers' },
            { to: '/dead-letter', icon: Skull, label: 'Dead Letter' },
            { to: '/audit-logs', icon: ScrollText, label: 'Audit Logs' },
            ...(user && ['OWNER', 'ADMIN'].includes(user.role)
              ? [{ to: '/users', icon: User, label: 'Users' }]
              : []),
          ].map(({ to, icon: Icon, label }) => (
            <NavLink
              key={to}
              to={to}
              className={({ isActive }) =>
                `sidebar-nav-item ${isActive ? 'sidebar-nav-item--active' : ''}`
              }
              onClick={() => setSidebarOpen(false)}
            >
              <Icon size={18} />
              <span>{label}</span>
              <ChevronRight size={14} className="sidebar-nav-arrow" />
            </NavLink>
          ))}
        </nav>

        {/* Footer */}
        <div className="sidebar-footer">
          <div className="sidebar-connection-status">
            {isConnected ? (
              <>
                <Wifi size={14} className="status-connected" />
                <span className="status-connected">Live</span>
              </>
            ) : (
              <>
                <WifiOff size={14} className="status-disconnected" />
                <span className="status-disconnected">Offline</span>
              </>
            )}
          </div>
          <div className="sidebar-user">
            <div className="sidebar-user-avatar">
              {user?.email?.[0]?.toUpperCase() || 'U'}
            </div>
            <div className="sidebar-user-info">
              <span className="sidebar-user-email">{user?.email}</span>
              <span className="sidebar-user-role">{user?.role}</span>
            </div>
          </div>
          <div className="sidebar-actions">
            <button
              className="sidebar-action-btn"
              onClick={toggleTheme}
              title="Toggle theme"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
            <button
              className="sidebar-action-btn sidebar-action-btn--danger"
              onClick={handleLogout}
              title="Logout"
            >
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="main-wrapper">
        {/* Top Header (mobile) */}
        <header className="mobile-header">
          <button
            className="mobile-menu-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open sidebar"
          >
            <Menu size={22} />
          </button>
          <span className="mobile-header-title">JobQueue</span>
          <div className="mobile-status">
            {isConnected ? (
              <Wifi size={16} className="status-connected" />
            ) : (
              <WifiOff size={16} className="status-disconnected" />
            )}
          </div>
        </header>

        <main className="main-content animate-fade-in">
          {children}
        </main>
      </div>
    </div>
  );
}
