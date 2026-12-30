import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../firebase';
import { AdminApp } from './AdminApp';

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <AdminApp />
    </StrictMode>,
  );
}
