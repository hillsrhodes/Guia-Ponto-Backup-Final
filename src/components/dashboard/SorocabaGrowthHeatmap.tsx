import React, { useState, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  MapPin,
  Flame,
  TrendingUp,
  Target,
  Sliders,
  Zap,
  Check,
  ArrowUpRight,
  Compass,
  Clock,
  Users,
  MousePointerClick,
  MessageSquare,
  AlertTriangle
} from 'lucide-react';
import { calculateHaversineDistanceKm } from '../../utils/sorocabaGeolocation';

export type HeatmapMetricMode = 'activity' | 'clicks' | 'whatsapp_leads' | 'coverage_gap';
export type HeatmapTimeWindow = 'all_day' | 'lunch_peak' | 'afternoon' | 'night_peak';

export interface SorocabaNeighborhoodHeatNode {
  id: string;
  name: string;
  zone: 'Sudeste' | 'Sul' | 'Centro-Oeste' | 'Nordeste' | 'Norte';
  lat: number;
  lng: number;
  // Normalized SVG canvas coordinates (0-1000 width, 0-620 height)
  mapX: number;
  mapY: number;
  monthlySearches: number;
  adClicks: number;
  whatsappLeads: number;
  growthYoY: string;
  trafficScore: number; // 0-100 national user activity intensity
  initialPresenceScore: number; // 0-100 merchant's current presence in this hub
  topPeakWindow: HeatmapTimeWindow;
  keyCorridor: string;
  insightNote: string;
  timeMultipliers: Record<HeatmapTimeWindow, number>;
}

export const SOROCABA_HEATMAP_NODES: SorocabaNeighborhoodHeatNode[] = [
  {
    id: 'sao-paulo',
    name: 'São Paulo - SP',
    zone: 'Sudeste',
    lat: -23.5505,
    lng: -46.6333,
    mapX: 590,
    mapY: 425,
    monthlySearches: 148200,
    adClicks: 11420,
    whatsappLeads: 2680,
    growthYoY: '+44%',
    trafficScore: 98,
    initialPresenceScore: 92,
    topPeakWindow: 'lunch_peak',
    keyCorridor: 'Av. Paulista, Faria Lima & Grande SP',
    insightNote: 'Maior densidade comercial do Brasil com altíssima procura por serviços, gastronomia, saúde e B2B.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.15, afternoon: 0.96, night_peak: 1.12 }
  },
  {
    id: 'rio-de-janeiro',
    name: 'Rio de Janeiro - RJ',
    zone: 'Sudeste',
    lat: -22.9068,
    lng: -43.1729,
    mapX: 705,
    mapY: 405,
    monthlySearches: 96400,
    adClicks: 7290,
    whatsappLeads: 1740,
    growthYoY: '+36%',
    trafficScore: 94,
    initialPresenceScore: 80,
    topPeakWindow: 'afternoon',
    keyCorridor: 'Zona Sul, Barra da Tijuca & Centro RJ',
    insightNote: 'Fluxo intenso de moradores e turismo durante todo o ano com conversão rápida no WhatsApp.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.08, afternoon: 1.16, night_peak: 0.95 }
  },
  {
    id: 'belo-horizonte',
    name: 'Belo Horizonte - MG',
    zone: 'Sudeste',
    lat: -19.9167,
    lng: -43.9345,
    mapX: 665,
    mapY: 325,
    monthlySearches: 72800,
    adClicks: 5190,
    whatsappLeads: 1295,
    growthYoY: '+38%',
    trafficScore: 89,
    initialPresenceScore: 54,
    topPeakWindow: 'lunch_peak',
    keyCorridor: 'Savassi, Lourdes & Região Centro-Sul',
    insightNote: 'Polo forte de clínicas, gastronomia e serviços especializados; grande potencial para expandir presença.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.1, afternoon: 1.05, night_peak: 0.98 }
  },
  {
    id: 'curitiba',
    name: 'Curitiba - PR',
    zone: 'Sul',
    lat: -25.4284,
    lng: -49.2733,
    mapX: 525,
    mapY: 472,
    monthlySearches: 64900,
    adClicks: 4740,
    whatsappLeads: 1120,
    growthYoY: '+51%',
    trafficScore: 91,
    initialPresenceScore: 42,
    topPeakWindow: 'night_peak',
    keyCorridor: 'Batel, Água Verde & Eixo Empresarial',
    insightNote: 'Capital com alta taxa de busca orgânica e baixa concorrência patrocinada na sua categoria.',
    timeMultipliers: { all_day: 1, lunch_peak: 0.98, afternoon: 1.04, night_peak: 1.2 }
  },
  {
    id: 'brasilia',
    name: 'Brasília - DF',
    zone: 'Centro-Oeste',
    lat: -15.7975,
    lng: -47.8919,
    mapX: 555,
    mapY: 265,
    monthlySearches: 58600,
    adClicks: 4160,
    whatsappLeads: 980,
    growthYoY: '+35%',
    trafficScore: 87,
    initialPresenceScore: 76,
    topPeakWindow: 'lunch_peak',
    keyCorridor: 'Plano Piloto (Asa Sul/Norte) & Águas Claras',
    insightNote: 'Maior renda média per capita do país com forte procura por serviços premium e corporativos.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.14, afternoon: 1.06, night_peak: 0.94 }
  },
  {
    id: 'porto-alegre',
    name: 'Porto Alegre - RS',
    zone: 'Sul',
    lat: -30.0346,
    lng: -51.2177,
    mapX: 485,
    mapY: 555,
    monthlySearches: 51200,
    adClicks: 3620,
    whatsappLeads: 840,
    growthYoY: '+31%',
    trafficScore: 83,
    initialPresenceScore: 62,
    topPeakWindow: 'afternoon',
    keyCorridor: 'Moinhos de Vento, Bela Vista & 4º Distrito',
    insightNote: 'Excelente tração no Sul do Brasil para saúde, varejo especializado e serviços técnicos.',
    timeMultipliers: { all_day: 1, lunch_peak: 0.98, afternoon: 1.12, night_peak: 0.88 }
  },
  {
    id: 'goiania',
    name: 'Goiânia - GO',
    zone: 'Centro-Oeste',
    lat: -16.6869,
    lng: -49.2648,
    mapX: 495,
    mapY: 310,
    monthlySearches: 46900,
    adClicks: 3295,
    whatsappLeads: 778,
    growthYoY: '+43%',
    trafficScore: 84,
    initialPresenceScore: 46,
    topPeakWindow: 'afternoon',
    keyCorridor: 'Setor Bueno, Marista & Jardim Goiás',
    insightNote: 'Mercado em aceleração no Centro-Oeste com forte adesão ao atendimento direto no WhatsApp.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.05, afternoon: 1.1, night_peak: 0.96 }
  },
  {
    id: 'salvador',
    name: 'Salvador - BA',
    zone: 'Nordeste',
    lat: -12.9714,
    lng: -38.5014,
    mapX: 790,
    mapY: 235,
    monthlySearches: 61400,
    adClicks: 3810,
    whatsappLeads: 894,
    growthYoY: '+39%',
    trafficScore: 86,
    initialPresenceScore: 41,
    topPeakWindow: 'afternoon',
    keyCorridor: 'Caminho das Árvores, Barra & Pituba',
    insightNote: 'Grande volume de buscas no Nordeste; ativar destaque nacional captura demanda reprimida na Bahia.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.02, afternoon: 1.09, night_peak: 0.94 }
  },
  {
    id: 'recife',
    name: 'Recife - PE',
    zone: 'Nordeste',
    lat: -8.0476,
    lng: -34.877,
    mapX: 855,
    mapY: 165,
    monthlySearches: 54600,
    adClicks: 3490,
    whatsappLeads: 818,
    growthYoY: '+47%',
    trafficScore: 88,
    initialPresenceScore: 36,
    topPeakWindow: 'night_peak',
    keyCorridor: 'Boa Viagem, Recife Antigo & Casa Forte',
    insightNote: 'Polo de tecnologia, saúde e serviços do Nordeste com crescimento acelerado (+47%).',
    timeMultipliers: { all_day: 1, lunch_peak: 0.98, afternoon: 1.06, night_peak: 1.16 }
  },
  {
    id: 'manaus',
    name: 'Manaus - AM',
    zone: 'Norte',
    lat: -3.119,
    lng: -60.0217,
    mapX: 295,
    mapY: 125,
    monthlySearches: 38900,
    adClicks: 2430,
    whatsappLeads: 596,
    growthYoY: '+41%',
    trafficScore: 78,
    initialPresenceScore: 33,
    topPeakWindow: 'lunch_peak',
    keyCorridor: 'Adrianópolis, Vieiralves & Polo Industrial',
    insightNote: 'Forte demanda corporativa, industrial e de serviços especializados na Região Norte.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.2, afternoon: 1.02, night_peak: 0.78 }
  },
  {
    id: 'florianopolis',
    name: 'Florianópolis - SC',
    zone: 'Sul',
    lat: -27.5954,
    lng: -48.548,
    mapX: 555,
    mapY: 515,
    monthlySearches: 44300,
    adClicks: 3180,
    whatsappLeads: 762,
    growthYoY: '+45%',
    trafficScore: 85,
    initialPresenceScore: 58,
    topPeakWindow: 'night_peak',
    keyCorridor: 'Centro, Beira-Mar Norte & Lagoa da Conceição',
    insightNote: 'Alto poder aquisitivo, inovação e forte sazonalidade turística com alta conversão digital.',
    timeMultipliers: { all_day: 1, lunch_peak: 1.04, afternoon: 1.02, night_peak: 1.15 }
  }
];

interface SorocabaGrowthHeatmapProps {
  businessName: string;
  baseNeighborhood?: string;
  onAwardXp?: (points: number, reason: string) => void;
}

export function SorocabaGrowthHeatmap({
  businessName,
  baseNeighborhood = 'São Paulo',
  onAwardXp
}: SorocabaGrowthHeatmapProps) {
  const [metricMode, setMetricMode] = useState<HeatmapMetricMode>('activity');
  const [timeWindow, setTimeWindow] = useState<HeatmapTimeWindow>('all_day');
  const [coverageRadiusKm, setCoverageRadiusKm] = useState<number>(1200);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('curitiba');
  const [boostedNeighborhoods, setBoostedNeighborhoods] = useState<Record<string, boolean>>({
    'sao-paulo': true,
    'rio-de-janeiro': true,
    brasilia: true
  });
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);

  // Base HQ node (defaults to São Paulo - SP)
  const baseHub = useMemo(() => {
    return (
      SOROCABA_HEATMAP_NODES.find((n) =>
        n.name.toLowerCase().includes(baseNeighborhood.toLowerCase())
      ) || SOROCABA_HEATMAP_NODES[0]
    );
  }, [baseNeighborhood]);

  // Compute dynamic metrics for each neighborhood based on timeWindow, coverageRadiusKm, and active boosts
  const enrichedNodes = useMemo(() => {
    return SOROCABA_HEATMAP_NODES.map((node) => {
      const distFromHqKm =
        node.id === baseHub.id
          ? 0.4
          : calculateHaversineDistanceKm(baseHub.lat, baseHub.lng, node.lat, node.lng);

      const isWithinRadius = distFromHqKm <= coverageRadiusKm;
      const isBoosted = Boolean(boostedNeighborhoods[node.id]);
      const multiplier = node.timeMultipliers[timeWindow] || 1;

      const effectiveTraffic = Math.min(100, Math.round(node.trafficScore * multiplier));
      const effectivePresence = Math.min(
        100,
        Math.round(
          node.initialPresenceScore +
            (isBoosted ? 28 : 0) +
            (isWithinRadius ? 8 : -10)
        )
      );

      // Opportunity gap = high user traffic minus current local presence
      const coverageGap = Math.max(0, effectiveTraffic - effectivePresence);

      let statusCategory: 'Dominante' | 'Oportunidade Crítica' | 'Alcance Estável' =
        'Alcance Estável';
      if (effectivePresence >= 78) {
        statusCategory = 'Dominante';
      } else if (effectiveTraffic >= 80 && effectivePresence < 65) {
        statusCategory = 'Oportunidade Crítica';
      }

      return {
        ...node,
        distFromHqKm,
        isWithinRadius,
        isBoosted,
        effectiveTraffic,
        effectivePresence,
        coverageGap,
        statusCategory,
        adjustedSearches: Math.round(node.monthlySearches * multiplier),
        adjustedClicks: Math.round(
          node.adClicks * multiplier * (isBoosted ? 1.24 : 1)
        ),
        adjustedLeads: Math.round(
          node.whatsappLeads * multiplier * (isBoosted ? 1.28 : 1)
        )
      };
    });
  }, [baseHub, coverageRadiusKm, boostedNeighborhoods, timeWindow]);

  const selectedNode = useMemo(() => {
    return (
      enrichedNodes.find((n) => n.id === selectedNodeId) || enrichedNodes[0]
    );
  }, [enrichedNodes, selectedNodeId]);

  // Aggregate KPIs across Brazil
  const summaryStats = useMemo(() => {
    const totalRegionalSearches = enrichedNodes.reduce(
      (acc, n) => acc + n.adjustedSearches,
      0
    );
    const highTrafficNodes = enrichedNodes.filter((n) => n.effectiveTraffic >= 80);
    const reachedHighTrafficNodes = highTrafficNodes.filter(
      (n) => n.effectivePresence >= 70 || n.isBoosted
    );
    const highTrafficCoveragePct = Math.round(
      (reachedHighTrafficNodes.length / Math.max(1, highTrafficNodes.length)) * 100
    );
    const criticalGapNodes = enrichedNodes.filter(
      (n) => n.statusCategory === 'Oportunidade Crítica'
    );

    return {
      totalRegionalSearches,
      highTrafficCoveragePct,
      reachedCount: reachedHighTrafficNodes.length,
      totalHighTrafficCount: highTrafficNodes.length,
      criticalGapCount: criticalGapNodes.length
    };
  }, [enrichedNodes]);

  const handleToggleNeighborhoodBoost = (nodeId: string, nodeName: string) => {
    const willBoost = !boostedNeighborhoods[nodeId];
    setBoostedNeighborhoods((prev) => ({
      ...prev,
      [nodeId]: willBoost
    }));

    if (willBoost) {
      setFeedbackBanner(
        `Alcance geográfico expandido para ${nodeName}! Presença aumentada em +28% nos resultados de busca dessa região.`
      );
      if (onAwardXp) {
        onAwardXp(85, `Ativou Boost de Alcance no Mapa de Calor: ${nodeName}`);
      }
    } else {
      setFeedbackBanner(`Boost geográfico pausado em ${nodeName}.`);
    }

    setTimeout(() => setFeedbackBanner(null), 4500);
  };

  // Convert coverageRadiusKm into SVG pixel radius around baseHub (national scale)
  const svgRadiusPx = Math.min(440, Math.max(95, coverageRadiusKm / 6));

  return (
    <div className="bg-slate-950 text-white rounded-3xl border border-slate-800 shadow-2xl overflow-hidden">
      {/* Top Header & National Penetration Summary */}
      <div className="p-4 sm:p-8 border-b border-slate-800 space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-3xl min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-400">
              <Flame className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span>BRASIL GROWTH HEATMAP · GEOMETRIA DE TRÁFEGO NACIONAL</span>
              <span aria-hidden="true">·</span>
              <span className="text-slate-400 font-mono">
                BASE: {baseHub.name.toUpperCase()} ({baseHub.lat.toFixed(2)}, {baseHub.lng.toFixed(2)})
              </span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Mapa de Calor de Atividade & Alcance em Todo o Brasil
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Visualize de onde vem a maior atividade de consumidores nas principais capitais e polos brasileiros e identifique se a presença digital de{' '}
              <strong className="text-white">{businessName}</strong> está capturando a demanda em todo o país.
            </p>
          </div>

          {/* National Penetration Score Box */}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 bg-slate-900 border border-slate-800 rounded-2xl p-3.5 sm:p-4 shrink-0">
            <div className="pr-3 sm:pr-4 border-r border-slate-800">
              <span className="text-[11px] text-slate-400 block">
                Cobertura em Polos de Pico
              </span>
              <div className="text-2xl font-black text-emerald-400 font-mono tabular-nums mt-0.5">
                {summaryStats.highTrafficCoveragePct}%
              </div>
              <span className="text-[11px] text-slate-400 block">
                {summaryStats.reachedCount} de {summaryStats.totalHighTrafficCount} polos cobertos
              </span>
            </div>
            <div>
              <span className="text-[11px] text-slate-400 block">
                Polos com Gap Crítico
              </span>
              <div className="text-2xl font-black text-amber-400 font-mono tabular-nums mt-0.5">
                {summaryStats.criticalGapCount} {summaryStats.criticalGapCount === 1 ? 'polo' : 'polos'}
              </div>
              <span className="text-[11px] text-[#FE3A18] font-semibold block">
                Alto tráfego / baixa presença
              </span>
            </div>
          </div>
        </div>

        {/* Controls Bar: Metric Mode + Time Window + Coverage Radius Slider */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 pt-2">
          {/* Metric Selector */}
          <div className="xl:col-span-5 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2">
            <span className="text-[11px] font-bold text-slate-400 block">
              Camada de Calor Exibida no Mapa:
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'activity', label: 'Atividade Total' },
                { id: 'clicks', label: 'Cliques Anúncio' },
                { id: 'whatsapp_leads', label: 'Leads WhatsApp' },
                { id: 'coverage_gap', label: 'Gap de Alcance' }
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMetricMode(m.id as HeatmapMetricMode)}
                  className={`px-2 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer leading-tight ${
                    metricMode === m.id
                      ? 'bg-[#FE3A18] text-white shadow-sm'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {/* Time of Day Window Selector */}
          <div className="xl:col-span-4 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2">
            <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              <span>Janela de Horário (Horário de Brasília):</span>
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
              {[
                { id: 'all_day', label: '24h Geral' },
                { id: 'lunch_peak', label: '11h–14h Pico' },
                { id: 'afternoon', label: '14h–18h Com.' },
                { id: 'night_peak', label: '18h–23h Noite' }
              ].map((tw) => (
                <button
                  key={tw.id}
                  type="button"
                  onClick={() => setTimeWindow(tw.id as HeatmapTimeWindow)}
                  className={`px-2 sm:px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold transition-all cursor-pointer leading-tight ${
                    timeWindow === tw.id
                      ? 'bg-amber-500 text-slate-950 font-black'
                      : 'bg-slate-950 hover:bg-slate-800 text-slate-300'
                  }`}
                >
                  {tw.label}
                </button>
              ))}
            </div>
          </div>

          {/* Coverage Radius Slider */}
          <div className="xl:col-span-3 bg-slate-900/90 border border-slate-800 rounded-2xl p-3.5 space-y-2 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-bold">Raio de Alcance Ativo:</span>
              <span className="font-mono font-black text-emerald-400 tabular-nums">
                {coverageRadiusKm >= 3000 ? 'Todo o Brasil' : `${coverageRadiusKm} km`}
              </span>
            </div>
            <input
              type="range"
              min="300"
              max="3500"
              step="100"
              value={coverageRadiusKm}
              onChange={(e) => setCoverageRadiusKm(Number(e.target.value))}
              className="w-full accent-emerald-400 cursor-pointer"
            />
            <div className="flex justify-between text-[10px] text-slate-500 font-mono">
              <span>300 km (Estadual)</span>
              <span>1.500 km (Regional)</span>
              <span>Brasil</span>
            </div>
          </div>
        </div>

        {/* Action Feedback Banner */}
        <AnimatePresence>
          {feedbackBanner && (
            <motion.div
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2">
                <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{feedbackBanner}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedbackBanner(null)}
                className="text-xs text-emerald-300 hover:text-white cursor-pointer"
              >
                ✕
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Main Split Body: Left Interactive Heatmap Canvas (7 cols) + Right Neighborhood Diagnostic Inspector (5 cols) */}
      <div className="p-4 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-stretch">
        {/* LEFT COLUMN: Cartographic Brazil Heatmap Canvas */}
        <div className="lg:col-span-7 min-w-0 flex flex-col justify-between bg-slate-900 rounded-3xl border border-slate-800 overflow-hidden relative min-h-[280px] sm:min-h-[380px] lg:min-h-[480px]">
          {/* Top Map Overlay Bar */}
          <div className="p-3.5 sm:p-4 bg-slate-950/80 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 relative z-20">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-200">
              <Compass className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span>Malha Nacional Guiaponto Brasil (26 Estados + DF)</span>
              <span aria-hidden="true">·</span>
              <span className="text-amber-400 font-mono tabular-nums">
                {summaryStats.totalRegionalSearches.toLocaleString('pt-BR')} buscas/mês
              </span>
            </div>

            {/* Thermal Legend */}
            <div className="flex flex-wrap items-center gap-2 sm:gap-3 text-[11px] text-slate-300">
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FE3A18]" />
                <span>Pico Intenso (85%+)</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400" />
                <span>Tráfego Alto</span>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full border border-emerald-400 bg-emerald-400/20" />
                <span>Seu Raio ({coverageRadiusKm >= 3000 ? 'Nacional' : `${coverageRadiusKm} km`})</span>
              </span>
            </div>
          </div>

          {/* Interactive SVG Heatmap Viewport */}
          <div className="relative flex-1 w-full flex items-center justify-center bg-slate-950 overflow-hidden">
            <svg
              viewBox="0 0 1000 620"
              className="w-full h-full max-h-[520px] select-none"
            >
              <defs>
                {/* Radial Thermal Gradients */}
                <radialGradient id="heat-intense" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FE3A18" stopOpacity="0.72" />
                  <stop offset="45%" stopColor="#F59E0B" stopOpacity="0.32" />
                  <stop offset="100%" stopColor="#FE3A18" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="heat-medium" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0.6" />
                  <stop offset="50%" stopColor="#FBBF24" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#F59E0B" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="heat-gap" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.78" />
                  <stop offset="55%" stopColor="#FB923C" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#F43F5E" stopOpacity="0" />
                </radialGradient>
                <pattern
                  id="brazil-grid"
                  width="50"
                  height="50"
                  patternUnits="userSpaceOnUse"
                >
                  <path
                    d="M 50 0 L 0 0 0 50"
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.08)"
                    strokeWidth="1"
                  />
                </pattern>
              </defs>

              {/* Cartographic Coordinate Grid Background */}
              <rect width="1000" height="620" fill="url(#brazil-grid)" />

              {/* Stylized Brazil National Perimeter Polygon */}
              <path
                d="M 210,120 L 380,45 L 610,70 L 895,145 L 875,260 L 760,415 L 605,495 L 495,590 L 420,545 L 415,435 L 330,340 L 180,235 Z"
                fill="rgba(15, 23, 42, 0.75)"
                stroke="rgba(100, 116, 139, 0.35)"
                strokeWidth="2"
                strokeDasharray="8 6"
              />

              {/* Major National Commercial Corridors */}
              {/* Eixo Litorâneo Sul -> Sudeste -> Nordeste */}
              <path
                d="M 485,555 C 540,505 585,445 705,405 C 765,335 795,255 855,165"
                fill="none"
                stroke="rgba(56, 189, 248, 0.25)"
                strokeWidth="6"
                strokeLinecap="round"
              />
              {/* Eixo Centro-Oeste -> Sudeste */}
              <path
                d="M 295,125 C 400,200 480,260 555,265 C 600,335 620,380 590,425"
                fill="none"
                stroke="rgba(148, 163, 184, 0.26)"
                strokeWidth="3"
              />
              {/* Eixo Brasília -> Belo Horizonte -> Rio */}
              <path
                d="M 555,265 L 665,325 L 705,405"
                fill="none"
                stroke="rgba(148, 163, 184, 0.22)"
                strokeWidth="2.5"
              />
              {/* Eixo Sul -> SP */}
              <path
                d="M 485,555 L 555,515 L 525,472 L 590,425"
                fill="none"
                stroke="rgba(148, 163, 184, 0.22)"
                strokeWidth="2.5"
              />

              {/* Macro-Region Labels */}
              <text x="235" y="190" fill="rgba(148,163,184,0.5)" fontSize="11" fontWeight="700">
                NORTE
              </text>
              <text x="720" y="145" fill="rgba(148,163,184,0.5)" fontSize="11" fontWeight="700">
                NORDESTE
              </text>
              <text x="415" y="290" fill="rgba(148,163,184,0.5)" fontSize="11" fontWeight="700">
                CENTRO-OESTE
              </text>
              <text x="740" y="455" fill="rgba(56,189,248,0.55)" fontSize="10" fontWeight="700">
                EIXO SUDESTE / LITORAL
              </text>

              {/* Merchant Local Presence Coverage Radius Circle */}
              <circle
                cx={baseHub.mapX}
                cy={baseHub.mapY}
                r={svgRadiusPx}
                fill="rgba(16, 185, 129, 0.07)"
                stroke="#10B981"
                strokeWidth="2"
                strokeDasharray="6 6"
              />

              {/* Thermal Heat Blobs Layer */}
              {enrichedNodes.map((node) => {
                const rawScore =
                  metricMode === 'coverage_gap'
                    ? node.coverageGap + 25
                    : node.effectiveTraffic;
                const heatRadius = Math.max(55, Math.round(rawScore * 1.15));
                const gradId =
                  metricMode === 'coverage_gap'
                    ? 'url(#heat-gap)'
                    : rawScore >= 85
                    ? 'url(#heat-intense)'
                    : 'url(#heat-medium)';

                return (
                  <circle
                    key={`heat-${node.id}`}
                    cx={node.mapX}
                    cy={node.mapY}
                    r={heatRadius}
                    fill={gradId}
                    className="pointer-events-none transition-all duration-300"
                  />
                );
              })}

              {/* Connection Lines from Merchant Base HQ to Boosted / Reached Neighborhoods */}
              {enrichedNodes.map((node) => {
                if (node.id === baseHub.id) return null;
                const isReached = node.isWithinRadius || node.isBoosted;
                return (
                  <line
                    key={`link-${node.id}`}
                    x1={baseHub.mapX}
                    y1={baseHub.mapY}
                    x2={node.mapX}
                    y2={node.mapY}
                    stroke={
                      node.isBoosted
                        ? '#10B981'
                        : isReached
                        ? 'rgba(251, 191, 36, 0.35)'
                        : 'rgba(244, 63, 94, 0.25)'
                    }
                    strokeWidth={node.id === selectedNode.id ? '2.5' : '1.5'}
                    strokeDasharray={node.isBoosted ? undefined : '4 4'}
                  />
                );
              })}

              {/* Interactive Neighborhood Nodes */}
              {enrichedNodes.map((node) => {
                const isSelected = node.id === selectedNode.id;
                const isCriticalGap = node.statusCategory === 'Oportunidade Crítica';

                const metricBadgeText =
                  metricMode === 'activity'
                    ? `${node.effectiveTraffic}% ativ.`
                    : metricMode === 'clicks'
                    ? `${node.adjustedClicks} cliques`
                    : metricMode === 'whatsapp_leads'
                    ? `${node.adjustedLeads} leads`
                    : `Gap -${node.coverageGap}%`;

                return (
                  <g
                    key={node.id}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer group"
                  >
                    {/* Outer Selection / Critical Ring */}
                    <circle
                      cx={node.mapX}
                      cy={node.mapY}
                      r={isSelected ? 22 : 16}
                      fill={
                        isSelected
                          ? 'rgba(254, 58, 24, 0.35)'
                          : isCriticalGap
                          ? 'rgba(245, 158, 11, 0.22)'
                          : 'rgba(15, 23, 42, 0.6)'
                      }
                      stroke={
                        isSelected
                          ? '#FFFFFF'
                          : node.isBoosted
                          ? '#10B981'
                          : isCriticalGap
                          ? '#F59E0B'
                          : '#FE3A18'
                      }
                      strokeWidth={isSelected ? '3' : '2'}
                    />

                    {/* Core Node Pin */}
                    <circle
                      cx={node.mapX}
                      cy={node.mapY}
                      r={isSelected ? 9 : 7}
                      fill={
                        node.isBoosted
                          ? '#10B981'
                          : isCriticalGap
                          ? '#F59E0B'
                          : '#FE3A18'
                      }
                    />

                    {/* Neighborhood Label Box */}
                    <g transform={`translate(${node.mapX}, ${node.mapY - 28})`}>
                      <rect
                        x="-78"
                        y="-22"
                        width="156"
                        height="36"
                        rx="8"
                        fill={isSelected ? '#0F172A' : 'rgba(15, 23, 42, 0.92)'}
                        stroke={
                          isSelected
                            ? '#FE3A18'
                            : node.isBoosted
                            ? 'rgba(16, 185, 129, 0.6)'
                            : 'rgba(148, 163, 184, 0.3)'
                        }
                        strokeWidth={isSelected ? '2' : '1'}
                      />
                      <text
                        x="0"
                        y="-7"
                        textAnchor="middle"
                        fill="#FFFFFF"
                        fontSize="10.5"
                        fontWeight="800"
                      >
                        {node.name.split(' & ')[0]}
                      </text>
                      <text
                        x="0"
                        y="7"
                        textAnchor="middle"
                        fill={
                          node.isBoosted
                            ? '#34D399'
                            : isCriticalGap
                            ? '#FBBF24'
                            : '#FCA5A5'
                        }
                        fontSize="9.5"
                        fontWeight="700"
                      >
                        {metricBadgeText} · Presença {node.effectivePresence}%
                      </text>
                    </g>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Bottom Map Bar: Quick Insight */}
          <div className="p-4 bg-slate-950/90 border-t border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <span className="text-slate-400">
              Clique em qualquer cidade do mapa para diagnosticar seu alcance e ativar campanhas regionais.
            </span>
            <span className="font-mono text-emerald-400 font-bold">
              Polos com Boost Ativo: {Object.values(boostedNeighborhoods).filter(Boolean).length}
            </span>
          </div>
        </div>

        {/* RIGHT COLUMN: Selected Neighborhood Diagnostic & Reach Optimizer */}
        <div className="lg:col-span-5 min-w-0 flex flex-col justify-between space-y-6">
          {/* Active Neighborhood Diagnostic Card */}
          <div className="bg-slate-900 rounded-3xl p-4 sm:p-6 border border-slate-800 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-amber-400">
                  <span>{selectedNode.zone.toUpperCase()}</span>
                  <span aria-hidden="true">·</span>
                  <span>{selectedNode.distFromHqKm} km da sua base</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-emerald-400">{selectedNode.growthYoY} YoY</span>
                </div>
                <h4 className="text-xl font-black text-white mt-1">
                  {selectedNode.name}
                </h4>
                <p className="text-xs text-slate-400 mt-0.5">
                  Eixo Principal: {selectedNode.keyCorridor}
                </p>
              </div>

              <span
                className={`text-xs font-bold px-3 py-1 rounded-xl shrink-0 ${
                  selectedNode.statusCategory === 'Dominante'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                    : selectedNode.statusCategory === 'Oportunidade Crítica'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {selectedNode.statusCategory}
              </span>
            </div>

            {/* Dual Comparison Bars: Regional User Activity vs Your Local Presence */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">
                     Intensidade de Atividade de Usuários no Bairro
                  </span>
                  <span className="font-mono font-black text-[#FE3A18] tabular-nums">
                    {selectedNode.effectiveTraffic} / 100
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-amber-500 to-[#FE3A18] rounded-full transition-all duration-300"
                    style={{ width: `${selectedNode.effectiveTraffic}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">
                    Sua Presença & Alcance Atual em {selectedNode.name.split(' & ')[0]}
                  </span>
                  <span className="font-mono font-black text-emerald-400 tabular-nums">
                    {selectedNode.effectivePresence}%
                  </span>
                </div>
                <div className="w-full h-2.5 bg-slate-950 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 rounded-full transition-all duration-300"
                    style={{ width: `${selectedNode.effectivePresence}%` }}
                  />
                </div>
              </div>
            </div>

            {/* 3 Neighborhood Telemetry Boxes */}
            <div className="grid grid-cols-3 gap-2 sm:gap-3 pt-1">
              <div className="bg-slate-950 rounded-2xl p-2.5 sm:p-3.5 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Buscas / Mês</span>
                <div className="text-sm sm:text-lg font-black text-white font-mono tabular-nums mt-0.5">
                  {selectedNode.adjustedSearches.toLocaleString('pt-BR')}
                </div>
              </div>
              <div className="bg-slate-950 rounded-2xl p-2.5 sm:p-3.5 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Cliques Estimados</span>
                <div className="text-sm sm:text-lg font-black text-amber-400 font-mono tabular-nums mt-0.5">
                  {selectedNode.adjustedClicks.toLocaleString('pt-BR')}
                </div>
              </div>
              <div className="bg-slate-950 rounded-2xl p-2.5 sm:p-3.5 border border-slate-800">
                <span className="text-[10px] text-slate-400 block">Leads WhatsApp</span>
                <div className="text-sm sm:text-lg font-black text-emerald-400 font-mono tabular-nums mt-0.5">
                  {selectedNode.adjustedLeads.toLocaleString('pt-BR')}
                </div>
              </div>
            </div>

            {/* AI Geolocation Recommendation Note */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2">
              <div className="text-xs font-bold text-amber-400">
                Diagnóstico de Alcance Local:
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                {selectedNode.insightNote}
              </p>
            </div>

            {/* 1-Click Neighborhood Boost Button */}
            <button
              type="button"
              onClick={() =>
                handleToggleNeighborhoodBoost(selectedNode.id, selectedNode.name)
              }
              className={`w-full py-3.5 px-4 rounded-2xl font-black text-xs sm:text-sm transition-all flex items-center justify-center gap-2 cursor-pointer text-center ${
                selectedNode.isBoosted
                  ? 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40'
                  : 'bg-[#FE3A18] hover:bg-[#e33315] text-white shadow-lg shadow-[#FE3A18]/25'
              }`}
            >
              <Zap className="w-4 h-4 shrink-0" />
              <span>
                {selectedNode.isBoosted
                  ? `Boost Geográfico Ativo em ${selectedNode.name.split(' & ')[0]} (+28% Alcance)`
                  : `Expandir Presença para ${selectedNode.name.split(' & ')[0]} (+85 XP)`}
              </span>
            </button>
          </div>

          {/* Ranked High-Traffic Neighborhoods List */}
          <div className="bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-800 space-y-3 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h5 className="text-xs font-black uppercase tracking-wider text-slate-300">
                Ranking de Polos Brasileiros por Atividade vs. Sua Cobertura
              </h5>
              <span className="text-[11px] text-slate-400">Clique para inspecionar</span>
            </div>

            <div className="space-y-2 max-h-[225px] overflow-y-auto pr-1">
              {enrichedNodes
                .slice()
                .sort((a, b) => b.effectiveTraffic - a.effectiveTraffic)
                .map((node) => {
                  const isSelected = node.id === selectedNode.id;
                  return (
                    <button
                      key={node.id}
                      type="button"
                      onClick={() => setSelectedNodeId(node.id)}
                      className={`w-full text-left p-3 rounded-xl border transition-all flex items-center justify-between gap-3 cursor-pointer ${
                        isSelected
                          ? 'bg-slate-950 border-[#FE3A18] shadow-md'
                          : 'bg-slate-950/60 hover:bg-slate-950 border-slate-800/80'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-white truncate">
                            {node.name}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            · {node.distFromHqKm} km
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Atividade: <strong className="text-amber-400 font-mono">{node.effectiveTraffic}%</strong> · Sua Presença:{' '}
                          <strong
                            className={`font-mono ${
                              node.effectivePresence >= 75
                                ? 'text-emerald-400'
                                : 'text-rose-400'
                            }`}
                          >
                            {node.effectivePresence}%
                          </strong>
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 ${
                          node.isBoosted
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : node.statusCategory === 'Oportunidade Crítica'
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        {node.isBoosted ? 'Ativo ✓' : node.statusCategory}
                      </span>
                    </button>
                  );
                })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
