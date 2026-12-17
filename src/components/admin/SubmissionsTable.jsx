import React from 'react';
import {
  AlertTriangle,
  Check,
  Clock3,
  Download,
  Edit3,
  Folder,
  Link2,
  Loader2,
  MessageCircle,
  Pause,
  Play,
  Scissors,
  Trash2,
} from 'lucide-react';
import {
  buildProtocolCode,
  buildWhatsAppLink,
  buildWhatsAppMessageHeader,
  formatDatePartsBR,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
} from '../../utils/audioUtils.js';
import { formatLinkedNamesShort, getLinkedSubmissions } from '../../utils/manualDuplicates.js';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'FM';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function SubmissionsTable({
  items,
  allSubmissions,
  eventName = 'Formatura',
  playingId,
  audioLoadingId,
  togglingReviewId,
  deletingId,
  duplicateIds,
  duplicateStudentIds,
  manualDuplicateLinks = {},
  onTogglePlay,
  onOpenTrimmer,
  onDownloadSingle,
  onToggleReviewed,
  onOpenManualDuplicate,
  onOpenEdit,
  onDelete,
}) {
  if (!items.length) {
    return (
      <div className="card empty-state">
        <h3>Nenhuma música encontrada</h3>
        <p>Ajuste os filtros ou aguarde os formandos enviarem as músicas.</p>
      </div>
    );
  }

  return (
    <section className="card table-card">
      <div className="table-scroll">
        <table className="submissions-table">
          <thead>
            <tr>
              <th>Formando</th>
              <th>Pasta / Local</th>
              <th>WhatsApp</th>
              <th>Arquivo / Início</th>
              <th>Enviado em</th>
              <th style={{ textAlign: 'right' }}>Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const isPlaying = playingId === item.id;
              const isLoadingAudio = audioLoadingId === item.id;
              const isDuplicate = duplicateIds.has(item.id);
              const isDuplicateStudent = Boolean(duplicateStudentIds?.has(item.id));
              const linkedManual = getLinkedSubmissions(
                manualDuplicateLinks,
                item.id,
                allSubmissions || items
              );
              const linkedManualTooltip = linkedManual
                .map((s) => s.student_name || s.studentName || 'Formando(a)')
                .join(', ');
              const studentName = item.student_name || item.studentName || '';
              const firstName = studentName.split(' ')[0] || 'formando(a)';
              const songDisplay =
                item.download_filename || item.original_filename || item.songTitle || 'Áudio enviado';
              const protocol = item.protocol || buildProtocolCode(item.id);
              const startDisp = normalizeStartTimeDisplay(item.start_time || item.startTime);
              const durDisp = normalizeDurationDisplay(item.duration_formatted || item.durationFormatted);
              const dateParts = formatDatePartsBR(item.created_at || item.submittedAt || item.createdAt);
              const quickWhatsAppMsg =
                `🎓 *${buildWhatsAppMessageHeader(eventName, item.location, 'Música de Entrada')}*\n\n` +
                `Olá, ${firstName}!👋☺️\n\n` +
                `Aqui é da organização da cerimônia de colação de grau (protocolo *${protocol}*). Estamos entrando em contato sobre a sua música de entrada:`;

              return (
                <tr key={item.id} className={isPlaying ? 'row-playing' : ''}>
                  <td>
                    <div className="student-cell">
                      <div className="student-avatar" aria-hidden="true">
                        {getInitials(studentName)}
                      </div>
                      <div className="student-info">
                        <div className="student-name-cell">{studentName}</div>
                        <div className="meta-sub">
                          <span className="meta-ellipsis">{protocol}</span>
                          {item.reviewed && <span className="verified-inline">• Conferida</span>}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td>
                    <span className="folder-badge">
                      <Folder size={12} />
                      <span>{item.location}</span>
                    </span>
                  </td>

                  <td>
                    <a
                      href={buildWhatsAppLink(item.phone, quickWhatsAppMsg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="phone-link"
                      title="Abrir conversa no WhatsApp"
                    >
                      <MessageCircle size={13} />
                      <span>{item.phone}</span>
                    </a>
                  </td>

                  <td>
                    <div className="file-cell">
                      <div className="file-badge-row">
                        <span className="file-badge" title={songDisplay}>
                          {songDisplay}
                        </span>
                        {linkedManual.length > 0 && (
                          <button
                            type="button"
                            className="duplicate-mini-badge duplicate-mini-badge-btn"
                            onClick={() => onOpenManualDuplicate?.(item)}
                            title={`Marcada pelo DJ como repetida com: ${linkedManualTooltip} (clique para editar)`}
                          >
                            <Link2 size={11} />
                            <span>Repetida com {formatLinkedNamesShort(linkedManual)}</span>
                          </button>
                        )}
                        {isDuplicateStudent && (
                          <span
                            className="duplicate-mini-badge"
                            title="Este formando enviou mais de uma música neste local"
                          >
                            <AlertTriangle size={11} />
                            Envio duplicado
                          </span>
                        )}
                        {isDuplicate && !isDuplicateStudent && linkedManual.length === 0 && (
                          <span
                            className="duplicate-mini-badge"
                            title="Outro formando no mesmo local enviou esta mesma música"
                          >
                            <AlertTriangle size={11} />
                            Música repetida
                          </span>
                        )}
                      </div>
                      <div className="file-meta-line">
                        <span className="start-time-badge">
                          <Clock3 size={11} />
                          <span>{!startDisp || startDisp === '00:00' ? 'Início 00:00' : `Aos ${startDisp}`}</span>
                        </span>
                        {durDisp && <span className="meta-duration">{durDisp}</span>}
                      </div>
                    </div>
                  </td>

                  <td>
                    <div className="date-cell">
                      <div className="date-main">{dateParts.date}</div>
                      <div className="date-time">{dateParts.time}</div>
                    </div>
                  </td>

                  <td>
                    <div className="row-actions">
                      <button
                        type="button"
                        className={`btn btn-sm ${isPlaying ? 'btn-playing' : 'btn-secondary'}`}
                        onClick={() => onTogglePlay(item)}
                        disabled={isLoadingAudio}
                        title={isPlaying ? 'Pausar música' : 'Ouvir música'}
                      >
                        {isLoadingAudio ? (
                          <Loader2 size={13} className="spin" />
                        ) : isPlaying ? (
                          <Pause size={13} />
                        ) : (
                          <Play size={13} />
                        )}
                        <span>{isPlaying ? 'Pausar' : 'Ouvir'}</span>
                      </button>

                      <button
                        type="button"
                        className={`btn btn-sm ${item.reviewed ? 'btn-reviewed' : 'btn-secondary'}`}
                        title={
                          item.reviewed
                            ? 'Música conferida (clique para desmarcar)'
                            : 'Marcar como conferida'
                        }
                        onClick={() => onToggleReviewed(item)}
                        disabled={togglingReviewId === item.id}
                      >
                        {togglingReviewId === item.id ? (
                          <Loader2 size={13} className="spin" />
                        ) : (
                          <Check size={13} />
                        )}
                        <span>{item.reviewed ? 'Conferida' : 'Conferir'}</span>
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-trim-highlight"
                        onClick={() => onOpenTrimmer(item)}
                        title="Cortar / ajustar áudio"
                      >
                        <Scissors size={13} />
                        <span>Cortar</span>
                      </button>

                      <button
                        type="button"
                        className={`btn btn-sm btn-icon ${linkedManual.length > 0 ? 'btn-dup-active' : 'btn-secondary'}`}
                        onClick={() => onOpenManualDuplicate?.(item)}
                        title={
                          linkedManual.length > 0
                            ? `Repetida com ${linkedManualTooltip} (clique para editar)`
                            : 'Marcar como música repetida (controle do DJ)'
                        }
                        aria-label="Marcar como música repetida"
                      >
                        <Link2 size={14} />
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-icon"
                        onClick={() => onDownloadSingle(item)}
                        title="Baixar áudio"
                        aria-label="Baixar áudio"
                      >
                        <Download size={14} />
                      </button>

                      <button
                        type="button"
                        className="btn btn-secondary btn-sm btn-icon"
                        onClick={() => onOpenEdit(item)}
                        title="Editar nome ou pasta"
                        aria-label="Editar nome ou pasta"
                      >
                        <Edit3 size={14} />
                      </button>

                      <button
                        type="button"
                        className="btn btn-danger btn-sm btn-icon"
                        onClick={() => onDelete(item)}
                        disabled={deletingId === item.id}
                        title="Excluir envio"
                        aria-label="Excluir envio"
                      >
                        {deletingId === item.id ? (
                          <Loader2 size={14} className="spin" />
                        ) : (
                          <Trash2 size={14} />
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
