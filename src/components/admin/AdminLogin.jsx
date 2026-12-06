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
    <div className="page-wrapper">
      <div className="login-wrapper">
        <div className="card login-card">
          <div className="hero-icon" aria-hidden="true" style={{ marginBottom: '1rem' }}>
            <GraduationCap size={26} />
          </div>
          <h1 style={{ textAlign: 'center', margin: '0 0 0.4rem' }}>Painel da Organização</h1>
          <p className="hero-subtitle" style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
            {eventName || APP_CONFIG.eventName} • Acesse para gerenciar as músicas enviadas, conferir pendências e
            rodar o Modo DJ.
          </p>

          {serviceMode === 'demo' && (
            <div className="demo-hint-box" style={{ marginBottom: '1rem' }}>
              <span>
                Modo demonstração: senha padrão <strong>{APP_CONFIG.demoAdminPassword}</strong>
              </span>
            </div>
          )}

          <form onSubmit={onSubmit}>
            <div className="field-group">
              <label htmlFor="adminPassword" className="field-label">
                <span>Senha de acesso</span>
              </label>
              <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                <Lock size={16} style={{ position: 'absolute', left: '12px', color: '#94a3b8', pointerEvents: 'none' }} />
                <input
                  id="adminPassword"
                  type={showPassword ? 'text' : 'password'}
                  className="input-control"
                  style={{ paddingLeft: '38px', paddingRight: '40px' }}
                  placeholder="Digite a senha do painel"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    background: 'transparent',
                    border: 'none',
                    color: '#94a3b8',
                    cursor: 'pointer',
                    display: 'inline-flex',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {loginError && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{loginError}</span>
              </div>
            )}

            <button type="submit" className="btn btn-primary btn-block" disabled={loginLoading || !password.trim()}>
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

          <div style={{ textAlign: 'center', marginTop: '1.25rem' }}>
            <a href="#/" style={{ color: '#e6b85c', textDecoration: 'none', fontSize: '0.88rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <ArrowLeft size={14} />
              <span>Voltar para o formulário do formando</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
