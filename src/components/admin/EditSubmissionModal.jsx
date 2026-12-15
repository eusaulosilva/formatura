import React, { useEffect, useMemo, useState } from 'react';
import { Clock3, Edit3, Loader2, RotateCcw, Save, X } from 'lucide-react';
import {
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  stripFileExtension,
} from '../../utils/audioUtils.js';

export default function EditSubmissionModal({
  submission,
  locations,
  onClose,
  onSave,
  saving,
}) {
  const [newBaseName, setNewBaseName] = useState('');
  const [newLocation, setNewLocation] = useState('');
  const [startTimeInput, setStartTimeInput] = useState('');

  useEffect(() => {
    if (!submission) return;
    setNewBaseName(
      stripFileExtension(
        submission.download_filename ||
          submission.fileName ||
          submission.student_name ||
          submission.studentName ||
          ''
      )
    );
    setNewLocation(submission.location || locations[0] || '');
    const normalizedStart = normalizeStartTimeDisplay(
      submission.start_time || submission.startTime || ''
    );
    setStartTimeInput(normalizedStart && normalizedStart !== '00:00' ? normalizedStart : '');
  }, [submission, locations]);

  const parsedStart = useMemo(() => {
    const trimmed = startTimeInput.trim();
    if (!trimmed || trimmed === '00:00' || trimmed === '0:00') {
      return { valid: true, formatted: '' };
    }
    return parseStartTimeInput(trimmed);
  }, [startTimeInput]);

  if (!submission) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!newBaseName.trim() || !parsedStart.valid) return;
    onSave(submission, {
      newBaseName: newBaseName.trim(),
      newLocation,
      startTime: parsedStart.formatted || '',
    });
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="editSubTitle">
      <div className="modal-card modal-sm">
        <div className="modal-header">
          <div className="modal-title-group">
            <Edit3 size={18} className="modal-title-icon" />
            <div>
              <h2 id="editSubTitle">Editar Envio</h2>
              <p className="modal-subtitle">{submission.student_name || submission.studentName}</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="settings-form">
          <div className="field-group">
            <label htmlFor="editBaseName" className="field-label">
              Nome do arquivo no Drive (sem extensão)
            </label>
            <input
              id="editBaseName"
              type="text"
              className="input-control"
              value={newBaseName}
              onChange={(e) => setNewBaseName(e.target.value)}
              required
            />
          </div>

          <div className="field-group">
            <label htmlFor="editLocation" className="field-label">
              Pasta / Local da formatura
            </label>
            <select
              id="editLocation"
              className="input-control"
              value={newLocation}
              onChange={(e) => setNewLocation(e.target.value)}
            >
              {locations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>
          </div>

          <div className="field-group">
            <label htmlFor="editStartTime" className="field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Clock3 size={14} />
              <span>Ponto de início da música (MM:SS)</span>
            </label>
            <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
              <input
                id="editStartTime"
                type="text"
                inputMode="numeric"
                className="input-control"
                placeholder="Ex.: 01:15 (vazio = do início)"
                value={startTimeInput}
                onChange={(e) => setStartTimeInput(e.target.value)}
              />
              {startTimeInput.trim() && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setStartTimeInput('')}
                  title="Voltar para o início (00:00)"
                  style={{ whiteSpace: 'nowrap' }}
                >
                  <RotateCcw size={13} />
                  <span>00:00</span>
                </button>
              )}
            </div>
            {!parsedStart.valid ? (
              <p className="field-hint" style={{ color: 'var(--danger)', marginTop: 4 }}>
                Informe no formato MM:SS (ex.: 00:45 ou 01:20) ou deixe em branco para tocar do início.
              </p>
            ) : (
              <p className="field-hint" style={{ marginTop: 4 }}>
                {parsedStart.formatted
                  ? `A música começará em ${parsedStart.formatted} no Modo DJ e no roteiro.`
                  : 'Toca desde o início (00:00).'}
              </p>
            )}
          </div>

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || !newBaseName.trim() || !parsedStart.valid}
            >
              {saving ? (
                <>
                  <Loader2 size={15} className="spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save size={15} />
                  <span>Salvar Alterações</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
