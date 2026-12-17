/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { motion } from 'motion/react';
import {
  Sparkles,
  Send,
  ArrowRight,
  CheckCircle2,
  X,
  RefreshCw,
  Lock,
  Unlock,
  Code2,
  AlertTriangle,
  Crown,
} from 'lucide-react';
import {
  askCacildaAdDraft,
  buildVerifiedAdSchema,
  CACILDA_PLANS_SPEC,
  CACILDA_TONE_OPTIONS,
  CacildaAdTone,
  CacildaPlanId,
} from '../../services/cacildaAssistant';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';
import {
  PRINCIPAL_KEYWORD_HELPER_TEXT,
  PRINCIPAL_KEYWORD_LABEL,
  isValidCatalogKeyword,
  resolveParentCategoryForKeywordFromStore,
  useCategoriesCatalog,
} from '../../services/categoriesStore';

interface CacildaAICreatorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onPublishSuccess: (adData: any) => void | Promise<void>;
  isPaidPlan?: boolean;
  onUpgradePlan?: () => void;
}

const STARTER_PROMPTS = [
  'Divulgar meu serviço principal com atendimento presencial na minha cidade',
  'Explicar como o cliente compra ou agenda direto na loja pelo WhatsApp',
  'Destacar o diferencial do meu negócio local para clientes da região',
];

function getSavedBusinessContext() {
  try {
    const raw = localStorage.getItem('guiaponto_registered_business');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function CacildaAICreatorModal({
  isOpen,
  onClose,
  onPublishSuccess,
  isPaidPlan = false,
  onUpgradePlan,
}: CacildaAICreatorModalProps) {
  const { categories: liveCategoriesCatalog } = useCategoriesCatalog();
  const savedCtx = getSavedBusinessContext();
  const [step, setStep] = useState<'step1' | 'processing' | 'step2_preview' | 'success'>('step1');
  const [userInput, setUserInput] = useState('');
  const [confirmedOfferNote, setConfirmedOfferNote] = useState('');
  const [selectedTone, setSelectedTone] = useState<CacildaAdTone>('impactante');
  const [selectedPlan, setSelectedPlan] = useState<CacildaPlanId>('pro');
  const [explicitApproved, setExplicitApproved] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [apiErrorNotice, setApiErrorNotice] = useState<string | null>(null);
  const [showSchemaPreview, setShowSchemaPreview] = useState(false);

  const [lockedFields, setLockedFields] = useState<{
    titleH1: boolean;
    description: boolean;
    cta: boolean;
  }>({
    titleH1: false,
    description: false,
    cta: false,
  });

  const initialGreeting = savedCtx?.businessName
    ? `Oi! Aqui é a Cacilda do Guiaponto. Já peguei os dados de ${savedCtx.businessName}${savedCtx.cityRegion ? ` em ${savedCtx.cityRegion}` : ''}. Me conta: qual produto ou serviço você quer colocar em destaque hoje e como o cliente compra com você presencialmente? Bora montar essa prévia!`
    : 'Oi! Aqui é a Cacilda do Guiaponto. Bora montar seu anúncio para atrair clientes presenciais na sua cidade! Me conta em poucas palavras: qual é o produto ou serviço, em qual cidade você atende e o que quer destacar?';

  const [chatHistory, setChatHistory] = useState<
    Array<{ sender: 'cacilda' | 'user'; text: string }>
  >([{ sender: 'cacilda', text: initialGreeting }]);

  const [adData, setAdData] = useState({
    title: '',
    sectionH2: '',
    detailH3: '',
    subcategory: savedCtx?.subcategory || '',
    category: savedCtx?.category || '',
    city: savedCtx?.cityRegion || '',
    description: '',
    price: '',
    whatsapp: savedCtx?.whatsapp || '',
    cta: CACILDA_PLANS_SPEC.pro.recommendedCta,
    nextStepHint: '',
    outOfScopeOnlineOffer: false,
    schemaJsonLd: {} as Record<string, unknown>,
  });

  if (!isOpen) return null;

  const runDraftGeneration = async (
    promptText: string,
    toneToUse: CacildaAdTone = selectedTone,
    planToUse: CacildaPlanId = selectedPlan
  ) => {
    if (!isPaidPlan) return;
    const cleaned = promptText.trim();
    if (!cleaned) return;

    const newHistory = [...chatHistory, { sender: 'user' as const, text: cleaned }];
    setChatHistory(newHistory);
    setUserInput('');
    setExplicitApproved(false);
    setPublishError(null);
    setApiErrorNotice(null);
    setStep('processing');

    const result = await askCacildaAdDraft({
      userMessage: cleaned,
      tone: toneToUse,
      plan: planToUse,
      context: {
        businessName: savedCtx?.businessName,
        category: savedCtx?.category,
        city: adData.city || savedCtx?.cityRegion,
        whatsapp: adData.whatsapp || savedCtx?.whatsapp,
        plan: planToUse,
        confirmedPrice: confirmedOfferNote.trim() || undefined,
      },
      lockedFields: {
        titleH1: lockedFields.titleH1 ? adData.title : undefined,
        description: lockedFields.description ? adData.description : undefined,
        cta: lockedFields.cta ? adData.cta : undefined,
      },
      currentDraft: adData.title
        ? {
            titleH1: adData.title,
            sectionH2: adData.sectionH2,
            detailH3: adData.detailH3,
            description: adData.description,
            cta: adData.cta,
            category: adData.category,
            city: adData.city,
          }
        : undefined,
    });

    if (result.apiError) {
      setApiErrorNotice(result.apiError);
      setChatHistory([...newHistory, { sender: 'cacilda', text: result.reply }]);
      setStep('step1');
      return;
    }

    setAdData({
      title: result.titleH1,
      sectionH2: result.sectionH2,
      detailH3: result.detailH3,
      subcategory:
        adData.subcategory ||
        savedCtx?.subcategory ||
        (isValidCatalogKeyword(result.category, liveCategoriesCatalog) ? result.category : ''),
      category: result.category,
      city: result.city,
      description: result.description,
      price: result.priceLabel,
      whatsapp: adData.whatsapp || savedCtx?.whatsapp || '',
      cta: result.cta,
      nextStepHint: result.nextStepHint,
      outOfScopeOnlineOffer: result.outOfScopeOnlineOffer,
      schemaJsonLd: result.schemaJsonLd,
    });

    setChatHistory([...newHistory, { sender: 'cacilda', text: result.reply }]);
    setStep(result.outOfScopeOnlineOffer ? 'step1' : 'step2_preview');
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    void runDraftGeneration(userInput);
  };

  const handleToneOrPlanSwitch = async (
    nextTone: CacildaAdTone,
    nextPlan: CacildaPlanId
  ) => {
    if (!isPaidPlan) return;
    setSelectedTone(nextTone);
    setSelectedPlan(nextPlan);
    setExplicitApproved(false);

    if (step === 'step2_preview' && adData.description) {
      setApiErrorNotice(null);
      const result = await askCacildaAdDraft({
        userMessage: adData.description,
        tone: nextTone,
        plan: nextPlan,
        context: {
          businessName: savedCtx?.businessName,
          category: adData.category,
          city: adData.city,
          whatsapp: adData.whatsapp,
          plan: nextPlan,
          confirmedPrice: confirmedOfferNote.trim() || undefined,
        },
        lockedFields: {
          titleH1: lockedFields.titleH1 ? adData.title : undefined,
          description: lockedFields.description ? adData.description : undefined,
          cta: lockedFields.cta ? adData.cta : undefined,
        },
        currentDraft: {
          titleH1: adData.title,
          sectionH2: adData.sectionH2,
          detailH3: adData.detailH3,
          description: adData.description,
          cta: adData.cta,
          category: adData.category,
          city: adData.city,
        },
      });

      if (result.apiError) {
        setApiErrorNotice(result.apiError);
        return;
      }

      setAdData((prev) => ({
        ...prev,
        title: result.titleH1,
        sectionH2: result.sectionH2,
        detailH3: result.detailH3,
        description: result.description,
        cta: result.cta,
        price: result.priceLabel,
        schemaJsonLd: result.schemaJsonLd,
      }));
    }
  };

  const handleConfirmPublish = async () => {
    if (!explicitApproved || isPublishing) return;
    if (!isValidCatalogKeyword(adData.subcategory, liveCategoriesCatalog)) {
      setPublishError('Selecione uma palavra-chave oficial da lista antes de publicar.');
      return;
    }
    setIsPublishing(true);
    setPublishError(null);
    const silentCategory = resolveParentCategoryForKeywordFromStore(
      adData.subcategory,
      liveCategoriesCatalog
    );
    try {
      await Promise.resolve(
        onPublishSuccess({
          ...adData,
          category: silentCategory,
          subcategory: adData.subcategory.trim(),
          tone: selectedTone,
          plan: selectedPlan === 'pro' ? 'premium' : 'free',
        })
      );
      setStep('success');
    } catch (err: any) {
      setPublishError(
        err?.message ||
          'Não deu para concluir o envio agora. Verifique os campos e tente novamente.'
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const liveSchema = buildVerifiedAdSchema({
    businessName: savedCtx?.businessName,
    titleH1: adData.title || 'Anúncio Local',
    description: adData.description || '',
    category: adData.category || 'Comércio Local',
    city: adData.city,
    whatsapp: adData.whatsapp,
    confirmedPrice: confirmedOfferNote.trim() || undefined,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-2xl overflow-hidden relative flex flex-col max-h-[92dvh] my-auto"
      >
        {/* Header with Cacilda Avatar */}
        <div className="bg-gradient-to-r from-[#FE3A18] to-rose-600 p-4 sm:p-6 pr-14 sm:pr-16 text-white relative shrink-0">
          <button
            onClick={onClose}
            aria-label="Fechar criador de anúncios"
            className="absolute top-4 sm:top-6 right-4 sm:right-6 w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>

          <div className="flex items-center gap-3 sm:gap-4 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-white text-[#FE3A18] flex items-center justify-center shadow-lg font-black text-xl shrink-0">
              C
            </div>
            <div className="min-w-0">
              <div className="text-xs text-rose-100 font-semibold">
                Cacilda · Assistente do Guiaponto (Negócios Locais Presenciais)
              </div>
              <h3 className="text-lg sm:text-2xl font-black mt-0.5 leading-tight">
                Criar & Melhorar Anúncio com a Cacilda
              </h3>
            </div>
          </div>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-8 overflow-y-auto flex-1">
          {!isPaidPlan ? (
            <div className="py-6 sm:py-10 text-center space-y-6 max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-2xl bg-slate-950 text-[#FE3A18] border border-[#FE3A18]/30 flex items-center justify-center mx-auto shadow-lg">
                <Lock className="w-8 h-8" />
              </div>
              <div className="space-y-2">
                <span className="inline-block text-[11px] font-black uppercase tracking-wider text-[#FE3A18]">
                  Exclusivo dos Planos Pagos (Pro & Agência)
                </span>
                <h4 className="text-xl sm:text-2xl font-black text-slate-900">
                  Assistente Cacilda IA para criação de anúncios
                </h4>
                <p className="text-sm text-slate-600 leading-relaxed">
                  O plano gratuito permite criar e publicar anúncios manualmente pelo painel do anunciante. A criação e reescrita automática com a assistente{' '}
                  <strong className="text-slate-900">Cacilda IA</strong> é exclusiva para assinantes dos planos{' '}
                  <strong className="text-slate-900">Pro</strong> e{' '}
                  <strong className="text-slate-900">Agência</strong>.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-3.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  Continuar no Gratuito (Manual)
                </button>
                {onUpgradePlan && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onUpgradePlan();
                    }}
                    className="px-6 py-3.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-sm shadow-lg shadow-[#FE3A18]/25 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Crown className="w-4 h-4 shrink-0" />
                    <span>Assinar Plano Pro e Desbloquear</span>
                    <ArrowRight className="w-4 h-4 shrink-0" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
          {apiErrorNotice && (
            <div className="mb-4 p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-900 text-xs font-semibold flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>{apiErrorNotice}</span>
              </div>
              <button
                type="button"
                onClick={() => setApiErrorNotice(null)}
                className="text-amber-700 hover:text-amber-950 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* STEP 1: Conversational Chat */}
          {step === 'step1' && (
            <div className="space-y-5">
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3 max-h-[300px] overflow-y-auto">
                {chatHistory.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl p-3.5 text-sm leading-relaxed ${
                        msg.sender === 'user'
                          ? 'bg-[#FE3A18] text-white rounded-br-none shadow-md'
                          : 'bg-white border border-slate-200 text-slate-800 rounded-bl-none shadow-sm'
                      }`}
                    >
                      {msg.sender === 'cacilda' && (
                        <span className="block text-[10px] font-bold text-[#FE3A18] uppercase tracking-wider mb-1">
                          Cacilda · Guiaponto
                        </span>
                      )}
                      {msg.text}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tone Selector in Step 1 */}
              <div className="space-y-2">
                <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Escolha o tom do anúncio
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CACILDA_TONE_OPTIONS.map((tone) => (
                    <button
                      key={tone.id}
                      type="button"
                      onClick={() => setSelectedTone(tone.id)}
                      className={`px-3 py-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        selectedTone === tone.id
                          ? 'border-[#FE3A18] bg-rose-50 text-[#FE3A18]'
                          : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <span className="block text-xs font-extrabold">{tone.label}</span>
                      <span className="block text-[10px] text-slate-500 leading-tight mt-0.5">
                        {tone.hint}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Optional confirmed price/condition (only what owner explicitly confirms) */}
              <div>
                <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                  Preço ou condição confirmada (opcional — nunca inventamos valores)
                </label>
                <input
                  type="text"
                  placeholder="Ex: Corte masculino R$ 45 ou deixe vazio se for sob consulta"
                  value={confirmedOfferNote}
                  onChange={(e) => setConfirmedOfferNote(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                />
              </div>

              {/* 1-Click Starter Prompts */}
              <div className="space-y-2">
                <span className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                  Ou comece em 1 clique:
                </span>
                <div className="flex flex-wrap gap-2">
                  {STARTER_PROMPTS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => void runDraftGeneration(preset)}
                      className="text-left px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-[#FE3A18] hover:text-[#FE3A18] text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleSendMessage} className="flex items-center gap-2 sm:gap-3">
                <input
                  type="text"
                  placeholder="Ex: Barbearia em Campinas, corte e barba com atendimento presencial..."
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  className="flex-1 min-w-0 px-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm text-slate-900 focus:bg-white focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                  autoFocus
                />
                <button
                  type="submit"
                  aria-label="Gerar prévia com Cacilda"
                  className="px-4 sm:px-6 py-3.5 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold shadow-lg shadow-[#FE3A18]/25 transition-all flex items-center justify-center gap-2 cursor-pointer shrink-0 min-h-[44px]"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Gerar Prévia</span>
                </button>
              </form>
            </div>
          )}

          {/* PROCESSING STATE */}
          {step === 'processing' && (
            <div className="text-center py-16 space-y-6">
              <div className="w-20 h-20 rounded-full bg-[#FE3A18]/10 text-[#FE3A18] flex items-center justify-center mx-auto animate-spin">
                <RefreshCw className="w-10 h-10" />
              </div>
              <div className="space-y-2">
                <h4 className="text-2xl font-bold text-slate-900">
                  Cacilda está montando sua prévia...
                </h4>
                <p className="text-slate-500 text-sm">
                  Estruturando H1, H2, H3 e chamada compatível com seu plano usando só dados confirmados.
                </p>
              </div>
            </div>
          )}

          {/* STEP 2: Editable Preview & Explicit Final Approval */}
          {step === 'step2_preview' && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-lg font-bold text-slate-900">
                    Etapa 2 — Prévia Editável do Anúncio
                  </h4>
                  <p className="text-xs text-slate-500">
                    Edite ou trave os trechos aprovados antes de confirmar a publicação.
                  </p>
                </div>
                <span className="text-xs font-semibold px-3 py-1 rounded-full bg-amber-50 text-amber-800 border border-amber-200">
                  Aguardando sua aprovação
                </span>
              </div>

              {/* Latest Cacilda note */}
              {chatHistory.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-slate-900 text-slate-100 text-xs leading-relaxed">
                  <strong className="text-[#FE3A18]">Cacilda: </strong>
                  {chatHistory[chatHistory.length - 1]?.text}
                </div>
              )}

              {/* Tone Switcher preserving locked sections */}
              <div className="space-y-1.5">
                <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  Tom do Anúncio (ajusta sem perder trechos travados)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {CACILDA_TONE_OPTIONS.map((tone) => (
                    <button
                      key={tone.id}
                      type="button"
                      onClick={() => void handleToneOrPlanSwitch(tone.id, selectedPlan)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        selectedTone === tone.id
                          ? 'bg-[#FE3A18] text-white border-[#FE3A18]'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      {tone.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Editable Structured H1 / H2 / H3 Preview Card */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      H1 Principal (Título)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setLockedFields((p) => ({ ...p, titleH1: !p.titleH1 }))
                      }
                      className={`text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        lockedFields.titleH1 ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {lockedFields.titleH1 ? (
                        <>
                          <Lock className="w-3 h-3" /> Trecho aprovado
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3" /> Manter aprovado
                        </>
                      )}
                    </button>
                  </div>
                  <input
                    type="text"
                    value={adData.title}
                    onChange={(e) => {
                      setExplicitApproved(false);
                      setAdData({ ...adData, title: e.target.value });
                    }}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm font-bold text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      H2 (Seção de Benefício)
                    </label>
                    <input
                      type="text"
                      value={adData.sectionH2}
                      onChange={(e) => {
                        setExplicitApproved(false);
                        setAdData({ ...adData, sectionH2: e.target.value });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
                      H3 (Como Comprar / Atender)
                    </label>
                    <input
                      type="text"
                      value={adData.detailH3}
                      onChange={(e) => {
                        setExplicitApproved(false);
                        setAdData({ ...adData, detailH3: e.target.value });
                      }}
                      className="w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <KeywordAutocompleteInput
                      id="cacilda-ad-keyword"
                      label={`${PRINCIPAL_KEYWORD_LABEL} *`}
                      helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                      value={adData.subcategory}
                      allowCustom={false}
                      showCategoryBadge={false}
                      required
                      onChange={(kw, parentCat) => {
                        setExplicitApproved(false);
                        setAdData({
                          ...adData,
                          subcategory: kw,
                          category:
                            parentCat ||
                            resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog),
                        });
                      }}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                      Cidade do Negócio *
                    </label>
                    <input
                      type="text"
                      value={adData.city}
                      placeholder="Ex: Campinas - SP"
                      onChange={(e) => {
                        setExplicitApproved(false);
                        setAdData({ ...adData, city: e.target.value });
                      }}
                      className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                      Descrição (Somente Dados Confirmados)
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        setLockedFields((p) => ({
                          ...p,
                          description: !p.description,
                        }))
                      }
                      className={`text-[11px] font-bold flex items-center gap-1 cursor-pointer ${
                        lockedFields.description ? 'text-emerald-700' : 'text-slate-500'
                      }`}
                    >
                      {lockedFields.description ? (
                        <>
                          <Lock className="w-3 h-3" /> Trecho aprovado
                        </>
                      ) : (
                        <>
                          <Unlock className="w-3 h-3" /> Manter aprovado
                        </>
                      )}
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={adData.description}
                    onChange={(e) => {
                      setExplicitApproved(false);
                      setAdData({ ...adData, description: e.target.value });
                    }}
                    className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-700 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold uppercase tracking-wider text-slate-600">
                        Chamada para Ação (Compatível com Plano)
                      </label>
                      <button
                        type="button"
                        onClick={() =>
                          setLockedFields((p) => ({ ...p, cta: !p.cta }))
                        }
                        className={`text-[10px] font-bold cursor-pointer ${
                          lockedFields.cta ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        {lockedFields.cta ? 'Travada' : 'Travar'}
                      </button>
                    </div>
                    <input
                      type="text"
                      value={adData.cta}
                      onChange={(e) => {
                        setExplicitApproved(false);
                        setAdData({ ...adData, cta: e.target.value });
                      }}
                      className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
                      WhatsApp de Contato
                    </label>
                    <input
                      type="text"
                      value={adData.whatsapp}
                      placeholder="(DDD) 99999-9999"
                      onChange={(e) => {
                        setExplicitApproved(false);
                        setAdData({ ...adData, whatsapp: e.target.value });
                      }}
                      className="w-full px-3 py-2.5 bg-white border border-slate-200 rounded-xl text-sm text-slate-900 focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <button
                    type="button"
                    onClick={() => setShowSchemaPreview(!showSchemaPreview)}
                    className="text-[11px] font-bold text-slate-600 hover:text-slate-900 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    <span>
                      {showSchemaPreview
                        ? 'Ocultar Schema JSON-LD (somente dados confirmados)'
                        : 'Ver Schema JSON-LD gerado com dados confirmados'}
                    </span>
                  </button>
                  {showSchemaPreview && (
                    <pre className="mt-2 p-3 rounded-xl bg-slate-950 text-emerald-300 font-mono text-[10px] overflow-x-auto">
                      {JSON.stringify(liveSchema, null, 2)}
                    </pre>
                  )}
                </div>
              </div>

              {/* Accurate Plan Selection */}
              <div className="space-y-3">
                <h5 className="text-sm font-bold text-slate-900">
                  Escolha o Plano do Anúncio
                </h5>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <button
                    type="button"
                    onClick={() => void handleToneOrPlanSwitch(selectedTone, 'free')}
                    className={`text-left border-2 rounded-2xl p-4 cursor-pointer transition-all ${
                      selectedPlan === 'free'
                        ? 'border-[#FE3A18] bg-rose-50/50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-xs font-bold text-slate-500 uppercase">
                      Guiaponto Grátis
                    </span>
                    <h6 className="text-base font-black text-slate-900 mt-1">
                      Gratuito
                    </h6>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      1 foto e opção de exibir o número de WhatsApp no anúncio.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleToneOrPlanSwitch(selectedTone, 'pro')}
                    className={`text-left border-2 rounded-2xl p-4 cursor-pointer transition-all ${
                      selectedPlan === 'pro'
                        ? 'border-[#FE3A18] bg-rose-50/50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <span className="text-xs font-bold text-[#FE3A18] uppercase">
                      Guiaponto Pró · Assinatura Anual
                    </span>
                    <h6 className="text-base font-black text-slate-900 mt-1">
                      Prioridade & Álbum 8 Fotos
                    </h6>
                    <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                      Prioridade sobre anúncios grátis na mesma busca no Guiaponto, até 8 fotos e botão automático de WhatsApp com acompanhamento de cliques. Assinatura exclusivamente anual.
                    </p>
                  </button>
                </div>
              </div>

              {/* Explicit Approval Step before Publishing */}
              <label className="flex items-start gap-3 p-4 rounded-2xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={explicitApproved}
                  onChange={(e) => setExplicitApproved(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#FE3A18] cursor-pointer shrink-0"
                />
                <span className="text-xs text-slate-800 leading-relaxed">
                  <strong>Aprovação explícita:</strong> conferi a versão final acima (título H1, descrição com dados confirmados e chamada do{' '}
                  {CACILDA_PLANS_SPEC[selectedPlan].name}) e autorizo publicar este anúncio no ar.
                </span>
              </label>

              {publishError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{publishError}</span>
                </div>
              )}

              <div className="pt-1 flex flex-col-reverse sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => setStep('step1')}
                  className="w-full sm:w-auto px-5 py-3.5 rounded-xl border border-slate-200 text-slate-700 font-bold text-sm hover:bg-slate-50 transition-colors text-center cursor-pointer"
                >
                  Voltar e Conversar com Cacilda
                </button>
                <button
                  type="button"
                  disabled={!explicitApproved || isPublishing}
                  onClick={() => void handleConfirmPublish()}
                  className="w-full sm:flex-1 py-3.5 px-5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-[#FE3A18]/25 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>
                    {isPublishing ? 'Publicando...' : 'Aprovar e Publicar Anúncio'}
                  </span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          )}

          {/* SUCCESS STATE (Only reached when platform returns success) */}
          {step === 'success' && (
            <div className="text-center py-6 sm:py-8 space-y-6">
              <div className="w-20 h-20 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-lg shadow-emerald-500/20">
                <CheckCircle2 className="w-10 h-10" />
              </div>

              <div className="space-y-2">
                <h4 className="text-2xl font-black text-slate-900">
                  Confirmado! Anúncio publicado no Guiaponto.
                </h4>
                <p className="text-slate-600 text-sm max-w-md mx-auto">
                  A plataforma confirmou o envio na modalidade{' '}
                  <strong className="text-slate-900">
                    {CACILDA_PLANS_SPEC[selectedPlan].name}
                  </strong>
                  . Bora acompanhar seus cliques no painel!
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left max-w-md mx-auto space-y-2.5 text-xs sm:text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">Título (H1):</span>
                  <span className="text-slate-700 font-medium truncate max-w-[240px]">
                    {adData.title}
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">Status confirmado:</span>
                  <span className="text-emerald-600 font-bold">Publicado</span>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-base shadow-lg shadow-[#FE3A18]/25 transition-all cursor-pointer"
              >
                Acessar Painel Meu Negócio
              </button>
            </div>
          )}
            </>
          )}
        </div>
      </motion.div>
    </div>
  );
}
