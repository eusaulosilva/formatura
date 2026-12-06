import React, { useEffect, useState } from 'react';
import { AlertTriangle, Loader2, Trash2, X } from 'lucide-react';

export default function ClearAllModal({
  isOpen,
  totalCount,
  locations = [],
  locationCounts = {},
  initialLocation = '',
  onClose,
  onConfirm,
  deleting,
}) {
  const [selectedScope, setSelectedScope] = useState('');
  const [confirmText, setConfirmText] = useState('');

  useEffect(() => {
    if (isOpen) {
      setConfirmText('');
      setSelectedScope(initialLocation && locationCounts[initialLocation] > 0 ? initialLocation : '');
    }
  }, [isOpen, initialLocation, locationCounts]);

  if (!isOpen) return null;

  const targetCount = selectedScope ? locationCounts[selectedScope] || 0 : totalCount;
  const scopePhrase = selectedScope ? `da pasta "${selectedScope}"` : 'de todos os locais';
  const isConfirmed = confirmText.trim().toUpperCase() === 'LIMPAR' && targetCount > 0;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!isConfirmed || deleting) return;
    onConfirm(selectedScope);
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="clearAllModalTitle">
      <div className="modal-card modal-sm">
        <div className="modal-header">
          <div className="modal-title-group">
            <AlertTriangle size={20} style={{ color: '#f87171', marginTop: 2, flexShrink: 0 }} />
            <div>
              <h2 id="clearAllModalTitle">Limpar arquivos enviados?</h2>
              <p className="modal-subtitle">Escolha se deseja limpar tudo ou apenas 1 local</p>
            </div>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            disabled={deleting}
            aria-label="Fechar"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="field-group">
            <label htmlFor="clearScopeSelect" className="field-label">
              O que deseja limpar?
            </label>
            <select
              id="clearScopeSelect"
              className="input-control"
              value={selectedScope}
              onChange={(e) => setSelectedScope(e.target.value)}
              disabled={deleting}
            >
              <option value="">Todos os locais ({totalCount} envios)</option>
              {locations.map((loc) => {
                const cnt = locationCounts[loc] || 0;
                return (
                  <option key={loc} value={loc} disabled={cnt === 0}>
                    Somente {loc} ({cnt} {cnt === 1 ? 'envio' : 'envios'})
                  </option>
                );
              })}
            </select>
          </div>

          <div className="alert alert-error" style={{ marginBottom: '1rem', alignItems: 'flex-start' }}>
            <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
            <span>
              Isso vai remover <strong>{targetCount} {targetCount === 1 ? 'envio' : 'envios'}</strong>{' '}
              <strong>{scopePhrase}</strong> na planilha e mover os arquivos de áudio para a{' '}
              <strong>Lixeira do Google Drive</strong> (onde ficam recuperáveis por 30 dias).
            </span>
          </div>

          <div className="field-group">
            <label htmlFor="clearAllConfirmInput" className="field-label">
              <span>
                Digite <strong>LIMPAR</strong> para confirmar
              </span>
            </label>
            <input
              id="clearAllConfirmInput"
              type="text"
              className="input-control"
              placeholder="LIMPAR"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              disabled={deleting}
              required
            />
          </div>

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={deleting}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-danger" disabled={!isConfirmed || deleting}>
              {deleting ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Limpando arquivos...</span>
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  <span>
                    {selectedScope ? `Limpar ${selectedScope} (${targetCount})` : `Limpar Tudo (${targetCount})`}
                  </span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
