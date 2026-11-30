import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarX2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FolderOpen,
  GraduationCap,
  Info,
  MapPin,
  Music,
  Scissors,
  ShieldCheck,
  Upload
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  getCachedFormStatus,
  getFormStatus,
  getServiceMode,
  submitStudentSong
} from '../services/musicService.js';
import {
  buildProtocolCode,
  computeFileSha256,
  formatBytes,
  formatDateBR,
  formatDuration,
  formatPhoneBR,
  getFileExtension,
  inspectAudioPlayability,
  isValidPhoneBR,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  sanitizeFilenameBase,
  validateAudioFile
} from '../utils/audioUtils.js';

export default function StudentForm({ onOpenAdmin }) {
  const [location, setLocation] = useState(
    APP_CONFIG.locations.length === 1 ? APP_CONFIG.locations[0] : ''
  );
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [startTimeInput, setStartTimeInput] = useState('');
  const [previewCurrentSec, setPreviewCurrentSec] = useState(0);

  const [selectedFile, setSelectedFile] = useState(null);
  const [audioMeta, setAudioMeta] = useState(null); // { durationSeconds, durationFormatted }
  const [validatingAudio, setValidatingAudio] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '', stage: '' });
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const cachedStatus = getCachedFormStatus();
  const [submissionsOpen, setSubmissionsOpen] = useState(
    cachedStatus ? cachedStatus.submissionsOpen !== false : true
  );
  const [closedMessage, setClosedMessage] = useState(
    cachedStatus?.closedMessage ||
      'O prazo para envio das músicas foi encerrado pela comissão de formatura.'
  );

  const fileInputRef = useRef(null);
  const previewAudioRef = useRef(null);
  const precomputedShaRef = useRef({ file: null, promise: null });
  const mode = getServiceMode();

  // Revalida status em segundo plano sem travar a abertura instantânea do formulário
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const status = await getFormStatus();
        if (!active) return;
        setSubmissionsOpen(status.submissionsOpen !== false);
        if (status.closedMessage) setClosedMessage(status.closedMessage);
      } catch {
        // Se falhar a checagem inicial, mantém formulário visível e o servidor valida no envio
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const formatsLabel = APP_CONFIG.allowedExtensions
    .map((e) => e.replace('.', '').toUpperCase())
    .join(', ');

  const filenamePreview = studentName.trim()
    ? `${sanitizeFilenameBase(studentName)}${
        selectedFile ? getFileExtension(selectedFile.name) || '.mp3' : '.mp3'
      }`
    : '';

  const isHeavyFile =
    selectedFile &&
    (selectedFile.size > 10 * 1024 * 1024 || getFileExtension(selectedFile.name) === '.wav');

  async function handleFilePick(file) {
    setErrorMsg('');
    if (!file) return;

    const validation = validateAudioFile(file, APP_CONFIG);
    if (!validation.valid) {
      clearFile();
      setErrorMsg(validation.error);
      return;
    }

    setValidatingAudio(true);
    const playability = await inspectAudioPlayability(file);
    setValidatingAudio(false);

    if (!playability.valid) {
      clearFile();
      setErrorMsg(playability.error);
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(file);
    setAudioMeta({
      durationSeconds: playability.durationSeconds,
      durationFormatted: playability.durationFormatted
    });
    setPreviewCurrentSec(0);
    setPreviewUrl(URL.createObjectURL(file));

    // Pré-calcula o SHA-256 em segundo plano enquanto o formando preenche os demais campos
    precomputedShaRef.current = {
      file,
      promise: computeFileSha256(file).catch(() => '')
    };
  }

  function clearFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setSelectedFile(null);
    setAudioMeta(null);
    setPreviewCurrentSec(0);
    setStartTimeInput('');
    precomputedShaRef.current = { file: null, promise: null };
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function buildReceiptText(record) {
    const protocol = buildProtocolCode(record.id);
    const startDisplay = normalizeStartTimeDisplay(record.start_time) || 'Do início';
    const lines = [
      `Comprovante de Envio — ${APP_CONFIG.eventName}`,
      `Protocolo: ${protocol}`,
      `Formando: ${record.student_name}`,
      `Local / Pasta: ${record.location}`,
      `Arquivo: ${record.download_filename}`,
      `Duração: ${record.duration_formatted || '—'} | Início: ${startDisplay}`,
      `Enviado em: ${formatDateBR(record.created_at)}`
    ];
    return lines.join('\n');
  }

  async function handleCopyReceipt() {
    if (!submittedRecord) return;
    const text = buildReceiptText(submittedRecord);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2600);
    } catch {
      // fallback simples
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      setCopiedReceipt(true);
      setTimeout(() => setCopiedReceipt(false), 2600);
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!location) {
      setErrorMsg('Selecione o local da formatura (pasta onde sua música será salva).');
      return;
    }

    if (studentName.trim().length < 3) {
      setErrorMsg('Digite o nome completo do formando (mínimo 3 caracteres).');
      return;
    }

    if (!isValidPhoneBR(phone)) {
      setErrorMsg('Informe um número de telefone válido com DDD (10 ou 11 dígitos).');
      return;
    }

    if (!selectedFile || !audioMeta) {
      setErrorMsg('Anexe um arquivo de áudio válido da sua música antes de enviar.');
      return;
    }

    const parsedStart = parseStartTimeInput(startTimeInput, audioMeta.durationSeconds);
    if (!parsedStart.valid) {
      setErrorMsg(parsedStart.error);
      return;
    }

    setIsSubmitting(true);
    setProgress({ percent: 10, label: 'Validando áudio...', stage: 'preparing' });

    try {
      const precomputedSha256 =
        precomputedShaRef.current.file === selectedFile && precomputedShaRef.current.promise
          ? await precomputedShaRef.current.promise
          : '';

      const submission = await submitStudentSong({
        studentName,
        phone,
        location,
        file: selectedFile,
        durationSeconds: audioMeta.durationSeconds,
        durationFormatted: audioMeta.durationFormatted,
        startTime: parsedStart.formatted,
        precomputedSha256,
        onProgress: (percent, label, stage = 'uploading') => {
          setProgress({ percent, label: label || 'Enviando música...', stage });
        }
      });

      setSubmittedRecord(submission);
      setCopiedReceipt(false);
      setStudentName('');
      setPhone('');
      clearFile();
      setProgress({ percent: 0, label: '', stage: '' });
    } catch (err) {
      setProgress({ percent: 0, label: '', stage: '' });
      setErrorMsg(err?.message || 'Não foi possível enviar a música. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      {mode === 'demo' && (
        <div className="mode-banner">
          Modo demonstração local (arquivos salvos no navegador). Para salvar direto no Google Drive
          + Planilha, configure <code>VITE_APPS_SCRIPT_URL</code> no arquivo <code>.env</code>.
        </div>
      )}

      <main className="page-wrapper">
        <div className="form-container">
          <header className="hero-header">
            <div className="hero-icon">
              <GraduationCap size={22} />
            </div>
            <h1 className="hero-title">{APP_CONFIG.eventName}</h1>
            <p className="hero-subtitle">{APP_CONFIG.eventSubtitle}</p>
          </header>

          <section className="card">
            {errorMsg && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0 }} />
                <span>{errorMsg}</span>
              </div>
            )}

            {!submissionsOpen ? (
              <div className="closed-state">
                <div className="closed-icon">
                  <CalendarX2 size={34} />
                </div>
                <h2>Prazo de envio encerrado</h2>
                <p>{closedMessage}</p>
              </div>
            ) : submittedRecord ? (
              <div className="success-state">
                <div className="success-icon">
                  <CheckCircle2 size={36} />
                </div>
                <h2>Música recebida e verificada!</h2>
                <p>
                  Seu áudio foi salvo com integridade confirmada (SHA-256). Guarde ou copie seu
                  comprovante abaixo:
                </p>

                <div className="receipt-card">
                  <div className="receipt-row">
                    <span>Protocolo</span>
                    <strong className="receipt-protocol">
                      {buildProtocolCode(submittedRecord.id)}
                    </strong>
                  </div>
                  <div className="receipt-row">
                    <span>Formando</span>
                    <strong>{submittedRecord.student_name}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Local / Pasta</span>
                    <strong>{submittedRecord.location}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Arquivo</span>
                    <strong>{submittedRecord.download_filename}</strong>
                  </div>
                  <div className="receipt-row">
                    <span>Duração / Início</span>
                    <strong>
                      {submittedRecord.duration_formatted || '—'} •{' '}
                      {normalizeStartTimeDisplay(submittedRecord.start_time)
                        ? `A partir de ${normalizeStartTimeDisplay(submittedRecord.start_time)}`
                        : 'Do início'}
                    </strong>
                  </div>
                  <div className="receipt-row">
                    <span>Data / Hora</span>
                    <strong>{formatDateBR(submittedRecord.created_at)}</strong>
                  </div>
                </div>

                <div className="receipt-actions">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={handleCopyReceipt}
                  >
                    {copiedReceipt ? <Check size={16} /> : <Copy size={16} />}
                    <span>{copiedReceipt ? 'Comprovante copiado!' : 'Copiar comprovante'}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setSubmittedRecord(null);
                      setErrorMsg('');
                    }}
                  >
                    Enviar outra música
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                {/* Campo Local / Pasta */}
                <div className="field-group">
                  <label className="field-label" htmlFor="locationSelect">
                    <span>Local da formatura (Pasta)</span>
                    <span className="field-hint">Obrigatório</span>
                  </label>

                  {APP_CONFIG.locations.length <= 6 ? (
                    <div className="location-grid" role="radiogroup" aria-label="Local da formatura">
                      {APP_CONFIG.locations.map((loc) => {
                        const isActive = location === loc;
                        return (
                          <button
                            key={loc}
                            type="button"
                            role="radio"
                            aria-checked={isActive}
                            className={`location-option ${isActive ? 'active' : ''}`}
                            onClick={() => {
                              setLocation(loc);
                              setErrorMsg('');
                            }}
                          >
                            <MapPin size={17} />
                            <span>{loc}</span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <select
                      id="locationSelect"
                      className="input-control"
                      value={location}
                      onChange={(e) => {
                        setLocation(e.target.value);
                        setErrorMsg('');
                      }}
                      required
                    >
                      <option value="">Selecione o local...</option>
                      {APP_CONFIG.locations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                {/* Nome completo */}
                <div className="field-group">
                  <label className="field-label" htmlFor="studentName">
                    <span>Nome completo do formando</span>
                    <span className="field-hint">Obrigatório</span>
                  </label>
                  <input
                    id="studentName"
                    type="text"
                    className="input-control"
                    placeholder="Ex.: Maria Clara Oliveira"
                    autoComplete="name"
                    maxLength={120}
                    value={studentName}
                    onChange={(e) => {
                      setStudentName(e.target.value);
                      setErrorMsg('');
                    }}
                    required
                  />
                  {filenamePreview && (
                    <div className="filename-preview">
                      <FolderOpen size={14} />
                      <span>Será salvo em:</span>
                      <strong>
                        {location ? `${location} / ` : ''}
                        {filenamePreview}
                      </strong>
                    </div>
                  )}
                </div>

                {/* Telefone */}
                <div className="field-group">
                  <label className="field-label" htmlFor="studentPhone">
                    <span>Telefone / WhatsApp</span>
                    <span className="field-hint">Com DDD</span>
                  </label>
                  <input
                    id="studentPhone"
                    type="tel"
                    inputMode="numeric"
                    className="input-control"
                    placeholder="(77) 99999-9999"
                    autoComplete="tel"
                    maxLength={15}
                    value={phone}
                    onChange={(e) => {
                      setPhone(formatPhoneBR(e.target.value));
                      setErrorMsg('');
                    }}
                    required
                  />
                </div>

                {/* Upload da música */}
                <div className="field-group">
                  <label className="field-label" htmlFor="audioFile">
                    <span>Arquivo da música</span>
                    <span className="field-hint">
                      {formatsLabel} • até {APP_CONFIG.maxFileSizeMB} MB
                    </span>
                  </label>

                  {!selectedFile ? (
                    <div
                      className={`dropzone ${isDragging ? 'drag-over' : ''}`}
                      onDragEnter={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setIsDragging(true);
                      }}
                      onDragLeave={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        setIsDragging(false);
                        const dropped = e.dataTransfer?.files?.[0];
                        if (dropped) handleFilePick(dropped);
                      }}
                    >
                      <div className="dropzone-icon">
                        <Music size={24} />
                      </div>
                      <p className="dropzone-title">
                        {validatingAudio
                          ? 'Verificando se o áudio é reproduzível...'
                          : 'Toque para escolher ou arraste o áudio aqui'}
                      </p>
                      <p className="dropzone-sub">
                        Verificação automática contra arquivos corrompidos
                      </p>
                      <input
                        ref={fileInputRef}
                        id="audioFile"
                        type="file"
                        accept=".mp3,.wav,.m4a,.ogg,audio/*"
                        disabled={validatingAudio}
                        onChange={(e) => {
                          const picked = e.target.files?.[0];
                          if (picked) handleFilePick(picked);
                        }}
                      />
                    </div>
                  ) : (
                    <div className="file-selected-card">
                      <div className="file-selected-top">
                        <div className="file-meta">
                          <div className="file-name">{selectedFile.name}</div>
                          <div className="file-size-row">
                            <span>{formatBytes(selectedFile.size)}</span>
                            {audioMeta?.durationFormatted && (
                              <span className="inline-meta-chip">
                                <Clock size={12} />
                                {audioMeta.durationFormatted}
                              </span>
                            )}
                            <span className="verified-chip">
                              <ShieldCheck size={13} />
                              Áudio verificado
                            </span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={clearFile}
                          disabled={isSubmitting}
                        >
                          Trocar
                        </button>
                      </div>

                      {previewUrl && (
                        <audio
                          ref={previewAudioRef}
                          className="audio-preview"
                          src={previewUrl}
                          controls
                          preload="metadata"
                          onTimeUpdate={(e) =>
                            setPreviewCurrentSec(Math.floor(e.currentTarget.currentTime || 0))
                          }
                        />
                      )}

                      {isHeavyFile && (
                        <div className="heavy-file-tip">
                          <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
                          <span>
                            Arquivo grande ({formatBytes(selectedFile.size)}): o envio pode levar
                            alguns segundos extras. Se preferir mais rapidez, use formato{' '}
                            <strong>.MP3</strong>.
                          </span>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Campo opcional: Minuto de entrada */}
                <div className="field-group">
                  <label className="field-label" htmlFor="startTimeInput">
                    <span>Minuto de entrada da música</span>
                    <span className="field-hint">Opcional</span>
                  </label>
                  <div className="start-time-row">
                    <input
                      id="startTimeInput"
                      type="text"
                      className="input-control"
                      placeholder="Ex.: 0:45 (deixe em branco para tocar do início)"
                      maxLength={8}
                      value={startTimeInput}
                      onChange={(e) => {
                        setStartTimeInput(e.target.value);
                        setErrorMsg('');
                      }}
                    />
                    {selectedFile && previewCurrentSec > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        title="Preencher com o minuto atual do player acima"
                        onClick={() => {
                          setStartTimeInput(formatDuration(previewCurrentSec));
                          setErrorMsg('');
                        }}
                      >
                        <Scissors size={13} />
                        <span>Usar {formatDuration(previewCurrentSec)}</span>
                      </button>
                    )}
                  </div>
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-block"
                  disabled={isSubmitting || validatingAudio}
                >
                  <Upload size={18} />
                  <span>{isSubmitting ? 'Enviando e verificando...' : 'Enviar Minha Música'}</span>
                </button>

                {isSubmitting && (
                  <div className="progress-wrapper">
                    <div className="progress-header">
                      <span>{progress.label}</span>
                      <span>{Math.round(progress.percent)}%</span>
                    </div>
                    <div className="progress-track">
                      <div
                        className={`progress-bar ${progress.stage === 'processing' ? 'processing' : ''}`}
                        style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
                      />
                    </div>
                    <p className="progress-tip">
                      Não feche esta página até aparecer a confirmação — áudios maiores podem levar
                      alguns segundos.
                    </p>
                  </div>
                )}
              </form>
            )}
          </section>

          <footer className="page-footer">
            <a
              href="#/admin"
              onClick={(e) => {
                e.preventDefault();
                onOpenAdmin();
              }}
            >
              Área do Organizador (Painel Admin)
            </a>
          </footer>
        </div>
      </main>
    </>
  );
}
