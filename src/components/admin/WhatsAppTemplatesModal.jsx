import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageCircle,
  RotateCcw,
  Send,
  User,
  X,
} from 'lucide-react';
import {
  buildProtocolCode,
  buildWhatsAppLink,
  buildWhatsAppMessageHeader,
  copyTextToClipboard,
  formatCountdownBR,
  formatDeadlineWhatsApp,
  matchExpectedAndSubmissions,
  normalizeStartTimeDisplay,
} from '../../utils/audioUtils.js';
import { getEffectiveDeadlineForLocation } from '../../services/musicService.js';

function buildWhatsAppShareUrl(text) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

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
  const [expandedId, setExpandedId] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [customTexts, setCustomTexts] = useState({});
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [individualReason, setIndividualReason] = useState('confirmed');

  useEffect(() => {
    if (isOpen) {
      setSelectedLoc((prev) => prev || locations[0] || '');
      setExpandedId('');
      setCopiedId('');
    }
  }, [isOpen, locations]);

  const toggleExpand = (id) => {
    setExpandedId((cur) => (cur === id ? '' : id));
  };

  const formLink = `${window.location.origin}${window.location.pathname}`;
  const eventTitle = siteSettings.eventName || 'Formatura';
  const loc = selectedLoc || locations[0] || '';
  const deadline = getEffectiveDeadlineForLocation(siteSettings, loc);
  const deadlineStr = (deadline && formatDeadlineWhatsApp(deadline)) || 'o prazo combinado';
  const countdown = deadline ? formatCountdownBR(deadline) : null;
  const countdownHint = countdown && !countdown.expired ? ` (restam ${countdown.text})` : '';

  const locSubmissions = useMemo(
    () =>
      submissions
        .filter((s) => s.location === loc)
        .sort((a, b) =>
          (a.student_name || '').localeCompare(b.student_name || '', 'pt-BR')
        ),
    [submissions, loc]
  );

  const pendingNames = useMemo(() => {
    const expected = expectedStudentsMap?.[loc] || [];
    return matchExpectedAndSubmissions(expected, locSubmissions).missing;
  }, [expectedStudentsMap, locSubmissions, loc]);

  const selectedStudent = useMemo(() => {
    if (!locSubmissions.length) return null;
    return locSubmissions.find((s) => s.id === selectedStudentId) || locSubmissions[0];
  }, [locSubmissions, selectedStudentId]);

  const templates = useMemo(() => {
    const receivedNames = locSubmissions.map((s) => {
      const status = s.reviewed ? '✅' : '⏳';
      return `${status} ${s.student_name}`;
    });

    return [
      {
        id: 'invite',
        title: '1. Convite / Instruções de Envio',
        desc: 'Ideal para abrir o prazo no grupo da turma com todas as orientações.',
        defaultText:
          `🎓 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Música de Entrada')}*\n\n` +
          `Olá, formandos!👋☺️\n\n` +
          `Já está disponível o formulário oficial para o envio da música que será tocada durante a entrada de cada formando(a) na cerimônia de colação de grau.\n\n` +
          `📅 *Prazo para envio:* até *${deadlineStr}*.\n\n` +
          `🎵 *Como enviar:* vocês podem enviar a música *já cortada* ou *completa*, indicando no formulário o minuto exato em que desejam que ela comece a tocar.\n\n` +
          `🔍 *Importante:* após o envio, guardem o *número do protocolo*. Por meio dele, será possível consultar o status e realizar ajustes no tempo de início da música até o encerramento do prazo.\n\n` +
          `🔗 *Link para envio:*\n${formLink}\n\n` +
          `Pedimos que todos realizem o envio dentro do prazo para que possamos organizar as entradas com antecedência. 🎶☺️`,
      },
      {
        id: 'pending',
        title: `2. Cobrança de Pendentes (${pendingNames.length})`,
        desc: 'Lista automaticamente quem ainda falta enviar com base no Checklist da Turma.',
        defaultText:
          pendingNames.length > 0
            ? `⏰ *${buildWhatsAppMessageHeader(eventTitle, loc, 'Músicas Pendentes')}*\n\n` +
              `Olá, formandos!👋☺️\n\n` +
              `Ainda ${pendingNames.length === 1 ? 'falta *1 formando(a)* enviar' : `faltam *${pendingNames.length} formandos* enviarem`} a música que será tocada durante a entrada na cerimônia de colação de grau:\n\n` +
              pendingNames.map((n, i) => `${i + 1}. ${n}`).join('\n') +
              `\n\n📅 *Prazo para envio:* até *${deadlineStr}*.\n\n` +
              `🎵 *Como enviar:* vocês podem enviar a música *já cortada* ou *completa*, indicando no formulário o minuto exato em que desejam que ela comece a tocar.\n\n` +
              `🔗 *Link para envio:*\n${formLink}\n\n` +
              `Pedimos que todos realizem o envio dentro do prazo para que possamos organizar as entradas com antecedência. 🎶☺️`
            : `✅ *${buildWhatsAppMessageHeader(eventTitle, loc, 'Música de Entrada')}*\n\n` +
              `Olá, formandos!👋☺️\n\n` +
              `*Tudo certo por aqui!* Todos os formandos da lista oficial de *${loc}* já enviaram suas músicas para a cerimônia de colação de grau. 🎶☺️`,
      },
      {
        id: 'last-hours',
        title: '3. Aviso de Últimas Horas (Urgente)',
        desc: 'Para disparar no último dia antes do fechamento automático.',
        defaultText:
          `🚨 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Últimas Horas para Envio')}*\n\n` +
          `Olá, formandos!👋☺️\n\n` +
          `O formulário oficial para o envio da música de entrada na cerimônia de colação de grau será encerrado em breve.\n\n` +
          `📅 *Prazo final:* até *${deadlineStr}*${countdownHint}.\n\n` +
          `🔍 *Importante:* quem ainda não enviou a música — ou precisa consultar o *número do protocolo* para ajustar o tempo de início — deve acessar o formulário antes do encerramento do prazo.\n\n` +
          `🔗 *Link para envio:*\n${formLink}\n\n` +
          `Pedimos que todos concluam o envio dentro do prazo para que possamos organizar as entradas com antecedência. 🎶☺️`,
      },
      {
        id: 'received-summary',
        title: `4. Resumo de Quem Já Enviou (${locSubmissions.length})`,
        desc: 'Mostra no grupo quem já está garantido (✅ conferida | ⏳ em análise).',
        defaultText:
          locSubmissions.length > 0
            ? `📋 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Músicas Recebidas')}*\n\n` +
              `Olá, formandos!👋☺️\n\n` +
              `Já recebemos *${locSubmissions.length} ${locSubmissions.length === 1 ? 'música' : 'músicas'}* para a cerimônia de colação de grau (✅ conferida | ⏳ aguardando conferência):\n\n` +
              receivedNames.join('\n') +
              `\n\n📅 *Prazo para envio:* até *${deadlineStr}*.\n\n` +
              `🔍 *Importante:* se o seu nome ainda não está na lista, realize o envio dentro do prazo. Quem já enviou pode usar o *número do protocolo* para consultar o status ou ajustar o tempo de início da música até o encerramento do prazo.\n\n` +
              `🔗 *Link para envio:*\n${formLink}\n\n` +
              `Agradecemos a colaboração de todos para organizarmos as entradas com antecedência. 🎶☺️`
            : `📋 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Músicas Recebidas')}*\n\n` +
              `Olá, formandos!👋☺️\n\n` +
              `Ainda não recebemos músicas para *${loc}*.\n\n` +
              `📅 *Prazo para envio:* até *${deadlineStr}*.\n\n` +
              `🔗 *Link para envio:*\n${formLink}\n\n` +
              `Pedimos que todos realizem o envio dentro do prazo para que possamos organizar as entradas com antecedência. 🎶☺️`,
      },
    ];
  }, [eventTitle, loc, deadlineStr, countdownHint, formLink, pendingNames, locSubmissions]);

  const individualText = useMemo(() => {
    if (!selectedStudent) return '';
    const firstName = (selectedStudent.student_name || 'formando').split(' ')[0];
    const proto = buildProtocolCode(selectedStudent.id);
    const startDisp = normalizeStartTimeDisplay(selectedStudent.start_time) || 'Do início (00:00)';

    if (individualReason === 'duplicate') {
      return (
        `🎓 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Música de Entrada')}*\n\n` +
        `Olá, ${firstName}!👋☺️\n\n` +
        `Aqui é da organização da cerimônia de colação de grau. Notamos que a música que você enviou (protocolo *${proto}*) já foi escolhida por outro(a) formando(a) da mesma turma.\n\n` +
        `Você prefere manter essa mesma música ou trocar por outra?\n\n` +
        `📅 *Prazo para ajustes:* até *${deadlineStr}*.\n\n` +
        `🔍 *Como alterar:* acesse o link abaixo, entre na aba *"Já enviei"* e informe o número do seu protocolo.\n\n` +
        `🔗 *Link para acesso:*\n${formLink}`
      );
    }
    if (individualReason === 'adjust') {
      return (
        `🎓 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Música de Entrada')}*\n\n` +
        `Olá, ${firstName}!👋☺️\n\n` +
        `Aqui é da organização da cerimônia de colação de grau. Estamos conferindo a música que você enviou e precisamos confirmar um detalhe com você antes do evento:\n\n` +
        `🔍 *Protocolo:* ${proto}\n` +
        `🎵 *Ponto de início:* ${startDisp}\n\n` +
        `Você poderia nos responder por aqui para alinharmos esse detalhe? 🎶☺️`
      );
    }
    return (
      `🎓 *${buildWhatsAppMessageHeader(eventTitle, loc, 'Música Confirmada')}*\n\n` +
      `Olá, ${firstName}!👋☺️\n\n` +
      `Passando para confirmar que a sua música para a cerimônia de colação de grau foi recebida e *conferida* pela organização. ✅\n\n` +
      `🔍 *Protocolo:* ${proto}\n` +
      `🎵 *Ponto de início:* ${startDisp}\n\n` +
      `Está tudo pronto para a sua entrada! 🎶☺️`
    );
  }, [selectedStudent, individualReason, eventTitle, loc, deadlineStr, formLink]);

  const getTemplateText = (tpl) => {
    const key = `${loc}::${tpl.id}`;
    return customTexts[key] !== undefined ? customTexts[key] : tpl.defaultText;
  };

  const handleEditTemplate = (tplId, value) => {
    const key = `${loc}::${tplId}`;
    setCustomTexts((prev) => ({ ...prev, [key]: value }));
  };

  const handleResetTemplate = (tplId) => {
    const key = `${loc}::${tplId}`;
    setCustomTexts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleCopy = async (id, text) => {
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopiedId(id);
      setTimeout(() => setCopiedId((cur) => (cur === id ? '' : cur)), 2200);
      showToast('Mensagem copiada! Cole no WhatsApp.');
    } else {
      showToast('Não foi possível copiar automaticamente.');
    }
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
              <p className="modal-subtitle">
                Edite se quiser, copie com 1 clique ou abra direto no WhatsApp para enviar.
              </p>
            </div>
          </div>
          <button type="button" className="modal-close-btn" onClick={onClose} aria-label="Fechar">
            <X size={20} />
          </button>
        </div>

        <div className="location-tabs" style={{ marginBottom: '1rem' }}>
          {locations.map((l) => (
            <button
              key={l}
              type="button"
              className={`location-tab ${loc === l ? 'active' : ''}`}
              onClick={() => setSelectedLoc(l)}
            >
              <span>{l}</span>
              <span className="location-tab-count">
                {submissions.filter((s) => s.location === l).length}
              </span>
            </button>
          ))}
        </div>

        <div className="templates-stack">
          {templates.map((tpl) => {
            const text = getTemplateText(tpl);
            const isModified = customTexts[`${loc}::${tpl.id}`] !== undefined;
            const isCopied = copiedId === tpl.id;
            const isOpenCard = expandedId === tpl.id;
            return (
              <div key={tpl.id} className="template-card">
                <button
                  type="button"
                  className="template-accordion-trigger"
                  aria-expanded={isOpenCard}
                  onClick={() => toggleExpand(tpl.id)}
                >
                  <div>
                    <strong>{tpl.title}</strong>
                    <p>{tpl.desc}</p>
                  </div>
                  <span className="template-chevron" aria-hidden="true">
                    {isOpenCard ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                  </span>
                </button>

                {isOpenCard && (
                  <div className="template-accordion-body">
                    <textarea
                      className="template-editor"
                      rows={Math.min(9, Math.max(4, text.split('\n').length + 1))}
                      value={text}
                      onChange={(e) => handleEditTemplate(tpl.id, e.target.value)}
                    />
                    <div className="template-card-actions">
                      {isModified && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          onClick={() => handleResetTemplate(tpl.id)}
                          title="Restaurar texto automático"
                        >
                          <RotateCcw size={13} />
                          <span>Restaurar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => handleCopy(tpl.id, text)}
                      >
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        <span>{isCopied ? 'Copiado!' : 'Copiar'}</span>
                      </button>
                      <a
                        href={buildWhatsAppShareUrl(text)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn btn-whatsapp btn-sm"
                      >
                        <Send size={13} />
                        <span>Enviar no Whats</span>
                      </a>
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {/* Mensagem individual direta para um formando */}
          {locSubmissions.length > 0 && selectedStudent && (
            <div className="template-card template-card-individual">
              <button
                type="button"
                className="template-accordion-trigger"
                aria-expanded={expandedId === 'individual'}
                onClick={() => toggleExpand('individual')}
              >
                <div>
                  <strong>
                    <User size={14} />
                    5. Mensagem Individual Direta
                  </strong>
                  <p>Escolha o formando e envie direto para o número dele no WhatsApp.</p>
                </div>
                <span className="template-chevron" aria-hidden="true">
                  {expandedId === 'individual' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
                </span>
              </button>

              {expandedId === 'individual' && (
                <div className="template-accordion-body">
                  <div className="template-individual-controls">
                    <select
                      className="input-control"
                      aria-label="Selecionar formando"
                      value={selectedStudent.id}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                    >
                      {locSubmissions.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.student_name} ({s.phone})
                        </option>
                      ))}
                    </select>
                    <select
                      className="input-control"
                      aria-label="Motivo da mensagem"
                      value={individualReason}
                      onChange={(e) => setIndividualReason(e.target.value)}
                    >
                      <option value="confirmed">Confirmar música conferida</option>
                      <option value="duplicate">Avisar sobre música repetida</option>
                      <option value="adjust">Pedir ajuste / confirmação</option>
                    </select>
                  </div>

                  <pre className="template-preview">{individualText}</pre>

                  <div className="template-card-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => handleCopy('individual', individualText)}
                    >
                      {copiedId === 'individual' ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === 'individual' ? 'Copiado!' : 'Copiar'}</span>
                    </button>
                    <a
                      href={buildWhatsAppLink(selectedStudent.phone, individualText)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn btn-whatsapp btn-sm"
                    >
                      <Send size={13} />
                      <span>Enviar p/ {selectedStudent.student_name.split(' ')[0]}</span>
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
