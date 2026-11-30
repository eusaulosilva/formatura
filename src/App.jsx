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

  if (route === 'admin') {
    return (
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
    );
  }

  return <StudentForm onOpenAdmin={() => navigateTo('admin')} />;
}
