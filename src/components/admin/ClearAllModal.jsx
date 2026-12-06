import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';

export default function ClearAllModal({
  isOpen,
  totalCount,
  onClose,
  onConfirm,
  deleting,
}) {
  const [confirmText, setConfirmText] = useState('');

  useEffect(() => {
    if (isOpen) setConfirmText('');
  }, [isOpen]);

  if (!isOpen) return null;

  const isConfirmed = confirmText.trim().toUpperCase() === 'LIMPAR';

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isConfirmed || deleting) return;
    onConfirm();
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="clearAllTitle">
      <div className="modal-card modal-sm">
        <div className="modal-header">
          <div className="modal-title-group">
            <AlertTriangle size={20} style={{ color: '#f87171', marginTop: 2, flexShrink: 0 }} />
            <div>
              <h2 id="clearAllTitle">Limpar todos os arquivos?</h2>
              <p className="modal-subtitle">Ação irreversível de limpeza da planilha e Drive</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="settings-form">
          <div className="alert alert-error" style={{ marginBottom: '0.9rem' }}>
            <AlertTriangle size={16} />
            <span>
              Isso vai excluir todas as <strong>{totalCount}</strong> músicas da lista, limpar a planilha e enviar os
              arquivos do Google Drive para a lixeira.
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="clearAllConfirmInput" className="field-label">
              Digite <strong>LIMPAR</strong> para confirmar:
            </label>
            <input
              id="clearAllConfirmInput"
              type="text"
              className="input-control"
              placeholder="LIMPAR"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoFocus
              required
            />
          </div>

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={deleting}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-danger"
              disabled={!isConfirmed || deleting}
            >
              {deleting ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Limpando tudo...</span>
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  <span>Confirmar Limpeza</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
