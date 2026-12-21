import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Cloud,
  CloudUpload,
  Download,
  Eye,
  EyeOff,
  Folder,
  GripVertical,
  HardDriveDownload,
  Link2,
  ListOrdered,
  Loader2,
  Monitor,
  Pause,
  Play,
  Printer,
  Repeat,
  RotateCcw,
  Scissors,
  SkipBack,
  SkipForward,
  Sliders,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff
} from 'lucide-react';
import {
  clearAllOfflineAudioBlobs,
  downloadSubmissionBlob,
  isAudioBlobCached,
  listOfflineCachedKeys
} from '../services/musicService.js';
import {
  buildChecklistNameResolver,
  compareSubmissionsByName,
  formatDuration,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  parseStartTimeInput
} from '../utils/audioUtils.js';
import { downloadCeremonyPdf, openCeremonyPrintWindow } from '../utils/ceremonyPrint.js';
import { formatLinkedNamesShort, getLinkedSubmissions } from '../utils/manualDuplicates.js';

const DJ_CUSTOM_ORDER_KEY = 'formatura_dj_custom_order_v1';
const DJ_PLAYED_IDS_KEY = 'formatura_dj_played_ids_v1';
const DJ_QUEUE_MODE_KEY = 'formatura_dj_queue_mode_v1';
const DJ_FADE_IN_KEY = 'formatura_dj_fade_in_v1';

function readJsonStorage(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export default function LiveDjMode({
  submissions,
  allLocations,
  initialLocation,
  eventName = 'Formatura',
  logoUrl = '',
  expectedStudentsMap = {},
  savedCeremonyOrders = {},
  onSaveCeremonyOrders,
  manualDuplicateLinks = {},
  onOpenManualDuplicate,
  onClose,
}) {
  const [selectedLocation, setSelectedLocation] = useState(initialLocation || 'ALL');
  const [search, setSearch] = useState('');
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine !== false : true
  );

  // Modo da fila: 'alpha' (A-Z) | 'ceremony' (ordem personalizada do cerimonial)
  const [queueMode, setQueueMode] = useState(() =>
    readJsonStorage(DJ_QUEUE_MODE_KEY, 'alpha') === 'ceremony' ? 'ceremony' : 'alpha'
  );
  // Mapa { [scopeKey]: [id1, id2, ...] } — mescla nuvem (Planilha) com ajustes locais sem perder nada
  const [customOrders, setCustomOrders] = useState(() => {
    const local = readJsonStorage(DJ_CUSTOM_ORDER_KEY, {});
    const cloud = savedCeremonyOrders && typeof savedCeremonyOrders === 'object' ? savedCeremonyOrders : {};
    return { ...cloud, ...(local && typeof local === 'object' ? local : {}) };
  });
  const [draggedId, setDraggedId] = useState(null);
  const [savingCloudOrder, setSavingCloudOrder] = useState(false);
  const [cloudOrderNotice, setCloudOrderNotice] = useState('');

  // Controle de cache offline permanente (IndexedDB + memória)
  const [preloading, setPreloading] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState({ done: 0, total: 0 });
  const [cachedIds, setCachedIds] = useState(() => {
    const set = new Set();
    submissions.forEach((s) => {
      if (isAudioBlobCached(s.file_id || s.id)) set.add(s.id);
    });
    return set;
  });

  // Estado do Deck ativo
  const [currentTrack, setCurrentTrack] = useState(null);
  const [loadingTrackId, setLoadingTrackId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFading, setIsFading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [autoVolumeEnabled, setAutoVolumeEnabled] = useState(true);
  const [fadeInEnabled, setFadeInEnabled] = useState(() =>
    readJsonStorage(DJ_FADE_IN_KEY, true) !== false
  );
  const [playedIds, setPlayedIds] = useState(() => {
    const saved = readJsonStorage(DJ_PLAYED_IDS_KEY, []);
    return new Set(Array.isArray(saved) ? saved : []);
  });
  const [hidePlayed, setHidePlayed] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [djError, setDjError] = useState('');

  const audioRef = useRef(null);
  const activeUrlRef = useRef('');
  const fadeFrameRef = useRef(null);
  const wakeLockRef = useRef(null);

  // Web Audio API para nivelamento automático de volume (Compressor + Makeup Gain sem distorção)
  const audioGraphRef = useRef(null);

  // Hidrata automaticamente qualquer turma salva na nuvem que ainda não exista no navegador local
  useEffect(() => {
    if (!savedCeremonyOrders || typeof savedCeremonyOrders !== 'object') return;
    const cloudKeys = Object.keys(savedCeremonyOrders);
    if (cloudKeys.length === 0) return;
    setCustomOrders((prev) => {
      let changed = false;
      const next = { ...prev };
      cloudKeys.forEach((k) => {
        if (!Array.isArray(next[k]) || next[k].length === 0) {
          if (Array.isArray(savedCeremonyOrders[k]) && savedCeremonyOrders[k].length > 0) {
            next[k] = savedCeremonyOrders[k];
            changed = true;
          }
        }
      });
      return changed ? next : prev;
    });
  }, [savedCeremonyOrders]);

  useEffect(() => {
    try {
      localStorage.setItem(DJ_FADE_IN_KEY, JSON.stringify(fadeInEnabled));
    } catch {
      // ignora
    }
  }, [fadeInEnabled]);

  // Carrega quais músicas já estão salvas permanentemente no IndexedDB ao abrir
  useEffect(() => {
    let active = true;
    (async () => {
      const offlineKeys = await listOfflineCachedKeys();
      if (!active) return;
      setCachedIds((prev) => {
        const next = new Set(prev);
        submissions.forEach((s) => {
          const key = String(s.file_id || s.id);
          if (offlineKeys.has(key) || isAudioBlobCached(key)) {
            next.add(s.id);
          }
        });
        return next;
      });
    })();
    return () => {
      active = false;
    };
  }, [submissions]);

  // Monitora conexão de internet em tempo real para exibir indicador tranquilizador no salão
  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  // Mantém a tela do computador acesa automaticamente enquanto o Modo DJ estiver aberto (Wake Lock API)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('wakeLock' in navigator)) return undefined;
    let cancelled = false;

    async function requestWakeLock() {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        if (wakeLockRef.current) {
          try {
            await wakeLockRef.current.release();
          } catch {
            // ignora
          }
        }
        const sentinel = await navigator.wakeLock.request('screen');
        if (cancelled) {
          sentinel.release().catch(() => {});
          return;
        }
        wakeLockRef.current = sentinel;
        setWakeLockActive(true);
        sentinel.addEventListener('release', () => {
          if (wakeLockRef.current === sentinel) {
            wakeLockRef.current = null;
            setWakeLockActive(false);
          }
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    }

    requestWakeLock();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      setWakeLockActive(false);
    };
  }, []);

  // Protege contra fechar a aba ou apertar F5 acidentalmente enquanto uma música está tocando
  useEffect(() => {
    if (!isPlaying) return undefined;
    const onBeforeUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isPlaying]);

  // Persiste "Já tocou", modo da fila e ordem do cerimonial para não perder nada se der F5
  useEffect(() => {
    try {
      localStorage.setItem(DJ_PLAYED_IDS_KEY, JSON.stringify(Array.from(playedIds)));
    } catch {
      // ignora
    }
  }, [playedIds]);

  useEffect(() => {
    try {
      localStorage.setItem(DJ_QUEUE_MODE_KEY, JSON.stringify(queueMode));
    } catch {
      // ignora
    }
  }, [queueMode]);

  useEffect(() => {
    try {
      localStorage.setItem(DJ_CUSTOM_ORDER_KEY, JSON.stringify(customOrders));
    } catch {
      // ignora
    }
  }, [customOrders]);

  const scopeKey = selectedLocation.toUpperCase();

  // Lista base filtrada por local (antes do filtro de texto)
  const scopedAlphaList = useMemo(() => {
    return submissions
      .filter((item) => {
        return (
          selectedLocation === 'ALL' ||
          String(item.location || '').toLowerCase() === selectedLocation.toLowerCase()
        );
      })
      .sort(compareSubmissionsByName);
  }, [submissions, selectedLocation]);

  // Lista ordenada conforme o modo escolhido (Alfabética A-Z vs Roteiro do Cerimonial)
  const orderedScopedList = useMemo(() => {
    if (queueMode !== 'ceremony') return scopedAlphaList;
    const savedIds = customOrders[scopeKey];
    if (!Array.isArray(savedIds) || savedIds.length === 0) return scopedAlphaList;

    const indexMap = new Map();
    savedIds.forEach((id, idx) => indexMap.set(id, idx));

    return [...scopedAlphaList].sort((a, b) => {
      const ia = indexMap.has(a.id) ? indexMap.get(a.id) : 999999;
      const ib = indexMap.has(b.id) ? indexMap.get(b.id) : 999999;
      if (ia !== ib) return ia - ib;
      return compareSubmissionsByName(a, b);
    });
  }, [scopedAlphaList, queueMode, customOrders, scopeKey]);

  const queue = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orderedScopedList;
    return orderedScopedList.filter(
      (item) =>
        String(item.student_name || '').toLowerCase().includes(q) ||
        String(item.download_filename || '').toLowerCase().includes(q)
    );
  }, [orderedScopedList, search]);

  useEffect(() => {
    return () => {
      cancelFade();
      if (audioRef.current) audioRef.current.pause();
      if (activeUrlRef.current) URL.revokeObjectURL(activeUrlRef.current);
      if (audioGraphRef.current?.ctx) {
        audioGraphRef.current.ctx.close().catch(() => {});
      }
    };
  }, []);

  // Sincroniza nós de Auto-Volume quando o operador liga/desliga durante a música
  useEffect(() => {
    const graph = audioGraphRef.current;
    if (!graph) return;
    applyAutoVolumeRouting(graph, autoVolumeEnabled);
  }, [autoVolumeEnabled]);

  function ensureAudioLevelerGraph() {
    if (audioGraphRef.current) {
      if (audioGraphRef.current.ctx.state === 'suspended') {
        audioGraphRef.current.ctx.resume().catch(() => {});
      }
      return audioGraphRef.current;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx || !audioRef.current) return null;

    try {
      const ctx = new AudioCtx();
      const source = ctx.createMediaElementSource(audioRef.current);

      const preGain = ctx.createGain();
      const compressor = ctx.createDynamicsCompressor();
      // Ajuste suave de broadcast/PA: levanta músicas baixas e segura picos fortes
      compressor.threshold.value = -20;
      compressor.knee.value = 14;
      compressor.ratio.value = 4.5;
      compressor.attack.value = 0.004;
      compressor.release.value = 0.24;

      const bypassGain = ctx.createGain();
      const activeGain = ctx.createGain();

      source.connect(bypassGain);
      bypassGain.connect(ctx.destination);

      source.connect(preGain);
      preGain.connect(compressor);
      compressor.connect(activeGain);
      activeGain.connect(ctx.destination);

      const graph = { ctx, source, preGain, compressor, bypassGain, activeGain };
      applyAutoVolumeRouting(graph, autoVolumeEnabled);
      audioGraphRef.current = graph;
      return graph;
    } catch {
      return null;
    }
  }

  function applyAutoVolumeRouting(graph, enabled) {
    if (!graph) return;
    if (enabled) {
      graph.preGain.gain.value = 1.42; // +3 dB para levantar faixas gravadas baixas
      graph.activeGain.gain.value = 1.0;
      graph.bypassGain.gain.value = 0.0;
    } else {
      graph.preGain.gain.value = 1.0;
      graph.activeGain.gain.value = 0.0;
      graph.bypassGain.gain.value = 1.0;
    }
  }

  // Atalhos de teclado para operação ao vivo:
  // Espaço = Play/Pause | F = Fade Out | R = Reiniciar | L = Loop | N = Auto-Volume | Setas ←/→ = Anterior/Próximo
  const keydownHandlerRef = useRef(null);
  keydownHandlerRef.current = (e) => {
    if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('[role="dialog"]')) {
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault();
      togglePlayPause();
    } else if (e.key.toLowerCase() === 'f') {
      e.preventDefault();
      handleFadeOut();
    } else if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      handleRestartAtStartPoint();
    } else if (e.key.toLowerCase() === 'l') {
      e.preventDefault();
      setLoopEnabled((prev) => !prev);
    } else if (e.key.toLowerCase() === 'n') {
      e.preventDefault();
      setAutoVolumeEnabled((prev) => !prev);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      handlePlayNext();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      handlePlayPrev();
    }
  };

  useEffect(() => {
    const listener = (e) => keydownHandlerRef.current?.(e);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  function cancelFade() {
    if (fadeFrameRef.current) {
      cancelAnimationFrame(fadeFrameRef.current);
      fadeFrameRef.current = null;
    }
    setIsFading(false);
  }

  function getStartSeconds(submission) {
    const startText = normalizeStartTimeDisplay(submission?.start_time);
    if (!startText) return 0;
    const parsed = parseStartTimeInput(startText);
    return parsed.valid ? parsed.seconds : 0;
  }

  function runFadeIn(targetVolume, durationMs = 800) {
    const audio = audioRef.current;
    if (!audio) return;
    cancelFade();
    const goal = Math.max(0.05, Math.min(1, Number(targetVolume) || 1));
    audio.volume = 0.02;
    const startTs = performance.now();

    function step(now) {
      const elapsed = now - startTs;
      const ratio = Math.min(1, elapsed / durationMs);
      if (audio.paused) {
        audio.volume = goal;
        fadeFrameRef.current = null;
        return;
      }
      audio.volume = Math.min(goal, 0.02 + (goal - 0.02) * ratio);
      if (ratio < 1) {
        fadeFrameRef.current = requestAnimationFrame(step);
      } else {
        audio.volume = goal;
        fadeFrameRef.current = null;
      }
    }

    fadeFrameRef.current = requestAnimationFrame(step);
  }

  async function playSubmission(submission) {
    setDjError('');
    cancelFade();
    setLoadingTrackId(submission.id);

    try {
      ensureAudioLevelerGraph();
      const blob = await downloadSubmissionBlob(submission);
      setCachedIds((prev) => {
        const next = new Set(prev);
        next.add(submission.id);
        return next;
      });

      const audio = audioRef.current;
      if (!audio) return;

      audio.pause();
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
      }

      const url = URL.createObjectURL(blob);
      activeUrlRef.current = url;
      setCurrentTrack(submission);

      const startSec = getStartSeconds(submission);
      audio.src = url;
      audio.volume = volume;

      await new Promise((resolve) => {
        const onReady = () => {
          audio.removeEventListener('loadedmetadata', onReady);
          resolve();
        };
        audio.addEventListener('loadedmetadata', onReady);
        audio.load();
      });

      const willStartMidSong = startSec > 0 && Number.isFinite(audio.duration) && startSec < audio.duration;
      audio.currentTime = willStartMidSong ? startSec : 0;

      if (fadeInEnabled && willStartMidSong) {
        audio.volume = 0.02;
      } else {
        audio.volume = volume;
      }

      await audio.play();
      if (fadeInEnabled && willStartMidSong) {
        runFadeIn(volume, 800);
      }
      setIsPlaying(true);
      setPlayedIds((prev) => {
        const next = new Set(prev);
        next.add(submission.id);
        return next;
      });
    } catch (err) {
      setDjError(
        !isOnline
          ? `Sem internet e a música de "${submission.student_name}" não foi baixada antes. Conecte-se ao Wi-Fi e clique em "Salvar Pasta Offline".`
          : err?.message || `Erro ao tocar "${submission.download_filename}".`
      );
    } finally {
      setLoadingTrackId(null);
    }
  }

  function togglePlayPause() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    ensureAudioLevelerGraph();
    cancelFade();
    audio.volume = volume;
    if (audio.paused) {
      audio.play().catch(() => {});
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }

  function handleStop() {
    const audio = audioRef.current;
    if (!audio) return;
    cancelFade();
    audio.pause();
    audio.currentTime = currentTrack ? getStartSeconds(currentTrack) : 0;
    audio.volume = volume;
    setIsPlaying(false);
  }

  function handleRestartAtStartPoint() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
    ensureAudioLevelerGraph();
    cancelFade();
    const startSec = getStartSeconds(currentTrack);
    audio.currentTime = startSec;
    if (fadeInEnabled && startSec > 0) {
      audio.volume = 0.02;
    } else {
      audio.volume = volume;
    }
    audio.play()
      .then(() => {
        if (fadeInEnabled && startSec > 0) {
          runFadeIn(volume, 800);
        }
      })
      .catch(() => {});
    setIsPlaying(true);
  }

  function handleFadeOut(durationMs = 2500, onComplete = null) {
    const audio = audioRef.current;
    if (!audio || audio.paused || isFading) {
      if (typeof onComplete === 'function') onComplete();
      return;
    }
    cancelFade();
    setIsFading(true);

    const startVol = audio.volume;
    const startTs = performance.now();

    function step(now) {
      const elapsed = now - startTs;
      const ratio = Math.min(1, elapsed / durationMs);
      audio.volume = Math.max(0, startVol * (1 - ratio));

      if (ratio < 1 && !audio.paused) {
        fadeFrameRef.current = requestAnimationFrame(step);
      } else {
        audio.pause();
        audio.volume = volume;
        fadeFrameRef.current = null;
        setIsFading(false);
        setIsPlaying(false);
        if (typeof onComplete === 'function') {
          onComplete();
        }
      }
    }

    fadeFrameRef.current = requestAnimationFrame(step);
  }

  function handlePlayNext() {
    if (queue.length === 0) return;
    if (!currentTrack) {
      playSubmission(queue[0]);
      return;
    }
    const idx = queue.findIndex((item) => item.id === currentTrack.id);
    const nextItem = queue[(idx + 1) % queue.length];
    if (nextItem) playSubmission(nextItem);
  }

  function handleFadeToNext(durationMs = 1800) {
    if (!nextUpTrack) return;
    if (currentTrack && isPlaying && !isFading) {
      handleFadeOut(durationMs, () => {
        playSubmission(nextUpTrack);
      });
    } else {
      playSubmission(nextUpTrack);
    }
  }

  function handlePlayPrev() {
    if (queue.length === 0) return;
    if (!currentTrack) {
      playSubmission(queue[0]);
      return;
    }
    const idx = queue.findIndex((item) => item.id === currentTrack.id);
    const prevIdx = idx <= 0 ? queue.length - 1 : idx - 1;
    const prevItem = queue[prevIdx];
    if (prevItem) playSubmission(prevItem);
  }

  function moveItemInCeremonyOrder(itemId, direction) {
    const currentIds = orderedScopedList.map((item) => item.id);
    const idx = currentIds.indexOf(itemId);
    if (idx === -1) return;
    const targetIdx = idx + direction;
    if (targetIdx < 0 || targetIdx >= currentIds.length) return;

    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(idx, 1);
    nextIds.splice(targetIdx, 0, moved);
    setQueueMode('ceremony');
    setCustomOrders((prev) => ({ ...prev, [scopeKey]: nextIds }));
  }

  function reorderByDragDrop(sourceId, targetId) {
    if (!sourceId || !targetId || sourceId === targetId) return;
    const currentIds = orderedScopedList.map((item) => item.id);
    const fromIdx = currentIds.indexOf(sourceId);
    const toIdx = currentIds.indexOf(targetId);
    if (fromIdx === -1 || toIdx === -1) return;

    const nextIds = [...currentIds];
    const [moved] = nextIds.splice(fromIdx, 1);
    nextIds.splice(toIdx, 0, moved);
    setQueueMode('ceremony');
    setCustomOrders((prev) => ({ ...prev, [scopeKey]: nextIds }));
  }

  function handleResetCeremonyOrder() {
    setCustomOrders((prev) => {
      const copy = { ...prev };
      delete copy[scopeKey];
      return copy;
    });
    setQueueMode('alpha');
  }

  async function handlePreloadAll() {
    const missing = queue.filter((item) => !cachedIds.has(item.id));
    if (missing.length === 0) return;

    setDjError('');
    setPreloading(true);
    setPreloadProgress({ done: 0, total: missing.length });

    let cursor = 0;
    let done = 0;
    const CONCURRENCY = Math.min(3, missing.length);

    async function worker() {
      while (cursor < missing.length) {
        const i = cursor;
        cursor += 1;
        const item = missing[i];
        try {
          await downloadSubmissionBlob(item);
          setCachedIds((prev) => {
            const next = new Set(prev);
            next.add(item.id);
            return next;
          });
        } catch (err) {
          setDjError(err?.message || `Erro ao salvar offline "${item.download_filename}".`);
        } finally {
          done += 1;
          setPreloadProgress({ done, total: missing.length });
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    setPreloading(false);
  }

  async function handleClearOfflineCache() {
    const ok = window.confirm(
      'Limpar as músicas salvas offline neste navegador? (Os arquivos continuam intactos no Google Drive.)'
    );
    if (!ok) return;
    await clearAllOfflineAudioBlobs();
    setCachedIds(new Set());
  }

  function togglePlayed(itemId) {
    setPlayedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }

  function handleResetPlayed() {
    if (playedIds.size === 0) return;
    const count = playedIds.size;
    const ok = window.confirm(
      `Zerar o status "Já tocou" de ${count === 1 ? '1 música' : `todas as ${count} músicas`}? Todos os cards cinzas voltarão ao estado normal.`
    );
    if (!ok) return;
    setPlayedIds(new Set());
  }

  function handleCloseMode() {
    if (isPlaying) {
      const ok = window.confirm(
        'Há uma música tocando agora! Sair do Modo DJ vai interromper o som no salão. Deseja sair mesmo assim?'
      );
      if (!ok) return;
    }
    onClose?.();
  }

  const readyInQueue = queue.filter((item) => cachedIds.has(item.id)).length;
  const totalInScope = orderedScopedList.length;
  const playedInScope = orderedScopedList.filter((item) => playedIds.has(item.id)).length;
  const playedPct = totalInScope > 0 ? Math.round((playedInScope / totalInScope) * 100) : 0;

  const visibleQueue = useMemo(() => {
    if (!hidePlayed) return queue;
    return queue.filter((item) => {
      const isActivePlaying = currentTrack?.id === item.id && isPlaying;
      return isActivePlaying || !playedIds.has(item.id);
    });
  }, [queue, hidePlayed, playedIds, currentTrack, isPlaying]);

  const currentStartText = normalizeStartTimeDisplay(currentTrack?.start_time);

  // Calcula quem é o próximo formando na fila para orientar o operador de som
  const nextUpTrack = useMemo(() => {
    if (queue.length === 0) return null;
    if (!currentTrack) return (hidePlayed && visibleQueue[0]) || queue[0];
    const idx = queue.findIndex((item) => item.id === currentTrack.id);
    if (idx === -1) return (hidePlayed && visibleQueue[0]) || queue[0];
    return queue[(idx + 1) % queue.length] || null;
  }, [queue, currentTrack, hidePlayed, visibleQueue]);

  const nextUpIndex = useMemo(() => {
    if (!nextUpTrack) return -1;
    return queue.findIndex((item) => item.id === nextUpTrack.id);
  }, [queue, nextUpTrack]);

  const nextUpStartText = normalizeStartTimeDisplay(nextUpTrack?.start_time);
  const remainingSeconds = Math.max(0, (duration || 0) - (currentTime || 0));

  const hasUnsavedCloudOrder = useMemo(() => {
    const normalizeMap = (obj) => {
      const out = {};
      Object.keys(obj || {})
        .sort()
        .forEach((k) => {
          if (Array.isArray(obj[k]) && obj[k].length > 0) out[k] = obj[k];
        });
      return JSON.stringify(out);
    };
    return normalizeMap(customOrders) !== normalizeMap(savedCeremonyOrders);
  }, [customOrders, savedCeremonyOrders]);

  async function handleSaveOrdersToCloud() {
    if (typeof onSaveCeremonyOrders !== 'function' || savingCloudOrder) return;
    setDjError('');
    setCloudOrderNotice('');
    setSavingCloudOrder(true);
    try {
      await onSaveCeremonyOrders(customOrders);
      setCloudOrderNotice('Roteiro salvo na nuvem! Ele abrirá automaticamente em qualquer computador.');
      setTimeout(() => setCloudOrderNotice(''), 4500);
    } catch (err) {
      setDjError(err?.message || 'Não foi possível salvar o roteiro na nuvem.');
    } finally {
      setSavingCloudOrder(false);
    }
  }

  return (
    <main className="admin-shell">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onEnded={() => {
          if (loopEnabled && currentTrack && audioRef.current) {
            audioRef.current.currentTime = getStartSeconds(currentTrack);
            audioRef.current.volume = volume;
            audioRef.current.play().catch(() => {});
            setIsPlaying(true);
          } else {
            setIsPlaying(false);
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
      />

      <header className="admin-topbar">
        <div className="admin-brand">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1>Modo Mesa de Som (Ao Vivo)</h1>
            <span className={`dj-net-pill ${isOnline ? 'online' : 'offline'}`}>
              {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
              <span>{isOnline ? 'Online' : 'Modo 100% Offline'}</span>
            </span>
            {wakeLockActive && (
              <span
                className="dj-wakelock-pill"
                title="A tela do computador é mantida acesa automaticamente enquanto o Modo DJ estiver aberto"
              >
                <Monitor size={12} />
                <span>Tela ativa</span>
              </span>
            )}
          </div>
          <div className="admin-brand-sub">
            <span>
              Atalhos: <strong>Espaço</strong> Play/Pause • <strong>F</strong> Fade Out •{' '}
              <strong>R</strong> Reiniciar • <strong>L</strong> Loop • <strong>N</strong>{' '}
              Auto-Volume • <strong>← / →</strong> Fila
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={preloading || queue.length === 0 || readyInQueue === queue.length || !isOnline}
            onClick={handlePreloadAll}
            title="Salva permanentemente no navegador (IndexedDB) para tocar mesmo sem internet no salão"
          >
            {readyInQueue === queue.length && queue.length > 0 ? (
              <HardDriveDownload size={15} />
            ) : (
              <Download size={15} />
            )}
            <span>
              {preloading
                ? `Salvando offline (${preloadProgress.done}/${preloadProgress.total})...`
                : readyInQueue === queue.length && queue.length > 0
                  ? 'Todas Salvas Offline 💾'
                  : `Salvar Pasta Offline (${readyInQueue}/${queue.length})`}
            </span>
          </button>

          {cachedIds.size > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              title="Liberar espaço do cache offline deste navegador"
              onClick={handleClearOfflineCache}
            >
              <Trash2 size={14} />
              <span>Limpar Offline</span>
            </button>
          )}

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleResetPlayed}
            disabled={playedIds.size === 0}
          >
            <RotateCcw size={14} />
            <span>Zerar "Já tocou"</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={handleCloseMode}>
            <ArrowLeft size={15} />
            <span>Voltar ao Painel</span>
          </button>
        </div>
      </header>

      {djError && <div className="alert alert-error">{djError}</div>}
      {cloudOrderNotice && <div className="alert alert-success">{cloudOrderNotice}</div>}

      {/* DECK PRINCIPAL DE REPRODUÇÃO (MINIMALISTA MODERNO) */}
      <section className="dj-deck">
        <div className="dj-deck-main">
          <div className="dj-deck-top">
            <div className="dj-deck-identity">
              <div className="dj-meta-row">
                <span
                  className={`dj-live-chip ${
                    currentTrack ? (isPlaying ? 'is-live' : 'is-paused') : 'is-idle'
                  }`}
                >
                  <span className="dj-live-dot" aria-hidden="true" />
                  <span>
                    {currentTrack ? (isPlaying ? 'Tocando agora' : 'Pausada') : 'Aguardando seleção'}
                  </span>
                </span>
                {currentTrack?.location && (
                  <>
                    <span className="dj-loc-sep" aria-hidden="true">•</span>
                    <span className="dj-loc-text">{currentTrack.location}</span>
                  </>
                )}
                {currentTrack && currentStartText && (
                  <>
                    <span className="dj-loc-sep" aria-hidden="true">•</span>
                    <span className="start-time-badge">
                      <Scissors size={11} />
                      Início {currentStartText}
                    </span>
                  </>
                )}
                {(() => {
                  if (!currentTrack) return null;
                  const currentLinkedManual = getLinkedSubmissions(
                    manualDuplicateLinks,
                    currentTrack.id,
                    submissions
                  );
                  if (currentLinkedManual.length === 0) return null;
                  const tooltip = currentLinkedManual
                    .map((s) => s.student_name || s.studentName || 'Formando(a)')
                    .join(', ');
                  return (
                    <>
                      <span className="dj-loc-sep" aria-hidden="true">•</span>
                      <button
                        type="button"
                        className="dj-meta-dup-badge"
                        onClick={() => onOpenManualDuplicate?.(currentTrack)}
                        title={`Marcada como repetida com: ${tooltip} (clique para editar)`}
                      >
                        <Link2 size={11} />
                        <span>Repetida com {formatLinkedNamesShort(currentLinkedManual)}</span>
                      </button>
                    </>
                  );
                })()}
              </div>

              <div className="dj-deck-title">
                {currentTrack ? currentTrack.student_name : 'Clique em um formando abaixo para tocar'}
              </div>

              {currentTrack && (
                <div className="dj-deck-file">{currentTrack.download_filename}</div>
              )}
            </div>

            <div className="dj-volume-box">
              {volume === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
              <input
                type="range"
                min="0"
                max="1"
                step="0.02"
                value={volume}
                aria-label="Volume"
                onChange={(e) => {
                  const v = Number(e.target.value);
                  setVolume(v);
                  if (audioRef.current && !isFading) {
                    audioRef.current.volume = v;
                  }
                }}
              />
              <span className="dj-volume-pct">{Math.round(volume * 100)}%</span>
            </div>
          </div>

          {/* Progresso */}
          <div className="dj-progress-section">
            <input
              type="range"
              className="dj-scrub-slider"
              min="0"
              max={duration || 1}
              step="0.5"
              value={Math.min(currentTime, duration || 1)}
              disabled={!currentTrack}
              aria-label="Progresso da música"
              onChange={(e) => {
                const t = Number(e.target.value);
                setCurrentTime(t);
                if (audioRef.current) audioRef.current.currentTime = t;
              }}
            />
            <div className="dj-time-row">
              <span>{formatDuration(currentTime)}</span>
              <span>
                {duration > 0
                  ? `-${formatDuration(remainingSeconds)} / ${formatDuration(duration)}`
                  : '00:00'}
              </span>
            </div>
          </div>

          {/* Controles minimalistas (Reiniciar | ⏮ Play/Pause ⏭ | Parar) */}
          <div className="dj-controls-row">
            <div className="dj-controls-left">
              <button
                type="button"
                className="dj-subtle-btn"
                disabled={!currentTrack}
                onClick={handleRestartAtStartPoint}
                title={
                  currentStartText
                    ? `Voltar ao ponto de início (${currentStartText})`
                    : 'Voltar para o início (00:00)'
                }
              >
                <RotateCcw size={14} />
                <span>{currentStartText ? `Reiniciar (${currentStartText})` : 'Reiniciar'}</span>
              </button>
            </div>

            <div className="dj-controls-center">
              <button
                type="button"
                className="dj-icon-circle"
                disabled={queue.length === 0}
                onClick={handlePlayPrev}
                title="Formando anterior (Seta ←)"
                aria-label="Formando anterior"
              >
                <SkipBack size={20} />
              </button>

              <button
                type="button"
                className="dj-play-circle"
                disabled={!currentTrack}
                onClick={togglePlayPause}
                title={isPlaying ? 'Pausar (Espaço)' : 'Continuar (Espaço)'}
                aria-label={isPlaying ? 'Pausar' : 'Continuar'}
              >
                {isPlaying ? (
                  <Pause size={22} fill="currentColor" strokeWidth={0} />
                ) : (
                  <Play size={22} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />
                )}
              </button>

              <button
                type="button"
                className="dj-icon-circle"
                disabled={queue.length === 0}
                onClick={handlePlayNext}
                title="Próximo formando (Seta →)"
                aria-label="Próximo formando"
              >
                <SkipForward size={20} />
              </button>
            </div>

            <div className="dj-controls-right">
              <button
                type="button"
                className="dj-subtle-btn stop"
                disabled={!currentTrack}
                onClick={handleStop}
                title="Parar música (Esc)"
              >
                <Square size={12} fill="currentColor" strokeWidth={0} />
                <span>Parar</span>
              </button>
            </div>
          </div>

          {/* Próximo a entrar */}
          {nextUpTrack && nextUpTrack.id !== currentTrack?.id && (
            <div className="dj-upnext">
              <div className="dj-upnext-left">
                <span className="dj-upnext-idx">
                  {String(nextUpIndex >= 0 ? nextUpIndex + 1 : 1).padStart(2, '0')}
                </span>
                <div className="dj-upnext-info">
                  <div className="dj-upnext-label">Próximo a entrar</div>
                  <div className="dj-upnext-name">{nextUpTrack.student_name}</div>
                  <div className="dj-upnext-sub">
                    <span>{nextUpTrack.location}</span>
                    <span> • </span>
                    <span>{nextUpStartText ? `Início ${nextUpStartText}` : 'Início 00:00'}</span>
                    {cachedIds.has(nextUpTrack.id) && (
                      <>
                        <span> • </span>
                        <span className="ok">Offline</span>
                      </>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="dj-btn-next-play"
                onClick={() => playSubmission(nextUpTrack)}
              >
                <Play size={13} fill="currentColor" strokeWidth={0} />
                <span>Tocar próxima</span>
              </button>
            </div>
          )}
        </div>

        {/* Rodapé com switches modernos */}
        <div className="dj-deck-footer">
          <div className="dj-switches">
            <button
              type="button"
              className={`dj-switch-item ${fadeInEnabled ? 'on' : ''}`}
              role="switch"
              aria-checked={fadeInEnabled}
              title="Sobe o volume suavemente em 0,8s quando a música começa no meio (ex.: 01:15)"
              onClick={() => setFadeInEnabled((prev) => !prev)}
            >
              <span className="dj-switch-track" aria-hidden="true" />
              <span>Fade-in</span>
            </button>

            <button
              type="button"
              className={`dj-switch-item ${loopEnabled ? 'on' : ''}`}
              role="switch"
              aria-checked={loopEnabled}
              title="Repetir automaticamente a música ao chegar no final (atalho: L)"
              onClick={() => setLoopEnabled((prev) => !prev)}
            >
              <span className="dj-switch-track" aria-hidden="true" />
              <span>Loop</span>
            </button>

            <button
              type="button"
              className={`dj-switch-item ${autoVolumeEnabled ? 'on' : ''}`}
              role="switch"
              aria-checked={autoVolumeEnabled}
              title="Nivela músicas baixas e segura picos fortes automaticamente (atalho: N)"
              onClick={() => setAutoVolumeEnabled((prev) => !prev)}
            >
              <span className="dj-switch-track" aria-hidden="true" />
              <span>Auto-Volume</span>
            </button>
          </div>

          <span className="dj-shortcut-note">Espaço: Play/Pause • ← / →: Fila</span>
        </div>
      </section>

      {/* Filtros da Fila + Alternador Ordem A-Z vs Roteiro do Cerimonial */}
      <div className="dj-queue-toolbar">
        <div className="location-tabs" role="tablist" style={{ marginBottom: 0 }}>
          <button
            type="button"
            className={`location-tab ${selectedLocation === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedLocation('ALL')}
          >
            <span>Todos</span>
            <span className="location-tab-count">{submissions.length}</span>
          </button>
          {allLocations.map((loc) => {
            const count = submissions.filter(
              (s) => String(s.location || '').toLowerCase() === loc.toLowerCase()
            ).length;
            return (
              <button
                key={loc}
                type="button"
                className={`location-tab ${selectedLocation === loc ? 'active' : ''}`}
                onClick={() => setSelectedLocation(loc)}
              >
                <Folder size={14} />
                <span>{loc}</span>
                <span className="location-tab-count">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="dj-order-controls">
          <div className="dj-segmented" role="group" aria-label="Modo de ordenação">
            <button
              type="button"
              className={`dj-seg-btn ${queueMode === 'alpha' ? 'active' : ''}`}
              onClick={() => setQueueMode('alpha')}
            >
              <span>Ordem A–Z</span>
            </button>
            <button
              type="button"
              className={`dj-seg-btn ${queueMode === 'ceremony' ? 'active' : ''}`}
              onClick={() => setQueueMode('ceremony')}
              title="Arraste os cartões ou use as setas ↑↓ para montar a sequência exata do cerimonial"
            >
              <ListOrdered size={14} />
              <span>Roteiro Cerimonial</span>
            </button>
          </div>
          {queueMode === 'ceremony' && customOrders[scopeKey] && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleResetCeremonyOrder}
            >
              Resetar A–Z
            </button>
          )}
          {queueMode === 'ceremony' && (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title="Exportar a ordem personalizada do cerimonial (.json) para usar em outro computador"
                onClick={() => {
                  const resolveChecklistName = buildChecklistNameResolver(
                    queue,
                    expectedStudentsMap,
                    submissions
                  );
                  const roteiroLegivel = queue.map((s, idx) => ({
                    ordem: idx + 1,
                    formando: resolveChecklistName(s, ''),
                    local: s.location || '',
                    arquivo: s.download_filename || s.original_filename || '',
                    inicio: normalizeStartTimeDisplay(s.start_time) || '00:00',
                    duracao: normalizeDurationDisplay(s.duration_formatted) || '—'
                  }));
                  const payload = {
                    version: 1,
                    exportedAt: new Date().toISOString(),
                    localSelecionado: selectedLocation === 'ALL' ? 'Todos' : selectedLocation,
                    roteiroLegivel,
                    customOrders
                  };
                  const blob = new Blob([JSON.stringify(payload, null, 2)], {
                    type: 'application/json;charset=utf-8'
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `roteiro-cerimonial-${selectedLocation === 'ALL' ? 'todos' : selectedLocation.toLowerCase()}.json`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  setTimeout(() => URL.revokeObjectURL(url), 5000);
                }}
              >
                <Download size={14} />
                <span>Exportar</span>
              </button>
              <label
                className="btn btn-secondary btn-sm"
                style={{ cursor: 'pointer' }}
                title="Importar um arquivo roteiro-cerimonial.json salvo anteriormente"
              >
                <Upload size={14} />
                <span>Importar</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  hidden
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = () => {
                      try {
                        const parsed = JSON.parse(String(reader.result || '{}'));
                        const imported = parsed?.customOrders;
                        if (!imported || typeof imported !== 'object') {
                          setDjError('Arquivo de roteiro inválido.');
                          return;
                        }
                        setCustomOrders((prev) => ({ ...prev, ...imported }));
                        setDjError('');
                      } catch {
                        setDjError('Não foi possível ler o arquivo de roteiro JSON.');
                      }
                    };
                    reader.readAsText(file);
                  }}
                />
              </label>
            </>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={queue.length === 0}
            title="Visualizar roteiro para baixar em PDF diretamente ou imprimir"
            onClick={() => {
              const scopeTitle = selectedLocation === 'ALL' ? 'Todos os locais' : selectedLocation;
              const modeLabel =
                queueMode === 'ceremony'
                  ? 'Roteiro Cerimonial (ordem personalizada)'
                  : 'Ordem Alfabética (A–Z)';
              const printOpts = {
                items: queue,
                allSubmissions: submissions,
                expectedStudentsMap,
                eventName,
                logoUrl,
                scopeTitle,
                documentType: 'ceremony',
                orderLabel: modeLabel,
              };
              const opened = openCeremonyPrintWindow(printOpts);
              if (!opened) {
                // Se o navegador bloqueou pop-up (comum no celular), baixa o PDF diretamente
                downloadCeremonyPdf(printOpts);
              }
            }}
          >
            <Printer size={14} />
            <span>Roteiro / PDF</span>
          </button>
        </div>
      </div>

      {/* Aviso dedicado de sincronização na nuvem (não quebra o layout da barra de botões) */}
      {queueMode === 'ceremony' &&
        hasUnsavedCloudOrder &&
        typeof onSaveCeremonyOrders === 'function' && (
          <div className="dj-cloud-banner" role="status">
            <div className="dj-cloud-banner-text">
              <Cloud size={16} />
              <span>
                <strong>Alterações no roteiro ainda não salvas na nuvem.</strong> Salve para manter
                a mesma ordem em qualquer computador.
              </span>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={savingCloudOrder || !isOnline}
              onClick={handleSaveOrdersToCloud}
            >
              {savingCloudOrder ? <Loader2 size={14} className="spin" /> : <CloudUpload size={14} />}
              <span>{savingCloudOrder ? 'Salvando...' : 'Salvar na Nuvem'}</span>
            </button>
          </div>
        )}

      <div className="dj-search-bar">
        <input
          type="search"
          className="input-control"
          placeholder={
            queueMode === 'ceremony'
              ? 'Buscar formando na fila (arraste os cartões ou use ↑↓ para ordenar o cerimonial)...'
              : 'Buscar formando na fila de chamada...'
          }
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        {totalInScope > 0 && (
          <div className="dj-queue-stats">
            <span
              className="dj-progress-pill"
              title={`${playedInScope} de ${totalInScope} músicas já tocaram nesta lista (${playedPct}%)`}
            >
              <span>
                <strong>{playedInScope}</strong> / {totalInScope} tocadas
              </span>
              <span className="dj-progress-mini-bar" aria-hidden="true">
                <span className="dj-progress-mini-fill" style={{ width: `${playedPct}%` }} />
              </span>
            </span>

            <button
              type="button"
              className={`dj-hide-played-btn ${hidePlayed ? 'active' : ''}`}
              aria-pressed={hidePlayed}
              title={
                hidePlayed
                  ? 'Mostrar novamente as músicas que já tocaram'
                  : 'Ocultar cards cinzas das músicas que já tocaram'
              }
              onClick={() => setHidePlayed((prev) => !prev)}
            >
              {hidePlayed ? <Eye size={14} /> : <EyeOff size={14} />}
              <span>{hidePlayed ? 'Mostrar já tocadas' : 'Ocultar já tocadas'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Grade de Cartões Clicáveis */}
      <section className="dj-queue-grid">
        {visibleQueue.map((item) => {
          const realIdx = queue.indexOf(item);
          const isCurrent = currentTrack?.id === item.id;
          const isLoading = loadingTrackId === item.id;
          const isReady = cachedIds.has(item.id);
          const hasPlayed = playedIds.has(item.id);
          const startText = normalizeStartTimeDisplay(item.start_time);
          const durText = normalizeDurationDisplay(item.duration_formatted);
          const canReorder = queueMode === 'ceremony' && !search.trim() && !hidePlayed;
          const padLinkedManual = getLinkedSubmissions(manualDuplicateLinks, item.id, submissions);
          const padLinkedTooltip = padLinkedManual
            .map((s) => s.student_name || s.studentName || 'Formando(a)')
            .join(', ');

          return (
            <div
              key={item.id}
              role="button"
              tabIndex={0}
              draggable={canReorder}
              onDragStart={() => {
                if (canReorder) setDraggedId(item.id);
              }}
              onDragOver={(e) => {
                if (canReorder) e.preventDefault();
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (canReorder && draggedId) {
                  reorderByDragDrop(draggedId, item.id);
                  setDraggedId(null);
                }
              }}
              onDragEnd={() => setDraggedId(null)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !isLoading) {
                  playSubmission(item);
                }
              }}
              onClick={() => {
                if (!isLoading) playSubmission(item);
              }}
              className={`dj-pad ${isCurrent && isPlaying ? 'active' : ''} ${hasPlayed && !(isCurrent && isPlaying) ? 'played' : ''} ${draggedId === item.id ? 'dragging' : ''}`}
            >
              <div className="dj-pad-top">
                <span className="dj-pad-index">
                  {canReorder && <GripVertical size={12} style={{ opacity: 0.6 }} />}#{realIdx + 1}
                </span>

                <div className="dj-pad-badges">
                  {canReorder && (
                    <span className="dj-reorder-btns" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="dj-mini-order-btn"
                        disabled={realIdx === 0}
                        title="Subir na fila do cerimonial"
                        onClick={() => moveItemInCeremonyOrder(item.id, -1)}
                      >
                        <ArrowUp size={12} />
                      </button>
                      <button
                        type="button"
                        className="dj-mini-order-btn"
                        disabled={realIdx === queue.length - 1}
                        title="Descer na fila do cerimonial"
                        onClick={() => moveItemInCeremonyOrder(item.id, 1)}
                      >
                        <ArrowDown size={12} />
                      </button>
                    </span>
                  )}
                  {typeof onOpenManualDuplicate === 'function' && (
                    <button
                      type="button"
                      className={`dj-mini-order-btn ${padLinkedManual.length > 0 ? 'is-linked' : ''}`}
                      title={
                        padLinkedManual.length > 0
                          ? `Repetida com ${padLinkedTooltip} (clique para editar)`
                          : 'Marcar como música repetida (controle do DJ)'
                      }
                      aria-label="Marcar como música repetida"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenManualDuplicate(item);
                      }}
                    >
                      <Link2 size={11} />
                    </button>
                  )}
                  {isReady && (
                    <span
                      className="dj-ready-tag"
                      title="Salva permanentemente no navegador — toca 0ms mesmo sem internet!"
                    >
                      <HardDriveDownload size={11} />
                      Offline
                    </span>
                  )}
                  {hasPlayed ? (
                    <button
                      type="button"
                      className="dj-played-tag"
                      title="Clique para desmarcar 'Já tocou'"
                      aria-label={`Desmarcar ${item.student_name} como já tocou`}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePlayed(item.id);
                      }}
                    >
                      <Check size={11} />
                      Já tocou
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="dj-mini-order-btn"
                      title="Marcar como já tocou (sem tocar o áudio)"
                      aria-label={`Marcar ${item.student_name} como já tocou`}
                      onClick={(e) => {
                        e.stopPropagation();
                        togglePlayed(item.id);
                      }}
                    >
                      <Check size={11} />
                    </button>
                  )}
                </div>
              </div>

              <div className="dj-pad-name">{item.student_name}</div>
              <div className="dj-pad-meta">
                <span>{item.location}</span>
                <span>•</span>
                <span>{durText}</span>
                {startText && (
                  <>
                    <span>•</span>
                    <strong className="dj-pad-start">Início {startText}</strong>
                  </>
                )}
              </div>
              {padLinkedManual.length > 0 && (
                <button
                  type="button"
                  className="dj-pad-dup-tag"
                  title={`Marcada como repetida com: ${padLinkedTooltip} (clique para editar)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenManualDuplicate?.(item);
                  }}
                >
                  <Link2 size={11} />
                  <span>Repetida com {formatLinkedNamesShort(padLinkedManual)}</span>
                </button>
              )}
              <div className="dj-pad-cta">
                {isLoading
                  ? 'Carregando áudio...'
                  : isCurrent && isPlaying
                    ? '▶ Tocando agora'
                    : startText
                      ? `▶ Tocar a partir de ${startText}`
                      : '▶ Tocar agora'}
              </div>
            </div>
          );
        })}
      </section>

      {visibleQueue.length === 0 && (
        <div className="table-card">
          <div className="empty-state">
            {queue.length > 0 && hidePlayed ? (
              <>
                <h3>Todas as músicas desta fila já tocaram!</h3>
                <p>Você ocultou os cards já tocados e não resta nenhum pendente nesta lista.</p>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  style={{ marginTop: 12 }}
                  onClick={() => setHidePlayed(false)}
                >
                  <Eye size={14} />
                  <span>Mostrar músicas já tocadas</span>
                </button>
              </>
            ) : (
              <>
                <h3>Nenhum formando nesta fila</h3>
                <p>Troque o filtro de local ou limpe a busca acima.</p>
              </>
            )}
          </div>
        </div>
      )}
    </main>
  );
}
