import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// Recuperação automática se o navegador tentar carregar um chunk antigo após novo deploy
window.addEventListener('vite:preloadError', (event) => {
  try {
    const key = 'formatura_chunk_reload_at';
    const now = Date.now();
    const last = Number(sessionStorage.getItem(key) || 0);
    if (last && now - last < 15000) return;
    sessionStorage.setItem(key, String(now));
    event.preventDefault();
    window.location.reload();
  } catch {
    // ignora
  }
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
