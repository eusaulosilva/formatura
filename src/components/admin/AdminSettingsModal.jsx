import React, { useEffect, useState } from 'react';
import { ImagePlus, Loader2, Mail, Save, Settings, Trash2, X } from 'lucide-react';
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
  const [locationsText, setLocationsText] = useState('');
  const [locationDeadlines, setLocationDeadlines] = useState({});
  const [notificationEmail, setNotificationEmail] = useState('');
  const [closedMessage, setClosedMessage] = useState('');
  const [logoDataUrl, setLogoDataUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setEventName(siteSettings.eventName || '');
    setEventSubtitle(siteSettings.eventSubtitle || '');
    const locs = siteSettings.locations || [];
    setLocationsText(locs.join(', '));
    const dlMap = {};
    locs.forEach((loc) => {
      const raw = siteSettings.locationDeadlines?.[loc] || siteSettings.deadlineAt || '';
      dlMap[loc] = isoToDatetimeLocal(raw);
    });
    setLocationDeadlines(dlMap);
    setNotificationEmail(siteSettings.notificationEmail || '');
    setClosedMessage(siteSettings.closedMessage || '');
    setLogoDataUrl(siteSettings.logoDataUrl || '');
  }, [isOpen, siteSettings]);

  const parsedLocations = locationsText
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const handlePickLogo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressLogoImageToDataUrl(file);
      setLogoDataUrl(dataUrl);
    } catch (err) {
      showToast(err?.message || 'Erro ao processar imagem da logo.');
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const nextDeadlines = {};
      parsedLocations.forEach((loc) => {
        const iso = datetimeLocalToIso(locationDeadlines[loc]);
        if (iso) nextDeadlines[loc] = iso;
      });

      const ok = await onSaveSettings({
        ...siteSettings,
        eventName: eventName.trim() || siteSettings.eventName,
        eventSubtitle: eventSubtitle.trim(),
        locations: parsedLocations.length ? parsedLocations : siteSettings.locations,
        locationDeadlines: nextDeadlines,
        deadlineAt: '',
        notificationEmail: notificationEmail.trim(),
        closedMessage: closedMessage.trim(),
        logoDataUrl,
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
              <p className="modal-subtitle">Personalize título, locais, prazos por turma e notificações.</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <form onSubmit={handleSave} className="settings-form">
          <div className="field-group">
            <label htmlFor="cfgEventName" className="field-label">
              Nome do evento
            </label>
            <input
              id="cfgEventName"
              type="text"
              className="text-input"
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
              className="text-input"
              value={eventSubtitle}
              onChange={(e) => setEventSubtitle(e.target.value)}
            />
          </div>

          <div className="field-group">
            <label className="field-label">Logo do evento (opcional)</label>
            <div className="logo-upload-row">
              {logoDataUrl && <img src={logoDataUrl} alt="Logo" className="logo-preview-thumb" />}
              <label className="btn-secondary btn-sm logo-pick-label">
                <ImagePlus size={15} />
                <span>{logoDataUrl ? 'Trocar logo' : 'Enviar logo'}</span>
                <input type="file" accept="image/*" hidden onChange={handlePickLogo} />
              </label>
              {logoDataUrl && (
                <button
                  type="button"
                  className="btn-ghost-sm danger"
                  onClick={() => setLogoDataUrl('')}
                >
                  <Trash2 size={14} />
                  <span>Remover</span>
                </button>
              )}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="cfgLocations" className="field-label">
              Locais / Turmas (separados por vírgula)
            </label>
            <input
              id="cfgLocations"
              type="text"
              className="text-input"
              value={locationsText}
              onChange={(e) => setLocationsText(e.target.value)}
              placeholder="Ex.: Mansidão, Aroeiras"
            />
          </div>

          <div className="field-group">
            <span className="field-label">Prazo de fechamento automático por local</span>
            <div className="deadlines-grid">
              {parsedLocations.map((loc) => (
                <div key={loc} className="deadline-item-row">
                  <label htmlFor={`dl-${loc}`}>{loc}</label>
                  <input
                    id={`dl-${loc}`}
                    type="datetime-local"
                    className="text-input"
                    value={locationDeadlines[loc] || ''}
                    onChange={(e) =>
                      setLocationDeadlines((prev) => ({ ...prev, [loc]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="cfgEmail" className="field-label">
              E-mail para notificação de novos envios
            </label>
            <div className="email-test-row">
              <input
                id="cfgEmail"
                type="email"
                className="text-input"
                placeholder="seuemail@gmail.com"
                value={notificationEmail}
                onChange={(e) => setNotificationEmail(e.target.value)}
              />
              <button
                type="button"
                className="btn-secondary btn-sm"
                onClick={handleTestEmail}
                disabled={testingEmail || !notificationEmail.trim()}
              >
                {testingEmail ? <Loader2 size={14} className="spin" /> : <Mail size={14} />}
                <span>Testar</span>
              </button>
            </div>
          </div>

          <div className="field-group">
            <label htmlFor="cfgClosedMsg" className="field-label">
              Mensagem quando envios estiverem encerrados
            </label>
            <textarea
              id="cfgClosedMsg"
              rows={2}
              className="text-input"
              value={closedMessage}
              onChange={(e) => setClosedMessage(e.target.value)}
            />
          </div>

          <div className="modal-footer-actions">
            <button type="button" className="btn-secondary" onClick={onClose} disabled={saving}>
              Cancelar
            </button>
            <button type="submit" className="btn-primary" disabled={saving}>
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
