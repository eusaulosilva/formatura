import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { tryAutoRecoverChunkError } from './utils/chunkRecovery.js';
import './styles.css';

// Recuperação automática se o navegador tentar carregar um chunk antigo após novo deploy
window.addEventListener('vite:preloadError', (event) => {
  if (tryAutoRecoverChunkError()) {
    event.preventDefault();
  }
});

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
