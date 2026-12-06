import React, { useState } from 'react';
import { Clock, Info, Music, ShieldCheck, Zap } from 'lucide-react';
import { formatBytes } from '../../utils/audioUtils.js';

export default function AudioUploadField({
  fileInputRef,
  previewAudioRef,
  selectedFile,
  effectiveUploadFile,
  audioMeta,
  validatingAudio,
  previewUrl,
  optState,
  preuploadRatio,
  isSubmitting,
  acceptAttr,
  formatsLabel,
  maxFileSizeMB,
  onPickFile,
  onClearFile,
  onTimeUpdateSec
}) {
  const [isDragging, setIsDragging] = useState(false);

  const isHeavyFile =
    effectiveUploadFile &&
    optState.status !== 'compressing' &&
    effectiveUploadFile.size > 10 * 1024 * 1024;

  return (
    <div className="field-group">
      {!selectedFile ? (
        <label className="field-label" htmlFor="audioFile">
          <span>3. Arquivo da música</span>
          <span className="field-hint">
            {formatsLabel} • até {maxFileSizeMB} MB
          </span>
        </label>
      ) : (
        <div className="field-label">
          <span>3. Arquivo da música</span>
          <span className="field-hint">
            {formatsLabel} • até {maxFileSizeMB} MB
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
            if (dropped) onPickFile(dropped);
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
          <p className="dropzone-sub">Verificação automática contra arquivos corrompidos</p>
          <input
            ref={fileInputRef}
            id="audioFile"
            type="file"
            accept={acceptAttr}
            disabled={validatingAudio}
            onChange={(e) => {
              const picked = e.target.files?.[0];
              if (picked) onPickFile(picked);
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
                  {formatBytes(
                    effectiveUploadFile ? effectiveUploadFile.size : selectedFile.size
                  )}
                </span>
                {audioMeta?.durationFormatted && audioMeta.durationFormatted !== '—' && (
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
              onClick={onClearFile}
              disabled={isSubmitting}
            >
              Trocar
            </button>
          </div>

          {optState.status === 'compressing' && (
            <div className="turbo-status-pill">
              <Zap size={13} />
              <span>Preparando áudio para envio ({optState.pct}%)...</span>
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

          {previewUrl && audioMeta?.canPreviewNatively !== false && (
            <audio
              ref={previewAudioRef}
              className="audio-preview"
              src={previewUrl}
              controls
              preload="metadata"
              onTimeUpdate={(e) =>
                onTimeUpdateSec(Math.floor(e.currentTarget.currentTime || 0))
              }
            />
          )}

          {audioMeta?.canPreviewNatively === false && (
            <div className="heavy-file-tip" style={{ marginTop: 10 }}>
              <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Arquivo válido! Este navegador não reproduz prévia desse formato diretamente, mas o
                envio e a conversão funcionam normalmente.
              </span>
            </div>
          )}

          {isHeavyFile && (
            <div className="heavy-file-tip">
              <Info size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>
                Arquivo grande ({formatBytes(effectiveUploadFile.size)}): o envio pode levar alguns
                segundos extras. Mantenha a tela acesa durante o envio.
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
