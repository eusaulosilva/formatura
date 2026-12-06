import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Circle,
  Clock3,
  Download,
  Edit3,
  Loader2,
  MapPin,
  MessageCircle,
  Pause,
  Play,
  Scissors,
  Trash2,
} from 'lucide-react';
import {
  buildProtocolCode,
  buildWhatsAppLink,
  formatDateBR,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
} from '../../utils/audioUtils.js';

export default function SubmissionsTable({
  items,
  playingId,
  audioLoadingId,
  togglingReviewId,
  deletingId,
  duplicateIds,
  onTogglePlay,
  onOpenTrimmer,
  onDownloadSingle,
  onToggleReviewed,
  onOpenEdit,
  onDelete,
}) {
  if (!items.length) {
    return (
      <div className="card admin-empty-card">
        <p>Nenhuma música encontrada com os filtros atuais.</p>
      </div>
    );
  }

  return (
    <section className="card admin-table-card">
      <div className="admin-table-scroll">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Status</th>
              <th>Formando</th>
              <th>Local</th>
              <th>Música &amp; Trecho</th>
              <th>WhatsApp</th>
              <th>Enviado em</th>
              <th className="col-actions">Ações</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const isPlaying = playingId === item.id;
              const isLoadingAudio = audioLoadingId === item.id;
              const isDuplicate = duplicateIds.has(item.id);
              const studentName = item.student_name || item.studentName || '';
              const songDisplay =
                item.download_filename || item.original_filename || item.songTitle || 'Áudio enviado';
              const protocol = item.protocol || buildProtocolCode(item.id);
              const startDisp = normalizeStartTimeDisplay(item.start_time || item.startTime);
              const durDisp = normalizeDurationDisplay(item.duration_formatted || item.durationFormatted);
              const createdAt = item.created_at || item.submittedAt || item.createdAt;

              return (
                <tr key={item.id} className={item.reviewed ? 'row-reviewed' : ''}>
                  <td>
                    <button
                      type="button"
                      className={`review-pill-btn ${item.reviewed ? 'reviewed' : 'pending'}`}
                      onClick={() => onToggleReviewed(item)}
                      disabled={togglingReviewId === item.id}
                      title={item.reviewed ? 'Marcar como pendente' : 'Marcar como conferido'}
                    >
                      {togglingReviewId === item.id ? (
                        <Loader2 size={13} className="spin" />
                      ) : item.reviewed ? (
                        <CheckCircle2 size={13} />
                      ) : (
                        <Circle size={13} />
                      )}
                      <span>{item.reviewed ? 'Conferido' : 'Pendente'}</span>
                    </button>
                  </td>

                  <td>
                    <div className="table-student-name">{studentName}</div>
                    <div className="table-sub-meta">
                      {protocol && <span className="protocol-mini">{protocol}</span>}
                      {isDuplicate && (
                        <span
                          className="duplicate-mini-badge"
                          title="Outro formando no mesmo local enviou uma música com título parecido"
                        >
                          <AlertTriangle size={11} />
                          Música repetida
                        </span>
                      )}
                    </div>
                  </td>

                  <td>
                    <span className="location-pill">
                      <MapPin size={12} />
                      {item.location}
                    </span>
                  </td>

                  <td>
                    <div className="table-song-title">{songDisplay}</div>
                    <div className="table-sub-meta">
                      {durDisp && <span>{durDisp} •</span>}
                      <span className={`start-badge ${startDisp && startDisp !== '00:00' ? 'custom' : ''}`}>
                        <Clock3 size={11} />
                        {!startDisp || startDisp === '00:00' ? 'Do início' : `Aos ${startDisp}`}
                      </span>
                    </div>
                  </td>

                  <td>
                    <a
                      href={buildWhatsAppLink(
                        item.phone,
                        `Olá ${studentName.split(' ')[0] || ''}! Sobre sua música de formatura: `
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="whatsapp-table-link"
                      title="Abrir conversa no WhatsApp"
                    >
                      <MessageCircle size={13} />
                      <span>{item.phone}</span>
                    </a>
                  </td>

                  <td className="table-date-cell">{formatDateBR(createdAt)}</td>

                  <td className="col-actions">
                    <div className="table-actions">
                      <button
                        type="button"
                        className={`icon-action-btn ${isPlaying ? 'active' : ''}`}
                        onClick={() => onTogglePlay(item)}
                        title={isPlaying ? 'Pausar' : 'Ouvir música'}
                        disabled={isLoadingAudio}
                      >
                        {isLoadingAudio ? (
                          <Loader2 size={15} className="spin" />
                        ) : isPlaying ? (
                          <Pause size={15} />
                        ) : (
                          <Play size={15} />
                        )}
                      </button>

                      <button
                        type="button"
                        className="icon-action-btn"
                        onClick={() => onOpenTrimmer(item)}
                        title="Cortar / ajustar áudio"
                      >
                        <Scissors size={15} />
                      </button>

                      <button
                        type="button"
                        className="icon-action-btn"
                        onClick={() => onDownloadSingle(item)}
                        title="Baixar áudio"
                      >
                        <Download size={15} />
                      </button>

                      <button
                        type="button"
                        className="icon-action-btn"
                        onClick={() => onOpenEdit(item)}
                        title="Editar nome ou local"
                      >
                        <Edit3 size={15} />
                      </button>

                      <button
                        type="button"
                        className="icon-action-btn danger"
                        onClick={() => onDelete(item)}
                        disabled={deletingId === item.id}
                        title="Excluir envio"
                      >
                        {deletingId === item.id ? (
                          <Loader2 size={15} className="spin" />
                        ) : (
                          <Trash2 size={15} />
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
