import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CalendarClock,
  CalendarX2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  FolderOpen,
  GraduationCap,
  Info,
  Lock,
  MapPin,
  Music,
  Play,
  Scissors,
  Search,
  ShieldCheck,
  Upload
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  checkProtocolStatus,
  getCachedFormStatus,
  getEffectiveDeadlineForLocation,
  getFormStatus,
  getServiceMode,
  isLocationOpenAt,
  submitStudentSong
} from '../services/musicService.js';
import {
  buildProtocolCode,
  computeFileSha256,
  formatBytes,
  formatCountdownBR,
  formatDateBR,
  formatDuration,
  formatPhoneBR,
  getFileExtension,
  inspectAudioPlayability,
  isValidPhoneBR,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  sanitizeFilenameBase,
  validateAudioFile
} from '../utils/audioUtils.js';

export default function StudentForm({ onOpenAdmin }) {
  const initialSettings = getCachedFormStatus();
  const [siteSettings, setSiteSettings] = useState({
    eventName: initialSettings?.eventName || APP_CONFIG.eventName,
    eventSubtitle: initialSettings?.eventSubtitle || APP_CONFIG.eventSubtitle,
    logoUrl: initialSettings?.logoUrl || '',
    locations:
      initialSettings?.locations?.length > 0 ? initialSettings.locations : APP_CONFIG.locations,
    submissionsOpen: initialSettings ? initialSettings.submissionsOpen !== false : true,
    effectiveOpen: initialSettings ? initialSettings.effectiveOpen !== false : true,
    deadlineAt: initialSettings?.deadlineAt || '',
    locationDeadlines: initialSettings?.locationDeadlines || {},
    closedLocations: initialSettings?.closedLocations || [],
    closedMessage:
      initialSettings?.closedMessage ||
      'O prazo para envio das músicas foi encerrado pela comissão de formatura.'
  });

  const [nowMs, setNowMs] = useState(() => Date.now());
  const [activeTab, setActiveTab] = useState('send'); // 'send' | 'lookup'

  // Estado do formulário de envio
  const [location, setLocation] = useState(() =>
    siteSettings.locations.length === 1 ? siteSettings.locations[0] : ''
  );
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [startMode, setStartMode] = useState('beginning'); // 'beginning' | 'custom'
  const [startTimeInput, setStartTimeInput] = useState('');
  const [previewCurrentSec, setPreviewCurrentSec] = useState(0);

  const [selectedFile, setSelectedFile] = useState(null);
  const [audioMeta, setAudioMeta] = useState(null);
  const [validatingAudio, setValidatingAudio] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  const [errorMsg, setErrorMsg] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '', stage: '' });
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Estado da consulta de protocolo/telefone
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResults, setLookupResults] = useState(null);

  const fileInputRef = useRef(null);
  const previewAudioRef = useRef(null);
  const precomputedShaRef = useRef({ file: null, promise: null });
  const mode = getServiceMode();

  // Revalida configurações e status em segundo plano sem bloquear a abertura
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const fresh = await getFormStatus();
        if (!active) return;
        setSiteSettings(fresh);
        document.title = `Envio de Música — ${fresh.eventName}`;
        if (fresh.locations.length === 1) {
          setLocation(fresh.locations[0]);
        }
      } catch {
        // Mantém fallback local/cache
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Relógio da contagem regressiva quando houver prazo geral ou por local configurado
  const hasAnyDeadline =
    Boolean(siteSettings.deadlineAt) ||
    Object.values(siteSettings.locationDeadlines || {}).some(Boolean);

  // Relógio adaptativo: atualiza a cada 30s quando faltam horas/dias (economiza bateria/CPU)
  // e a cada 1s apenas na hora final da contagem regressiva
  useEffect(() => {
    if (!hasAnyDeadline) return undefined;
    const allDeadlines = [
      siteSettings.deadlineAt,
      ...Object.values(siteSettings.locationDeadlines || {})
    ]
      .map((d) => (d ? new Date(d).getTime() : NaN))
      .filter((ms) => !Number.isNaN(ms) && ms > Date.now());

    const nearestDiff =
      allDeadlines.length > 0 ? Math.min(...allDeadlines) - Date.now() : Infinity;
    const tickMs = nearestDiff <= 3600 * 1000 ? 1000 : 30000;

    const interval = setInterval(() => setNowMs(Date.now()), tickMs);
    return () => clearInterval(interval);
  }, [hasAnyDeadline, siteSettings.deadlineAt, siteSettings.locationDeadlines]);

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  const openLocations = siteSettings.locations.filter((loc) =>
    isLocationOpenAt(siteSettings, loc, nowMs)
  );
  const isOpenNow = siteSettings.submissionsOpen && openLocations.length > 0;

  // Se o local selecionado vencer enquanto o aluno está na tela, limpa seleção
  useEffect(() => {
    if (location && !isLocationOpenAt(siteSettings, location, nowMs)) {
      setLocation('');
    }
  }, [location, siteSettings, nowMs]);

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

  const parsedStartPreview = parseStartTimeInput(
    startTimeInput,
    audioMeta?.durationSeconds || 0
  );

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
    setStartMode('beginning');
    setStartTimeInput('');
    precomputedShaRef.current = { file: null, promise: null };
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function handleTestStartPoint() {
    if (!previewAudioRef.current || !parsedStartPreview.valid) return;
    previewAudioRef.current.currentTime = parsedStartPreview.seconds || 0;
    previewAudioRef.current.play().catch(() => {});
  }

  function buildReceiptText(record) {
    const protocol = buildProtocolCode(record.id);
    const startDisplay = normalizeStartTimeDisplay(record.start_time) || 'Do início';
    const lines = [
      `Comprovante de Envio — ${siteSettings.eventName}`,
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
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedReceipt(true);
    setTimeout(() => setCopiedReceipt(false), 2600);
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setErrorMsg('');

    if (!location) {
      setErrorMsg('Selecione o local da formatura (pasta onde sua música será salva).');
      return;
    }

    if (!isLocationOpenAt(siteSettings, location, Date.now())) {
      setErrorMsg(`O prazo para envio das músicas de ${location} foi encerrado.`);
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

    let finalStartFormatted = '';
    if (startMode === 'custom') {
      if (!startTimeInput.trim()) {
        setErrorMsg('Informe o minuto de entrada da música (ex.: 0:45) ou escolha "Começar do início".');
        return;
      }
      const parsedStart = parseStartTimeInput(startTimeInput, audioMeta.durationSeconds);
      if (!parsedStart.valid) {
        setErrorMsg(parsedStart.error);
        return;
      }
      if (parsedStart.seconds <= 0) {
        setErrorMsg('Para começar em 00:00, selecione a opção "Começar do início".');
        return;
      }
      finalStartFormatted = parsedStart.formatted;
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
        startTime: finalStartFormatted,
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

  async function handleLookupSubmit(event) {
    event.preventDefault();
    setLookupError('');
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
            {siteSettings.logoUrl ? (
              <div className="hero-logo-wrap">
                <img
                  src={siteSettings.logoUrl}
                  alt={siteSettings.eventName}
                  className="hero-logo-img"
                />
              </div>
            ) : (
              <div className="hero-icon">
                <GraduationCap size={24} />
              </div>
            )}
            <h1 className="hero-title">{siteSettings.eventName}</h1>
            <p className="hero-subtitle">{siteSettings.eventSubtitle}</p>
          </header>

          {/* Navegação segmentada limpa: Enviar música | Consultar envio */}
          <div className="public-tabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'send'}
              className={`public-tab ${activeTab === 'send' ? 'active' : ''}`}
              onClick={() => setActiveTab('send')}
            >
              <Upload size={15} />
              <span>Enviar música</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'lookup'}
              className={`public-tab ${activeTab === 'lookup' ? 'active' : ''}`}
              onClick={() => setActiveTab('lookup')}
            >
              <Search size={15} />
              <span>Consultar envio</span>
            </button>
          </div>

          <section className="card">
            {activeTab === 'lookup' ? (
              <div>
                <h2 className="lookup-title">Consultar status do seu envio</h2>
                <p className="lookup-sub">
                  Digite o código de protocolo (ex.: <strong>#A1B2C3D4</strong>) ou o telefone
                  informado no envio.
                </p>

                {lookupError && (
                  <div className="alert alert-error" role="alert">
                    <AlertCircle size={18} style={{ flexShrink: 0 }} />
                    <span>{lookupError}</span>
                  </div>
                )}

                <form className="lookup-form" onSubmit={handleLookupSubmit}>
                  <input
                    type="text"
                    className="input-control"
                    placeholder="Ex.: #A1B2C3D4 ou (77) 99999-9999"
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    required
                  />
                  <button
                    type="submit"
                    className="btn btn-primary"
                    disabled={lookupLoading}
                  >
                    <Search size={16} />
                    <span>{lookupLoading ? 'Buscando...' : 'Consultar'}</span>
                  </button>
                </form>

                {lookupResults !== null && (
                  <div className="lookup-results">
                    {lookupResults.length === 0 ? (
                      <div className="lookup-empty">
                        Nenhum envio encontrado para "{lookupQuery}". Confira o protocolo ou número
                        digitado.
                      </div>
                    ) : (
                      lookupResults.map((item) => {
                        const dur = normalizeDurationDisplay(item.duration_formatted);
                        const start = normalizeStartTimeDisplay(item.start_time) || 'Do início';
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
                          </div>
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                {errorMsg && (
                  <div className="alert alert-error" role="alert">
                    <AlertCircle size={18} style={{ flexShrink: 0 }} />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {!siteSettings.submissionsOpen ? (
                  <div className="closed-state">
                    <div className="closed-icon">
                      <CalendarX2 size={34} />
                    </div>
                    <h2>Prazo de envio encerrado</h2>
                    <p>{siteSettings.closedMessage}</p>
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
                        <span>
                          {copiedReceipt ? 'Comprovante copiado!' : 'Copiar comprovante'}
                        </span>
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
                    {/* Instruções rápidas e organizadas */}
                    <div className="instructions-box">
                      <div className="instructions-header">
                        <div className="instructions-title">
                          <Info size={15} />
                          <span>Instruções rápidas</span>
                        </div>
                        <a
                          href="https://mp3cut.net/pt/"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="mp3cut-pill"
                        >
                          <Scissors size={12} />
                          <span>Cortar no MP3Cut</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>
                      <div className="instructions-grid">
                        <div className="instruction-item">
                          <span className="instruction-num">1</span>
                          <span>Respeite o prazo de fechamento do seu local abaixo.</span>
                        </div>
                        <div className="instruction-item">
                          <span className="instruction-num">2</span>
                          <span>
                            Envie já cortada ou envie inteira indicando o minuto de início.
                          </span>
                        </div>
                        <div className="instruction-item">
                          <span className="instruction-num">3</span>
                          <span>Combine no grupo da turma para não repetir músicas.</span>
                        </div>
                      </div>
                    </div>

                    {/* Campo Local / Pasta — cartões espaçosos e responsivos */}
                    <div className="field-group">
                      <label className="field-label" htmlFor="locationSelect">
                        <span>Local da formatura</span>
                        <span className="field-hint">Obrigatório</span>
                      </label>

                      {siteSettings.locations.length <= 6 ? (
                        <div
                          className="location-grid"
                          role="radiogroup"
                          aria-label="Local da formatura"
                        >
                          {siteSettings.locations.map((loc) => {
                            const isActive = location === loc;
                            const locOpen = isLocationOpenAt(siteSettings, loc, nowMs);
                            const locDl = getEffectiveDeadlineForLocation(siteSettings, loc);
                            const locCd = locDl ? formatCountdownBR(locDl, nowMs) : null;
                            return (
                              <button
                                key={loc}
                                type="button"
                                role="radio"
                                aria-checked={isActive}
                                disabled={!locOpen}
                                className={`location-option ${isActive ? 'active' : ''} ${!locOpen ? 'closed' : ''}`}
                                onClick={() => {
                                  if (!locOpen) return;
                                  setLocation(loc);
                                  setErrorMsg('');
                                }}
                              >
                                <span
                                  className={`location-pin-box ${isActive ? 'active' : ''} ${!locOpen ? 'closed' : ''}`}
                                  aria-hidden="true"
                                >
                                  {locOpen ? <MapPin size={17} /> : <Lock size={15} />}
                                </span>

                                <div className="location-card-body">
                                  <div className="location-card-top">
                                    <span className="location-card-title">{loc}</span>
                                    <span
                                      className={`location-status-badge ${locOpen ? 'open' : 'closed'}`}
                                    >
                                      {locOpen ? 'Aberto' : 'Encerrado'}
                                    </span>
                                  </div>

                                  <div className={`location-option-sub ${!locOpen ? 'closed' : ''}`}>
                                    {!locOpen ? (
                                      locDl ? (
                                        <span>Encerrado em {formatDateBR(locDl)}</span>
                                      ) : (
                                        <span>Envios encerrados</span>
                                      )
                                    ) : locDl ? (
                                      <>
                                        <span>
                                          Até <strong>{formatDateBR(locDl)}</strong>
                                        </span>
                                        {locCd && !locCd.expired && (
                                          <span className="location-countdown-tag">
                                            Restam {locCd.text}
                                          </span>
                                        )}
                                      </>
                                    ) : (
                                      <span>Envios liberados</span>
                                    )}
                                  </div>
                                </div>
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
                          {siteSettings.locations.map((loc) => {
                            const locOpen = isLocationOpenAt(siteSettings, loc, nowMs);
                            const locDl = getEffectiveDeadlineForLocation(siteSettings, loc);
                            return (
                              <option key={loc} value={loc} disabled={!locOpen}>
                                {loc}
                                {!locOpen
                                  ? locDl
                                    ? ` — Encerrado em ${formatDateBR(locDl)}`
                                    : ' — Prazo encerrado'
                                  : locDl
                                    ? ` — Fecha em ${formatDateBR(locDl)}`
                                    : ' — Aberto'}
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>

                    {!isOpenNow ? (
                      <div className="closed-state" style={{ paddingTop: 8 }}>
                        <div className="closed-icon">
                          <CalendarX2 size={32} />
                        </div>
                        <h2>Prazo de envio encerrado</h2>
                        <p>{siteSettings.closedMessage}</p>
                      </div>
                    ) : (
                      <>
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
                                Arquivo grande ({formatBytes(selectedFile.size)}): o envio pode
                                levar alguns segundos extras. Se preferir mais rapidez, use formato{' '}
                                <strong>.MP3</strong>.
                              </span>
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Escolha clara: Começar do início OU Escolher minuto de entrada */}
                    <div className="field-group">
                      <label className="field-label">
                        <span>Onde a sua música deve começar?</span>
                        <span className="field-hint">Obrigatório</span>
                      </label>
                      <div className="start-mode-grid" role="radiogroup" aria-label="Início da música">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={startMode === 'beginning'}
                          className={`start-mode-option ${startMode === 'beginning' ? 'active' : ''}`}
                          onClick={() => {
                            setStartMode('beginning');
                            setStartTimeInput('');
                            setErrorMsg('');
                          }}
                        >
                          <Play size={15} />
                          <span>Começar do início (00:00)</span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={startMode === 'custom'}
                          className={`start-mode-option ${startMode === 'custom' ? 'active' : ''}`}
                          onClick={() => {
                            setStartMode('custom');
                            if (!startTimeInput && previewCurrentSec > 0) {
                              setStartTimeInput(formatDuration(previewCurrentSec));
                            }
                            setErrorMsg('');
                          }}
                        >
                          <Scissors size={15} />
                          <span>Escolher de onde começar</span>
                        </button>
                      </div>

                      {startMode === 'custom' && (
                        <div className="start-time-row" style={{ marginTop: 10 }}>
                          <input
                            id="startTimeInput"
                            type="text"
                            className="input-control"
                            placeholder="Ex.: 0:45 (minuto e segundo)"
                            maxLength={8}
                            value={startTimeInput}
                            onChange={(e) => {
                              setStartTimeInput(e.target.value);
                              setErrorMsg('');
                            }}
                            required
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
                          {selectedFile &&
                            startTimeInput.trim() &&
                            parsedStartPreview.valid &&
                            parsedStartPreview.seconds > 0 && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                title="Ouvir a partir desse minuto"
                                onClick={handleTestStartPoint}
                              >
                                <Play size={13} />
                                <span>Testar</span>
                              </button>
                            )}
                        </div>
                      )}
                    </div>

                    <button
                      type="submit"
                      className="btn btn-primary btn-block"
                      disabled={isSubmitting || validatingAudio}
                    >
                      <Upload size={18} />
                      <span>
                        {isSubmitting ? 'Enviando e verificando...' : 'Enviar Minha Música'}
                      </span>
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
                          Não feche esta página até aparecer a confirmação — áudios maiores podem
                          levar alguns segundos.
                        </p>
                      </div>
                    )}
                      </>
                    )}
                  </form>
                )}
              </>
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
