/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  ExternalLink,
  Globe,
  MapPin,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Store,
} from 'lucide-react';
import {
  createGmbServiceRequest,
  generatePrebuiltGmbSeoKit,
  GMB_CHECKLIST_STEPS,
  GMB_CHECKLIST_STORAGE_KEY,
  GMB_SERVICE_TIERS,
  GMB_STATUS_META,
  GMB_UPDATED_EVENT,
  GmbPrebuiltSeoKit,
  GmbServiceRequestRecord,
  GmbServiceTier,
  listMyGmbServiceRequests,
  updateMerchantGmbChecklistAndKit,
} from '../../services/gmbServiceRequests';

interface GoogleBusinessServiceTabProps {
  isDarkMode?: boolean;
  businessName: string;
  ownerName: string;
  contactEmail: string;
  whatsapp: string;
  category: string;
  address: string;
  cityRegion: string;
  bioOrDescription?: string;
  topAdTitle?: string;
  seoKeywords?: string[];
  onAwardXp?: (amount: number, reason: string) => void;
  onOpenAdminPanel?: () => void;
}

type GmbSubView = 'service' | 'seo_kit' | 'checklist';

export const GoogleBusinessServiceTab: React.FC<GoogleBusinessServiceTabProps> = ({
  isDarkMode = false,
  businessName,
  ownerName,
  contactEmail,
  whatsapp,
  category,
  address,
  cityRegion,
  bioOrDescription,
  topAdTitle,
  seoKeywords,
  onAwardXp,
  onOpenAdminPanel,
}) => {
  const [subView, setSubView] = useState<GmbSubView>('service');
  const [requests, setRequests] = useState<GmbServiceRequestRecord[]>([]);
  const [loadingRequests, setLoadingRequests] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Pre-generated SEO Kit state
  const initialKit = useMemo(
    () =>
      generatePrebuiltGmbSeoKit({
        businessName,
        category,
        address,
        cityRegion,
        whatsapp,
        bioOrDescription,
        topAdTitle,
        seoKeywords,
      }),
    [businessName, category, address, cityRegion, whatsapp, bioOrDescription, topAdTitle, seoKeywords]
  );

  const [seoKit, setSeoKit] = useState<GmbPrebuiltSeoKit>(initialKit);
  const [newKwInput, setNewKwInput] = useState('');

  // Guided Checklist persisted locally & synced to active request
  const [checklistDone, setChecklistDone] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(GMB_CHECKLIST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.map(String);
      }
    } catch {
      // ignore
    }
    return ['name_standard', 'description_seo'];
  });

  // Service Request Form State
  const [selectedTier, setSelectedTier] = useState<GmbServiceTier>('criacao_assistida');
  const [hasExistingProfile, setHasExistingProfile] = useState<'no' | 'yes'>('no');
  const [formBusinessName, setFormBusinessName] = useState(businessName || '');
  const [formOwnerName, setFormOwnerName] = useState(ownerName || '');
  const [formWhatsapp, setFormWhatsapp] = useState(whatsapp || '');
  const [formGoogleEmail, setFormGoogleEmail] = useState(contactEmail || '');
  const [formCityRegion, setFormCityRegion] = useState(cityRegion || 'São Paulo - SP');
  const [formAddress, setFormAddress] = useState(address || '');
  const [formCategory, setFormCategory] = useState(category || 'Serviços Profissionais & B2B');
  const [formOpeningHours, setFormOpeningHours] = useState(
    'Seg a Sex 08:30–18:30 · Sáb 09:00–13:00'
  );
  const [formExistingUrl, setFormExistingUrl] = useState('');
  const [formNotes, setFormNotes] = useState('');

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4500);
  };

  const refreshRequests = async () => {
    setLoadingRequests(true);
    try {
      const list = await listMyGmbServiceRequests(businessName);
      setRequests(list);
      if (list[0]?.checklistDone?.length) {
        setChecklistDone(list[0].checklistDone);
      }
    } finally {
      setLoadingRequests(false);
    }
  };

  useEffect(() => {
    void refreshRequests();
    const handler = () => {
      void refreshRequests();
    };
    window.addEventListener(GMB_UPDATED_EVENT, handler);
    return () => window.removeEventListener(GMB_UPDATED_EVENT, handler);
  }, [businessName]);

  const activeRequest = requests[0] || null;
  const checklistPct = Math.round((checklistDone.length / GMB_CHECKLIST_STEPS.length) * 100);

  const handleRegenerateSeoKit = () => {
    const fresh = generatePrebuiltGmbSeoKit({
      businessName: formBusinessName || businessName,
      category: formCategory || category,
      address: formAddress || address,
      cityRegion: formCityRegion || cityRegion,
      whatsapp: formWhatsapp || whatsapp,
      openingHours: formOpeningHours,
      bioOrDescription,
      topAdTitle,
      seoKeywords,
    });
    setSeoKit(fresh);
    showToast('Kit SEO pré-gerado atualizado com os dados do seu anúncio e perfil!');
  };

  const handleCopyText = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    showToast(`${label} copiado para a área de transferência!`);
  };

  const handleCopyFullKit = () => {
    const fullText = [
      `=== KIT SEO GOOGLE MEU NEGÓCIO — ${seoKit.officialName} ===`,
      `Nome Oficial: ${seoKit.officialName}`,
      `Categoria Principal: ${seoKit.primaryCategory}`,
      `Categorias Secundárias: ${seoKit.secondaryCategories.join(', ')}`,
      `Cidade / Região: ${seoKit.cityRegion}`,
      `Endereço: ${seoKit.address}`,
      `Horário: ${seoKit.openingHours}`,
      `WhatsApp Comercial: ${seoKit.whatsappCta}`,
      `Título SEO: ${seoKit.seoTitle}`,
      `Descrição Otimizada (${seoKit.googleDescription.length}/750 chars):\n${seoKit.googleDescription}`,
      `Palavras-Chave Locais: ${seoKit.seoKeywords.join(', ')}`,
    ].join('\n\n');
    navigator.clipboard.writeText(fullText);
    onAwardXp?.(40, 'Cópia do Kit SEO Google Meu Negócio');
    showToast('Kit SEO completo copiado (.txt)!');
  };

  const handleToggleChecklistItem = async (stepId: string) => {
    const next = checklistDone.includes(stepId)
      ? checklistDone.filter((id) => id !== stepId)
      : [...checklistDone, stepId];
    setChecklistDone(next);
    try {
      localStorage.setItem(GMB_CHECKLIST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    if (!checklistDone.includes(stepId)) {
      onAwardXp?.(25, 'Progresso no Checklist Google Meu Negócio');
    }
    if (activeRequest && activeRequest.status !== 'published' && activeRequest.status !== 'cancelled') {
      await updateMerchantGmbChecklistAndKit(activeRequest.id, {
        checklistDone: next,
        seoTitle: seoKit.seoTitle,
        seoDescription: seoKit.googleDescription,
        seoKeywords: seoKit.seoKeywords,
      });
    }
  };

  const handleAddKeyword = () => {
    const val = newKwInput.trim();
    if (!val || seoKit.seoKeywords.includes(val) || seoKit.seoKeywords.length >= 12) return;
    setSeoKit((prev) => ({
      ...prev,
      seoKeywords: [...prev.seoKeywords, val],
    }));
    setNewKwInput('');
  };

  const handleRemoveKeyword = (idx: number) => {
    setSeoKit((prev) => ({
      ...prev,
      seoKeywords: prev.seoKeywords.filter((_, i) => i !== idx),
    }));
  };

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formBusinessName.trim() || !formGoogleEmail.trim() || !formWhatsapp.trim()) {
      showToast('Preencha Nome da Empresa, WhatsApp e E-mail da Conta Google.');
      return;
    }
    setSubmitting(true);
    try {
      const { record, syncedToFirestore } = await createGmbServiceRequest({
        businessName: formBusinessName,
        ownerName: formOwnerName,
        contactEmail: contactEmail || formGoogleEmail,
        whatsapp: formWhatsapp,
        googleEmail: formGoogleEmail,
        cityRegion: formCityRegion,
        address: formAddress,
        category: formCategory,
        openingHours: formOpeningHours,
        serviceMode: selectedTier,
        hasExistingProfile,
        existingProfileUrl: hasExistingProfile === 'yes' ? formExistingUrl : undefined,
        seoTitle: seoKit.seoTitle,
        seoDescription: seoKit.googleDescription,
        seoKeywords: seoKit.seoKeywords,
        checklistDone,
        notes: formNotes,
      });

      setRequests((prev) => [record, ...prev.filter((r) => r.id !== record.id)]);
      onAwardXp?.(150, 'Solicitação de Perfil Google Meu Negócio');
      showToast(
        syncedToFirestore
          ? 'Solicitação registrada e enviada ao Painel Admin em tempo real!'
          : 'Solicitação registrada no painel e na fila do Admin Master!'
      );
      setFormNotes('');
    } catch (error) {
      console.error('Erro ao enviar solicitação GMB:', error);
      showToast('Não foi possível registrar agora. Verifique os dados e tente novamente.');
    } finally {
      setSubmitting(false);
    }
  };

  const surfaceClass = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/80 text-slate-900';

  const mutedTextClass = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const inputClass = isDarkMode
    ? 'w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-700 text-slate-100 text-sm focus:border-[#FE3A18] focus:outline-none'
    : 'w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none';

  const timelineSteps = [
    { key: 'requested', label: 'Solicitado' },
    { key: 'in_progress', label: 'Em Criação' },
    { key: 'awaiting_verification', label: 'Verificação Google' },
    { key: 'published', label: 'Publicado no Maps' },
  ];

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Toast Notification */}
      {toastMsg && (
        <div className="p-3.5 rounded-2xl bg-emerald-600 text-white text-xs sm:text-sm font-bold flex items-center justify-between gap-3 shadow-lg">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{toastMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setToastMsg(null)}
            className="text-white/80 hover:text-white text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Hero Header */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 rounded-3xl p-5 sm:p-8 text-white border border-emerald-500/25 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-4 min-w-0">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-emerald-500 text-slate-950 flex items-center justify-center font-black shrink-0 shadow-lg">
              <MapPin className="w-6 h-6 sm:w-7 sm:h-7" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="text-xs font-semibold text-emerald-300">
                Serviço Opcional · Google Perfil da Empresa & Maps
              </div>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                Presença no Google Meu Negócio & Google Maps
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 max-w-2xl leading-relaxed">
                Leve sua empresa para as buscas locais do Google e Google Maps. Use gratuitamente o{' '}
                <strong className="text-white">Kit SEO Pré-Gerado + Checklist</strong> ou solicite o{' '}
                <strong className="text-emerald-300">Serviço Assistido</strong> integrado à equipe Guiaponto.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="https://business.google.com/create"
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-xs flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-4 h-4 shrink-0" />
              <span>Portal Oficial Google</span>
            </a>
            {onOpenAdminPanel && (
              <button
                type="button"
                onClick={onOpenAdminPanel}
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
              >
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>Ver Fila no Admin</span>
              </button>
            )}
          </div>
        </div>

        {/* Sub-navigation Tabs */}
        <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-white/10">
          {[
            { id: 'service', label: '1. Solicitar Serviço / Status', icon: Send },
            { id: 'seo_kit', label: '2. Kit SEO Pré-Gerado', icon: Sparkles },
            {
              id: 'checklist',
              label: `3. Checklist Guiado (${checklistDone.length}/${GMB_CHECKLIST_STEPS.length})`,
              icon: CheckCircle2,
            },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = subView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubView(tab.id as GmbSubView)}
                className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-extrabold flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[#FE3A18] text-white shadow-md'
                    : 'bg-white/5 hover:bg-white/15 text-slate-300'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Live Request Tracker (Shown whenever the merchant has an active/past request) */}
      {!loadingRequests && activeRequest && (
        <div className={`rounded-3xl p-5 sm:p-6 border space-y-4 ${surfaceClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/60 dark:border-slate-800 pb-4">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-black uppercase tracking-wider text-slate-400">
                  Solicitação #{activeRequest.id.slice(-8)}
                </span>
                <span className="text-slate-400">·</span>
                <span className="font-semibold">
                  {GMB_SERVICE_TIERS.find((t) => t.id === activeRequest.serviceMode)?.name}
                </span>
                <span className="text-slate-400">·</span>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-black border ${
                    GMB_STATUS_META[activeRequest.status].badgeClass
                  }`}
                >
                  {GMB_STATUS_META[activeRequest.status].label}
                </span>
              </div>
              <h3 className="text-base sm:text-lg font-black truncate">
                {activeRequest.businessName} — {activeRequest.cityRegion}
              </h3>
              <p className={`text-xs ${mutedTextClass}`}>
                {GMB_STATUS_META[activeRequest.status].description}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void refreshRequests()}
                className={`min-h-[40px] px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Atualizar</span>
              </button>

              {activeRequest.googleMapsUrl && (
                <a
                  href={activeRequest.googleMapsUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 whitespace-nowrap"
                >
                  <MapPin className="w-3.5 h-3.5" />
                  <span>Abrir no Google Maps</span>
                </a>
              )}
            </div>
          </div>

          {/* 4-Step Horizontal Progress */}
          {activeRequest.status !== 'cancelled' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {timelineSteps.map((step, idx) => {
                const currentIdx = GMB_STATUS_META[activeRequest.status].stepIndex;
                const completed = idx <= currentIdx;
                return (
                  <div
                    key={step.key}
                    className={`p-3 rounded-2xl border text-xs flex items-center gap-2.5 ${
                      completed
                        ? isDarkMode
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                          : 'bg-emerald-50 border-emerald-200 text-emerald-800'
                        : isDarkMode
                        ? 'bg-slate-950/60 border-slate-800 text-slate-500'
                        : 'bg-slate-50 border-slate-200 text-slate-400'
                    }`}
                  >
                    <div
                      className={`w-6 h-6 rounded-full flex items-center justify-center font-black text-[11px] shrink-0 tabular-nums ${
                        completed ? 'bg-emerald-500 text-slate-950' : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {completed ? <Check className="w-3.5 h-3.5" /> : idx + 1}
                    </div>
                    <span className="font-bold leading-tight">{step.label}</span>
                  </div>
                );
              })}
            </div>
          )}

          {activeRequest.adminNotes && (
            <div
              className={`p-3.5 rounded-2xl border text-xs leading-relaxed ${
                isDarkMode
                  ? 'bg-indigo-950/40 border-indigo-500/30 text-indigo-200'
                  : 'bg-indigo-50 border-indigo-200 text-indigo-900'
              }`}
            >
              <span className="font-black block mb-0.5">Retorno da Equipe Guiaponto:</span>
              {activeRequest.adminNotes}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 1: REQUEST SERVICE */}
      {subView === 'service' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Tier Selector */}
          <div className="lg:col-span-5 space-y-4">
            <div className={`rounded-3xl p-5 sm:p-6 border space-y-4 ${surfaceClass}`}>
              <div>
                <h3 className="text-base font-black">Escolha a Modalidade Opcional</h3>
                <p className={`text-xs mt-1 ${mutedTextClass}`}>
                  Selecione como deseja ativar o perfil da sua empresa no Google.
                </p>
              </div>

              <div className="space-y-3">
                {GMB_SERVICE_TIERS.map((tier) => {
                  const selected = selectedTier === tier.id;
                  return (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => setSelectedTier(tier.id)}
                      className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer space-y-2 ${
                        selected
                          ? isDarkMode
                            ? 'border-[#FE3A18] bg-[#FE3A18]/10'
                            : 'border-[#FE3A18] bg-rose-50/50'
                          : isDarkMode
                          ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                          : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-black text-sm">{tier.name}</span>
                            {tier.recommended && (
                              <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-[#FE3A18] text-white">
                                Mais Pedido
                              </span>
                            )}
                          </div>
                          <span className={`text-[11px] font-semibold ${mutedTextClass}`}>
                            {tier.billingNote} · Prazo: {tier.turnaround}
                          </span>
                        </div>
                        <span className="font-black text-sm text-emerald-600 tabular-nums shrink-0">
                          {tier.priceLabel}
                        </span>
                      </div>
                      <p className={`text-xs leading-relaxed ${mutedTextClass}`}>{tier.summary}</p>
                      <ul className="space-y-1 pt-1">
                        {tier.features.map((feat, idx) => (
                          <li key={idx} className="text-[11px] flex items-start gap-1.5">
                            <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Integrated Request Form */}
          <div className="lg:col-span-7">
            <form
              onSubmit={handleSubmitRequest}
              className={`rounded-3xl p-5 sm:p-7 border space-y-5 ${surfaceClass}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-4">
                <div>
                  <h3 className="text-base sm:text-lg font-black">
                    Solicitar Criação / Integração no Google
                  </h3>
                  <p className={`text-xs mt-0.5 ${mutedTextClass}`}>
                    Dados pré-preenchidos do seu cadastro · Enviado direto para a fila do Painel Admin.
                  </p>
                </div>
                <span className="text-xs font-bold text-emerald-600 tabular-nums">
                  +150 XP ao enviar
                </span>
              </div>

              {/* Existing Profile Toggle */}
              <div className="space-y-2">
                <label className="block text-xs font-bold">
                  Sua empresa já possui ficha no Google Meu Negócio?
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setHasExistingProfile('no')}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-bold text-left cursor-pointer transition-all ${
                      hasExistingProfile === 'no'
                        ? 'border-[#FE3A18] bg-[#FE3A18]/10 text-[#FE3A18]'
                        : isDarkMode
                        ? 'border-slate-700 bg-slate-950 text-slate-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    Não tenho perfil ainda (Criar do zero)
                  </button>
                  <button
                    type="button"
                    onClick={() => setHasExistingProfile('yes')}
                    className={`min-h-[44px] px-4 py-2.5 rounded-xl border text-xs font-bold text-left cursor-pointer transition-all ${
                      hasExistingProfile === 'yes'
                        ? 'border-[#FE3A18] bg-[#FE3A18]/10 text-[#FE3A18]'
                        : isDarkMode
                        ? 'border-slate-700 bg-slate-950 text-slate-300'
                        : 'border-slate-200 bg-slate-50 text-slate-700'
                    }`}
                  >
                    Já tenho ficha e quero vincular / otimizar
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1.5">
                    Nome Comercial da Empresa *
                  </label>
                  <input
                    type="text"
                    required
                    value={formBusinessName}
                    onChange={(e) => setFormBusinessName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">Responsável *</label>
                  <input
                    type="text"
                    required
                    value={formOwnerName}
                    onChange={(e) => setFormOwnerName(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1.5">
                    E-mail Google do Proprietário *
                  </label>
                  <input
                    type="email"
                    required
                    value={formGoogleEmail}
                    onChange={(e) => setFormGoogleEmail(e.target.value)}
                    placeholder="suaempresa@gmail.com"
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">WhatsApp Comercial *</label>
                  <input
                    type="text"
                    required
                    value={formWhatsapp}
                    onChange={(e) => setFormWhatsapp(e.target.value)}
                    placeholder="(11) 99999-8888"
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1.5">Categoria Google *</label>
                  <input
                    type="text"
                    required
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">Bairro / Cidade *</label>
                  <input
                    type="text"
                    required
                    value={formCityRegion}
                    onChange={(e) => setFormCityRegion(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold mb-1.5">Endereço Completo *</label>
                  <input
                    type="text"
                    required
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold mb-1.5">
                    Horário de Funcionamento *
                  </label>
                  <input
                    type="text"
                    required
                    value={formOpeningHours}
                    onChange={(e) => setFormOpeningHours(e.target.value)}
                    className={inputClass}
                  />
                </div>
              </div>

              {hasExistingProfile === 'yes' && (
                <div>
                  <label className="block text-xs font-bold mb-1.5">
                    Link Atual no Google Maps / Pesquisa (opcional)
                  </label>
                  <input
                    type="url"
                    value={formExistingUrl}
                    onChange={(e) => setFormExistingUrl(e.target.value)}
                    placeholder="https://maps.google.com/?cid=..."
                    className={inputClass}
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-bold mb-1.5">
                  Observações ou Diferenciais para a Equipe (opcional)
                </label>
                <textarea
                  rows={3}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Ex: Atendemos em domicílio em toda a cidade e região metropolitana; queremos destaque para serviços de urgência..."
                  className={inputClass}
                />
              </div>

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <div className={`text-[11px] flex items-center gap-1.5 ${mutedTextClass}`}>
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Kit SEO pré-gerado ({seoKit.googleDescription.length} chars) será anexado automaticamente.
                  </span>
                </div>
                <button
                  type="submit"
                  disabled={submitting}
                  className="min-h-[44px] px-6 py-3 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-60 text-white font-black text-xs shadow-lg flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>
                    {submitting
                      ? 'Enviando Solicitação...'
                      : selectedTier === 'kit_gratuito'
                      ? 'Registrar Autoimplantação no Painel'
                      : 'Solicitar Serviço ao Painel Admin'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUBVIEW 2: PRE-GENERATED SEO KIT */}
      {subView === 'seo_kit' && (
        <div className={`rounded-3xl p-5 sm:p-7 border space-y-6 ${surfaceClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-black flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#FE3A18]" />
                <span>Kit SEO Pré-Gerado para Google Perfil da Empresa</span>
              </h3>
              <p className={`text-xs mt-1 ${mutedTextClass}`}>
                Texto padronizado nas regras do Google Meu Negócio (até 750 caracteres, sem links nem spam) pronto para colar.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleRegenerateSeoKit}
                className={`min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 cursor-pointer ${
                  isDarkMode
                    ? 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100'
                }`}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sincronizar com Meu Perfil</span>
              </button>
              <button
                type="button"
                onClick={handleCopyFullKit}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <ClipboardCopy className="w-3.5 h-3.5" />
                <span>Copiar Kit Completo</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold">Nome Oficial na Ficha Google</label>
                <button
                  type="button"
                  onClick={() => handleCopyText(seoKit.officialName, 'Nome oficial')}
                  className="text-[11px] font-bold text-[#FE3A18] hover:underline cursor-pointer"
                >
                  Copiar
                </button>
              </div>
              <input
                type="text"
                value={seoKit.officialName}
                onChange={(e) => setSeoKit((p) => ({ ...p, officialName: e.target.value }))}
                className={inputClass}
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold">Categoria Principal Google</label>
                <button
                  type="button"
                  onClick={() => handleCopyText(seoKit.primaryCategory, 'Categoria principal')}
                  className="text-[11px] font-bold text-[#FE3A18] hover:underline cursor-pointer"
                >
                  Copiar
                </button>
              </div>
              <input
                type="text"
                value={seoKit.primaryCategory}
                onChange={(e) => setSeoKit((p) => ({ ...p, primaryCategory: e.target.value }))}
                className={inputClass}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold">Título SEO Sugerido</label>
              <span className={`text-[11px] font-mono tabular-nums ${mutedTextClass}`}>
                {seoKit.seoTitle.length}/160 chars
              </span>
            </div>
            <input
              type="text"
              maxLength={160}
              value={seoKit.seoTitle}
              onChange={(e) => setSeoKit((p) => ({ ...p, seoTitle: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold">
                Descrição da Empresa para o Google Meu Negócio
              </label>
              <div className="flex items-center gap-3">
                <span
                  className={`text-[11px] font-mono font-bold tabular-nums ${
                    seoKit.googleDescription.length > 750 ? 'text-rose-500' : 'text-emerald-600'
                  }`}
                >
                  {seoKit.googleDescription.length} / 750 caracteres
                </span>
                <button
                  type="button"
                  onClick={() => handleCopyText(seoKit.googleDescription, 'Descrição Google')}
                  className="text-[11px] font-bold text-[#FE3A18] hover:underline cursor-pointer"
                >
                  Copiar
                </button>
              </div>
            </div>
            <textarea
              rows={4}
              maxLength={750}
              value={seoKit.googleDescription}
              onChange={(e) => setSeoKit((p) => ({ ...p, googleDescription: e.target.value }))}
              className={inputClass}
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="block text-xs font-bold">Categorias Secundárias Sugeridas</label>
              <div className="flex flex-wrap gap-2">
                {seoKit.secondaryCategories.map((cat, idx) => (
                  <span
                    key={idx}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border ${
                      isDarkMode
                        ? 'bg-slate-950 border-slate-800 text-slate-200'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    {cat}
                  </span>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <label className="block text-xs font-bold">Palavras-Chave Locais (Maps Pack)</label>
              <div className="flex flex-wrap gap-1.5">
                {seoKit.seoKeywords.map((kw, idx) => (
                  <span
                    key={idx}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                      isDarkMode
                        ? 'bg-slate-950 border-slate-800 text-slate-200'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                    }`}
                  >
                    <span>{kw}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveKeyword(idx)}
                      className="text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
              <div className="flex gap-2 pt-1">
                <input
                  type="text"
                  value={newKwInput}
                  onChange={(e) => setNewKwInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddKeyword();
                    }
                  }}
                  placeholder="Adicionar palavra-chave local..."
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={handleAddKeyword}
                  className="px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer whitespace-nowrap"
                >
                  Adicionar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SUBVIEW 3: GUIDED CHECKLIST */}
      {subView === 'checklist' && (
        <div className={`rounded-3xl p-5 sm:p-7 border space-y-6 ${surfaceClass}`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200/70 dark:border-slate-800 pb-4">
            <div className="space-y-1">
              <h3 className="text-lg font-black flex items-center gap-2">
                <Store className="w-5 h-5 text-emerald-500" />
                <span>Checklist Guiado de Publicação & Verificação</span>
              </h3>
              <p className={`text-xs ${mutedTextClass}`}>
                Siga os 6 passos para evitar suspensão automática e aprovar seu perfil rápido no Google.
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="text-right">
                <div className="text-lg font-black text-emerald-600 tabular-nums">
                  {checklistPct}%
                </div>
                <div className={`text-[11px] font-semibold tabular-nums ${mutedTextClass}`}>
                  {checklistDone.length} de {GMB_CHECKLIST_STEPS.length} etapas
                </div>
              </div>
              <a
                href="https://business.google.com/create"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-black text-xs flex items-center gap-2 whitespace-nowrap"
              >
                <Globe className="w-4 h-4" />
                <span>Criar no Google Agora</span>
              </a>
            </div>
          </div>

          <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${checklistPct}%` }}
            />
          </div>

          <div className="space-y-3">
            {GMB_CHECKLIST_STEPS.map((step) => {
              const checked = checklistDone.includes(step.id);
              return (
                <button
                  key={step.id}
                  type="button"
                  onClick={() => void handleToggleChecklistItem(step.id)}
                  className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3.5 ${
                    checked
                      ? isDarkMode
                        ? 'bg-emerald-500/10 border-emerald-500/30'
                        : 'bg-emerald-50/70 border-emerald-200'
                      : isDarkMode
                      ? 'bg-slate-950/60 border-slate-800 hover:border-slate-700'
                      : 'bg-slate-50 border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div
                    className={`w-6 h-6 rounded-lg border flex items-center justify-center shrink-0 mt-0.5 transition-colors ${
                      checked
                        ? 'bg-emerald-500 border-emerald-500 text-slate-950'
                        : isDarkMode
                        ? 'border-slate-600 bg-slate-900'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="w-4 h-4 stroke-[3]" />}
                  </div>
                  <div className="space-y-1 min-w-0">
                    <div
                      className={`text-sm font-black ${
                        checked ? 'line-through opacity-80' : ''
                      }`}
                    >
                      {step.title}
                    </div>
                    <p className={`text-xs leading-relaxed ${mutedTextClass}`}>
                      {step.description}
                    </p>
                    <p className="text-[11px] font-semibold text-amber-600">
                      Dica Guiaponto: {step.tip}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
