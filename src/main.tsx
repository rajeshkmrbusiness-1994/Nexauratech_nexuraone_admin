import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { NexauraAdminPortal } from './components/NexauraAdminPortal';
import './index.css';

// Ensure standalone custom domain always loads over HTTPS
if (
  typeof window !== 'undefined' &&
  window.location.hostname === 'admin.one.nexauratech.in' &&
  window.location.protocol === 'http:'
) {
  window.location.replace(
    `https://${window.location.host}${window.location.pathname}${window.location.search}${window.location.hash}`
  );
}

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
