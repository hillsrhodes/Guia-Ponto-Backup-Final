/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { doc, getDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { DIRECTORY_MOCK_DATA } from '../data/directoryBusinessesData';

const PLACEHOLDER_DIGIT_SET = new Set([
  '15999998888',
  '5515999998888',
  '15999999999',
  '5515999999999',
  '15999990000',
  '5515999990000',
  '11999990000',
  '5511999990000',
  '11999999999',
  '5511999999999',
  '1532000000',
  '551532000000',
  '15991000000',
  '5515991000000',
]);

const FIRESTORE_DOC_ID_REGEX = /^[a-zA-Z0-9_\-]{1,128}$/;
const STATIC_CATALOG_ID_SET = new Set(DIRECTORY_MOCK_DATA.map((b) => b.id));
const CACHE_TTL_MS = 60_000;

export type WhatsAppVerificationSource =
  | 'firestore'
  | 'local-registry-id'
  | 'catalog-id'
  | 'explicit-id-bound'
  | 'unverified';

export const DEFAULT_WHATSAPP_GREETING =
  'Olá! Encontrei {empresa} ({palavra_chave}) no Guiaponto e gostaria de mais informações.';

export const WHATSAPP_GREETING_STORAGE_KEY = 'guiaponto_whatsapp_greetings_by_id_v1';

export interface WhatsAppGreetingTemplateVars {
  businessName?: string | null;
  keyword?: string | null;
  category?: string | null;
  neighborhood?: string | null;
  city?: string | null;
  openingHours?: string | null;
  customerName?: string | null;
}

export interface VerifiedBusinessWhatsAppResult {
  businessId: string;
  whatsapp: string;
  formatted: string;
  url: string;
  whatsappGreetingTemplate?: string;
  source: WhatsAppVerificationSource;
  verifiedById: boolean;
  consistencyMismatch: boolean;
  previousCandidate?: string;
}

interface CachedVerificationEntry {
  result: VerifiedBusinessWhatsAppResult;
  expiresAt: number;
}

const verifiedWhatsAppByIdCache = new Map<string, CachedVerificationEntry>();

/**
 * Invalidates the ID-scoped WhatsApp verification cache (for one business or globally)
 * whenever business contact records are created or updated.
 */
export function invalidateVerifiedWhatsAppCache(businessId?: string | null): void {
  if (businessId) {
    verifiedWhatsAppByIdCache.delete(businessId.trim());
    return;
  }
  verifiedWhatsAppByIdCache.clear();
}

/**
 * Checks whether an ID is a valid Firestore document ID under /businesses/{businessId}.
 */
export function isValidFirestoreBusinessId(businessId?: string | null): boolean {
  if (!businessId) return false;
  const trimmed = String(businessId).trim();
  return FIRESTORE_DOC_ID_REGEX.test(trimmed);
}

/**
 * Returns true for static demo catalog IDs or synthetic local-only IDs that do not
 * correspond to a persisted Firestore /businesses/{businessId} document.
 */
function isNonFirestoreBusinessId(businessId: string): boolean {
  return (
    STATIC_CATALOG_ID_SET.has(businessId) ||
    businessId.startsWith('local-reg-') ||
    businessId.startsWith('local-preview-')
  );
}

/**
 * Strips formatting and normalizes Brazilian phone numbers into E.164 digits
 * ready for https://wa.me/<digits> (e.g. "(11) 98765-4321" -> "5511987654321").
 */
export function normalizeWhatsAppDigits(raw?: string | null): string {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (!digits) return '';

  // Remove international exit prefix 00 if present
  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Remove leading trunk 0 on Brazilian DDD numbers (e.g. 015991234567 -> 15991234567)
  if (digits.startsWith('0') && (digits.length === 11 || digits.length === 12)) {
    digits = digits.slice(1);
  }

  if (digits.length < 8) return '';

  // Standard Brazilian number with DDD (10 = landline/old mobile, 11 = 9-digit mobile)
  if (digits.length === 10 || digits.length === 11) {
    return `55${digits}`;
  }

  // Already prefixed with country code 55 (12 or 13 digits)
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    return digits;
  }

  return digits;
}

/**
 * Formats a raw or normalized WhatsApp phone into a readable Brazilian format
 * such as "(15) 99123-4567" or "(15) 3234-5678".
 */
export function formatWhatsAppDisplay(raw?: string | null): string {
  if (!raw) return '';
  const digits = normalizeWhatsAppDigits(raw);
  if (!digits) return String(raw).trim();

  // Brazilian number with country code 55
  if (digits.startsWith('55') && (digits.length === 12 || digits.length === 13)) {
    const local = digits.slice(2);
    const ddd = local.slice(0, 2);
    if (local.length === 11) {
      return `(${ddd}) ${local.slice(2, 7)}-${local.slice(7)}`;
    }
    if (local.length === 10) {
      return `(${ddd}) ${local.slice(2, 6)}-${local.slice(6)}`;
    }
  }

  if (digits.length === 11) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `(${digits.slice(0, 2)}) ${digits.slice(2, 6)}-${digits.slice(6)}`;
  }

  return `+${digits}`;
}

/**
 * Returns true if the phone number is one of the platform's generic demo placeholders.
 */
export function isPlaceholderWhatsApp(raw?: string | null): boolean {
  const digits = normalizeWhatsAppDigits(raw);
  if (!digits) return true;
  return PLACEHOLDER_DIGIT_SET.has(digits);
}

/**
 * Picks the best available WhatsApp number from a list of candidates,
 * always preferring a real (non-placeholder) number over a placeholder.
 */
export function pickPreferredWhatsApp(
  ...candidates: Array<string | null | undefined>
): string {
  for (const candidate of candidates) {
    if (candidate && !isPlaceholderWhatsApp(candidate)) {
      return candidate.trim();
    }
  }
  for (const candidate of candidates) {
    if (candidate && normalizeWhatsAppDigits(candidate)) {
      return candidate.trim();
    }
  }
  return '';
}

/**
 * Builds a valid https://wa.me/<digits> URL with optional prefilled message.
 * Returns an empty string if no valid digits exist.
 */
export function buildWhatsAppUrl(
  rawPhone?: string | null,
  message?: string
): string {
  const digits = normalizeWhatsAppDigits(rawPhone);
  if (!digits) return '';
  const base = `https://wa.me/${digits}`;
  if (message && message.trim()) {
    return `${base}?text=${encodeURIComponent(message.trim())}`;
  }
  return base;
}

function normalizeLookupName(value?: string | null): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/**
 * Strictly looks up a WhatsApp number by exact business ID across local registries
 * and the static catalog. Never matches by name, eliminating cross-contamination
 * between businesses with similar names.
 */
export function lookupWhatsAppStrictlyById(businessId?: string | null): {
  whatsapp: string;
  source: 'local-registry-id' | 'catalog-id';
} | null {
  const cleanId = String(businessId || '').trim();
  if (!cleanId) return null;

  if (typeof window !== 'undefined') {
    // 1. Exact ID match in local businesses registry
    try {
      const rawLocalBiz = window.localStorage.getItem(
        'guiaponto_local_businesses_registry_v1'
      );
      if (rawLocalBiz) {
        const list = JSON.parse(rawLocalBiz);
        if (Array.isArray(list)) {
          const exactBiz = list.find((item) => String(item?.id || '').trim() === cleanId);
          if (exactBiz?.whatsapp && normalizeWhatsAppDigits(exactBiz.whatsapp)) {
            return {
              whatsapp: String(exactBiz.whatsapp).trim(),
              source: 'local-registry-id',
            };
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    // 2. Exact businessId or ad id match in local ads registry
    try {
      const rawAds = window.localStorage.getItem('guiaponto_local_ads_registry_v1');
      if (rawAds) {
        const list = JSON.parse(rawAds);
        if (Array.isArray(list)) {
          const exactAd = list.find(
            (item) =>
              String(item?.businessId || '').trim() === cleanId ||
              String(item?.id || '').trim() === cleanId
          );
          if (exactAd?.whatsapp && normalizeWhatsAppDigits(exactAd.whatsapp)) {
            return {
              whatsapp: String(exactAd.whatsapp).trim(),
              source: 'local-registry-id',
            };
          }
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  // 3. Exact ID match in static directory catalog
  const catalogMatch = DIRECTORY_MOCK_DATA.find((b) => b.id === cleanId);
  if (catalogMatch) {
    const num = pickPreferredWhatsApp(catalogMatch.whatsapp, catalogMatch.phone);
    if (num) {
      return { whatsapp: num, source: 'catalog-id' };
    }
  }

  return null;
}

/**
 * Global consistency verification: validates and resolves a business's WhatsApp number
 * strictly by its Firestore document ID (`/businesses/{businessId}`), ensuring that
 * businesses with similar or identical names never mix contact numbers.
 */
export async function verifyBusinessWhatsAppByFirestoreId(params: {
  businessId?: string | null;
  candidateWhatsapp?: string | null;
  fallbackPhone?: string | null;
  forceRefresh?: boolean;
}): Promise<VerifiedBusinessWhatsAppResult> {
  const cleanId = String(params.businessId || '').trim();
  const candidateRaw = pickPreferredWhatsApp(
    params.candidateWhatsapp,
    params.fallbackPhone
  );
  const candidateDigits = normalizeWhatsAppDigits(candidateRaw);

  const buildResult = (
    whatsappRaw: string,
    source: WhatsAppVerificationSource,
    verifiedById: boolean,
    greetingTemplate?: string
  ): VerifiedBusinessWhatsAppResult => {
    const resolvedDigits = normalizeWhatsAppDigits(whatsappRaw);
    const consistencyMismatch = Boolean(
      candidateDigits && resolvedDigits && candidateDigits !== resolvedDigits
    );
    const cleanGreeting =
      typeof greetingTemplate === 'string' && greetingTemplate.trim()
        ? greetingTemplate.trim().slice(0, 600)
        : undefined;
    return {
      businessId: cleanId,
      whatsapp: whatsappRaw.trim(),
      formatted: formatWhatsAppDisplay(whatsappRaw),
      url: buildWhatsAppUrl(whatsappRaw),
      ...(cleanGreeting ? { whatsappGreetingTemplate: cleanGreeting } : {}),
      source,
      verifiedById,
      consistencyMismatch,
      ...(consistencyMismatch ? { previousCandidate: candidateRaw } : {}),
    };
  };

  if (!cleanId) {
    return buildResult(candidateRaw, 'unverified', false);
  }

  // Return cached authoritative verification if fresh
  if (!params.forceRefresh) {
    const cached = verifiedWhatsAppByIdCache.get(cleanId);
    if (cached && cached.expiresAt > Date.now()) {
      const cachedDigits = normalizeWhatsAppDigits(cached.result.whatsapp);
      const consistencyMismatch = Boolean(
        candidateDigits && cachedDigits && candidateDigits !== cachedDigits
      );
      return {
        ...cached.result,
        consistencyMismatch,
        ...(consistencyMismatch ? { previousCandidate: candidateRaw } : {}),
      };
    }
  }

  // 1. Authoritative Cloud Firestore check strictly keyed by /businesses/{businessId}
  if (isValidFirestoreBusinessId(cleanId) && !isNonFirestoreBusinessId(cleanId)) {
    try {
      const snap = await getDoc(doc(db, 'businesses', cleanId));
      if (snap.exists()) {
        const data = snap.data();
        const firestoreWhatsapp = pickPreferredWhatsApp(
          typeof data?.whatsapp === 'string' ? data.whatsapp : '',
          typeof data?.phone === 'string' ? data.phone : ''
        );
        const firestoreGreeting =
          typeof data?.whatsappGreetingTemplate === 'string'
            ? data.whatsappGreetingTemplate.trim().slice(0, 600)
            : '';

        if (firestoreGreeting) {
          saveWhatsAppGreetingLocally({
            businessId: cleanId,
            businessName: typeof data?.name === 'string' ? data.name : undefined,
            template: firestoreGreeting,
            skipCacheInvalidation: true,
          });
        }

        if (firestoreWhatsapp) {
          const result = buildResult(
            firestoreWhatsapp,
            'firestore',
            true,
            firestoreGreeting || getSavedWhatsAppGreeting(cleanId)
          );
          if (result.consistencyMismatch) {
            console.warn(
              `[WhatsApp Consistency] Divergence corrected via Firestore ID "${cleanId}": candidate "${candidateRaw}" replaced by authoritative "${result.formatted}".`
            );
          }
          verifiedWhatsAppByIdCache.set(cleanId, {
            result,
            expiresAt: Date.now() + CACHE_TTL_MS,
          });
          return result;
        }
      }

      // 1b. Also check /ads/{cleanId} when businessId points directly to a published ad document
      const adSnap = await getDoc(doc(db, 'ads', cleanId));
      if (adSnap.exists()) {
        const adData = adSnap.data();
        const adWhatsapp = pickPreferredWhatsApp(
          typeof adData?.whatsapp === 'string' ? adData.whatsapp : ''
        );
        if (adWhatsapp && !isPlaceholderWhatsApp(adWhatsapp)) {
          const result = buildResult(
            adWhatsapp,
            'firestore',
            true,
            getSavedWhatsAppGreeting(cleanId)
          );
          verifiedWhatsAppByIdCache.set(cleanId, {
            result,
            expiresAt: Date.now() + CACHE_TTL_MS,
          });
          return result;
        }
      }
    } catch {
      // Non-fatal: doc may be pending_review of another user, local-only, or offline.
      // Fall through to strict ID-only resolution (never name-based).
    }
  }

  // 2. Strict ID-only lookup in local registry / catalog (never name-based)
  const localById = lookupWhatsAppStrictlyById(cleanId);
  const savedGreetingById = getSavedWhatsAppGreeting(cleanId);
  if (localById) {
    const result = buildResult(
      localById.whatsapp,
      localById.source,
      true,
      savedGreetingById
    );
    if (result.consistencyMismatch) {
      console.warn(
        `[WhatsApp Consistency] Divergence corrected via ID "${cleanId}" (${localById.source}): candidate "${candidateRaw}" replaced by "${result.formatted}".`
      );
    }
    verifiedWhatsAppByIdCache.set(cleanId, {
      result,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return result;
  }

  // 3. Fallback strictly to the explicit candidate bound to this businessId
  return buildResult(candidateRaw, 'explicit-id-bound', false, savedGreetingById);
}

/**
 * Interpolates supported dynamic placeholders ({empresa}, {palavra_chave}, {categoria},
 * {bairro}, {cidade}, {horario}, {cliente}) inside a WhatsApp greeting template.
 */
export function interpolateWhatsAppTemplate(
  template: string,
  vars: WhatsAppGreetingTemplateVars = {}
): string {
  const clean = String(template || '').trim();
  if (!clean) return DEFAULT_WHATSAPP_GREETING;

  const empresa = String(vars.businessName || 'sua empresa').trim();
  const palavraChave = String(vars.keyword || '').trim() || 'seus serviços';
  const bairro = String(vars.neighborhood || 'sua região').trim();
  const cidade = String(vars.city || 'sua cidade').trim();
  const horario = String(vars.openingHours || 'horário comercial').trim();
  const cliente = String(vars.customerName || '').trim();

  let result = clean
    .replace(/\{empresa\}/gi, empresa)
    .replace(/\{palavra_chave\}/gi, palavraChave)
    .replace(/\{categoria\}/gi, palavraChave)
    .replace(/\{bairro\}/gi, bairro)
    .replace(/\{cidade\}/gi, cidade)
    .replace(/\{horario\}/gi, horario);

  if (cliente) {
    result = result.replace(/\{cliente\}/gi, cliente);
  } else {
    // Cleanly remove empty greeting fragments like "Meu nome é {cliente}. "
    result = result
      .replace(/,?\s*meu nome [eé] \{cliente\}[.!]?\s*/gi, ' ')
      .replace(/,?\s*aqui [eé] \{cliente\}[.!]?\s*/gi, ' ')
      .replace(/\{cliente\}/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  return result;
}

interface StoredGreetingMap {
  byId: Record<string, string>;
  byName: Record<string, string>;
}

function readStoredGreetingMap(): StoredGreetingMap {
  if (typeof window === 'undefined') return { byId: {}, byName: {} };
  try {
    const raw = window.localStorage.getItem(WHATSAPP_GREETING_STORAGE_KEY);
    if (!raw) return { byId: {}, byName: {} };
    const parsed = JSON.parse(raw);
    return {
      byId: parsed?.byId && typeof parsed.byId === 'object' ? parsed.byId : {},
      byName: parsed?.byName && typeof parsed.byName === 'object' ? parsed.byName : {},
    };
  } catch {
    return { byId: {}, byName: {} };
  }
}

/**
 * Persists a business owner's default WhatsApp greeting template locally,
 * strictly keyed by businessId (and by normalized name only as fallback when no ID exists).
 */
export function saveWhatsAppGreetingLocally(params: {
  businessId?: string | null;
  businessName?: string | null;
  template: string;
  skipCacheInvalidation?: boolean;
}): void {
  if (typeof window === 'undefined') return;
  const cleanTemplate = String(params.template || '').trim().slice(0, 600);
  const cleanId = String(params.businessId || '').trim();
  const cleanNameKey = normalizeLookupName(params.businessName);

  try {
    const map = readStoredGreetingMap();
    if (cleanId) {
      if (cleanTemplate) {
        map.byId[cleanId] = cleanTemplate;
      } else {
        delete map.byId[cleanId];
      }
    }
    if (cleanNameKey) {
      if (cleanTemplate) {
        map.byName[cleanNameKey] = cleanTemplate;
      } else {
        delete map.byName[cleanNameKey];
      }
    }
    window.localStorage.setItem(WHATSAPP_GREETING_STORAGE_KEY, JSON.stringify(map));

    // Also update matching entry in local businesses registry by exact ID
    if (cleanId) {
      const rawBiz = window.localStorage.getItem('guiaponto_local_businesses_registry_v1');
      if (rawBiz) {
        const list = JSON.parse(rawBiz);
        if (Array.isArray(list)) {
          let changed = false;
          const updated = list.map((item) => {
            if (String(item?.id || '').trim() === cleanId) {
              changed = true;
              return { ...item, whatsappGreetingTemplate: cleanTemplate || undefined };
            }
            return item;
          });
          if (changed) {
            window.localStorage.setItem(
              'guiaponto_local_businesses_registry_v1',
              JSON.stringify(updated)
            );
          }
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  if (!params.skipCacheInvalidation && cleanId) {
    invalidateVerifiedWhatsAppCache(cleanId);
  }
}

/**
 * Retrieves a business's saved WhatsApp greeting template.
 * When `businessId` is provided, resolution is strictly scoped to that exact ID
 * so similarly named businesses never share or overwrite each other's greetings.
 */
export function getSavedWhatsAppGreeting(
  businessId?: string | null,
  businessName?: string | null
): string {
  const cleanId = String(businessId || '').trim();
  const map = readStoredGreetingMap();

  if (cleanId) {
    const cached = verifiedWhatsAppByIdCache.get(cleanId);
    if (cached && cached.expiresAt > Date.now() && cached.result.whatsappGreetingTemplate) {
      return cached.result.whatsappGreetingTemplate;
    }

    if (map.byId[cleanId]) {
      return map.byId[cleanId];
    }

    if (typeof window !== 'undefined') {
      try {
        const rawBiz = window.localStorage.getItem('guiaponto_local_businesses_registry_v1');
        if (rawBiz) {
          const list = JSON.parse(rawBiz);
          if (Array.isArray(list)) {
            const exact = list.find((item) => String(item?.id || '').trim() === cleanId);
            if (typeof exact?.whatsappGreetingTemplate === 'string' && exact.whatsappGreetingTemplate.trim()) {
              return exact.whatsappGreetingTemplate.trim();
            }
          }
        }
      } catch {
        // ignore storage errors
      }
    }

    return '';
  }

  const cleanNameKey = normalizeLookupName(businessName);
  if (cleanNameKey && map.byName[cleanNameKey]) {
    return map.byName[cleanNameKey];
  }

  return '';
}

/**
 * Synchronously resolves the WhatsApp number for a business.
 *
 * CRITICAL CONSISTENCY RULE:
 * When `businessId` is provided, resolution is strictly scoped to that ID
 * (Firestore-verified cache -> strict ID registry/catalog -> explicit number)
 * and NEVER performs name-based cross-lookups, preventing businesses with
 * similar or identical names from mixing numbers.
 */
export function resolveBusinessWhatsApp(
  businessName: string,
  explicitWhatsapp?: string | null,
  businessId?: string | null
): string {
  const cleanId = String(businessId || '').trim();

  // Strict ID-scoped path when businessId is known
  if (cleanId) {
    const cached = verifiedWhatsAppByIdCache.get(cleanId);
    if (cached && cached.expiresAt > Date.now() && cached.result.whatsapp) {
      return cached.result.whatsapp;
    }

    const strictById = lookupWhatsAppStrictlyById(cleanId);
    if (strictById && !isPlaceholderWhatsApp(strictById.whatsapp)) {
      return strictById.whatsapp;
    }

    if (explicitWhatsapp && !isPlaceholderWhatsApp(explicitWhatsapp)) {
      return explicitWhatsapp.trim();
    }

    if (strictById?.whatsapp) {
      return strictById.whatsapp;
    }

    if (explicitWhatsapp && normalizeWhatsAppDigits(explicitWhatsapp)) {
      return explicitWhatsapp.trim();
    }

    return '';
  }

  // Legacy name-only path (only when no businessId exists, e.g., lead reply or showcase card)
  if (explicitWhatsapp && !isPlaceholderWhatsApp(explicitWhatsapp)) {
    return explicitWhatsapp.trim();
  }

  const target = normalizeLookupName(businessName);
  const realMatches: string[] = [];
  const fallbackMatches: string[] = [];

  const recordCandidate = (raw?: string | null) => {
    if (!raw || !normalizeWhatsAppDigits(raw)) return;
    if (isPlaceholderWhatsApp(raw)) {
      fallbackMatches.push(raw.trim());
    } else {
      realMatches.push(raw.trim());
    }
  };

  if (typeof window !== 'undefined' && target) {
    try {
      const rawLocalBiz = window.localStorage.getItem(
        'guiaponto_local_businesses_registry_v1'
      );
      if (rawLocalBiz) {
        const list = JSON.parse(rawLocalBiz);
        if (Array.isArray(list)) {
          for (const item of list) {
            if (normalizeLookupName(item?.name) === target) {
              recordCandidate(item?.whatsapp);
            }
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawReg = window.localStorage.getItem('guiaponto_registered_business');
      if (rawReg) {
        const reg = JSON.parse(rawReg);
        if (normalizeLookupName(reg?.businessName) === target) {
          recordCandidate(reg?.whatsapp);
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawAds = window.localStorage.getItem('guiaponto_local_ads_registry_v1');
      if (rawAds) {
        const list = JSON.parse(rawAds);
        if (Array.isArray(list)) {
          for (const item of list) {
            if (
              normalizeLookupName(item?.businessName) === target ||
              normalizeLookupName(item?.title) === target
            ) {
              recordCandidate(item?.whatsapp);
            }
          }
        }
      }
    } catch {
      // ignore storage errors
    }

    try {
      const rawPreview = window.localStorage.getItem('guiaponto_editor_preview_ad');
      if (rawPreview) {
        const preview = JSON.parse(rawPreview);
        if (normalizeLookupName(preview?.title) === target) {
          recordCandidate(preview?.whatsapp);
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  if (target) {
    const matchedCatalog = DIRECTORY_MOCK_DATA.find(
      (b) => normalizeLookupName(b.name) === target
    );
    if (matchedCatalog) {
      recordCandidate(matchedCatalog.whatsapp || matchedCatalog.phone);
    }
  }

  if (realMatches.length > 0) return realMatches[0];
  if (explicitWhatsapp && normalizeWhatsAppDigits(explicitWhatsapp)) {
    return explicitWhatsapp.trim();
  }
  if (fallbackMatches.length > 0) return fallbackMatches[0];
  return '';
}
