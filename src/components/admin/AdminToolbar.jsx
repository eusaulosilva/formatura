import React from 'react';
import {
  ClipboardList,
  FileDown,
  FileSpreadsheet,
  FolderDown,
  Loader2,
  MessageCircle,
  Printer,
  Search,
  Trash2,
  Users,
} from 'lucide-react';

export default function AdminToolbar({
  searchQuery,
  onSearchChange,
  locationFilter,
  onLocationFilterChange,
  availableLocations,
  reviewFilter,
  onReviewFilterChange,
  sortBy,
  onSortChange,
  autoTrimInZip,
  onToggleAutoTrim,
  numberZipByOrder,
  onToggleNumberZip,
  onPrintList,
  onDownloadPdf,
  onExportCsv,
  onDownloadZip,
  zipProgress,
  downloadingZip,
  totalFiltered,
  totalAll,
  onOpenTemplates,
  onOpenChecklist,
  onOpenOrgReport,
  onOpenClearAll,
}) {
  return (
    <section className="card admin-toolbar-card">
      <div className="admin-filters-row">
        <div className="input-with-icon admin-search-wrap">
          <Search size={16} className="input-icon" />
          <input
            type="search"
            className="input-control"
            style={{ paddingLeft: '36px' }}
            placeholder="Buscar formando, música, artista, protocolo ou telefone..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            aria-label="Buscar envios"
          />
        </div>

        <select
          className="input-control admin-filter-select"
          value={locationFilter}
          onChange={(e) => onLocationFilterChange(e.target.value)}
          aria-label="Filtrar por local"
        >
          <option value="all">Todos os locais</option>
          {availableLocations.map((loc) => (
            <option key={loc} value={loc}>
              {loc}
            </option>
          ))}
        </select>

        <select
          className="input-control admin-filter-select"
          value={reviewFilter}
          onChange={(e) => onReviewFilterChange(e.target.value)}
          aria-label="Filtrar por conferência"
        >
          <option value="all">Todos os status</option>
          <option value="pending">Pendentes de conferência</option>
          <option value="reviewed">Já conferidos</option>
          <option value="duplicates">Apenas músicas repetidas</option>
        </select>

        <select
          className="input-control admin-filter-select"
          value={sortBy}
          onChange={(e) => onSortChange(e.target.value)}
          aria-label="Ordenar envios"
        >
          <option value="newest">Mais recentes</option>
          <option value="name">Nome (A–Z)</option>
          <option value="ceremony">Ordem da cerimônia</option>
        </select>
      </div>

      <div className="admin-actions-row">
        <div className="admin-quick-tools">
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenChecklist}>
            <Users size={15} />
            <span>Checklist da Turma</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onOpenOrgReport}
            title="Gerar relação detalhada de músicas entregues e pendentes (PDF, CSV e WhatsApp) para a organização"
          >
            <ClipboardList size={15} />
            <span>Relação p/ Organização</span>
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenTemplates}>
            <MessageCircle size={15} />
            <span>Mensagens WhatsApp</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onPrintList}
            disabled={totalFiltered === 0}
            title="Abrir pré-visualização A4 para baixar em PDF ou imprimir"
          >
            <Printer size={15} />
            <span>Imprimir</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onDownloadPdf}
            disabled={totalFiltered === 0}
            title="Baixar roteiro / lista diretamente em PDF (sem janela de impressão)"
          >
            <FileDown size={15} />
            <span>PDF</span>
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onExportCsv}
            disabled={totalFiltered === 0}
          >
            <FileSpreadsheet size={15} />
            <span>CSV</span>
          </button>
          <button
            type="button"
            className="btn btn-danger btn-sm"
            onClick={onOpenClearAll}
            disabled={totalAll === 0}
            title="Move todos os arquivos para a Lixeira do Google Drive e limpa a planilha"
          >
            <Trash2 size={15} />
            <span>Limpar tudo</span>
          </button>
        </div>

        <div className="admin-zip-group">
          <label className="zip-option-check" title="Corta automaticamente no minuto inicial ao gerar o ZIP">
            <input type="checkbox" checked={autoTrimInZip} onChange={(e) => onToggleAutoTrim(e.target.checked)} />
            <span>Cortar no minuto inicial</span>
          </label>
          <label className="zip-option-check" title="Numera os arquivos (01_, 02_...) conforme a ordenação atual">
            <input
              type="checkbox"
              checked={numberZipByOrder}
              onChange={(e) => onToggleNumberZip(e.target.checked)}
            />
            <span>Numerar sequência</span>
          </label>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={onDownloadZip}
            disabled={downloadingZip || totalFiltered === 0}
          >
            {downloadingZip ? (
              <>
                <Loader2 size={15} className="spin" />
                <span>{zipProgress || 'Gerando ZIP...'}</span>
              </>
            ) : (
              <>
                <FolderDown size={15} />
                <span>Baixar ZIP ({totalFiltered})</span>
              </>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
