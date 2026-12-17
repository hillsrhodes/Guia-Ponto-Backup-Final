/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from './firestoreSyncService';
import { ALL_SUBCATEGORIES, MAIN_CATEGORIES } from '../data/categoriesCatalog';
import { buildFriendlyBusinessPath, CANONICAL_SITE_ORIGIN } from '../utils/businessUrl';

export type SitemapChangeFreq =
  | 'always'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'yearly'
  | 'never';

export interface SitemapUrlEntry {
  loc: string;
  lastmod: string;
  changefreq: SitemapChangeFreq;
  priority: string;
}

export interface SitemapBusinessRecord {
  id: string;
  name: string;
  category?: string;
  subcategory?: string;
  city?: string;
  publicPath?: string;
  verified?: boolean;
  status: string;
  featured: boolean;
  updatedAtIso: string;
}

export interface SitemapBlogRecord {
  id: string;
  slug: string;
  updatedAtIso: string;
}

export interface GenerateSitemapOptions {
  baseUrl?: string;
  includeSubcategories?: boolean;
  includeBaselineBusinesses?: boolean;
  includeBlogArticles?: boolean;
  maxBusinesses?: number;
}

export interface GeneratedSitemapResult {
  xml: string;
  generatedAt: string;
  totalUrls: number;
  activeFirestoreBusinessCount: number;
  staticRoutesCount: number;
  categoryRoutesCount: number;
  subcategoryRoutesCount: number;
  blogRoutesCount: number;
  entries: SitemapUrlEntry[];
}

export const OFFICIAL_SITEMAP_ORIGIN = CANONICAL_SITE_ORIGIN;
const DEFAULT_BASE_URL = OFFICIAL_SITEMAP_ORIGIN;
const BASELINE_BUSINESS_IDS = Array.from({ length: 16 }, (_, idx) => `b${idx + 1}`);

function escapeXml(value: string): string {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function normalizeBaseUrl(raw?: string): string {
  if (raw && raw.trim()) {
    const clean = raw.trim().replace(/\/+$/, '');
    if (
      /^https?:\/\//i.test(clean) &&
      !clean.includes('.run.app') &&
      !clean.includes('localhost') &&
      !clean.includes('127.0.0.1') &&
      !clean.includes('guiapontonovo.com.br')
    ) {
      return clean;
    }
  }
  return DEFAULT_BASE_URL;
}

function resolveIsoDate(raw: unknown, fallbackIso: string): string {
  if (!raw) return fallbackIso;
  if (raw instanceof Timestamp) {
    return raw.toDate().toISOString().slice(0, 10);
  }
  if (
    typeof raw === 'object' &&
    raw !== null &&
    'toDate' in raw &&
    typeof (raw as { toDate?: unknown }).toDate === 'function'
  ) {
    try {
      return (raw as { toDate: () => Date }).toDate().toISOString().slice(0, 10);
    } catch {
      return fallbackIso;
    }
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'string') {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toISOString().slice(0, 10);
    }
  }
  return fallbackIso;
}

/**
 * Consulta todas as empresas com status === 'active' diretamente no Cloud Firestore.
 * Aplica fallback automático caso o índice composto (status + updatedAt) ainda não exista
 * e utiliza o tratador estruturado handleFirestoreError em falhas de permissão/leitura.
 */
export async function fetchActiveBusinessesForSitemap(
  maxBusinesses = 500
): Promise<SitemapBusinessRecord[]> {
  if (isFirestoreQuotaCooldownActive()) return [];
  const path = 'businesses';
  const safeLimit = Math.min(Math.max(1, Math.floor(maxBusinesses)), 5000);
  const todayIso = new Date().toISOString().slice(0, 10);

  const mapDoc = (docSnap: { id: string; data: () => Record<string, unknown> }): SitemapBusinessRecord => {
    const data = docSnap.data();
    return {
      id: docSnap.id,
      name: String(data.name || 'Empresa Guiaponto'),
      category: typeof data.category === 'string' ? data.category : undefined,
      subcategory: typeof data.subcategory === 'string' ? data.subcategory : undefined,
      city: typeof data.city === 'string' ? data.city : undefined,
      publicPath: typeof data.publicPath === 'string' ? data.publicPath : undefined,
      verified: typeof data.verified === 'boolean' ? data.verified : undefined,
      status: String(data.status || 'active'),
      featured: Boolean(data.featured),
      updatedAtIso: resolveIsoDate(data.updatedAt ?? data.createdAt, todayIso),
    };
  };

  try {
    const activeQuery = query(
      collection(db, path),
      where('status', '==', 'active'),
      orderBy('updatedAt', 'desc'),
      limit(safeLimit)
    );
    const snapshot = await getDocs(activeQuery);
    return snapshot.docs
      .map(mapDoc)
      .filter((b) => b.status === 'active' && b.verified === true);
  } catch (error: any) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    if (error?.code === 'failed-precondition') {
      try {
        const fallbackQuery = query(
          collection(db, path),
          where('status', '==', 'active'),
          limit(safeLimit)
        );
        const fallbackSnap = await getDocs(fallbackQuery);
        return fallbackSnap.docs
          .map(mapDoc)
          .filter((b) => b.status === 'active' && b.verified === true);
      } catch (fallbackErr) {
        if (isFirestoreQuotaError(fallbackErr)) {
          markFirestoreQuotaExceeded();
          return [];
        }
        handleFirestoreError(fallbackErr, OperationType.LIST, path);
      }
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Consulta artigos públicos do blog no Firestore para inclusão no sitemap.xml.
 */
export async function fetchBlogArticlesForSitemap(
  maxArticles = 200
): Promise<SitemapBlogRecord[]> {
  if (isFirestoreQuotaCooldownActive()) return [];
  const path = 'blogArticles';
  const safeLimit = Math.min(Math.max(1, Math.floor(maxArticles)), 500);
  const todayIso = new Date().toISOString().slice(0, 10);

  try {
    const blogQuery = query(collection(db, path), limit(safeLimit));
    const snapshot = await getDocs(blogQuery);
    return snapshot.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return {
        id: docSnap.id,
        slug: typeof data.slug === 'string' && data.slug.trim() ? data.slug.trim() : docSnap.id,
        updatedAtIso: resolveIsoDate(data.updatedAt ?? data.createdAt, todayIso),
      };
    });
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Serializa uma lista de URLs no padrão Sitemaps.org 0.9 XML com escape seguro.
 */
export function buildSitemapXml(entries: SitemapUrlEntry[]): string {
  const deduped = new Map<string, SitemapUrlEntry>();
  for (const entry of entries) {
    if (!entry.loc) continue;
    if (!deduped.has(entry.loc)) {
      deduped.set(entry.loc, entry);
    }
  }

  const urlBlocks = Array.from(deduped.values())
    .map(
      (entry) =>
        `  <url>\n` +
        `    <loc>${escapeXml(entry.loc)}</loc>\n` +
        `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>\n` +
        `    <changefreq>${entry.changefreq}</changefreq>\n` +
        `    <priority>${entry.priority}</priority>\n` +
        `  </url>`
    )
    .join('\n');

  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
    `${urlBlocks}\n` +
    `</urlset>`
  );
}

/**
 * Consulta empresas ativas no Firestore e gera o sitemap.xml dinâmico completo
 * com páginas principais, segmentos, especialidades, artigos do blog e páginas
 * individuais de todas as empresas cadastradas e ativas.
 */
export async function generateDynamicSitemap(
  options: GenerateSitemapOptions = {}
): Promise<GeneratedSitemapResult> {
  const baseUrl = normalizeBaseUrl(options.baseUrl);
  const includeSubcategories = options.includeSubcategories ?? true;
  const includeBaselineBusinesses = options.includeBaselineBusinesses ?? true;
  const includeBlogArticles = options.includeBlogArticles ?? true;
  const maxBusinesses = options.maxBusinesses ?? 1000;
  const todayIso = new Date().toISOString().slice(0, 10);

  const activeBusinesses = await fetchActiveBusinessesForSitemap(maxBusinesses);

  let firestoreBlogArticles: SitemapBlogRecord[] = [];
  if (includeBlogArticles) {
    try {
      firestoreBlogArticles = await fetchBlogArticlesForSitemap(200);
    } catch {
      // Continua geração do sitemap mesmo se a coleção de blog ainda estiver vazia ou indisponível
      firestoreBlogArticles = [];
    }
  }

  const staticRoutes: SitemapUrlEntry[] = [
    { loc: `${baseUrl}/`, lastmod: todayIso, changefreq: 'daily', priority: '1.0' },
    {
      loc: `${baseUrl}/?view=vitrine`,
      lastmod: todayIso,
      changefreq: 'daily',
      priority: '0.9',
    },
    {
      loc: `${baseUrl}/?blog=Todos`,
      lastmod: todayIso,
      changefreq: 'weekly',
      priority: '0.8',
    },
    {
      loc: `${baseUrl}/?blog=${encodeURIComponent('SEO Local')}`,
      lastmod: todayIso,
      changefreq: 'weekly',
      priority: '0.7',
    },
    {
      loc: `${baseUrl}/?blog=${encodeURIComponent('Marketing')}`,
      lastmod: todayIso,
      changefreq: 'weekly',
      priority: '0.7',
    },
    {
      loc: `${baseUrl}/?blog=${encodeURIComponent('Crescimento Digital')}`,
      lastmod: todayIso,
      changefreq: 'weekly',
      priority: '0.7',
    },
  ];

  const categoryRoutes: SitemapUrlEntry[] = MAIN_CATEGORIES.map((cat) => ({
    loc: `${baseUrl}/?categoria=${encodeURIComponent(cat.name)}`,
    lastmod: todayIso,
    changefreq: 'weekly',
    priority: '0.85',
  }));

  const subcategoryRoutes: SitemapUrlEntry[] = includeSubcategories
    ? ALL_SUBCATEGORIES.map((sub) => ({
        loc: `${baseUrl}/?categoria=${encodeURIComponent(sub.parentCategoryName)}&subcategoria=${encodeURIComponent(sub.name)}`,
        lastmod: todayIso,
        changefreq: 'weekly',
        priority: '0.75',
      }))
    : [];

  const blogRoutes: SitemapUrlEntry[] = firestoreBlogArticles.map((art) => ({
    loc: `${baseUrl}/?blog=1&artigo=${encodeURIComponent(art.slug)}`,
    lastmod: art.updatedAtIso,
    changefreq: 'monthly',
    priority: '0.75',
  }));

  const seenBusinessIds = new Set<string>();
  const businessRoutes: SitemapUrlEntry[] = [];

  // 1. Empresas ativas consultadas dinamicamente do Cloud Firestore (URLs amigáveis no domínio oficial)
  for (const biz of activeBusinesses) {
    if (!biz.id || seenBusinessIds.has(biz.id)) continue;
    seenBusinessIds.add(biz.id);
    const friendlyPath =
      biz.publicPath && biz.publicPath.startsWith('/')
        ? biz.publicPath
        : biz.name
        ? buildFriendlyBusinessPath({
            city: biz.city || 'Brasil',
            category: biz.category || 'negocios',
            subcategory: biz.subcategory,
            name: biz.name,
          })
        : `/?empresa=${encodeURIComponent(biz.id)}`;
    businessRoutes.push({
      loc: `${baseUrl}${friendlyPath}`,
      lastmod: biz.updatedAtIso,
      changefreq: 'weekly',
      priority: biz.featured ? '0.9' : '0.85',
    });
  }

  // 2. Empresas de referência da vitrine inicial (sem duplicar IDs já retornados do Firestore)
  if (includeBaselineBusinesses) {
    for (const id of BASELINE_BUSINESS_IDS) {
      if (seenBusinessIds.has(id)) continue;
      seenBusinessIds.add(id);
      businessRoutes.push({
        loc: `${baseUrl}/?empresa=${encodeURIComponent(id)}`,
        lastmod: todayIso,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }
  }

  const entries: SitemapUrlEntry[] = [
    ...staticRoutes,
    ...businessRoutes,
    ...categoryRoutes,
    ...subcategoryRoutes,
    ...blogRoutes,
  ];

  const xml = buildSitemapXml(entries);

  return {
    xml,
    generatedAt: new Date().toISOString(),
    totalUrls: entries.length,
    activeFirestoreBusinessCount: activeBusinesses.length,
    staticRoutesCount: staticRoutes.length,
    categoryRoutesCount: categoryRoutes.length,
    subcategoryRoutesCount: subcategoryRoutes.length,
    blogRoutesCount: blogRoutes.length,
    entries,
  };
}

/**
 * Atalho direto que retorna apenas o conteúdo XML pronto do sitemap dinâmico.
 */
export async function generateDynamicSitemapXml(
  baseUrl?: string
): Promise<string> {
  const result = await generateDynamicSitemap({ baseUrl });
  return result.xml;
}

/**
 * Dispara o download local do sitemap.xml gerado no navegador (para envio ao Google Search Console).
 */
export function downloadSitemapXml(
  xml: string,
  filename = 'sitemap.xml'
): void {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const blob = new Blob([xml], { type: 'application/xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
