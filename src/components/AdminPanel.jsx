import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  Disc3,
  ExternalLink,
  FileSpreadsheet,
  FolderOpen,
  Loader2,
  Lock,
  LogOut,
  Music,
  RefreshCw,
  Settings,
  Unlock,
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  deleteAllSubmissions,
  deleteSubmission,
  downloadSubmissionBlob,
  getCachedFormStatus,
  getServiceMode,
  listSubmissions,
  restoreAdminSessionAndList,
  saveAdminSettings,
  saveCeremonyOrdersMap,
  saveExpectedStudentsMap,
  sendAdminTestEmail,
  setSubmissionsStatus,
  signInAdmin,
  signOutAdmin,
  toggleSubmissionReviewed,
  updateSubmissionFile,
} from '../services/musicService.js';
import {
  compareSubmissionsByName,
  formatBytes,
  generateSubmissionsCsv,
  normalizeSongTitleForComparison,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  sanitizeFilenameBase,
  sanitizeFolderName,
  slugify,
  sortItemsByDjOrder,
  stripFileExtension,
} from '../utils/audioUtils.js';
import { buildCeremonyPrintHtml, openCeremonyPrintWindow } from '../utils/ceremonyPrint.js';
import { buildCeremonyPdfBytes, downloadCeremonyPdf } from '../utils/ceremonyPdf.js';
import { decodeAudioBlob, trimAudioBufferToWavBlob } from '../utils/audioTrimmer.js';
import AudioTrimmerModal from './AudioTrimmerModal.jsx';
import LiveDjMode from './LiveDjMode.jsx';
import AdminLogin from './admin/AdminLogin.jsx';
import AdminToolbar from './admin/AdminToolbar.jsx';
import SubmissionsTable from './admin/SubmissionsTable.jsx';
import ClassChecklistModal from './admin/ClassChecklistModal.jsx';
import OrganizationReportModal from './admin/OrganizationReportModal.jsx';
import WhatsAppTemplatesModal from './admin/WhatsAppTemplatesModal.jsx';
import AdminSettingsModal from './admin/AdminSettingsModal.jsx';
import EditSubmissionModal from './admin/EditSubmissionModal.jsx';
import CloseSubmissionsModal from './admin/CloseSubmissionsModal.jsx';
import {
  getLinkedSubmissions,
  loadManualDuplicateLinks,
  saveManualDuplicateLinks,
  setLinksForSubmission,
} from '../utils/manualDuplicates.js';
import ManualDuplicateModal from './admin/ManualDuplicateModal.jsx';
import ClearAllModal from './admin/ClearAllModal.jsx';

function triggerFileDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function AdminPanel() {
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);

  const [submissions, setSubmissions] = useState([]);
  const [siteSettings, setSiteSettings] = useState(() => getCachedFormStatus() || {});
  const [driveFolderUrl, setDriveFolderUrl] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [loadingList, setLoadingList] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  // Filtros e ordenação
  const [searchQuery, setSearchQuery] = useState('');
  const [locationFilter, setLocationFilter] = useState('all');
  const [reviewFilter, setReviewFilter] = useState('all');
  const [sortBy, setSortBy] = useState('newest');

  // Opções de ZIP
  const [autoTrimInZip, setAutoTrimInZip] = useState(false);
  const [numberZipByOrder, setNumberZipByOrder] = useState(true);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState('');

  // Áudio inline + barra fixa inferior
  const [playingId, setPlayingId] = useState(null);
  const [playingSubmission, setPlayingSubmission] = useState(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [audioLoadingId, setAudioLoadingId] = useState(null);
  const audioRef = useRef(null);
  const playingObjectUrlRef = useRef('');

  // Ações de linha / modais
  const [togglingReviewId, setTogglingReviewId] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [trimmingSubmission, setTrimmingSubmission] = useState(null);
  const [editingSubmission, setEditingSubmission] = useState(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const [showDjMode, setShowDjMode] = useState(false);
  const [showChecklistModal, setShowChecklistModal] = useState(false);
  const [checklistInitialLoc, setChecklistInitialLoc] = useState('');
  const [savingChecklist, setSavingChecklist] = useState(false);
  const [showOrgReportModal, setShowOrgReportModal] = useState(false);
  const [orgReportInitialScope, setOrgReportInitialScope] = useState('all');
  const [showTemplatesModal, setShowTemplatesModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [savingCloseStatus, setSavingCloseStatus] = useState(false);
  const [showClearAllModal, setShowClearAllModal] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [manualDuplicateLinks, setManualDuplicateLinks] = useState(loadManualDuplicateLinks);
  const [manualDupTarget, setManualDupTarget] = useState(null);

  const serviceMode = getServiceMode();
  const toastTimerRef = useRef(null);

  const showToast = useCallback((msg) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToastMessage(''), 4200);
  }, []);

  useEffect(() => {
    const ev = siteSettings.eventName || APP_CONFIG.eventName;
    if (ev) document.title = `Painel Admin — ${ev}`;
  }, [siteSettings.eventName]);

  useEffect(() => {
    let active = true;
    restoreAdminSessionAndList()
      .then((res) => {
        if (!active) return;
        if (res) {
          setAuthenticated(true);
          setSubmissions(res.submissions || []);
          if (res.settings) setSiteSettings(res.settings);
          if (res.driveFolderUrl) setDriveFolderUrl(res.driveFolderUrl);
          if (res.sheetUrl) setSheetUrl(res.sheetUrl);
        }
      })
      .finally(() => {
        if (active) setCheckingSession(false);
      });

    return () => {
      active = false;
      if (playingObjectUrlRef.current) URL.revokeObjectURL(playingObjectUrlRef.current);
      if (audioRef.current) audioRef.current.pause();
    };
  }, []);

  const handleLogin = async (e) => {
    e.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const res = await signInAdmin(password);
      setAuthenticated(true);
      setPassword('');
      setSubmissions(res?.submissions || []);
      if (res?.settings) setSiteSettings(res.settings);
      if (res?.driveFolderUrl) setDriveFolderUrl(res.driveFolderUrl);
      if (res?.sheetUrl) setSheetUrl(res.sheetUrl);
    } catch (err) {
      setLoginError(err?.message || 'Senha incorreta.');
    } finally {
      setLoginLoading(false);
    }
  };

  const handleLogout = async () => {
    await signOutAdmin();
    setAuthenticated(false);
    setSubmissions([]);
  };

  const handleRefresh = async () => {
    setLoadingList(true);
    try {
      const res = await listSubmissions();
      setSubmissions(res?.submissions || []);
      if (res?.settings) setSiteSettings(res.settings);
      if (res?.driveFolderUrl) setDriveFolderUrl(res.driveFolderUrl);
      if (res?.sheetUrl) setSheetUrl(res.sheetUrl);
      showToast('Lista atualizada.');
    } catch (err) {
      showToast(err?.message || 'Erro ao atualizar lista.');
    } finally {
      setLoadingList(false);
    }
  };

  const availableLocations = useMemo(() => {
    const base = siteSettings.locations || APP_CONFIG.locations;
    const set = new Set(base);
    submissions.forEach((s) => {
      if (s.location) set.add(s.location);
    });
    return Array.from(set);
  }, [siteSettings.locations, submissions]);

  // Detecta músicas repetidas (SHA-256 ou nome de arquivo parecido) E envios duplicados do mesmo formando
  const { duplicateIds, duplicateStudentIds, allDuplicateIds } = useMemo(() => {
    const titleCounts = new Map();
    const shaCounts = new Map();
    const studentNameCounts = new Map();
    const phoneCounts = new Map();

    const normStudentName = (raw) =>
      String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const normPhoneDigits = (raw) => String(raw || '').replace(/\D/g, '');

    submissions.forEach((s) => {
      const loc = String(s.location || '').trim().toLowerCase();
      const normSong = normalizeSongTitleForComparison(
        s.original_filename || s.download_filename || s.songTitle
      );
      if (normSong) {
        const key = `${loc}::${normSong}`;
        titleCounts.set(key, (titleCounts.get(key) || 0) + 1);
      }
      if (s.sha256) {
        const shaKey = `${loc}::${s.sha256}`;
        shaCounts.set(shaKey, (shaCounts.get(shaKey) || 0) + 1);
      }
      const sName = normStudentName(s.student_name || s.studentName);
      if (sName) {
        const nameKey = `${loc}::${sName}`;
        studentNameCounts.set(nameKey, (studentNameCounts.get(nameKey) || 0) + 1);
      }
      const digits = normPhoneDigits(s.phone);
      if (digits.length >= 8) {
        const phoneKey = `${loc}::${digits}`;
        phoneCounts.set(phoneKey, (phoneCounts.get(phoneKey) || 0) + 1);
      }
    });

    const songDupes = new Set();
    const studentDupes = new Set();
    const combined = new Set();

    submissions.forEach((s) => {
      const loc = String(s.location || '').trim().toLowerCase();
      const normSong = normalizeSongTitleForComparison(
        s.original_filename || s.download_filename || s.songTitle
      );
      const titleHit = normSong && (titleCounts.get(`${loc}::${normSong}`) || 0) > 1;
      const shaHit = s.sha256 && (shaCounts.get(`${loc}::${s.sha256}`) || 0) > 1;
      if (titleHit || shaHit) {
        songDupes.add(s.id);
        combined.add(s.id);
      }

      const sName = normStudentName(s.student_name || s.studentName);
      const digits = normPhoneDigits(s.phone);
      const nameHit = sName && (studentNameCounts.get(`${loc}::${sName}`) || 0) > 1;
      const phoneHit = digits.length >= 8 && (phoneCounts.get(`${loc}::${digits}`) || 0) > 1;
      if (nameHit || phoneHit) {
        studentDupes.add(s.id);
        combined.add(s.id);
      }

      if (getLinkedSubmissions(manualDuplicateLinks, s.id, submissions).length > 0) {
        combined.add(s.id);
      }
    });

    return { duplicateIds: songDupes, duplicateStudentIds: studentDupes, allDuplicateIds: combined };
  }, [submissions, manualDuplicateLinks]);

  const locationCounts = useMemo(() => {
    const map = {};
    availableLocations.forEach((loc) => {
      map[loc] = 0;
    });
    submissions.forEach((s) => {
      if (s.location) {
        map[s.location] = (map[s.location] || 0) + 1;
      }
    });
    return map;
  }, [availableLocations, submissions]);

  const stats = useMemo(() => {
    const total = submissions.length;
    const reviewed = submissions.filter((s) => s.reviewed).length;
    const pending = total - reviewed;
    const totalBytes = submissions.reduce((acc, s) => acc + (Number(s.file_size) || 0), 0);
    return {
      total,
      reviewed,
      pending,
      duplicates: allDuplicateIds.size,
      totalBytes,
    };
  }, [submissions, allDuplicateIds]);

  const filteredSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = submissions.filter((s) => {
      if (locationFilter !== 'all' && s.location !== locationFilter) return false;
      if (reviewFilter === 'pending' && s.reviewed) return false;
      if (reviewFilter === 'reviewed' && !s.reviewed) return false;
      if (reviewFilter === 'duplicates' && !allDuplicateIds.has(s.id)) return false;
      if (!q) return true;
      return [
        s.student_name || s.studentName,
        s.download_filename || s.original_filename || s.songTitle,
        s.songArtist,
        s.phone,
        s.protocol,
        s.location,
      ]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });

    if (sortBy === 'name') {
      return [...list].sort(compareSubmissionsByName);
    }
    if (sortBy === 'ceremony') {
      let localOrders = {};
      try {
        const raw = localStorage.getItem('formatura_dj_custom_order_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && typeof parsed === 'object') localOrders = parsed;
        }
      } catch {
        // ignora
      }
      const mergedOrders = {
        ...(siteSettings.ceremonyOrders || {}),
        ...localOrders,
      };
      const grouped = new Map();
      list.forEach((item) => {
        const loc = String(item.location || 'Geral').trim() || 'Geral';
        if (!grouped.has(loc)) grouped.set(loc, []);
        grouped.get(loc).push(item);
      });
      const locKeys = Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
      const result = [];
      locKeys.forEach((loc) => {
        const { sorted } = sortItemsByDjOrder(grouped.get(loc), {
          locationKey: loc,
          useCustomOrder: true,
          customOrders: mergedOrders,
        });
        result.push(...sorted);
      });
      return result;
    }
    return [...list].sort(
      (a, b) =>
        new Date(b.created_at || b.submittedAt || b.createdAt || 0) -
        new Date(a.created_at || a.submittedAt || a.createdAt || 0)
    );
  }, [submissions, searchQuery, locationFilter, reviewFilter, sortBy, siteSettings.ceremonyOrders, allDuplicateIds]);

  const handleTogglePlay = async (item) => {
    if (playingId === item.id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }

    setAudioLoadingId(item.id);
    try {
      const blob = await downloadSubmissionBlob(item);
      if (playingObjectUrlRef.current) URL.revokeObjectURL(playingObjectUrlRef.current);
      const url = URL.createObjectURL(blob);
      playingObjectUrlRef.current = url;
      setAudioUrl(url);
      setPlayingSubmission(item);
      setPlayingId(item.id);
    } catch (err) {
      showToast(err?.message || 'Não foi possível reproduzir este áudio.');
      setPlayingId(null);
    } finally {
      setAudioLoadingId(null);
    }
  };

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !audioUrl || !playingSubmission) return;
    const startParsed = parseStartTimeInput(
      playingSubmission.start_time || playingSubmission.startTime || '00:00'
    );
    const onLoaded = () => {
      if (startParsed.valid && startParsed.seconds > 0 && startParsed.seconds < el.duration) {
        el.currentTime = startParsed.seconds;
      }
      el.play().catch(() => {});
    };
    el.addEventListener('loadedmetadata', onLoaded, { once: true });
    el.load();
    return () => el.removeEventListener('loadedmetadata', onLoaded);
  }, [audioUrl, playingSubmission]);

  const handleToggleReviewed = async (item) => {
    setTogglingReviewId(item.id);
    try {
      const nextVal = !item.reviewed;
      await toggleSubmissionReviewed(item, nextVal);
      setSubmissions((prev) => prev.map((s) => (s.id === item.id ? { ...s, reviewed: nextVal } : s)));
    } catch (err) {
      showToast(err?.message || 'Erro ao atualizar conferência.');
    } finally {
      setTogglingReviewId(null);
    }
  };

  const handleDelete = async (item) => {
    const name = item.student_name || item.studentName || 'este formando';
    if (!window.confirm(`Excluir a música de ${name}?`)) return;
    setDeletingId(item.id);
    try {
      await deleteSubmission(item);
      setSubmissions((prev) => prev.filter((s) => s.id !== item.id));
      if (playingId === item.id) {
        audioRef.current?.pause();
        setPlayingId(null);
      }
      showToast('Envio excluído.');
    } catch (err) {
      showToast(err?.message || 'Erro ao excluir envio.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteAll = async (targetLocation = '') => {
    setClearingAll(true);
    try {
      const res = await deleteAllSubmissions(targetLocation);
      if (!targetLocation || (playingSubmission && playingSubmission.location === targetLocation)) {
        if (audioRef.current) audioRef.current.pause();
        if (playingObjectUrlRef.current) {
          URL.revokeObjectURL(playingObjectUrlRef.current);
          playingObjectUrlRef.current = '';
        }
        setPlayingId(null);
        setPlayingSubmission(null);
        setAudioUrl('');
      }
      if (!targetLocation) {
        setSubmissions([]);
      } else {
        setSubmissions((prev) =>
          prev.filter((s) => String(s.location || '').toLowerCase() !== targetLocation.toLowerCase())
        );
      }
      setShowClearAllModal(false);
      const scopeDesc = targetLocation ? ` de ${targetLocation}` : '';
      showToast(
        res?.deletedCount
          ? `${res.deletedCount} arquivos${scopeDesc} movidos para a Lixeira do Drive.`
          : `Arquivos${scopeDesc} limpos com sucesso.`
      );
    } catch (err) {
      showToast(err?.message || 'Erro ao limpar arquivos.');
    } finally {
      setClearingAll(false);
    }
  };

  const handleSaveEdit = async (submission, { newBaseName, newLocation, startTime }) => {
    setSavingEdit(true);
    try {
      const updated = await updateSubmissionFile(submission, {
        newBaseName,
        newLocation,
        startTime,
      });
      setSubmissions((prev) => prev.map((s) => (s.id === submission.id ? { ...s, ...updated } : s)));
      setEditingSubmission(null);
      showToast('Envio atualizado no Drive e na planilha.');
    } catch (err) {
      showToast(err?.message || 'Erro ao editar envio.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDownloadSingle = async (item) => {
    try {
      const name = item.student_name || item.studentName || 'arquivo';
      showToast(`Baixando ${name}...`);
      const blob = await downloadSubmissionBlob(item);
      triggerFileDownload(blob, item.download_filename || item.fileName || `${name}.mp3`);
    } catch (err) {
      showToast(err?.message || 'Erro ao baixar arquivo.');
    }
  };

  const getMergedCeremonyOrders = () => {
    let localOrders = {};
    try {
      const raw = localStorage.getItem('formatura_dj_custom_order_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') localOrders = parsed;
      }
    } catch {
      // ignora
    }
    return {
      ...(siteSettings.ceremonyOrders || {}),
      ...localOrders,
    };
  };

  const getDjQueueModePref = () => {
    try {
      const raw = localStorage.getItem('formatura_dj_queue_mode_v1');
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed === 'ceremony' || parsed === 'alpha' ? parsed : null;
    } catch {
      return null;
    }
  };

  const handleDownloadZip = async () => {
    if (!filteredSubmissions.length || downloadingZip) return;
    setDownloadingZip(true);
    setZipProgress('Iniciando...');
    try {
      const zip = new JSZip();
      const mergedOrders = getMergedCeremonyOrders();
      const djModePref = getDjQueueModePref();
      const hasAnySavedOrder = Object.values(mergedOrders).some(
        (arr) => Array.isArray(arr) && arr.length > 0
      );
      // Espelha o filtro/ordenação escolhida:
      // • Se o admin escolheu explicitamente "Nome (A–Z)", SEMPRE usa Ordem Alfabética A–Z.
      // • Caso contrário, espelha a Mesa do DJ: Roteiro Cerimonial personalizado se ativo, ou Ordem Alfabética A–Z.
      const useCustomOrder =
        sortBy !== 'name' &&
        (sortBy === 'ceremony' ||
          djModePref === 'ceremony' ||
          (djModePref === null && hasAnySavedOrder));

      // Agrupa por pasta/local (pastas em ordem alfabética)
      const byFolder = new Map();
      filteredSubmissions.forEach((item) => {
        const rawLoc = String(item.location || 'Geral').trim() || 'Geral';
        const folder = sanitizeFolderName(rawLoc);
        if (!byFolder.has(folder)) {
          byFolder.set(folder, { rawLoc, items: [], usedCustomOrder: false });
        }
        byFolder.get(folder).items.push(item);
      });

      const sortedFolderEntries = Array.from(byFolder.entries()).sort(([a], [b]) =>
        a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true })
      );

      const orderedEntries = [];
      for (const [folder, group] of sortedFolderEntries) {
        const { sorted, usedCustomOrder } = sortItemsByDjOrder(group.items, {
          locationKey: group.rawLoc,
          useCustomOrder,
          customOrders: mergedOrders,
        });
        group.items = sorted;
        group.usedCustomOrder = usedCustomOrder;
        sorted.forEach((item, localIdx) => {
          orderedEntries.push({
            folder,
            rawLoc: group.rawLoc,
            item,
            localIdx,
            folderTotal: sorted.length,
            hasCustomOrder: usedCustomOrder,
          });
        });
      }

      const usedZipPaths = new Set();
      // Usa a mesma data de modificação em todos os arquivos do ZIP para que o Windows Explorer
      // (que por padrão ordena Downloads por "Data de modificação ↓") mantenha sempre a ordem
      // alfabética/numérica correta, mesmo quando arquivos WAV grandes demoram mais para processar.
      const sharedZipDate = new Date();
      for (let i = 0; i < orderedEntries.length; i += 1) {
        const { folder, item, localIdx, folderTotal, hasCustomOrder } = orderedEntries[i];
        setZipProgress(`${i + 1}/${orderedEntries.length}`);
        const blob = await downloadSubmissionBlob(item);
        let finalBlob = blob;
        let finalName =
          item.download_filename ||
          item.fileName ||
          `${item.student_name || item.studentName || 'musica'}.mp3`;

        if (autoTrimInZip) {
          const parsed = parseStartTimeInput(item.start_time || item.startTime || '00:00');
          if (parsed.valid && parsed.seconds > 0) {
            try {
              const audioBuffer = await decodeAudioBlob(blob);
              if (parsed.seconds < audioBuffer.duration - 1) {
                finalBlob = trimAudioBufferToWavBlob(audioBuffer, parsed.seconds, audioBuffer.duration);
                finalName = `${stripFileExtension(finalName)}.wav`;
              }
            } catch {
              // Mantém original se decodificação falhar
            }
          }
        }

        // Numeração reinicia em 01_ dentro de cada pasta/turma (usa 3 dígitos se houver 100+ músicas)
        const padWidth = Math.max(2, String(folderTotal || 1).length);
        const prefix = numberZipByOrder ? `${String(localIdx + 1).padStart(padWidth, '0')}_` : '';
        const safeName = sanitizeFilenameBase(stripFileExtension(finalName));
        const ext = finalName.includes('.') ? finalName.slice(finalName.lastIndexOf('.')) : '.mp3';
        let zipPath = `${folder}/${prefix}${safeName}${ext}`;
        if (usedZipPaths.has(zipPath.toLowerCase())) {
          let dupCounter = 2;
          while (usedZipPaths.has(`${folder}/${prefix}${safeName} (${dupCounter})${ext}`.toLowerCase())) {
            dupCounter += 1;
          }
          zipPath = `${folder}/${prefix}${safeName} (${dupCounter})${ext}`;
        }
        usedZipPaths.add(zipPath.toLowerCase());
        const entryDate =
          hasCustomOrder && !numberZipByOrder
            ? new Date(sharedZipDate.getTime() - localIdx * 2000)
            : sharedZipDate;
        zip.file(zipPath, finalBlob, { date: entryDate });
      }

      // Inclui planilha CSV + Roteiro Cerimonial HTML pronto para abrir/imprimir offline no pen drive
      const orderedItemsFlat = orderedEntries.map((e) => e.item);
      const eventName = siteSettings.eventName || APP_CONFIG.eventName;
      const logoUrl = siteSettings.logoUrl || '';
      const csv = generateSubmissionsCsv(orderedItemsFlat);
      zip.file('lista_formandos.csv', `\uFEFF${csv}`, { date: sharedZipDate });

      const rootScopeTitle =
        sortedFolderEntries.length === 1 ? sortedFolderEntries[0][1].rawLoc : 'Todos os locais';
      const anyCustom = orderedEntries.some((e) => e.hasCustomOrder);
      const rootOrderLabel = anyCustom
        ? 'Roteiro Cerimonial (ordem personalizada)'
        : 'Ordem Alfabética (A–Z)';
      const expectedStudentsMap = siteSettings.expectedStudents || {};
      zip.file(
        'roteiro_cerimonial.html',
        buildCeremonyPrintHtml({
          items: orderedItemsFlat,
          eventName,
          logoUrl,
          scopeTitle: rootScopeTitle,
          documentType: 'ceremony',
          orderLabel: rootOrderLabel,
          autoPrint: false,
          expectedStudentsMap,
          allSubmissions: submissions,
        }),
        { date: sharedZipDate }
      );
      zip.file(
        'roteiro_cerimonial.pdf',
        buildCeremonyPdfBytes({
          items: orderedItemsFlat,
          eventName,
          scopeTitle: rootScopeTitle,
          documentType: 'ceremony',
          orderLabel: rootOrderLabel,
          expectedStudentsMap,
          allSubmissions: submissions,
        }),
        { date: sharedZipDate }
      );

      if (sortedFolderEntries.length > 1) {
        for (const [folder, group] of sortedFolderEntries) {
          const groupOrderLabel = group.usedCustomOrder
            ? 'Roteiro Cerimonial (ordem personalizada)'
            : 'Ordem Alfabética (A–Z)';
          zip.file(
            `${folder}/roteiro_cerimonial.html`,
            buildCeremonyPrintHtml({
              items: group.items,
              eventName,
              logoUrl,
              scopeTitle: group.rawLoc,
              documentType: 'ceremony',
              orderLabel: groupOrderLabel,
              autoPrint: false,
              expectedStudentsMap,
              allSubmissions: submissions,
            }),
            { date: sharedZipDate }
          );
          zip.file(
            `${folder}/roteiro_cerimonial.pdf`,
            buildCeremonyPdfBytes({
              items: group.items,
              eventName,
              scopeTitle: group.rawLoc,
              documentType: 'ceremony',
              orderLabel: groupOrderLabel,
              expectedStudentsMap,
              allSubmissions: submissions,
            }),
            { date: sharedZipDate }
          );
        }
      }

      setZipProgress('Compactando...');
      const content = await zip.generateAsync({ type: 'blob' });
      const eventSlug = slugify(eventName) || 'formatura';
      triggerFileDownload(content, `musicas-${eventSlug}.zip`);
      showToast(
        anyCustom
          ? 'ZIP baixado na ordem do Roteiro Cerimonial (com CSV, HTML e PDF)!'
          : 'ZIP baixado em Ordem Alfabética A–Z (com CSV, HTML e PDF)!'
      );
    } catch (err) {
      showToast(err?.message || 'Erro ao gerar ZIP.');
    } finally {
      setDownloadingZip(false);
      setZipProgress('');
    }
  };

  const getExportOrderedItems = () => {
    const mergedOrders = getMergedCeremonyOrders();
    const djModePref = getDjQueueModePref();
    const hasAnySavedOrder = Object.values(mergedOrders).some(
      (arr) => Array.isArray(arr) && arr.length > 0
    );
    // Se o admin escolheu explicitamente "Nome (A–Z)", respeita A–Z.
    // Caso contrário, espelha a Mesa do DJ: Roteiro Cerimonial personalizado se ativo, ou Ordem Alfabética (A–Z).
    const useCustomOrder =
      sortBy !== 'name' &&
      (sortBy === 'ceremony' ||
        djModePref === 'ceremony' ||
        (djModePref === null && hasAnySavedOrder));

    if (locationFilter !== 'all') {
      const { sorted, usedCustomOrder } = sortItemsByDjOrder(filteredSubmissions, {
        locationKey: locationFilter,
        useCustomOrder,
        customOrders: mergedOrders,
      });
      return {
        items: sorted,
        usedCustomOrder,
        orderLabel: usedCustomOrder
          ? 'Roteiro Cerimonial (ordem personalizada)'
          : 'Ordem Alfabética (A–Z)',
      };
    }

    if (useCustomOrder && Array.isArray(mergedOrders.ALL) && mergedOrders.ALL.length > 0) {
      const { sorted, usedCustomOrder } = sortItemsByDjOrder(filteredSubmissions, {
        locationKey: 'ALL',
        useCustomOrder: true,
        customOrders: mergedOrders,
      });
      return {
        items: sorted,
        usedCustomOrder,
        orderLabel: usedCustomOrder
          ? 'Roteiro Cerimonial (ordem personalizada)'
          : 'Ordem Alfabética (A–Z)',
      };
    }

    const byLoc = new Map();
    filteredSubmissions.forEach((item) => {
      const loc = String(item.location || 'Geral').trim() || 'Geral';
      if (!byLoc.has(loc)) byLoc.set(loc, []);
      byLoc.get(loc).push(item);
    });
    const sortedLocs = Array.from(byLoc.keys()).sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const combined = [];
    let anyCustom = false;
    for (const loc of sortedLocs) {
      const { sorted, usedCustomOrder } = sortItemsByDjOrder(byLoc.get(loc), {
        locationKey: loc,
        useCustomOrder,
        customOrders: mergedOrders,
      });
      if (usedCustomOrder) anyCustom = true;
      combined.push(...sorted);
    }
    return {
      items: combined,
      usedCustomOrder: anyCustom,
      orderLabel: anyCustom
        ? 'Roteiro Cerimonial (ordem personalizada)'
        : sortedLocs.length > 1
          ? 'Ordem Alfabética por Local (A–Z)'
          : 'Ordem Alfabética (A–Z)',
    };
  };

  const handleExportCsv = () => {
    const { items } = getExportOrderedItems();
    const csv = generateSubmissionsCsv(items);
    const eventSlug = slugify(siteSettings.eventName || APP_CONFIG.eventName) || 'formatura';
    triggerFileDownload(new Blob([csv], { type: 'text/csv;charset=utf-8;' }), `musicas-${eventSlug}.csv`);
  };

  const buildCurrentPrintOptions = () => {
    const scopeTitle = locationFilter === 'all' ? 'Todos os locais' : locationFilter;
    const { items, usedCustomOrder, orderLabel } = getExportOrderedItems();
    return {
      items,
      allSubmissions: submissions,
      expectedStudentsMap: siteSettings.expectedStudents || {},
      eventName: siteSettings.eventName || APP_CONFIG.eventName,
      logoUrl: siteSettings.logoUrl || '',
      scopeTitle,
      documentType: sortBy === 'ceremony' || usedCustomOrder ? 'ceremony' : 'admin-list',
      orderLabel,
    };
  };

  const handleDownloadPdf = () => {
    try {
      const filename = downloadCeremonyPdf(buildCurrentPrintOptions());
      showToast(`PDF baixado: ${filename}`);
    } catch (err) {
      showToast(err?.message || 'Não foi possível gerar o PDF.');
    }
  };

  const handlePrintList = () => {
    const printOpts = buildCurrentPrintOptions();
    const opened = openCeremonyPrintWindow(printOpts);
    if (!opened) {
      const filename = downloadCeremonyPdf(printOpts);
      showToast(`Pop-up bloqueado — PDF baixado diretamente (${filename})!`);
    }
  };

  const handleToggleSubmissionsStatus = async ({ submissionsOpen, closedMessage }) => {
    setSavingCloseStatus(true);
    try {
      const updated = await setSubmissionsStatus({ submissionsOpen, closedMessage });
      if (updated) setSiteSettings(updated);
      setShowCloseModal(false);
      showToast(submissionsOpen ? 'Envios reabertos!' : 'Envios encerrados manualmente.');
    } catch (err) {
      showToast(err?.message || 'Erro ao alterar status.');
    } finally {
      setSavingCloseStatus(false);
    }
  };

  const handleSaveSettings = async (nextSettings) => {
    try {
      const saved = await saveAdminSettings(nextSettings);
      if (saved) setSiteSettings(saved);
      showToast('Configurações salvas!');
      return true;
    } catch (err) {
      showToast(err?.message || 'Erro ao salvar configurações.');
      return false;
    }
  };

  const handleSendTestEmail = async (email) => {
    try {
      await sendAdminTestEmail(email);
      showToast(`E-mail de teste enviado para ${email}!`);
    } catch (err) {
      showToast(err?.message || 'Falha ao enviar e-mail de teste.');
    }
  };

  const handleSaveExpectedMap = async (nextMap) => {
    setSavingChecklist(true);
    try {
      const saved = await saveExpectedStudentsMap(nextMap);
      if (saved) setSiteSettings(saved);
      showToast('Lista oficial salva na planilha!');
      return true;
    } catch (err) {
      showToast(err?.message || 'Erro ao salvar lista oficial.');
      return false;
    } finally {
      setSavingChecklist(false);
    }
  };

  const handleSaveCeremonyOrders = async (nextOrdersMap) => {
    const saved = await saveCeremonyOrdersMap(nextOrdersMap);
    if (saved) {
      setSiteSettings((prev) => ({
        ...prev,
        ...saved,
        ceremonyOrders: saved.ceremonyOrders || nextOrdersMap,
      }));
    }
    return saved;
  };

  const handleSaveManualDuplicates = (submission, targetIds) => {
    if (!submission) return;
    setManualDuplicateLinks((prev) => {
      const next = setLinksForSubmission(prev, submission.id, targetIds);
      saveManualDuplicateLinks(next);
      return next;
    });
    setManualDupTarget(null);
    if (Array.isArray(targetIds) && targetIds.length > 0) {
      showToast(
        `Música marcada como repetida com ${targetIds.length} ${targetIds.length === 1 ? 'formando' : 'formandos'}.`
      );
    } else {
      showToast('Marcação de música repetida removida.');
    }
  };

  const manualDuplicateModal = (
    <ManualDuplicateModal
      submission={manualDupTarget}
      allSubmissions={submissions}
      initialLinkedIds={
        manualDupTarget ? manualDuplicateLinks[String(manualDupTarget.id)] || [] : []
      }
      onClose={() => setManualDupTarget(null)}
      onSave={handleSaveManualDuplicates}
    />
  );

  if (checkingSession) {
    return (
      <div className="page-wrapper">
        <div className="login-wrapper">
          <div className="card login-card" style={{ textAlign: 'center', padding: '2.5rem' }}>
            <Loader2 size={28} className="spin" style={{ marginBottom: '0.75rem', color: '#e6b85c' }} />
            <p style={{ margin: 0, color: '#cbd5e1' }}>Verificando sessão da organização...</p>
          </div>
        </div>
      </div>
    );
  }

  if (!authenticated) {
    return (
      <AdminLogin
        password={password}
        setPassword={setPassword}
        loginError={loginError}
        loginLoading={loginLoading}
        serviceMode={serviceMode}
        eventName={siteSettings.eventName}
        onSubmit={handleLogin}
      />
    );
  }

  if (showDjMode) {
    return (
      <>
        <LiveDjMode
          submissions={submissions}
          allLocations={availableLocations}
          initialLocation={locationFilter === 'all' ? 'ALL' : locationFilter}
          eventName={siteSettings.eventName || APP_CONFIG.eventName}
          logoUrl={siteSettings.logoUrl || ''}
          expectedStudentsMap={siteSettings.expectedStudents || {}}
          savedCeremonyOrders={siteSettings.ceremonyOrders || {}}
          onSaveCeremonyOrders={handleSaveCeremonyOrders}
          manualDuplicateLinks={manualDuplicateLinks}
          onOpenManualDuplicate={(item) => setManualDupTarget(item)}
          onClose={() => setShowDjMode(false)}
        />
        {manualDuplicateModal}
        {toastMessage && (
          <div className="admin-toast" role="status" aria-live="polite">
            {toastMessage}
          </div>
        )}
      </>
    );
  }

  const hasAnyDeadline = Boolean(
    siteSettings.deadlineAt ||
      Object.values(siteSettings.locationDeadlines || {}).some((v) => Boolean(v))
  );

  return (
    <div className="page-wrapper">
      <main className="admin-shell">
        <header className="admin-topbar">
          <div className="admin-brand">
            <h1>{siteSettings.eventName || APP_CONFIG.eventName}</h1>
            <p className="admin-brand-sub">Painel de Organização • Gestão de Músicas</p>
          </div>

          <div className="topbar-actions">
            <a href="#/" className="btn btn-secondary btn-sm">
              <ArrowLeft size={15} />
              <span>Formulário</span>
            </a>
            {driveFolderUrl && (
              <a
                href={driveFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
                title="Abrir pasta de músicas no Google Drive"
              >
                <FolderOpen size={15} />
                <span>Drive</span>
                <ExternalLink size={12} />
              </a>
            )}
            {sheetUrl && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
                title="Abrir planilha no Google Sheets"
              >
                <FileSpreadsheet size={15} />
                <span>Planilha</span>
                <ExternalLink size={12} />
              </a>
            )}
            <button
              type="button"
              className="btn-dj-launch btn-sm"
              onClick={() => setShowDjMode(true)}
              disabled={submissions.length === 0}
            >
              <Disc3 size={16} />
              <span>Modo DJ ao Vivo</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setShowSettingsModal(true)}>
              <Settings size={15} />
              <span>Configurações</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={handleRefresh}
              disabled={loadingList}
            >
              <RefreshCw size={15} className={loadingList ? 'spin' : ''} />
              <span>Atualizar</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout} title="Sair">
              <LogOut size={15} />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {/* Barra de status e prazos */}
        <section className={`submission-status-bar ${siteSettings.submissionsOpen ? 'open' : 'closed'}`}>
          <div className="submission-status-info">
            <span className={`status-dot ${siteSettings.submissionsOpen ? 'open' : 'closed'}`} />
            <div>
              <div className="submission-status-title">
                Formulário {siteSettings.submissionsOpen ? 'ABERTO para envios' : 'ENCERRADO manualmente'}
              </div>
              <div className="submission-status-sub">
                {hasAnyDeadline
                  ? 'Fechamento automático configurado por local'
                  : 'Nenhum prazo automático definido'}
              </div>
            </div>
          </div>
          <div className="submission-status-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowSettingsModal(true)}>
              <Clock3 size={14} />
              <span>{hasAnyDeadline ? 'Alterar Prazos' : 'Definir Prazos'}</span>
            </button>
            <button
              type="button"
              className={`btn btn-sm ${siteSettings.submissionsOpen ? 'btn-danger' : 'btn-secondary'}`}
              onClick={() => setShowCloseModal(true)}
            >
              {siteSettings.submissionsOpen ? <Lock size={14} /> : <Unlock size={14} />}
              <span>{siteSettings.submissionsOpen ? 'Encerrar envios' : 'Reabrir envios'}</span>
            </button>
          </div>
        </section>

        {/* Estatísticas */}
        <section className="stats-grid">
          <button
            type="button"
            className={`stat-card stat-card-btn ${reviewFilter === 'all' ? 'active' : ''}`}
            onClick={() => setReviewFilter('all')}
          >
            <div className="stat-label">
              <Music size={13} />
              <span>Total de Músicas</span>
            </div>
            <div className="stat-value gold">{stats.total}</div>
          </button>

          <button
            type="button"
            className={`stat-card stat-card-btn ${reviewFilter === 'pending' ? 'active' : ''}`}
            onClick={() => setReviewFilter(reviewFilter === 'pending' ? 'all' : 'pending')}
          >
            <div className="stat-label">
              <Clock3 size={13} />
              <span>Pendentes de conferência</span>
            </div>
            <div className="stat-value">{stats.pending}</div>
          </button>

          <button
            type="button"
            className={`stat-card stat-card-btn ${reviewFilter === 'reviewed' ? 'active' : ''}`}
            onClick={() => setReviewFilter(reviewFilter === 'reviewed' ? 'all' : 'reviewed')}
          >
            <div className="stat-label">
              <CheckCircle2 size={13} />
              <span>Conferidas</span>
            </div>
            <div className="stat-value">
              {stats.reviewed} / {stats.total}
            </div>
          </button>

          <button
            type="button"
            className={`stat-card stat-card-btn ${reviewFilter === 'duplicates' ? 'active' : ''}`}
            onClick={() => setReviewFilter(reviewFilter === 'duplicates' ? 'all' : 'duplicates')}
            title="Clique para filtrar apenas as músicas repetidas"
          >
            <div className="stat-label">
              <AlertTriangle size={13} />
              <span>Músicas repetidas</span>
            </div>
            <div className={`stat-value ${stats.duplicates > 0 ? 'warn' : ''}`}>{stats.duplicates}</div>
          </button>

          <div className="stat-card">
            <div className="stat-label">Espaço Total</div>
            <div className="stat-value">{formatBytes(stats.totalBytes)}</div>
          </div>
        </section>

        {/* Abas rápidas por pasta/local */}
        <div className="location-tabs" role="tablist" aria-label="Filtrar por local">
          <button
            type="button"
            role="tab"
            aria-selected={locationFilter === 'all'}
            className={`location-tab ${locationFilter === 'all' ? 'active' : ''}`}
            onClick={() => setLocationFilter('all')}
          >
            <span>Todos os locais</span>
            <span className="location-tab-count">{submissions.length}</span>
          </button>

          {availableLocations.map((loc) => (
            <button
              key={loc}
              type="button"
              role="tab"
              aria-selected={locationFilter === loc}
              className={`location-tab ${locationFilter === loc ? 'active' : ''}`}
              onClick={() => setLocationFilter(loc)}
            >
              <span>{loc}</span>
              <span className="location-tab-count">{locationCounts[loc] || 0}</span>
            </button>
          ))}
        </div>

        <AdminToolbar
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          locationFilter={locationFilter}
          onLocationFilterChange={setLocationFilter}
          availableLocations={availableLocations}
          reviewFilter={reviewFilter}
          onReviewFilterChange={setReviewFilter}
          sortBy={sortBy}
          onSortChange={setSortBy}
          autoTrimInZip={autoTrimInZip}
          onToggleAutoTrim={setAutoTrimInZip}
          numberZipByOrder={numberZipByOrder}
          onToggleNumberZip={setNumberZipByOrder}
          onPrintList={handlePrintList}
          onDownloadPdf={handleDownloadPdf}
          onExportCsv={handleExportCsv}
          onDownloadZip={handleDownloadZip}
          zipProgress={zipProgress}
          downloadingZip={downloadingZip}
          totalFiltered={filteredSubmissions.length}
          totalAll={submissions.length}
          onOpenTemplates={() => setShowTemplatesModal(true)}
          onOpenChecklist={() => {
            setChecklistInitialLoc(
              locationFilter === 'all' ? availableLocations[0] || '' : locationFilter
            );
            setShowChecklistModal(true);
          }}
          onOpenOrgReport={() => {
            setOrgReportInitialScope(locationFilter || 'all');
            setShowOrgReportModal(true);
          }}
          onOpenClearAll={() => setShowClearAllModal(true)}
        />

        <SubmissionsTable
          items={filteredSubmissions}
          allSubmissions={submissions}
          eventName={siteSettings.eventName}
          playingId={playingId}
          audioLoadingId={audioLoadingId}
          togglingReviewId={togglingReviewId}
          deletingId={deletingId}
          duplicateIds={duplicateIds}
          duplicateStudentIds={duplicateStudentIds}
          manualDuplicateLinks={manualDuplicateLinks}
          onTogglePlay={handleTogglePlay}
          onOpenTrimmer={(item) => setTrimmingSubmission(item)}
          onDownloadSingle={handleDownloadSingle}
          onToggleReviewed={handleToggleReviewed}
          onOpenManualDuplicate={(item) => setManualDupTarget(item)}
          onOpenEdit={(item) => setEditingSubmission(item)}
          onDelete={handleDelete}
        />

        {/* Player fixo inferior */}
        {playingSubmission && audioUrl && (
          <div className="player-bar">
            <div className="player-info">
              <div className="player-title">
                {playingSubmission.location} /{' '}
                {playingSubmission.download_filename || playingSubmission.original_filename}
              </div>
              <div className="player-subtitle">
                {playingSubmission.student_name} • {playingSubmission.phone}
                {normalizeStartTimeDisplay(playingSubmission.start_time)
                  ? ` • Início: ${normalizeStartTimeDisplay(playingSubmission.start_time)}`
                  : ''}
              </div>
            </div>
            {normalizeStartTimeDisplay(playingSubmission.start_time) && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  const parsed = parseStartTimeInput(playingSubmission.start_time);
                  if (audioRef.current && parsed.valid) {
                    audioRef.current.currentTime = parsed.seconds;
                    audioRef.current.play().catch(() => {});
                  }
                }}
              >
                Pular para {normalizeStartTimeDisplay(playingSubmission.start_time)}
              </button>
            )}
            <audio
              ref={audioRef}
              className="player-audio"
              src={audioUrl}
              controls
              onPlay={() => setPlayingId(playingSubmission.id)}
              onPause={() => setPlayingId(null)}
              onEnded={() => setPlayingId(null)}
            />
          </div>
        )}
      </main>

      {toastMessage && (
        <div className="admin-toast" role="status" aria-live="polite">
          {toastMessage}
        </div>
      )}

      {trimmingSubmission && (
        <AudioTrimmerModal
          submission={trimmingSubmission}
          onClose={() => setTrimmingSubmission(null)}
          onSavedToDrive={(updated) => {
            setSubmissions((prev) =>
              prev.map((s) => (s.id === trimmingSubmission.id ? { ...s, ...updated } : s))
            );
            showToast('Áudio cortado e salvo no Drive!');
          }}
        />
      )}

      <EditSubmissionModal
        submission={editingSubmission}
        locations={availableLocations}
        onClose={() => setEditingSubmission(null)}
        onSave={handleSaveEdit}
        saving={savingEdit}
      />

      {manualDuplicateModal}

      <ClassChecklistModal
        isOpen={showChecklistModal}
        onClose={() => setShowChecklistModal(false)}
        locations={availableLocations}
        initialLocation={
          checklistInitialLoc || (locationFilter === 'all' ? availableLocations[0] : locationFilter)
        }
        siteSettings={siteSettings}
        submissions={submissions}
        expectedStudentsMap={siteSettings.expectedStudents || {}}
        onSaveExpectedMap={handleSaveExpectedMap}
        onOpenOrgReport={(scope) => {
          setShowChecklistModal(false);
          setOrgReportInitialScope(scope || 'all');
          setShowOrgReportModal(true);
        }}
        isSaving={savingChecklist}
        showToast={showToast}
      />

      <OrganizationReportModal
        isOpen={showOrgReportModal}
        onClose={() => setShowOrgReportModal(false)}
        locations={availableLocations}
        initialScope={orgReportInitialScope}
        siteSettings={siteSettings}
        submissions={submissions}
        expectedStudentsMap={siteSettings.expectedStudents || {}}
        onOpenChecklist={(loc) => {
          setShowOrgReportModal(false);
          setChecklistInitialLoc(loc || availableLocations[0] || '');
          setShowChecklistModal(true);
        }}
        showToast={showToast}
      />

      <WhatsAppTemplatesModal
        isOpen={showTemplatesModal}
        onClose={() => setShowTemplatesModal(false)}
        locations={availableLocations}
        siteSettings={siteSettings}
        expectedStudentsMap={siteSettings.expectedStudents || {}}
        submissions={submissions}
        showToast={showToast}
      />

      <AdminSettingsModal
        isOpen={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        siteSettings={siteSettings}
        onSaveSettings={handleSaveSettings}
        onSendTestEmail={handleSendTestEmail}
        showToast={showToast}
      />

      <CloseSubmissionsModal
        isOpen={showCloseModal}
        currentlyOpen={Boolean(siteSettings.submissionsOpen)}
        defaultMessage={siteSettings.closedMessage}
        onClose={() => setShowCloseModal(false)}
        onConfirm={handleToggleSubmissionsStatus}
        saving={savingCloseStatus}
      />

      <ClearAllModal
        isOpen={showClearAllModal}
        totalCount={submissions.length}
        locations={availableLocations}
        locationCounts={locationCounts}
        initialLocation={locationFilter === 'all' ? '' : locationFilter}
        onClose={() => setShowClearAllModal(false)}
        onConfirm={handleDeleteAll}
        deleting={clearingAll}
      />
    </div>
  );
}
