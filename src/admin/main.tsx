import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { ErrorBoundary } from '../components/layout/ErrorBoundary';
import '../firebase';
import { AdminApp } from './AdminApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ErrorBoundary>
        <AdminApp />
      </ErrorBoundary>
    </StrictMode>,
  );
}
