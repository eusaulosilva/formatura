import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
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
  MessageCircle,
  Music,
  Pencil,
  Play,
  RefreshCw,
  Scissors,
  Search,
  ShieldCheck,
  Upload,
  X,
  Zap
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  checkProtocolStatus,
  getCachedFormStatus,
  getEffectiveDeadlineForLocation,
  getFormStatus,
  getServiceMode,
  isLocationOpenAt,
  replaceStudentSong,
  startBackgroundPreupload,
  submitStudentSong,
  updateStudentStartTime
} from '../services/musicService.js';
import {
  compressAudioFileForFastUpload,
  shouldAutoOptimizeAudio
} from '../utils/mp3Compressor.js';
import {
  buildProtocolCode,
  buildWhatsAppLink,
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

  // Modo Turbo 3G: compressão automática para MP3 leve + Pré-Upload em 2º plano
  const [useOptimizedAudio, setUseOptimizedAudio] = useState(true);
  const [optState, setOptState] = useState({
    status: 'idle', // 'idle' | 'compressing' | 'ready' | 'skipped'
    file: null,
    savedRatio: 0,
    pct: 0
  });
  const [preuploadRatio, setPreuploadRatio] = useState(0);

  const [errorMsg, setErrorMsg] = useState('');
  const [classDuplicateWarning, setClassDuplicateWarning] = useState(null); // { matchedStudent, matchedSong }
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [progress, setProgress] = useState({ percent: 0, label: '', stage: '' });
  const [submittedRecord, setSubmittedRecord] = useState(null);
  const [lastSubmittedPhone, setLastSubmittedPhone] = useState('');
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  // Estado da consulta de protocolo/telefone + autoatendimento de edição/substituição
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState('');
  const [lookupResults, setLookupResults] = useState(null);
  const [lookupSuccessMsg, setLookupSuccessMsg] = useState('');

  const [editTarget, setEditTarget] = useState(null); // item da consulta aberto para edição
  const [editActionMode, setEditActionMode] = useState('start_only'); // 'start_only' | 'replace_audio'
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

  const fileInputRef = useRef(null);
  const previewAudioRef = useRef(null);
  const precomputedShaRef = useRef({ file: null, promise: null });
  const compressionAbortRef = useRef(null);
  const compressionPromiseRef = useRef(null);
  const preuploadHandleRef = useRef(null);
  const isSubmittingRef = useRef(false);
  const editAudioRef = useRef(null);
  const editShaRef = useRef({ file: null, promise: null });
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
      if (editPreviewUrl) URL.revokeObjectURL(editPreviewUrl);
    };
  }, [previewUrl, editPreviewUrl]);

  useEffect(() => {
    return () => {
      if (compressionAbortRef.current) compressionAbortRef.current.abort();
      if (preuploadHandleRef.current && !isSubmittingRef.current) {
        preuploadHandleRef.current.abort();
      }
    };
  }, []);

  // Determina qual arquivo efetivo será enviado (versão leve MP3 se disponível e ativada, ou original)
  const effectiveUploadFile =
    useOptimizedAudio && optState.status === 'ready' && optState.file
      ? optState.file
      : selectedFile;

  // Assim que o local está selecionado e o arquivo final está pronto (não comprimindo),
  // inicia o PRÉ-UPLOAD em 2º plano enquanto o formando preenche o restante do formulário!
  useEffect(() => {
    if (isSubmittingRef.current) return undefined;

    if (
      !location ||
      !selectedFile ||
      !effectiveUploadFile ||
      (useOptimizedAudio && optState.status === 'compressing')
    ) {
      if (preuploadHandleRef.current) {
        preuploadHandleRef.current.abort();
        preuploadHandleRef.current = null;
      }
      setPreuploadRatio(0);
      return undefined;
    }

    // Já está pré-enviando exatamente este arquivo para este local
    if (
      preuploadHandleRef.current &&
      preuploadHandleRef.current.file === effectiveUploadFile &&
      preuploadHandleRef.current.location.toLowerCase() === location.toLowerCase()
    ) {
      return undefined;
    }

    if (preuploadHandleRef.current) {
      preuploadHandleRef.current.abort();
    }
    setPreuploadRatio(0);

    const handle = startBackgroundPreupload({
      file: effectiveUploadFile,
      location,
      onByteRatio: (r) => setPreuploadRatio(r)
    });
    preuploadHandleRef.current = handle;

    return undefined;
  }, [location, selectedFile, effectiveUploadFile, useOptimizedAudio, optState.status]);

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
        effectiveUploadFile
          ? getFileExtension(effectiveUploadFile.name) || '.mp3'
          : '.mp3'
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
    setClassDuplicateWarning(null);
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
    if (compressionAbortRef.current) compressionAbortRef.current.abort();
    if (preuploadHandleRef.current) {
      preuploadHandleRef.current.abort();
      preuploadHandleRef.current = null;
    }
    setPreuploadRatio(0);

    setSelectedFile(file);
    setAudioMeta({
      durationSeconds: playability.durationSeconds,
      durationFormatted: playability.durationFormatted
    });
    setPreviewCurrentSec(0);
    setPreviewUrl(URL.createObjectURL(file));

    const shouldCompress = shouldAutoOptimizeAudio(file);
    setUseOptimizedAudio(shouldCompress);

    if (shouldCompress) {
      const abortCtrl = new AbortController();
      compressionAbortRef.current = abortCtrl;
      setOptState({ status: 'compressing', file: null, savedRatio: 0, pct: 5 });

      const compPromise = (async () => {
        try {
          const res = await compressAudioFileForFastUpload(file, {
            signal: abortCtrl.signal,
            onProgress: (pct) =>
              setOptState((prev) =>
                prev.status === 'compressing' ? { ...prev, pct } : prev
              )
          });
          if (abortCtrl.signal.aborted) return null;

          if (res.wasCompressed && res.file) {
            precomputedShaRef.current = {
              file: res.file,
              promise: computeFileSha256(res.file).catch(() => '')
            };
            setOptState({
              status: 'ready',
              file: res.file,
              savedRatio: res.savedRatio,
              pct: 100
            });
            return res.file;
          }
          precomputedShaRef.current = {
            file,
            promise: computeFileSha256(file).catch(() => '')
          };
          setOptState({ status: 'skipped', file: null, savedRatio: 0, pct: 100 });
          return file;
        } catch {
          if (!abortCtrl.signal.aborted) {
            precomputedShaRef.current = {
              file,
              promise: computeFileSha256(file).catch(() => '')
            };
            setOptState({ status: 'skipped', file: null, savedRatio: 0, pct: 0 });
          }
          return file;
        }
      })();
      compressionPromiseRef.current = compPromise;
    } else {
      setOptState({ status: 'skipped', file: null, savedRatio: 0, pct: 0 });
      compressionPromiseRef.current = null;
      precomputedShaRef.current = {
        file,
        promise: computeFileSha256(file).catch(() => '')
      };
    }
  }

  function clearFile() {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (compressionAbortRef.current) {
      compressionAbortRef.current.abort();
      compressionAbortRef.current = null;
    }
    if (preuploadHandleRef.current) {
      preuploadHandleRef.current.abort();
      preuploadHandleRef.current = null;
    }
    compressionPromiseRef.current = null;
    setOptState({ status: 'idle', file: null, savedRatio: 0, pct: 0 });
    setPreuploadRatio(0);
    setPreviewUrl('');
    setSelectedFile(null);
    setAudioMeta(null);
    setPreviewCurrentSec(0);
    setStartMode('beginning');
    setStartTimeInput('');
    setClassDuplicateWarning(null);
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

  async function executeStudentSubmission(confirmClassDuplicate = false) {
    setErrorMsg('');
    if (!confirmClassDuplicate) {
      setClassDuplicateWarning(null);
    }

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

    setClassDuplicateWarning(null);
    setIsSubmitting(true);
    isSubmittingRef.current = true;
    setProgress({ percent: 8, label: 'Preparando áudio otimizado...', stage: 'preparing' });

    try {
      let fileToUpload = effectiveUploadFile || selectedFile;
      if (useOptimizedAudio && optState.status === 'compressing' && compressionPromiseRef.current) {
        setProgress({
          percent: 12,
          label: 'Otimizando tamanho da música para internet móvel...',
          stage: 'preparing'
        });
        const maybeCompressed = await compressionPromiseRef.current;
        if (maybeCompressed) fileToUpload = maybeCompressed;
      }

      const precomputedSha256 =
        precomputedShaRef.current.file === fileToUpload && precomputedShaRef.current.promise
          ? await precomputedShaRef.current.promise
          : await computeFileSha256(fileToUpload);

      const savedPhone = phone;
      const activePreupload = preuploadHandleRef.current;
      const submission = await submitStudentSong({
        studentName,
        phone,
        location,
        file: fileToUpload,
        originalDisplayFilename: selectedFile.name,
        durationSeconds: audioMeta.durationSeconds,
        durationFormatted: audioMeta.durationFormatted,
        startTime: finalStartFormatted,
        precomputedSha256,
        preuploadHandle: activePreupload,
        confirmClassDuplicate,
        onProgress: (percent, label, stage = 'uploading') => {
          setProgress({ percent, label: label || 'Enviando música...', stage });
        }
      });

      preuploadHandleRef.current = null;
      setLastSubmittedPhone(savedPhone);
      setSubmittedRecord(submission);
      setCopiedReceipt(false);
      setStudentName('');
      setPhone('');
      clearFile();
      setProgress({ percent: 0, label: '', stage: '' });
    } catch (err) {
      setProgress({ percent: 0, label: '', stage: '' });
      if (err?.code === 'CLASS_DUPLICATE') {
        setClassDuplicateWarning({
          matchedStudent: err.matchedStudent,
          matchedSong: err.matchedSong
        });
      } else {
        setErrorMsg(err?.message || 'Não foi possível enviar a música. Tente novamente.');
      }
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    executeStudentSubmission(false);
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
    const playability = await inspectAudioPlayability(file);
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
      durationFormatted: playability.durationFormatted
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
        const preSha =
          editShaRef.current.file === editFile && editShaRef.current.promise
            ? await editShaRef.current.promise
            : '';
        updated = await replaceStudentSong({
          id: editTarget.id,
          protocol: editTarget.protocol,
          phone: editPhone,
          file: editFile,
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

                            {/* Ação de autoatendimento: editar minuto ou trocar música sem duplicar */}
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
                                      Outro formando (<strong>{editDupWarning.matchedStudent}</strong>) já
                                      enviou esta música
                                      {editDupWarning.matchedSong ? ` ("${editDupWarning.matchedSong}")` : ''}.
                                      Deseja escolher outra ou substituir mesmo assim?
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
                                      accept=".mp3,.wav,.m4a,.ogg,audio/*"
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
                                    {editFile && editPreviewUrl && (
                                      <div style={{ marginTop: 8 }}>
                                        <audio
                                          ref={editAudioRef}
                                          className="audio-preview"
                                          src={editPreviewUrl}
                                          controls
                                          preload="metadata"
                                          onTimeUpdate={(e) =>
                                            setEditPreviewSec(
                                              Math.floor(e.currentTarget.currentTime || 0)
                                            )
                                          }
                                        />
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
                                          onClick={() =>
                                            setEditStartInput(formatDuration(editPreviewSec))
                                          }
                                        >
                                          Usar {formatDuration(editPreviewSec)}
                                        </button>
                                      )}
                                      {editFile &&
                                        editParsedStart.valid &&
                                        editParsedStart.seconds > 0 && (
                                          <button
                                            type="button"
                                            className="btn btn-secondary btn-sm"
                                            onClick={() => {
                                              if (editAudioRef.current) {
                                                editAudioRef.current.currentTime =
                                                  editParsedStart.seconds;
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
                              </div>
                            )}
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
                      {(submittedRecord.phone || lastSubmittedPhone) && (
                        <a
                          href={buildWhatsAppLink(
                            submittedRecord.phone || lastSubmittedPhone,
                            `${buildReceiptText(submittedRecord)}\nLink para consultar: ${window.location.origin}`
                          )}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-whatsapp"
                        >
                          <MessageCircle size={16} />
                          <span>Salvar no meu WhatsApp</span>
                        </a>
                      )}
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
                      {siteSettings.locations.length <= 6 ? (
                        <div className="field-label" id="locationGroupLabel">
                          <span>Local da formatura</span>
                          <span className="field-hint">Obrigatório</span>
                        </div>
                      ) : (
                        <label className="field-label" htmlFor="locationSelect">
                          <span>Local da formatura</span>
                          <span className="field-hint">Obrigatório</span>
                        </label>
                      )}

                      {siteSettings.locations.length <= 6 ? (
                        <div
                          className="location-grid"
                          role="radiogroup"
                          aria-labelledby="locationGroupLabel"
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
                      {!selectedFile ? (
                        <label className="field-label" htmlFor="audioFile">
                          <span>Arquivo da música</span>
                          <span className="field-hint">
                            {formatsLabel} • até {APP_CONFIG.maxFileSizeMB} MB
                          </span>
                        </label>
                      ) : (
                        <div className="field-label">
                          <span>Arquivo da música</span>
                          <span className="field-hint">
                            {formatsLabel} • até {APP_CONFIG.maxFileSizeMB} MB
                          </span>
                        </div>
                      )}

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
                                <span>
                                  {useOptimizedAudio && optState.status === 'ready' && optState.file ? (
                                    <>
                                      <s style={{ opacity: 0.6 }}>{formatBytes(selectedFile.size)}</s>{' '}
                                      <strong style={{ color: 'var(--success)' }}>
                                        {formatBytes(optState.file.size)}
                                      </strong>
                                    </>
                                  ) : (
                                    formatBytes(selectedFile.size)
                                  )}
                                </span>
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

                          {/* Indicador de Compressão Turbo 3G + Pré-Upload Antecipado */}
                          {optState.status === 'compressing' && useOptimizedAudio && (
                            <div className="turbo-status-pill">
                              <Zap size={13} />
                              <span>
                                Otimizando áudio para envio rápido em 3G/4G ({optState.pct}%)...
                              </span>
                            </div>
                          )}

                          {optState.status === 'ready' && optState.file && (
                            <div className="turbo-ready-row">
                              <div className="turbo-status-pill ready">
                                <Zap size={13} />
                                <span>
                                  {useOptimizedAudio
                                    ? `Modo Rápido ativo: -${Math.round(optState.savedRatio * 100)}% de tamanho (envia até ${Math.max(2, Math.round(selectedFile.size / optState.file.size))}x mais rápido no 3G!)`
                                    : 'Modo Rápido desativado (enviando tamanho original)'}
                                </span>
                              </div>
                              <label className="turbo-toggle-label">
                                <input
                                  type="checkbox"
                                  checked={useOptimizedAudio}
                                  disabled={isSubmitting}
                                  onChange={(e) => {
                                    const checked = e.target.checked;
                                    setUseOptimizedAudio(checked);
                                    const nextFile = checked && optState.file ? optState.file : selectedFile;
                                    precomputedShaRef.current = {
                                      file: nextFile,
                                      promise: computeFileSha256(nextFile).catch(() => '')
                                    };
                                  }}
                                />
                                <span>Envio rápido</span>
                              </label>
                            </div>
                          )}

                          {preuploadRatio > 0 && !isSubmitting && (
                            <div className="preupload-badge">
                              <Zap size={12} />
                              <span>
                                {preuploadRatio >= 1
                                  ? 'Upload adiantado em 2º plano: 100% pronto! Basta clicar em Enviar.'
                                  : `Adiantando envio em 2º plano: ${Math.round(preuploadRatio * 100)}% enviado...`}
                              </span>
                            </div>
                          )}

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
                      <div className="field-label" id="startModeGroupLabel">
                        <span>Onde a sua música deve começar?</span>
                        <span className="field-hint">Obrigatório</span>
                      </div>
                      <div
                        className="start-mode-grid"
                        role="radiogroup"
                        aria-labelledby="startModeGroupLabel"
                      >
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
                            aria-label="Minuto e segundo de início da música"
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

                    {classDuplicateWarning && (
                      <div className="class-dup-warning-box" role="alert">
                        <div className="class-dup-header">
                          <AlertTriangle size={18} />
                          <strong>Atenção: música repetida na turma ({location})</strong>
                        </div>
                        <p>
                          Outro formando deste mesmo local (
                          <strong>{classDuplicateWarning.matchedStudent}</strong>) já enviou esta
                          mesma música
                          {classDuplicateWarning.matchedSong
                            ? ` ("${classDuplicateWarning.matchedSong}")`
                            : ''}
                          . Recomendamos escolher outra para sua entrada ser exclusiva!
                        </p>
                        <div className="class-dup-actions">
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={clearFile}
                          >
                            Escolher outra música
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isSubmitting}
                            onClick={() => executeStudentSubmission(true)}
                          >
                            Enviar esta mesmo assim
                          </button>
                        </div>
                      </div>
                    )}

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
