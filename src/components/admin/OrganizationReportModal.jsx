import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Copy,
  FileDown,
  FileSpreadsheet,
  MessageCircle,
  RotateCcw,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import {
  buildWhatsAppShareLink,
  copyTextToClipboard,
} from '../../utils/audioUtils.js';
import {
  buildOrganizationReportData,
  buildOrganizationWhatsAppText,
  downloadOrganizationCsv,
} from '../../utils/organizationReport.js';
import { downloadOrganizationPdf } from '../../utils/organizationReportPdf.js';

export default function OrganizationReportModal({
  isOpen,
  onClose,
  locations = [],
  initialScope = 'all',
  siteSettings = {},
  submissions = [],
  expectedStudentsMap = {},
  onOpenChecklist,
  showToast,
}) {
  const [selectedScope, setSelectedScope] = useState(initialScope || 'all');
  const [activeTab, setActiveTab] = useState('preview'); // 'preview' | 'whatsapp'
  const [statusFilter, setStatusFilter] = useState('all'); // 'all' | 'entregue' | 'pendente' | 'fora_da_lista'
  const [waMode, setWaMode] = useState('all'); // 'all' | 'delivered' | 'pending'
  const [searchTerm, setSearchTerm] = useState('');
  const [customWaTexts, setCustomWaTexts] = useState({});
  const [copiedWa, setCopiedWa] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setSelectedScope(initialScope || 'all');
    setActiveTab('preview');
    setStatusFilter('all');
    setWaMode('all');
    setSearchTerm('');
    setCopiedWa(false);
  }, [isOpen, initialScope]);

  // Calcula contadores rápidos por local para exibir nos botões de escopo
  const locationBadges = useMemo(() => {
    const allReport = buildOrganizationReportData({
      locations,
      scope: 'all',
      submissions,
      expectedStudentsMap,
      siteSettings,
    });
    const map = {};
    allReport.groups.forEach((g) => {
      map[g.location] = g.counts;
    });
    return { map, totals: allReport.totals, allLocations: allReport.groups.map((g) => g.location) };
  }, [locations, submissions, expectedStudentsMap, siteSettings]);

  const reportData = useMemo(
    () =>
      buildOrganizationReportData({
        locations: locationBadges.allLocations.length > 0 ? locationBadges.allLocations : locations,
        scope: selectedScope,
        submissions,
        expectedStudentsMap,
        siteSettings,
      }),
    [locationBadges.allLocations, locations, selectedScope, submissions, expectedStudentsMap, siteSettings]
  );

  const defaultWhatsAppText = useMemo(
    () => buildOrganizationWhatsAppText(reportData, { mode: waMode }),
    [reportData, waMode]
  );

  const waKey = `${selectedScope}::${waMode}`;

  const whatsAppText =
    customWaTexts[waKey] !== undefined ? customWaTexts[waKey] : defaultWhatsAppText;

  const hasCustomWa = customWaTexts[waKey] !== undefined;

  const missingChecklistLocations = useMemo(
    () => reportData.groups.filter((g) => !g.hasChecklist).map((g) => g.location),
    [reportData.groups]
  );

  const normalizedQuery = searchTerm.trim().toLowerCase();

  const filteredGroups = useMemo(() => {
    const matchesSearch = (item) => {
      if (!normalizedQuery) return true;
      return (
        String(item.name || '').toLowerCase().includes(normalizedQuery) ||
        String(item.songName || '').toLowerCase().includes(normalizedQuery) ||
        String(item.songFile || '').toLowerCase().includes(normalizedQuery) ||
        String(item.protocol || '').toLowerCase().includes(normalizedQuery) ||
        String(item.location || '').toLowerCase().includes(normalizedQuery)
      );
    };

    return reportData.groups.map((group) => {
      const delivered =
        statusFilter === 'all' || statusFilter === 'entregue'
          ? group.delivered.filter(matchesSearch)
          : [];
      const pending =
        statusFilter === 'all' || statusFilter === 'pendente'
          ? group.pending.filter(matchesSearch)
          : [];
      const unlisted =
        statusFilter === 'all' || statusFilter === 'fora_da_lista'
          ? group.unlisted.filter(matchesSearch)
          : [];

      return {
        ...group,
        filteredDelivered: delivered,
        filteredPending: pending,
        filteredUnlisted: unlisted,
        totalVisible: delivered.length + pending.length + unlisted.length,
      };
    });
  }, [reportData.groups, statusFilter, normalizedQuery]);

  const handleDownloadPdf = () => {
    try {
      const filename = downloadOrganizationPdf(reportData);
      showToast(`PDF "${filename}" baixado!`);
    } catch (err) {
      showToast(err?.message || 'Não foi possível gerar o PDF da relação.');
    }
  };

  const handleDownloadCsv = () => {
    try {
      const filename = downloadOrganizationCsv(reportData);
      showToast(`Planilha "${filename}" baixada!`);
    } catch (err) {
      showToast(err?.message || 'Não foi possível gerar a planilha CSV.');
    }
  };

  const handleCopyWhatsApp = async () => {
    const ok = await copyTextToClipboard(whatsAppText);
    if (ok) {
      setCopiedWa(true);
      setTimeout(() => setCopiedWa(false), 2400);
      showToast('Relação copiada! Agora é só colar no WhatsApp da organização.');
    } else {
      showToast('Não foi possível copiar automaticamente.');
    }
  };

  if (!isOpen) return null;

  const { totals } = reportData;
  const deliveredDisplayCount = totals.expected > 0 ? totals.delivered : totals.totalReceived;
  const hasAnyRecord = totals.expected > 0 || totals.totalReceived > 0;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="orgReportModalTitle"
    >
      <div className="modal-card modal-org-report">
        <div className="modal-header">
          <div className="modal-title-group">
            <ClipboardList size={20} className="modal-title-icon" />
            <div>
              <h2 id="orgReportModalTitle">Relação para a Organização</h2>
              <p className="modal-subtitle">
                Exporte a relação detalhada de músicas entregues, formandos pendentes e envios fora
                da lista oficial em PDF, CSV ou WhatsApp.
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        {/* Seletor de escopo: Todos os locais ou local individual */}
        <div className="checklist-loc-tabs" role="tablist" aria-label="Escolher abrangência do relatório">
          <button
            type="button"
            role="tab"
            aria-selected={selectedScope === 'all'}
            className={`checklist-loc-tab ${selectedScope === 'all' ? 'active' : ''}`}
            onClick={() => setSelectedScope('all')}
          >
            Todos os locais (
            {locationBadges.totals.expected > 0
              ? `${locationBadges.totals.delivered}/${locationBadges.totals.expected}`
              : locationBadges.totals.totalReceived}
            )
          </button>
          {locationBadges.allLocations.map((loc) => {
            const c = locationBadges.map[loc];
            const label =
              c && c.expected > 0 ? `${c.delivered}/${c.expected}` : `${c?.totalReceived || 0}`;
            return (
              <button
                key={loc}
                type="button"
                role="tab"
                aria-selected={selectedScope === loc}
                className={`checklist-loc-tab ${selectedScope === loc ? 'active' : ''}`}
                onClick={() => setSelectedScope(loc)}
              >
                {loc} ({label})
              </button>
            );
          })}
        </div>

        {/* Cartões de resumo + barra de progresso */}
        <div className="org-report-kpis">
          <div className="org-kpi-card">
            <span className="org-kpi-label">Lista Oficial</span>
            <strong className="org-kpi-value">
              {totals.expected > 0 ? totals.expected : '—'}
            </strong>
            <span className="org-kpi-sub">
              {totals.expected > 0 ? 'formandos cadastrados' : 'sem checklist salvo'}
            </span>
          </div>
          <div className="org-kpi-card delivered">
            <span className="org-kpi-label">Entregues</span>
            <strong className="org-kpi-value">{deliveredDisplayCount}</strong>
            <span className="org-kpi-sub">
              {totals.expected > 0
                ? `${totals.pct}% concluído • ${totals.reviewed} conf.`
                : `${totals.reviewed} conferidas`}
            </span>
          </div>
          <div className="org-kpi-card pending">
            <span className="org-kpi-label">Pendentes</span>
            <strong className="org-kpi-value">
              {totals.expected > 0 ? totals.pending : '—'}
            </strong>
            <span className="org-kpi-sub">
              {totals.expected > 0 ? 'faltam enviar música' : 'cadastre a lista oficial'}
            </span>
          </div>
          <div className="org-kpi-card unlisted">
            <span className="org-kpi-label">Fora da Lista</span>
            <strong className="org-kpi-value">{totals.unlisted}</strong>
            <span className="org-kpi-sub">
              {totals.unlisted > 0 ? 'envios para conferir' : 'nenhum envio extra'}
            </span>
          </div>
        </div>

        {totals.expected > 0 && (
          <div className="checklist-progress-card org-report-progress">
            <div className="checklist-progress-top">
              <span>
                Progresso geral (<strong>{reportData.scopeTitle}</strong>)
              </span>
              <strong>
                {totals.delivered} de {totals.expected} ({totals.pct}%)
              </strong>
            </div>
            <div className="checklist-progress-track">
              <div className="checklist-progress-fill" style={{ width: `${totals.pct}%` }} />
            </div>
          </div>
        )}

        {missingChecklistLocations.length > 0 && (
          <div className="org-report-notice">
            <AlertTriangle size={16} />
            <div className="org-report-notice-text">
              <strong>Checklist oficial pendente</strong> para:{' '}
              <span>{missingChecklistLocations.join(', ')}</span>. Para identificar quem ainda falta
              enviar nesses locais, cole a lista oficial da turma.
            </div>
            {onOpenChecklist && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onOpenChecklist(missingChecklistLocations[0])}
              >
                <Users size={14} />
                <span>Abrir Checklist</span>
              </button>
            )}
          </div>
        )}

        {/* Barra de exportação 1-clique */}
        <div className="org-export-bar">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleDownloadPdf}
            disabled={!hasAnyRecord}
            title="Baixar relatório detalhado em PDF A4 pronto para encaminhar à organização"
          >
            <FileDown size={15} />
            <span>Baixar PDF (A4)</span>
          </button>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleDownloadCsv}
            disabled={!hasAnyRecord}
            title="Baixar planilha CSV compatível com Excel e Google Planilhas"
          >
            <FileSpreadsheet size={15} />
            <span>Baixar CSV (Excel)</span>
          </button>

          <button
            type="button"
            className="btn-whatsapp-sm org-wa-btn"
            onClick={handleCopyWhatsApp}
            disabled={!hasAnyRecord}
            title="Copiar relação formatada para colar no WhatsApp da organização"
          >
            {copiedWa ? <Check size={14} /> : <Copy size={14} />}
            <span>{copiedWa ? 'Relação copiada!' : 'Copiar p/ WhatsApp'}</span>
          </button>

          <a
            href={buildWhatsAppShareLink(whatsAppText)}
            target="_blank"
            rel="noopener noreferrer"
            className={`btn-whatsapp-sm org-wa-btn ${!hasAnyRecord ? 'disabled-link' : ''}`}
            aria-disabled={!hasAnyRecord}
            onClick={(e) => {
              if (!hasAnyRecord) e.preventDefault();
            }}
            style={{ textDecoration: 'none' }}
          >
            <Send size={14} />
            <span>Abrir no WhatsApp</span>
          </a>
        </div>

        {/* Abas de visualização: Lista Detalhada vs Texto WhatsApp */}
        <div className="org-view-tabs">
          <button
            type="button"
            className={`org-view-tab ${activeTab === 'preview' ? 'active' : ''}`}
            onClick={() => setActiveTab('preview')}
          >
            <ClipboardList size={14} />
            <span>Visão Detalhada</span>
          </button>
          <button
            type="button"
            className={`org-view-tab ${activeTab === 'whatsapp' ? 'active' : ''}`}
            onClick={() => setActiveTab('whatsapp')}
          >
            <MessageCircle size={14} />
            <span>Prévia / Editar Texto WhatsApp</span>
          </button>
        </div>

        {activeTab === 'preview' ? (
          <div className="org-preview-panel">
            <div className="org-preview-controls">
              <div className="input-with-icon org-preview-search">
                <Search size={15} className="input-icon" />
                <input
                  type="search"
                  className="input-control"
                  style={{ paddingLeft: '36px' }}
                  placeholder="Filtrar formando, música ou protocolo..."
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                />
              </div>

              <div className="org-status-pills">
                <button
                  type="button"
                  className={`org-status-pill ${statusFilter === 'all' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('all')}
                >
                  Todos ({totals.delivered + totals.pending + totals.unlisted})
                </button>
                <button
                  type="button"
                  className={`org-status-pill delivered ${statusFilter === 'entregue' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('entregue')}
                >
                  Entregues ({totals.delivered})
                </button>
                <button
                  type="button"
                  className={`org-status-pill pending ${statusFilter === 'pendente' ? 'active' : ''}`}
                  onClick={() => setStatusFilter('pendente')}
                >
                  Pendentes ({totals.pending})
                </button>
                {totals.unlisted > 0 && (
                  <button
                    type="button"
                    className={`org-status-pill unlisted ${statusFilter === 'fora_da_lista' ? 'active' : ''}`}
                    onClick={() => setStatusFilter('fora_da_lista')}
                  >
                    Fora da lista ({totals.unlisted})
                  </button>
                )}
              </div>
            </div>

            <div className="org-groups-scroll">
              {filteredGroups.every((g) => g.totalVisible === 0) ? (
                <p className="checklist-empty-msg">
                  Nenhum registro encontrado com os filtros atuais.
                </p>
              ) : (
                filteredGroups.map((group) => {
                  if (group.totalVisible === 0) return null;
                  return (
                    <div key={group.location} className="org-location-block">
                      {reportData.groups.length > 1 && (
                        <div className="org-location-banner">
                          <strong>{group.location}</strong>
                          <span>
                            {group.hasChecklist
                              ? `${group.counts.delivered}/${group.counts.expected} entregues (${group.counts.pct}%) • ${group.counts.pending} pendente(s)`
                              : `${group.counts.totalReceived} música(s) recebida(s)`}
                          </span>
                        </div>
                      )}

                      {group.filteredDelivered.length > 0 && (
                        <div className="org-subsection">
                          <div className="org-subsection-head delivered">
                            <CheckCircle2 size={14} />
                            <span>Músicas Entregues ({group.filteredDelivered.length})</span>
                          </div>
                          <ul className="org-rows-list">
                            {group.filteredDelivered.map((item, idx) => (
                              <li key={item.id} className="org-row-item">
                                <div className="org-row-main">
                                  <span className="org-row-idx">{idx + 1}.</span>
                                  <span className="org-row-name">{item.name}</span>
                                  <span
                                    className={`org-badge ${item.reviewed ? 'reviewed' : 'delivered'}`}
                                  >
                                    {item.reviewed ? '✓ Conferida' : 'Entregue'}
                                  </span>
                                </div>
                                <div className="org-row-meta">
                                  <span className="org-row-song">{item.songName}</span>
                                  <span
                                    className={`org-start-chip ${item.hasCustomStart ? 'custom' : ''}`}
                                  >
                                    {item.hasCustomStart ? `▶ ${item.startTime}` : '00:00'}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {group.filteredPending.length > 0 && (
                        <div className="org-subsection">
                          <div className="org-subsection-head pending">
                            <Clock3 size={14} />
                            <span>Formandos Pendentes ({group.filteredPending.length})</span>
                          </div>
                          <ul className="org-rows-list">
                            {group.filteredPending.map((item, idx) => (
                              <li key={item.id} className="org-row-item pending">
                                <div className="org-row-main">
                                  <span className="org-row-idx">{idx + 1}.</span>
                                  <span className="org-row-name">{item.name}</span>
                                  <span className="org-badge pending">Pendente</span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {group.filteredUnlisted.length > 0 && (
                        <div className="org-subsection">
                          <div className="org-subsection-head unlisted">
                            <AlertTriangle size={14} />
                            <span>
                              {group.hasChecklist
                                ? `Enviaram Fora da Lista Oficial (${group.filteredUnlisted.length})`
                                : `Músicas Recebidas — sem checklist (${group.filteredUnlisted.length})`}
                            </span>
                          </div>
                          <ul className="org-rows-list">
                            {group.filteredUnlisted.map((item, idx) => (
                              <li key={item.id} className="org-row-item">
                                <div className="org-row-main">
                                  <span className="org-row-idx">{idx + 1}.</span>
                                  <span className="org-row-name">{item.name}</span>
                                  <span
                                    className={`org-badge ${group.hasChecklist ? 'unlisted' : 'delivered'}`}
                                  >
                                    {group.hasChecklist ? 'Fora da lista' : 'Recebida'}
                                  </span>
                                </div>
                                <div className="org-row-meta">
                                  <span className="org-row-song">{item.songName}</span>
                                  <span
                                    className={`org-start-chip ${item.hasCustomStart ? 'custom' : ''}`}
                                  >
                                    {item.hasCustomStart ? `▶ ${item.startTime}` : '00:00'}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : (
          <div className="org-wa-editor-panel">
            <div className="org-wa-editor-head">
              <div className="org-status-pills" role="group" aria-label="Conteúdo do texto WhatsApp">
                <button
                  type="button"
                  className={`org-status-pill ${waMode === 'all' ? 'active' : ''}`}
                  onClick={() => setWaMode('all')}
                >
                  Entregues e Pendentes
                </button>
                <button
                  type="button"
                  className={`org-status-pill delivered ${waMode === 'delivered' ? 'active' : ''}`}
                  onClick={() => setWaMode('delivered')}
                >
                  Só Entregues ({deliveredDisplayCount})
                </button>
                {totals.expected > 0 && (
                  <button
                    type="button"
                    className={`org-status-pill pending ${waMode === 'pending' ? 'active' : ''}`}
                    onClick={() => setWaMode('pending')}
                  >
                    Só Pendentes ({totals.pending})
                  </button>
                )}
              </div>
              {hasCustomWa && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() =>
                    setCustomWaTexts((prev) => {
                      const next = { ...prev };
                      delete next[waKey];
                      return next;
                    })
                  }
                >
                  <RotateCcw size={13} />
                  <span>Restaurar padrão</span>
                </button>
              )}
            </div>
            <textarea
              className="checklist-textarea org-wa-textarea"
              rows={15}
              value={whatsAppText}
              onChange={(e) =>
                setCustomWaTexts((prev) => ({ ...prev, [waKey]: e.target.value }))
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
