import React, { useState } from 'react';
import { Check, CheckCircle2, Copy, MessageCircle } from 'lucide-react';
import {
  buildProtocolCode,
  buildWhatsAppLink,
  buildWhatsAppMessageHeader,
  copyTextToClipboard,
  formatDateBR,
  formatDeadlineWhatsApp,
  normalizeStartTimeDisplay
} from '../../utils/audioUtils.js';

export default function SubmissionReceipt({
  submittedRecord,
  lastSubmittedPhone,
  eventName,
  onSendAnother
}) {
  const [copiedReceipt, setCopiedReceipt] = useState(false);

  const protocol = buildProtocolCode(submittedRecord.id);
  const startDisplay = normalizeStartTimeDisplay(submittedRecord.start_time) || 'Do início';
  const formLink = `${window.location.origin}${window.location.pathname}`;
  const sentAt =
    formatDeadlineWhatsApp(submittedRecord.created_at) ||
    formatDateBR(submittedRecord.created_at);
  const receiptText = [
    `🎓 *${buildWhatsAppMessageHeader(eventName, submittedRecord.location, 'Comprovante de Envio')}*`,
    '',
    `✅ Sua música para a cerimônia de colação de grau foi recebida com sucesso!`,
    '',
    `🔍 *Protocolo:* ${protocol}`,
    `👤 *Formando(a):* ${submittedRecord.student_name}`,
    `📍 *Local / Turma:* ${submittedRecord.location}`,
    `🎵 *Arquivo:* ${submittedRecord.download_filename}`,
    `⏱️ *Duração:* ${submittedRecord.duration_formatted || '—'} | *Início:* ${startDisplay}`,
    `📅 *Enviado em:* ${sentAt}`,
    '',
    `🔗 *Link para consultar ou ajustar o início:*`,
    formLink,
    '',
    `Guarde o *número do protocolo* para acompanhar o status ou ajustar o tempo de início até o encerramento do prazo. 🎶☺️`
  ].join('\n');

  async function handleCopyReceipt() {
    await copyTextToClipboard(receiptText);
    setCopiedReceipt(true);
    setTimeout(() => setCopiedReceipt(false), 2600);
  }

  const targetPhone = submittedRecord.phone || lastSubmittedPhone;

  return (
    <div className="success-state">
      <div className="success-icon">
        <CheckCircle2 size={36} />
      </div>
      <h2>Música recebida e verificada!</h2>
      <p>
        Seu áudio foi salvo com integridade confirmada (SHA-256). Guarde ou copie seu comprovante
        abaixo:
      </p>

      <div className="receipt-card">
        <div className="receipt-row">
          <span>Protocolo</span>
          <strong className="receipt-protocol">{protocol}</strong>
        </div>
        <div className="receipt-row">
          <span>Formando</span>
          <strong>{submittedRecord.student_name}</strong>
        </div>
        <div className="receipt-row">
          <span>Local / Pasta</span>
          <strong>{submittedRecord.location}</strong>
        </div>
        <div className="receipt-row">
          <span>Arquivo</span>
          <strong>{submittedRecord.download_filename}</strong>
        </div>
        <div className="receipt-row">
          <span>Duração / Início</span>
          <strong>
            {submittedRecord.duration_formatted || '—'} •{' '}
            {normalizeStartTimeDisplay(submittedRecord.start_time)
              ? `A partir de ${normalizeStartTimeDisplay(submittedRecord.start_time)}`
              : 'Do início'}
          </strong>
        </div>
        <div className="receipt-row">
          <span>Data / Hora</span>
          <strong>{formatDateBR(submittedRecord.created_at)}</strong>
        </div>
      </div>

      <div className="receipt-actions">
        <button type="button" className="btn btn-primary" onClick={handleCopyReceipt}>
          {copiedReceipt ? <Check size={16} /> : <Copy size={16} />}
          <span>{copiedReceipt ? 'Comprovante copiado!' : 'Copiar comprovante'}</span>
        </button>
        {targetPhone && (
          <a
            href={buildWhatsAppLink(targetPhone, receiptText)}
            target="_blank"
            rel="noopener noreferrer"
            className="btn btn-whatsapp"
          >
            <MessageCircle size={16} />
            <span>Salvar no meu WhatsApp</span>
          </a>
        )}
        <button type="button" className="btn btn-secondary" onClick={onSendAnother}>
          Enviar outra música
        </button>
      </div>
    </div>
  );
}
