import React from 'react';
import { Lock, MapPin } from 'lucide-react';
import { getEffectiveDeadlineForLocation, isLocationOpenAt } from '../../services/musicService.js';
import { formatCountdownBR, formatDateBR } from '../../utils/audioUtils.js';

export default function LocationSelector({
  siteSettings,
  location,
  nowMs,
  onSelectLocation
}) {
  const locations = siteSettings.locations || [];

  return (
    <div className="field-group">
      {locations.length <= 6 ? (
        <div className="field-label" id="locationGroupLabel">
          <span>1. Local da formatura</span>
          <span className="field-hint">Obrigatório</span>
        </div>
      ) : (
        <label className="field-label" htmlFor="locationSelect">
          <span>1. Local da formatura</span>
          <span className="field-hint">Obrigatório</span>
        </label>
      )}

      {locations.length <= 6 ? (
        <div className="location-grid" role="radiogroup" aria-labelledby="locationGroupLabel">
          {locations.map((loc) => {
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
                  if (locOpen) onSelectLocation(loc);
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
                    <span className={`location-status-badge ${locOpen ? 'open' : 'closed'}`}>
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
                          <span className="location-countdown-tag">Restam {locCd.text}</span>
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
          onChange={(e) => onSelectLocation(e.target.value)}
          required
        >
          <option value="">Selecione o local...</option>
          {locations.map((loc) => {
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
  );
}
