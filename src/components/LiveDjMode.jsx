import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Download,
  Folder,
  Pause,
  Play,
  Repeat,
  RotateCcw,
  Scissors,
  SkipForward,
  Square,
  Volume2,
  VolumeX,
  Zap
} from 'lucide-react';
import { downloadSubmissionBlob, isAudioBlobCached } from '../services/musicService.js';
import {
  formatDuration,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  parseStartTimeInput
} from '../utils/audioUtils.js';

export default function LiveDjMode({ submissions, allLocations, initialLocation, onClose }) {
  const [selectedLocation, setSelectedLocation] = useState(initialLocation || 'ALL');
  const [search, setSearch] = useState('');

  // Controle de pré-carregamento em memória (0ms de delay na cerimônia)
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
  const [currentTrack, setCurrentTrack] = useState(null); // submission
  const [loadingTrackId, setLoadingTrackId] = useState(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isFading, setIsFading] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [playedIds, setPlayedIds] = useState(() => new Set());
  const [djError, setDjError] = useState('');

  const audioRef = useRef(null);
  const activeUrlRef = useRef('');
  const fadeFrameRef = useRef(null);

  const queue = useMemo(() => {
    const q = search.trim().toLowerCase();
    return submissions
      .filter((item) => {
        const locOk =
          selectedLocation === 'ALL' ||
          String(item.location || '').toLowerCase() === selectedLocation.toLowerCase();
        if (!locOk) return false;
        if (!q) return true;
        return (
          item.student_name.toLowerCase().includes(q) ||
          item.download_filename.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.student_name.localeCompare(b.student_name, 'pt-BR'));
  }, [submissions, selectedLocation, search]);

  useEffect(() => {
    return () => {
      cancelFade();
      if (audioRef.current) audioRef.current.pause();
      if (activeUrlRef.current) URL.revokeObjectURL(activeUrlRef.current);
    };
  }, []);

  // Atalhos de teclado para operação ao vivo (Espaço = Play/Pause, F = Fade Out, R = Reiniciar, L = Loop)
  useEffect(() => {
    function onKeyDown(e) {
      if (e.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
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
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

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

  async function playSubmission(submission) {
    setDjError('');
    cancelFade();
    setLoadingTrackId(submission.id);

    try {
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

      if (startSec > 0 && Number.isFinite(audio.duration) && startSec < audio.duration) {
        audio.currentTime = startSec;
      } else {
        audio.currentTime = 0;
      }

      await audio.play();
      setIsPlaying(true);
      setPlayedIds((prev) => {
        const next = new Set(prev);
        next.add(submission.id);
        return next;
      });
    } catch (err) {
      setDjError(err?.message || `Erro ao tocar "${submission.download_filename}".`);
    } finally {
      setLoadingTrackId(null);
    }
  }

  function togglePlayPause() {
    const audio = audioRef.current;
    if (!audio || !currentTrack) return;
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
    cancelFade();
    audio.volume = volume;
    audio.currentTime = getStartSeconds(currentTrack);
    audio.play().catch(() => {});
    setIsPlaying(true);
  }

  function handleFadeOut(durationMs = 2500) {
    const audio = audioRef.current;
    if (!audio || audio.paused || isFading) return;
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
          setDjError(err?.message || `Erro ao pré-carregar "${item.download_filename}".`);
        } finally {
          done += 1;
          setPreloadProgress({ done, total: missing.length });
        }
      }
    }

    await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
    setPreloading(false);
  }

  const readyInQueue = queue.filter((item) => cachedIds.has(item.id)).length;
  const currentStartText = normalizeStartTimeDisplay(currentTrack?.start_time);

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
          <h1>Modo Mesa de Som (Ao Vivo)</h1>
          <div className="admin-brand-sub">
            <span>
              Atalhos: <strong>Espaço</strong> Play/Pause • <strong>F</strong> Fade Out •{' '}
              <strong>R</strong> Reiniciar • <strong>L</strong> Loop
            </span>
          </div>
        </div>

        <div className="topbar-actions">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={preloading || queue.length === 0 || readyInQueue === queue.length}
            onClick={handlePreloadAll}
          >
            <Download size={15} />
            <span>
              {preloading
                ? `Pré-carregando (${preloadProgress.done}/${preloadProgress.total})...`
                : readyInQueue === queue.length && queue.length > 0
                  ? 'Todas Prontas Offline ⚡'
                  : `Pré-carregar Pasta (${readyInQueue}/${queue.length})`}
            </span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setPlayedIds(new Set())}
            disabled={playedIds.size === 0}
          >
            <RotateCcw size={14} />
            <span>Zerar "Já tocou"</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            <ArrowLeft size={15} />
            <span>Voltar ao Painel</span>
          </button>
        </div>
      </header>

      {djError && <div className="alert alert-error">{djError}</div>}

      {/* DECK PRINCIPAL DE REPRODUÇÃO */}
      <section className="dj-deck">
        <div className="dj-deck-header">
          <div>
            <div className="dj-deck-kicker">
              {currentTrack ? (isPlaying ? '● TOCANDO AGORA' : '● PAUSADA') : 'AGUARDANDO SELEÇÃO'}
            </div>
            <div className="dj-deck-title">
              {currentTrack ? currentTrack.student_name : 'Clique em um formando abaixo para tocar'}
            </div>
            {currentTrack && (
              <div className="dj-deck-sub">
                <span>{currentTrack.location}</span>
                <span>•</span>
                <span>{currentTrack.download_filename}</span>
                {currentStartText && (
                  <>
                    <span>•</span>
                    <span className="start-time-badge">
                      <Scissors size={11} />
                      Entrada em {currentStartText}
                    </span>
                  </>
                )}
              </div>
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
          </div>
        </div>

        {/* Barra de progresso do áudio */}
        <div className="dj-scrub-row">
          <span className="dj-time">{formatDuration(currentTime)}</span>
          <input
            type="range"
            className="dj-scrub-slider"
            min="0"
            max={duration || 1}
            step="0.5"
            value={Math.min(currentTime, duration || 1)}
            disabled={!currentTrack}
            onChange={(e) => {
              const t = Number(e.target.value);
              setCurrentTime(t);
              if (audioRef.current) audioRef.current.currentTime = t;
            }}
          />
          <span className="dj-time">{formatDuration(duration)}</span>
        </div>

        {/* Controles grandes para o DJ */}
        <div className="dj-controls">
          <button
            type="button"
            className="btn btn-primary"
            disabled={!currentTrack}
            onClick={togglePlayPause}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} />}
            <span>{isPlaying ? 'Pausar' : 'Continuar'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={!currentTrack || !isPlaying || isFading}
            onClick={() => handleFadeOut(2500)}
          >
            <VolumeX size={16} />
            <span>{isFading ? 'Abaixando som...' : 'Fade Out Suave (2,5s)'}</span>
          </button>

          <button
            type="button"
            className={`btn ${loopEnabled ? 'btn-playing' : 'btn-secondary'}`}
            aria-pressed={loopEnabled}
            title="Repetir automaticamente a música ao chegar no final (atalho: L)"
            onClick={() => setLoopEnabled((prev) => !prev)}
          >
            <Repeat size={16} />
            <span>{loopEnabled ? 'Loop: Ligado' : 'Loop: Desligado'}</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={!currentTrack}
            onClick={handleRestartAtStartPoint}
          >
            <RotateCcw size={16} />
            <span>{currentStartText ? `Reiniciar em ${currentStartText}` : 'Reiniciar (00:00)'}</span>
          </button>

          <button
            type="button"
            className="btn btn-danger"
            disabled={!currentTrack}
            onClick={handleStop}
          >
            <Square size={15} />
            <span>Parar</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary"
            disabled={queue.length === 0}
            onClick={handlePlayNext}
          >
            <SkipForward size={16} />
            <span>Próximo Formando</span>
          </button>
        </div>
      </section>

      {/* Filtros da Fila */}
      <div className="location-tabs" role="tablist">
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

      <div style={{ marginBottom: 14 }}>
        <input
          type="search"
          className="input-control"
          placeholder="Buscar formando na fila de chamada..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {/* Grade de Cartões Clicáveis em Ordem Alfabética */}
      <section className="dj-queue-grid">
        {queue.map((item, idx) => {
          const isCurrent = currentTrack?.id === item.id;
          const isLoading = loadingTrackId === item.id;
          const isReady = cachedIds.has(item.id);
          const hasPlayed = playedIds.has(item.id);
          const startText = normalizeStartTimeDisplay(item.start_time);
          const durText = normalizeDurationDisplay(item.duration_formatted);

          return (
            <button
              key={item.id}
              type="button"
              className={`dj-pad ${isCurrent ? 'active' : ''} ${hasPlayed && !isCurrent ? 'played' : ''}`}
              disabled={isLoading}
              onClick={() => playSubmission(item)}
            >
              <div className="dj-pad-top">
                <span className="dj-pad-index">#{idx + 1}</span>
                <div className="dj-pad-badges">
                  {isReady && (
                    <span className="dj-ready-tag" title="Pré-carregada em memória (toca sem delay)">
                      <Zap size={11} />
                      Pronta
                    </span>
                  )}
                  {hasPlayed && (
                    <span className="dj-played-tag">
                      <Check size={11} />
                      Já tocou
                    </span>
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
                    <strong style={{ color: '#e9d5ff' }}>Início {startText}</strong>
                  </>
                )}
              </div>
              <div className="dj-pad-cta">
                {isLoading
                  ? 'Carregando áudio...'
                  : isCurrent && isPlaying
                    ? '▶ Tocando agora'
                    : startText
                      ? `▶ Tocar a partir de ${startText}`
                      : '▶ Tocar agora'}
              </div>
            </button>
          );
        })}
      </section>

      {queue.length === 0 && (
        <div className="table-card">
          <div className="empty-state">
            <h3>Nenhum formando nesta fila</h3>
            <p>Troque o filtro de local ou limpe a busca acima.</p>
          </div>
        </div>
      )}
    </main>
  );
}
