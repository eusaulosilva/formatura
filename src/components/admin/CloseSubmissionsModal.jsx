import React, { useEffect, useState } from 'react';
import { Loader2, Lock, Unlock, X } from 'lucide-react';

export default function CloseSubmissionsModal({
  isOpen,
  currentlyOpen,
  defaultMessage,
  onClose,
  onConfirm,
  saving,
}) {
  const [message, setMessage] = useState(defaultMessage || '');

  useEffect(() => {
    if (isOpen) {
      setMessage(
        defaultMessage || 'O prazo de envio das músicas foi encerrado pela organização.'
      );
    }
  }, [isOpen, defaultMessage]);

  if (!isOpen) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    onConfirm({
      submissionsOpen: !currentlyOpen,
      closedMessage: message.trim(),
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="closeSubTitle">
      <div className="modal-card modal-sm">
        <div className="modal-header">
          <div className="modal-title-group">
            {currentlyOpen ? (
              <Lock size={18} className="modal-title-icon" />
            ) : (
              <Unlock size={18} className="modal-title-icon" />
            )}
            <div>
              <h2 id="closeSubTitle">
                {currentlyOpen ? 'Encerrar envios manualmente?' : 'Reabrir envios manualmente?'}
              </h2>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="settings-form">
          <p className="modal-description">
            {currentlyOpen
              ? 'Ao encerrar manualmente, nenhum formando conseguirá enviar novas músicas até você reabrir.'
              : 'Ao reabrir, os locais com prazo vigente voltarão a aceitar músicas imediatamente.'}
          </p>

          {currentlyOpen && (
            <div className="field-group">
              <label htmlFor="closedMsgInput" className="field-label">
                Mensagem exibida aos formandos
              </label>
              <textarea
                id="closedMsgInput"
                rows={3}
                className="input-control"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            </div>
          )}

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Atualizando...</span>
                </>
              ) : currentlyOpen ? (
                <span>Confirmar Encerramento</span>
              ) : (
                <span>Reabrir Envios</span>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
