import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import SidebarLayout from './components/SidebarLayout';
import Login from './pages/Login';
import Register from './pages/Register';
import Overview from './pages/Overview';
import QueuesList from './pages/QueuesList';
import QueueDetail from './pages/QueueDetail';
import WorkersList from './pages/WorkersList';
import DeadLetter from './pages/DeadLetter';
import AuditLogs from './pages/AuditLogs';
import UsersList from './pages/UsersList';

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  return isAuthenticated ? <>{children}</> : <Navigate to="/login" replace />;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  return !isAuthenticated ? <>{children}</> : <Navigate to="/dashboard" replace />;
}

function AppRoutes() {
  const { syncAuth } = useAuthStore();

  // Rehydrate auth from localStorage on mount
  useEffect(() => {
    syncAuth();
  }, []);

  return (
    <Routes>
      {/* Public routes */}
      <Route
        path="/login"
        element={
          <PublicRoute>
            <Login />
          </PublicRoute>
        }
      />
      <Route
        path="/register"
        element={
          <PublicRoute>
            <Register />
          </PublicRoute>
        }
      />

      {/* Protected routes with sidebar layout */}
      <Route
        path="/dashboard"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <Overview />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/queues"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <QueuesList />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/queues/:id"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <QueueDetail />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/workers"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <WorkersList />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/dead-letter"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <DeadLetter />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/audit-logs"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <AuditLogs />
            </SidebarLayout>
          </PrivateRoute>
        }
      />
      <Route
        path="/users"
        element={
          <PrivateRoute>
            <SidebarLayout>
              <UsersList />
            </SidebarLayout>
          </PrivateRoute>
        }
      />

      {/* Default redirect */}
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="*" element={<Navigate to="/dashboard" replace />} />
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
