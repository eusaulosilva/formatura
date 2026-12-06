import React from 'react';
import { Play, Scissors } from 'lucide-react';
import { formatDuration } from '../../utils/audioUtils.js';

export default function StartPointSelector({
  startMode,
  startTimeInput,
  selectedFile,
  previewCurrentSec,
  parsedStartPreview,
  onSelectBeginning,
  onSelectCustom,
  onChangeStartTime,
  onUseCurrentPreview,
  onTestStartPoint
}) {
  return (
    <div className="field-group">
      <div className="field-label" id="startModeGroupLabel">
        <span>4. Onde a sua música deve começar?</span>
        <span className="field-hint">Obrigatório</span>
      </div>
      <div className="start-mode-grid" role="radiogroup" aria-labelledby="startModeGroupLabel">
        <button
          type="button"
          role="radio"
          aria-checked={startMode === 'beginning'}
          className={`start-mode-option ${startMode === 'beginning' ? 'active' : ''}`}
          onClick={onSelectBeginning}
        >
          <Play size={15} />
          <span>Começar do início (00:00)</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={startMode === 'custom'}
          className={`start-mode-option ${startMode === 'custom' ? 'active' : ''}`}
          onClick={onSelectCustom}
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
            onChange={(e) => onChangeStartTime(e.target.value)}
            required
          />
          {selectedFile && previewCurrentSec > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title="Preencher com o minuto atual do player acima"
              onClick={() => onUseCurrentPreview(formatDuration(previewCurrentSec))}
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
                onClick={onTestStartPoint}
              >
                <Play size={13} />
                <span>Testar</span>
              </button>
            )}
        </div>
      )}
    </div>
  );
}
