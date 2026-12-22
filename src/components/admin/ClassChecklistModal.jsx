import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock3,
  Copy,
  FileDown,
  FileSpreadsheet,
  Loader2,
  Save,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import {
  buildLocationShareUrl,
  buildWhatsAppMessageHeader,
  buildWhatsAppShareLink,
  copyTextToClipboard,
  formatDeadlineWhatsApp,
  matchExpectedAndSubmissions,
  parseAndCleanExpectedList,
} from '../../utils/audioUtils.js';
import { getEffectiveDeadlineForLocation } from '../../services/musicService.js';
import {
  buildOrganizationReportData,
  buildOrganizationWhatsAppText,
  downloadOrganizationCsv,
} from '../../utils/organizationReport.js';
import { downloadOrganizationPdf } from '../../utils/organizationReportPdf.js';

export default function ClassChecklistModal({
  isOpen,
  onClose,
  locations,
  initialLocation,
  siteSettings = {},
  submissions,
  expectedStudentsMap,
  onSaveExpectedMap,
  onOpenOrgReport,
  isSaving,
  showToast,
}) {
  const [selectedLoc, setSelectedLoc] = useState(initialLocation || locations[0] || '');
  const [draftText, setDraftText] = useState('');
  const [editorExpanded, setEditorExpanded] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const loc = initialLocation || locations[0] || '';
    setSelectedLoc(loc);
    const savedList = expectedStudentsMap?.[loc] || [];
    setDraftText(savedList.join('\n'));
    setEditorExpanded(savedList.length === 0);
    setHasUnsavedChanges(false);
    setSearchTerm('');
  }, [isOpen, initialLocation, locations, expectedStudentsMap]);

  const handleSwitchLocation = (loc) => {
    setSelectedLoc(loc);
    const savedList = expectedStudentsMap?.[loc] || [];
    setDraftText(savedList.join('\n'));
    setEditorExpanded(savedList.length === 0);
    setHasUnsavedChanges(false);
    setSearchTerm('');
  };

  const handleDraftChange = (value) => {
    setDraftText(value);
    setHasUnsavedChanges(true);
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;
    e.preventDefault();
    const cleaned = parseAndCleanExpectedList(pasted).names;
    const existing = draftText.trim() ? parseAndCleanExpectedList(draftText).names : [];
    const merged = parseAndCleanExpectedList([...existing, ...cleaned].join('\n')).names;
    setDraftText(merged.join('\n'));
    setHasUnsavedChanges(true);
  };

  const cleanedDraftList = useMemo(() => parseAndCleanExpectedList(draftText).names, [draftText]);

  const locSubmissions = useMemo(
    () => submissions.filter((s) => s.location === selectedLoc),
    [submissions, selectedLoc]
  );

  const matchResult = useMemo(
    () => matchExpectedAndSubmissions(cleanedDraftList, locSubmissions),
    [cleanedDraftList, locSubmissions]
  );

  const filterBySearch = (text) => {
    if (!searchTerm.trim()) return true;
    return text.toLowerCase().includes(searchTerm.trim().toLowerCase());
  };

  const filteredMissing = useMemo(
    () => (matchResult.missing || []).filter((name) => filterBySearch(name)),
    [matchResult.missing, searchTerm]
  );

  const filteredDelivered = useMemo(
    () =>
      (matchResult.sent || []).filter(
        (d) =>
          filterBySearch(d.expectedName) ||
          filterBySearch(d.submission?.download_filename || d.submission?.songTitle || '')
      ),
    [matchResult.sent, searchTerm]
  );

  const filteredUnmatched = useMemo(
    () =>
      (matchResult.unlisted || []).filter(
        (s) =>
          filterBySearch(s.student_name || s.studentName || '') ||
          filterBySearch(s.download_filename || s.songTitle || '')
      ),
    [matchResult.unlisted, searchTerm]
  );

  const totalExpected = cleanedDraftList.length;
  const totalDelivered = (matchResult.sent || []).length;
  const pct = totalExpected > 0 ? Math.round((totalDelivered / totalExpected) * 100) : 0;

  const handleSave = async () => {
    const cleaned = parseAndCleanExpectedList(draftText).names;
    setDraftText(cleaned.join('\n'));
    const nextMap = {
      ...(expectedStudentsMap || {}),
      [selectedLoc]: cleaned,
    };
    const ok = await onSaveExpectedMap(nextMap);
    if (ok) {
      setHasUnsavedChanges(false);
      if (cleaned.length > 0) setEditorExpanded(false);
    }
  };

  const buildChargeMessage = () => {
    const baseUrl = buildLocationShareUrl(selectedLoc);
    const eventTitle = siteSettings?.eventName || 'Formatura';
    const deadline = getEffectiveDeadlineForLocation(siteSettings, selectedLoc);
    const deadlineStr = (deadline && formatDeadlineWhatsApp(deadline)) || 'o prazo combinado';
    const missingCount = matchResult.missing.length;
    const namesBlock = matchResult.missing.map((n, idx) => `${idx + 1}. ${n}`).join('\n');
    return (
      `⏰ *${buildWhatsAppMessageHeader(eventTitle, selectedLoc, 'Músicas Pendentes')}*\n\n` +
      `Olá, formandos!👋☺️\n\n` +
      `Ainda ${missingCount === 1 ? 'falta *1 formando(a)* enviar' : `faltam *${missingCount} formandos* enviarem`} a música que será tocada durante a entrada na cerimônia de colação de grau:\n\n` +
      `${namesBlock}\n\n` +
      `📅 *Prazo para envio:* até *${deadlineStr}*.\n\n` +
      `🎵 *Como enviar:* vocês podem enviar a música *já cortada* ou *completa*, indicando no formulário o minuto exato em que desejam que ela comece a tocar.\n\n` +
      `🔗 *Link para envio:*\n${baseUrl}\n\n` +
      `Pedimos que todos realizem o envio dentro do prazo para que possamos organizar as entradas com antecedência. 🎶☺️`
    );
  };

  const handleCopyCharge = async () => {
    const copied = await copyTextToClipboard(buildChargeMessage());
    showToast(copied ? 'Cobrança copiada para o WhatsApp!' : 'Não foi possível copiar automaticamente.');
  };

  const buildCurrentOrgReport = () =>
    buildOrganizationReportData({
      locations,
      scope: selectedLoc,
      submissions,
      expectedStudentsMap: {
        ...(expectedStudentsMap || {}),
        [selectedLoc]: cleanedDraftList,
      },
      siteSettings,
    });

  const handleQuickOrgPdf = () => {
    try {
      const filename = downloadOrganizationPdf(buildCurrentOrgReport());
      showToast(`PDF "${filename}" baixado!`);
    } catch (err) {
      showToast(err?.message || 'Erro ao gerar PDF da relação.');
    }
  };

  const handleQuickOrgCsv = () => {
    try {
      const filename = downloadOrganizationCsv(buildCurrentOrgReport());
      showToast(`Planilha "${filename}" baixada!`);
    } catch (err) {
      showToast(err?.message || 'Erro ao gerar CSV da relação.');
    }
  };

  const handleQuickOrgWhatsApp = async () => {
    const text = buildOrganizationWhatsAppText(buildCurrentOrgReport());
    const copied = await copyTextToClipboard(text);
    showToast(
      copied
        ? 'Relação de entregues e pendentes copiada para o WhatsApp!'
        : 'Não foi possível copiar automaticamente.'
    );
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="checklistModalTitle">
      <div className="modal-card modal-checklist">
        <div className="modal-header">
          <div className="modal-title-group">
            <Users size={20} className="modal-title-icon" />
            <div>
              <h2 id="checklistModalTitle">Checklist da Turma — Quem Falta Enviar?</h2>
              <p className="modal-subtitle">
                Cole a lista oficial da turma para cruzar automaticamente com os envios recebidos.
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="checklist-loc-tabs">
          {locations.map((loc) => (
            <button
              key={loc}
              type="button"
              className={`checklist-loc-tab ${selectedLoc === loc ? 'active' : ''}`}
              onClick={() => handleSwitchLocation(loc)}
            >
              {loc} ({(expectedStudentsMap?.[loc] || []).length})
            </button>
          ))}
        </div>

        <div className="checklist-grid">
          {/* Coluna Esquerda: Lista Oficial */}
          <div className="checklist-left-col">
            <div className="checklist-editor-header">
              <div className="checklist-editor-title-wrap">
                <h3>Lista Oficial ({selectedLoc})</h3>
                <span className="checklist-count-pill">{cleanedDraftList.length} formandos</span>
                {hasUnsavedChanges && <span className="unsaved-pill">Alterações não salvas</span>}
              </div>

              {cleanedDraftList.length > 0 && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setEditorExpanded((v) => !v)}
                >
                  {editorExpanded ? (
                    <>
                      <ChevronUp size={15} />
                      <span>Recolher</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={15} />
                      <span>Editar lista</span>
                    </>
                  )}
                </button>
              )}
            </div>

            {editorExpanded ? (
              <>
                <textarea
                  className="checklist-textarea"
                  rows={12}
                  placeholder={'Cole aqui os nomes (1 por linha).\nNumerações como "1. ", "- " e duplicados são limpos automaticamente.'}
                  value={draftText}
                  onChange={(e) => handleDraftChange(e.target.value)}
                  onPaste={handlePaste}
                />
                <button
                  type="button"
                  className={`btn btn-primary checklist-save-btn ${hasUnsavedChanges ? 'pulse-save' : ''}`}
                  onClick={handleSave}
                  disabled={isSaving}
                >
                  {isSaving ? (
                    <>
                      <Loader2 size={16} className="spin" />
                      <span>Salvando na planilha...</span>
                    </>
                  ) : (
                    <>
                      <Save size={16} />
                      <span>{hasUnsavedChanges ? 'Salvar Lista na Planilha*' : 'Salvar Lista na Planilha'}</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <div className="checklist-collapsed-box">
                <p>
                  Lista salva com <strong>{cleanedDraftList.length} formandos</strong>. Clique em{' '}
                  <strong>Editar lista</strong> acima se precisar adicionar ou remover nomes.
                </p>
              </div>
            )}
          </div>

          {/* Coluna Direita: Cruzamento */}
          <div className="checklist-right-col">
            <div className="checklist-progress-card">
              <div className="checklist-progress-top">
                <span>
                  Progresso de entrega (<strong>{selectedLoc}</strong>)
                </span>
                <strong>
                  {totalDelivered} de {totalExpected} ({pct}%)
                </strong>
              </div>
              <div className="checklist-progress-track">
                <div className="checklist-progress-fill" style={{ width: `${pct}%` }} />
              </div>

              {(totalExpected > 0 || locSubmissions.length > 0) && (
                <div className="checklist-org-export-row">
                  <span className="checklist-org-export-label">
                    <ClipboardList size={13} />
                    <span>Relação p/ Organização:</span>
                  </span>
                  <div className="checklist-org-export-btns">
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={handleQuickOrgPdf}
                      title={`Baixar PDF de entregues e pendentes (${selectedLoc})`}
                    >
                      <FileDown size={13} />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary btn-xs"
                      onClick={handleQuickOrgCsv}
                      title={`Baixar planilha CSV (${selectedLoc})`}
                    >
                      <FileSpreadsheet size={13} />
                      <span>CSV</span>
                    </button>
                    <button
                      type="button"
                      className="btn-whatsapp-sm"
                      onClick={handleQuickOrgWhatsApp}
                      title={`Copiar relação de entregues e pendentes (${selectedLoc}) para o WhatsApp`}
                    >
                      <Copy size={12} />
                      <span>WhatsApp</span>
                    </button>
                    {onOpenOrgReport && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-xs"
                        onClick={() => onOpenOrgReport('all')}
                        title="Abrir painel completo para visualizar ou gerar consolidado de todos os locais"
                      >
                        <span>Todos os locais</span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="input-with-icon checklist-search-box">
              <Search size={15} className="input-icon" />
              <input
                type="search"
                className="input-control"
                style={{ paddingLeft: '36px' }}
                placeholder="Buscar formando nas listas..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
              />
            </div>

            {/* Faltam Enviar */}
            <div className="checklist-section-card missing">
              <div className="checklist-section-header">
                <span className="checklist-section-title">
                  <Clock3 size={15} />
                  Faltam enviar ({filteredMissing.length})
                </span>
                {matchResult.missing.length > 0 && (
                  <div style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <button type="button" className="btn-whatsapp-sm" onClick={handleCopyCharge}>
                      <Copy size={13} />
                      <span>Copiar</span>
                    </button>
                    <a
                      href={buildWhatsAppShareLink(buildChargeMessage())}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-whatsapp-sm"
                      style={{ textDecoration: 'none' }}
                    >
                      <Send size={13} />
                      <span>Enviar no Whats</span>
                    </a>
                  </div>
                )}
              </div>
              <div className="checklist-scroll-list">
                {filteredMissing.length === 0 ? (
                  <p className="checklist-empty-msg">
                    {totalExpected === 0
                      ? 'Cole a lista oficial ao lado para ver quem falta.'
                      : 'Todos os formandos desta lista já enviaram!'}
                  </p>
                ) : (
                  <ul>
                    {filteredMissing.map((name) => (
                      <li key={name}>{name}</li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Já Enviaram */}
            <div className="checklist-section-card delivered">
              <div className="checklist-section-header">
                <span className="checklist-section-title">
                  <CheckCircle2 size={15} />
                  Já enviaram ({filteredDelivered.length})
                </span>
              </div>
              <div className="checklist-scroll-list">
                {filteredDelivered.length === 0 ? (
                  <p className="checklist-empty-msg">Nenhum envio correspondente encontrado.</p>
                ) : (
                  <ul>
                    {filteredDelivered.map(({ expectedName, submission }) => (
                      <li key={`${expectedName}-${submission.id}`} className="delivered-item">
                        <span className="delivered-name">
                          <Check size={13} />
                          {expectedName}
                        </span>
                        <span className="delivered-song">{submission.download_filename || submission.songTitle}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            {/* Enviaram mas não estão na lista */}
            {filteredUnmatched.length > 0 && (
              <div className="checklist-section-card unmatched">
                <div className="checklist-section-header">
                  <span className="checklist-section-title">
                    <AlertTriangle size={15} />
                    Enviaram mas não estão na lista ({filteredUnmatched.length})
                  </span>
                </div>
                <div className="checklist-scroll-list">
                  <ul>
                    {filteredUnmatched.map((s) => (
                      <li key={s.id} className="delivered-item">
                        <span className="delivered-name">{s.student_name || s.studentName}</span>
                        <span className="delivered-song">{s.download_filename || s.songTitle}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
