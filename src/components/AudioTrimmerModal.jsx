import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Download,
  Pause,
  Play,
  Scissors,
  Volume2,
  X
} from 'lucide-react';
import { downloadSubmissionBlob, saveTrimmedAudioToDrive } from '../services/musicService.js';
import {
  decodeAudioBlob,
  extractWaveformPeaks,
  trimAudioBufferToWavBlob
} from '../utils/audioTrimmer.js';
import {
  formatBytes,
  formatDuration,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  stripFileExtension
} from '../utils/audioUtils.js';

function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function AudioTrimmerModal({ submission, onClose, onSavedToDrive }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [duration, setDuration] = useState(0);
  const [peaks, setPeaks] = useState([]);

  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(0);
  const [fadeIn, setFadeIn] = useState(true);
  const [fadeOut, setFadeOut] = useState(true);
  const [normalizeVol, setNormalizeVol] = useState(true);

  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [savingDrive, setSavingDrive] = useState(false);
  const [driveProgress, setDriveProgress] = useState({ percent: 0, label: '' });

  const audioBufferRef = useRef(null);
  const audioElRef = useRef(null);
  const objectUrlRef = useRef('');
  const canvasRef = useRef(null);

  const studentRequestedStart = normalizeStartTimeDisplay(submission.start_time);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError('');
      try {
        const blob = await downloadSubmissionBlob(submission);
        if (!active) return;

        const url = URL.createObjectURL(blob);
        objectUrlRef.current = url;
        if (audioElRef.current) {
          audioElRef.current.src = url;
        }

        const decoded = await decodeAudioBlob(blob);
        if (!active) return;

        audioBufferRef.current = decoded;
        const total = decoded.duration;
        setDuration(total);
        setPeaks(extractWaveformPeaks(decoded, 110));

        // Pré-preenche com o minuto de entrada solicitado pelo aluno
        let initialStart = 0;
        if (studentRequestedStart) {
          const parsed = parseStartTimeInput(studentRequestedStart, total);
          if (parsed.valid && parsed.seconds > 0 && parsed.seconds < total - 1) {
            initialStart = parsed.seconds;
          }
        }
        setStartSec(initialStart);
        setEndSec(total);
        setPlayheadSec(initialStart);
      } catch (err) {
        if (active) {
          setError(err?.message || 'Não foi possível carregar o áudio para corte.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
      if (audioElRef.current) audioElRef.current.pause();
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
    };
  }, [submission, studentRequestedStart]);

  // Desenha a onda sonora com destaque dourado na região selecionada
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0 || duration <= 0) return;

    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const startRatio = startSec / duration;
    const endRatio = endSec / duration;
    const playRatio = playheadSec / duration;

    // Fundo da região selecionada
    ctx.fillStyle = 'rgba(230, 184, 92, 0.12)';
    ctx.fillRect(startRatio * width, 0, Math.max(2, (endRatio - startRatio) * width), height);

    const barWidth = width / peaks.length;
    const gap = 1.5;

    for (let i = 0; i < peaks.length; i += 1) {
      const ratio = i / peaks.length;
      const inRange = ratio >= startRatio && ratio <= endRatio;
      const barHeight = Math.max(4, peaks[i] * (height - 14));
      const x = i * barWidth;
      const y = (height - barHeight) / 2;

      ctx.fillStyle = inRange ? '#f6d37e' : 'rgba(148, 163, 184, 0.32)';
      ctx.fillRect(x, y, Math.max(1, barWidth - gap), barHeight);
    }

    // Marcadores de início e fim
    ctx.fillStyle = '#34d399';
    ctx.fillRect(startRatio * width, 0, 2, height);
    ctx.fillStyle = '#f87171';
    ctx.fillRect(Math.max(0, endRatio * width - 2), 0, 2, height);

    // Agulha de reprodução
    if (isPlaying || playheadSec > 0) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(playRatio * width, 0, 2, height);
    }
  }, [peaks, duration, startSec, endSec, playheadSec, isPlaying]);

  function handleTimeUpdate() {
    const audio = audioElRef.current;
    if (!audio) return;
    const t = audio.currentTime;
    setPlayheadSec(t);
    if (t >= endSec) {
      audio.pause();
      audio.currentTime = startSec;
      setPlayheadSec(startSec);
      setIsPlaying(false);
    }
  }

  function togglePreview() {
    const audio = audioElRef.current;
    if (!audio) return;
    if (audio.paused) {
      if (audio.currentTime < startSec || audio.currentTime >= endSec - 0.2) {
        audio.currentTime = startSec;
      }
      audio.play().catch(() => {});
      setIsPlaying(true);
    } else {
      audio.pause();
      setIsPlaying(false);
    }
  }

  function applyDurationPreset(extraSeconds) {
    if (!duration) return;
    if (extraSeconds === null) {
      setEndSec(duration);
    } else {
      setEndSec(Math.min(duration, startSec + extraSeconds));
    }
  }

  function buildCurrentTrimmedWav() {
    return trimAudioBufferToWavBlob(audioBufferRef.current, {
      startSec,
      endSec,
      fadeInSec: fadeIn ? 0.5 : 0,
      fadeOutSec: fadeOut ? 2.0 : 0,
      normalize: normalizeVol
    });
  }

  function handleExportCut() {
    if (!audioBufferRef.current) return;
    setExporting(true);
    setError('');
    setSuccessMsg('');
    try {
      const wavBlob = buildCurrentTrimmedWav();
      const baseName = stripFileExtension(submission.download_filename);
      triggerDownload(wavBlob, `${baseName}.wav`);
    } catch (err) {
      setError(err?.message || 'Erro ao gerar áudio cortado.');
    } finally {
      setExporting(false);
    }
  }

  async function handleSaveCutToDrive() {
    if (!audioBufferRef.current) return;
    setSavingDrive(true);
    setError('');
    setSuccessMsg('');
    setDriveProgress({ percent: 8, label: 'Gerando áudio cortado e normalizado...' });

    try {
      const wavBlob = buildCurrentTrimmedWav();
      const cutDurationStr = formatDuration(Math.max(1, endSec - startSec));
      const updated = await saveTrimmedAudioToDrive(
        submission,
        wavBlob,
        cutDurationStr,
        (percent, label) => setDriveProgress({ percent, label: label || 'Salvando no Drive...' })
      );
      onSavedToDrive?.(updated);
      setSuccessMsg(
        `Versão cortada salva na pasta "${updated.location}" (${updated.download_filename}) e marcada como conferida! O arquivo original continua guardado em _BACKUP_IMUTAVEL.`
      );
    } catch (err) {
      setError(err?.message || 'Erro ao salvar corte no Google Drive.');
    } finally {
      setSavingDrive(false);
      setDriveProgress({ percent: 0, label: '' });
    }
  }

  const trimmedDuration = Math.max(0, endSec - startSec);
  const estimatedWavBytes = Math.round(trimmedDuration * 44100 * 2 * 2);

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card modal-wide">
        <div className="trimmer-header">
          <div>
            <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Scissors size={18} style={{ color: 'var(--gold-bright)' }} />
              <span>Cortar e Baixar Música</span>
            </h3>
            <p className="trimmer-sub">
              <strong>{submission.student_name}</strong> ({submission.location}) •{' '}
              {submission.download_filename}
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Fechar cortador"
            onClick={onClose}
          >
            <X size={18} />
          </button>
        </div>

        <audio
          ref={audioElRef}
          onTimeUpdate={handleTimeUpdate}
          onEnded={() => setIsPlaying(false)}
          onPause={() => setIsPlaying(false)}
          onPlay={() => setIsPlaying(true)}
        />

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} style={{ flexShrink: 0 }} />
            <span>{error}</span>
          </div>
        )}

        {successMsg && (
          <div className="alert alert-success" role="status">
            <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            <span>{successMsg}</span>
          </div>
        )}

        {loading ? (
          <div style={{ padding: '36px 12px', textAlign: 'center', color: 'var(--text-secondary)' }}>
            Carregando e analisando forma de onda do áudio...
          </div>
        ) : (
          <>
            {studentRequestedStart && (
              <div className="trimmer-student-hint">
                O aluno solicitou início em <strong>{studentRequestedStart}</strong> — o ponto
                inicial já foi posicionado automaticamente!
              </div>
            )}

            {/* Canvas da onda sonora */}
            <div className="waveform-box">
              <canvas
                ref={canvasRef}
                width={510}
                height={88}
                className="waveform-canvas"
                onClick={(e) => {
                  if (!duration) return;
                  const rect = e.currentTarget.getBoundingClientRect();
                  const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  const clickedSec = ratio * duration;
                  if (audioElRef.current) {
                    const clamped = Math.max(startSec, Math.min(endSec, clickedSec));
                    audioElRef.current.currentTime = clamped;
                    setPlayheadSec(clamped);
                  }
                }}
              />
              <div className="waveform-legend">
                <span>
                  Início: <strong style={{ color: 'var(--success)' }}>{formatDuration(startSec)}</strong>
                </span>
                <span>
                  Trecho selecionado:{' '}
                  <strong style={{ color: 'var(--gold-bright)' }}>
                    {formatDuration(trimmedDuration)}
                  </strong>
                </span>
                <span>
                  Fim: <strong style={{ color: 'var(--danger)' }}>{formatDuration(endSec)}</strong>
                </span>
              </div>
            </div>

            {/* Sliders de Início e Fim */}
            <div className="trimmer-sliders">
              <div className="trimmer-slider-row">
                <label htmlFor="trimStartRange">
                  Início (<strong>{formatDuration(startSec)}</strong>)
                </label>
                <input
                  id="trimStartRange"
                  type="range"
                  min={0}
                  max={Math.max(0, duration - 1)}
                  step={0.5}
                  value={startSec}
                  onChange={(e) => {
                    const v = Number(e.target.value);
                    setStartSec(v);
                    if (endSec <= v + 1) setEndSec(Math.min(duration, v + 5));
                    setPlayheadSec(v);
                  }}
                />
              </div>

              <div className="trimmer-slider-row">
                <label htmlFor="trimEndRange">
                  Fim (<strong>{formatDuration(endSec)}</strong>)
                </label>
                <input
                  id="trimEndRange"
                  type="range"
                  min={Math.min(duration, startSec + 1)}
                  max={duration}
                  step={0.5}
                  value={endSec}
                  onChange={(e) => setEndSec(Number(e.target.value))}
                />
              </div>
            </div>

            {/* Atalhos rápidos de duração a partir do início */}
            <div className="trimmer-presets">
              <span className="field-hint">Duração rápida a partir do início:</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyDurationPreset(30)}
              >
                +30s
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyDurationPreset(60)}
              >
                +1 min
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyDurationPreset(120)}
              >
                +2 min
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => applyDurationPreset(null)}
              >
                Até o final
              </button>
            </div>

            {/* Fades suaves e Normalização de Volume */}
            <div className="trimmer-fades">
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={fadeIn}
                  onChange={(e) => setFadeIn(e.target.checked)}
                />
                <span>Fade In suave (0,5s no início)</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={fadeOut}
                  onChange={(e) => setFadeOut(e.target.checked)}
                />
                <span>Fade Out suave (2s no final)</span>
              </label>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={normalizeVol}
                  onChange={(e) => setNormalizeVol(e.target.checked)}
                />
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Volume2 size={14} style={{ color: 'var(--gold-bright)' }} />
                  Nivelar volume automaticamente (-1 dB ideal)
                </span>
              </label>
            </div>

            {savingDrive && (
              <div className="progress-wrapper" style={{ marginTop: 12 }}>
                <div className="progress-header">
                  <span>{driveProgress.label}</span>
                  <span>{Math.round(driveProgress.percent)}%</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-bar"
                    style={{ width: `${Math.min(100, Math.max(5, driveProgress.percent))}%` }}
                  />
                </div>
              </div>
            )}

            <div className="modal-actions" style={{ justifyContent: 'space-between', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={togglePreview}
                disabled={savingDrive}
              >
                {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                <span>{isPlaying ? 'Pausar prévia' : 'Ouvir trecho cortado'}</span>
              </button>

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={onClose}
                  disabled={savingDrive}
                >
                  Fechar
                </button>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={exporting || savingDrive || trimmedDuration < 0.5}
                  onClick={handleExportCut}
                >
                  <Download size={15} />
                  <span>
                    {exporting ? 'Cortando...' : `Baixar no PC (~${formatBytes(estimatedWavBytes)})`}
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={savingDrive || exporting || trimmedDuration < 0.5}
                  onClick={handleSaveCutToDrive}
                  title="Substitui o arquivo da pasta pela versão já cortada (mantendo o original no _BACKUP_IMUTAVEL)"
                >
                  <CloudUpload size={15} />
                  <span>{savingDrive ? 'Salvando no Drive...' : 'Salvar corte no Drive'}</span>
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
