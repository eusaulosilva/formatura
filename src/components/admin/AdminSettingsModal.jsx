import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarClock,
  ImagePlus,
  Loader2,
  Lock,
  Mail,
  MapPin,
  Plus,
  Save,
  Settings,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import { compressLogoImageToDataUrl } from '../../utils/audioUtils.js';

function isoToDatetimeLocal(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function datetimeLocalToIso(val) {
  if (!val) return '';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export default function AdminSettingsModal({
  isOpen,
  onClose,
  siteSettings,
  onSaveSettings,
  onSendTestEmail,
  showToast,
}) {
  const [eventName, setEventName] = useState('');
  const [eventSubtitle, setEventSubtitle] = useState('');
  const [locationsList, setLocationsList] = useState([]);
  const [newLocationInput, setNewLocationInput] = useState('');
  const [closedLocations, setClosedLocations] = useState([]);
  const [locationDeadlines, setLocationDeadlines] = useState({});
  const [notificationEmail, setNotificationEmail] = useState('');
  const [notifyOnUpload, setNotifyOnUpload] = useState(true);
  const [closedMessage, setClosedMessage] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEventName(siteSettings.eventName || '');
    setEventSubtitle(siteSettings.eventSubtitle || '');
    const locs = Array.isArray(siteSettings.locations) ? [...siteSettings.locations] : [];
    setLocationsList(locs);
    setNewLocationInput('');
    setClosedLocations(Array.isArray(siteSettings.closedLocations) ? [...siteSettings.closedLocations] : []);

    const dlMap = {};
    locs.forEach((loc) => {
      const raw = siteSettings.locationDeadlines?.[loc] || siteSettings.deadlineAt || '';
      dlMap[loc] = isoToDatetimeLocal(raw);
    });
    setLocationDeadlines(dlMap);

    const initialEmail = siteSettings.notifyEmail || siteSettings.notificationEmail || '';
    setNotificationEmail(initialEmail);
    setNotifyOnUpload(
      initialEmail ? siteSettings.notifyOnUpload !== false : Boolean(siteSettings.notifyOnUpload)
    );
    setClosedMessage(siteSettings.closedMessage || '');
    setLogoUrl(siteSettings.logoUrl || siteSettings.logoDataUrl || '');
  }, [isOpen, siteSettings]);

  const handleAddLocation = () => {
    const clean = newLocationInput.trim();
    if (!clean) return;
    if (locationsList.some((l) => l.toLowerCase() === clean.toLowerCase())) {
      showToast('Este local já está na lista.');
      return;
    }
    setLocationsList((prev) => [...prev, clean]);
    setNewLocationInput('');
  };

  const handleRemoveLocation = (locToRemove) => {
    if (locationsList.length <= 1) {
      showToast('Mantenha pelo menos 1 local ativo.');
      return;
    }
    setLocationsList((prev) => prev.filter((l) => l !== locToRemove));
    setClosedLocations((prev) => prev.filter((l) => l !== locToRemove));
    setLocationDeadlines((prev) => {
      const copy = { ...prev };
      delete copy[locToRemove];
      return copy;
    });
  };

  const handleToggleLocationClosed = (loc) => {
    setClosedLocations((prev) => {
      const isClosed = prev.some((c) => c.toLowerCase() === loc.toLowerCase());
      if (isClosed) {
        return prev.filter((c) => c.toLowerCase() !== loc.toLowerCase());
      }
      return [...prev, loc];
    });
  };

  const handlePickLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressLogoImageToDataUrl(file);
      setLogoUrl(dataUrl);
    } catch (err) {
      showToast(err?.message || 'Erro ao processar imagem da logo.');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const finalLocations = locationsList.length ? locationsList : siteSettings.locations || [];
      const nextDeadlines = {};
      finalLocations.forEach((loc) => {
        const iso = datetimeLocalToIso(locationDeadlines[loc]);
        if (iso) nextDeadlines[loc] = iso;
      });

      const ok = await onSaveSettings({
        ...siteSettings,
        eventName: eventName.trim() || siteSettings.eventName,
        eventSubtitle: eventSubtitle.trim(),
        locations: finalLocations,
        locationDeadlines: nextDeadlines,
        closedLocations,
        deadlineAt: '',
        notifyEmail: notificationEmail.trim(),
        notifyOnUpload: Boolean(notificationEmail.trim()) && notifyOnUpload,
        closedMessage: closedMessage.trim(),
        logoUrl,
      });
      if (ok) onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleTestEmail = async () => {
    if (!notificationEmail.trim()) {
      showToast('Informe um e-mail antes de testar.');
      return;
    }
    setTestingEmail(true);
    try {
      await onSendTestEmail(notificationEmail.trim());
    } finally {
      setTestingEmail(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="settingsModalTitle">
      <div className="modal-card modal-md">
        <div className="modal-header">
          <div className="modal-title-group">
            <Settings size={20} className="modal-title-icon" />
            <div>
              <h2 id="settingsModalTitle">Configurações do Evento</h2>
              <p className="modal-subtitle">
                Personalize identidade visual, locais, prazos por turma e avisos por e-mail.
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} className="settings-form">
          <div className="settings-section-box">
            <div className="settings-section-title">Identidade do Formulário</div>

            <div className="field-group">
              <label htmlFor="cfgEventName" className="field-label">
                Nome do evento
              </label>
              <input
                id="cfgEventName"
                type="text"
                className="input-control"
                value={eventName}
                onChange={(e) => setEventName(e.target.value)}
                required
              />
            </div>

            <div className="field-group">
              <label htmlFor="cfgEventSub" className="field-label">
                Subtítulo do formulário
              </label>
              <input
                id="cfgEventSub"
                type="text"
                className="input-control"
                value={eventSubtitle}
                onChange={(e) => setEventSubtitle(e.target.value)}
              />
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label">Logo do evento (opcional)</label>
              <div className="logo-editor-row">
                {logoUrl ? (
                  <img src={logoUrl} alt="Logo" className="logo-editor-preview" />
                ) : (
                  <div className="logo-editor-placeholder">Sem logo</div>
                )}
                <label className="btn btn-secondary btn-sm" style={{ cursor: 'pointer' }}>
                  <ImagePlus size={15} />
                  <span>{logoUrl ? 'Trocar logo' : 'Enviar logo'}</span>
                  <input type="file" accept="image/*" hidden onChange={handlePickLogo} />
                </label>
                {logoUrl && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setLogoUrl('')}
                  >
                    <Trash2 size={14} />
                    <span>Remover</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="settings-section-box">
            <div className="settings-section-title">
              <MapPin size={14} />
              <span>Locais / Turmas e Prazos Individuais</span>
            </div>

            <div className="location-chips-edit" style={{ marginBottom: '0.75rem' }}>
              {locationsList.map((loc) => (
                <span key={loc} className="location-chip-item">
                  <span>{loc}</span>
                  {locationsList.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveLocation(loc)}
                      title={`Remover ${loc}`}
                      aria-label={`Remover ${loc}`}
                    >
                      <X size={13} />
                    </button>
                  )}
                </span>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.9rem' }}>
              <input
                type="text"
                className="input-control"
                placeholder="Adicionar novo local ou turma..."
                value={newLocationInput}
                onChange={(e) => setNewLocationInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddLocation();
                  }
                }}
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={handleAddLocation}
                disabled={!newLocationInput.trim()}
              >
                <Plus size={15} />
                <span>Adicionar</span>
              </button>
            </div>

            <div className="per-location-deadlines">
              {locationsList.map((loc) => {
                const isManuallyClosed = closedLocations.some(
                  (c) => c.toLowerCase() === loc.toLowerCase()
                );
                return (
                  <div key={loc} className="per-location-config-card">
                    <div className="per-location-config-top">
                      <span className="per-location-name">{loc}</span>
                      <button
                        type="button"
                        className={`btn btn-sm ${isManuallyClosed ? 'btn-danger' : 'btn-reviewed'}`}
                        onClick={() => handleToggleLocationClosed(loc)}
                        title={
                          isManuallyClosed
                            ? 'Local encerrado manualmente (clique para reabrir)'
                            : 'Local aberto (clique para encerrar somente este local)'
                        }
                      >
                        {isManuallyClosed ? <Lock size={13} /> : <Unlock size={13} />}
                        <span>{isManuallyClosed ? 'Encerrado' : 'Aberto'}</span>
                      </button>
                    </div>

                    <div className="per-location-deadline-input-row">
                      <CalendarClock size={14} style={{ color: '#94a3b8', flexShrink: 0 }} />
                      <input
                        id={`dl-${loc}`}
                        type="datetime-local"
                        className="input-control"
                        aria-label={`Prazo para ${loc}`}
                        value={locationDeadlines[loc] || ''}
                        onChange={(e) =>
                          setLocationDeadlines((prev) => ({ ...prev, [loc]: e.target.value }))
                        }
                      />
                      {locationDeadlines[loc] && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() =>
                            setLocationDeadlines((prev) => ({ ...prev, [loc]: '' }))
                          }
                          title="Remover prazo automático deste local"
                        >
                          Limpar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="settings-section-box">
            <div className="settings-section-title">
              <Mail size={14} />
              <span>Notificações por E-mail</span>
            </div>

            <div className="field-group">
              <label htmlFor="cfgEmail" className="field-label">
                E-mail para aviso de novas músicas
              </label>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <input
                  id="cfgEmail"
                  type="email"
                  className="input-control"
                  placeholder="seuemail@gmail.com"
                  value={notificationEmail}
                  onChange={(e) => {
                    const val = e.target.value;
                    setNotificationEmail(val);
                    if (val.trim() && !notifyOnUpload) setNotifyOnUpload(true);
                  }}
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={handleTestEmail}
                  disabled={testingEmail || !notificationEmail.trim()}
                >
                  {testingEmail ? <Loader2 size={14} className="spin" /> : <Mail size={14} />}
                  <span>Testar</span>
                </button>
              </div>
              <label className="checkbox-row" style={{ marginTop: '0.5rem' }}>
                <input
                  type="checkbox"
                  checked={notifyOnUpload}
                  onChange={(e) => setNotifyOnUpload(e.target.checked)}
                />
                <span>Receber aviso por e-mail a cada nova música enviada</span>
              </label>
              {siteSettings.lastEmailError && (
                <div className="alert alert-error" style={{ marginTop: '0.55rem', marginBottom: 0 }}>
                  <AlertTriangle size={14} />
                  <span>Último erro de e-mail: {siteSettings.lastEmailError}</span>
                </div>
              )}
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label htmlFor="cfgClosedMsg" className="field-label">
                Mensagem quando os envios estiverem encerrados
              </label>
              <textarea
                id="cfgClosedMsg"
                rows={2}
                className="input-control"
                value={closedMessage}
                onChange={(e) => setClosedMessage(e.target.value)}
              />
            </div>
          </div>

          <div className="modal-footer-actions">
            <button type="button" className="btn btn-secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? (
                <>
                  <Loader2 size={16} className="spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save size={16} />
                  <span>Salvar Configurações</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
