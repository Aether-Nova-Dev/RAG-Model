import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom';
import AuthLayout from './layouts/AuthLayout';
import AppLayout from './layouts/AppLayout';
import LoginPage from './pages/login';
import DocumentsPage from './pages/documents';
import ChatPage from './pages/chat';
import AllChatsPage from './pages/all-chats';
import LandingPage from './pages/landing';
import { GuestOnly, RequireAdmin, RequireAuth } from './routes/guards';
import { ToastProvider, useToast } from './components/Toast';
import { usePageSounds } from './hooks/usePageSounds';
import { lazyPage } from './utils/lazyPage';

// Opened less often, so they are downloaded only when needed. This keeps the first load small.
const DocumentViewerPage = lazyPage(() => import('./pages/document-viewer'));
const AuditLogPage = lazyPage(() => import('./pages/audit-log'));
const UserHealthPage = lazyPage(() => import('./pages/user-health'));
const ChromaDbAdminPage = lazyPage(() => import('./pages/chromadb-admin'));
const SystemSettingsPage = lazyPage(() => import('./pages/system-settings'));

// When the token expires mid-session, go back to login with a clear message.
function SessionWatcher() {
  const navigate = useNavigate();
  const toast = useToast();
  useEffect(() => {
    const onExpired = () => {
      toast.info('Session expired', 'Please sign in again.');
      navigate('/login', { replace: true });
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [navigate, toast]);
  return null;
}

export function AppRoutes() {
  return (
    <>
      <SessionWatcher />
      <Routes>
        {/* Public landing page: about the project + guest questions over showcase documents. */}
        <Route path="/" element={<LandingPage />} />

        <Route
          element={
            <GuestOnly>
              <AuthLayout />
            </GuestOnly>
          }
        >
          <Route path="/login" element={<LoginPage />} />
        </Route>

        {/* Legacy email/password routes redirect to the Google-only login page. */}
        <Route path="/signup" element={<Navigate to="/login" replace />} />
        <Route path="/verify-email" element={<Navigate to="/login" replace />} />

        <Route
          element={
            <RequireAuth>
              <AppLayout />
            </RequireAuth>
          }
        >
          <Route path="/documents" element={<DocumentsPage />} />
          <Route path="/documents/:documentId/view" element={<DocumentViewerPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/chats" element={<AllChatsPage />} />
          <Route
            path="/admin/audit"
            element={
              <RequireAdmin>
                <AuditLogPage />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/users"
            element={
              <RequireAdmin>
                <UserHealthPage />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/chromadb"
            element={
              <RequireAdmin>
                <ChromaDbAdminPage />
              </RequireAdmin>
            }
          />
          <Route
            path="/admin/settings"
            element={
              <RequireAdmin>
                <SystemSettingsPage />
              </RequireAdmin>
            }
          />
        </Route>

        <Route path="*" element={<Navigate to="/chat" replace />} />
      </Routes>
    </>
  );
}

export default function App() {
  usePageSounds();
  return (
    <ToastProvider>
      <BrowserRouter>
        <AppRoutes />
      </BrowserRouter>
    </ToastProvider>
  );
}
