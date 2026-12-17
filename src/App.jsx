import React, { Suspense, lazy, useEffect, useState } from 'react';
import { APP_CONFIG } from './config.js';
import StudentForm from './components/StudentForm.jsx';

const CHUNK_RELOAD_KEY = 'formatura_chunk_reload_at';

function isChunkLoadError(error) {
  const msg = String(error?.message || error || '').toLowerCase();
  return (
    msg.includes('failed to fetch dynamically imported module') ||
    msg.includes('importing a module script failed') ||
    msg.includes('error loading dynamically imported module') ||
    msg.includes('chunkloaderror') ||
    msg.includes('loading chunk') ||
    msg.includes('mime type')
  );
}

async function hardReloadWithoutStaleCache() {
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  } catch {
    // ignora
  }
  window.location.reload();
}

function tryAutoRecoverChunkError() {
  try {
    const now = Date.now();
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    // Evita loop infinito caso o usuário esteja sem internet (máx. 1 reload automático a cada 15s)
    if (last && now - last < 15000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(now));
  } catch {
    return false;
  }
  hardReloadWithoutStaleCache();
  return true;
}

function lazyWithRetry(importer) {
  return lazy(() =>
    importer().catch((err) => {
      if (isChunkLoadError(err) && tryAutoRecoverChunkError()) {
        // Mantém o estado de "Carregando painel..." enquanto o navegador recarrega a versão nova
        return new Promise(() => {});
      }
      throw err;
    })
  );
}

// Carrega o Painel Admin (e JSZip) apenas quando alguém acessa #/admin,
// deixando o carregamento do formulário público muito mais leve no celular.
const AdminPanel = lazyWithRetry(() => import('./components/AdminPanel.jsx'));

function detectRoute() {
  const hash = window.location.hash.replace(/^#/, '');
  const path = window.location.pathname;
  if (hash === '/admin' || path === '/admin' || path.endsWith('/admin.html')) {
    return 'admin';
  }
  return 'form';
}

class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: error?.message || '' };
  }

  componentDidCatch(error) {
    if (isChunkLoadError(error)) {
      tryAutoRecoverChunkError();
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="page-wrapper">
          <div className="login-wrapper">
            <div className="card login-card" style={{ textAlign: 'center', maxWidth: 460 }}>
              <h2 style={{ margin: '0 0 0.5rem', color: '#f6d37e' }}>Algo saiu fora do esperado</h2>
              <p style={{ color: '#cbd5e1', fontSize: '0.9rem', marginBottom: '1.25rem' }}>
                Ocorreu um erro inesperado ao renderizar esta tela. Clique abaixo para recarregar com segurança.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => hardReloadWithoutStaleCache()}
              >
                Recarregar página
              </button>
              {this.state.message && (
                <p
                  style={{
                    marginTop: '1rem',
                    marginBottom: 0,
                    color: '#64748b',
                    fontSize: '0.72rem',
                    wordBreak: 'break-word',
                  }}
                >
                  Detalhe técnico: {this.state.message}
                </p>
              )}
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const [route, setRoute] = useState(detectRoute);

  useEffect(() => {
    document.title =
      route === 'admin'
        ? `Painel Admin — ${APP_CONFIG.eventName}`
        : `Envio de Música — ${APP_CONFIG.eventName}`;
  }, [route]);

  useEffect(() => {
    const syncRoute = () => setRoute(detectRoute());
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  function navigateTo(target) {
    if (target === 'admin') {
      window.location.hash = '/admin';
      setRoute('admin');
    } else {
      window.location.hash = '/';
      setRoute('form');
    }
  }

  return (
    <AppErrorBoundary>
      {route === 'admin' ? (
        <Suspense
          fallback={
            <div className="login-wrapper">
              <div className="card login-card" style={{ textAlign: 'center' }}>
                <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Carregando painel...</p>
              </div>
            </div>
          }
        >
          <AdminPanel onBackToForm={() => navigateTo('form')} />
        </Suspense>
      ) : (
        <StudentForm onOpenAdmin={() => navigateTo('admin')} />
      )}
    </AppErrorBoundary>
  );
}
