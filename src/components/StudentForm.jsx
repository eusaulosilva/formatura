import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  GraduationCap,
  Info,
  Loader2,
  Scissors,
  Search,
  Send,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  getCachedFormStatus,
  getEffectiveDeadlineForLocation,
  getFormStatus,
  getServiceMode,
  isLocationOpenAt,
  startBackgroundPreupload,
  submitStudentSong,
} from '../services/musicService.js';
import { compressAudioFileForFastUpload } from '../utils/mp3Compressor.js';
import {
  detectInAppBrowser,
  extractEmbeddedAudioTitle,
  formatCountdownBR,
  formatDateBR,
  formatPhoneBR,
  getFileExtension,
  inspectAudioPlayability,
  isGenericAudioFilename,
  isValidPhoneBR,
  matchLocationParam,
  normalizeDurationDisplay,
  parseStartTimeInput,
  readRequestedLocationFromUrl,
  validateAudioFile,
} from '../utils/audioUtils.js';
import LocationSelector from './student/LocationSelector.jsx';
import AudioUploadField from './student/AudioUploadField.jsx';
import StartPointSelector from './student/StartPointSelector.jsx';
import SubmissionReceipt from './student/SubmissionReceipt.jsx';
import LookupAndEditTab from './student/LookupAndEditTab.jsx';

export default function StudentForm() {
  const [activeTab, setActiveTab] = useState('submit');
  const [isEditActive, setIsEditActive] = useState(false);

  const [siteSettings, setSiteSettings] = useState(() => getCachedFormStatus() || {});
  const [statusLoading, setStatusLoading] = useState(() => !getCachedFormStatus()?.loadedFromServer);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [location, setLocation] = useState('');
  const [studentName, setStudentName] = useState('');
  const [phone, setPhone] = useState('');
  const [startMode, setStartMode] = useState('beginning');
  const [startTimeInput, setStartTimeInput] = useState('');

  const [selectedFile, setSelectedFile] = useState(null);
  const [effectiveUploadFile, setEffectiveUploadFile] = useState(null);
  const [audioMeta, setAudioMeta] = useState(null);
  const [embeddedSongTitle, setEmbeddedSongTitle] = useState('');
  const [validatingAudio, setValidatingAudio] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewCurrentSec, setPreviewCurrentSec] = useState(0);

  const [optState, setOptState] = useState({ status: 'idle', note: '', pct: 0 });
  const [preuploadRatio, setPreuploadRatio] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState('');
  const [submitPercent, setSubmitPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
  const [classDuplicateInfo, setClassDuplicateInfo] = useState(null);
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [lastSubmittedPhone, setLastSubmittedPhone] = useState('');

  const fileInputRef = useRef(null);
  const previewAudioRef = useRef(null);
  const preuploadRef = useRef(null);
  const pickSeqRef = useRef(0);

  const serviceMode = getServiceMode();
  const inAppInfo = useMemo(() => detectInAppBrowser(), []);
  const inAppName =
    typeof inAppInfo === 'string'
      ? inAppInfo
      : inAppInfo?.isInApp
      ? inAppInfo.appName || inAppInfo.name || 'navegador interno'
      : '';

  const acceptAttr = useMemo(() => APP_CONFIG.allowedExtensions.join(','), []);
  const formatsLabel = useMemo(
    () => APP_CONFIG.allowedExtensions.map((ext) => ext.replace('.', '').toUpperCase()).join(', '),
    []
  );

  // Carrega status e configurações do servidor
  useEffect(() => {
    let active = true;
    getFormStatus()
      .then((settings) => {
        if (active && settings) setSiteSettings(settings);
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  // Atualiza título da aba conforme nome do evento salvo nas configurações
  useEffect(() => {
    const ev = siteSettings.eventName || APP_CONFIG.eventName;
    if (ev) document.title = `Envio de Música — ${ev}`;
  }, [siteSettings.eventName]);

  // Atualiza relógio a cada 15s para contagem regressiva e fechamento automático
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 15000);
    return () => clearInterval(id);
  }, []);

  // Limpa URL temporária de preview ao trocar ou desmontar
  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    };
  }, [previewUrl]);

  // Cancela pré-upload se o componente desmontar
  useEffect(() => {
    return () => {
      preuploadRef.current?.abort?.();
    };
  }, []);

  // Aviso ao tentar fechar/recarregar durante o envio
  useEffect(() => {
    if (!isSubmitting) return undefined;
    const handleBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [isSubmitting]);

  const userPickedLocationRef = useRef(false);
  const allLocations = siteSettings.locations || APP_CONFIG.locations;
  const openLocations = useMemo(
    () => allLocations.filter((loc) => isLocationOpenAt(siteSettings, loc, nowMs)),
    [allLocations, siteSettings, nowMs]
  );

  // Pré-seleciona automaticamente a turma vinda na URL (?local=Aroeiras) ou quando só existe 1 local aberto
  useEffect(() => {
    if (userPickedLocationRef.current) return;
    const requestedParam = readRequestedLocationFromUrl();
    if (requestedParam) {
      const matched = matchLocationParam(requestedParam, allLocations);
      if (matched) {
        setLocation((prev) => (prev === matched ? prev : matched));
        return;
      }
    }
    if (!location && openLocations.length === 1) {
      setLocation(openLocations[0]);
    }
  }, [location, allLocations, openLocations]);

  const allClosed = !statusLoading && openLocations.length === 0;
  const selectedLocationOpen = location ? isLocationOpenAt(siteSettings, location, nowMs) : false;

  const parsedStartPreview = useMemo(() => {
    if (startMode === 'beginning') return { valid: true, formatted: '00:00', seconds: 0 };
    return parseStartTimeInput(startTimeInput);
  }, [startMode, startTimeInput]);

  // Indicador de progresso em 4 etapas
  const stepStatus = useMemo(() => {
    const s1 = Boolean(location && selectedLocationOpen);
    const s2 = studentName.trim().length >= 3 && isValidPhoneBR(phone);
    const s3 = Boolean(selectedFile) && !validatingAudio;
    const s4 =
      s3 &&
      (startMode === 'beginning' ||
        (Boolean(startTimeInput.trim()) &&
          parsedStartPreview.valid &&
          (!audioMeta?.durationSeconds || parsedStartPreview.seconds < audioMeta.durationSeconds)));
    return [
      { id: 1, label: 'Local', done: s1 },
      { id: 2, label: 'Dados', done: s2 },
      { id: 3, label: 'Música', done: s3 },
      { id: 4, label: 'Início', done: s4 },
    ];
  }, [
    location,
    selectedLocationOpen,
    studentName,
    phone,
    selectedFile,
    validatingAudio,
    startMode,
    startTimeInput,
    parsedStartPreview,
    audioMeta,
  ]);

  const startPreuploadForFile = (fileToUpload, targetLocation) => {
    preuploadRef.current?.abort?.();
    preuploadRef.current = null;
    setPreuploadRatio(0);
    if (!fileToUpload || !targetLocation || serviceMode === 'demo') return;

    const session = startBackgroundPreupload({
      file: fileToUpload,
      location: targetLocation,
      onByteRatio: (ratio) => setPreuploadRatio(ratio),
    });
    preuploadRef.current = session;
  };

  const handleSelectLocation = (nextLocation) => {
    userPickedLocationRef.current = true;
    setLocation(nextLocation);
    setErrorMessage('');
    setClassDuplicateInfo(null);
    if (effectiveUploadFile && nextLocation !== location) {
      startPreuploadForFile(effectiveUploadFile, nextLocation);
    }
  };

  const handleClearFile = () => {
    pickSeqRef.current += 1;
    preuploadRef.current?.abort?.();
    preuploadRef.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setSelectedFile(null);
    setEffectiveUploadFile(null);
    setAudioMeta(null);
    setEmbeddedSongTitle('');
    setValidatingAudio(false);
    setPreviewUrl('');
    setPreviewCurrentSec(0);
    setClassDuplicateInfo(null);
    setOptState({ status: 'idle', note: '', pct: 0 });
    setPreuploadRatio(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePickFile = async (file) => {
    setErrorMessage('');
    setClassDuplicateInfo(null);
    const check = validateAudioFile(file, APP_CONFIG);
    if (!check.valid) {
      setErrorMessage(check.error);
      return;
    }

    const seq = ++pickSeqRef.current;
    preuploadRef.current?.abort?.();
    preuploadRef.current = null;
    if (previewUrl) URL.revokeObjectURL(previewUrl);

    const nextPreview = URL.createObjectURL(file);
    setSelectedFile(file);
    setEffectiveUploadFile(file);
    setPreviewUrl(nextPreview);
    setPreviewCurrentSec(0);
    setValidatingAudio(true);
    setPreuploadRatio(0);
    setOptState({ status: 'idle', note: '', pct: 0 });

    const [meta, embedded] = await Promise.all([
      inspectAudioPlayability(file),
      extractEmbeddedAudioTitle(file),
    ]);
    if (seq !== pickSeqRef.current) return;
    setAudioMeta(meta);
    setEmbeddedSongTitle(embedded || '');
    setValidatingAudio(false);

    if (!meta?.valid) {
      setErrorMessage(
        meta?.error ||
          'Não foi possível ler este arquivo de áudio (arquivo corrompido ou formato inválido). Tente escolher outro arquivo.'
      );
      return;
    }

    let uploadCandidate = file;
    try {
      setOptState({ status: 'compressing', note: 'Otimizando áudio para o sistema de som...', pct: 0 });
      const result = await compressAudioFileForFastUpload(file, {
        onProgress: (pct) => {
          if (seq === pickSeqRef.current) {
            setOptState((prev) => ({ ...prev, status: 'compressing', pct: Math.round(pct || 0) }));
          }
        },
      });
      if (seq !== pickSeqRef.current) return;
      if (result?.file) {
        uploadCandidate = result.file;
        setEffectiveUploadFile(result.file);
        const savedPct = result.savedRatio > 0 ? `${Math.round(result.savedRatio * 100)}% menor` : 'pronto para PA';
        setOptState({
          status: 'done',
          note: result.wasCompressed
            ? `Otimizado em MP3 192 kbps (${savedPct})`
            : 'Áudio original preservado com qualidade máxima',
          pct: 100,
        });
      }
    } catch {
      if (seq !== pickSeqRef.current) return;
      uploadCandidate = file;
      setEffectiveUploadFile(file);
      setOptState({ status: 'done', note: 'Original mantido para envio seguro', pct: 100 });
    }

    if (location && isLocationOpenAt(siteSettings, location, Date.now())) {
      startPreuploadForFile(uploadCandidate, location);
    }
  };

  const handleTestStartPoint = () => {
    const audio = previewAudioRef.current;
    if (!audio || !parsedStartPreview.valid) return;
    audio.currentTime = parsedStartPreview.seconds;
    audio.play().catch(() => {});
  };

  const executeSubmit = async (confirmClassDuplicate = false) => {
    setErrorMessage('');
    setClassDuplicateInfo(null);

    if (!location) {
      setErrorMessage('Selecione o local da sua formatura.');
      return;
    }
    if (!isLocationOpenAt(siteSettings, location, Date.now())) {
      setErrorMessage(`O prazo de envio para ${location} já foi encerrado.`);
      return;
    }
    if (studentName.trim().length < 3) {
      setErrorMessage('Digite seu nome completo (mínimo 3 caracteres).');
      return;
    }
    if (!isValidPhoneBR(phone)) {
      setErrorMessage('Informe um WhatsApp válido com DDD (10 ou 11 dígitos).');
      return;
    }
    if (!selectedFile) {
      setErrorMessage('Selecione o arquivo de áudio da sua música.');
      return;
    }
    if (validatingAudio) {
      setErrorMessage('Aguarde a verificação do arquivo de áudio terminar.');
      return;
    }
    if (audioMeta && audioMeta.valid === false) {
      setErrorMessage(audioMeta.error || 'Este arquivo de áudio parece corrompido. Escolha outro arquivo válido.');
      return;
    }
    if (startMode === 'custom' && !parsedStartPreview.valid) {
      setErrorMessage(parsedStartPreview.error || 'Informe um minuto inicial válido (ex.: 01:15).');
      return;
    }
    if (
      startMode === 'custom' &&
      audioMeta?.durationSeconds > 0 &&
      parsedStartPreview.seconds >= Math.floor(audioMeta.durationSeconds)
    ) {
      setErrorMessage(
        `O minuto inicial (${parsedStartPreview.formatted}) precisa ser menor que a duração total da música (${normalizeDurationDisplay(audioMeta.durationFormatted)}).`
      );
      return;
    }

    setIsSubmitting(true);
    setSubmitPhase('Preparando envio...');
    setSubmitPercent(5);

    try {
      const fileToSend = effectiveUploadFile || selectedFile;
      const ext = getFileExtension(selectedFile.name) || '.mp3';
      const resolvedDisplayFilename =
        embeddedSongTitle && isGenericAudioFilename(selectedFile.name)
          ? `${embeddedSongTitle}${ext}`
          : selectedFile.name;

      const record = await submitStudentSong({
        location,
        studentName: studentName.trim(),
        phone: formatPhoneBR(phone),
        startTime: startMode === 'beginning' ? '00:00' : parsedStartPreview.formatted,
        durationSeconds: audioMeta?.durationSeconds || 0,
        durationFormatted: audioMeta?.durationFormatted || '',
        file: fileToSend,
        originalDisplayFilename: resolvedDisplayFilename,
        preuploadHandle: preuploadRef.current || null,
        confirmClassDuplicate,
        onProgress: (percent, phase) => {
          if (phase) setSubmitPhase(phase);
          if (typeof percent === 'number') setSubmitPercent(percent);
        },
      });

      setLastSubmittedPhone(formatPhoneBR(phone));
      setSubmittedRecord(record);
      preuploadRef.current = null;
    } catch (err) {
      if (err?.code === 'CLASS_DUPLICATE') {
        setClassDuplicateInfo({
          matchedSong: err.matchedSong || selectedFile.name,
          message: err.message,
        });
      } else {
        setErrorMessage(err?.message || 'Não foi possível concluir o envio. Tente novamente.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    executeSubmit(false);
  };

  const handleSendAnother = () => {
    handleClearFile();
    setSubmittedRecord(null);
    setStudentName('');
    setPhone('');
    setStartMode('beginning');
    setStartTimeInput('');
    setErrorMessage('');
  };

  const deadlineInfo = useMemo(() => {
    const buildInfo = (locName, dl) => {
      const cd = formatCountdownBR(dl, nowMs);
      if (!cd || cd.expired) return null;
      const diffMs = new Date(dl).getTime() - nowMs;
      const isUrgent = diffMs > 0 && diffMs <= 24 * 60 * 60 * 1000;
      return {
        text: `${isUrgent ? 'Últimas horas! ' : ''}${locName}: prazo até ${formatDateBR(dl)} • faltam ${cd.text}`,
        isUrgent,
      };
    };

    if (location) {
      const dl = getEffectiveDeadlineForLocation(siteSettings, location);
      if (dl) {
        const info = buildInfo(location, dl);
        if (info) return info;
      }
    }
    const nextOpen = openLocations
      .map((loc) => ({ loc, dl: getEffectiveDeadlineForLocation(siteSettings, loc) }))
      .filter((x) => x.dl)
      .sort((a, b) => new Date(a.dl).getTime() - new Date(b.dl).getTime())[0];
    if (nextOpen) {
      return buildInfo(nextOpen.loc, nextOpen.dl);
    }
    return null;
  }, [location, siteSettings, nowMs, openLocations]);

  return (
    <div className="page-wrapper">
      <div className="form-container">
        <header className="hero-header">
          {siteSettings.logoUrl ? (
            <div className="hero-logo-wrap">
              <img
                src={siteSettings.logoUrl}
                alt={siteSettings.eventName || APP_CONFIG.eventName}
                className="hero-logo-img"
              />
            </div>
          ) : (
            <div className="hero-icon" aria-hidden="true">
              <GraduationCap size={28} />
            </div>
          )}

          <h1 className="hero-title">{siteSettings.eventName || APP_CONFIG.eventName}</h1>
          <p className="hero-subtitle">{siteSettings.eventSubtitle || APP_CONFIG.eventSubtitle}</p>

          {deadlineInfo && !allClosed && (
            <div className={`deadline-pill ${deadlineInfo.isUrgent ? 'urgent' : ''}`}>
              <Clock3 size={14} />
              <span>{deadlineInfo.text}</span>
            </div>
          )}

          {serviceMode === 'demo' && (
            <div className="mode-banner" style={{ marginTop: '0.85rem' }}>
              <Info size={14} />
              <span>Modo demonstração local (configure a URL do Apps Script para envio em produção).</span>
            </div>
          )}

          <nav className="public-tabs" aria-label="Modo de acesso">
            <button
              type="button"
              className={`public-tab ${activeTab === 'submit' ? 'active' : ''}`}
              onClick={() => setActiveTab('submit')}
              disabled={isSubmitting}
            >
              <Upload size={15} />
              <span>Enviar música</span>
            </button>
            <button
              type="button"
              className={`public-tab ${activeTab === 'lookup' ? 'active' : ''}`}
              onClick={() => setActiveTab('lookup')}
              disabled={isSubmitting}
            >
              <Search size={15} />
              <span>Já enviei (consultar status)</span>
            </button>
          </nav>
        </header>

        {inAppName && (
          <div className="inapp-warning-banner" role="status">
            <Smartphone size={16} />
            <div>
              <strong>Você abriu pelo {inAppName}.</strong> Se o envio falhar ou travar, toque nos 3 pontinhos e
              selecione <em>Abrir no navegador</em> (Chrome ou Safari).
            </div>
          </div>
        )}

        {activeTab === 'lookup' ? (
          <section className="card">
            <LookupAndEditTab
              siteSettings={siteSettings}
              nowMs={nowMs}
              acceptAttr={acceptAttr}
              onEditActiveChange={setIsEditActive}
            />
          </section>
        ) : submittedRecord ? (
          <div className="card">
            <SubmissionReceipt
              submittedRecord={submittedRecord}
              lastSubmittedPhone={lastSubmittedPhone}
              eventName={siteSettings.eventName || APP_CONFIG.eventName}
              onSendAnother={handleSendAnother}
            />
          </div>
        ) : allClosed ? (
          <section className="card closed-state">
            <div className="closed-icon">
              <Clock3 size={28} />
            </div>
            <h2>Envios encerrados</h2>
            <p>{siteSettings.closedMessage || 'O prazo de envio de músicas foi encerrado pela organização.'}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('lookup')}
            >
              <Search size={15} />
              Consultar música já enviada
            </button>
          </section>
        ) : (
          <form className="card" onSubmit={handleSubmit} noValidate>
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
                  <span>
                    <strong>Prazo de envio:</strong> confira a data de fechamento do seu local abaixo — após o prazo o
                    envio desativa automaticamente.
                  </span>
                </div>
                <div className="instruction-item">
                  <span className="instruction-num">2</span>
                  <span>
                    <strong>Trecho da música:</strong> você pode enviar a música já cortada <em>ou</em> enviar inteira e
                    escolher o minuto inicial abaixo.
                  </span>
                </div>
                <div className="instruction-item">
                  <span className="instruction-num">3</span>
                  <span>
                    <strong>Combine com a turma:</strong> se outra pessoa do mesmo local já tiver enviado a mesma
                    música, você verá um aviso antes de confirmar.
                  </span>
                </div>
              </div>
            </div>

            <div className="form-stepper" aria-label="Progresso do preenchimento">
              {stepStatus.map((step) => (
                <div key={step.id} className={`form-step ${step.done ? 'done' : ''}`}>
                  <span className="form-step-dot">
                    {step.done ? <CheckCircle2 size={13} /> : step.id}
                  </span>
                  <span className="form-step-label">{step.label}</span>
                </div>
              ))}
            </div>

            <LocationSelector
              siteSettings={siteSettings}
              location={location}
              nowMs={nowMs}
              onSelectLocation={handleSelectLocation}
            />

            <div className="field-group">
              <label htmlFor="studentName" className="field-label">
                <span>2. Nome completo do formando</span>
                <span className="field-hint">Obrigatório</span>
              </label>
              <input
                id="studentName"
                type="text"
                className="input-control"
                placeholder="Ex.: Maria Eduarda Silva Santos"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                autoComplete="name"
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="studentPhone" className="field-label">
                <span>WhatsApp (com DDD)</span>
                <span className="field-hint">Obrigatório</span>
              </label>
              <input
                id="studentPhone"
                type="tel"
                inputMode="numeric"
                className="input-control"
                placeholder="(77) 99999-9999"
                value={phone}
                onChange={(e) => setPhone(formatPhoneBR(e.target.value))}
                autoComplete="tel"
                disabled={isSubmitting}
                required
              />
            </div>

            <AudioUploadField
              fileInputRef={fileInputRef}
              previewAudioRef={previewAudioRef}
              selectedFile={selectedFile}
              effectiveUploadFile={effectiveUploadFile}
              audioMeta={audioMeta}
              validatingAudio={validatingAudio}
              previewUrl={previewUrl}
              optState={optState}
              preuploadRatio={preuploadRatio}
              isSubmitting={isSubmitting}
              acceptAttr={acceptAttr}
              formatsLabel={formatsLabel}
              maxFileSizeMB={APP_CONFIG.maxFileSizeMB}
              onPickFile={handlePickFile}
              onClearFile={handleClearFile}
              onTimeUpdateSec={setPreviewCurrentSec}
            />

            <StartPointSelector
              startMode={startMode}
              startTimeInput={startTimeInput}
              selectedFile={selectedFile}
              previewCurrentSec={previewCurrentSec}
              parsedStartPreview={parsedStartPreview}
              onSelectBeginning={() => setStartMode('beginning')}
              onSelectCustom={() => setStartMode('custom')}
              onChangeStartTime={setStartTimeInput}
              onUseCurrentPreview={(formatted) => {
                setStartMode('custom');
                setStartTimeInput(formatted);
              }}
              onTestStartPoint={handleTestStartPoint}
            />

            {classDuplicateInfo && (
              <div className="duplicate-confirm-card" role="alert">
                <div className="duplicate-confirm-head">
                  <AlertCircle size={18} />
                  <strong>Música já enviada anteriormente ({location})</strong>
                </div>
                <p>
                  Atenção: esta música já existe nos envios de <strong>{location}</strong> — ela está repetida.
                </p>
                <p className="duplicate-confirm-sub">
                  Se desejar, você pode trocar o arquivo acima ou enviar mesmo assim (a organização também verá o aviso
                  de música repetida).
                </p>
                <div className="duplicate-confirm-actions">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setClassDuplicateInfo(null)}
                    disabled={isSubmitting}
                  >
                    Trocar música
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => executeSubmit(true)}
                    disabled={isSubmitting}
                  >
                    Enviar mesmo assim
                  </button>
                </div>
              </div>
            )}

            {errorMessage && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={16} />
                <span>{errorMessage}</span>
              </div>
            )}

            {isSubmitting && (
              <div className="submit-progress-box" role="status" aria-live="polite">
                <div className="submit-progress-header">
                  <Loader2 size={15} className="spin" />
                  <span>{submitPhase || 'Enviando música...'}</span>
                  <strong>{Math.round(submitPercent)}%</strong>
                </div>
                <div className="submit-progress-track">
                  <div
                    className="submit-progress-fill"
                    style={{ width: `${Math.min(100, Math.max(4, submitPercent))}%` }}
                  />
                </div>
                <p className="submit-keep-open-hint">
                  Não feche nem bloqueie a tela do celular até a confirmação aparecer.
                </p>
              </div>
            )}

            <button
              type="submit"
              className="btn btn-primary btn-block"
              disabled={isSubmitting || validatingAudio}
            >
              {isSubmitting ? (
                <>
                  <Loader2 size={18} className="spin" />
                  <span>Enviando ({Math.round(submitPercent)}%)...</span>
                </>
              ) : (
                <>
                  <Send size={18} />
                  <span>Enviar Minha Música</span>
                </>
              )}
            </button>

            <p className="field-hint" style={{ textAlign: 'center', marginTop: '0.85rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem' }}>
              <ShieldCheck size={14} />
              <span>
                Seus dados serão usados exclusivamente pela organização do evento para a reprodução da sua entrada na
                cerimônia.
              </span>
            </p>
          </form>
        )}

        {!isEditActive && (
          <footer className="page-footer">
            <span>{siteSettings.eventName || APP_CONFIG.eventName}</span>
            {' • '}
            <a href="#/admin">Área da organização</a>
          </footer>
        )}
      </div>
    </div>
  );
}
