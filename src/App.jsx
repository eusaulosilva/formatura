import React, { Suspense, lazy, useEffect, useState } from 'react';
import { APP_CONFIG } from './config.js';
import StudentForm from './components/StudentForm.jsx';

// Carrega o Painel Admin (e JSZip) apenas quando alguém acessa #/admin,
// deixando o carregamento do formulário público muito mais leve no celular.
const AdminPanel = lazy(() => import('./components/AdminPanel.jsx'));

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
                onClick={() => window.location.reload()}
              >
                Recarregar página
              </button>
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
