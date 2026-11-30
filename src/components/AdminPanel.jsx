import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Folder,
  FolderArchive,
  Lock,
  LogOut,
  PauseCircle,
  Pencil,
  Play,
  PlayCircle,
  Printer,
  RefreshCw,
  Scissors,
  ShieldCheck,
  Trash2,
  X
} from 'lucide-react';
import { APP_CONFIG } from '../config.js';
import {
  deleteSubmission,
  downloadSubmissionBlob,
  getServiceMode,
  listSubmissions,
  restoreAdminSessionAndList,
  setSubmissionsStatus,
  signInAdmin,
  signOutAdmin,
  toggleSubmissionReviewed,
  updateSubmissionFile
} from '../services/musicService.js';
import {
  buildWhatsAppLink,
  escapeHtml,
  formatBytes,
  formatDatePartsBR,
  generateSubmissionsCsv,
  getFileExtension,
  normalizeDurationDisplay,
  normalizeStartTimeDisplay,
  parseStartTimeInput,
  slugify,
  stripFileExtension
} from '../utils/audioUtils.js';

function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function triggerBrowserDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export default function AdminPanel({ onBackToForm }) {
  const mode = getServiceMode();

  const [checkingSession, setCheckingSession] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [password, setPassword] = useState('');
  const [loginLoading, setLoginLoading] = useState(false);
  const [loginError, setLoginError] = useState('');

  const [submissions, setSubmissions] = useState([]);
  const [driveFolderUrl, setDriveFolderUrl] = useState('');
  const [sheetUrl, setSheetUrl] = useState('');
  const [submissionsOpen, setSubmissionsOpen] = useState(true);
  const [closedMessage, setClosedMessage] = useState(
    'O prazo para envio das músicas foi encerrado pela comissão de formatura.'
  );
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [draftClosedMessage, setDraftClosedMessage] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);

  const [loadingList, setLoadingList] = useState(false);
  const [alertState, setAlertState] = useState(null); // { type: 'error' | 'success', text: string }

  const [selectedLocation, setSelectedLocation] = useState('ALL');
  const [reviewFilter, setReviewFilter] = useState('ALL'); // 'ALL' | 'PENDING' | 'REVIEWED'
  const [searchQuery, setSearchQuery] = useState('');
  const [sortMode, setSortMode] = useState('newest');

  const [busyRowId, setBusyRowId] = useState(null);
  const [zipProgress, setZipProgress] = useState(null); // { percent, label }

  // Player de áudio fixo
  const [activeAudio, setActiveAudio] = useState(null); // { submission, url }
  const audioRef = useRef(null);

  // Modal de editar nome / mover pasta
  const [editModal, setEditModal] = useState(null); // { submission, newBaseName, newLocation }
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // Restaura sessão e já carrega a lista em 1 única requisição
        const session = await restoreAdminSessionAndList();
        if (!active) return;
        if (session) {
          setIsAuthenticated(true);
          setSubmissions(session.submissions || []);
          setDriveFolderUrl(session.driveFolderUrl || '');
          setSheetUrl(session.sheetUrl || '');
          if (typeof session.submissionsOpen === 'boolean') {
            setSubmissionsOpen(session.submissionsOpen);
          }
          if (session.closedMessage) {
            setClosedMessage(session.closedMessage);
          }
        }
      } finally {
        if (active) setCheckingSession(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (activeAudio?.url) URL.revokeObjectURL(activeAudio.url);
    };
  }, [activeAudio]);

  async function loadSubmissions() {
    setLoadingList(true);
    setAlertState(null);
    try {
      const data = await listSubmissions();
      setSubmissions(data.submissions || []);
      if (data.driveFolderUrl) setDriveFolderUrl(data.driveFolderUrl);
      if (data.sheetUrl) setSheetUrl(data.sheetUrl);
      if (typeof data.submissionsOpen === 'boolean') {
        setSubmissionsOpen(data.submissionsOpen);
      }
      if (data.closedMessage) {
        setClosedMessage(data.closedMessage);
      }
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao carregar envios.' });
    } finally {
      setLoadingList(false);
    }
  }

  async function handleConfirmCloseSubmissions(event) {
    event.preventDefault();
    setSavingStatus(true);
    setAlertState(null);
    try {
      const updated = await setSubmissionsStatus({
        submissionsOpen: false,
        closedMessage: draftClosedMessage
      });
      setSubmissionsOpen(updated.submissionsOpen);
      setClosedMessage(updated.closedMessage);
      setCloseModalOpen(false);
      setAlertState({
        type: 'success',
        text: 'Formulário encerrado! Quem abrir o link agora verá "Prazo de envio encerrado".'
      });
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao encerrar envios.' });
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleReopenSubmissions() {
    setSavingStatus(true);
    setAlertState(null);
    try {
      const updated = await setSubmissionsStatus({
        submissionsOpen: true,
        closedMessage
      });
      setSubmissionsOpen(updated.submissionsOpen);
      setClosedMessage(updated.closedMessage);
      setAlertState({
        type: 'success',
        text: 'Formulário reaberto! Os formandos já podem enviar músicas novamente.'
      });
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao reabrir envios.' });
    } finally {
      setSavingStatus(false);
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    setLoginError('');
    setLoginLoading(true);
    try {
      const session = await signInAdmin(password);
      setPassword('');
      setIsAuthenticated(true);
      setSubmissions(session.submissions || []);
      setDriveFolderUrl(session.driveFolderUrl || '');
      setSheetUrl(session.sheetUrl || '');
      if (typeof session.submissionsOpen === 'boolean') {
        setSubmissionsOpen(session.submissionsOpen);
      }
      if (session.closedMessage) {
        setClosedMessage(session.closedMessage);
      }
    } catch (err) {
      setLoginError(err?.message || 'Erro ao fazer login.');
    } finally {
      setLoginLoading(false);
    }
  }

  async function handleLogout() {
    closePlayer();
    await signOutAdmin();
    setIsAuthenticated(false);
    setSubmissions([]);
  }

  function closePlayer() {
    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (activeAudio?.url) {
      URL.revokeObjectURL(activeAudio.url);
    }
    setActiveAudio(null);
  }

  // Lista unificada de locais (os configurados + quaisquer outros presentes na planilha)
  const allLocations = useMemo(() => {
    const map = new Map();
    APP_CONFIG.locations.forEach((loc) => map.set(loc.toLowerCase(), loc));
    submissions.forEach((item) => {
      if (item.location && !map.has(item.location.toLowerCase())) {
        map.set(item.location.toLowerCase(), item.location);
      }
    });
    return Array.from(map.values());
  }, [submissions]);

  const countsByLocation = useMemo(() => {
    const counts = {};
    allLocations.forEach((loc) => {
      counts[loc] = 0;
    });
    submissions.forEach((item) => {
      const match = allLocations.find(
        (loc) => loc.toLowerCase() === String(item.location || '').toLowerCase()
      );
      const key = match || item.location || 'Sem pasta';
      counts[key] = (counts[key] || 0) + 1;
    });
    return counts;
  }, [allLocations, submissions]);

  const totalBytes = useMemo(
    () => submissions.reduce((sum, item) => sum + (Number(item.file_size) || 0), 0),
    [submissions]
  );

  const reviewedCount = useMemo(
    () => submissions.filter((item) => Boolean(item.reviewed)).length,
    [submissions]
  );

  const filteredSubmissions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = submissions.filter((item) => {
      const matchesLocation =
        selectedLocation === 'ALL' ||
        String(item.location || '').toLowerCase() === selectedLocation.toLowerCase();
      if (!matchesLocation) return false;

      if (reviewFilter === 'REVIEWED' && !item.reviewed) return false;
      if (reviewFilter === 'PENDING' && item.reviewed) return false;

      if (!q) return true;
      return (
        item.student_name.toLowerCase().includes(q) ||
        item.phone.toLowerCase().includes(q) ||
        item.download_filename.toLowerCase().includes(q) ||
        String(item.location || '').toLowerCase().includes(q)
      );
    });

    const sorted = [...list];
    if (sortMode === 'name_asc') {
      sorted.sort((a, b) => a.download_filename.localeCompare(b.download_filename, 'pt-BR'));
    } else if (sortMode === 'name_desc') {
      sorted.sort((a, b) => b.download_filename.localeCompare(a.download_filename, 'pt-BR'));
    } else if (sortMode === 'oldest') {
      sorted.sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
    } else {
      sorted.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }
    return sorted;
  }, [submissions, selectedLocation, reviewFilter, searchQuery, sortMode]);

  async function handlePlay(submission) {
    setAlertState(null);
    setBusyRowId(submission.id);
    try {
      const blob = await downloadSubmissionBlob(submission);
      const url = URL.createObjectURL(blob);
      setActiveAudio((prev) => {
        if (prev?.url) URL.revokeObjectURL(prev.url);
        return { submission, url };
      });
      setTimeout(() => {
        audioRef.current?.play().catch(() => {});
      }, 60);
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao carregar prévia do áudio.' });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleDownloadSingle(submission) {
    setAlertState(null);
    setBusyRowId(submission.id);
    try {
      const blob = await downloadSubmissionBlob(submission);
      triggerBrowserDownload(blob, submission.download_filename);
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao baixar música.' });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleConfirmEdit(event) {
    event.preventDefault();
    if (!editModal || !editModal.newBaseName.trim()) return;

    setSavingEdit(true);
    setAlertState(null);
    try {
      const updated = await updateSubmissionFile(editModal.submission, {
        newBaseName: editModal.newBaseName,
        newLocation: editModal.newLocation
      });
      setSubmissions((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setEditModal(null);
      setAlertState({
        type: 'success',
        text: `Atualizado para "${updated.location} / ${updated.download_filename}".`
      });
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao salvar alteração.' });
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleDelete(submission) {
    const ok = window.confirm(
      `Excluir permanentemente "${submission.location} / ${submission.download_filename}" de ${submission.student_name}?`
    );
    if (!ok) return;

    setAlertState(null);
    setBusyRowId(submission.id);
    try {
      await deleteSubmission(submission);
      if (activeAudio?.submission?.id === submission.id) {
        closePlayer();
      }
      setSubmissions((prev) => prev.filter((item) => item.id !== submission.id));
      setAlertState({ type: 'success', text: `Envio de "${submission.student_name}" excluído.` });
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao excluir envio.' });
    } finally {
      setBusyRowId(null);
    }
  }

  async function handleToggleReviewed(submission) {
    const nextReviewed = !submission.reviewed;
    setAlertState(null);
    // Atualização otimista para resposta imediata na interface
    setSubmissions((prev) =>
      prev.map((item) => (item.id === submission.id ? { ...item, reviewed: nextReviewed } : item))
    );
    try {
      const updated = await toggleSubmissionReviewed(submission, nextReviewed);
      setSubmissions((prev) =>
        prev.map((item) => (item.id === updated.id ? { ...item, reviewed: updated.reviewed } : item))
      );
    } catch (err) {
      // Reverte se falhar
      setSubmissions((prev) =>
        prev.map((item) =>
          item.id === submission.id ? { ...item, reviewed: !nextReviewed } : item
        )
      );
      setAlertState({ type: 'error', text: err?.message || 'Erro ao atualizar conferência.' });
    }
  }

  function handlePrintList() {
    if (filteredSubmissions.length === 0) return;
    const sortedAlpha = [...filteredSubmissions].sort((a, b) =>
      a.student_name.localeCompare(b.student_name, 'pt-BR')
    );
    const scopeLabel =
      selectedLocation === 'ALL' ? 'Todos os locais' : `Local: ${selectedLocation}`;
    const generatedAt = new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    }).format(new Date());

    const rowsHtml = sortedAlpha
      .map((item, idx) => {
        const dur = normalizeDurationDisplay(item.duration_formatted);
        const start = normalizeStartTimeDisplay(item.start_time) || 'Do início';
        return `
          <tr>
            <td style="text-align:center;">${idx + 1}</td>
            <td><strong>${escapeHtml(item.student_name)}</strong></td>
            <td>${escapeHtml(item.location || 'Geral')}</td>
            <td>${escapeHtml(item.download_filename)}</td>
            <td style="text-align:center;">${escapeHtml(dur)}</td>
            <td style="text-align:center;"><strong>${escapeHtml(start)}</strong></td>
            <td>${escapeHtml(item.phone)}</td>
            <td style="text-align:center;">${item.reviewed ? '✓ Sim' : '☐'}</td>
          </tr>
        `;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8" />
  <title>Lista de Músicas — ${escapeHtml(APP_CONFIG.eventName)} (${escapeHtml(scopeLabel)})</title>
  <style>
    body { font-family: Arial, Helvetica, sans-serif; color: #111827; margin: 24px; }
    h1 { margin: 0 0 4px; font-size: 20px; }
    .sub { color: #4b5563; font-size: 13px; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border: 1px solid #d1d5db; padding: 7px 9px; text-align: left; }
    th { background: #f3f4f6; font-weight: 700; text-transform: uppercase; font-size: 11px; }
    tr:nth-child(even) { background: #f9fafb; }
    @media print { body { margin: 10mm; } }
  </style>
</head>
<body>
  <h1>${escapeHtml(APP_CONFIG.eventName)} — Lista de Músicas (Ordem Alfabética)</h1>
  <div class="sub">${escapeHtml(scopeLabel)} • ${sortedAlpha.length} formando(s) • Gerado em ${escapeHtml(generatedAt)}</div>
  <table>
    <thead>
      <tr>
        <th style="width:36px;text-align:center;">#</th>
        <th>Formando</th>
        <th>Local</th>
        <th>Arquivo</th>
        <th style="text-align:center;">Duração</th>
        <th style="text-align:center;">Início</th>
        <th>Telefone</th>
        <th style="text-align:center;">OK</th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <script>window.onload = function () { window.print(); };</script>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=1024,height=760');
    if (!win) {
      setAlertState({
        type: 'error',
        text: 'Pop-up bloqueado pelo navegador. Permita pop-ups para imprimir ou salvar em PDF.'
      });
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
  }

  function handleExportCsv() {
    if (filteredSubmissions.length === 0) return;
    const csv = generateSubmissionsCsv(filteredSubmissions);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const suffix = selectedLocation === 'ALL' ? 'todos-locais' : slugify(selectedLocation);
    triggerBrowserDownload(blob, `lista_formandos_${suffix}.csv`);
  }

  async function handleDownloadZip() {
    if (filteredSubmissions.length === 0) return;
    setAlertState(null);
    setZipProgress({ percent: 5, label: 'Preparando compactador .ZIP...' });

    try {
      // Carrega JSZip sob demanda (não pesa no carregamento inicial do site)
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      zip.file('lista_formandos.csv', generateSubmissionsCsv(filteredSubmissions));

      const organizeInSubfolders = selectedLocation === 'ALL';
      const total = filteredSubmissions.length;
      let completed = 0;
      let cursor = 0;
      const CONCURRENCY = Math.min(3, total);

      async function downloadWorker() {
        while (cursor < total) {
          const index = cursor;
          cursor += 1;
          const item = filteredSubmissions[index];
          const blob = await downloadSubmissionBlob(item);
          const zipPath = organizeInSubfolders
            ? `${item.location || 'Geral'}/${item.download_filename}`
            : item.download_filename;
          zip.file(zipPath, blob);
          completed += 1;
          setZipProgress({
            percent: Math.round((completed / total) * 85),
            label: `Baixadas ${completed} de ${total}: ${item.location} / ${item.download_filename}`
          });
        }
      }

      setZipProgress({
        percent: 8,
        label: `Baixando ${total} música(s) em paralelo...`
      });
      await Promise.all(Array.from({ length: CONCURRENCY }, () => downloadWorker()));

      setZipProgress({ percent: 90, label: 'Compactando arquivo .ZIP...' });
      const zipBlob = await zip.generateAsync(
        { type: 'blob', compression: 'STORE' },
        (meta) => {
          setZipProgress({
            percent: Math.round(90 + meta.percent * 0.1),
            label: 'Compactando arquivo .ZIP...'
          });
        }
      );

      const zipSlug =
        selectedLocation === 'ALL'
          ? slugify(APP_CONFIG.eventName) || 'formatura'
          : slugify(selectedLocation);
      triggerBrowserDownload(zipBlob, `musicas-${zipSlug}.zip`);

      setAlertState({
        type: 'success',
        text: `${total} música(s) baixada(s) no ZIP${
          organizeInSubfolders ? ' separadas por pasta de cada local' : ` (${selectedLocation})`
        }!`
      });
    } catch (err) {
      setAlertState({ type: 'error', text: err?.message || 'Erro ao gerar o arquivo .ZIP.' });
    } finally {
      setZipProgress(null);
    }
  }

  if (checkingSession) {
    return (
      <div className="login-wrapper">
        <div className="card login-card" style={{ textAlign: 'center' }}>
          <p style={{ margin: 0, color: 'var(--text-secondary)' }}>Verificando sessão...</p>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <>
        {mode === 'demo' && (
          <div className="mode-banner">
            Modo demonstração local ativo. Configure <code>VITE_APPS_SCRIPT_URL</code> no{' '}
            <code>.env</code> para conectar ao Google Drive + Planilha.
          </div>
        )}

        <section className="login-wrapper">
          <div className="card login-card">
            <div className="hero-header" style={{ marginBottom: 20 }}>
              <div className="hero-badge">
                <Lock size={14} />
                <span>Acesso Restrito</span>
              </div>
              <h1 className="hero-title" style={{ fontSize: '1.8rem' }}>
                Painel do Organizador
              </h1>
              <p className="hero-subtitle">
                Gerencie as pastas, ouça e baixe as músicas dos formandos
              </p>
            </div>

            {mode === 'demo' && (
              <div className="demo-hint-box">
                <strong>Modo Demonstração:</strong> use a senha padrão{' '}
                <code>{APP_CONFIG.demoAdminPassword}</code>.
              </div>
            )}

            {loginError && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={18} style={{ flexShrink: 0 }} />
                <span>{loginError}</span>
              </div>
            )}

            <form onSubmit={handleLogin}>
              <div className="field-group">
                <label className="field-label" htmlFor="adminPassword">
                  <span>Senha do administrador</span>
                </label>
                <input
                  id="adminPassword"
                  type="password"
                  className="input-control"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={loginLoading}
              >
                {loginLoading ? 'Entrando...' : 'Entrar no Painel'}
              </button>
            </form>

            <div className="page-footer">
              <a
                href="#/"
                onClick={(e) => {
                  e.preventDefault();
                  onBackToForm();
                }}
              >
                ← Voltar para o formulário dos formandos
              </a>
            </div>
          </div>
        </section>
      </>
    );
  }

  return (
    <>
      {mode === 'demo' && (
        <div className="mode-banner">
          Modo demonstração local (armazenado neste navegador). Conecte o Google Apps Script em{' '}
          <code>.env</code> para salvar direto no seu Google Drive e Planilha.
        </div>
      )}

      <main className="admin-shell">
        <header className="admin-topbar">
          <div className="admin-brand">
            <h1>{APP_CONFIG.eventName} — Painel Admin</h1>
            <div className="admin-brand-sub">
              <span className={`status-pill ${mode}`}>
                {mode === 'google' ? 'Google Drive + Planilha Conectados' : 'Modo Demonstração Local'}
              </span>
            </div>
          </div>

          <div className="topbar-actions">
            {driveFolderUrl && (
              <a
                href={driveFolderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <Folder size={15} />
                <span>Abrir Drive</span>
                <ExternalLink size={13} />
              </a>
            )}
            {sheetUrl && (
              <a
                href={sheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="btn btn-secondary btn-sm"
              >
                <FileSpreadsheet size={15} />
                <span>Abrir Planilha</span>
                <ExternalLink size={13} />
              </a>
            )}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onBackToForm}
            >
              Ver Formulário
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={loadSubmissions}
              disabled={loadingList}
            >
              <RefreshCw size={15} />
              <span>{loadingList ? 'Atualizando...' : 'Atualizar'}</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={handleLogout}>
              <LogOut size={15} />
              <span>Sair</span>
            </button>
          </div>
        </header>

        {alertState && (
          <div
            className={`alert ${alertState.type === 'success' ? 'alert-success' : 'alert-error'}`}
            role="alert"
          >
            {alertState.type === 'success' ? (
              <CheckCircle2 size={18} style={{ flexShrink: 0 }} />
            ) : (
              <AlertCircle size={18} style={{ flexShrink: 0 }} />
            )}
            <span>{alertState.text}</span>
          </div>
        )}

        {/* Controle de abertura / encerramento do prazo */}
        <section className={`submission-status-bar ${submissionsOpen ? 'open' : 'closed'}`}>
          <div className="submission-status-info">
            <span className={`status-dot ${submissionsOpen ? 'open' : 'closed'}`} />
            <div>
              <div className="submission-status-title">
                {submissionsOpen
                  ? 'Formulário aberto — recebendo músicas'
                  : 'Prazo de envio encerrado — formulário pausado'}
              </div>
              <div className="submission-status-sub">
                {submissionsOpen
                  ? 'Qualquer formando com o link pode enviar sua música.'
                  : `Mensagem exibida aos alunos: "${closedMessage}"`}
              </div>
            </div>
          </div>

          <div className="submission-status-actions">
            {submissionsOpen ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={savingStatus}
                onClick={() => {
                  setDraftClosedMessage(closedMessage);
                  setCloseModalOpen(true);
                }}
              >
                <PauseCircle size={15} />
                <span>Encerrar Envios</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={savingStatus}
                  onClick={() => {
                    setDraftClosedMessage(closedMessage);
                    setCloseModalOpen(true);
                  }}
                >
                  <Pencil size={14} />
                  <span>Editar Mensagem</span>
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={savingStatus}
                  onClick={handleReopenSubmissions}
                >
                  <PlayCircle size={15} />
                  <span>{savingStatus ? 'Reabrindo...' : 'Reabrir Envios'}</span>
                </button>
              </>
            )}
          </div>
        </section>

        {/* Estatísticas gerais + por local */}
        <section className="stats-grid">
          <div className="stat-card">
            <div className="stat-label">Total de Músicas</div>
            <div className="stat-value gold">{submissions.length}</div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Conferidas</div>
            <div className="stat-value">
              {reviewedCount} / {submissions.length}
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-label">Espaço Total</div>
            <div className="stat-value">{formatBytes(totalBytes)}</div>
          </div>
          {allLocations.map((loc) => (
            <div className="stat-card" key={loc}>
              <div className="stat-label">
                <Folder size={13} />
                <span>Pasta: {loc}</span>
              </div>
              <div className="stat-value">{countsByLocation[loc] || 0}</div>
            </div>
          ))}
        </section>

        {/* Filtro rápido por pasta/local */}
        <div className="location-tabs" role="tablist" aria-label="Filtrar por local">
          <button
            type="button"
            role="tab"
            aria-selected={selectedLocation === 'ALL'}
            className={`location-tab ${selectedLocation === 'ALL' ? 'active' : ''}`}
            onClick={() => setSelectedLocation('ALL')}
          >
            <span>Todos os locais</span>
            <span className="location-tab-count">{submissions.length}</span>
          </button>

          {allLocations.map((loc) => (
            <button
              key={loc}
              type="button"
              role="tab"
              aria-selected={selectedLocation === loc}
              className={`location-tab ${selectedLocation === loc ? 'active' : ''}`}
              onClick={() => setSelectedLocation(loc)}
            >
              <Folder size={14} />
              <span>{loc}</span>
              <span className="location-tab-count">{countsByLocation[loc] || 0}</span>
            </button>
          ))}
        </div>

        {/* Barra de busca e download */}
        <section className="toolbar">
          <div className="toolbar-left">
            <input
              type="search"
              className="input-control search-input"
              placeholder="Buscar por nome do aluno, telefone ou arquivo..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <select
              className="input-control select-control"
              aria-label="Filtrar por conferência"
              value={reviewFilter}
              onChange={(e) => setReviewFilter(e.target.value)}
            >
              <option value="ALL">Todas (status)</option>
              <option value="PENDING">Pendentes</option>
              <option value="REVIEWED">Conferidas ✓</option>
            </select>
            <select
              className="input-control select-control"
              aria-label="Ordenar envios"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value)}
            >
              <option value="newest">Mais recentes</option>
              <option value="name_asc">Nome (A → Z)</option>
              <option value="name_desc">Nome (Z → A)</option>
              <option value="oldest">Mais antigos</option>
            </select>
          </div>

          <div className="toolbar-right">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handlePrintList}
              disabled={filteredSubmissions.length === 0}
              title="Abrir lista em ordem alfabética pronta para imprimir ou salvar como PDF"
            >
              <Printer size={16} />
              <span>Imprimir / PDF</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleExportCsv}
              disabled={filteredSubmissions.length === 0}
            >
              <FileSpreadsheet size={16} />
              <span>Exportar (.CSV)</span>
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleDownloadZip}
              disabled={filteredSubmissions.length === 0 || Boolean(zipProgress)}
            >
              <FolderArchive size={16} />
              <span>
                {zipProgress
                  ? 'Gerando ZIP...'
                  : selectedLocation === 'ALL'
                    ? 'Baixar Todas (.ZIP por pasta)'
                    : `Baixar Pasta "${selectedLocation}" (.ZIP)`}
              </span>
            </button>
          </div>
        </section>

        {zipProgress && (
          <div className="progress-wrapper" style={{ marginBottom: 18 }}>
            <div className="progress-header">
              <span>{zipProgress.label}</span>
              <span>{zipProgress.percent}%</span>
            </div>
            <div className="progress-track">
              <div className="progress-bar" style={{ width: `${zipProgress.percent}%` }} />
            </div>
          </div>
        )}

        {/* Tabela de envios */}
        <section className="table-card">
          <div className="table-scroll">
            <table className="submissions-table">
              <thead>
                <tr>
                  <th>Formando</th>
                  <th>Local</th>
                  <th>Telefone</th>
                  <th>Arquivo</th>
                  <th>Envio</th>
                  <th style={{ textAlign: 'right' }}>Ações</th>
                </tr>
              </thead>
              <tbody>
                {filteredSubmissions.map((item) => {
                  const isPlaying = activeAudio?.submission?.id === item.id;
                  const isBusy = busyRowId === item.id;
                  const duration = normalizeDurationDisplay(item.duration_formatted);
                  const startTime = normalizeStartTimeDisplay(item.start_time);
                  const dateParts = formatDatePartsBR(item.created_at);
                  return (
                    <tr key={item.id} className={isPlaying ? 'row-playing' : ''}>
                      <td>
                        <div className="student-cell">
                          <span className="student-avatar" aria-hidden="true">
                            {getInitials(item.student_name)}
                          </span>
                          <div className="student-info">
                            <div className="student-name-cell">{item.student_name}</div>
                            <div
                              className="meta-sub meta-ellipsis"
                              title={`Arquivo original: ${item.original_filename}`}
                            >
                              {item.original_filename}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="folder-badge">
                          <Folder size={13} />
                          <span>{item.location || 'Geral'}</span>
                        </span>
                      </td>
                      <td>
                        <a
                          className="phone-link"
                          href={buildWhatsAppLink(item.phone)}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Abrir conversa no WhatsApp"
                        >
                          {item.phone}
                        </a>
                      </td>
                      <td>
                        <div className="file-cell">
                          <div className="file-badge-row">
                            <span className="file-badge" title={item.download_filename}>
                              {item.download_filename}
                            </span>
                            {startTime && (
                              <span
                                className="start-time-badge"
                                title={`Aluno pediu para iniciar a música em ${startTime}`}
                              >
                                <Scissors size={11} />
                                {startTime}
                              </span>
                            )}
                          </div>
                          <div className="file-meta-line">
                            <span>{formatBytes(item.file_size)}</span>
                            {duration !== '—' && (
                              <>
                                <span className="meta-dot">•</span>
                                <span className="meta-duration">
                                  <Clock size={11} />
                                  {duration}
                                </span>
                              </>
                            )}
                            {item.sha256 && (
                              <>
                                <span className="meta-dot">•</span>
                                <span
                                  className="verified-inline"
                                  title={`Integridade SHA-256 verificada: ${item.sha256}`}
                                >
                                  <ShieldCheck size={12} />
                                  Íntegro
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                      <td>
                        <div className="date-cell">
                          <span className="date-main">{dateParts.date}</span>
                          {dateParts.time && <span className="date-time">{dateParts.time}</span>}
                        </div>
                      </td>
                      <td>
                        <div className="row-actions">
                          <button
                            type="button"
                            className={`btn btn-sm ${item.reviewed ? 'btn-reviewed' : 'btn-secondary'}`}
                            title={
                              item.reviewed
                                ? 'Música conferida (clique para desmarcar)'
                                : 'Marcar música como conferida'
                            }
                            onClick={() => handleToggleReviewed(item)}
                          >
                            <Check size={13} />
                            <span>{item.reviewed ? 'Conferida' : 'Conferir'}</span>
                          </button>
                          <button
                            type="button"
                            className={`btn btn-sm ${isPlaying ? 'btn-playing' : 'btn-secondary'}`}
                            disabled={isBusy}
                            onClick={() => handlePlay(item)}
                          >
                            <Play size={13} />
                            <span>{isPlaying ? 'Ouvindo' : 'Ouvir'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            disabled={isBusy}
                            onClick={() => handleDownloadSingle(item)}
                          >
                            <Download size={13} />
                            <span>Baixar</span>
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm btn-icon"
                            disabled={isBusy}
                            title="Renomear arquivo ou mover de pasta"
                            onClick={() =>
                              setEditModal({
                                submission: item,
                                newBaseName: stripFileExtension(item.download_filename),
                                newLocation: item.location || allLocations[0] || ''
                              })
                            }
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm btn-icon"
                            disabled={isBusy}
                            title="Excluir envio"
                            onClick={() => handleDelete(item)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {filteredSubmissions.length === 0 && (
            <div className="empty-state">
              <h3>Nenhuma música encontrada</h3>
              <p>Compartilhe o link do formulário com os formandos ou altere o filtro de pasta.</p>
            </div>
          )}
        </section>
      </main>

      {/* Player fixo inferior */}
      {activeAudio && (
        <div className="player-bar">
          <div className="player-info">
            <div className="player-title">
              {activeAudio.submission.location} / {activeAudio.submission.download_filename}
            </div>
            <div className="player-subtitle">
              {activeAudio.submission.student_name} • {activeAudio.submission.phone}
              {normalizeStartTimeDisplay(activeAudio.submission.start_time)
                ? ` • Início: ${normalizeStartTimeDisplay(activeAudio.submission.start_time)}`
                : ''}
            </div>
          </div>
          {normalizeStartTimeDisplay(activeAudio.submission.start_time) && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                const parsed = parseStartTimeInput(
                  normalizeStartTimeDisplay(activeAudio.submission.start_time)
                );
                if (parsed.valid && audioRef.current) {
                  audioRef.current.currentTime = parsed.seconds;
                  audioRef.current.play().catch(() => {});
                }
              }}
            >
              <Scissors size={13} />
              <span>Ir para {normalizeStartTimeDisplay(activeAudio.submission.start_time)}</span>
            </button>
          )}
          <audio ref={audioRef} className="player-audio" src={activeAudio.url} controls />
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            aria-label="Fechar player"
            onClick={closePlayer}
          >
            <X size={18} />
          </button>
        </div>
      )}

      {/* Modal para encerrar envios / personalizar mensagem */}
      {closeModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={handleConfirmCloseSubmissions}>
            <h3>{submissionsOpen ? 'Encerrar recebimento de músicas' : 'Editar mensagem de encerramento'}</h3>
            <p style={{ margin: '0 0 16px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              Enquanto o formulário estiver encerrado, novos envios serão bloqueados (inclusive no
              servidor) e os alunos verão o aviso <strong>"Prazo de envio encerrado"</strong>.
            </p>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="closedMessageInput">
                <span>Mensagem exibida aos formandos</span>
              </label>
              <textarea
                id="closedMessageInput"
                rows={3}
                className="input-control"
                maxLength={300}
                value={draftClosedMessage}
                onChange={(e) => setDraftClosedMessage(e.target.value)}
                placeholder="Ex.: O prazo para envio das músicas foi encerrado pela comissão de formatura."
              />
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setCloseModalOpen(false)}
                disabled={savingStatus}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-danger btn-sm" disabled={savingStatus}>
                {savingStatus
                  ? 'Salvando...'
                  : submissionsOpen
                    ? 'Confirmar Encerramento'
                    : 'Salvar Mensagem'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal de edição (renomear e/ou mover de pasta) */}
      {editModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <form className="modal-card" onSubmit={handleConfirmEdit}>
            <h3>Editar arquivo / pasta</h3>
            <p style={{ margin: '0 0 16px', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>
              A extensão original (
              <strong>{getFileExtension(editModal.submission.download_filename) || '.mp3'}</strong>)
              será mantida e o arquivo será atualizado no Google Drive e na Planilha.
            </p>

            <div className="field-group">
              <label className="field-label" htmlFor="editLocation">
                <span>Pasta (Local)</span>
              </label>
              <select
                id="editLocation"
                className="input-control"
                value={editModal.newLocation}
                onChange={(e) =>
                  setEditModal((prev) => ({ ...prev, newLocation: e.target.value }))
                }
              >
                {allLocations.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div className="field-group" style={{ marginBottom: 0 }}>
              <label className="field-label" htmlFor="editBaseName">
                <span>Nome do arquivo (sem extensão)</span>
              </label>
              <input
                id="editBaseName"
                type="text"
                className="input-control"
                maxLength={120}
                value={editModal.newBaseName}
                onChange={(e) =>
                  setEditModal((prev) => ({ ...prev, newBaseName: e.target.value }))
                }
                autoFocus
                required
              />
            </div>

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setEditModal(null)}
                disabled={savingEdit}
              >
                Cancelar
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={savingEdit}>
                {savingEdit ? 'Salvando...' : 'Salvar alterações'}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
