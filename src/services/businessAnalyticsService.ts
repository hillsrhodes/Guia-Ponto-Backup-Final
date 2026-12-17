/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { auth } from '../firebase';

export type AnalyticsPeriod = '7d' | '30d' | '6m';

export const DEFAULT_ANALYTICS_PERIOD: AnalyticsPeriod = '30d';

export const ANALYTICS_PERIOD_LABELS: Record<AnalyticsPeriod, string> = {
  '7d': 'Últimos 7 dias',
  '30d': 'Últimos 30 dias',
  '6m': 'Últimos 6 meses',
};

export const ANALYTICS_UNAVAILABLE_LABEL = 'Dados indisponíveis';

export const METRIC_LABELS = {
  searchImpressions: 'Aparições na busca',
  pageVisits: 'Visitas à página',
  whatsappClicks: 'Cliques no WhatsApp',
} as const;

export interface BusinessAnalyticsTotals {
  searchImpressions: number;
  pageVisits: number;
  whatsappClicks: number;
}

export interface BusinessAnalyticsSeriesPoint extends BusinessAnalyticsTotals {
  key: string;
  label: string;
}

export interface BusinessAnalyticsPayload {
  period: AnalyticsPeriod;
  periodLabel: string;
  startDate: string;
  endDate: string;
  totals: BusinessAnalyticsTotals;
  byBusiness: Record<string, BusinessAnalyticsTotals>;
  series: BusinessAnalyticsSeriesPoint[];
}

export type FetchBusinessAnalyticsResult =
  | { ok: true; data: BusinessAnalyticsPayload }
  | { ok: false; error: string };

const recentTrackTimestamps = new Map<string, number>();

const PLACEHOLDER_ID_PREFIXES = ['biz-local', 'local-', 'temp-'];

function isTrackableBusinessId(businessId?: string | null): businessId is string {
  if (!businessId) return false;
  const clean = String(businessId).trim();
  if (!clean || clean.length > 128) return false;
  const lower = clean.toLowerCase();
  if (lower === 'none' || lower === 'null' || lower === 'undefined' || lower === 'all') {
    return false;
  }
  return !PLACEHOLDER_ID_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

function shouldSkipRecentTrack(key: string, cooldownMs: number): boolean {
  const now = Date.now();
  const prev = recentTrackTimestamps.get(key);
  if (prev && now - prev < cooldownMs) {
    return true;
  }
  if (recentTrackTimestamps.size > 1500) {
    recentTrackTimestamps.clear();
  }
  recentTrackTimestamps.set(key, now);
  return false;
}

function sendAnalyticsEvents(
  events: Array<{
    businessId: string;
    type: 'search_impression' | 'page_visit' | 'whatsapp_click';
    contextKey?: string;
  }>
): void {
  if (typeof window === 'undefined' || events.length === 0) return;
  try {
    void fetch('/api/public/analytics/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({ events }),
    }).catch(() => undefined);
  } catch {
    // Non-fatal analytics beacon
  }
}

export function trackSearchImpressions(businessIds: string[], contextKey: string): void {
  const uniqueIds = Array.from(
    new Set(businessIds.map((id) => String(id || '').trim()).filter(isTrackableBusinessId))
  ).slice(0, 40);

  if (uniqueIds.length === 0) return;

  const cleanContext = String(contextKey || 'directory').slice(0, 140);
  const eventsToSend: Array<{
    businessId: string;
    type: 'search_impression';
    contextKey: string;
  }> = [];

  for (const id of uniqueIds) {
    const dedupKey = `imp:${id}:${cleanContext}`;
    if (!shouldSkipRecentTrack(dedupKey, 20_000)) {
      eventsToSend.push({
        businessId: id,
        type: 'search_impression',
        contextKey: cleanContext,
      });
    }
  }

  if (eventsToSend.length > 0) {
    sendAnalyticsEvents(eventsToSend);
  }
}

export function trackBusinessPageVisit(businessId?: string | null): void {
  if (!isTrackableBusinessId(businessId)) return;
  const cleanId = String(businessId).trim();
  const dedupKey = `visit:${cleanId}`;
  if (shouldSkipRecentTrack(dedupKey, 60_000)) return;

  sendAnalyticsEvents([
    {
      businessId: cleanId,
      type: 'page_visit',
      contextKey: 'landing',
    },
  ]);
}

export function trackWhatsAppClick(businessId?: string | null, source = 'cta'): void {
  if (!isTrackableBusinessId(businessId)) return;
  const cleanId = String(businessId).trim();
  const dedupKey = `wa:${cleanId}:${source}`;
  if (shouldSkipRecentTrack(dedupKey, 1_500)) return;

  sendAnalyticsEvents([
    {
      businessId: cleanId,
      type: 'whatsapp_click',
      contextKey: String(source || 'cta').slice(0, 60),
    },
  ]);
}

function getSaoPauloDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function buildEmptyAnalyticsSeries(period: AnalyticsPeriod): BusinessAnalyticsSeriesPoint[] {
  const todayIso = getSaoPauloDateKey(new Date());
  const [y, m, d] = todayIso.split('-').map(Number);
  const anchor = new Date(Date.UTC(y, m - 1, d));

  if (period === '6m') {
    const points: BusinessAnalyticsSeriesPoint[] = [];
    const monthNames = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    for (let i = 5; i >= 0; i -= 1) {
      const dt = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - i, 1));
      const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
      const label = `${monthNames[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(-2)}`;
      points.push({
        key,
        label,
        searchImpressions: 0,
        pageVisits: 0,
        whatsappClicks: 0,
      });
    }
    return points;
  }

  const days = period === '7d' ? 7 : 30;
  const points: BusinessAnalyticsSeriesPoint[] = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = new Date(anchor.getTime() - i * 86_400_000);
    const key = dt.toISOString().slice(0, 10);
    const label = `${key.slice(8, 10)}/${key.slice(5, 7)}`;
    points.push({
      key,
      label,
      searchImpressions: 0,
      pageVisits: 0,
      whatsappClicks: 0,
    });
  }
  return points;
}

export async function fetchBusinessAnalytics(params: {
  businessIds: string[];
  period: AnalyticsPeriod;
  forceTokenRefresh?: boolean;
}): Promise<FetchBusinessAnalyticsResult> {
  const cleanIds = Array.from(
    new Set(params.businessIds.map((id) => String(id || '').trim()).filter(isTrackableBusinessId))
  );
  const period: AnalyticsPeriod =
    params.period === '7d' || params.period === '6m' ? params.period : '30d';

  if (cleanIds.length === 0) {
    const emptySeries = buildEmptyAnalyticsSeries(period);
    return {
      ok: true,
      data: {
        period,
        periodLabel: ANALYTICS_PERIOD_LABELS[period],
        startDate: emptySeries[0]?.key || '',
        endDate: emptySeries[emptySeries.length - 1]?.key || '',
        totals: {
          searchImpressions: 0,
          pageVisits: 0,
          whatsappClicks: 0,
        },
        byBusiness: {},
        series: emptySeries,
      },
    };
  }

  try {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      return { ok: false, error: ANALYTICS_UNAVAILABLE_LABEL };
    }
    const idToken = await currentUser.getIdToken(Boolean(params.forceTokenRefresh));
    if (!idToken) {
      return { ok: false, error: ANALYTICS_UNAVAILABLE_LABEL };
    }

    const query = new URLSearchParams({
      businessIds: cleanIds.join(','),
      period,
    });
    const res = await fetch(`/api/analytics/business?${query.toString()}`, {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${idToken}`,
      },
      cache: 'no-store',
    });

    if (!res.ok) {
      return { ok: false, error: ANALYTICS_UNAVAILABLE_LABEL };
    }

    const json = (await res.json()) as {
      ok?: boolean;
      data?: BusinessAnalyticsPayload;
    };

    if (!json?.ok || !json.data || !json.data.totals || !Array.isArray(json.data.series)) {
      return { ok: false, error: ANALYTICS_UNAVAILABLE_LABEL };
    }

    return { ok: true, data: json.data };
  } catch {
    return { ok: false, error: ANALYTICS_UNAVAILABLE_LABEL };
  }
}
