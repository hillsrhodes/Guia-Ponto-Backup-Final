import { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  ComposedChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from 'recharts';
import {
  AlertCircle,
  Eye,
  MousePointerClick,
  MessageSquare,
  BarChart3,
  Search
} from 'lucide-react';
import {
  ANALYTICS_PERIOD_LABELS,
  ANALYTICS_UNAVAILABLE_LABEL,
  buildEmptyAnalyticsSeries,
  DEFAULT_ANALYTICS_PERIOD,
  METRIC_LABELS,
  type AnalyticsPeriod,
  type BusinessAnalyticsSeriesPoint,
  type BusinessAnalyticsTotals,
} from '../../services/businessAnalyticsService';

export type AnalyticsTimeframe = AnalyticsPeriod;

const CHART_MARGIN = { top: 10, right: 16, left: -10, bottom: 0 };
const TOOLTIP_CONTENT_STYLE = {
  backgroundColor: '#0f172a',
  color: '#ffffff',
  borderRadius: '14px',
  border: '1px solid #334155',
  fontSize: '12px'
};
const LEGEND_WRAPPER_STYLE = { fontSize: '12px', paddingTop: '8px' };
const ZERO_COUNT_DOMAIN: [number, number] = [0, 5];
const AUTO_COUNT_DOMAIN: [number, string] = [0, 'auto'];
const BAR_RADIUS_LG: [number, number, number, number] = [6, 6, 0, 0];

export interface WhatsAppConversionChartsPanelProps {
  businessName?: string;
  compact?: boolean;
  plan?: 'gratuito' | 'premium' | 'enterprise';
  period?: AnalyticsPeriod;
  onPeriodChange?: (period: AnalyticsPeriod) => void;
  totals?: BusinessAnalyticsTotals;
  series?: BusinessAnalyticsSeriesPoint[];
  isLoading?: boolean;
  hasError?: boolean;
  onRetry?: () => void;
}

export function WhatsAppConversionChartsPanel({
  businessName = 'Minha Empresa',
  compact = false,
  plan = 'gratuito',
  period: controlledPeriod,
  onPeriodChange,
  totals,
  series,
  isLoading = false,
  hasError = false,
  onRetry,
}: WhatsAppConversionChartsPanelProps) {
  const [internalTimeframe, setInternalTimeframe] = useState<AnalyticsPeriod>(DEFAULT_ANALYTICS_PERIOD);
  const timeframe = controlledPeriod ?? internalTimeframe;
  const setTimeframe = (next: AnalyticsPeriod) => {
    if (onPeriodChange) {
      onPeriodChange(next);
    } else {
      setInternalTimeframe(next);
    }
  };

  const isProPlan = plan === 'premium' || plan === 'enterprise';
  const periodLabel = ANALYTICS_PERIOD_LABELS[timeframe];

  const activeSeries = useMemo(() => {
    const base =
      series && series.length > 0 ? series : buildEmptyAnalyticsSeries(timeframe);
    return base.map((pt) => ({
      ...pt,
      period: pt.label,
    }));
  }, [series, timeframe]);

  const resolvedTotals = useMemo(() => {
    const searchImpressions = totals
      ? totals.searchImpressions
      : activeSeries.reduce((acc, p) => acc + p.searchImpressions, 0);
    const pageVisits = totals
      ? totals.pageVisits
      : activeSeries.reduce((acc, p) => acc + p.pageVisits, 0);
    const whatsappClicks = totals
      ? totals.whatsappClicks
      : activeSeries.reduce((acc, p) => acc + p.whatsappClicks, 0);

    const visitRate =
      pageVisits > 0
        ? Number(((whatsappClicks / pageVisits) * 100).toFixed(1))
        : 0;

    return {
      searchImpressions,
      pageVisits,
      whatsappClicks,
      visitRate,
    };
  }, [totals, activeSeries]);

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm overflow-hidden space-y-6 p-4 sm:p-8">
      {/* Header & Period Filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-100 pb-6">
        <div className="space-y-1.5 min-w-0">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#FE3A18]/10 text-[#FE3A18] text-[11px] font-black uppercase tracking-wider">
            <BarChart3 className="w-3.5 h-3.5 shrink-0" />
            <span>
              {isProPlan ? 'Desempenho Pro' : 'Desempenho da Unidade'} · {periodLabel}
            </span>
          </div>
          <h3 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {METRIC_LABELS.searchImpressions}, {METRIC_LABELS.pageVisits} e {METRIC_LABELS.whatsappClicks}
          </h3>
          <p className="text-xs sm:text-sm text-slate-500">
            Dados reais registrados para <strong>{businessName}</strong> no período de{' '}
            <strong>{periodLabel}</strong>.
          </p>
        </div>

        {/* Timeframe Selector */}
        <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto shrink-0">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-2xl border border-slate-200 max-w-full overflow-x-auto">
            {[
              { id: '7d' as const, label: 'Últimos 7 dias' },
              { id: '30d' as const, label: 'Últimos 30 dias' },
              { id: '6m' as const, label: 'Últimos 6 meses' }
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTimeframe(tab.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all cursor-pointer ${
                  timeframe === tab.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {hasError && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-rose-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {ANALYTICS_UNAVAILABLE_LABEL} para {businessName} ({periodLabel}).
            </span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
            >
              Tentar novamente
            </button>
          )}
        </div>
      )}

      {/* KPI Cards — Exact 3 core metrics with explicit period */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{METRIC_LABELS.searchImpressions}</span>
            <Search className="w-4 h-4 text-blue-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono tabular-nums">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : resolvedTotals.searchImpressions.toLocaleString('pt-BR')}
          </div>
          <div className="text-[11px] font-bold text-blue-600">
            {periodLabel} · Exibições nas buscas
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{METRIC_LABELS.pageVisits}</span>
            <Eye className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono tabular-nums">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : resolvedTotals.pageVisits.toLocaleString('pt-BR')}
          </div>
          <div className="text-[11px] font-bold text-indigo-600">
            {periodLabel} · Acessos à página do negócio
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>{METRIC_LABELS.whatsappClicks}</span>
            <MousePointerClick className="w-4 h-4 text-[#FE3A18]" />
          </div>
          <div className="text-2xl sm:text-3xl font-black text-slate-900 font-mono tabular-nums">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : resolvedTotals.whatsappClicks.toLocaleString('pt-BR')}
          </div>
          <div className="text-[11px] font-bold text-[#FE3A18]">
            {hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : `${periodLabel} · Visita → Clique: ${resolvedTotals.visitRate}%`}
          </div>
        </div>
      </div>

      {/* Charts Grid (Real series, zero synthetic distribution) */}
      {hasError ? (
        <div className="p-8 rounded-2xl bg-slate-50 border border-slate-200/80 text-center text-xs text-slate-600 font-semibold">
          {ANALYTICS_UNAVAILABLE_LABEL}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 min-w-0 p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-black text-slate-900">
                  1. {METRIC_LABELS.searchImpressions} e {METRIC_LABELS.pageVisits}
                </h4>
                <p className="text-xs text-slate-500">
                  Evolução diária/mensal ({periodLabel})
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-blue-50 text-blue-700 text-[10px] font-black border border-blue-200 shrink-0">
                {periodLabel}
              </span>
            </div>

            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <AreaChart data={activeSeries} margin={CHART_MARGIN}>
                  <defs>
                    <linearGradient id="searchImpGradPanel" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="pageVisitsGradPanel" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="period" stroke="#64748b" fontSize={11} />
                  <YAxis
                    stroke="#64748b"
                    fontSize={12}
                    allowDecimals={false}
                    domain={
                      resolvedTotals.searchImpressions === 0 && resolvedTotals.pageVisits === 0
                        ? ZERO_COUNT_DOMAIN
                        : AUTO_COUNT_DOMAIN
                    }
                  />
                  <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} />
                  <Legend wrapperStyle={LEGEND_WRAPPER_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="searchImpressions"
                    name={METRIC_LABELS.searchImpressions}
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#searchImpGradPanel)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pageVisits"
                    name={METRIC_LABELS.pageVisits}
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#pageVisitsGradPanel)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-6 min-w-0 p-4 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h4 className="text-sm sm:text-base font-black text-slate-900">
                  2. {METRIC_LABELS.pageVisits} vs. {METRIC_LABELS.whatsappClicks}
                </h4>
                <p className="text-xs text-slate-500">
                  Acessos à página (barras) e cliques no WhatsApp (linha) em {periodLabel}
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-orange-50 text-[#FE3A18] text-[10px] font-black border border-orange-200 shrink-0">
                {periodLabel}
              </span>
            </div>

            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <ComposedChart data={activeSeries} margin={CHART_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="period" stroke="#64748b" fontSize={11} />
                  <YAxis
                    stroke="#64748b"
                    fontSize={12}
                    allowDecimals={false}
                    domain={
                      resolvedTotals.pageVisits === 0 && resolvedTotals.whatsappClicks === 0
                        ? ZERO_COUNT_DOMAIN
                        : AUTO_COUNT_DOMAIN
                    }
                  />
                  <Tooltip contentStyle={TOOLTIP_CONTENT_STYLE} />
                  <Legend wrapperStyle={LEGEND_WRAPPER_STYLE} />
                  <Bar
                    dataKey="pageVisits"
                    name={METRIC_LABELS.pageVisits}
                    fill="#4f46e5"
                    radius={BAR_RADIUS_LG}
                    barSize={18}
                  />
                  <Line
                    type="monotone"
                    dataKey="whatsappClicks"
                    name={METRIC_LABELS.whatsappClicks}
                    stroke="#FE3A18"
                    strokeWidth={3}
                    dot={{ r: 3, fill: '#FE3A18' }}
                    activeDot={{ r: 5 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {!compact &&
        !hasError &&
        resolvedTotals.searchImpressions === 0 &&
        resolvedTotals.pageVisits === 0 &&
        resolvedTotals.whatsappClicks === 0 && (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex items-center gap-3 text-xs text-slate-600">
            <MessageSquare className="w-4 h-4 text-[#FE3A18] shrink-0" />
            <span>
              Nenhuma interação registrada em {periodLabel} para {businessName}. Os números serão atualizados conforme clientes visualizarem e clicarem no seu negócio.
            </span>
          </div>
        )}
    </div>
  );
}
