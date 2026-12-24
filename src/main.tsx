import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { NexauraAdminPortal } from './components/NexauraAdminPortal';
import './index.css';

// Register scoped Service Worker for standalone Nexaura Admin App installability
if (typeof window !== 'undefined' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    const base = import.meta.env.BASE_URL || '/';
    navigator.serviceWorker
      .register(`${base}sw-admin.js`, { scope: base })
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
