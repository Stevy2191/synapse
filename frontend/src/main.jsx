import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import './index.css';
import { useStore } from './stores/useStore';
import { applyTheme } from './themes';
import AuthPage from './pages/AuthPage';
import AppPage from './pages/AppPage';
import { startAppUpdateCheck } from './appUpdate';

// Published notes (/p/<link>): open to anyone, no sign-in; loaded only when visited.
const PublicNotePage = React.lazy(() => import('./pages/PublicNotePage'));
const DesktopSignInPage = React.lazy(() => import('./pages/DesktopSignInPage'));
const OpenFilePage = React.lazy(() => import('./pages/OpenFilePage'));

function ProtectedRoute({ children }) {
  const token = useStore(s => s.token);
  return token ? children : <Navigate to="/login" replace />;
}

function App() {
  const user = useStore(s => s.user);
  
  React.useEffect(() => {
    applyTheme(user?.theme || 'auto');
  }, [user?.theme]);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<AuthPage />} />
        <Route path="/p/:id" element={<React.Suspense fallback={null}><PublicNotePage /></React.Suspense>} />
        <Route path="/desktop-signin" element={<React.Suspense fallback={null}><DesktopSignInPage /></React.Suspense>} />
        <Route path="/open-file" element={<ProtectedRoute><React.Suspense fallback={null}><OpenFilePage /></React.Suspense></ProtectedRoute>} />
        <Route path="/*" element={<ProtectedRoute><AppPage /></ProtectedRoute>} />
      </Routes>
      <Toaster
        position="bottom-right"
        toastOptions={{
          style: { background: 'var(--bg-elevated)', color: 'var(--text-primary)', border: '1px solid var(--border)', fontFamily: 'var(--font-sans)', fontSize: 13 },
          success: { iconTheme: { primary: 'var(--success)', secondary: 'var(--bg-base)' } },
          error: { iconTheme: { primary: 'var(--danger)', secondary: 'var(--bg-base)' } }
        }}
      />
    </BrowserRouter>
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(<App />);
startAppUpdateCheck();
