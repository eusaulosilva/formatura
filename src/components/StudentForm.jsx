import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock3,
  ExternalLink,
  GraduationCap,
  Info,
  Loader2,
  Music,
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
  formatCountdownBR,
  formatDateBR,
  formatPhoneBR,
  inspectAudioPlayability,
  isValidPhoneBR,
  normalizeDurationDisplay,
  parseStartTimeInput,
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
  const [songTitle, setSongTitle] = useState('');
  const [songArtist, setSongArtist] = useState('');
  const [startMode, setStartMode] = useState('beginning');
  const [startTimeInput, setStartTimeInput] = useState('');

  const [selectedFile, setSelectedFile] = useState(null);
  const [effectiveUploadFile, setEffectiveUploadFile] = useState(null);
  const [audioMeta, setAudioMeta] = useState(null);
  const [validatingAudio, setValidatingAudio] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewCurrentSec, setPreviewCurrentSec] = useState(0);

  const [optState, setOptState] = useState({ status: 'idle', note: '', ratio: 0 });
  const [preuploadRatio, setPreuploadRatio] = useState(0);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitPhase, setSubmitPhase] = useState('');
  const [submitPercent, setSubmitPercent] = useState(0);
  const [errorMessage, setErrorMessage] = useState('');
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

  const allLocations = siteSettings.locations || APP_CONFIG.locations;
  const openLocations = useMemo(
    () => allLocations.filter((loc) => isLocationOpenAt(siteSettings, loc, nowMs)),
    [allLocations, siteSettings, nowMs]
  );

  // Seleciona automaticamente quando só existe 1 local aberto
  useEffect(() => {
    if (!location && openLocations.length === 1) {
      setLocation(openLocations[0]);
    }
  }, [location, openLocations]);

  const allClosed = !statusLoading && openLocations.length === 0;
  const selectedLocationOpen = location ? isLocationOpenAt(siteSettings, location, nowMs) : false;

  const parsedStartPreview = useMemo(() => {
    if (startMode === 'beginning') return { ok: true, formatted: '00:00', seconds: 0 };
    return parseStartTimeInput(startTimeInput);
  }, [startMode, startTimeInput]);

  // Indicador de progresso em 4 etapas
  const stepStatus = useMemo(() => {
    const s1 = Boolean(location && selectedLocationOpen);
    const s2 = studentName.trim().length >= 3 && isValidPhoneBR(phone) && songTitle.trim().length >= 2;
    const s3 = Boolean(selectedFile) && !validatingAudio;
    const s4 =
      s3 &&
      (startMode === 'beginning' ||
        (Boolean(startTimeInput.trim()) &&
          parsedStartPreview.ok &&
          (!audioMeta?.durationSec || parsedStartPreview.seconds < audioMeta.durationSec)));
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
    songTitle,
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
    setLocation(nextLocation);
    setErrorMessage('');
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
    setValidatingAudio(false);
    setPreviewUrl('');
    setPreviewCurrentSec(0);
    setOptState({ status: 'idle', note: '', ratio: 0 });
    setPreuploadRatio(0);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handlePickFile = async (file) => {
    setErrorMessage('');
    const check = validateAudioFile(file);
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
    setOptState({ status: 'idle', note: '', ratio: 0 });

    const meta = await inspectAudioPlayability(file);
    if (seq !== pickSeqRef.current) return;
    setAudioMeta(meta);
    setValidatingAudio(false);

    if (meta?.corrupted) {
      setErrorMessage(
        'Não foi possível ler este arquivo de áudio (arquivo corrompido ou formato inválido). Tente exportar novamente ou escolher outro arquivo.'
      );
      return;
    }

    let uploadCandidate = file;
    try {
      setOptState({ status: 'compressing', note: 'Otimizando áudio para o sistema de som...', ratio: 0 });
      const result = await compressAudioFileForFastUpload(file, {
        onProgress: (ratio) => {
          if (seq === pickSeqRef.current) {
            setOptState((prev) => ({ ...prev, status: 'compressing', ratio }));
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
          ratio: 1,
        });
      }
    } catch {
      if (seq !== pickSeqRef.current) return;
      uploadCandidate = file;
      setEffectiveUploadFile(file);
      setOptState({ status: 'done', note: 'Original mantido para envio seguro', ratio: 1 });
    }

    if (location && isLocationOpenAt(siteSettings, location, Date.now())) {
      startPreuploadForFile(uploadCandidate, location);
    }
  };

  const handleTestStartPoint = () => {
    const audio = previewAudioRef.current;
    if (!audio || !parsedStartPreview.ok) return;
    audio.currentTime = parsedStartPreview.seconds;
    audio.play().catch(() => {});
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setErrorMessage('');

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
    if (songTitle.trim().length < 2) {
      setErrorMessage('Informe o nome da música.');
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
    if (audioMeta?.corrupted) {
      setErrorMessage('Este arquivo de áudio parece corrompido. Escolha outro arquivo válido.');
      return;
    }
    if (!parsedStartPreview.ok) {
      setErrorMessage(parsedStartPreview.error || 'Informe um minuto inicial válido (ex.: 01:15).');
      return;
    }
    if (
      startMode === 'custom' &&
      audioMeta?.durationSec > 0 &&
      parsedStartPreview.seconds >= Math.floor(audioMeta.durationSec)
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
      const record = await submitStudentSong({
        location,
        studentName: studentName.trim(),
        phone: formatPhoneBR(phone),
        songTitle: songTitle.trim(),
        songArtist: songArtist.trim(),
        startTime: startMode === 'beginning' ? '00:00' : parsedStartPreview.formatted,
        durationFormatted: audioMeta?.durationFormatted || '',
        file: fileToSend,
        originalFileName: selectedFile.name,
        preuploadPromise: preuploadRef.current?.promise || null,
        onProgress: ({ phase, percent }) => {
          if (phase) setSubmitPhase(phase);
          if (typeof percent === 'number') setSubmitPercent(percent);
        },
      });

      setLastSubmittedPhone(formatPhoneBR(phone));
      setSubmittedRecord(record);
      preuploadRef.current = null;
    } catch (err) {
      setErrorMessage(err?.message || 'Não foi possível concluir o envio. Tente novamente.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSendAnother = () => {
    handleClearFile();
    setSubmittedRecord(null);
    setStudentName('');
    setPhone('');
    setSongTitle('');
    setSongArtist('');
    setStartMode('beginning');
    setStartTimeInput('');
    setErrorMessage('');
  };

  const deadlineSummary = useMemo(() => {
    if (location) {
      const dl = getEffectiveDeadlineForLocation(siteSettings, location);
      if (dl) {
        const diff = new Date(dl).getTime() - nowMs;
        if (diff > 0) {
          return `${location}: prazo até ${formatDateBR(dl)} • faltam ${formatCountdownBR(dl, nowMs)}`;
        }
      }
    }
    const nextOpen = openLocations
      .map((loc) => ({ loc, dl: getEffectiveDeadlineForLocation(siteSettings, loc) }))
      .filter((x) => x.dl)
      .sort((a, b) => new Date(a.dl).getTime() - new Date(b.dl).getTime())[0];
    if (nextOpen) {
      return `${nextOpen.loc}: prazo até ${formatDateBR(nextOpen.dl)} • faltam ${formatCountdownBR(nextOpen.dl, nowMs)}`;
    }
    return '';
  }, [location, siteSettings, nowMs, openLocations]);

  return (
    <div className="page-shell">
      <div className="bg-glow bg-glow-1" aria-hidden="true" />
      <div className="bg-glow bg-glow-2" aria-hidden="true" />

      <main className="container">
        <header className="hero-header">
          {siteSettings.logoDataUrl ? (
            <img
              src={siteSettings.logoDataUrl}
              alt={siteSettings.eventName || APP_CONFIG.eventName}
              className="hero-logo"
            />
          ) : (
            <div className="hero-badge" aria-hidden="true">
              <GraduationCap size={28} />
            </div>
          )}

          <h1 className="hero-title">{siteSettings.eventName || APP_CONFIG.eventName}</h1>
          <p className="hero-subtitle">{siteSettings.eventSubtitle || APP_CONFIG.eventSubtitle}</p>

          {deadlineSummary && !allClosed && (
            <div className="hero-deadline-pill">
              <Clock3 size={14} />
              <span>{deadlineSummary}</span>
            </div>
          )}

          {serviceMode === 'demo' && (
            <div className="demo-banner">
              <Info size={14} />
              <span>Modo demonstração local (configure a URL do Apps Script para envio em produção).</span>
            </div>
          )}

          <nav className="student-tabs" aria-label="Modo de acesso">
            <button
              type="button"
              className={`student-tab ${activeTab === 'submit' ? 'active' : ''}`}
              onClick={() => setActiveTab('submit')}
              disabled={isSubmitting}
            >
              <Upload size={15} />
              <span>Enviar música</span>
            </button>
            <button
              type="button"
              className={`student-tab ${activeTab === 'lookup' ? 'active' : ''}`}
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
          <LookupAndEditTab
            siteSettings={siteSettings}
            nowMs={nowMs}
            acceptAttr={acceptAttr}
            onEditActiveChange={setIsEditActive}
          />
        ) : submittedRecord ? (
          <SubmissionReceipt
            submittedRecord={submittedRecord}
            lastSubmittedPhone={lastSubmittedPhone}
            eventName={siteSettings.eventName || APP_CONFIG.eventName}
            onSendAnother={handleSendAnother}
          />
        ) : allClosed ? (
          <section className="card closed-card">
            <div className="closed-icon">
              <Clock3 size={28} />
            </div>
            <h2>Envios encerrados</h2>
            <p>{siteSettings.closedMessage || 'O prazo de envio de músicas foi encerrado pela organização.'}</p>
            <button
              type="button"
              className="btn-secondary"
              onClick={() => setActiveTab('lookup')}
            >
              <Search size={15} />
              Consultar música já enviada
            </button>
          </section>
        ) : (
          <form className="card form-card" onSubmit={handleSubmit} noValidate>
            <div className="instructions-box">
              <div className="instructions-title">
                <Info size={15} />
                <span>Instruções para entrega da música</span>
              </div>
              <ul className="instructions-list">
                <li>
                  <strong>Prazo de envio:</strong> confira a data de fechamento do seu local abaixo — após o prazo o
                  envio desativa automaticamente.
                </li>
                <li>
                  <strong>Trecho da música:</strong> você pode enviar a música já cortada <em>ou</em> enviar inteira e
                  escolher o minuto inicial abaixo.
                </li>
                <li>
                  <strong>Quer cortar antes?</strong> Use o editor gratuito{' '}
                  <a href="https://mp3cut.net/pt/" target="_blank" rel="noopener noreferrer">
                    MP3Cut <ExternalLink size={11} />
                  </a>{' '}
                  para recortar apenas o trecho desejado.
                </li>
                <li>
                  <strong>Combine com a turma:</strong> converse no grupo para evitar músicas repetidas entre os
                  formandos.
                </li>
              </ul>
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
                Nome completo do formando
                <span className="required-tag">Obrigatório</span>
              </label>
              <input
                id="studentName"
                type="text"
                className="text-input"
                placeholder="Ex.: Maria Eduarda Silva Santos"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value)}
                autoComplete="name"
                disabled={isSubmitting}
                required
              />
            </div>

            <div className="field-row-2">
              <div className="field-group">
                <label htmlFor="studentPhone" className="field-label">
                  WhatsApp (com DDD)
                  <span className="required-tag">Obrigatório</span>
                </label>
                <input
                  id="studentPhone"
                  type="tel"
                  inputMode="numeric"
                  className="text-input"
                  placeholder="(77) 99999-9999"
                  value={phone}
                  onChange={(e) => setPhone(formatPhoneBR(e.target.value))}
                  autoComplete="tel"
                  disabled={isSubmitting}
                  required
                />
              </div>

              <div className="field-group">
                <label htmlFor="songArtist" className="field-label">
                  Artista / Cantor(a)
                  <span className="optional-tag">Opcional</span>
                </label>
                <input
                  id="songArtist"
                  type="text"
                  className="text-input"
                  placeholder="Ex.: Alok, Coldplay, Gusttavo Lima..."
                  value={songArtist}
                  onChange={(e) => setSongArtist(e.target.value)}
                  disabled={isSubmitting}
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="songTitle" className="field-label">
                Nome da música
                <span className="required-tag">Obrigatório</span>
              </label>
              <div className="input-with-icon">
                <Music size={16} className="input-icon" />
                <input
                  id="songTitle"
                  type="text"
                  className="text-input with-icon"
                  placeholder="Ex.: Viva La Vida"
                  value={songTitle}
                  onChange={(e) => setSongTitle(e.target.value)}
                  disabled={isSubmitting}
                  required
                />
              </div>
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
              onUseCurrentPreview={(sec) => {
                const mm = String(Math.floor(sec / 60)).padStart(2, '0');
                const ss = String(Math.floor(sec % 60)).padStart(2, '0');
                setStartMode('custom');
                setStartTimeInput(`${mm}:${ss}`);
              }}
              onTestStartPoint={handleTestStartPoint}
            />

            {errorMessage && (
              <div className="error-alert" role="alert">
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
              className="btn-primary submit-btn"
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

            <p className="privacy-note">
              <ShieldCheck size={14} />
              <span>
                Seus dados serão usados exclusivamente pela organização do evento para a reprodução da sua entrada na
                cerimônia.
              </span>
            </p>
          </form>
        )}

        {!isEditActive && (
          <footer className="site-footer">
            <span>{siteSettings.eventName || APP_CONFIG.eventName}</span>
            <a href="#/admin" className="footer-admin-link">
              Área da organização
            </a>
          </footer>
        )}
      </main>
    </div>
  );
}
