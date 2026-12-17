/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  LayoutDashboard,
  Loader2,
  MousePointerClick,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Save,
  Send,
  X,
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';
import {
  FirestoreAdRecord,
  GUIAPONTO_DATA_SYNC_EVENT,
  getUserAdsFromFirestore,
  getUserBusinessesFromFirestore,
  saveBusinessToFirestore,
} from '../../services/firestoreSyncService';
import {
  UnifiedBusinessStatus,
  buildFriendlyBusinessUrl,
  getUnifiedFichaStatus,
  isPlaceholderBusinessName,
  normalizeOptionalWebsiteUrl,
  normalizeUnifiedBusinessStatus,
} from '../../utils/businessUrl';
import type {
  FirstAdDraftPayload,
  RegisteredBusinessProfile,
} from '../ui/RegisterBusinessModal';

interface HomeQuickAdDashboardProps {
  hasPaidPlan: boolean;
  registeredProfile?: RegisteredBusinessProfile | null;
  firstAdDraft?: FirstAdDraftPayload | null;
  onOpenFullDashboard: (tab?: 'overview' | 'ads') => void;
  onCreateFreeAd: () => void;
  onUpgradePlan: () => void;
  onViewAdInDirectory: (adInfo: {
    id?: string;
    title: string;
    name?: string;
    city?: string;
    category?: string;
  }) => void;
}

interface QuickFichaRecord {
  id: string;
  name: string;
  unitLabel?: string;
  publicPath?: string;
  category: string;
  subcategory?: string;
  description: string;
  city: string;
  neighborhood?: string;
  address?: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  whatsapp: string;
  website?: string;
  image?: string;
  gallery?: string[];
  rawStatus: UnifiedBusinessStatus;
  verified: boolean;
  clicks: number;
  impressions: number;
  createdAtLabel: string;
  plan?: string;
}

const MAX_NAME_LEN = 140;
const MAX_DESC_LEN = 1200;

function readFallbackLocalFicha(
  registeredProfile?: RegisteredBusinessProfile | null
): QuickFichaRecord | null {
  let profileDraft = registeredProfile || null;
  if (!profileDraft && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('guiaponto_registered_business');
      if (raw) {
        profileDraft = JSON.parse(raw) as RegisteredBusinessProfile;
      }
    } catch {
      // ignore storage errors
    }
  }

  if (!profileDraft || isPlaceholderBusinessName(profileDraft.businessName)) {
    return null;
  }

  return {
    id: profileDraft.businessId || `biz-local`,
    name: profileDraft.businessName.trim(),
    unitLabel: profileDraft.unitLabel,
    publicPath: profileDraft.publicPath,
    category: profileDraft.category || 'Serviços Profissionais & B2B',
    subcategory: profileDraft.subcategory,
    description: profileDraft.description || '',
    city: profileDraft.cityRegion || 'Brasil',
    neighborhood: profileDraft.neighborhood,
    address: profileDraft.address,
    cep: profileDraft.cep,
    uf: profileDraft.uf,
    whatsapp: profileDraft.whatsapp || '',
    website: normalizeOptionalWebsiteUrl(profileDraft.website) || undefined,
    image: profileDraft.image || '',
    rawStatus: normalizeUnifiedBusinessStatus(profileDraft.status, false),
    verified: false,
    clicks: 0,
    impressions: 0,
    createdAtLabel: 'Hoje',
  };
}

export const HomeQuickAdDashboard: React.FC<HomeQuickAdDashboardProps> = ({
  hasPaidPlan,
  registeredProfile,
  onOpenFullDashboard,
  onCreateFreeAd,
  onUpgradePlan,
  onViewAdInDirectory,
}) => {
  const { isAuthenticated, user, profile } = useFirebase();

  const [fichas, setFichas] = useState<QuickFichaRecord[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Inline quick text editing state
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [draftName, setDraftName] = useState<string>('');
  const [draftDescription, setDraftDescription] = useState<string>('');
  const [saving, setSaving] = useState<boolean>(false);
  const [togglingStatus, setTogglingStatus] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  const isEditingRef = useRef<boolean>(false);
  isEditingRef.current = isEditing;

  const feedbackTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const showFeedback = useCallback((msg: string) => {
    setFeedbackMessage(msg);
    if (feedbackTimerRef.current) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedbackMessage(null);
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const loadQuickDashboardData = useCallback(
    async (silent = false, forceRefresh = false) => {
      if (!isAuthenticated || !user?.uid) {
        setFichas([]);
        setLoading(false);
        return;
      }

      if (!silent) {
        setLoading(true);
      }
      setLoadError(null);

      try {
        const [ownerBusinesses, ownerAds] = await Promise.all([
          getUserBusinessesFromFirestore(forceRefresh),
          getUserAdsFromFirestore(forceRefresh).catch(() => [] as FirestoreAdRecord[]),
        ]);

        const realBusinesses = ownerBusinesses.filter(
          (b) => !isPlaceholderBusinessName(String(b?.name || ''))
        );

        if (realBusinesses.length > 0) {
          const mapped: QuickFichaRecord[] = realBusinesses.map((biz) => {
            const bizId = typeof biz.id === 'string' ? biz.id : '';
            const matchedAd = ownerAds.find((ad) => ad.businessId === bizId);
            const verified = biz.verified === true;
            return {
              id: bizId,
              name: String(biz.name || '').trim(),
              unitLabel: typeof biz.unitLabel === 'string' ? biz.unitLabel : undefined,
              publicPath: typeof biz.publicPath === 'string' ? biz.publicPath : undefined,
              category: String(biz.category || 'Serviços Profissionais & B2B'),
              subcategory: typeof biz.subcategory === 'string' ? biz.subcategory : undefined,
              description: String(biz.description || matchedAd?.description || ''),
              city: String(biz.city || 'Brasil'),
              neighborhood: typeof biz.neighborhood === 'string' ? biz.neighborhood : undefined,
              address: typeof biz.address === 'string' ? biz.address : undefined,
              cep: typeof biz.cep === 'string' ? biz.cep : undefined,
              uf: typeof biz.uf === 'string' ? biz.uf : undefined,
              logradouro: typeof biz.logradouro === 'string' ? biz.logradouro : undefined,
              numero: typeof biz.numero === 'string' ? biz.numero : undefined,
              complemento: typeof biz.complemento === 'string' ? biz.complemento : undefined,
              bairro: typeof biz.bairro === 'string' ? biz.bairro : undefined,
              whatsapp: String(biz.whatsapp || matchedAd?.whatsapp || ''),
              website:
                normalizeOptionalWebsiteUrl(
                  typeof biz.website === 'string' ? biz.website : undefined
                ) || undefined,
              image: typeof biz.image === 'string' ? biz.image : matchedAd?.image || '',
              gallery: Array.isArray(biz.gallery) ? (biz.gallery as string[]) : undefined,
              rawStatus: normalizeUnifiedBusinessStatus(
                typeof biz.status === 'string' ? biz.status : undefined,
                verified
              ),
              verified,
              clicks: matchedAd?.clicks ?? (typeof biz.clicks === 'number' ? biz.clicks : 0),
              impressions:
                matchedAd?.impressions ?? (typeof biz.impressions === 'number' ? biz.impressions : 0),
              createdAtLabel: matchedAd?.createdAtLabel || 'Ativo',
              plan: typeof biz.plan === 'string' ? biz.plan : undefined,
            };
          });
          setFichas(mapped);
        } else {
          const fallback = readFallbackLocalFicha(registeredProfile);
          setFichas(fallback ? [fallback] : []);
        }
      } catch (err) {
        console.error('[HomeQuickAdDashboard] Erro ao carregar ficha:', err);
        setLoadError('Não foi possível carregar os dados do seu negócio agora.');
      } finally {
        setLoading(false);
      }
    },
    [isAuthenticated, user?.uid, registeredProfile]
  );

  useEffect(() => {
    void loadQuickDashboardData(false, true);
  }, [loadQuickDashboardData]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const handleSync = () => {
      if (!isEditingRef.current) {
        void loadQuickDashboardData(true, true);
      }
    };
    window.addEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSync);
    return () => {
      window.removeEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSync);
    };
  }, [isAuthenticated, loadQuickDashboardData]);

  const primaryFicha: QuickFichaRecord | null = fichas[0] || null;

  const friendlyUrl = useMemo(() => {
    if (!primaryFicha) return '';
    return buildFriendlyBusinessUrl({
      publicPath: primaryFicha.publicPath,
      city: primaryFicha.city,
      category: primaryFicha.category,
      subcategory: primaryFicha.subcategory,
      name: primaryFicha.name,
      unitLabel: primaryFicha.unitLabel,
    });
  }, [primaryFicha]);

  if (!isAuthenticated) {
    return null;
  }

  const displayName =
    primaryFicha?.name ||
    registeredProfile?.businessName ||
    profile?.displayName ||
    user?.displayName ||
    user?.email?.split('@')[0] ||
    'Sua conta';

  const planSummary = hasPaidPlan
    ? `Plano Pro · ${fichas.length} ${fichas.length === 1 ? 'unidade cadastrada' : 'unidades cadastradas'}`
    : `Plano Gratuito · ${Math.min(fichas.length, 1)} de 1 ficha`;

  const statusMeta = primaryFicha
    ? getUnifiedFichaStatus({
        status: primaryFicha.rawStatus,
        verified: primaryFicha.verified,
      })
    : null;

  const handleStartEdit = () => {
    if (!primaryFicha) return;
    setDraftName(primaryFicha.name);
    setDraftDescription(primaryFicha.description || '');
    setSaveError(null);
    setFeedbackMessage(null);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
    setSaveError(null);
  };

  const handleSaveInlineText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryFicha) return;

    const cleanName = draftName.trim();
    const cleanDescription = draftDescription.trim();

    if (cleanName.length < 2) {
      setSaveError('Informe o nome comercial com pelo menos 2 caracteres.');
      return;
    }
    if (cleanDescription.length < 10) {
      setSaveError('Escreva uma descrição com pelo menos 10 caracteres.');
      return;
    }

    setSaving(true);
    setSaveError(null);

    try {
      const savedId = await saveBusinessToFirestore({
        id: primaryFicha.id !== 'biz-local' ? primaryFicha.id : undefined,
        name: cleanName,
        unitLabel: primaryFicha.unitLabel,
        publicPath: primaryFicha.publicPath,
        category: primaryFicha.category,
        subcategory: primaryFicha.subcategory,
        description: cleanDescription,
        city: primaryFicha.city,
        neighborhood: primaryFicha.neighborhood || primaryFicha.city,
        address: primaryFicha.address || primaryFicha.city,
        cep: primaryFicha.cep,
        uf: primaryFicha.uf,
        logradouro: primaryFicha.logradouro,
        numero: primaryFicha.numero,
        complemento: primaryFicha.complemento,
        bairro: primaryFicha.bairro,
        whatsapp: primaryFicha.whatsapp,
        website: primaryFicha.website,
        image: primaryFicha.image,
        gallery: primaryFicha.gallery,
        status: primaryFicha.rawStatus,
        enforcePlan: hasPaidPlan ? 'premium' : 'gratuito',
        allowUpdateExistingUnit: true,
      });

      const updatedFicha: QuickFichaRecord = {
        ...primaryFicha,
        id: savedId || primaryFicha.id,
        name: cleanName,
        description: cleanDescription,
      };

      setFichas((prev) => [updatedFicha, ...prev.slice(1)]);
      setIsEditing(false);
      showFeedback('Dados da ficha atualizados com sucesso.');
    } catch {
      setSaveError('Não foi possível salvar as alterações agora. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleTransitionStatus = async (
    nextStatus: 'pending_review' | 'paused' | 'active'
  ) => {
    if (!primaryFicha || togglingStatus) return;

    setTogglingStatus(true);
    setSaveError(null);

    try {
      const savedId = await saveBusinessToFirestore({
        id: primaryFicha.id !== 'biz-local' ? primaryFicha.id : undefined,
        name: primaryFicha.name,
        unitLabel: primaryFicha.unitLabel,
        publicPath: primaryFicha.publicPath,
        category: primaryFicha.category,
        subcategory: primaryFicha.subcategory,
        description: primaryFicha.description,
        city: primaryFicha.city,
        neighborhood: primaryFicha.neighborhood || primaryFicha.city,
        address: primaryFicha.address || primaryFicha.city,
        cep: primaryFicha.cep,
        uf: primaryFicha.uf,
        logradouro: primaryFicha.logradouro,
        numero: primaryFicha.numero,
        complemento: primaryFicha.complemento,
        bairro: primaryFicha.bairro,
        whatsapp: primaryFicha.whatsapp,
        website: primaryFicha.website,
        image: primaryFicha.image,
        gallery: primaryFicha.gallery,
        status: nextStatus,
        enforcePlan: hasPaidPlan ? 'premium' : 'gratuito',
        allowUpdateExistingUnit: true,
      });

      const updatedFicha: QuickFichaRecord = {
        ...primaryFicha,
        id: savedId || primaryFicha.id,
        rawStatus: nextStatus,
        verified: primaryFicha.verified,
      };
      setFichas((prev) => [updatedFicha, ...prev.slice(1)]);
      showFeedback(
        nextStatus === 'pending_review'
          ? 'Ficha enviada para verificação Master.'
          : nextStatus === 'paused'
          ? 'Ficha retirada do ar. Sua verificação foi preservada.'
          : 'Ficha republicada na busca pública.'
      );
    } catch {
      setSaveError('Não foi possível alterar a situação da ficha.');
    } finally {
      setTogglingStatus(false);
    }
  };

  const handleCopyLink = async () => {
    if (!friendlyUrl) return;
    try {
      await navigator.clipboard.writeText(friendlyUrl);
      setCopiedLink(true);
      if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setCopiedLink(false), 2400);
    } catch {
      // ignore clipboard restriction
    }
  };

  return (
    <section
      aria-label="Resumo rápido do seu negócio"
      className="bg-slate-50 border-b border-slate-200/80 py-6 sm:py-8"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
          {/* Top Header Bar */}
          <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                <span className="font-semibold uppercase tracking-wider text-[#FE3A18]">
                  Meu Negócio
                </span>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{planSummary}</span>
                {statusMeta && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        statusMeta.tone === 'emerald'
                          ? 'text-emerald-700'
                          : statusMeta.tone === 'amber'
                          ? 'text-amber-700'
                          : statusMeta.tone === 'rose'
                          ? 'text-rose-700'
                          : statusMeta.tone === 'indigo'
                          ? 'text-indigo-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {statusMeta.code === 'active' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      ) : statusMeta.code === 'paused' ? (
                        <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                      ) : statusMeta.code === 'suspended' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {statusMeta.shortBadge}
                    </span>
                  </>
                )}
              </div>
              <h2 className="mt-1 text-base sm:text-lg font-bold text-slate-900 truncate">
                {displayName}
                {primaryFicha?.unitLabel ? ` — ${primaryFicha.unitLabel}` : ''}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {primaryFicha && !isEditing && (
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Edit3 className="w-4 h-4 shrink-0" />
                  Editar meu negócio
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenFullDashboard(primaryFicha ? 'ads' : 'overview')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LayoutDashboard className="w-4 h-4 shrink-0 text-slate-500" />
                Abrir Meu Negócio
              </button>
            </div>
          </div>

          {feedbackMessage && (
            <div
              role="status"
              aria-live="polite"
              className="px-5 sm:px-6 py-2.5 bg-emerald-50 border-b border-emerald-100 flex items-center justify-between gap-3 text-xs sm:text-sm font-medium text-emerald-800"
            >
              <span className="inline-flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                {feedbackMessage}
              </span>
              <button
                type="button"
                onClick={() => setFeedbackMessage(null)}
                aria-label="Fechar aviso"
                className="text-emerald-700 hover:text-emerald-900 p-0.5 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="px-5 sm:px-6 py-5">
            {loading ? (
              <div className="animate-pulse space-y-4" aria-busy="true">
                <div className="h-5 w-2/5 bg-slate-200 rounded" />
                <div className="h-4 w-3/4 bg-slate-100 rounded" />
                <div className="h-4 w-1/2 bg-slate-100 rounded" />
              </div>
            ) : loadError ? (
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 py-1">
                <div className="flex items-start gap-2.5 text-sm text-rose-700">
                  <AlertCircle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{loadError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void loadQuickDashboardData(false)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Tentar novamente
                </button>
              </div>
            ) : !primaryFicha ? (
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div className="max-w-2xl">
                  <p className="text-sm font-semibold text-slate-900">
                    Você ainda não cadastrou nenhuma ficha de negócio.
                  </p>
                  <p className="mt-1 text-sm text-slate-600 leading-relaxed">
                    Cadastre sua unidade em menos de 1 minuto para criar a ficha única com sua URL exclusiva e atendimento direto no WhatsApp.
                  </p>
                </div>
                <div className="flex items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={onCreateFreeAd}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    Cadastrar meu negócio
                  </button>
                </div>
              </div>
            ) : isEditing ? (
              <form onSubmit={handleSaveInlineText} className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-500">
                    Edição rápida dos dados principais da ficha · Para editar fotos, endereço ou palavra-chave, use Abrir Meu Negócio
                  </p>
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    disabled={saving}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Cancelar edição
                  </button>
                </div>

                {saveError && (
                  <div
                    role="alert"
                    className="px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-700 flex items-center gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{saveError}</span>
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="quick-ficha-name"
                      className="text-xs font-semibold text-slate-700"
                    >
                      Nome comercial da unidade
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {draftName.length}/{MAX_NAME_LEN}
                    </span>
                  </div>
                  <input
                    id="quick-ficha-name"
                    type="text"
                    value={draftName}
                    onChange={(e) => setDraftName(e.target.value)}
                    maxLength={MAX_NAME_LEN}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="quick-ficha-description"
                      className="text-xs font-semibold text-slate-700"
                    >
                      Descrição do negócio
                    </label>
                    <span className="text-[11px] text-slate-400 tabular-nums">
                      {draftDescription.length}/{MAX_DESC_LEN}
                    </span>
                  </div>
                  <textarea
                    id="quick-ficha-description"
                    rows={4}
                    value={draftDescription}
                    onChange={(e) => setDraftDescription(e.target.value)}
                    maxLength={MAX_DESC_LEN}
                    required
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 placeholder:text-slate-400 leading-relaxed focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 resize-y"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={handleCancelEdit}
                    disabled={saving}
                    className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {saving ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        Salvando...
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4 shrink-0" />
                        Salvar alterações
                      </>
                    )}
                  </button>
                </div>
              </form>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-8 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-medium text-slate-500">
                    <span>{primaryFicha.subcategory || primaryFicha.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{primaryFicha.city}</span>
                  </div>

                  <h3 className="mt-1.5 text-base sm:text-lg font-bold text-slate-900 leading-snug">
                    {primaryFicha.name}
                    {primaryFicha.unitLabel ? ` — ${primaryFicha.unitLabel}` : ''}
                  </h3>

                  <p className="mt-1 text-xs font-mono text-sky-700 truncate">
                    {friendlyUrl.replace(/^https?:\/\//, '')}
                  </p>

                  <p className="mt-2 text-sm text-slate-600 leading-relaxed whitespace-pre-line line-clamp-3">
                    {primaryFicha.description}
                  </p>

                  {saveError && (
                    <p role="alert" className="mt-2 text-xs font-medium text-rose-700">
                      {saveError}
                    </p>
                  )}

                  <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs font-semibold">
                    {statusMeta?.isPublic && (
                      <button
                        type="button"
                        onClick={() =>
                          onViewAdInDirectory({
                            id: primaryFicha.id !== 'biz-local' ? primaryFicha.id : undefined,
                            title: primaryFicha.name,
                            name: primaryFicha.name,
                            city: primaryFicha.city,
                            category: primaryFicha.category,
                          })
                        }
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-[#FE3A18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        Ver Página Pública
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={handleCopyLink}
                      className="inline-flex items-center gap-1 text-slate-700 hover:text-[#FE3A18] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      {copiedLink ? (
                        <>
                          <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                          <span className="text-emerald-700">Link copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 shrink-0" />
                          Copiar link
                        </>
                      )}
                    </button>

                    {statusMeta?.code === 'draft' && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionStatus('pending_review')}
                        disabled={togglingStatus}
                        className="inline-flex items-center gap-1 text-indigo-700 hover:text-indigo-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <Send className="w-3.5 h-3.5 shrink-0" />
                        {togglingStatus ? 'Enviando...' : 'Enviar para verificação'}
                      </button>
                    )}

                    {statusMeta?.code === 'active' && statusMeta.isVerified && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionStatus('paused')}
                        disabled={togglingStatus}
                        className="inline-flex items-center gap-1 text-slate-700 hover:text-[#FE3A18] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <PauseCircle className="w-3.5 h-3.5 shrink-0" />
                        {togglingStatus ? 'Pausando...' : 'Retirar do ar'}
                      </button>
                    )}

                    {(statusMeta?.code === 'paused' || statusMeta?.code === 'pending_review') && statusMeta.isVerified && (
                      <button
                        type="button"
                        onClick={() => void handleTransitionStatus('active')}
                        disabled={togglingStatus}
                        className="inline-flex items-center gap-1 text-emerald-700 hover:text-emerald-900 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                        {togglingStatus
                          ? 'Publicando...'
                          : statusMeta.code === 'pending_review'
                          ? 'Publicar'
                          : 'Republicar'}
                      </button>
                    )}

                    {!hasPaidPlan && (
                      <button
                        type="button"
                        onClick={onUpgradePlan}
                        className="inline-flex items-center gap-1 text-[#FE3A18] hover:text-[#d92f11] transition-colors whitespace-nowrap shrink-0 cursor-pointer sm:ml-auto"
                      >
                        Liberar múltiplas unidades e IA
                        <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="lg:col-span-4 lg:border-l lg:border-slate-100 lg:pl-6 grid grid-cols-3 lg:grid-cols-2 gap-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <MousePointerClick className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      Cliques
                    </div>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {primaryFicha.clicks.toLocaleString('pt-BR')}
                    </p>
                  </div>

                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Eye className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      Impressões
                    </div>
                    <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                      {primaryFicha.impressions.toLocaleString('pt-BR')}
                    </p>
                  </div>

                  <div className="lg:col-span-2 lg:pt-3 lg:border-t lg:border-slate-100">
                    <div className="text-xs font-medium text-slate-500">Situação da Ficha</div>
                    <p className="mt-0.5 text-sm font-semibold text-slate-800">
                      {statusMeta?.label || 'Em análise'}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
};
