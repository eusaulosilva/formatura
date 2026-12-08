import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  Pencil,
  Play,
  RefreshCw,
  Scissors,
  Search,
  X
} from 'lucide-react';
import { APP_CONFIG } from '../../config.js';
import {
  checkProtocolStatus,
  isLocationOpenAt,
  replaceStudentSong,
  updateStudentStartTime
} from '../../services/musicService.js';
import { compressAudioFileForFastUpload, shouldAutoOptimizeAudio } from '../../utils/mp3Compressor.js';
import {
  computeFileSha256,
  extractEmbeddedAudioTitle,
  formatDateBR,
  formatDuration,
  formatPhoneBR,
  getFileExtension,
  inspectAudioPlayability,
  isGenericAudioFilename,
  isValidPhoneBR,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  validateAudioFile
} from '../../utils/audioUtils.js';

export default function LookupAndEditTab({
  siteSettings,
  nowMs,
  acceptAttr,
  onEditActiveChange
}) {
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResults, setLookupResults] = useState(null);
  const [lookupSuccessMsg, setLookupSuccessMsg] = useState('');

  const [editTarget, setEditTarget] = useState(null);
  const [editActionMode, setEditActionMode] = useState('start_only');
  const [editPhone, setEditPhone] = useState('');
  const [editStartMode, setEditStartMode] = useState('beginning');
  const [editStartInput, setEditStartInput] = useState('');
  const [editFile, setEditFile] = useState(null);
  const [editAudioMeta, setEditAudioMeta] = useState(null);
  const [editValidating, setEditValidating] = useState(false);
  const [editPreviewUrl, setEditPreviewUrl] = useState('');
  const [editPreviewSec, setEditPreviewSec] = useState(0);
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editProgress, setEditProgress] = useState({ percent: 0, label: '' });
  const [editError, setEditError] = useState('');
  const [editDupWarning, setEditDupWarning] = useState(null);

  const editAudioRef = useRef(null);
  const editShaRef = useRef({ file: null, promise: null });

  useEffect(() => {
    onEditActiveChange?.(editSubmitting);
  }, [editSubmitting, onEditActiveChange]);

  useEffect(() => {
    return () => {
      if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    };
  }, [editPreviewUrl]);

  function closeEditPanel() {
    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setEditPreviewUrl('');
    setEditTarget(null);
    setEditFile(null);
    setEditAudioMeta(null);
    setEditError('');
    setEditDupWarning(null);
    setEditProgress({ percent: 0, label: '' });
  }

  async function handleLookupSubmit(event) {
    event.preventDefault();
    setLookupError('');
    setLookupSuccessMsg('');
    closeEditPanel();
    setLookupResults(null);
    setLookupLoading(true);
    try {
      const matches = await checkProtocolStatus(lookupQuery);
      setLookupResults(matches);
    } catch (err) {
      setLookupError(err?.message || 'Erro ao consultar status.');
    } finally {
      setLookupLoading(false);
    }
  }

  function openEditPanel(item) {
    setLookupSuccessMsg('');
    setEditError('');
    setEditDupWarning(null);
    setEditTarget(item);
    setEditActionMode('start_only');

    const queryDigits = lookupQuery.replace(/\D/g, '');
    if (queryDigits.length === 10 || queryDigits.length === 11) {
      setEditPhone(formatPhoneBR(queryDigits));
    } else if (queryDigits.length >= 12 && queryDigits.startsWith('55')) {
      setEditPhone(formatPhoneBR(queryDigits.slice(2)));
    } else {
      setEditPhone('');
    }

    const existingStart = normalizeStartTimeDisplay(item.start_time);
    if (existingStart) {
      setEditStartMode('custom');
      setEditStartInput(existingStart);
    } else {
      setEditStartMode('beginning');
      setEditStartInput('');
    }

    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setEditPreviewUrl('');
    setEditFile(null);
    setEditAudioMeta(null);
    setEditPreviewSec(0);
    editShaRef.current = { file: null, promise: null };
  }

  async function handleEditFilePick(file) {
    setEditError('');
    setEditDupWarning(null);
    if (!file) return;

    const validation = validateAudioFile(file, APP_CONFIG);
    if (!validation.valid) {
      setEditFile(null);
      setEditAudioMeta(null);
      setEditError(validation.error);
      return;
    }

    setEditValidating(true);
    const [playability, embeddedTitle] = await Promise.all([
      inspectAudioPlayability(file),
      extractEmbeddedAudioTitle(file)
    ]);
    setEditValidating(false);

    if (!playability.valid) {
      setEditFile(null);
      setEditAudioMeta(null);
      setEditError(playability.error);
      return;
    }

    if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    setEditFile(file);
    setEditAudioMeta({
      durationSeconds: playability.durationSeconds,
      durationFormatted: playability.durationFormatted,
      canPreviewNatively: playability.canPreviewNatively !== false,
      embeddedTitle: embeddedTitle || ''
    });
    setEditPreviewSec(0);
    setEditPreviewUrl(URL.createObjectURL(file));
    editShaRef.current = {
      file,
      promise: computeFileSha256(file).catch(() => '')
    };
  }

  async function executeLookupEditSave(confirmClassDuplicate = false) {
    if (!editTarget) return;
    setEditError('');
    if (!confirmClassDuplicate) setEditDupWarning(null);

    if (!isValidPhoneBR(editPhone)) {
      setEditError('Confirme o telefone com DDD usado quando você enviou a música.');
      return;
    }

    let finalStart = '';
    if (editStartMode === 'custom') {
      if (!editStartInput.trim()) {
        setEditError('Informe o minuto (ex.: 0:45) ou marque "Começar do início".');
        return;
      }
      const maxDur = editActionMode === 'replace_audio' ? editAudioMeta?.durationSeconds || 0 : 0;
      const parsed = parseStartTimeInput(editStartInput, maxDur);
      if (!parsed.valid) {
        setEditError(parsed.error);
        return;
      }
      if (parsed.seconds <= 0) {
        setEditError('Para 00:00, escolha "Começar do início".');
        return;
      }
      finalStart = parsed.formatted;
    }

    if (editActionMode === 'replace_audio' && (!editFile || !editAudioMeta)) {
      setEditError('Selecione o novo arquivo de música para substituir o anterior.');
      return;
    }

    setEditDupWarning(null);
    setEditSubmitting(true);
    setEditProgress({ percent: 12, label: 'Salvando alteração...' });

    try {
      let updated;
      if (editActionMode === 'start_only') {
        updated = await updateStudentStartTime({
          id: editTarget.id,
          protocol: editTarget.protocol,
          phone: editPhone,
          startTime: finalStart
        });
      } else {
        let fileToReplace = editFile;
        if (shouldAutoOptimizeAudio(editFile)) {
          setEditProgress({ percent: 14, label: 'Preparando áudio em qualidade padrão...' });
          const optRes = await compressAudioFileForFastUpload(editFile);
          if (optRes.wasCompressed && optRes.file) {
            fileToReplace = optRes.file;
          }
        }

        const preSha =
          editShaRef.current.file === fileToReplace && editShaRef.current.promise
            ? await editShaRef.current.promise
            : await computeFileSha256(fileToReplace).catch(() => '');

        const ext = getFileExtension(editFile.name) || '.mp3';
        const resolvedName =
          editAudioMeta?.embeddedTitle && isGenericAudioFilename(editFile.name)
            ? `${editAudioMeta.embeddedTitle}${ext}`
            : editFile.name;

        updated = await replaceStudentSong({
          id: editTarget.id,
          protocol: editTarget.protocol,
          phone: editPhone,
          file: fileToReplace,
          originalDisplayFilename: resolvedName,
          durationSeconds: editAudioMeta.durationSeconds,
          durationFormatted: editAudioMeta.durationFormatted,
          startTime: finalStart,
          precomputedSha256: preSha,
          confirmClassDuplicate,
          onProgress: (percent, label) => setEditProgress({ percent, label })
        });
      }

      setLookupResults((prev) =>
        (prev || []).map((it) =>
          it.protocol === editTarget.protocol
            ? {
                ...it,
                id: updated.id || it.id,
                download_filename: updated.download_filename || it.download_filename,
                original_filename: updated.original_filename || it.original_filename,
                duration_formatted: updated.duration_formatted || it.duration_formatted,
                start_time: updated.start_time,
                reviewed: false,
                created_at: updated.created_at || it.created_at
              }
            : it
        )
      );
      setLookupSuccessMsg(
        editActionMode === 'replace_audio'
          ? 'Música substituída com sucesso! Seu número de protocolo continua o mesmo.'
          : 'Minuto de início atualizado com sucesso!'
      );
      closeEditPanel();
    } catch (err) {
      if (err?.code === 'CLASS_DUPLICATE') {
        setEditDupWarning({
          matchedStudent: err.matchedStudent,
          matchedSong: err.matchedSong
        });
      } else {
        setEditError(err?.message || 'Não foi possível salvar a alteração.');
      }
    } finally {
      setEditSubmitting(false);
      setEditProgress({ percent: 0, label: '' });
    }
  }

  return (
    <div>
      <h2 className="lookup-title">Consultar status do seu envio</h2>
      <p className="lookup-sub">
        Digite o código de protocolo (ex.: <strong>#A1B2C3D4</strong>) ou o telefone informado no
        envio.
      </p>

      {lookupError && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} style={{ flexShrink: 0 }} />
          <span>{lookupError}</span>
        </div>
      )}

      {lookupSuccessMsg && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
          <span>{lookupSuccessMsg}</span>
        </div>
      )}

      <form className="lookup-form" onSubmit={handleLookupSubmit}>
        <input
          id="lookupQueryInput"
          type="text"
          aria-label="Código de protocolo ou telefone com DDD"
          className="input-control"
          placeholder="Ex.: #A1B2C3D4 ou (77) 99999-9999"
          value={lookupQuery}
          onChange={(e) => setLookupQuery(e.target.value)}
          required
        />
        <button type="submit" className="btn btn-primary" disabled={lookupLoading}>
          <Search size={16} />
          <span>{lookupLoading ? 'Buscando...' : 'Consultar'}</span>
        </button>
      </form>

      {lookupResults !== null && (
        <div className="lookup-results">
          {lookupResults.length === 0 ? (
            <div className="lookup-empty">
              Nenhum envio encontrado para "{lookupQuery}". Confira o protocolo ou número digitado.
            </div>
          ) : (
            lookupResults.map((item) => {
              const dur = normalizeDurationDisplay(item.duration_formatted);
              const start = normalizeStartTimeDisplay(item.start_time) || 'Do início';
              const canStudentEdit = isLocationOpenAt(siteSettings, item.location, nowMs);
              const isEditingThis = editTarget?.protocol === item.protocol;
              const editParsedStart = parseStartTimeInput(
                editStartInput,
                editActionMode === 'replace_audio' ? editAudioMeta?.durationSeconds || 0 : 0
              );

              return (
                <div className="receipt-card" key={`${item.protocol}-${item.created_at}`}>
                  <div className="lookup-status-top">
                    <span className="receipt-protocol">{item.protocol}</span>
                    {item.reviewed ? (
                      <span className="verified-chip">
                        <CheckCircle2 size={13} />
                        Conferida pela organização
                      </span>
                    ) : (
                      <span className="pending-chip">
                        <Clock size={12} />
                        Recebida • aguardando conferência
                      </span>
                    )}
                  </div>
                  <div className="receipt-row">
                    <span>Formando</span>
                    <strong>{item.student_name}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Local / Pasta</span>
                    <strong>{item.location}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Arquivo</span>
                    <strong>{item.download_filename}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Duração / Início</span>
                    <strong>
                      {dur} • {start}
                    </strong>
                  </div>
                  <div className="receipt-row">
                    <span>Enviado em</span>
                    <strong>{formatDateBR(item.created_at)}</strong>
                  </div>

                  <div className="lookup-card-footer">
                    {canStudentEdit ? (
                      !isEditingThis ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => openEditPanel(item)}
                        >
                          <Pencil size={14} />
                          <span>Alterar minuto ou trocar música</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={closeEditPanel}
                          disabled={editSubmitting}
                        >
                          <X size={14} />
                          <span>Cancelar edição</span>
                        </button>
                      )
                    ) : (
                      <span className="lookup-locked-hint">
                        <Lock size={12} />
                        Prazo de alterações encerrado para {item.location}
                      </span>
                    )}
                  </div>

                  {isEditingThis && (
                    <div className="student-edit-panel">
                      <div className="start-mode-grid" style={{ marginBottom: 12 }}>
                        <button
                          type="button"
                          className={`start-mode-option ${editActionMode === 'start_only' ? 'active' : ''}`}
                          onClick={() => {
                            setEditActionMode('start_only');
                            setEditError('');
                            setEditDupWarning(null);
                          }}
                        >
                          <Scissors size={14} />
                          <span>Só mudar minuto</span>
                        </button>
                        <button
                          type="button"
                          className={`start-mode-option ${editActionMode === 'replace_audio' ? 'active' : ''}`}
                          onClick={() => {
                            setEditActionMode('replace_audio');
                            setEditError('');
                            setEditDupWarning(null);
                          }}
                        >
                          <RefreshCw size={14} />
                          <span>Trocar música</span>
                        </button>
                      </div>

                      {editError && (
                        <div className="alert alert-error" style={{ marginBottom: 12 }}>
                          <AlertCircle size={16} style={{ flexShrink: 0 }} />
                          <span>{editError}</span>
                        </div>
                      )}

                      {editDupWarning && (
                        <div className="class-dup-warning-box" style={{ marginBottom: 12 }}>
                          <div className="class-dup-header">
                            <AlertTriangle size={17} />
                            <strong>Música já escolhida na turma ({item.location})</strong>
                          </div>
                          <p>
                            Esta música já foi enviada anteriormente na turma ({item.location}). Deseja escolher outra
                            ou substituir mesmo assim?
                          </p>
                          <div className="class-dup-actions">
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => {
                                setEditDupWarning(null);
                                setEditFile(null);
                                setEditAudioMeta(null);
                              }}
                            >
                              Escolher outra
                            </button>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => executeLookupEditSave(true)}
                            >
                              Substituir mesmo assim
                            </button>
                          </div>
                        </div>
                      )}

                      <div className="field-group" style={{ marginBottom: 12 }}>
                        <label className="field-label" htmlFor="editConfirmPhone">
                          <span>Confirme seu telefone (segurança)</span>
                          <span className="field-hint">Com DDD</span>
                        </label>
                        <input
                          id="editConfirmPhone"
                          type="tel"
                          inputMode="numeric"
                          className="input-control"
                          placeholder="(77) 99999-9999"
                          maxLength={15}
                          value={editPhone}
                          onChange={(e) => setEditPhone(formatPhoneBR(e.target.value))}
                        />
                      </div>

                      {editActionMode === 'replace_audio' && (
                        <div className="field-group" style={{ marginBottom: 12 }}>
                          <label className="field-label" htmlFor="editReplaceAudioFile">
                            <span>Nova música</span>
                            <span className="field-hint">Substitui o arquivo anterior</span>
                          </label>
                          <input
                            id="editReplaceAudioFile"
                            type="file"
                            className="input-control"
                            accept={acceptAttr}
                            disabled={editValidating || editSubmitting}
                            onChange={(e) => {
                              const picked = e.target.files?.[0];
                              if (picked) handleEditFilePick(picked);
                            }}
                          />
                          {editValidating && (
                            <p className="field-hint" style={{ marginTop: 6 }}>
                              Verificando áudio...
                            </p>
                          )}
                          {editFile && editPreviewUrl && editAudioMeta?.canPreviewNatively !== false && (
                            <div style={{ marginTop: 8 }}>
                              <audio
                                ref={editAudioRef}
                                className="audio-preview"
                                src={editPreviewUrl}
                                controls
                                preload="metadata"
                                onTimeUpdate={(e) =>
                                  setEditPreviewSec(Math.floor(e.currentTarget.currentTime || 0))
                                }
                              />
                            </div>
                          )}
                          {editFile && editAudioMeta?.canPreviewNatively === false && (
                            <div className="heavy-file-tip" style={{ marginTop: 8 }}>
                              <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                              <span>
                                Arquivo válido! Prévia indisponível neste navegador, mas a
                                substituição funcionará normalmente.
                              </span>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="field-group" style={{ marginBottom: 12 }}>
                        <div className="field-label" id="editStartModeLabel">
                          <span>Onde a música deve começar?</span>
                        </div>
                        <div
                          className="start-mode-grid"
                          role="radiogroup"
                          aria-labelledby="editStartModeLabel"
                        >
                          <button
                            type="button"
                            className={`start-mode-option ${editStartMode === 'beginning' ? 'active' : ''}`}
                            onClick={() => {
                              setEditStartMode('beginning');
                              setEditStartInput('');
                            }}
                          >
                            <Play size={14} />
                            <span>Do início (00:00)</span>
                          </button>
                          <button
                            type="button"
                            className={`start-mode-option ${editStartMode === 'custom' ? 'active' : ''}`}
                            onClick={() => {
                              setEditStartMode('custom');
                              if (!editStartInput && editPreviewSec > 0) {
                                setEditStartInput(formatDuration(editPreviewSec));
                              }
                            }}
                          >
                            <Scissors size={14} />
                            <span>Escolher minuto</span>
                          </button>
                        </div>

                        {editStartMode === 'custom' && (
                          <div className="start-time-row" style={{ marginTop: 8 }}>
                            <input
                              id="editStartTimeInput"
                              type="text"
                              aria-label="Minuto de início da música"
                              className="input-control"
                              placeholder="Ex.: 0:45"
                              maxLength={8}
                              value={editStartInput}
                              onChange={(e) => setEditStartInput(e.target.value)}
                            />
                            {editFile && editPreviewSec > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => setEditStartInput(formatDuration(editPreviewSec))}
                              >
                                Usar {formatDuration(editPreviewSec)}
                              </button>
                            )}
                            {editFile && editParsedStart.valid && editParsedStart.seconds > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() => {
                                  if (editAudioRef.current) {
                                    editAudioRef.current.currentTime = editParsedStart.seconds;
                                    editAudioRef.current.play().catch(() => {});
                                  }
                                }}
                              >
                                Testar
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        className="btn btn-primary btn-block"
                        disabled={editSubmitting || editValidating}
                        onClick={() => executeLookupEditSave(false)}
                      >
                        {editSubmitting
                          ? editProgress.label || 'Salvando...'
                          : editActionMode === 'replace_audio'
                            ? 'Confirmar Substituição de Música'
                            : 'Salvar Novo Minuto de Início'}
                      </button>

                      {editSubmitting && editActionMode === 'replace_audio' && (
                        <div className="progress-wrapper" style={{ marginTop: 10 }}>
                          <div className="progress-header">
                            <span>{editProgress.label || 'Enviando...'}</span>
                            <span>{Math.round(editProgress.percent)}%</span>
                          </div>
                          <div className="progress-track">
                            <div
                              className="progress-bar"
                              style={{
                                width: `${Math.min(100, Math.max(0, editProgress.percent))}%`
                              }}
                            />
                          </div>
                          <p className="progress-tip">
                            Mantenha a tela acesa e não feche o celular até concluir.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
