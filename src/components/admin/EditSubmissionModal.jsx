import React, { useEffect, useState } from 'react';
import { Edit3, Loader2, Save, X } from 'lucide-react';
import { stripFileExtension } from '../../utils/audioUtils.js';

export default function EditSubmissionModal({
  submission,
  locations,
  onClose,
  onSave,
  saving,
}) {
  const [newBaseName, setNewBaseName] = useState('');
  const [newLocation, setNewLocation] = useState('');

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
  }, [submission, locations]);

  if (!submission) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!newBaseName.trim()) return;
    onSave(submission, {
      newBaseName: newBaseName.trim(),
      newLocation,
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

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving || !newBaseName.trim()}>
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
