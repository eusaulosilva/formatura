import React, { useEffect, useState } from 'react';
import { APP_CONFIG } from './config.js';
import StudentForm from './components/StudentForm.jsx';
import AdminPanel from './components/AdminPanel.jsx';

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

  return route === 'admin' ? (
    <AdminPanel onBackToForm={() => navigateTo('form')} />
  ) : (
    <StudentForm onOpenAdmin={() => navigateTo('admin')} />
  );
}
