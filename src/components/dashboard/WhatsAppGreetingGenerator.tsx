/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo } from 'react';
import {
  MessageSquare,
  Sparkles,
  RefreshCw,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Save,
  RotateCcw,
  Sliders,
  Phone,
  ShieldCheck,
  Zap,
  Tag,
  Plus,
  Loader2,
} from 'lucide-react';
import {
  DEFAULT_WHATSAPP_GREETING,
  buildWhatsAppUrl,
  formatWhatsAppDisplay,
  getSavedWhatsAppGreeting,
  interpolateWhatsAppTemplate,
  verifyBusinessWhatsAppByFirestoreId,
} from '../../utils/whatsapp';
import {
  fetchOwnerPrimaryBusinessForGreeting,
  saveBusinessWhatsAppGreeting,
} from '../../services/firestoreSyncService';

export type GreetingObjectiveId =
  | 'quote'
  | 'booking'
  | 'order'
  | 'vip_consult'
  | 'promo';

export type GreetingToneId = 'warm' | 'direct' | 'professional' | 'urgent';

interface WhatsAppGreetingGeneratorProps {
  businessId?: string | null;
  businessName: string;
  keyword?: string;
  category: string;
  city: string;
  neighborhood?: string;
  whatsapp: string;
  openingHours?: string;
  isDarkMode?: boolean;
  onSaved?: (savedTemplate: string, syncedToFirestore: boolean) => void;
}

const OBJECTIVES: Array<{
  id: GreetingObjectiveId;
  label: string;
  hint: string;
}> = [
  { id: 'quote', label: 'Orçamento Rápido', hint: 'Ideal para serviços e projetos sob medida' },
  { id: 'booking', label: 'Agendamento / Reserva', hint: 'Clínicas, estética, restaurantes e consultórios' },
  { id: 'order', label: 'Pedido / Delivery', hint: 'Lojas, alimentação e vendas diretas' },
  { id: 'vip_consult', label: 'Atendimento Consultivo', hint: 'Imobiliárias, advocacia, B2B e oficinas' },
  { id: 'promo', label: 'Condição Especial Guiaponto', hint: 'Atrai leads com benefício exclusivo' },
];

const TONES: Array<{ id: GreetingToneId; label: string }> = [
  { id: 'warm', label: 'Acolhedor & Próximo' },
  { id: 'direct', label: 'Direto & Objetivo' },
  { id: 'professional', label: 'Profissional & Consultivo' },
  { id: 'urgent', label: 'Alta Conversão' },
];

const TEMPLATE_VARIABLES: Array<{ token: string; label: string }> = [
  { token: '{empresa}', label: 'Nome da empresa' },
  { token: '{palavra_chave}', label: 'Palavra-chave principal' },
  { token: '{bairro}', label: 'Bairro' },
  { token: '{cidade}', label: 'Cidade' },
  { token: '{horario}', label: 'Horário' },
  { token: '{cliente}', label: 'Nome do cliente' },
];

function generateAutomatedGreetingVariations(params: {
  objective: GreetingObjectiveId;
  tone: GreetingToneId;
  includeClientName: boolean;
  mentionGuiaponto: boolean;
  includeQualifier: boolean;
  benefitText: string;
}): string[] {
  const {
    objective,
    tone,
    includeClientName,
    mentionGuiaponto,
    includeQualifier,
    benefitText,
  } = params;

  const clientIntro = includeClientName ? ' Meu nome é {cliente}.' : '';
  const sourcePhrase = mentionGuiaponto ? ' pelo Guiaponto' : '';
  const cleanBenefit = benefitText.trim();
  const benefitSuffix = cleanBenefit
    ? ` Gostaria de aproveitar a condição "${cleanBenefit}".`
    : '';

  const qualifierByObjective: Record<GreetingObjectiveId, string> = {
    quote: ' Vocês conseguem me passar valores e disponibilidade?',
    booking: ' Quais horários vocês têm livres para agendamento?',
    order: ' Pode me enviar o catálogo/cardápio atualizado para pedido?',
    vip_consult: ' Podemos conversar rapidamente sobre o que preciso?',
    promo: ' Essa condição ainda está válida para atendimento hoje?',
  };
  const qualifier = includeQualifier ? qualifierByObjective[objective] : '';

  const greetingsByTone: Record<GreetingToneId, [string, string, string]> = {
    warm: [
      `Olá, equipe da {empresa}!${clientIntro} Encontrei vocês${sourcePhrase}`,
      `Oi, tudo bem?${clientIntro} Vi o perfil da {empresa}${sourcePhrase}`,
      `Olá!${clientIntro} Adorei conhecer a {empresa} em {bairro}${sourcePhrase}`,
    ],
    direct: [
      `Olá, {empresa}!${clientIntro} Cheguei até vocês${sourcePhrase}`,
      `Oi, {empresa}.${clientIntro} Encontrei seu contato${sourcePhrase}`,
      `Olá!${clientIntro} Vi a {empresa} ({palavra_chave})${sourcePhrase}`,
    ],
    professional: [
      `Olá, equipe {empresa}.${clientIntro} Localizei o perfil de vocês${sourcePhrase}`,
      `Prezada equipe da {empresa},${clientIntro} encontrei sua empresa${sourcePhrase}`,
      `Olá!${clientIntro} Conheci o trabalho da {empresa} em {cidade}${sourcePhrase}`,
    ],
    urgent: [
      `Olá, {empresa}!${clientIntro} Acabei de encontrar vocês${sourcePhrase}`,
      `Oi, equipe da {empresa}!${clientIntro} Vi seu destaque${sourcePhrase}`,
      `Olá!${clientIntro} Preciso de atendimento em {palavra_chave} e vi a {empresa}${sourcePhrase}`,
    ],
  };

  const bodiesByObjective: Record<GreetingObjectiveId, [string, string, string]> = {
    quote: [
      ' e gostaria de solicitar um orçamento personalizado para {palavra_chave}.',
      ' e quero entender como funciona o atendimento e os valores de vocês.',
      ' e preciso de uma cotação rápida para um serviço em {cidade}.',
    ],
    booking: [
      ' e gostaria de verificar horários disponíveis para agendar um atendimento.',
      ' e quero fazer uma reserva com vocês.',
      ' e gostaria de marcar um horário no período de {horario}.',
    ],
    order: [
      ' e gostaria de fazer um pedido ou consultar opções disponíveis hoje.',
      ' e quero saber os produtos/serviços disponíveis para entrega ou retirada em {bairro}.',
      ' e gostaria de receber os preços e condições para fechar meu pedido.',
    ],
    vip_consult: [
      ' e gostaria de tirar algumas dúvidas com um especialista de {palavra_chave}.',
      ' e busco uma orientação profissional para o meu caso.',
      ' e quero conhecer melhor os diferenciais e soluções da {empresa}.',
    ],
    promo: [
      ' e tenho interesse na condição especial anunciada para clientes de {cidade}.',
      ' e gostaria de garantir o benefício exclusivo da vitrine.',
      ' e quero saber como funciona a oferta ativa da {empresa}.',
    ],
  };

  const toneStarts = greetingsByTone[tone];
  const objectiveBodies = bodiesByObjective[objective];

  return [0, 1, 2].map((idx) =>
    `${toneStarts[idx]}${objectiveBodies[idx]}${benefitSuffix}${qualifier}`
      .replace(/\s{2,}/g, ' ')
      .trim()
      .slice(0, 600)
  );
}

export function WhatsAppGreetingGenerator({
  businessId: initialBusinessId,
  businessName,
  keyword,
  category,
  city,
  neighborhood = '',
  whatsapp,
  openingHours = '08:00 às 18:00',
  isDarkMode = false,
  onSaved,
}: WhatsAppGreetingGeneratorProps) {
  const [resolvedBusinessId, setResolvedBusinessId] = useState<string>(
    String(initialBusinessId || '').trim()
  );
  const [resolvedBusinessName, setResolvedBusinessName] = useState<string>(businessName);
  const [resolvedWhatsapp, setResolvedWhatsapp] = useState<string>(whatsapp);

  const [objective, setObjective] = useState<GreetingObjectiveId>('quote');
  const [tone, setTone] = useState<GreetingToneId>('warm');
  const [includeClientName, setIncludeClientName] = useState<boolean>(true);
  const [mentionGuiaponto, setMentionGuiaponto] = useState<boolean>(true);
  const [includeQualifier, setIncludeQualifier] = useState<boolean>(true);
  const [benefitText, setBenefitText] = useState<string>('');
  const [variationIndex, setVariationIndex] = useState<number>(0);

  const [templateText, setTemplateText] = useState<string>(() => {
    const saved = getSavedWhatsAppGreeting(initialBusinessId, businessName);
    return saved || DEFAULT_WHATSAPP_GREETING;
  });
  const [activeSavedTemplate, setActiveSavedTemplate] = useState<string>(() =>
    getSavedWhatsAppGreeting(initialBusinessId, businessName)
  );
  const [previewLeadName, setPreviewLeadName] = useState<string>('Mariana Silva');

  const [isLoadingOwnerBusiness, setIsLoadingOwnerBusiness] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveFeedback, setSaveFeedback] = useState<{
    type: 'success' | 'info' | 'error';
    text: string;
  } | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  // Resolve the owner's authoritative Firestore business document (ID + WhatsApp + saved greeting)
  useEffect(() => {
    let cancelled = false;
    setIsLoadingOwnerBusiness(true);

    const hydrateOwnerBusiness = async () => {
      try {
        const owned = await fetchOwnerPrimaryBusinessForGreeting({
          preferredBusinessId: initialBusinessId,
          preferredBusinessName: businessName,
        });
        if (cancelled) return;

        const targetId = owned?.id || String(initialBusinessId || '').trim();
        if (targetId) {
          setResolvedBusinessId(targetId);
        }
        if (owned?.name) {
          setResolvedBusinessName(owned.name);
        }

        if (targetId) {
          const verified = await verifyBusinessWhatsAppByFirestoreId({
            businessId: targetId,
            candidateWhatsapp: owned?.whatsapp || whatsapp,
            forceRefresh: false,
          });
          if (cancelled) return;
          if (verified.whatsapp) {
            setResolvedWhatsapp(verified.formatted || verified.whatsapp);
          }
          const loadedGreeting =
            owned?.whatsappGreetingTemplate ||
            verified.whatsappGreetingTemplate ||
            getSavedWhatsAppGreeting(targetId, owned?.name || businessName);
          if (loadedGreeting) {
            setTemplateText(loadedGreeting);
            setActiveSavedTemplate(loadedGreeting);
          }
        } else {
          const fallbackGreeting = getSavedWhatsAppGreeting(null, businessName);
          if (fallbackGreeting) {
            setTemplateText(fallbackGreeting);
            setActiveSavedTemplate(fallbackGreeting);
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoadingOwnerBusiness(false);
        }
      }
    };

    void hydrateOwnerBusiness();

    return () => {
      cancelled = true;
    };
  }, [initialBusinessId, businessName, whatsapp]);

  const variations = useMemo(
    () =>
      generateAutomatedGreetingVariations({
        objective,
        tone,
        includeClientName,
        mentionGuiaponto,
        includeQualifier,
        benefitText,
      }),
    [objective, tone, includeClientName, mentionGuiaponto, includeQualifier, benefitText]
  );

  const handleGenerateNow = (nextIndex?: number) => {
    const idx =
      typeof nextIndex === 'number'
        ? nextIndex % variations.length
        : (variationIndex + 1) % variations.length;
    setVariationIndex(idx);
    setTemplateText(variations[idx]);
    setSaveFeedback(null);
  };

  const handleInsertVariable = (token: string) => {
    setTemplateText((prev) => {
      const separator = prev.trim().length > 0 && !prev.endsWith(' ') ? ' ' : '';
      return `${prev}${separator}${token}`.slice(0, 600);
    });
    setSaveFeedback(null);
  };

  const renderedPreviewMessage = useMemo(
    () =>
      interpolateWhatsAppTemplate(templateText, {
        businessName: resolvedBusinessName || businessName,
        keyword: keyword || '',
        category,
        neighborhood,
        city,
        openingHours,
        customerName: previewLeadName,
      }),
    [
      templateText,
      resolvedBusinessName,
      businessName,
      keyword,
      category,
      neighborhood,
      city,
      openingHours,
      previewLeadName,
    ]
  );

  const testWhatsappUrl = useMemo(
    () => buildWhatsAppUrl(resolvedWhatsapp || whatsapp, renderedPreviewMessage),
    [resolvedWhatsapp, whatsapp, renderedPreviewMessage]
  );

  const qualityChecks = useMemo(() => {
    const clean = templateText.trim();
    const checks = [
      {
        label: 'Saudação clara de abertura',
        passed: /^(ol[aá]|oi|bom dia|boa tarde|boa noite|prezad)/i.test(clean),
      },
      {
        label: 'Rastreamento de origem (Guiaponto)',
        passed: /guiaponto/i.test(clean),
      },
      {
        label: 'Chamada para ação ou pergunta',
        passed: /\?|orçamento|agendar|horário|pedido|catálogo|cardápio|valores|oferta|condição/i.test(clean),
      },
      {
        label: 'Tamanho ideal para celular (45 a 280 caracteres)',
        passed: clean.length >= 45 && clean.length <= 280,
      },
    ];
    const score = Math.round(
      (checks.filter((c) => c.passed).length / checks.length) * 100
    );
    return { checks, score };
  }, [templateText]);

  const handleSaveDefaultTemplate = async () => {
    const trimmed = templateText.trim();
    if (trimmed.length < 15) {
      setSaveFeedback({
        type: 'error',
        text: 'Escreva ou gere uma mensagem com pelo menos 15 caracteres antes de salvar.',
      });
      return;
    }

    setIsSaving(true);
    setSaveFeedback(null);

    try {
      const result = await saveBusinessWhatsAppGreeting({
        businessId: resolvedBusinessId || undefined,
        businessName: resolvedBusinessName || businessName,
        greetingTemplate: trimmed,
      });

      if (result.businessId) {
        setResolvedBusinessId(result.businessId);
      }
      setActiveSavedTemplate(trimmed);
      setSaveFeedback({
        type: result.savedToFirestore ? 'success' : 'info',
        text: result.savedToFirestore
          ? 'Mensagem padrão salva no Firestore! Todos os novos leads no WhatsApp já começarão com este modelo.'
          : 'Mensagem padrão salva localmente! Ela já está ativa no botão de WhatsApp da sua empresa.',
      });
      onSaved?.(trimmed, result.savedToFirestore);
    } catch (err: any) {
      setSaveFeedback({
        type: 'error',
        text:
          err?.message ||
          'Não foi possível salvar a mensagem agora. Tente novamente em instantes.',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleCopyPreview = async () => {
    try {
      await navigator.clipboard.writeText(renderedPreviewMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleRestoreDefault = () => {
    setTemplateText(DEFAULT_WHATSAPP_GREETING);
    setSaveFeedback(null);
  };

  const cardSurface = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-white'
    : 'bg-white border-slate-200/80 text-slate-900';
  const mutedText = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const subSurface = isDarkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200/80';

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 rounded-3xl p-5 sm:p-7 text-white border border-slate-800 shadow-xl relative overflow-hidden">
        <div className="absolute -right-12 -top-12 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold uppercase tracking-wider">
              <Zap className="w-3.5 h-3.5" />
              <span>Conversão Automática no WhatsApp</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
              Gerador de Mensagem Padrão de Boas-Vindas
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Personalize a mensagem automática que já aparece preenchida quando um cliente clica
              no botão de WhatsApp da sua empresa. Mensagens guiadas por objetivo aumentam em até{' '}
              <strong className="text-emerald-300">2,4x</strong> a taxa de resposta e fechamento.
            </p>
          </div>

          <div className="bg-white/5 border border-white/10 rounded-2xl p-4 space-y-2 min-w-[240px] shrink-0">
            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <span className="font-bold uppercase tracking-wider">Empresa vinculada</span>
              {resolvedBusinessId ? (
                <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  ID Verificado
                </span>
              ) : (
                <span className="text-amber-300 font-bold">Perfil Local</span>
              )}
            </div>
            <div className="font-black text-sm text-white truncate">
              {resolvedBusinessName || businessName}
            </div>
            <div className="flex items-center gap-1.5 text-xs font-mono text-emerald-300">
              <Phone className="w-3.5 h-3.5 shrink-0" />
              <span>{formatWhatsAppDisplay(resolvedWhatsapp || whatsapp) || whatsapp}</span>
            </div>
            {isLoadingOwnerBusiness && (
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Sincronizando dados do negócio...</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Split: Left Config + Editor | Right Live WhatsApp Preview & Conversion Score */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left 7 Cols: Automated Generator Controls + Template Editor */}
        <div className="xl:col-span-7 space-y-6">
          {/* Step 1: Automated Configuration */}
          <div className={`rounded-3xl p-5 sm:p-6 border shadow-sm space-y-5 ${cardSurface}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#FE3A18]/10 text-[#FE3A18] flex items-center justify-center shrink-0">
                  <Sliders className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-black">
                    1. Configurar Gerador Automático
                  </h3>
                  <p className={`text-xs ${mutedText}`}>
                    Escolha o objetivo e o tom para gerar modelos prontos de alta conversão.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => handleGenerateNow(0)}
                className="px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs shadow-md shadow-[#FE3A18]/20 transition-all inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Gerar Modelo Agora</span>
              </button>
            </div>

            {/* Objective Selector */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Objetivo do Lead
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {OBJECTIVES.map((item) => {
                  const active = objective === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setObjective(item.id);
                        const nextList = generateAutomatedGreetingVariations({
                          objective: item.id,
                          tone,
                          includeClientName,
                          mentionGuiaponto,
                          includeQualifier,
                          benefitText,
                        });
                        setVariationIndex(0);
                        setTemplateText(nextList[0]);
                        setSaveFeedback(null);
                      }}
                      className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                        active
                          ? 'border-[#FE3A18] bg-[#FE3A18]/5 ring-1 ring-[#FE3A18]/30'
                          : isDarkMode
                          ? 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                          : 'border-slate-200 bg-slate-50/70 hover:border-slate-300'
                      }`}
                    >
                      <div className="text-xs font-extrabold">{item.label}</div>
                      <div className={`text-[11px] mt-0.5 leading-snug ${mutedText}`}>
                        {item.hint}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Tone Selector */}
            <div className="space-y-2">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Tom da Mensagem
              </label>
              <div className="flex flex-wrap gap-2">
                {TONES.map((t) => {
                  const active = tone === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setTone(t.id);
                        const nextList = generateAutomatedGreetingVariations({
                          objective,
                          tone: t.id,
                          includeClientName,
                          mentionGuiaponto,
                          includeQualifier,
                          benefitText,
                        });
                        setVariationIndex(0);
                        setTemplateText(nextList[0]);
                        setSaveFeedback(null);
                      }}
                      className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                          : isDarkMode
                          ? 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Conversion Boosters */}
            <div className={`p-4 rounded-2xl border space-y-3 ${subSurface}`}>
              <span className="block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Aceleradores de Conversão
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={includeClientName}
                    onChange={(e) => setIncludeClientName(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  <span>Incluir {'{cliente}'}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={mentionGuiaponto}
                    onChange={(e) => setMentionGuiaponto(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  <span>Citar origem Guiaponto</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer font-semibold">
                  <input
                    type="checkbox"
                    checked={includeQualifier}
                    onChange={(e) => setIncludeQualifier(e.target.checked)}
                    className="rounded accent-emerald-600"
                  />
                  <span>Pergunta qualificadora</span>
                </label>
              </div>

              <div className="pt-1">
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Benefício / Oferta Opcional (Ex: avaliação gratuita, 10% OFF no 1º pedido)
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Tag className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={80}
                      value={benefitText}
                      onChange={(e) => setBenefitText(e.target.value)}
                      placeholder="Ex: 10% OFF para clientes do Guiaponto"
                      className={`w-full pl-9 pr-3 py-2 rounded-xl border text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                        isDarkMode
                          ? 'bg-slate-900 border-slate-700 text-white placeholder:text-slate-500'
                          : 'bg-white border-slate-200 text-slate-900 placeholder:text-slate-400'
                      }`}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleGenerateNow()}
                    className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${
                      isDarkMode
                        ? 'bg-slate-800 border-slate-700 text-white hover:bg-slate-700'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Nova Variação</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Step 2: Editable Template & Variable Tokens */}
          <div className={`rounded-3xl p-5 sm:p-6 border shadow-sm space-y-4 ${cardSurface}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm sm:text-base font-black">
                  2. Editar Mensagem Padrão da Empresa
                </h3>
                <p className={`text-xs ${mutedText}`}>
                  Ajuste o texto livremente ou clique nas variáveis dinâmicas abaixo.
                </p>
              </div>
              <span
                className={`text-xs font-mono font-bold ${
                  templateText.length > 520 ? 'text-amber-500' : mutedText
                }`}
              >
                {templateText.length}/600
              </span>
            </div>

            {/* Dynamic Variable Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-400 mr-1">Inserir variável:</span>
              {TEMPLATE_VARIABLES.map((v) => (
                <button
                  key={v.token}
                  type="button"
                  onClick={() => handleInsertVariable(v.token)}
                  title={v.label}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono font-bold inline-flex items-center gap-1 transition-colors cursor-pointer ${
                    isDarkMode
                      ? 'bg-slate-950 border-slate-700 text-emerald-300 hover:border-emerald-500'
                      : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  <span>{v.token}</span>
                </button>
              ))}
            </div>

            <textarea
              rows={4}
              maxLength={600}
              value={templateText}
              onChange={(e) => {
                setTemplateText(e.target.value);
                setSaveFeedback(null);
              }}
              placeholder="Digite a mensagem inicial que o cliente enviará pelo WhatsApp..."
              className={`w-full p-4 rounded-2xl border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-emerald-500 ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-white placeholder:text-slate-500'
                  : 'bg-slate-50 border-slate-200 text-slate-900 focus:bg-white'
              }`}
            />

            {saveFeedback && (
              <div
                className={`p-3.5 rounded-2xl border text-xs font-semibold flex items-start gap-2 ${
                  saveFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : saveFeedback.type === 'info'
                    ? 'bg-sky-50 border-sky-200 text-sky-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{saveFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleRestoreDefault}
                className={`px-3.5 py-2.5 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                  isDarkMode
                    ? 'border-slate-700 text-slate-300 hover:bg-slate-800'
                    : 'border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restaurar Padrão</span>
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={() => void handleSaveDefaultTemplate()}
                className="px-5 py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white font-black text-xs sm:text-sm shadow-lg shadow-emerald-600/25 transition-all inline-flex items-center gap-2 cursor-pointer"
              >
                {isSaving ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>
                  {isSaving ? 'Salvando...' : 'Salvar como Mensagem Padrão da Empresa'}
                </span>
              </button>
            </div>
          </div>
        </div>

        {/* Right 5 Cols: Live WhatsApp Preview & Conversion Checklist */}
        <div className="xl:col-span-5 space-y-6">
          {/* WhatsApp Live Preview Card */}
          <div className={`rounded-3xl border shadow-sm overflow-hidden ${cardSurface}`}>
            <div className="bg-emerald-700 text-white px-5 py-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-sm font-black truncate">
                    {resolvedBusinessName || businessName}
                  </div>
                  <div className="text-[11px] text-emerald-100 font-mono truncate">
                    {formatWhatsAppDisplay(resolvedWhatsapp || whatsapp) || whatsapp} · online
                  </div>
                </div>
              </div>
              <span className="text-[10px] font-black uppercase tracking-wider bg-white/15 px-2.5 py-1 rounded-lg shrink-0">
                Prévia Real
              </span>
            </div>

            {/* Chat Wallpaper Area */}
            <div className="p-5 bg-[#ECE5DD] space-y-4">
              <div className="flex items-center justify-between gap-2 bg-white/80 backdrop-blur-sm rounded-xl px-3 py-2 border border-black/5">
                <span className="text-[11px] font-bold text-slate-600 shrink-0">
                  Simular cliente:
                </span>
                <input
                  type="text"
                  value={previewLeadName}
                  onChange={(e) => setPreviewLeadName(e.target.value)}
                  placeholder="Nome do cliente"
                  className="text-xs font-semibold text-slate-900 bg-transparent text-right focus:outline-none w-full"
                />
              </div>

              <div className="flex justify-end">
                <div className="max-w-[92%] rounded-2xl rounded-tr-sm bg-[#DCF8C6] text-slate-900 p-3.5 shadow-sm border border-emerald-200/70 space-y-1.5">
                  <p className="text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                    {renderedPreviewMessage}
                  </p>
                  <div className="flex items-center justify-end gap-1 text-[10px] text-emerald-800/70 font-mono">
                    <span>Agora</span>
                    <Check className="w-3 h-3" />
                  </div>
                </div>
              </div>
            </div>

            {/* Preview Actions */}
            <div className="p-4 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyPreview()}
                className={`flex-1 py-2.5 px-3.5 rounded-xl border text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer ${
                  isDarkMode
                    ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Copiado!' : 'Copiar Texto'}</span>
              </button>

              {testWhatsappUrl && (
                <a
                  href={testWhatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-sm"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>Testar no WhatsApp</span>
                </a>
              )}
            </div>
          </div>

          {/* Conversion Quality Score Card */}
          <div className={`rounded-3xl p-5 border shadow-sm space-y-4 ${cardSurface}`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h4 className="text-sm font-black">Índice de Conversão da Saudação</h4>
                <p className={`text-[11px] ${mutedText}`}>
                  Boas práticas para leads responderem mais rápido
                </p>
              </div>
              <div
                className={`px-3 py-1.5 rounded-xl font-mono font-black text-sm ${
                  qualityChecks.score >= 75
                    ? 'bg-emerald-500/15 text-emerald-600'
                    : 'bg-amber-500/15 text-amber-600'
                }`}
              >
                {qualityChecks.score}%
              </div>
            </div>

            <div className="space-y-2">
              {qualityChecks.checks.map((check) => (
                <div
                  key={check.label}
                  className={`flex items-center gap-2.5 text-xs p-2.5 rounded-xl border ${
                    check.passed
                      ? isDarkMode
                        ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                        : 'bg-emerald-50/70 border-emerald-200/80 text-emerald-800'
                      : isDarkMode
                      ? 'bg-slate-950 border-slate-800 text-slate-400'
                      : 'bg-slate-50 border-slate-200/80 text-slate-500'
                  }`}
                >
                  <CheckCircle2
                    className={`w-4 h-4 shrink-0 ${
                      check.passed ? 'text-emerald-500' : 'text-slate-300'
                    }`}
                  />
                  <span className="font-medium">{check.label}</span>
                </div>
              ))}
            </div>

            {activeSavedTemplate && (
              <div className={`p-3.5 rounded-2xl border text-xs space-y-1 ${subSurface}`}>
                <div className="flex items-center gap-1.5 font-extrabold text-emerald-600">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>Mensagem Padrão Ativa na Vitrine</span>
                </div>
                <p className={`text-[11px] leading-relaxed line-clamp-3 ${mutedText}`}>
                  &ldquo;{activeSavedTemplate}&rdquo;
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
