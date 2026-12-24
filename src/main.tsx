import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { NexauraAdminPortal } from './components/NexauraAdminPortal';
import './index.css';

// Register scoped Service Worker for standalone Nexaura Admin App installability
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw-admin.js', { scope: '/admin' })
      .catch(() => {
        // Silently ignore in restricted preview sandboxes
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <NexauraAdminPortal
      onOpenClientApp={() => {
        window.location.href = '/';
      }}
    />
  </StrictMode>
);
