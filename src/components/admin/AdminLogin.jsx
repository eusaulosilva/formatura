import React, { useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, GraduationCap, Loader2, Lock } from 'lucide-react';
import { APP_CONFIG } from '../../config.js';

export default function AdminLogin({
  password,
  setPassword,
  loginError,
  loginLoading,
  serviceMode,
  eventName,
  onSubmit,
}) {
  const [showPassword, setShowPassword] = useState(false);

  return (
    <div className="page-shell">
      <div className="bg-glow bg-glow-1" aria-hidden="true" />
      <div className="bg-glow bg-glow-2" aria-hidden="true" />

      <main className="container admin-login-container">
        <div className="card admin-login-card">
          <div className="admin-login-badge" aria-hidden="true">
            <GraduationCap size={26} />
          </div>
          <h1>Painel da Organização</h1>
          <p className="admin-login-sub">
            {eventName || APP_CONFIG.eventName} • Acesse para gerenciar as músicas enviadas, conferir pendências e
            rodar o Modo DJ.
          </p>

          {serviceMode === 'demo' && (
            <div className="demo-banner" style={{ marginBottom: '1rem' }}>
              <span>
                Modo demonstração: senha padrão <strong>{APP_CONFIG.demoAdminPassword}</strong>
              </span>
            </div>
          )}

          <form onSubmit={onSubmit} className="admin-login-form">
            <div className="field-group">
              <label htmlFor="adminPassword" className="field-label">
                Senha de acesso
              </label>
              <div className="input-with-icon password-wrap">
                <Lock size={16} className="input-icon" />
                <input
                  id="adminPassword"
                  type={showPassword ? 'text' : 'password'}
                  className="text-input with-icon"
                  placeholder="Digite a senha do painel"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  className="password-toggle-btn"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="error-alert" role="alert">
                <AlertCircle size={16} />
                <span>{loginError}</span>
              </div>
            )}

            <button type="submit" className="btn-primary" disabled={loginLoading || !password.trim()}>
              {loginLoading ? (
                <>
                  <Loader2 size={17} className="spin" />
                  <span>Entrando...</span>
                </>
              ) : (
                <span>Entrar no Painel</span>
              )}
            </button>
          </form>

          <a href="#/" className="admin-back-link">
            <ArrowLeft size={14} />
            <span>Voltar para o formulário do formando</span>
          </a>
        </div>
      </main>
    </div>
  );
}
