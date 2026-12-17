import React, { useEffect, useMemo, useState } from 'react';
import { Check, Link2, Search, Trash2, X } from 'lucide-react';
import {
  buildProtocolCode,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
} from '../../utils/audioUtils.js';

export default function ManualDuplicateModal({
  submission,
  allSubmissions,
  initialLinkedIds = [],
  onClose,
  onSave,
}) {
  const [selectedIds, setSelectedIds] = useState([]);
  const [search, setSearch] = useState('');
  const [onlySameLocation, setOnlySameLocation] = useState(true);

  useEffect(() => {
    if (!submission) return;
    const validIds = new Set((allSubmissions || []).map((item) => String(item.id)));
    const cleanInitial = Array.isArray(initialLinkedIds)
      ? initialLinkedIds.map(String).filter((id) => validIds.has(id) && id !== String(submission.id))
      : [];
    setSelectedIds(cleanInitial);
    setSearch('');
    setOnlySameLocation(true);
  }, [submission, initialLinkedIds, allSubmissions]);

  useEffect(() => {
    if (!submission) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [submission, onClose]);

  const candidates = useMemo(() => {
    if (!submission) return [];
    const srcId = String(submission.id);
    const srcLoc = String(submission.location || '').trim().toLowerCase();
    const q = search.trim().toLowerCase();
    const selectedSet = new Set(selectedIds.map(String));

    return (allSubmissions || [])
      .filter((item) => {
        if (String(item.id) === srcId) return false;
        const isSelected = selectedSet.has(String(item.id));
        if (onlySameLocation && !isSelected) {
          const itemLoc = String(item.location || '').trim().toLowerCase();
          if (srcLoc && itemLoc !== srcLoc) return false;
        }
        if (!q) return true;
        return [
          item.student_name || item.studentName,
          item.download_filename || item.original_filename,
          item.location,
          item.protocol || buildProtocolCode(item.id),
        ]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q));
      })
      .sort((a, b) => {
        // Mostra primeiro quem já está marcado, depois ordem alfabética
        const sa = selectedSet.has(String(a.id)) ? 0 : 1;
        const sb = selectedSet.has(String(b.id)) ? 0 : 1;
        if (sa !== sb) return sa - sb;
        return String(a.student_name || a.studentName || '').localeCompare(
          String(b.student_name || b.studentName || ''),
          'pt-BR'
        );
      });
  }, [submission, allSubmissions, selectedIds, search, onlySameLocation]);

  if (!submission) return null;

  const toggleId = (id) => {
    const key = String(id);
    setSelectedIds((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    );
  };

  const srcName = submission.student_name || submission.studentName || 'Formando(a)';
  const srcFile =
    submission.download_filename || submission.original_filename || 'Áudio enviado';
  const srcStart = normalizeStartTimeDisplay(submission.start_time || submission.startTime) || '00:00';
  const srcDur =
    normalizeDurationDisplay(submission.duration_formatted || submission.durationFormatted) || '—';

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="manualDupModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card manual-dup-modal">
        <div className="modal-header">
          <div className="modal-title-group">
            <Link2 size={18} className="modal-title-icon" />
            <div>
              <h2 id="manualDupModalTitle">Marcar Música Repetida</h2>
              <p className="modal-subtitle">
                Controle exclusivo do DJ — selecione com qual(is) formando(s) esta música se repete.
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </div>

        <div className="manual-dup-source">
          <div className="manual-dup-source-label">Música selecionada</div>
          <div className="manual-dup-source-name">{srcName}</div>
          <div className="manual-dup-source-meta">
            <span>{submission.location || 'Geral'}</span>
            <span>•</span>
            <span>{srcFile}</span>
            <span>•</span>
            <span>Início {srcStart}</span>
            <span>•</span>
            <span>{srcDur}</span>
          </div>
        </div>

        <div className="manual-dup-toolbar">
          <div className="input-with-icon" style={{ flex: 1 }}>
            <Search size={15} className="input-icon" />
            <input
              type="search"
              className="input-control"
              placeholder="Buscar formando ou arquivo..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="dj-segmented" role="group" aria-label="Filtro de local">
            <button
              type="button"
              className={`dj-seg-btn ${onlySameLocation ? 'active' : ''}`}
              onClick={() => setOnlySameLocation(true)}
            >
              {submission.location || 'Mesmo local'}
            </button>
            <button
              type="button"
              className={`dj-seg-btn ${!onlySameLocation ? 'active' : ''}`}
              onClick={() => setOnlySameLocation(false)}
            >
              Todos
            </button>
          </div>
        </div>

        <div className="manual-dup-list" role="listbox" aria-multiselectable="true">
          {candidates.length === 0 ? (
            <div className="manual-dup-empty">
              Nenhum outro formando encontrado neste filtro.
            </div>
          ) : (
            candidates.map((item) => {
              const idStr = String(item.id);
              const isChecked = selectedIds.includes(idStr);
              const name = item.student_name || item.studentName || 'Formando(a)';
              const file = item.download_filename || item.original_filename || 'Áudio enviado';
              const start = normalizeStartTimeDisplay(item.start_time || item.startTime) || '00:00';
              const dur =
                normalizeDurationDisplay(item.duration_formatted || item.durationFormatted) || '—';

              return (
                <button
                  key={idStr}
                  type="button"
                  role="option"
                  aria-selected={isChecked}
                  className={`manual-dup-item ${isChecked ? 'selected' : ''}`}
                  onClick={() => toggleId(idStr)}
                >
                  <span className={`manual-dup-check ${isChecked ? 'checked' : ''}`} aria-hidden="true">
                    {isChecked && <Check size={12} strokeWidth={3} />}
                  </span>
                  <div className="manual-dup-item-info">
                    <div className="manual-dup-item-name">
                      <span>{name}</span>
                      {!onlySameLocation && item.location && (
                        <span className="manual-dup-item-loc">{item.location}</span>
                      )}
                    </div>
                    <div className="manual-dup-item-meta">
                      <span>{file}</span>
                      <span>•</span>
                      <span>Início {start}</span>
                      <span>•</span>
                      <span>{dur}</span>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="modal-footer manual-dup-footer">
          <div className="manual-dup-footer-left">
            {selectedIds.length > 0 && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSelectedIds([])}
              >
                <Trash2 size={14} />
                <span>Limpar marcação</span>
              </button>
            )}
          </div>
          <div className="manual-dup-footer-right">
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onSave(submission, selectedIds)}
            >
              <Link2 size={14} />
              <span>
                {selectedIds.length > 0
                  ? `Salvar (${selectedIds.length} ${selectedIds.length === 1 ? 'vínculo' : 'vínculos'})`
                  : 'Salvar sem vínculo'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
