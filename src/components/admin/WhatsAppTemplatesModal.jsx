import React, { useMemo, useState } from 'react';
import { Copy, MessageCircle, X } from 'lucide-react';
import { copyTextToClipboard, formatDateBR, matchExpectedAndSubmissions } from '../../utils/audioUtils.js';
import { getEffectiveDeadlineForLocation } from '../../services/musicService.js';

export default function WhatsAppTemplatesModal({
  isOpen,
  onClose,
  locations,
  siteSettings,
  expectedStudentsMap,
  submissions,
  showToast,
}) {
  const [selectedLoc, setSelectedLoc] = useState(locations[0] || '');

  const formLink = `${window.location.origin}${window.location.pathname}`;
  const loc = selectedLoc || locations[0] || '';
  const deadline = getEffectiveDeadlineForLocation(siteSettings, loc);
  const deadlineStr = deadline ? formatDateBR(deadline) : 'o prazo combinado';

  const pendingNames = useMemo(() => {
    const expected = expectedStudentsMap?.[loc] || [];
    const locSubs = submissions.filter((s) => s.location === loc);
    return matchExpectedAndSubmissions(expected, locSubs).missing;
  }, [expectedStudentsMap, submissions, loc]);

  const templates = [
    {
      id: 'invite',
      title: '1. Convite / Lembrete Geral',
      desc: 'Para enviar no grupo da turma explicando como entregar a música.',
      text:
        `🎓 *Formatura (${loc}) — Envio da Música de Entrada*\n\n` +
        `Pessoal, já está aberto o formulário oficial para enviar a música da sua entrada na colação de grau!\n\n` +
        `📌 *Prazo até:* ${deadlineStr}\n` +
        `🎵 Você pode enviar o áudio já cortado ou enviar a música inteira e escolher o minuto exato de início.\n\n` +
        `🔗 Acesse aqui:\n${formLink}`,
    },
    {
      id: 'pending',
      title: `2. Cobrança de Pendentes (${pendingNames.length})`,
      desc: 'Lista automaticamente quem ainda falta enviar com base no Checklist da Turma.',
      text:
        pendingNames.length > 0
          ? `⏰ *Lembrete — Músicas Pendentes (${loc})*\n\n` +
            `Faltam *${pendingNames.length}* formandos enviarem a música até *${deadlineStr}*:\n\n` +
            pendingNames.map((n, i) => `${i + 1}. ${n}`).join('\n') +
            `\n\n🔗 Enviem por aqui:\n${formLink}`
          : `✅ *Tudo certo em ${loc}!* Todos os formandos da lista oficial já enviaram suas músicas.`,
    },
    {
      id: 'last-hours',
      title: '3. Aviso de Últimas Horas',
      desc: 'Para disparar no último dia antes do fechamento automático.',
      text:
        `🚨 *ÚLTIMAS HORAS — Música da Formatura (${loc})*\n\n` +
        `O formulário fecha automaticamente em *${deadlineStr}*.\n` +
        `Quem ainda não enviou ou precisa trocar o minuto inicial, acesse agora:\n${formLink}`,
    },
  ];

  const handleCopy = async (text) => {
    const ok = await copyTextToClipboard(text);
    showToast(ok ? 'Mensagem copiada! Cole no WhatsApp.' : 'Não foi possível copiar.');
  };

  if (!isOpen) return null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="waModalTitle">
      <div className="modal-card modal-md">
        <div className="modal-header">
          <div className="modal-title-group">
            <MessageCircle size={20} className="modal-title-icon" />
            <div>
              <h2 id="waModalTitle">Mensagens Prontas para WhatsApp</h2>
              <p className="modal-subtitle">Copie com 1 clique para avisar ou cobrar a turma.</p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="checklist-loc-tabs" style={{ marginBottom: '1rem' }}>
          {locations.map((l) => (
            <button
              key={l}
              type="button"
              className={`checklist-loc-tab ${loc === l ? 'active' : ''}`}
              onClick={() => setSelectedLoc(l)}
            >
              {l}
            </button>
          ))}
        </div>

        <div className="templates-stack">
          {templates.map((tpl) => (
            <div key={tpl.id} className="template-card">
              <div className="template-card-head">
                <div>
                  <strong>{tpl.title}</strong>
                  <p>{tpl.desc}</p>
                </div>
                <button type="button" className="btn-whatsapp-sm" onClick={() => handleCopy(tpl.text)}>
                  <Copy size={13} />
                  <span>Copiar</span>
                </button>
              </div>
              <pre className="template-preview">{tpl.text}</pre>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
