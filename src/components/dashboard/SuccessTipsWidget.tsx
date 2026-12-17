import React, { useMemo, useState } from 'react';
import {
  TrendingUp,
  Search,
  Check,
  Copy,
  ArrowUpRight,
  AlertCircle,
  CheckCircle2,
  MapPin,
  Sparkles,
  PlayCircle,
} from 'lucide-react';
import { normalizeCategoryName } from '../../utils/businessUrl';

export interface SuccessTipAd {
  id: string;
  title: string;
  category: string;
  price: string;
  status: 'Ativo' | 'Pausado' | 'Expirado' | 'Pendente';
  clicks: number;
  impressions: number;
  createdAt: string;
}

interface PersonalizedSeoTip {
  id: string;
  order: string;
  priorityText: string;
  title: string;
  diagnosis: string;
  recommendedLabel: string;
  recommendedCopy: string;
  actionType: 'apply_title' | 'add_keyword' | 'reactivate_ad' | 'open_seo';
  actionPayload: string;
  actionLabel: string;
  doneLabel: string;
}

interface AdSeoAnalysis {
  ctrValue: number;
  ctrFormatted: string;
  titleLength: number;
  isIdealTitleLength: boolean;
  hasGeoTerm: boolean;
  cityToken: string;
  statusSummary: string;
  statusTone: 'emerald' | 'amber' | 'rose' | 'sky';
  tips: PersonalizedSeoTip[];
}

export interface SuccessTipsWidgetProps {
  ads: SuccessTipAd[];
  businessName: string;
  cityRegion: string;
  isDarkMode?: boolean;
  onApplySeoTitle: (adId: string, newTitle: string) => void;
  onAddSeoKeyword: (keyword: string) => void;
  onReactivateAd: (adId: string) => void;
  onOpenSeoOptimizer: (adId: string) => void;
  onCreateFirstAd?: () => void;
}

function normalizeForCompare(value: string): string {
  return (value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractCityToken(cityRegion: string): string {
  const cleaned = (cityRegion || '').trim();
  if (!cleaned) return '';
  const beforeDash = cleaned.split(/\s*[-–/]\s*/)[0].trim();
  const commaParts = beforeDash.split(',').map((p) => p.trim()).filter(Boolean);
  const candidate = (commaParts.length >= 2 ? commaParts[commaParts.length - 1] : commaParts[0]) || '';
  const normalized = normalizeForCompare(candidate);
  if (
    !candidate ||
    normalized === 'brasil' ||
    normalized === 'todo o brasil' ||
    normalized === 'sua cidade' ||
    normalized === 'local'
  ) {
    return '';
  }
  return candidate;
}

function stripCityFromTitleBase(rawTitle: string, cityToken: string): string {
  let clean = (rawTitle || '')
    .split(/\s*(?:[-–|—·])\s*/)[0]
    .replace(/\bem\s+sua\s+cidade\b/gi, '')
    .trim();

  if (cityToken) {
    const cityRe = new RegExp(`(?:\\s+em\\s+)?${escapeRegExp(cityToken)}(?:\\s*[-/]\\s*[A-Z]{2})?`, 'gi');
    clean = clean.replace(cityRe, '').trim();
  }
  return clean.replace(/[\s,·|–—-]+$/g, '').trim();
}

function appendCityOnce(baseText: string, cityToken: string): string {
  if (!cityToken) return baseText;
  const normBase = normalizeForCompare(baseText);
  const normCity = normalizeForCompare(cityToken);
  if (normCity && normBase.includes(normCity)) {
    return baseText;
  }
  return `${baseText} em ${cityToken}`;
}

function shortenCategory(category: string): string {
  const cleanCat = normalizeCategoryName(category);
  if (!cleanCat) return 'Serviços Locais';
  return cleanCat.split('&')[0].trim();
}

function analyzeAdSeoPerformance(
  ad: SuccessTipAd,
  cityRegion: string,
  businessName: string
): AdSeoAnalysis {
  const ctrValue = ad.impressions > 0 ? (ad.clicks / ad.impressions) * 100 : 0;
  const ctrFormatted = ctrValue.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  });
  const titleLength = ad.title.trim().length;
  const isIdealTitleLength = titleLength >= 42 && titleLength <= 62;
  const cityToken = extractCityToken(cityRegion);
  const categoryShort = shortenCategory(ad.category);
  const baseName =
    stripCityFromTitleBase(ad.title, cityToken) ||
    stripCityFromTitleBase(businessName, cityToken) ||
    businessName ||
    ad.title;

  const normTitle = normalizeForCompare(ad.title);
  const normCity = normalizeForCompare(cityToken);
  const hasGeoTerm = cityToken
    ? normTitle.includes(normCity) ||
      /\b(ac|al|ap|am|ba|ce|df|es|go|ma|mt|ms|mg|pa|pb|pr|pe|pi|rj|rn|rs|ro|rr|sc|sp|se|to)\b/i.test(ad.title)
    : false;

  const hasVaguePrice =
    !ad.price ||
    ad.price.toLowerCase().includes('consulta') ||
    ad.price.toLowerCase().includes('combinar');

  let statusSummary = 'Tração estável';
  let statusTone: AdSeoAnalysis['statusTone'] = 'sky';

  if (ad.status !== 'Ativo') {
    statusSummary = `Anúncio ${ad.status.toLowerCase()}`;
    statusTone = 'rose';
  } else if (ad.impressions < 200) {
    statusSummary = 'Fase de indexação inicial';
    statusTone = 'sky';
  } else if (ctrValue < 3.5) {
    statusSummary = 'CTR abaixo do potencial';
    statusTone = 'amber';
  } else if (ctrValue >= 5.0) {
    statusSummary = 'Alta taxa de conversão';
    statusTone = 'emerald';
  } else {
    statusSummary = 'Desempenho intermediário';
    statusTone = 'sky';
  }

  const tips: PersonalizedSeoTip[] = [];
  const baseWithCity = appendCityOnce(baseName, cityToken);

  // Tip 1: Status or Headline CTR Optimization
  if (ad.status !== 'Ativo') {
    const refreshedTitle = cityToken
      ? `${baseWithCity} — ${categoryShort}`
      : `${baseName} — ${categoryShort} com Atendimento no WhatsApp`;
    tips.push({
      id: `${ad.id}-reactivate`,
      order: '01',
      priorityText: `Prioridade máxima · Status ${ad.status}`,
      title: cityToken
        ? `Reative o anúncio para recuperar indexação em ${cityToken}`
        : `Reative o anúncio para recuperar visibilidade orgânica`,
      diagnosis: `Enquanto estiver ${ad.status.toLowerCase()}, este anúncio deixa de acumular impressões orgânicas (hoje com ${ad.impressions.toLocaleString('pt-BR')} visualizações acumuladas).`,
      recommendedLabel: 'Ação imediata + título renovado sugerido',
      recommendedCopy: refreshedTitle,
      actionType: 'reactivate_ad',
      actionPayload: ad.id,
      actionLabel: 'Reativar agora',
      doneLabel: 'Reativado',
    });
  } else if (ad.impressions < 200) {
    const localTitle = cityToken
      ? `${baseWithCity} | ${categoryShort}`
      : `${baseName} | ${categoryShort}`;
    tips.push({
      id: `${ad.id}-seed-title`,
      order: '01',
      priorityText: `Prioridade alta · ${ad.impressions.toLocaleString('pt-BR')} impressões iniciais`,
      title: cityToken
        ? `Ancore cidade e categoria no título para acelerar o ranqueamento`
        : `Combine nome comercial e categoria no título para melhorar a busca`,
      diagnosis: cityToken
        ? `Anúncios novos ganham relevância local mais rápido quando combinam nome comercial, especialidade (${categoryShort}) e cidade (${cityToken}) nos primeiros 60 caracteres.`
        : `Combinar o nome comercial com a especialidade (${categoryShort}) nos primeiros 60 caracteres facilita a identificação nas buscas.`,
      recommendedLabel: `Título SEO sugerido (${localTitle.length} caracteres)`,
      recommendedCopy: localTitle,
      actionType: 'apply_title',
      actionPayload: localTitle,
      actionLabel: 'Aplicar título SEO',
      doneLabel: 'Título aplicado',
    });
  } else if (ctrValue < 3.5) {
    const hookTitle = `${baseWithCity} — ${hasVaguePrice ? 'Orçamento no WhatsApp' : ad.price}`;
    tips.push({
      id: `${ad.id}-boost-ctr`,
      order: '01',
      priorityText: `Prioridade alta · CTR atual de ${ctrFormatted}%`,
      title: `Inclua gancho direto de conversão no título para elevar o CTR`,
      diagnosis: `Seu anúncio já apareceu ${ad.impressions.toLocaleString('pt-BR')} vezes, mas recebeu ${ad.clicks.toLocaleString('pt-BR')} cliques (${ctrFormatted}%). Inserir proposta objetiva reduz hesitação na busca.`,
      recommendedLabel: `Título otimizado para cliques (${hookTitle.length} caracteres)`,
      recommendedCopy: hookTitle,
      actionType: 'apply_title',
      actionPayload: hookTitle,
      actionLabel: 'Aplicar título SEO',
      doneLabel: 'Título aplicado',
    });
  } else {
    const polishedTitle = `${baseWithCity} — ${ad.price || categoryShort}`;
    tips.push({
      id: `${ad.id}-scale-title`,
      order: '01',
      priorityText: `CTR sólido de ${ctrFormatted}% · ${ad.clicks.toLocaleString('pt-BR')} cliques`,
      title: hasGeoTerm || !cityToken
        ? `Mantenha a estrutura clara e destaque seu diferencial comercial`
        : `Adicione "${cityToken}" ao título para capturar buscas geolocalizadas`,
      diagnosis: `Com ${ad.clicks.toLocaleString('pt-BR')} cliques em ${ad.impressions.toLocaleString('pt-BR')} impressões (${ctrFormatted}% CTR), manter o título objetivo amplia o alcance sem repetição.`,
      recommendedLabel: `Variação SEO recomendada (${polishedTitle.length} caracteres)`,
      recommendedCopy: polishedTitle,
      actionType: 'apply_title',
      actionPayload: polishedTitle,
      actionLabel: 'Aplicar título SEO',
      doneLabel: 'Título aplicado',
    });
  }

  // Tip 2: Local Long-Tail Keyword tailored to category & real city
  const longTailKeyword = cityToken
    ? `${categoryShort} em ${cityToken}`
    : `${categoryShort} Atendimento WhatsApp`;
  tips.push({
    id: `${ad.id}-local-keyword`,
    order: '02',
    priorityText: hasGeoTerm
      ? `SEO Local · Reforço de cauda longa`
      : cityToken
      ? `Oportunidade · Sem termo regional no título`
      : `SEO · Termo comercial principal`,
    title: cityToken
      ? `Adicione palavra-chave regional de alta intenção de busca`
      : `Adicione palavra-chave específica da sua categoria`,
    diagnosis: cityToken
      ? hasGeoTerm
        ? `Indexar a busca exata "${longTailKeyword}" aumenta a correspondência em pesquisas locais no Google.`
        : `O título atual ("${ad.title}") ainda não cita "${cityToken}". Cadastrar essa palavra-chave conecta seu anúncio a clientes locais.`
      : `Cadastrar termos específicos de "${categoryShort}" ajuda clientes a encontrarem seu serviço com mais facilidade.`,
    recommendedLabel: 'Palavra-chave recomendada para indexação',
    recommendedCopy: longTailKeyword,
    actionType: 'add_keyword',
    actionPayload: longTailKeyword,
    actionLabel: 'Adicionar palavra-chave',
    doneLabel: 'Adicionada ao SEO',
  });

  // Tip 3: Offer / Rich Snippet / Length Check
  const offerKeyword = hasVaguePrice
    ? `${categoryShort} Orçamento WhatsApp`
    : `${categoryShort} ${ad.price}`;

  tips.push({
    id: `${ad.id}-serp-snippet`,
    order: '03',
    priorityText: isIdealTitleLength
      ? `Meta tamanho ideal (${titleLength} caracteres)`
      : `Título com ${titleLength} caracteres · Meta ideal 42–62`,
    title: hasVaguePrice
      ? `Substitua termos genéricos por oferta clara e botão de WhatsApp`
      : `Gere meta descrição completa no Otimizador SERP para Google`,
    diagnosis: hasVaguePrice
      ? `Anúncios que explicitam faixa de valor, avaliação gratuita ou resposta rápida geram mais cliques qualificados.`
      : `Seu título tem ${titleLength} caracteres${isIdealTitleLength ? ' (comprimento ideal para o Google)' : ' (ajuste no Otimizador para evitar cortes na SERP)'}. Configure a meta descrição para destacar "${ad.price}" na prévia do Google.`,
    recommendedLabel: hasVaguePrice ? 'Termo comercial sugerido' : 'Configuração no Google SERP',
    recommendedCopy: offerKeyword,
    actionType: 'open_seo',
    actionPayload: ad.id,
    actionLabel: 'Abrir Otimizador SEO',
    doneLabel: 'Aberto',
  });

  return {
    ctrValue,
    ctrFormatted,
    titleLength,
    isIdealTitleLength,
    hasGeoTerm,
    cityToken: cityToken || 'Brasil',
    statusSummary,
    statusTone,
    tips,
  };
}

export const SuccessTipsWidget: React.FC<SuccessTipsWidgetProps> = ({
  ads,
  businessName,
  cityRegion,
  isDarkMode = false,
  onApplySeoTitle,
  onAddSeoKeyword,
  onReactivateAd,
  onOpenSeoOptimizer,
  onCreateFirstAd,
}) => {
  const defaultAdId = useMemo(() => {
    const activeFirst = ads.find((a) => a.status === 'Ativo');
    return activeFirst?.id || ads[0]?.id || '';
  }, [ads]);

  const [selectedAdId, setSelectedAdId] = useState<string>(defaultAdId);
  const [appliedActionIds, setAppliedActionIds] = useState<Record<string, boolean>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedAd = useMemo(
    () => ads.find((a) => a.id === selectedAdId) || ads[0] || null,
    [ads, selectedAdId]
  );

  const analysis = useMemo(() => {
    if (!selectedAd) return null;
    return analyzeAdSeoPerformance(selectedAd, cityRegion, businessName);
  }, [selectedAd, cityRegion, businessName]);

  const surfaceClass = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/80 text-slate-900';
  const dividerClass = isDarkMode ? 'border-slate-800' : 'border-slate-100';
  const divideListClass = isDarkMode ? 'divide-slate-800' : 'divide-slate-100';
  const mutedTextClass = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const subSurfaceClass = isDarkMode
    ? 'bg-slate-950/70 border-slate-800 text-slate-200'
    : 'bg-slate-50 border-slate-200/70 text-slate-800';

  const handleTipAction = (tip: PersonalizedSeoTip) => {
    if (!selectedAd) return;
    if (tip.actionType === 'apply_title') {
      onApplySeoTitle(selectedAd.id, tip.actionPayload);
    } else if (tip.actionType === 'add_keyword') {
      onAddSeoKeyword(tip.actionPayload);
    } else if (tip.actionType === 'reactivate_ad') {
      onReactivateAd(tip.actionPayload);
    } else if (tip.actionType === 'open_seo') {
      onOpenSeoOptimizer(tip.actionPayload);
    }
    setAppliedActionIds((prev) => ({ ...prev, [tip.id]: true }));
  };

  const handleCopySuggestion = (tip: PersonalizedSeoTip) => {
    navigator.clipboard?.writeText(tip.recommendedCopy);
    setCopiedId(tip.id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  if (!selectedAd || !analysis) {
    return (
      <section
        aria-label="Dicas de Sucesso e SEO"
        className={`rounded-3xl border shadow-sm p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${surfaceClass}`}
      >
        <div className="space-y-1">
          <h3 className="text-lg font-extrabold tracking-tight">Dicas de Sucesso · SEO</h3>
          <p className={`text-sm ${mutedTextClass}`}>
            Cadastre ou publique seu primeiro anúncio para receber recomendações de SEO baseadas em cliques e impressões reais.
          </p>
        </div>
        {onCreateFirstAd && (
          <button
            type="button"
            onClick={onCreateFirstAd}
            className="px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            Criar 1º Anúncio
          </button>
        )}
      </section>
    );
  }

  const toneTextClass =
    analysis.statusTone === 'emerald'
      ? isDarkMode
        ? 'text-emerald-400'
        : 'text-emerald-700'
      : analysis.statusTone === 'amber'
      ? isDarkMode
        ? 'text-amber-400'
        : 'text-amber-700'
      : analysis.statusTone === 'rose'
      ? isDarkMode
        ? 'text-rose-400'
        : 'text-rose-700'
      : isDarkMode
      ? 'text-sky-400'
      : 'text-sky-700';

  return (
    <section
      aria-label="Dicas de Sucesso e SEO Personalizado"
      className={`rounded-3xl border shadow-sm overflow-hidden ${surfaceClass}`}
    >
      {/* Header Row */}
      <div className={`p-5 sm:p-7 border-b flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${dividerClass}`}>
        <div className="space-y-1 min-w-0">
          <div className={`flex flex-wrap items-center gap-2 text-xs font-medium ${mutedTextClass}`}>
            <span>Dicas de Sucesso</span>
            <span aria-hidden="true">·</span>
            <span>SEO Orientado por Desempenho</span>
            <span aria-hidden="true">·</span>
            <span>{analysis.cityToken}</span>
          </div>
          <h3 className="text-lg sm:text-xl font-black tracking-tight">
            Recomendações de SEO para o seu Anúncio
          </h3>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 shrink-0">
          {ads.length > 1 && (
            <select
              aria-label="Selecionar anúncio para análise de SEO"
              value={selectedAd.id}
              onChange={(e) => setSelectedAdId(e.target.value)}
              className={`min-h-[44px] sm:min-h-[40px] px-3.5 py-2 rounded-xl border text-xs font-bold focus:outline-none focus:ring-2 focus:ring-[#FE3A18] cursor-pointer max-w-full sm:max-w-[260px] truncate ${
                isDarkMode
                  ? 'bg-slate-950 border-slate-700 text-slate-100'
                  : 'bg-slate-50 border-slate-200 text-slate-800'
              }`}
            >
              {ads.map((ad) => (
                <option key={ad.id} value={ad.id}>
                  {ad.title} ({ad.clicks} cliques)
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => onOpenSeoOptimizer(selectedAd.id)}
            className={`min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
              isDarkMode
                ? 'border-slate-700 hover:bg-slate-800 text-slate-200'
                : 'border-slate-200 hover:bg-slate-50 text-slate-700'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>Otimizador SERP</span>
            <ArrowUpRight className="w-3.5 h-3.5 shrink-0" />
          </button>
        </div>
      </div>

      {/* Live Performance Diagnostic Strip (Tabular Numerals, Hairline Grid) */}
      <div className={`grid grid-cols-2 lg:grid-cols-4 border-b divide-y lg:divide-y-0 lg:divide-x ${dividerClass} ${divideListClass}`}>
        <div className="p-4 sm:px-7 sm:py-4 space-y-1">
          <span className={`text-xs font-medium block ${mutedTextClass}`}>Diagnóstico atual</span>
          <div className={`flex items-center gap-1.5 text-sm font-extrabold ${toneTextClass}`}>
            {analysis.statusTone === 'emerald' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : analysis.statusTone === 'amber' || analysis.statusTone === 'rose' ? (
              <AlertCircle className="w-4 h-4 shrink-0" />
            ) : (
              <TrendingUp className="w-4 h-4 shrink-0" />
            )}
            <span className="truncate">{analysis.statusSummary}</span>
          </div>
        </div>

        <div className="p-4 sm:px-7 sm:py-4 space-y-1">
          <span className={`text-xs font-medium block ${mutedTextClass}`}>Taxa de cliques (CTR)</span>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-base font-black">{analysis.ctrFormatted}%</span>
            <span className={`text-xs ${mutedTextClass}`}>
              {selectedAd.clicks.toLocaleString('pt-BR')} / {selectedAd.impressions.toLocaleString('pt-BR')} imp.
            </span>
          </div>
        </div>

        <div className="p-4 sm:px-7 sm:py-4 space-y-1">
          <span className={`text-xs font-medium block ${mutedTextClass}`}>Título no Google</span>
          <div className="flex items-baseline gap-2 tabular-nums">
            <span className="text-base font-black">{analysis.titleLength} car.</span>
            <span className={`text-xs ${analysis.isIdealTitleLength ? 'text-emerald-600 font-semibold' : mutedTextClass}`}>
              {analysis.isIdealTitleLength ? 'Tamanho ideal' : 'Meta 42–62'}
            </span>
          </div>
        </div>

        <div className="p-4 sm:px-7 sm:py-4 space-y-1">
          <span className={`text-xs font-medium block ${mutedTextClass}`}>Âncora geográfica</span>
          <div className="flex items-center gap-1.5 text-sm font-bold">
            <MapPin className="w-3.5 h-3.5 shrink-0 text-[#FE3A18]" />
            <span className="truncate">
              {analysis.hasGeoTerm ? `${analysis.cityToken} presente` : `Sem "${analysis.cityToken}" no título`}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Personalized SEO Action Rows */}
      <div className={`divide-y ${divideListClass}`}>
        {analysis.tips.map((tip) => {
          const isApplied = !!appliedActionIds[tip.id];
          const isCopied = copiedId === tip.id;

          return (
            <div
              key={tip.id}
              className="p-5 sm:px-7 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4 sm:gap-6"
            >
              <div className="space-y-2 min-w-0 flex-1">
                <div className={`flex flex-wrap items-center gap-2 text-xs ${mutedTextClass}`}>
                  <span className="font-mono font-bold tabular-nums">{tip.order}.</span>
                  <span>{tip.priorityText}</span>
                </div>

                <h4 className="text-sm sm:text-base font-extrabold leading-snug">
                  {tip.title}
                </h4>

                <p className={`text-xs sm:text-sm leading-relaxed max-w-3xl ${mutedTextClass}`}>
                  {tip.diagnosis}
                </p>

                <div className={`mt-2 px-3.5 py-2.5 rounded-xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${subSurfaceClass}`}>
                  <div className="min-w-0">
                    <span className={`block text-[11px] font-medium ${mutedTextClass}`}>
                      {tip.recommendedLabel}
                    </span>
                    <span className="font-bold break-words">{tip.recommendedCopy}</span>
                  </div>
                </div>
              </div>

              <div className="flex flex-row sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleTipAction(tip)}
                  className={`min-h-[44px] sm:min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isApplied
                      ? 'bg-emerald-600 text-white'
                      : 'bg-[#FE3A18] hover:bg-[#e33315] text-white'
                  }`}
                >
                  {isApplied ? (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" />
                      <span>{tip.doneLabel}</span>
                    </>
                  ) : tip.actionType === 'reactivate_ad' ? (
                    <>
                      <PlayCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>{tip.actionLabel}</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5 shrink-0" />
                      <span>{tip.actionLabel}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopySuggestion(tip)}
                  className={`min-h-[44px] sm:min-h-[38px] px-4 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 hover:bg-slate-800 text-slate-300'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-600'
                  }`}
                >
                  {isCopied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};
