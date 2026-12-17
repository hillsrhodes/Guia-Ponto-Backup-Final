/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { MAIN_CATEGORIES, MAIN_CATEGORY_NAMES } from '../data/categoriesCatalog.ts';

export const CANONICAL_SITE_ORIGIN = 'https://www.guiaponto.com.br';

const PLACEHOLDER_BUSINESS_NAMES = new Set([
  'minha empresa',
  'minha empresa local',
  'meu negocio',
  'empresa guiaponto',
  'negocio local',
  'empresa local',
  'negocio guiaponto',
  'sua empresa',
  'empresa anunciante',
  'meu anuncio guiaponto',
]);

/**
 * Returns true if the business name is only an empty/generic UI placeholder
 * (e.g. "Minha Empresa", "Empresa Guiaponto", "Meu Negócio") rather than a real company name.
 */
export function isPlaceholderBusinessName(rawName?: string | null): boolean {
  const norm = slugifySegment(rawName || '').replace(/-/g, ' ').trim();
  if (!norm) return true;
  return PLACEHOLDER_BUSINESS_NAMES.has(norm);
}

export interface CategoryCatalogLike {
  name: string;
  slug: string;
  aliases?: string[];
  subcategories: Array<{ name: string; slug: string }>;
}

/**
 * Preserves flat keywords across all catalog groups without dropping a merchant's
 * selected keyword when a legacy category changes or differs.
 */
export function sanitizeSubcategoryForCategory(
  _categoryName?: string | null,
  subcategoryName?: string | null,
  _catalog: CategoryCatalogLike[] = MAIN_CATEGORIES
): string | undefined {
  const cleanSub = String(subcategoryName || '').trim();
  if (!cleanSub) return undefined;

  const subSlug = slugifySegment(cleanSub);
  if (!subSlug || subSlug === 'geral' || subSlug === 'todas' || subSlug === 'todos') {
    return undefined;
  }

  return cleanSub;
}

/**
 * Extracts the canonical principal keyword ("Palavra-chave principal do negócio")
 * for a business or ad, preferring `subcategory` and falling back to `category`.
 */
export function getBusinessPrincipalKeyword(biz?: {
  subcategory?: string | null;
  category?: string | null;
} | null): string {
  const sub = String(biz?.subcategory || '').trim();
  const subNorm = slugifySegment(sub);
  if (sub && subNorm && subNorm !== 'geral' && subNorm !== 'todas' && subNorm !== 'todos') {
    return sub;
  }
  const cat = String(biz?.category || '').trim();
  const catNorm = slugifySegment(cat);
  if (cat && catNorm && catNorm !== 'geral' && catNorm !== 'todas' && catNorm !== 'todos') {
    return cat;
  }
  return '';
}

/**
 * Converts text into a clean lowercase ASCII URL segment (slug).
 */
export function slugifySegment(raw?: string | null, fallback = ''): string {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return cleaned || fallback;
}

/**
 * Normalizes and validates an optional external website/URL for a business.
 * Auto-prefixes https:// for bare domains (e.g. "empresa.com.br") and rejects
 * unsafe schemes such as javascript: or data:.
 */
export function normalizeOptionalWebsiteUrl(raw?: string | null): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (/^(javascript|data|vbscript|file):/i.test(trimmed)) {
    return '';
  }
  const withProtocol = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.startsWith('//')
    ? `https:${trimmed}`
    : trimmed.includes('.') && !/\s/.test(trimmed)
    ? `https://${trimmed}`
    : '';
  if (!withProtocol || !/^https?:\/\/.+/i.test(withProtocol)) {
    return '';
  }
  return withProtocol.slice(0, 300);
}

/**
 * Extracts a clean city name (without UF suffix such as "- SP" or "/SP").
 */
export function extractCleanCityName(rawCity?: string | null): string {
  const value = String(rawCity || '').trim();
  if (!value) return '';
  const stripped = value
    .replace(/\s*[-/,]\s*[A-Za-z]{2}\s*$/i, '')
    .replace(/\s*\([A-Za-z]{2}\)\s*$/i, '')
    .trim();
  return stripped;
}

/**
 * Strips AI annotations like "(atualizar de Restaurantes & Gastronomia)"
 * and maps the category cleanly to a valid catalog category name whenever possible.
 */
export function normalizeCategoryName(rawCategory?: string | null, fallback = 'Serviços Profissionais & B2B'): string {
  const original = String(rawCategory || '').trim();
  if (!original) return fallback;

  // Remove parenthetical AI notes like "(atualizar de ...)" or "(sugerido: ...)"
  const cleaned = original
    .replace(/\s*\((?:atualizar|trocar|alterar|antes|sugerido|de)\b[^)]*\)/gi, '')
    .replace(/\s*\[(?:atualizar|trocar|alterar)[^\]]*\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  if (!cleaned) return fallback;

  // Exact match against MAIN_CATEGORY_NAMES
  const exact = MAIN_CATEGORY_NAMES.find(
    (name) => name.toLowerCase() === cleaned.toLowerCase()
  );
  if (exact) return exact;

  // Accent-insensitive exact or prefix match
  const normCleaned = slugifySegment(cleaned);
  const bySlug = MAIN_CATEGORY_NAMES.find(
    (name) => slugifySegment(name) === normCleaned
  );
  if (bySlug) return bySlug;

  // Match first part before "&" (e.g. "Casa de Repouso" or "Restaurantes")
  const primaryPart = cleaned.split('&')[0]?.trim() || cleaned;
  const primarySlug = slugifySegment(primaryPart);
  if (primarySlug) {
    const partial = MAIN_CATEGORY_NAMES.find((name) => {
      const nameSlug = slugifySegment(name);
      return nameSlug.startsWith(primarySlug) || primarySlug.startsWith(slugifySegment(name.split('&')[0]));
    });
    if (partial) return partial;
  }

  return cleaned;
}

/**
 * Produces a concise, SEO-friendly category URL segment.
 * E.g. "Casa de Repouso & Cuidado" -> "casa-de-repouso"
 *      subcategory "Casa de Repouso" -> "casa-de-repouso"
 */
export function buildCategoryUrlSlug(category?: string | null, subcategory?: string | null): string {
  const cleanSub = sanitizeSubcategoryForCategory(category, subcategory) || '';
  if (
    cleanSub &&
    cleanSub.toLowerCase() !== 'geral' &&
    cleanSub.toLowerCase() !== 'comércio local' &&
    cleanSub.toLowerCase() !== 'comercio local'
  ) {
    const subSlug = slugifySegment(cleanSub);
    if (subSlug) return subSlug;
  }

  const normalizedCat = normalizeCategoryName(category, 'negocios');
  const primaryPart = normalizedCat.split('&')[0]?.trim() || normalizedCat;
  return slugifySegment(primaryPart, 'negocios');
}

/**
 * Strips city/category suffixes appended to ad titles so business slugs stay clean.
 * E.g. "Lar Santa Rosália · Casa de Repouso em Sorocaba" -> "lar-santa-rosalia"
 */
export function extractCleanBusinessSlug(name?: string | null, fallback = 'negocio'): string {
  const raw = String(name || '').trim();
  if (!raw) return fallback;
  const base = raw
    .split(/\s*[·|—–]\s*/)[0]
    .replace(/\s+em\s+sua\s+cidade\b.*$/i, '')
    .trim();
  return slugifySegment(base || raw, fallback);
}

export type UnifiedBusinessStatus =
  | 'draft'
  | 'pending_review'
  | 'active'
  | 'paused'
  | 'suspended';

export interface UnifiedFichaStatusMeta {
  code: UnifiedBusinessStatus;
  label: string;
  shortBadge: string;
  detailLabel: string;
  isVerified: boolean;
  isPublic: boolean;
  tone: 'slate' | 'amber' | 'emerald' | 'indigo' | 'rose';
}

export function normalizeUnifiedBusinessStatus(
  rawStatus?: string | null,
  verified?: boolean | null
): UnifiedBusinessStatus {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'draft' || s === 'rascunho') return 'draft';
  if (s === 'paused' || s === 'pausada' || s === 'pausado') return 'paused';
  if (s === 'suspended' || s === 'suspensa' || s === 'suspenso' || s === 'expirado') {
    return 'suspended';
  }
  if (
    s === 'pending_review' ||
    s === 'pendente' ||
    s === 'aguardando_verificacao' ||
    s === 'aguardando verificação'
  ) {
    return 'pending_review';
  }
  if (s === 'active' || s === 'ativo' || s === 'publicada' || s === 'publicado') {
    return verified === false ? 'pending_review' : 'active';
  }
  return 'pending_review';
}

export function getUnifiedFichaStatus(biz?: {
  status?: string | null;
  verified?: boolean | null;
} | null): UnifiedFichaStatusMeta {
  const isVerified = biz?.verified === true;
  const code = normalizeUnifiedBusinessStatus(biz?.status, biz?.verified);

  if (code === 'draft') {
    return {
      code,
      label: 'Rascunho',
      shortBadge: 'Rascunho',
      detailLabel: 'Salva para concluir depois · Fora da busca pública',
      isVerified,
      isPublic: false,
      tone: 'slate',
    };
  }

  if (code === 'suspended') {
    return {
      code,
      label: 'Suspensa',
      shortBadge: 'Suspensa',
      detailLabel: 'Suspensa pelo administrador · Fora do ar',
      isVerified,
      isPublic: false,
      tone: 'rose',
    };
  }

  if (code === 'paused') {
    return {
      code,
      label: 'Pausada pelo proprietário',
      shortBadge: isVerified ? 'Verificada · Pausada' : 'Pausada',
      detailLabel: isVerified
        ? 'Verificação preservada · Pausada (Fora do ar)'
        : 'Aguardando verificação · Pausada (Fora do ar)',
      isVerified,
      isPublic: false,
      tone: 'amber',
    };
  }

  if (code === 'active' && isVerified) {
    return {
      code,
      label: 'Publicada',
      shortBadge: 'Publicada',
      detailLabel: 'Verificada · Visível na busca e URL exclusiva',
      isVerified: true,
      isPublic: true,
      tone: 'emerald',
    };
  }

  if (isVerified) {
    return {
      code: 'pending_review',
      label: 'Aprovada (pronta para publicar)',
      shortBadge: 'Aprovada · Pronta para publicar',
      detailLabel: 'Aprovada pelo Master · Clique em Publicar para colocar no ar',
      isVerified: true,
      isPublic: false,
      tone: 'amber',
    };
  }

  return {
    code: 'pending_review',
    label: 'Aguardando verificação',
    shortBadge: 'Aguardando verificação',
    detailLabel: 'Enviada para análise Master · Fora da busca pública',
    isVerified: false,
    isPublic: false,
    tone: 'indigo',
  };
}

export function normalizePublicPath(rawPath?: string | null): string {
  const clean = String(rawPath || '').trim().split('?')[0].split('#')[0].replace(/\/+$/, '');
  if (!clean) return '';
  const segments = clean.split('/').filter(Boolean).map((seg) => slugifySegment(seg));
  if (segments.length !== 3 || segments.some((s) => !s)) return '';
  if (RESERVED_TOP_LEVEL_SEGMENTS.has(segments[0])) return '';
  return `/${segments[0]}/${segments[1]}/${segments[2]}`;
}

/**
 * Generates an ordered list of candidate exclusive paths /{cidade}/{palavra-chave}/{unidade}
 * so chains/franchises or same-name companies in the same city receive a unique URL
 * without overriding an earlier unit's path or requiring a new email.
 */
export function buildCandidateBusinessPaths(params: {
  city?: string | null;
  category?: string | null;
  subcategory?: string | null;
  name?: string | null;
  unitLabel?: string | null;
  neighborhood?: string | null;
  bairro?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  businessId?: string | null;
  preferredPublicPath?: string | null;
}): string[] {
  const cleanCity = extractCleanCityName(params.city);
  const citySlug = slugifySegment(cleanCity, 'brasil');
  const categorySlug = buildCategoryUrlSlug(params.category, params.subcategory);
  const baseSlug = extractCleanBusinessSlug(params.name, 'negocio');

  const candidates: string[] = [];
  const pushSlug = (unitSlugRaw?: string | null) => {
    const unitSlug = slugifySegment(unitSlugRaw);
    if (!unitSlug) return;
    const candidate = normalizePublicPath(`/${citySlug}/${categorySlug}/${unitSlug}`);
    if (candidate && !candidates.includes(candidate)) {
      candidates.push(candidate);
    }
  };

  const unitLabelSlug = slugifySegment(params.unitLabel);
  if (unitLabelSlug && unitLabelSlug !== baseSlug) {
    pushSlug(baseSlug.includes(unitLabelSlug) ? baseSlug : `${baseSlug}-${unitLabelSlug}`);
  }

  pushSlug(baseSlug);

  const bairroSlug = slugifySegment(params.bairro || params.neighborhood);
  if (bairroSlug && bairroSlug !== citySlug && !baseSlug.includes(bairroSlug)) {
    pushSlug(`${baseSlug}-${bairroSlug}`);
  }

  const streetRaw = String(params.logradouro || '')
    .replace(/^(rua|r\.|av\.?|avenida|alameda|travessa|pra[çc]a|rodovia|estrada)\s+/i, '')
    .trim();
  const streetSlug = slugifySegment(streetRaw);
  const numSlug = slugifySegment(params.numero);
  if (streetSlug) {
    pushSlug(`${baseSlug}-${streetSlug}`);
    if (numSlug) {
      pushSlug(`${baseSlug}-${streetSlug}-${numSlug}`);
    }
  } else if (numSlug) {
    pushSlug(`${baseSlug}-${numSlug}`);
  }

  for (let i = 2; i <= 20; i++) {
    pushSlug(`${baseSlug}-${i}`);
  }

  const shortId = slugifySegment(params.businessId || '').slice(-6);
  if (shortId) {
    pushSlug(`${baseSlug}-${shortId}`);
  }

  const preferred = normalizePublicPath(params.preferredPublicPath);
  if (preferred && !candidates.includes(preferred)) {
    // Only keep preferred as fallback if city & keyword prefix match or if nothing else was formed
    const preferredPrefix = preferred.split('/').slice(0, 3).join('/');
    if (preferredPrefix === `/${citySlug}/${categorySlug}`) {
      candidates.unshift(preferred);
    }
  }

  return candidates;
}

/**
 * Builds the public friendly path: /{cidade}/{categoria}/{nome-do-negocio}
 * Prefers the persisted exclusive `publicPath` when valid.
 */
export function buildFriendlyBusinessPath(params: {
  publicPath?: string | null;
  city?: string | null;
  category?: string | null;
  subcategory?: string | null;
  name?: string | null;
  unitLabel?: string | null;
}): string {
  const persisted = normalizePublicPath(params.publicPath);
  if (persisted) return persisted;

  const cleanCity = extractCleanCityName(params.city);
  const citySlug = slugifySegment(cleanCity, 'brasil');
  const categorySlug = buildCategoryUrlSlug(params.category, params.subcategory);
  const baseSlug = extractCleanBusinessSlug(params.name, 'negocio');
  const unitSlug = slugifySegment(params.unitLabel);
  const finalUnitSlug =
    unitSlug && unitSlug !== baseSlug && !baseSlug.includes(unitSlug)
      ? `${baseSlug}-${unitSlug}`
      : baseSlug;
  return `/${citySlug}/${categorySlug}/${finalUnitSlug}`;
}

/**
 * Builds the absolute public friendly URL:
 * https://www.guiaponto.com.br/{cidade}/{categoria}/{nome-do-negocio}
 */
export function buildFriendlyBusinessUrl(
  params: {
    publicPath?: string | null;
    city?: string | null;
    category?: string | null;
    subcategory?: string | null;
    name?: string | null;
    unitLabel?: string | null;
  },
  origin = CANONICAL_SITE_ORIGIN
): string {
  const normalizedOrigin = origin.replace(/\/+$/, '');
  return `${normalizedOrigin}${buildFriendlyBusinessPath(params)}`;
}

export interface ParsedBusinessRoute {
  kind: 'friendly' | 'legacy';
  citySlug?: string;
  categorySlug?: string;
  businessSlug: string;
}

const RESERVED_TOP_LEVEL_SEGMENTS = new Set([
  'api',
  'assets',
  'images',
  'blog',
  'busca',
  'painel',
  'dashboard',
  'admin',
  'login',
  'cadastro',
  'planos',
  'sobre',
  'contato',
  'privacidade',
  'termos',
  'favicon.svg',
  'sitemap.xml',
  'robots.txt',
]);

/**
 * Parses either:
 *  - Legacy route: /anuncio/{slug}
 *  - Friendly route: /{cidade}/{categoria}/{nome-do-negocio}
 */
export function parsePublicBusinessRoute(pathname: string): ParsedBusinessRoute | null {
  const cleanPath = String(pathname || '').split('?')[0].split('#')[0].replace(/\/+$/, '');
  const segments = cleanPath.split('/').filter(Boolean).map((s) => decodeURIComponent(s));

  if (segments.length === 2 && segments[0].toLowerCase() === 'anuncio') {
    const slug = slugifySegment(segments[1]);
    if (slug) {
      return { kind: 'legacy', businessSlug: slug };
    }
    return null;
  }

  if (segments.length === 3) {
    const [cityRaw, catRaw, bizRaw] = segments;
    if (RESERVED_TOP_LEVEL_SEGMENTS.has(cityRaw.toLowerCase())) {
      return null;
    }
    if (bizRaw.includes('.')) {
      return null;
    }
    const citySlug = slugifySegment(cityRaw);
    const categorySlug = slugifySegment(catRaw);
    const businessSlug = slugifySegment(bizRaw);
    if (citySlug && categorySlug && businessSlug) {
      return {
        kind: 'friendly',
        citySlug,
        categorySlug,
        businessSlug,
      };
    }
  }

  return null;
}

export const RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT =
  'Medida ideal: 1200 × 800 px (ou 1080 × 1080 px quadrada · JPG/PNG/WebP)';

export const RECOMMENDED_AVATAR_DIMENSIONS_TEXT =
  'Medida ideal: 400 × 400 px ou 800 × 800 px (quadrada 1:1 · JPG/PNG/WebP)';

/**
 * Compresses an uploaded image file into a compact data URL (<= 160 KB by default)
 * suitable for durable storage in Cloud Firestore and instant rendering.
 */
export function compressImageFileToDataUrl(
  file: File,
  options?: { maxDimension?: number; maxDataUrlChars?: number }
): Promise<string> {
  const maxDimension = options?.maxDimension ?? 720;
  const maxDataUrlChars = options?.maxDataUrlChars ?? 165_000;

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo de imagem.'));
    reader.onload = () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) {
        reject(new Error('Arquivo de imagem vazio.'));
        return;
      }

      const img = new Image();
      img.onerror = () => {
        if (rawDataUrl.length <= maxDataUrlChars) {
          resolve(rawDataUrl);
        } else {
          reject(new Error('Formato de imagem inválido ou arquivo muito grande.'));
        }
      };
      img.onload = () => {
        try {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(rawDataUrl);
            return;
          }

          let width = img.naturalWidth || img.width;
          let height = img.naturalHeight || img.height;
          if (width > maxDimension || height > maxDimension) {
            const ratio = Math.min(maxDimension / width, maxDimension / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }

          const qualities = [0.78, 0.65, 0.52, 0.4, 0.3];
          let currentW = width;
          let currentH = height;

          for (let scaleStep = 0; scaleStep < 4; scaleStep++) {
            canvas.width = currentW;
            canvas.height = currentH;
            ctx.clearRect(0, 0, currentW, currentH);
            ctx.drawImage(img, 0, 0, currentW, currentH);

            for (const q of qualities) {
              const webpUrl = canvas.toDataURL('image/webp', q);
              if (webpUrl.startsWith('data:image/webp;base64,') && webpUrl.length <= maxDataUrlChars) {
                resolve(webpUrl);
                return;
              }
              const jpegUrl = canvas.toDataURL('image/jpeg', q);
              if (jpegUrl.length <= maxDataUrlChars) {
                resolve(jpegUrl);
                return;
              }
            }

            currentW = Math.max(200, Math.round(currentW * 0.72));
            currentH = Math.max(200, Math.round(currentH * 0.72));
          }

          const finalWebp = canvas.toDataURL('image/webp', 0.28);
          const finalJpeg = canvas.toDataURL('image/jpeg', 0.28);
          resolve(finalWebp.length < finalJpeg.length ? finalWebp : finalJpeg);
        } catch {
          reject(new Error('Falha ao comprimir a imagem selecionada.'));
        }
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}
