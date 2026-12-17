import React, { useState } from 'react';
import {
  Info,
  Search,
  MapPin,
  CheckCircle2,
  Check,
  Target,
  ShieldCheck,
  ExternalLink
} from 'lucide-react';

export interface GrowthOpportunityItem {
  id: string;
  title: string;
  summary: string;
  recommendedAction: string;
  estimatedMonthlyLeads: string;
  targetZone: string;
  priority: string;
}

interface AILocalTrendsDashboardProps {
  defaultBusinessName?: string;
  defaultCategory?: string;
  onAwardXp?: (points: number, reason: string) => void;
  onApplyOpportunity?: (opportunity: GrowthOpportunityItem) => void;
}

const QUALITATIVE_SEO_ACTIONS: GrowthOpportunityItem[] = [
  {
    id: 'qual-seo-1',
    title: 'Padronize título e cidade real no anúncio',
    summary:
      'Inclua o nome da empresa, o serviço principal e a sua cidade real uma única vez no título para facilitar o entendimento de quem pesquisa no Google.',
    recommendedAction:
      'Revise o título em Meus Anúncios → Editar e garanta que a categoria corresponda exatamente ao seu segmento.',
    estimatedMonthlyLeads: 'Boas práticas SEO',
    targetZone: 'Busca Orgânica Local',
    priority: 'Recomendado',
  },
  {
    id: 'qual-seo-2',
    title: 'Mantenha foto real e WhatsApp verificado',
    summary:
      'Empresas com foto nítida do espaço ou serviço e WhatsApp correto convertem melhor visitantes interessados em orçamento.',
    recommendedAction:
      'Atualize a foto principal do negócio em Meus Anúncios → Editar e confirme seu número com DDD.',
    estimatedMonthlyLeads: 'Conversão Direta',
    targetZone: 'Página Oficial da Empresa',
    priority: 'Recomendado',
  },
  {
    id: 'qual-seo-3',
    title: 'Acompanhe impressões reais no Google Search Console',
    summary:
      'Para consultar volumes reais de pesquisa, consultas exatas e cliques do Google na sua cidade, conecte seu domínio ao Google Search Console ou Planejador de Palavras-Chave.',
    recommendedAction:
      'Use o Google Search Console para auditar consultas reais sem depender de estimativas artificiais.',
    estimatedMonthlyLeads: 'Fonte Auditável',
    targetZone: 'Google Search Console',
    priority: 'Integração Externa',
  },
];

export function AILocalTrendsDashboard({
  defaultBusinessName = 'Meu Negócio Local',
  defaultCategory = 'Serviços & Profissionais',
  onAwardXp,
  onApplyOpportunity
}: AILocalTrendsDashboardProps) {
  const [appliedOpportunityIds, setAppliedOpportunityIds] = useState<string[]>([]);

  const handleApplyQualitativeAction = (opp: GrowthOpportunityItem) => {
    if (!appliedOpportunityIds.includes(opp.id)) {
      setAppliedOpportunityIds((prev) => [...prev, opp.id]);
    }
    if (onAwardXp) {
      onAwardXp(40, `Checklist de visibilidade aplicado: ${opp.title}`);
    }
    if (onApplyOpportunity) {
      onApplyOpportunity(opp);
    }
  };

  return (
    <div className="bg-slate-950 text-white rounded-3xl border border-slate-800 shadow-2xl overflow-hidden relative">
      {/* Header */}
      <div className="p-5 sm:p-8 border-b border-slate-800/90 space-y-5">
        <div className="space-y-2 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>Transparência de Dados · Sem Volumes Fictícios</span>
          </div>

          <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            Indicadores de Volume de Buscas & Oportunidades Locais
          </h3>

          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            Para <strong className="text-white">{defaultBusinessName}</strong> ({defaultCategory}), o Guiaponto não exibe estimativas fictícias de volume mensal de buscas ou taxas inventadas.
          </p>
        </div>

        {/* Honest Transparency Notice (Item 18) */}
        <div className="rounded-2xl bg-slate-900 border border-amber-500/30 p-4 sm:p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-400 shrink-0">
            <Info className="w-5 h-5" />
          </div>
          <div className="space-y-1.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
            <div className="font-extrabold text-amber-300">
              Volume mensal de buscas requer integração com fonte verificável
            </div>
            <p className="text-slate-300">
              Números de volume mensal de pesquisa por cidade (ex.: Google Ads Keyword Planner ou Google Search Console) dependem de conexão externa auditável. Enquanto essa integração não estiver conectada, exibimos apenas seus dados reais de visualizações e cliques na aba <strong>Desempenho</strong>, além de recomendações práticas de SEO local abaixo.
            </p>
            <div className="pt-1 flex flex-wrap items-center gap-3 text-xs">
              <a
                href="https://search.google.com/search-console/about"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold text-emerald-400 hover:text-emerald-300 underline"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Google Search Console</span>
                <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href="https://ads.google.com/intl/pt-BR_br/home/tools/keyword-planner/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold text-sky-400 hover:text-sky-300 underline"
              >
                <Target className="w-3.5 h-3.5" />
                <span>Planejador de Palavras-Chave do Google</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>
        </div>
      </div>

      {/* Qualitative, Non-Fabricated Action Recommendations */}
      <div className="p-5 sm:p-8 space-y-5">
        <div className="flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-400">
          <CheckCircle2 className="w-4 h-4 text-[#FE3A18] shrink-0" />
          <span>Boas Práticas Comprovadas de Visibilidade Local</span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 sm:gap-6">
          {QUALITATIVE_SEO_ACTIONS.map((opp, idx) => {
            const isApplied = appliedOpportunityIds.includes(opp.id);
            return (
              <div
                key={opp.id}
                className="bg-slate-900/95 border border-slate-800 rounded-2xl p-4 sm:p-6 flex flex-col justify-between space-y-5"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] font-black uppercase tracking-wider text-slate-300 bg-slate-800 px-2.5 py-1 rounded-lg border border-slate-700">
                      Passo #{idx + 1} · {opp.priority}
                    </span>
                    <span className="text-[11px] font-semibold text-emerald-400">
                      {opp.estimatedMonthlyLeads}
                    </span>
                  </div>

                  <h4 className="font-black text-base text-white leading-snug">
                    {opp.title}
                  </h4>

                  <p className="text-xs text-slate-300 leading-relaxed">
                    {opp.summary}
                  </p>

                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-amber-400 block">
                      Ação sugerida:
                    </span>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {opp.recommendedAction}
                    </p>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-800 space-y-3">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                    <MapPin className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                    <span>{opp.targetZone}</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleApplyQualitativeAction(opp)}
                    className={`w-full py-2.5 px-4 rounded-xl font-extrabold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer ${
                      isApplied
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                        : 'bg-[#FE3A18] hover:bg-[#e33315] text-white'
                    }`}
                  >
                    <Check className="w-4 h-4" />
                    <span>{isApplied ? 'Ação concluída' : 'Marcar como aplicada'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
