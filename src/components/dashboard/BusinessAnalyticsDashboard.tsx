/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useMemo, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts';
import {
  AlertCircle,
  Download,
  Eye,
  Globe,
  MessageSquare,
  PhoneCall,
  RotateCcw,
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

export type AnalyticsRange = AnalyticsPeriod;

const DASH_CHART_MARGIN = { top: 10, right: 12, left: -12, bottom: 0 };
const DASH_TOOLTIP_STYLE = {
  backgroundColor: '#0f172a',
  color: '#ffffff',
  borderRadius: '12px',
  border: '1px solid #334155',
  fontSize: '12px'
};
const DASH_LEGEND_STYLE = { fontSize: '12px', paddingTop: '8px' };
const DASH_ZERO_DOMAIN: [number, number] = [0, 5];
const DASH_AUTO_DOMAIN: [number, string] = [0, 'auto'];
const DASH_BAR_RADIUS: [number, number, number, number] = [6, 6, 0, 0];

export interface BusinessAnalyticsDashboardProps {
  businessName?: string;
  isDarkMode?: boolean;
  plan?: 'gratuito' | 'premium' | 'enterprise';
  period?: AnalyticsPeriod;
  onPeriodChange?: (period: AnalyticsPeriod) => void;
  totals?: BusinessAnalyticsTotals;
  series?: BusinessAnalyticsSeriesPoint[];
  confirmedWhatsappCalls?: number;
  isLoading?: boolean;
  hasError?: boolean;
  onRetry?: () => void;
}

export function BusinessAnalyticsDashboard({
  businessName = 'Seu Negócio Local',
  isDarkMode = false,
  plan = 'gratuito',
  period: controlledPeriod,
  onPeriodChange,
  totals,
  series,
  confirmedWhatsappCalls = 0,
  isLoading = false,
  hasError = false,
  onRetry,
}: BusinessAnalyticsDashboardProps) {
  const [internalRange, setInternalRange] = useState<AnalyticsPeriod>(DEFAULT_ANALYTICS_PERIOD);
  const range = controlledPeriod ?? internalRange;
  const setRange = (next: AnalyticsPeriod) => {
    if (onPeriodChange) {
      onPeriodChange(next);
    } else {
      setInternalRange(next);
    }
  };

  const [exportedNotice, setExportedNotice] = useState<string | null>(null);
  const isProPlan = plan === 'premium' || plan === 'enterprise';
  const periodLabel = ANALYTICS_PERIOD_LABELS[range];

  const chartSeries = useMemo(() => {
    const baseSeries =
      series && series.length > 0 ? series : buildEmptyAnalyticsSeries(range);
    return baseSeries.map((pt) => {
      const visitToClickRate =
        pt.pageVisits > 0
          ? Number(((pt.whatsappClicks / pt.pageVisits) * 100).toFixed(1))
          : 0;
      return {
        ...pt,
        visitToClickRate,
      };
    });
  }, [series, range]);

  const summary = useMemo(() => {
    const searchImpressions = totals
      ? totals.searchImpressions
      : chartSeries.reduce((acc, p) => acc + p.searchImpressions, 0);
    const pageVisits = totals
      ? totals.pageVisits
      : chartSeries.reduce((acc, p) => acc + p.pageVisits, 0);
    const whatsappClicks = totals
      ? totals.whatsappClicks
      : chartSeries.reduce((acc, p) => acc + p.whatsappClicks, 0);

    const clickThroughVisitsRate =
      pageVisits > 0
        ? Number(((whatsappClicks / pageVisits) * 100).toFixed(1))
        : 0;

    return {
      searchImpressions,
      pageVisits,
      whatsappClicks,
      confirmedWhatsappCalls,
      clickThroughVisitsRate,
    };
  }, [totals, chartSeries, confirmedWhatsappCalls]);

  const handleResetFilters = () => {
    setRange(DEFAULT_ANALYTICS_PERIOD);
  };

  const handleExportCsv = () => {
    if (hasError) return;
    const headers = [
      'Data_ou_Mes',
      'Periodo_Selecionado',
      'Aparicoes_na_busca',
      'Visitas_a_pagina',
      'Cliques_no_WhatsApp',
    ];
    const rows = chartSeries.map((pt) => [
      pt.label,
      periodLabel,
      pt.searchImpressions,
      pt.pageVisits,
      pt.whatsappClicks,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `analytics-${range}.csv`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);

    setExportedNotice(`Arquivo CSV (${periodLabel}) exportado com sucesso.`);
    setTimeout(() => setExportedNotice(null), 4000);
  };

  const surfaceClass = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';

  const subtleSurfaceClass = isDarkMode
    ? 'bg-slate-950/60 border-slate-800 text-slate-100'
    : 'bg-slate-50/70 border-slate-200 text-slate-900';

  const mutedTextClass = isDarkMode ? 'text-slate-400' : 'text-slate-500';
  const gridStroke = isDarkMode ? '#1e293b' : '#e2e8f0';
  const axisStroke = isDarkMode ? '#94a3b8' : '#64748b';

  return (
    <section
      aria-labelledby="business-analytics-heading"
      className={`rounded-3xl border p-4 sm:p-8 space-y-6 sm:space-y-8 ${surfaceClass}`}
    >
      {/* Top Header + Controls */}
      <div
        className={`flex flex-col xl:flex-row xl:items-end justify-between gap-5 sm:gap-6 pb-5 sm:pb-6 border-b ${
          isDarkMode ? 'border-slate-800' : 'border-slate-200'
        }`}
      >
        <div className="space-y-2 max-w-2xl min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className="font-bold text-[#FE3A18]">
              Dashboard de Analytics
            </span>
            <span aria-hidden="true" className={mutedTextClass}>
              ·
            </span>
            <span className="font-semibold">{businessName}</span>
            <span aria-hidden="true" className={mutedTextClass}>
              ·
            </span>
            <span className="font-bold text-emerald-600">
              {periodLabel}
            </span>
          </div>

          <h2
            id="business-analytics-heading"
            className="text-xl sm:text-3xl font-black tracking-tight text-balance"
          >
            {METRIC_LABELS.searchImpressions}, {METRIC_LABELS.pageVisits} e {METRIC_LABELS.whatsappClicks}
          </h2>

          <p className={`text-xs sm:text-sm leading-relaxed ${mutedTextClass}`}>
            Contagem real registrada para a unidade selecionada no período de <strong>{periodLabel}</strong>.
          </p>
        </div>

        {/* Interactive Toolbar */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full xl:w-auto">
          <div
            role="tablist"
            aria-label="Período de análise"
            className={`flex items-center gap-1 p-1 rounded-xl border max-w-full overflow-x-auto ${
              isDarkMode
                ? 'bg-slate-950 border-slate-800'
                : 'bg-slate-100 border-slate-200'
            }`}
          >
            {[
              { id: '7d' as const, label: 'Últimos 7 dias' },
              { id: '30d' as const, label: 'Últimos 30 dias' },
              { id: '6m' as const, label: 'Últimos 6 meses' }
            ].map((item) => {
              const active = range === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setRange(item.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? isDarkMode
                        ? 'bg-white text-slate-900'
                        : 'bg-slate-900 text-white'
                      : isDarkMode
                      ? 'text-slate-300 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>

          {range !== DEFAULT_ANALYTICS_PERIOD && (
            <button
              type="button"
              onClick={handleResetFilters}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isDarkMode
                  ? 'border-slate-700 text-slate-300 hover:text-white hover:bg-slate-800'
                  : 'border-slate-200 text-slate-700 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Padrão (30 dias)</span>
            </button>
          )}

          <button
            type="button"
            disabled={hasError || isLoading}
            onClick={handleExportCsv}
            className="px-4 py-2 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar CSV</span>
          </button>
        </div>
      </div>

      {exportedNotice && (
        <div
          role="status"
          className={`px-4 py-3 rounded-xl border text-xs font-semibold ${
            isDarkMode
              ? 'bg-emerald-950/50 border-emerald-800 text-emerald-300'
              : 'bg-emerald-50 border-emerald-200 text-emerald-900'
          }`}
        >
          {exportedNotice}
        </div>
      )}

      {hasError && (
        <div
          role="alert"
          className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs sm:text-sm font-semibold ${
            isDarkMode
              ? 'bg-rose-950/40 border-rose-800 text-rose-200'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {ANALYTICS_UNAVAILABLE_LABEL}: não foi possível carregar as métricas de {periodLabel} agora.
            </span>
          </div>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer self-start sm:self-auto"
            >
              Tentar novamente
            </button>
          )}
        </div>
      )}

      {/* KPI Strip — Exact 3 core metrics + optional Pro leads count */}
      <div
        className={`grid grid-cols-1 sm:grid-cols-2 ${
          isProPlan ? 'lg:grid-cols-4' : 'lg:grid-cols-3'
        } gap-4`}
      >
        <div className={`p-5 rounded-2xl border space-y-2 ${subtleSurfaceClass}`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${mutedTextClass}`}>
            <span>{METRIC_LABELS.searchImpressions}</span>
            <Search className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : summary.searchImpressions.toLocaleString('pt-BR')}
          </div>
          <div className={`text-xs font-semibold ${hasError ? 'text-rose-500' : 'text-blue-600'}`}>
            {periodLabel} · Exibições nas buscas e vitrine
          </div>
        </div>

        <div className={`p-5 rounded-2xl border space-y-2 ${subtleSurfaceClass}`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${mutedTextClass}`}>
            <span>{METRIC_LABELS.pageVisits}</span>
            <Eye className="w-4 h-4 text-indigo-600 shrink-0" />
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : summary.pageVisits.toLocaleString('pt-BR')}
          </div>
          <div className={`text-xs font-semibold ${hasError ? 'text-rose-500' : 'text-indigo-600'}`}>
            {periodLabel} · Aberturas da página do negócio
          </div>
        </div>

        <div className={`p-5 rounded-2xl border space-y-2 ${subtleSurfaceClass}`}>
          <div className={`flex items-center justify-between text-xs font-semibold ${mutedTextClass}`}>
            <span>{METRIC_LABELS.whatsappClicks}</span>
            <MessageSquare className="w-4 h-4 text-[#FE3A18] shrink-0" />
          </div>
          <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight text-[#FE3A18]">
            {isLoading
              ? '...'
              : hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : summary.whatsappClicks.toLocaleString('pt-BR')}
          </div>
          <div className={`text-xs font-semibold ${mutedTextClass}`}>
            {hasError
              ? ANALYTICS_UNAVAILABLE_LABEL
              : `${periodLabel} · Cliques no botão do WhatsApp`}
          </div>
        </div>

        {isProPlan && (
          <div className={`p-5 rounded-2xl border space-y-2 ${subtleSurfaceClass}`}>
            <div className={`flex items-center justify-between text-xs font-semibold ${mutedTextClass}`}>
              <span>Taxa Visita → WhatsApp</span>
              <PhoneCall className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <div className="text-2xl sm:text-3xl font-black font-mono tabular-nums tracking-tight text-emerald-600">
              {isLoading
                ? '...'
                : hasError
                ? ANALYTICS_UNAVAILABLE_LABEL
                : `${summary.clickThroughVisitsRate.toFixed(1)}%`}
            </div>
            <div className={`text-xs font-semibold ${mutedTextClass}`}>
              {periodLabel} · {summary.confirmedWhatsappCalls} contato(s) registrados no CRM
            </div>
          </div>
        )}
      </div>

      {/* Primary Charts Grid (Real date buckets) */}
      {hasError ? (
        <div className={`p-8 rounded-2xl border text-center space-y-2 ${subtleSurfaceClass}`}>
          <Globe className="w-7 h-7 text-rose-500 mx-auto" />
          <p className="text-sm font-bold">{ANALYTICS_UNAVAILABLE_LABEL}</p>
          <p className={`text-xs ${mutedTextClass}`}>
            Os gráficos não exibem valores estimados ou zerados quando ocorre falha no carregamento.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Chart 1: Aparições na busca vs. Visitas à página */}
          <div
            className={`lg:col-span-6 min-w-0 p-4 sm:p-6 rounded-2xl border space-y-4 ${subtleSurfaceClass}`}
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-black tracking-tight">
                  01. {METRIC_LABELS.searchImpressions} e {METRIC_LABELS.pageVisits}
                </h3>
                <span className={`text-[11px] font-bold ${mutedTextClass}`}>{periodLabel}</span>
              </div>
              <p className={`text-xs ${mutedTextClass}`}>
                Série diária/mensal registrada para {businessName}.
              </p>
            </div>

            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <AreaChart data={chartSeries} margin={DASH_CHART_MARGIN}>
                  <defs>
                    <linearGradient id="dashSearchImpGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="dashPageVisitGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#4f46e5" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#4f46e5" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" stroke={axisStroke} fontSize={11} />
                  <YAxis
                    stroke={axisStroke}
                    fontSize={12}
                    allowDecimals={false}
                    domain={
                      summary.searchImpressions === 0 && summary.pageVisits === 0
                        ? DASH_ZERO_DOMAIN
                        : DASH_AUTO_DOMAIN
                    }
                  />
                  <Tooltip contentStyle={DASH_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={DASH_LEGEND_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="searchImpressions"
                    name={METRIC_LABELS.searchImpressions}
                    stroke="#2563eb"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#dashSearchImpGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pageVisits"
                    name={METRIC_LABELS.pageVisits}
                    stroke="#4f46e5"
                    strokeWidth={2.5}
                    fillOpacity={1}
                    fill="url(#dashPageVisitGrad)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Chart 2: Visitas à página vs. Cliques no WhatsApp */}
          <div className={`lg:col-span-6 min-w-0 p-4 sm:p-6 rounded-2xl border space-y-4 ${subtleSurfaceClass}`}>
            <div className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-black tracking-tight">
                  02. {METRIC_LABELS.pageVisits} vs. {METRIC_LABELS.whatsappClicks}
                </h3>
                <span className={`text-[11px] font-bold ${mutedTextClass}`}>{periodLabel}</span>
              </div>
              <p className={`text-xs ${mutedTextClass}`}>
                Comparativo entre acessos à página e cliques no botão do WhatsApp.
              </p>
            </div>

            <div className="h-72 w-full min-w-0">
              <ResponsiveContainer width="100%" height={288} minWidth={0}>
                <ComposedChart data={chartSeries} margin={DASH_CHART_MARGIN}>
                  <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                  <XAxis dataKey="label" stroke={axisStroke} fontSize={11} />
                  <YAxis
                    stroke={axisStroke}
                    fontSize={12}
                    allowDecimals={false}
                    domain={
                      summary.pageVisits === 0 && summary.whatsappClicks === 0
                        ? DASH_ZERO_DOMAIN
                        : DASH_AUTO_DOMAIN
                    }
                  />
                  <Tooltip contentStyle={DASH_TOOLTIP_STYLE} />
                  <Legend wrapperStyle={DASH_LEGEND_STYLE} />
                  <Bar
                    dataKey="pageVisits"
                    name={METRIC_LABELS.pageVisits}
                    fill="#4f46e5"
                    radius={DASH_BAR_RADIUS}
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
    </section>
  );
}
