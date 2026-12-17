/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  MapPin,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import {
  GMB_CHECKLIST_STEPS,
  GMB_SERVICE_TIERS,
  GMB_STATUS_META,
  GmbServiceRequestRecord,
  GmbServiceStatus,
  updateGmbServiceRequestByAdmin,
} from '../../services/gmbServiceRequests';
import { useFirebase } from '../../contexts/FirebaseContext';

interface AdminGmbRequestsSectionProps {
  requests: GmbServiceRequestRecord[];
  onRefresh: () => Promise<void> | void;
  onNotifyToast: (msg: string) => void;
}

export const AdminGmbRequestsSection: React.FC<AdminGmbRequestsSectionProps> = ({
  requests,
  onRefresh,
  onNotifyToast,
}) => {
  const { isAdmin } = useFirebase();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | GmbServiceStatus>('all');
  const [expandedSeoId, setExpandedSeoId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Per-card local edits before saving
  const [drafts, setDrafts] = useState<
    Record<string, { status: GmbServiceStatus; googleMapsUrl: string; adminNotes: string }>
  >({});

  const getDraft = (req: GmbServiceRequestRecord) =>
    drafts[req.id] || {
      status: req.status,
      googleMapsUrl: req.googleMapsUrl || '',
      adminNotes: req.adminNotes || '',
    };

  const updateDraft = (
    id: string,
    req: GmbServiceRequestRecord,
    patch: Partial<{ status: GmbServiceStatus; googleMapsUrl: string; adminNotes: string }>
  ) => {
    const current = getDraft(req);
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...current, ...patch },
    }));
  };

  const filteredRequests = useMemo(() => {
    return requests.filter((req) => {
      if (statusFilter !== 'all' && req.status !== statusFilter) return false;
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        req.businessName.toLowerCase().includes(q) ||
        req.ownerName.toLowerCase().includes(q) ||
        req.cityRegion.toLowerCase().includes(q) ||
        req.googleEmail.toLowerCase().includes(q) ||
        req.category.toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, searchTerm]);

  const counts = useMemo(() => {
    return {
      total: requests.length,
      pendingOrProgress: requests.filter(
        (r) => r.status === 'requested' || r.status === 'in_progress'
      ).length,
      awaitingVerification: requests.filter((r) => r.status === 'awaiting_verification').length,
      published: requests.filter((r) => r.status === 'published').length,
    };
  }, [requests]);

  const handleSave = async (req: GmbServiceRequestRecord) => {
    const draft = getDraft(req);
    setSavingId(req.id);
    try {
      await updateGmbServiceRequestByAdmin(
        req.id,
        {
          status: draft.status,
          googleMapsUrl: draft.googleMapsUrl,
          adminNotes: draft.adminNotes,
        },
        isAdmin
      );
      await onRefresh();
      onNotifyToast(
        `Solicitação de "${req.businessName}" atualizada para "${GMB_STATUS_META[draft.status].label}".`
      );
    } catch (error) {
      console.error('Erro ao atualizar solicitação GMB no Admin:', error);
      onNotifyToast('Erro ao salvar atualização no Firestore. Verifique sua permissão de Admin.');
    } finally {
      setSavingId(null);
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
      onNotifyToast('Fila de Google Meu Negócio sincronizada.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    onNotifyToast(`${label} copiado!`);
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-3xl p-5 border border-slate-200 space-y-1">
          <span className="text-xs font-bold text-slate-500 block">Total de Solicitações</span>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono tabular-nums">
            {counts.total}
          </div>
          <span className="text-[11px] text-slate-400 block">Integrado ao painel do lojista</span>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 space-y-1">
          <span className="text-xs font-bold text-slate-500 block">Em Fila / Em Criação</span>
          <div className="text-2xl sm:text-3xl font-black text-amber-600 font-mono tabular-nums">
            {counts.pendingOrProgress}
          </div>
          <span className="text-[11px] text-slate-400 block">Ações da equipe Guiaponto</span>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 space-y-1">
          <span className="text-xs font-bold text-slate-500 block">Aguardando Verificação</span>
          <div className="text-2xl sm:text-3xl font-black text-indigo-600 font-mono tabular-nums">
            {counts.awaitingVerification}
          </div>
          <span className="text-[11px] text-slate-400 block">Vídeo / SMS do Google</span>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 space-y-1">
          <span className="text-xs font-bold text-slate-500 block">Publicados no Maps</span>
          <div className="text-2xl sm:text-3xl font-black text-emerald-600 font-mono tabular-nums">
            {counts.published}
          </div>
          <span className="text-[11px] text-slate-400 block">Com link entregue ao lojista</span>
        </div>
      </div>

      {/* Filters Bar */}
      <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por empresa, responsável, e-mail Google ou bairro..."
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | GmbServiceStatus)}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 cursor-pointer"
          >
            <option value="all">Todos os status</option>
            <option value="requested">Solicitado</option>
            <option value="in_progress">Em Criação</option>
            <option value="awaiting_verification">Aguardando Verificação Google</option>
            <option value="published">Publicado no Maps</option>
            <option value="cancelled">Cancelado</option>
          </select>

          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleManualRefresh()}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-2 cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Atualizar Fila</span>
          </button>
        </div>
      </div>

      {/* Requests Queue */}
      {filteredRequests.length === 0 ? (
        <div className="bg-white rounded-3xl p-10 border border-slate-200 text-center space-y-2">
          <MapPin className="w-8 h-8 text-slate-400 mx-auto" />
          <h4 className="text-sm font-black text-slate-900">
            Nenhuma solicitação encontrada para este filtro
          </h4>
          <p className="text-xs text-slate-500">
            Quando um lojista solicitar a criação no Google Meu Negócio pelo painel, o pedido aparecerá aqui instantaneamente.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const draft = getDraft(req);
            const tierInfo = GMB_SERVICE_TIERS.find((t) => t.id === req.serviceMode);
            const statusMeta = GMB_STATUS_META[req.status];
            const isSeoOpen = expandedSeoId === req.id;

            return (
              <div
                key={req.id}
                className="bg-white rounded-3xl p-5 sm:p-7 border border-slate-200 space-y-5"
              >
                <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4 border-b border-slate-100 pb-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${statusMeta.badgeClass}`}
                      >
                        {statusMeta.label}
                      </span>
                      <span className="font-bold text-slate-700">
                        {tierInfo?.name || req.serviceMode}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="font-mono text-[11px] text-slate-500">
                        {tierInfo?.priceLabel}
                      </span>
                      <span className="text-slate-400">·</span>
                      <span className="text-[11px] text-slate-500 tabular-nums">
                        Checklist {req.checklistDone.length}/{GMB_CHECKLIST_STEPS.length}
                      </span>
                    </div>

                    <h3 className="text-base sm:text-lg font-black text-slate-900">
                      {req.businessName}
                    </h3>

                    <div className="text-xs text-slate-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>{req.category}</span>
                      <span>·</span>
                      <span>{req.cityRegion}</span>
                      <span>·</span>
                      <span>Responsável: {req.ownerName}</span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setExpandedSeoId(isSeoOpen ? null : req.id)}
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#FE3A18]" />
                      <span>{isSeoOpen ? 'Ocultar Kit SEO' : 'Ver Kit SEO Pré-Gerado'}</span>
                    </button>

                    <a
                      href="https://business.google.com/create"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[38px] px-3.5 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold text-xs flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Abrir Google Business</span>
                    </a>
                  </div>
                </div>

                {/* Operational Details Grid */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs bg-slate-50 rounded-2xl p-4 border border-slate-200/70">
                  <div>
                    <span className="text-[10px] font-black uppercase text-slate-400 block">
                      Conta Google & WhatsApp
                    </span>
                    <div className="font-bold text-slate-900 mt-0.5 break-all">
                      {req.googleEmail}
                    </div>
                    <div className="text-slate-600">{req.whatsapp}</div>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase text-slate-400 block">
                      Endereço & Horário
                    </span>
                    <div className="font-semibold text-slate-800 mt-0.5">{req.address}</div>
                    <div className="text-slate-500">{req.openingHours}</div>
                  </div>

                  <div>
                    <span className="text-[10px] font-black uppercase text-slate-400 block">
                      Situação Atual no Google
                    </span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {req.hasExistingProfile === 'yes'
                        ? 'Já possui perfil (Vincular/Otimizar)'
                        : 'Novo perfil (Criar do zero)'}
                    </div>
                    {req.existingProfileUrl && (
                      <a
                        href={req.existingProfileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-indigo-600 hover:underline text-[11px] font-semibold inline-block mt-0.5"
                      >
                        Abrir ficha atual →
                      </a>
                    )}
                  </div>
                </div>

                {req.notes && (
                  <div className="text-xs text-slate-700 bg-amber-50/60 border border-amber-200/70 rounded-2xl p-3.5">
                    <span className="font-black text-amber-900">Observação do lojista: </span>
                    {req.notes}
                  </div>
                )}

                {/* Expandable Pre-generated SEO Kit */}
                {isSeoOpen && (
                  <div className="rounded-2xl bg-slate-950 text-slate-100 p-4 sm:p-5 space-y-3 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                      <span className="font-black text-emerald-400">
                        Kit SEO Pré-Gerado Pronto para Publicação
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopy(
                            `Título: ${req.seoTitle}\nDescrição: ${req.seoDescription}\nPalavras-chave: ${req.seoKeywords.join(', ')}`,
                            'Kit SEO completo'
                          )
                        }
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-[11px] flex items-center gap-1.5 cursor-pointer"
                      >
                        <ClipboardCopy className="w-3.5 h-3.5" />
                        <span>Copiar Tudo</span>
                      </button>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Título SEO
                      </span>
                      <p className="font-bold text-white mt-0.5">{req.seoTitle}</p>
                    </div>

                    <div>
                      <span className="text-[10px] uppercase font-bold text-slate-400 block">
                        Descrição Google ({req.seoDescription.length}/750 chars)
                      </span>
                      <p className="text-slate-300 leading-relaxed mt-0.5">{req.seoDescription}</p>
                    </div>

                    {req.seoKeywords.length > 0 && (
                      <div>
                        <span className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                          Palavras-Chave Locais
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {req.seoKeywords.map((kw, idx) => (
                            <span
                              key={idx}
                              className="px-2.5 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] text-slate-200"
                            >
                              {kw}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Admin Workflow Update Controls */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-2 border-t border-slate-100 items-end">
                  <div className="lg:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Etapa do Atendimento
                    </label>
                    <select
                      value={draft.status}
                      onChange={(e) =>
                        updateDraft(req.id, req, {
                          status: e.target.value as GmbServiceStatus,
                        })
                      }
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-900"
                    >
                      <option value="requested">Solicitado</option>
                      <option value="in_progress">Em Criação</option>
                      <option value="awaiting_verification">Aguardando Verificação Google</option>
                      <option value="published">Publicado no Maps</option>
                      <option value="cancelled">Cancelado</option>
                    </select>
                  </div>

                  <div className="lg:col-span-4">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Link Publicado no Google Maps (entregue ao lojista)
                    </label>
                    <input
                      type="url"
                      value={draft.googleMapsUrl}
                      onChange={(e) =>
                        updateDraft(req.id, req, { googleMapsUrl: e.target.value })
                      }
                      placeholder="https://maps.google.com/?q=..."
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                    />
                  </div>

                  <div className="lg:col-span-3">
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      Notas da Equipe para o Lojista
                    </label>
                    <input
                      type="text"
                      value={draft.adminNotes}
                      onChange={(e) =>
                        updateDraft(req.id, req, { adminNotes: e.target.value })
                      }
                      placeholder="Ex: Ficha enviada; aguardando vídeo..."
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-900"
                    />
                  </div>

                  <div className="lg:col-span-2">
                    <button
                      type="button"
                      disabled={savingId === req.id}
                      onClick={() => void handleSave(req)}
                      className="w-full min-h-[40px] px-4 py-2 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-60 text-white font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{savingId === req.id ? 'Salvando...' : 'Atualizar'}</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
