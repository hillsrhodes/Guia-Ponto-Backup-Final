/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  DocumentData,
  getDoc,
  getDocs,
  query,
  QueryConstraint,
  QueryDocumentSnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  orderBy,
  limit,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { updateProfile } from 'firebase/auth';
import { isAdminEmail } from '../contexts/FirebaseContext';
import {
  MAIN_CATEGORIES,
  MainCategoryDefinition,
  SubcategoryDefinition,
} from '../data/categoriesCatalog';
import type { DirectoryBusiness } from '../data/directoryBusinessesData';
import {
  getSavedWhatsAppGreeting,
  invalidateVerifiedWhatsAppCache,
  isPlaceholderWhatsApp,
  pickPreferredWhatsApp,
  saveWhatsAppGreetingLocally,
} from '../utils/whatsapp';
import {
  buildCandidateBusinessPaths,
  buildCategoryUrlSlug,
  extractCleanBusinessSlug,
  extractCleanCityName,
  isPlaceholderBusinessName,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  normalizePublicPath,
  normalizeUnifiedBusinessStatus,
  sanitizeSubcategoryForCategory,
  slugifySegment,
  type CategoryCatalogLike,
  type UnifiedBusinessStatus,
} from '../utils/businessUrl';
import {
  arePhysicalAddressesDuplicate,
  buildPhysicalAddressKey,
  formatFullPhysicalAddress,
  normalizeAddressComplemento,
  normalizeAddressNumero,
  type PhysicalAddressFieldsValue,
} from '../utils/cepLookup';
import { DIRECTORY_MOCK_DATA } from '../data/directoryBusinessesData';

function getCatalogForSanitization(): CategoryCatalogLike[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem('guiaponto_dynamic_categories_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed as CategoryCatalogLike[];
        }
      }
    } catch {
      // Fallback to baseline catalog
    }
  }
  return MAIN_CATEGORIES;
}

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || `id-${Date.now()}`).slice(0, 128);
}

function sanitizeText(raw: string | undefined, maxLen: number, fallback = ''): string {
  const str = String(raw ?? fallback).trim();
  return str.slice(0, maxLen);
}

function getVerifiedCurrentUser() {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) {
    return null;
  }
  return user;
}

function formatReviewDatePtBr(date: Date): string {
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const day = String(date.getDate()).padStart(2, '0');
  const month = months[date.getMonth()] || 'Nov';
  const year = date.getFullYear();
  return `${day} ${month} ${year}`;
}

// =========================================================================
// 1. BUSINESSES
// =========================================================================
export interface FirestoreBusinessPayload {
  id?: string;
  name: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  publicPath?: string;
  description: string;
  city: string;
  neighborhood: string;
  address: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  whatsapp: string;
  phone?: string;
  website?: string;
  openingHours?: string;
  priceLevel?: '$' | '$$' | '$$$' | '$$$$';
  image?: string;
  gallery?: string[];
  tags?: string[];
  document?: string;
  email?: string;
  alertEmail?: string;
  status?: UnifiedBusinessStatus;
  enforcePlan?: 'gratuito' | 'premium' | 'enterprise';
  allowUpdateExistingUnit?: boolean;
}

export const LOCAL_BUSINESSES_REGISTRY_KEY = 'guiaponto_local_businesses_registry_v1';
export const LOCAL_ADS_REGISTRY_KEY = 'guiaponto_local_ads_registry_v1';
export const GUIAPONTO_DATA_SYNC_EVENT = 'guiaponto:data-synced';

// =========================================================================
// FIRESTORE READ OPTIMIZER (TTL Cache, In-Flight Dedup, Quota Guard & Snapshots)
// =========================================================================
const FIRESTORE_QUOTA_COOLDOWN_MS = 2 * 60 * 1000; // 2 minutes cooldown after quota error
const READ_CACHE_TTL_MS = 3 * 60 * 1000; // 3 minutes in-memory TTL for list queries
const SUBSCRIPTIONS_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes for admin subscriptions
const QUOTA_COOLDOWN_STORAGE_KEY = 'guiaponto_firestore_quota_until_v1';
const SNAPSHOT_ADMIN_BUSINESSES_KEY = 'guiaponto_snapshot_admin_businesses_v1';
const SNAPSHOT_ADMIN_ADS_KEY = 'guiaponto_snapshot_admin_ads_v1';
const SNAPSHOT_USER_BUSINESSES_PREFIX = 'guiaponto_snapshot_user_businesses_v1:';
const SNAPSHOT_USER_ADS_PREFIX = 'guiaponto_snapshot_user_ads_v1:';
const SNAPSHOT_PUBLIC_DIRECTORY_KEY = 'guiaponto_snapshot_public_directory_v1';

let quotaCooldownUntilMemory = 0;

export function isFirestoreQuotaError(error: unknown): boolean {
  const code = String((error as { code?: string })?.code || '').toLowerCase();
  const msg = String(error instanceof Error ? error.message : error ?? '').toLowerCase();
  return (
    code === 'resource-exhausted' ||
    msg.includes('quota exceeded') ||
    msg.includes('quota limit exceeded') ||
    msg.includes('resource_exhausted')
  );
}

export function markFirestoreQuotaExceeded(): void {
  const until = Date.now() + FIRESTORE_QUOTA_COOLDOWN_MS;
  quotaCooldownUntilMemory = until;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(QUOTA_COOLDOWN_STORAGE_KEY, String(until));
    } catch {
      // Ignore restricted storage
    }
  }
}

export function clearFirestoreQuotaCooldown(): void {
  quotaCooldownUntilMemory = 0;
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.removeItem(QUOTA_COOLDOWN_STORAGE_KEY);
    } catch {
      // Ignore
    }
  }
}

export function isFirestoreQuotaCooldownActive(): boolean {
  const now = Date.now();
  if (quotaCooldownUntilMemory > now) return true;
  if (typeof window !== 'undefined') {
    try {
      const raw = window.sessionStorage.getItem(QUOTA_COOLDOWN_STORAGE_KEY);
      if (raw) {
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed > now) {
          quotaCooldownUntilMemory = parsed;
          return true;
        }
      }
    } catch {
      // Ignore
    }
  }
  return false;
}

function compactRecordForStorage<T>(item: T): T {
  if (!item || typeof item !== 'object') return item;
  const clone = { ...(item as Record<string, unknown>) };
  if (typeof clone.image === 'string' && clone.image.startsWith('data:image/') && clone.image.length > 12_000) {
    clone.image = '';
  }
  if (Array.isArray(clone.gallery)) {
    clone.gallery = clone.gallery.filter(
      (g) => typeof g === 'string' && !(g.startsWith('data:image/') && g.length > 12_000)
    );
  }
  return clone as T;
}

function readSnapshotCache<T>(storageKey: string): T[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function writeSnapshotCache<T>(
  storageKey: string,
  items: T[],
  maxItems = 250,
  preserveImages = false
): void {
  if (typeof window === 'undefined') return;
  const sliced = items.slice(0, maxItems);
  const toStore = preserveImages ? sliced : sliced.map((item) => compactRecordForStorage(item));
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(toStore));
  } catch {
    if (preserveImages) {
      try {
        const partial = sliced.map((item, idx) => (idx < 6 ? item : compactRecordForStorage(item)));
        window.localStorage.setItem(storageKey, JSON.stringify(partial));
        return;
      } catch {
        // Fallback to full compaction below
      }
    }
    try {
      const compacted = sliced.map((item) => compactRecordForStorage(item));
      window.localStorage.setItem(storageKey, JSON.stringify(compacted));
    } catch {
      // Non-fatal if storage quota is tight
    }
  }
}

function purgeFromSnapshotCache<T>(storageKey: string, shouldRemove: (item: T) => boolean): void {
  if (typeof window === 'undefined') return;
  try {
    const existing = readSnapshotCache<T>(storageKey);
    if (existing.length === 0) return;
    const filtered = existing.filter((item) => !shouldRemove(item));
    if (filtered.length !== existing.length) {
      window.localStorage.setItem(storageKey, JSON.stringify(filtered));
    }
  } catch {
    // Ignore storage error
  }
}

interface TimedCacheEntry<T> {
  data: T;
  fetchedAt: number;
}

let adminBusinessesCache: TimedCacheEntry<AdminBusinessFirestoreRecord[]> | null = null;
let adminBusinessesInFlight: Promise<AdminBusinessFirestoreRecord[]> | null = null;

let adminAdsCache: TimedCacheEntry<FirestoreAdRecord[]> | null = null;
let adminAdsInFlight: Promise<FirestoreAdRecord[]> | null = null;

let adminSubscriptionsCache: TimedCacheEntry<AdminSubscriptionRecord[]> | null = null;
let adminSubscriptionsInFlight: Promise<AdminSubscriptionRecord[]> | null = null;

const userBusinessesCache = new Map<string, TimedCacheEntry<Record<string, unknown>[]>>();
const userBusinessesInFlight = new Map<string, Promise<Record<string, unknown>[]>>();

const userAdsCache = new Map<string, TimedCacheEntry<FirestoreAdRecord[]>>();
const userAdsInFlight = new Map<string, Promise<FirestoreAdRecord[]>>();
const sessionDeletedAdIds = new Set<string>();

const directoryPageCache = new Map<string, TimedCacheEntry<PaginatedBusinessesResult>>();
const directoryPageInFlight = new Map<string, Promise<PaginatedBusinessesResult>>();

export function invalidateFirestoreReadCaches(scope: 'business' | 'ad' | 'all' = 'all'): void {
  if (scope === 'business' || scope === 'all') {
    adminBusinessesCache = null;
    userBusinessesCache.clear();
    directoryPageCache.clear();
  }
  if (scope === 'ad' || scope === 'all') {
    adminAdsCache = null;
    userAdsCache.clear();
  }
  if (scope === 'all') {
    adminSubscriptionsCache = null;
    serverRegistryMirrorCache = null;
  }
}

export function resetSessionCachesOnAuthChange(): void {
  sessionDeletedAdIds.clear();
  clearFirestoreQuotaCooldown();
  invalidateFirestoreReadCaches('all');
}

if (typeof window !== 'undefined') {
  window.addEventListener('guiaponto:auth-changed', () => {
    resetSessionCachesOnAuthChange();
  });
}

export interface ServerRegistryMirrorSnapshot {
  businesses: LocalBusinessRegistryEntry[];
  ads: FirestoreAdRecord[];
  landingConfigs: Record<string, PersistedBusinessLandingConfig>;
  deletedBusinessIds: string[];
  deletedAdIds: string[];
}

let serverRegistryMirrorCache: TimedCacheEntry<ServerRegistryMirrorSnapshot> | null = null;
let serverRegistryMirrorInFlight: Promise<ServerRegistryMirrorSnapshot> | null = null;

function buildEmptyServerMirror(): ServerRegistryMirrorSnapshot {
  return {
    businesses: [],
    ads: [],
    landingConfigs: {},
    deletedBusinessIds: [],
    deletedAdIds: [],
  };
}

export async function reserveExclusiveBusinessPathClient(params: {
  businessId: string;
  name: string;
  city: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  neighborhood?: string;
  bairro?: string;
  logradouro?: string;
  numero?: string;
  preferredPublicPath?: string;
}): Promise<string> {
  const candidates = buildCandidateBusinessPaths({
    businessId: params.businessId,
    name: params.name,
    city: params.city,
    category: params.category,
    subcategory: params.subcategory,
    unitLabel: params.unitLabel,
    neighborhood: params.neighborhood,
    bairro: params.bairro,
    logradouro: params.logradouro,
    numero: params.numero,
    preferredPublicPath: params.preferredPublicPath,
  });

  if (typeof window !== 'undefined') {
    try {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => null)
        : null;
      if (idToken) {
        const res = await fetch('/api/public/reserve-business-url', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(params),
        });
        if (res.ok) {
          const data = (await res.json()) as { ok?: boolean; publicPath?: string };
          const reserved = normalizePublicPath(data?.publicPath);
          if (reserved) return reserved;
        }
      }
    } catch {
      // Fallback to local collision check below
    }
  }

  const occupied = new Set(
    readLocalBusinessesRegistry()
      .filter((b) => b.id !== params.businessId && b.publicPath)
      .map((b) => normalizePublicPath(b.publicPath))
      .filter(Boolean)
  );
  return candidates.find((c) => !occupied.has(c)) || candidates[0] || '';
}

export async function syncToServerRegistryMirror(payload: {
  action: 'upsertBusiness' | 'upsertAd' | 'upsertLandingConfig' | 'deleteBusiness' | 'deleteAd';
  business?: Partial<LocalBusinessRegistryEntry> & { id: string; name?: string };
  ad?: Partial<FirestoreAdRecord> & { id: string };
  landingConfig?: PersistedBusinessLandingConfig;
  businessId?: string;
  businessName?: string;
  adId?: string;
  allowUpdateExistingUnit?: boolean;
}): Promise<{ publicPath?: string } | void> {
  serverRegistryMirrorCache = null;
  if (typeof window === 'undefined') return;
  try {
    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken().catch(() => null)
      : null;
    if (!idToken) return;
    const bodyJson = JSON.stringify(payload);
    const res = await fetch('/api/public/registry-sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: bodyJson,
      ...(bodyJson.length <= 55_000 ? { keepalive: true } : {}),
    });
    if (res.ok) {
      const json = (await res.json().catch(() => null)) as { publicPath?: string } | null;
      return json ? { publicPath: json.publicPath } : undefined;
    }
    if (res.status === 409) {
      const errJson = (await res.json().catch(() => null)) as {
        code?: string;
        existingBusinessId?: string;
        existingBusinessName?: string;
        existingSubcategory?: string;
        existingAddress?: string;
        error?: string;
      } | null;
      if (errJson?.code === 'DUPLICATE_UNIT_DETECTED') {
        const dupErr = new Error(
          `DUPLICATE_UNIT_DETECTED:${errJson.existingBusinessId || ''}:${errJson.existingBusinessName || ''}:${errJson.existingSubcategory || ''}`
        );
        (dupErr as any).existingBusinessId = errJson.existingBusinessId;
        (dupErr as any).existingBusinessName = errJson.existingBusinessName;
        (dupErr as any).existingSubcategory = errJson.existingSubcategory;
        (dupErr as any).existingAddress = errJson.existingAddress;
        throw dupErr;
      }
    }
  } catch (err: any) {
    if (err instanceof Error && err.message.includes('DUPLICATE_UNIT_DETECTED')) {
      throw err;
    }
    // Non-fatal mirror network fallback
  }
}

export async function fetchServerRegistryMirror(
  forceRefresh = false
): Promise<ServerRegistryMirrorSnapshot> {
  if (typeof window === 'undefined') return buildEmptyServerMirror();
  if (!forceRefresh) {
    if (serverRegistryMirrorCache && Date.now() - serverRegistryMirrorCache.fetchedAt < 15_000) {
      return serverRegistryMirrorCache.data;
    }
    if (serverRegistryMirrorInFlight) {
      return serverRegistryMirrorInFlight;
    }
  }

  serverRegistryMirrorInFlight = (async (): Promise<ServerRegistryMirrorSnapshot> => {
    try {
      const res = await fetch('/api/public/registry', {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return buildEmptyServerMirror();
      const raw = (await res.json()) as Partial<ServerRegistryMirrorSnapshot>;
      const data: ServerRegistryMirrorSnapshot = {
        businesses: Array.isArray(raw.businesses) ? raw.businesses : [],
        ads: Array.isArray(raw.ads) ? raw.ads : [],
        landingConfigs:
          raw.landingConfigs && typeof raw.landingConfigs === 'object' ? raw.landingConfigs : {},
        deletedBusinessIds: Array.isArray(raw.deletedBusinessIds) ? raw.deletedBusinessIds : [],
        deletedAdIds: Array.isArray(raw.deletedAdIds) ? raw.deletedAdIds : [],
      };
      serverRegistryMirrorCache = { data, fetchedAt: Date.now() };
      return data;
    } catch {
      return buildEmptyServerMirror();
    }
  })();

  try {
    return await serverRegistryMirrorInFlight;
  } finally {
    serverRegistryMirrorInFlight = null;
  }
}

function sanitizeWithMin(raw: string | undefined, minLen: number, maxLen: number, fallback: string): string {
  const cleaned = sanitizeText(raw, maxLen);
  if (cleaned.length >= minLen) return cleaned;
  return sanitizeText(fallback, maxLen);
}

function formatFallbackAddress(neighborhood: string, city: string, uf?: string): string {
  const cleanNh = String(neighborhood || '').trim();
  const cleanCity = String(city || 'Brasil').trim() || 'Brasil';
  const cleanUf = String(uf || '').trim().toUpperCase();
  const cityLabel =
    cleanUf && !cleanCity.toUpperCase().endsWith(cleanUf) ? `${cleanCity} - ${cleanUf}` : cleanCity;
  return cleanNh ? `${cleanNh}, ${cityLabel}` : cityLabel;
}

const DEFAULT_AD_FALLBACK_IMAGE =
  'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=800&q=80';

export function sanitizeImageUrlForFirestore(raw?: string): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) {
    return DEFAULT_AD_FALLBACK_IMAGE;
  }
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) {
    if (trimmed.length <= 198_000) {
      return trimmed;
    }
    return DEFAULT_AD_FALLBACK_IMAGE;
  }
  if (/^https?:\/\//i.test(trimmed) && trimmed.length <= 2000) {
    return trimmed;
  }
  return DEFAULT_AD_FALLBACK_IMAGE;
}

export function sanitizeRemovableImageForFirestore(raw?: string): string {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return '';
  if (/^data:image\/(jpeg|jpg|png|webp|gif);base64,/i.test(trimmed)) {
    return trimmed.length <= 198_000 ? trimmed : '';
  }
  if (/^https?:\/\//i.test(trimmed) && trimmed.length <= 2000) {
    return trimmed;
  }
  return '';
}

export function sanitizeGalleryForFirestore(raw?: string[]): string[] {
  if (!Array.isArray(raw)) return [];
  const valid: string[] = [];
  for (const item of raw) {
    const clean = sanitizeRemovableImageForFirestore(item);
    if (clean && !valid.includes(clean)) {
      valid.push(clean);
    }
    if (valid.length >= 6) break;
  }
  return valid;
}

function dispatchGuiapontoSyncEvent(entity: 'business' | 'ad'): void {
  invalidateFirestoreReadCaches(entity === 'business' ? 'all' : 'ad');
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(GUIAPONTO_DATA_SYNC_EVENT, { detail: { entity } }));
  }
}

export interface LocalBusinessRegistryEntry {
  id: string;
  ownerId: string;
  name: string;
  ownerName?: string;
  document?: string;
  email?: string;
  alertEmail?: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  publicPath?: string;
  description: string;
  city: string;
  neighborhood: string;
  address: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  whatsapp: string;
  phone?: string;
  website?: string;
  openingHours?: string;
  image?: string;
  gallery?: string[];
  whatsappGreetingTemplate?: string;
  plan: 'free' | 'premium' | 'enterprise';
  status: UnifiedBusinessStatus;
  featured: boolean;
  verified: boolean;
  rating: number;
  reviewsCount: number;
  createdAtIso: string;
  updatedAtIso?: string;
}

function safeWriteLocalArray<T>(storageKey: string, items: T[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(items));
    return;
  } catch {
    // QuotaExceededError fallback: preserve full images on the 6 most recent records, compact older ones
    try {
      const partiallyCompacted = items.map((item, idx) =>
        idx < 6 ? item : compactRecordForStorage(item)
      );
      window.localStorage.setItem(storageKey, JSON.stringify(partiallyCompacted));
      return;
    } catch {
      try {
        const allCompacted = items.map((item) => compactRecordForStorage(item));
        window.localStorage.setItem(storageKey, JSON.stringify(allCompacted));
      } catch {
        // Non-fatal in restricted storage environments
      }
    }
  }
}

export function readLocalBusinessesRegistry(): LocalBusinessRegistryEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_BUSINESSES_REGISTRY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalBusinessRegistryEntry[]) : [];
  } catch {
    return [];
  }
}

export function upsertLocalBusinessRegistry(
  entry: LocalBusinessRegistryEntry,
  options?: { silent?: boolean }
): void {
  invalidateVerifiedWhatsAppCache(entry.id);
  if (typeof window === 'undefined') return;
  const stampedEntry: LocalBusinessRegistryEntry = {
    ...entry,
    updatedAtIso: entry.updatedAtIso || new Date().toISOString(),
  };
  const current = readLocalBusinessesRegistry();
  const incomingIsReal = !isPlaceholderBusinessName(stampedEntry.name);
  const next = [
    stampedEntry,
    ...current.filter(
      (item) =>
        item.id !== stampedEntry.id &&
        !(
          incomingIsReal &&
          isPlaceholderBusinessName(item.name) &&
          item.ownerId === stampedEntry.ownerId
        )
    ),
  ].slice(0, 120);
  safeWriteLocalArray(LOCAL_BUSINESSES_REGISTRY_KEY, next);
  if (!options?.silent) {
    dispatchGuiapontoSyncEvent('business');
  }
}

export function removeLocalBusinessRegistry(businessId: string, silent = false): void {
  invalidateVerifiedWhatsAppCache(businessId);
  if (typeof window === 'undefined') return;
  try {
    const current = readLocalBusinessesRegistry();
    const next = current.filter((item) => item.id !== businessId);
    window.localStorage.setItem(LOCAL_BUSINESSES_REGISTRY_KEY, JSON.stringify(next));
    if (!silent) {
      dispatchGuiapontoSyncEvent('business');
    }
  } catch {
    // Ignore storage error
  }
}

function normalizeDedupText(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreAdRecordQuality(ad: FirestoreAdRecord): number {
  let score = 0;
  if (ad.source === 'firestore') score += 100;
  else if (ad.source === 'business') score += 40;
  else score += 10;
  if (!ad.id.startsWith('ad-biz-') && !ad.id.startsWith('ad-first-')) score += 30;
  if (ad.status === 'Ativo') score += 15;
  if (ad.featured) score += 10;
  if (ad.image && ad.image.trim().length > 10) score += 8;
  if (Array.isArray(ad.gallery) && ad.gallery.length > 0) score += 5;
  if (ad.description && ad.description.trim().length > 20) score += 4;
  if (ad.businessId) score += 4;
  if ((ad.clicks || 0) > 0) score += 3;
  return score;
}

function deduplicateAdRecords(records: FirestoreAdRecord[]): FirestoreAdRecord[] {
  const bySignature = new Map<string, FirestoreAdRecord>();

  for (const ad of records) {
    const normBiz = normalizeDedupText(ad.businessName);
    const normTitle = normalizeDedupText(ad.title);
    const signature =
      normBiz && normTitle ? `${normBiz}::${normTitle}` : `id::${ad.id}`;

    const existing = bySignature.get(signature);
    if (!existing) {
      bySignature.set(signature, ad);
      continue;
    }

    const existingScore = scoreAdRecordQuality(existing);
    const candidateScore = scoreAdRecordQuality(ad);

    if (
      candidateScore > existingScore ||
      (candidateScore === existingScore &&
        String(ad.createdAtIso || '').localeCompare(String(existing.createdAtIso || '')) > 0)
    ) {
      bySignature.set(signature, ad);
    }
  }

  return Array.from(bySignature.values()).sort((a, b) =>
    String(b.createdAtIso || '').localeCompare(String(a.createdAtIso || ''))
  );
}

export interface ExistingBusinessUnitMatch {
  id: string;
  name: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  address?: string;
  publicPath?: string;
  cep?: string;
  numero?: string;
  complemento?: string;
  logradouro?: string;
  bairro?: string;
  cidade?: string;
  city?: string;
  uf?: string;
  ownerId?: string;
  email?: string;
  alertEmail?: string;
  whatsapp?: string;
  website?: string;
  description?: string;
  image?: string;
  document?: string;
  openingHours?: string;
}

/**
 * In-flight lock map to prevent double-click or simultaneous duplicate submissions.
 */
export const inFlightSaveLocks = new Map<string, Promise<string | null>>();

/**
 * Checks in local registry, live Firestore, and server mirror whether this account/owner
 * already registered the same business at the exact same physical unit (matching CEP, street, number, and complement).
 * Filiais with different addresses or complements return null, preserving multi-branch access.
 */
export async function findExistingBusinessByUnit(criteria: {
  ownerId?: string;
  email?: string;
  alertEmail?: string;
  whatsapp?: string;
  businessName: string;
  address: {
    cep?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    city?: string | null;
    uf?: string | null;
    address?: string | null;
  };
  excludeBusinessId?: string;
}): Promise<ExistingBusinessUnitMatch | null> {
  const normName = String(criteria.businessName || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();

  const cleanPhone = (criteria.whatsapp || '').replace(/\D/g, '');
  const cleanEmail = (criteria.email || criteria.alertEmail || '').toLowerCase().trim();
  const safeOwnerId = criteria.ownerId ? sanitizeId(criteria.ownerId) : '';

  // 1. Check local registry first
  const localList = readLocalBusinessesRegistry();
  for (const b of localList) {
    if (criteria.excludeBusinessId && b.id === criteria.excludeBusinessId) continue;
    if (isPlaceholderBusinessName(b.name)) continue;

    const bNormName = b.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    if (bNormName !== normName) continue;

    const bEmail = (b.alertEmail || b.email || '').toLowerCase().trim();
    const bPhone = (b.whatsapp || '').replace(/\D/g, '');
    const bOwner = b.ownerId || '';

    const accountMatch =
      (safeOwnerId && bOwner && safeOwnerId === bOwner) ||
      (cleanEmail && bEmail && cleanEmail === bEmail) ||
      (cleanPhone && bPhone && cleanPhone === bPhone && cleanPhone.length >= 8);

    if (!accountMatch) continue;

    if (arePhysicalAddressesDuplicate(b, criteria.address)) {
      return {
        id: b.id,
        name: b.name,
        category: b.category,
        subcategory: b.subcategory,
        unitLabel: b.unitLabel,
        address: b.address,
        publicPath: b.publicPath,
        cep: b.cep,
        numero: b.numero,
        complemento: b.complemento,
        logradouro: b.logradouro,
        bairro: b.bairro || b.neighborhood,
        cidade: b.city,
        uf: b.uf,
        ownerId: b.ownerId,
        email: b.email,
        alertEmail: b.alertEmail,
        whatsapp: b.whatsapp,
        website: b.website,
        description: b.description,
        image: b.image,
        document: b.document,
        openingHours: b.openingHours,
      };
    }
  }

  // 2. Check live Firestore /businesses if user or email is available
  const user = getVerifiedCurrentUser();
  if (user && !isFirestoreQuotaCooldownActive()) {
    try {
      const q = query(collection(db, 'businesses'), where('ownerId', '==', user.uid), limit(25));
      const snap = await getDocs(q);
      for (const d of snap.docs) {
        if (criteria.excludeBusinessId && d.id === criteria.excludeBusinessId) continue;
        const data = d.data();
        const dName = String(data.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (dName !== normName) continue;

        if (arePhysicalAddressesDuplicate(data as any, criteria.address)) {
          return {
            id: d.id,
            name: String(data.name || ''),
            category: String(data.category || ''),
            subcategory: typeof data.subcategory === 'string' ? data.subcategory : undefined,
            unitLabel: typeof data.unitLabel === 'string' ? data.unitLabel : undefined,
            address: typeof data.address === 'string' ? data.address : undefined,
            publicPath: typeof data.publicPath === 'string' ? data.publicPath : undefined,
            cep: typeof data.cep === 'string' ? data.cep : undefined,
            numero: typeof data.numero === 'string' ? data.numero : undefined,
            complemento: typeof data.complemento === 'string' ? data.complemento : undefined,
            logradouro: typeof data.logradouro === 'string' ? data.logradouro : undefined,
            bairro: typeof data.bairro === 'string' ? data.bairro : undefined,
            cidade: typeof data.city === 'string' ? data.city : undefined,
            uf: typeof data.uf === 'string' ? data.uf : undefined,
            ownerId: typeof data.ownerId === 'string' ? data.ownerId : undefined,
            email: typeof data.email === 'string' ? data.email : undefined,
            alertEmail: typeof data.alertEmail === 'string' ? data.alertEmail : undefined,
            whatsapp: typeof data.whatsapp === 'string' ? data.whatsapp : undefined,
            website: typeof data.website === 'string' ? data.website : undefined,
            description: typeof data.description === 'string' ? data.description : undefined,
            image: typeof data.image === 'string' ? data.image : undefined,
            document: typeof data.document === 'string' ? data.document : undefined,
            openingHours: typeof data.openingHours === 'string' ? data.openingHours : undefined,
          };
        }
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
    }
  }

  // 3. Check server mirror
  try {
    const mirror = await fetchServerRegistryMirror().catch(() => null);
    if (mirror && Array.isArray(mirror.businesses)) {
      for (const b of mirror.businesses) {
        if (criteria.excludeBusinessId && b.id === criteria.excludeBusinessId) continue;
        if (isPlaceholderBusinessName(b.name)) continue;

        const bNormName = (b.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
        if (bNormName !== normName) continue;

        const bEmail = (b.alertEmail || b.email || '').toLowerCase().trim();
        const bPhone = (b.whatsapp || '').replace(/\D/g, '');
        const bOwner = b.ownerId || '';

        const accountMatch =
          (safeOwnerId && bOwner && safeOwnerId === bOwner) ||
          (cleanEmail && bEmail && cleanEmail === bEmail) ||
          (cleanPhone && bPhone && cleanPhone === bPhone && cleanPhone.length >= 8);

        if (!accountMatch) continue;

        if (arePhysicalAddressesDuplicate(b, criteria.address)) {
          return {
            id: b.id,
            name: b.name,
            category: b.category,
            subcategory: b.subcategory,
            unitLabel: b.unitLabel,
            address: b.address,
            publicPath: b.publicPath,
            cep: b.cep,
            numero: b.numero,
            complemento: b.complemento,
            logradouro: b.logradouro,
            bairro: b.bairro || b.neighborhood,
            cidade: b.city,
            uf: b.uf,
            ownerId: b.ownerId,
            email: b.email,
            alertEmail: b.alertEmail,
            whatsapp: b.whatsapp,
            website: b.website,
            description: b.description,
            image: b.image,
            document: b.document,
            openingHours: b.openingHours,
          };
        }
      }
    }
  } catch {
    // Non-fatal
  }

  return null;
}

export async function saveBusinessToFirestore(
  payload: FirestoreBusinessPayload
): Promise<string | null> {
  const user = getVerifiedCurrentUser();
  const ownerId = user ? sanitizeId(user.uid) : 'local-merchant';
  const safeName = sanitizeWithMin(payload.name, 2, 140, 'Negócio Local');
  const incomingIsPlaceholder = isPlaceholderBusinessName(safeName);

  // In-flight mutex lock: prevents double-click or simultaneous writes from creating 2 IDs for the same unit
  const addressKey = buildPhysicalAddressKey(payload);
  const inFlightLockKey = `${ownerId}_${safeName.toLowerCase()}_${addressKey}`;
  const existingInFlight = inFlightSaveLocks.get(inFlightLockKey);
  if (existingInFlight) {
    return existingInFlight;
  }

  const runSave = async (): Promise<string | null> => {
    let businessId = payload.id ? sanitizeId(payload.id) : '';
    let existingFirestoreDocExists = false;
    let existingDocData: Record<string, unknown> | null = null;

    // Rule: "uma unidade = um cadastro".
    // Check if this account already registered the same business at this exact physical unit (including complement)
    const duplicateUnitMatch = await findExistingBusinessByUnit({
      ownerId,
      email: payload.email || payload.alertEmail || user?.email || undefined,
      alertEmail: payload.alertEmail,
      whatsapp: payload.whatsapp,
      businessName: safeName,
      address: payload,
      excludeBusinessId: businessId || undefined,
    });

    if (duplicateUnitMatch) {
      if (!businessId) {
        if (payload.allowUpdateExistingUnit) {
          businessId = duplicateUnitMatch.id;
          existingFirestoreDocExists = true;
        } else {
          const dupErr = new Error(
            `DUPLICATE_UNIT_DETECTED:${duplicateUnitMatch.id}:${duplicateUnitMatch.name}:${duplicateUnitMatch.subcategory || duplicateUnitMatch.category}`
          );
          (dupErr as any).existingBusinessId = duplicateUnitMatch.id;
          (dupErr as any).existingBusinessName = duplicateUnitMatch.name;
          (dupErr as any).existingSubcategory = duplicateUnitMatch.subcategory || duplicateUnitMatch.category;
          (dupErr as any).existingAddress = duplicateUnitMatch.address;
          throw dupErr;
        }
      } else if (businessId === duplicateUnitMatch.id) {
        existingFirestoreDocExists = true;
      }
    }

    if (user && !isFirestoreQuotaCooldownActive()) {
      try {
        const existingSnap = await getDocs(
          query(collection(db, 'businesses'), where('ownerId', '==', ownerId), limit(25))
        );
        if (businessId) {
          const byId = existingSnap.docs.find((d) => d.id === businessId);
          if (byId) {
            existingFirestoreDocExists = true;
            existingDocData = byId.data();
          }
        } else if (!existingSnap.empty) {
          const placeholderMatch = !incomingIsPlaceholder
            ? existingSnap.docs.find((d) => isPlaceholderBusinessName(String(d.data()?.name || '')))
            : undefined;
          const primaryExisting = existingSnap.docs[0];

          if (placeholderMatch) {
            businessId = placeholderMatch.id;
            existingFirestoreDocExists = true;
            existingDocData = placeholderMatch.data();
          } else if (incomingIsPlaceholder && primaryExisting) {
            businessId = primaryExisting.id;
            existingFirestoreDocExists = true;
            existingDocData = primaryExisting.data();
          } else if (payload.enforcePlan === 'gratuito') {
            throw new Error(
              'FREE_PLAN_BUSINESS_LIMIT: O plano Grátis permite apenas 1 ficha de negócio cadastrada. Edite sua ficha existente ou faça upgrade para o Plano Pro.'
            );
          }
        }
      } catch (err) {
        if (err instanceof Error && (err.message.includes('FREE_PLAN_BUSINESS_LIMIT') || err.message.includes('DUPLICATE_UNIT_DETECTED'))) {
          throw err;
        }
        if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
      }
    }

    if (!businessId) {
      const ownerLocalList = readLocalBusinessesRegistry().filter((b) => b.ownerId === ownerId);
      const placeholderLocal = !incomingIsPlaceholder
        ? ownerLocalList.find((b) => isPlaceholderBusinessName(b.name))
        : ownerLocalList[0];

      if (placeholderLocal) {
        businessId = placeholderLocal.id;
      } else if (user && payload.enforcePlan === 'gratuito' && ownerLocalList.length >= 1) {
        throw new Error(
          'FREE_PLAN_BUSINESS_LIMIT: O plano Grátis permite apenas 1 ficha de negócio cadastrada. Edite sua ficha existente ou faça upgrade para o Plano Pro.'
        );
      } else {
        businessId = sanitizeId(`biz-${ownerId.slice(0, 8)}-${Date.now()}`);
      }
    }

  const effectiveFinalName =
    incomingIsPlaceholder && existingDocData && typeof existingDocData.name === 'string' && !isPlaceholderBusinessName(existingDocData.name)
      ? existingDocData.name
      : safeName;

  const safeCategory = sanitizeWithMin(
    normalizeCategoryName(payload.category, 'Serviços Profissionais & B2B'),
    2,
    120,
    'Serviços Profissionais & B2B'
  );
  const sanitizedSubcategory = sanitizeSubcategoryForCategory(
    safeCategory,
    payload.subcategory,
    getCatalogForSanitization()
  );
  const safeUnitLabel = payload.unitLabel ? sanitizeText(payload.unitLabel, 100) : undefined;
  const safeDescription = sanitizeWithMin(
    payload.description,
    5,
    2000,
    'Empresa cadastrada no Guiaponto.'
  );
  const safeCity = sanitizeWithMin(payload.city, 2, 100, 'Brasil');
  const safeNeighborhood = sanitizeText(payload.bairro ?? payload.neighborhood, 100);
  const safeCep = payload.cep ? sanitizeText(payload.cep, 12) : undefined;
  const safeUf = payload.uf ? sanitizeText(payload.uf, 4).toUpperCase() : undefined;
  const safeLogradouro = payload.logradouro ? sanitizeText(payload.logradouro, 160) : undefined;
  const safeNumero = payload.numero ? sanitizeText(payload.numero, 24) : undefined;
  const safeComplemento = payload.complemento ? sanitizeText(payload.complemento, 80) : undefined;
  const safeBairro = payload.bairro !== undefined ? sanitizeText(payload.bairro, 100) : safeNeighborhood || undefined;
  const safeAddress = sanitizeWithMin(
    payload.address,
    3,
    240,
    formatFallbackAddress(safeNeighborhood, safeCity, safeUf)
  );
  const preferredWhatsapp = pickPreferredWhatsApp(payload.whatsapp, payload.phone);
  const safeWhatsapp = sanitizeWithMin(preferredWhatsapp, 8, 32, '(11) 99999-0000');
  const safeWebsite =
    payload.website !== undefined ? normalizeOptionalWebsiteUrl(payload.website) : undefined;
  const safeAlertEmail =
    payload.alertEmail !== undefined
      ? sanitizeText(payload.alertEmail, 180).toLowerCase()
      : payload.email
      ? sanitizeText(payload.email, 180).toLowerCase()
      : undefined;
  const safeImage =
    payload.image === ''
      ? ''
      : payload.image
      ? sanitizeRemovableImageForFirestore(payload.image)
      : undefined;
  const safeGallery =
    payload.gallery !== undefined ? sanitizeGalleryForFirestore(payload.gallery) : undefined;

  const existingLocalEntry = readLocalBusinessesRegistry().find((b) => b.id === businessId);
  const callerIsAdmin = Boolean(user && isAdminEmail(user.email));
  const preservedVerified = Boolean(existingDocData?.verified ?? existingLocalEntry?.verified ?? false);
  const existingRawStatus =
    typeof existingDocData?.status === 'string'
      ? (existingDocData.status as UnifiedBusinessStatus)
      : existingLocalEntry?.status;

  let resolvedStatus: UnifiedBusinessStatus;
  if (existingFirestoreDocExists || existingLocalEntry) {
    const requestedStatus = payload.status;
    if (requestedStatus) {
      if (callerIsAdmin) {
        resolvedStatus = requestedStatus;
      } else if (existingRawStatus === 'suspended') {
        resolvedStatus = 'suspended';
      } else if (requestedStatus === 'active') {
        resolvedStatus = preservedVerified ? 'active' : 'pending_review';
      } else if (requestedStatus === 'draft' && (existingRawStatus === 'draft' || existingRawStatus === 'pending_review' || !existingRawStatus)) {
        resolvedStatus = 'draft';
      } else if (requestedStatus === 'pending_review' && (existingRawStatus === 'draft' || existingRawStatus === 'pending_review' || !existingRawStatus)) {
        resolvedStatus = 'pending_review';
      } else if (requestedStatus === 'paused') {
        resolvedStatus = 'paused';
      } else {
        resolvedStatus = existingRawStatus || 'pending_review';
      }
    } else {
      resolvedStatus = existingRawStatus || 'pending_review';
    }
  } else {
    if (payload.status === 'draft') {
      resolvedStatus = 'draft';
    } else if (payload.status === 'active' && callerIsAdmin) {
      resolvedStatus = 'active';
    } else {
      resolvedStatus = 'pending_review';
    }
  }

  // Reserve an exclusive publicPath /{cidade}/{palavra-chave}/{unidade} atomically before saving
  const reservedPublicPath = await reserveExclusiveBusinessPathClient({
    businessId,
    name: effectiveFinalName,
    city: safeCity,
    category: safeCategory,
    subcategory: sanitizedSubcategory,
    unitLabel: safeUnitLabel ?? existingLocalEntry?.unitLabel,
    neighborhood: safeNeighborhood,
    bairro: safeBairro,
    logradouro: safeLogradouro,
    numero: safeNumero,
    preferredPublicPath:
      payload.publicPath ||
      (typeof existingDocData?.publicPath === 'string' ? existingDocData.publicPath : undefined) ||
      existingLocalEntry?.publicPath,
  });

  const localBizEntry: LocalBusinessRegistryEntry = {
    id: businessId,
    ownerId,
    name: effectiveFinalName,
    ownerName: existingLocalEntry?.ownerName || user?.displayName || 'Empreendedor',
    document: payload.document ? sanitizeText(payload.document, 32) : existingLocalEntry?.document || '',
    email: payload.email || user?.email || existingLocalEntry?.email || '',
    ...(safeAlertEmail !== undefined
      ? { alertEmail: safeAlertEmail }
      : existingLocalEntry?.alertEmail
      ? { alertEmail: existingLocalEntry.alertEmail }
      : {}),
    category: safeCategory,
    subcategory: sanitizedSubcategory ? sanitizeText(sanitizedSubcategory, 120) : undefined,
    ...(safeUnitLabel !== undefined
      ? { unitLabel: safeUnitLabel || undefined }
      : existingLocalEntry?.unitLabel
      ? { unitLabel: existingLocalEntry.unitLabel }
      : {}),
    ...(reservedPublicPath ? { publicPath: reservedPublicPath } : {}),
    description: safeDescription,
    city: safeCity,
    neighborhood: safeNeighborhood,
    address: safeAddress,
    ...(safeCep ? { cep: safeCep } : existingLocalEntry?.cep ? { cep: existingLocalEntry.cep } : {}),
    ...(safeUf ? { uf: safeUf } : existingLocalEntry?.uf ? { uf: existingLocalEntry.uf } : {}),
    ...(safeLogradouro ? { logradouro: safeLogradouro } : existingLocalEntry?.logradouro ? { logradouro: existingLocalEntry.logradouro } : {}),
    ...(safeNumero ? { numero: safeNumero } : existingLocalEntry?.numero ? { numero: existingLocalEntry.numero } : {}),
    ...(safeComplemento ? { complemento: safeComplemento } : existingLocalEntry?.complemento ? { complemento: existingLocalEntry.complemento } : {}),
    ...(safeBairro !== undefined ? { bairro: safeBairro } : existingLocalEntry?.bairro ? { bairro: existingLocalEntry.bairro } : {}),
    whatsapp: safeWhatsapp,
    phone: payload.phone ? sanitizeText(payload.phone, 32) : existingLocalEntry?.phone,
    ...(safeWebsite !== undefined
      ? { website: safeWebsite || undefined }
      : existingLocalEntry?.website
      ? { website: existingLocalEntry.website }
      : {}),
    openingHours: payload.openingHours ? sanitizeText(payload.openingHours, 140) : existingLocalEntry?.openingHours,
    ...(safeImage !== undefined
      ? { image: safeImage }
      : existingLocalEntry?.image
      ? { image: existingLocalEntry.image }
      : {}),
    ...(safeGallery !== undefined
      ? { gallery: safeGallery }
      : existingLocalEntry?.gallery
      ? { gallery: existingLocalEntry.gallery }
      : {}),
    plan: (existingDocData?.plan as LocalBusinessRegistryEntry['plan']) || existingLocalEntry?.plan || 'free',
    status: resolvedStatus,
    featured: Boolean(existingDocData?.featured ?? existingLocalEntry?.featured ?? false),
    verified: preservedVerified,
    rating: Number(existingDocData?.rating ?? existingLocalEntry?.rating ?? 0),
    reviewsCount: Number(existingDocData?.reviewsCount ?? existingLocalEntry?.reviewsCount ?? 0),
    createdAtIso: existingLocalEntry?.createdAtIso || new Date().toISOString(),
    updatedAtIso: new Date().toISOString(),
  };

  // Persist locally silently first, then mirror + Firestore, then notify listeners once complete
  upsertLocalBusinessRegistry(localBizEntry, { silent: true });

  const mirrorRes = await syncToServerRegistryMirror({
    action: 'upsertBusiness',
    business: localBizEntry,
    allowUpdateExistingUnit: Boolean(payload.allowUpdateExistingUnit || payload.id),
  });
  const finalPublicPath =
    normalizePublicPath(mirrorRes?.publicPath) || reservedPublicPath;
  if (finalPublicPath && finalPublicPath !== localBizEntry.publicPath) {
    localBizEntry.publicPath = finalPublicPath;
    upsertLocalBusinessRegistry(localBizEntry, { silent: true });
  }

  if (!user || isFirestoreQuotaCooldownActive()) {
    dispatchGuiapontoSyncEvent('business');
    return businessId;
  }

  const path = `businesses/${businessId}`;

  const docData: Record<string, unknown> = {
    ownerId,
    name: effectiveFinalName,
    category: safeCategory,
    description: safeDescription,
    city: safeCity,
    neighborhood: safeNeighborhood,
    address: safeAddress,
    whatsapp: safeWhatsapp,
    plan: 'free',
    status: resolvedStatus === 'draft' || resolvedStatus === 'pending_review' ? resolvedStatus : 'pending_review',
    featured: false,
    verified: false,
    rating: 0,
    reviewsCount: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (finalPublicPath) {
    docData.publicPath = finalPublicPath;
  }
  if (safeUnitLabel) {
    docData.unitLabel = safeUnitLabel;
  }
  if (sanitizedSubcategory) {
    docData.subcategory = sanitizeText(sanitizedSubcategory, 120);
  }
  if (safeCep) docData.cep = safeCep;
  if (safeUf) docData.uf = safeUf;
  if (safeLogradouro) docData.logradouro = safeLogradouro;
  if (safeNumero) docData.numero = safeNumero;
  if (safeComplemento) docData.complemento = safeComplemento;
  if (safeBairro) docData.bairro = safeBairro;
  if (safeAlertEmail) docData.alertEmail = safeAlertEmail;
  if (payload.phone) {
    docData.phone = sanitizeText(payload.phone, 32);
  }
  if (safeWebsite) {
    docData.website = safeWebsite;
  }
  if (payload.openingHours) {
    docData.openingHours = sanitizeText(payload.openingHours, 140);
  }
  if (payload.priceLevel) {
    docData.priceLevel = payload.priceLevel;
  }
  if (safeImage) {
    docData.image = safeImage;
  }
  if (safeGallery && safeGallery.length > 0) {
    docData.gallery = safeGallery;
  }
  if (Array.isArray(payload.tags) && payload.tags.length > 0) {
    docData.tags = payload.tags
      .slice(0, 10)
      .map((t) => sanitizeText(t, 40))
      .filter(Boolean);
  }

    const bizRef = doc(db, 'businesses', businessId);
    if (!existingFirestoreDocExists) {
      try {
        const snapCheck = await getDoc(bizRef);
        existingFirestoreDocExists = snapCheck.exists();
        if (snapCheck.exists()) existingDocData = snapCheck.data();
      } catch {
        existingFirestoreDocExists = false;
      }
    }

    const existingOwnerId = String(existingDocData?.ownerId || '');
    const canUpdateExistingBiz =
      existingFirestoreDocExists &&
      (callerIsAdmin ||
        ((!existingOwnerId || existingOwnerId === ownerId) &&
          existingDocData?.status !== 'suspended'));

    if (existingFirestoreDocExists && !canUpdateExistingBiz) {
      dispatchGuiapontoSyncEvent('business');
      return businessId;
    }

    if (existingFirestoreDocExists) {
      const updateFields: Record<string, unknown> = {
        name: effectiveFinalName,
        category: safeCategory,
        description: safeDescription,
        city: safeCity,
        neighborhood: safeNeighborhood,
        address: safeAddress,
        whatsapp: safeWhatsapp,
        status: resolvedStatus,
        updatedAt: serverTimestamp(),
      };
      if (finalPublicPath) updateFields.publicPath = finalPublicPath;
      if (safeUnitLabel !== undefined) updateFields.unitLabel = safeUnitLabel;
      if (payload.subcategory !== undefined) {
        updateFields.subcategory = sanitizedSubcategory
          ? sanitizeText(sanitizedSubcategory, 120)
          : '';
      } else if (existingDocData && typeof existingDocData.subcategory === 'string' && existingDocData.subcategory.trim()) {
        const keptExisting = sanitizeSubcategoryForCategory(
          safeCategory,
          existingDocData.subcategory,
          getCatalogForSanitization()
        );
        updateFields.subcategory = keptExisting ? sanitizeText(keptExisting, 120) : '';
      }
      if (safeCep !== undefined) updateFields.cep = safeCep;
      if (safeUf !== undefined) updateFields.uf = safeUf;
      if (safeLogradouro !== undefined) updateFields.logradouro = safeLogradouro;
      if (safeNumero !== undefined) updateFields.numero = safeNumero;
      if (safeComplemento !== undefined) updateFields.complemento = safeComplemento;
      if (safeBairro !== undefined) updateFields.bairro = safeBairro;
      if (safeAlertEmail !== undefined) updateFields.alertEmail = safeAlertEmail;
      if (payload.phone) updateFields.phone = sanitizeText(payload.phone, 32);
      if (safeWebsite !== undefined) updateFields.website = safeWebsite;
      if (payload.openingHours) updateFields.openingHours = sanitizeText(payload.openingHours, 140);
      if (payload.priceLevel) updateFields.priceLevel = payload.priceLevel;
      if (safeImage !== undefined) updateFields.image = safeImage;
      if (safeGallery !== undefined) updateFields.gallery = safeGallery;
      if (Array.isArray(payload.tags) && payload.tags.length > 0) {
        updateFields.tags = payload.tags
          .slice(0, 10)
          .map((t) => sanitizeText(t, 40))
          .filter(Boolean);
      }
      await updateDoc(bizRef, updateFields);
    } else {
      await setDoc(bizRef, docData);
    }

    // Sync merchant role and private PII in /users/{uid}/private/info
    const publicRef = doc(db, 'users', ownerId, 'public', 'profile');
    try {
      const existingPub = await getDoc(publicRef);
      if (existingPub.exists()) {
        await updateDoc(publicRef, {
          role: 'merchant',
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(publicRef, {
          uid: ownerId,
          displayName: sanitizeWithMin(user.displayName || 'Empreendedor', 1, 120, 'Empreendedor'),
          ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
          role: 'merchant',
          city: safeCity,
          xp: 0,
          level: 1,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: business document is already saved in /businesses
    }

    const privateRef = doc(db, 'users', ownerId, 'private', 'info');
    try {
      const existingPriv = await getDoc(privateRef);
      if (existingPriv.exists()) {
        await updateDoc(privateRef, {
          ...(payload.email ? { email: sanitizeText(payload.email, 180) } : {}),
          ...(payload.whatsapp ? { phone: sanitizeText(payload.whatsapp, 32) } : {}),
          ...(payload.document ? { document: sanitizeText(payload.document, 32) } : {}),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(privateRef, {
          uid: ownerId,
          email: sanitizeText(payload.email || user.email || '', 180),
          ...(payload.whatsapp ? { phone: sanitizeText(payload.whatsapp, 32) } : {}),
          ...(payload.document ? { document: sanitizeText(payload.document, 32) } : {}),
          notifyOnWhatsAppForm: true,
          notifyOnLandingPageForm: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-fatal: business document is already saved in /businesses
    }

    dispatchGuiapontoSyncEvent('business');
    return businessId;
  };

  const savePromise = (async () => {
    try {
      return await runSave();
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message.includes('DUPLICATE_UNIT_DETECTED') ||
          error.message.includes('FREE_PLAN_BUSINESS_LIMIT'))
      ) {
        throw error;
      }
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
        dispatchGuiapontoSyncEvent('business');
        return payload.id || null;
      }
      handleFirestoreError(error, OperationType.WRITE, 'businesses');
      return null;
    } finally {
      inFlightSaveLocks.delete(inFlightLockKey);
    }
  })();

  inFlightSaveLocks.set(inFlightLockKey, savePromise);
  return savePromise;
}

export async function getUserBusinessesWithStatus(
  forceRefresh = false
): Promise<{ items: Record<string, unknown>[]; unavailable: boolean }> {
  const user = getVerifiedCurrentUser();
  if (!user) return { items: [], unavailable: false };
  const path = 'businesses';
  const safeUid = sanitizeId(user.uid);
  const safeEmail = String(user.email || '').trim().toLowerCase();
  const snapshotKey = `${SNAPSHOT_USER_BUSINESSES_PREFIX}${safeUid}`;

  const belongsToCaller = (record: Record<string, unknown>): boolean => {
    const recOwnerId = typeof record.ownerId === 'string' ? record.ownerId.trim() : '';
    if (recOwnerId === safeUid) return true;
    if (recOwnerId === 'local-merchant' && safeEmail) {
      const recEmail = String(record.email || record.alertEmail || '').trim().toLowerCase();
      return Boolean(recEmail && recEmail === safeEmail);
    }
    return false;
  };

  const localFallback = (serverMirror?: ServerRegistryMirrorSnapshot): Record<string, unknown>[] => {
    const deletedSet = new Set(serverMirror?.deletedBusinessIds || []);
    const snapItems = readSnapshotCache<Record<string, unknown>>(snapshotKey);
    const merged = new Map<string, Record<string, unknown>>();
    for (const item of snapItems) {
      if (typeof item.id === 'string' && item.id && !deletedSet.has(item.id) && belongsToCaller(item)) {
        merged.set(item.id, item);
      }
    }
    for (const srvBiz of serverMirror?.businesses || []) {
      if (
        srvBiz?.id &&
        !deletedSet.has(srvBiz.id) &&
        belongsToCaller(srvBiz as unknown as Record<string, unknown>)
      ) {
        if (!merged.has(srvBiz.id)) merged.set(srvBiz.id, { ...srvBiz });
      }
    }
    for (const b of readLocalBusinessesRegistry()) {
      if (
        !deletedSet.has(b.id) &&
        belongsToCaller(b as unknown as Record<string, unknown>)
      ) {
        if (!merged.has(b.id)) merged.set(b.id, { ...b });
      }
    }
    return Array.from(merged.values());
  };

  let firestoreFailed = false;
  let serverMirrorFailed = false;

  const serverMirrorPromise = fetchServerRegistryMirror(forceRefresh).catch(() => {
    serverMirrorFailed = true;
    return buildEmptyServerMirror();
  });
  const merged = new Map<string, Record<string, unknown>>();
  let fetchedLiveFromFirestore = false;

  if (forceRefresh || !isFirestoreQuotaCooldownActive()) {
    try {
      const q = query(
        collection(db, path),
        where('ownerId', '==', safeUid),
        limit(20)
      );
      const snap = await getDocs(q);
      fetchedLiveFromFirestore = true;
      for (const d of snap.docs) {
        merged.set(d.id, { id: d.id, ...d.data() });
      }
    } catch (error: any) {
      firestoreFailed = true;
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      if (error?.code === 'permission-denied') {
        handleFirestoreError(error, OperationType.LIST, path);
      }
      console.warn('[getUserBusinessesWithStatus] Fallback para cache local:', error);
    }
  } else {
    firestoreFailed = true;
  }

  const serverMirror = await serverMirrorPromise;
  const deletedSet = new Set(serverMirror.deletedBusinessIds);

  if (!fetchedLiveFromFirestore) {
    for (const item of readSnapshotCache<Record<string, unknown>>(snapshotKey)) {
      const id = typeof item.id === 'string' ? item.id : '';
      if (id && !deletedSet.has(id) && !merged.has(id) && belongsToCaller(item)) {
        merged.set(id, item);
      }
    }
  }

  for (const srvBiz of serverMirror.businesses) {
    if (
      srvBiz?.id &&
      !deletedSet.has(srvBiz.id) &&
      belongsToCaller(srvBiz as unknown as Record<string, unknown>) &&
      !merged.has(srvBiz.id)
    ) {
      merged.set(srvBiz.id, { ...srvBiz });
    }
  }

  for (const b of readLocalBusinessesRegistry()) {
    if (
      b?.id &&
      !deletedSet.has(b.id) &&
      belongsToCaller(b as unknown as Record<string, unknown>) &&
      !merged.has(b.id)
    ) {
      merged.set(b.id, { ...b });
    }
  }

  const docs = Array.from(merged.values()).filter((d) => {
    const id = typeof d.id === 'string' ? d.id : '';
    return !id || !deletedSet.has(id);
  });

  if (fetchedLiveFromFirestore || docs.length > 0) {
    userBusinessesCache.set(safeUid, { data: docs, fetchedAt: Date.now() });
    writeSnapshotCache(snapshotKey, docs, 40, true);
  }

  const finalDocs = docs.length > 0 ? docs : localFallback(serverMirror);
  const unavailable = firestoreFailed && serverMirrorFailed && finalDocs.length === 0;
  return { items: finalDocs, unavailable };
}

export async function getUserBusinessesFromFirestore(
  forceRefresh = false
): Promise<Record<string, unknown>[]> {
  const user = getVerifiedCurrentUser();
  if (!user) return [];
  const path = 'businesses';
  const safeUid = sanitizeId(user.uid);
  const safeEmail = String(user.email || '').trim().toLowerCase();
  const snapshotKey = `${SNAPSHOT_USER_BUSINESSES_PREFIX}${safeUid}`;

  const belongsToCaller = (record: Record<string, unknown>): boolean => {
    const recOwnerId = typeof record.ownerId === 'string' ? record.ownerId.trim() : '';
    if (recOwnerId === safeUid) return true;
    if (recOwnerId === 'local-merchant' && safeEmail) {
      const recEmail = String(record.email || record.alertEmail || '').trim().toLowerCase();
      return Boolean(recEmail && recEmail === safeEmail);
    }
    return false;
  };

  const localFallback = (serverMirror?: ServerRegistryMirrorSnapshot): Record<string, unknown>[] => {
    const deletedSet = new Set(serverMirror?.deletedBusinessIds || []);
    const snapItems = readSnapshotCache<Record<string, unknown>>(snapshotKey);
    const merged = new Map<string, Record<string, unknown>>();
    for (const item of snapItems) {
      if (typeof item.id === 'string' && item.id && !deletedSet.has(item.id) && belongsToCaller(item)) {
        merged.set(item.id, item);
      }
    }
    for (const srvBiz of serverMirror?.businesses || []) {
      if (
        srvBiz?.id &&
        !deletedSet.has(srvBiz.id) &&
        belongsToCaller(srvBiz as unknown as Record<string, unknown>)
      ) {
        if (!merged.has(srvBiz.id)) merged.set(srvBiz.id, { ...srvBiz });
      }
    }
    for (const b of readLocalBusinessesRegistry()) {
      if (!deletedSet.has(b.id) && belongsToCaller(b as unknown as Record<string, unknown>)) {
        if (!merged.has(b.id)) merged.set(b.id, { ...b });
      }
    }
    return Array.from(merged.values());
  };

  if (!forceRefresh) {
    const cached = userBusinessesCache.get(safeUid);
    if (cached && Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS) {
      return cached.data;
    }
    const existingPromise = userBusinessesInFlight.get(safeUid);
    if (existingPromise) {
      return existingPromise;
    }
  } else {
    clearFirestoreQuotaCooldown();
  }

  const run = (async (): Promise<Record<string, unknown>[]> => {
    const serverMirrorPromise = fetchServerRegistryMirror(forceRefresh).catch(() =>
      buildEmptyServerMirror()
    );
    const merged = new Map<string, Record<string, unknown>>();
    let fetchedLiveFromFirestore = false;

    if (forceRefresh || !isFirestoreQuotaCooldownActive()) {
      try {
        // Query WITHOUT orderBy so documents missing createdAt are never skipped
        const q = query(
          collection(db, path),
          where('ownerId', '==', safeUid),
          limit(20)
        );
        const snap = await getDocs(q);
        fetchedLiveFromFirestore = true;
        for (const d of snap.docs) {
          merged.set(d.id, { id: d.id, ...d.data() });
        }
      } catch (error: any) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, OperationType.LIST, path);
        }
        console.warn('[getUserBusinessesFromFirestore] Fallback para cache local:', error);
      }
    }

    const serverMirror = await serverMirrorPromise;
    const deletedSet = new Set(serverMirror.deletedBusinessIds);

    if (!fetchedLiveFromFirestore) {
      for (const item of readSnapshotCache<Record<string, unknown>>(snapshotKey)) {
        const id = typeof item.id === 'string' ? item.id : '';
        if (id && !deletedSet.has(id) && !merged.has(id) && belongsToCaller(item)) {
          merged.set(id, item);
        }
      }
    }

    for (const srvBiz of serverMirror.businesses) {
      if (
        srvBiz?.id &&
        !deletedSet.has(srvBiz.id) &&
        belongsToCaller(srvBiz as unknown as Record<string, unknown>) &&
        !merged.has(srvBiz.id)
      ) {
        merged.set(srvBiz.id, { ...srvBiz });
      }
    }

    for (const b of readLocalBusinessesRegistry()) {
      if (
        b?.id &&
        !deletedSet.has(b.id) &&
        belongsToCaller(b as unknown as Record<string, unknown>) &&
        !merged.has(b.id)
      ) {
        merged.set(b.id, { ...b });
      }
    }

    const docs = Array.from(merged.values()).filter((d) => {
      const id = typeof d.id === 'string' ? d.id : '';
      return !id || !deletedSet.has(id);
    });

    // Auto-enrich existing business records with image/gallery from matching ads if business image is missing
    const allAdsMap = new Map<string, any>();
    for (const ad of serverMirror.ads || []) {
      if (ad?.id) allAdsMap.set(ad.id, ad);
      if (ad?.businessId) allAdsMap.set(ad.businessId, ad);
    }
    for (const ad of readLocalAdsRegistry() || []) {
      if (ad?.id && !allAdsMap.has(ad.id)) allAdsMap.set(ad.id, ad);
      if (ad?.businessId && !allAdsMap.has(ad.businessId)) allAdsMap.set(ad.businessId, ad);
    }
    for (const d of docs) {
      const bizId = String(d.id || '');
      const bizName = String(d.name || '').trim().toLowerCase();
      let matchedAd: any = allAdsMap.get(bizId);
      if (!matchedAd) {
        for (const ad of allAdsMap.values()) {
          if (String(ad.businessId || '') === bizId || (ad.title && String(ad.title).trim().toLowerCase() === bizName)) {
            matchedAd = ad;
            break;
          }
        }
      }
      if (matchedAd) {
        if (!String(d.image || '').trim() && String(matchedAd.image || '').trim()) {
          d.image = String(matchedAd.image).trim();
        }
        if ((!Array.isArray(d.gallery) || d.gallery.length === 0) && Array.isArray(matchedAd.gallery) && matchedAd.gallery.length > 0) {
          d.gallery = matchedAd.gallery;
        }
      }
    }

    if (fetchedLiveFromFirestore || docs.length > 0) {
      userBusinessesCache.set(safeUid, { data: docs, fetchedAt: Date.now() });
      writeSnapshotCache(snapshotKey, docs, 40, true);
    }
    return docs.length > 0 ? docs : localFallback(serverMirror);
  })();

  userBusinessesInFlight.set(safeUid, run);
  try {
    return await run;
  } finally {
    userBusinessesInFlight.delete(safeUid);
  }
}

export const DIRECTORY_FIRESTORE_PAGE_SIZE = 9;
export const DIRECTORY_FIRESTORE_MAX_PAGE_SIZE = 24;

export interface BusinessDirectoryQueryParams {
  category?: string;
  subcategory?: string;
  neighborhood?: string;
  priceLevel?: string;
  onlyVerified?: boolean;
  sortBy?: 'relevance' | 'rating' | 'reviews' | 'distance';
  pageSize?: number;
  cursor?: QueryDocumentSnapshot<DocumentData> | null;
}

export interface PaginatedBusinessesResult {
  items: DirectoryBusiness[];
  lastDoc: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
  docsReadCount: number;
  pageSizeApplied: number;
  queryPlanLabel: string;
  usedFallbackIndex: boolean;
}

const DEFAULT_DIRECTORY_IMAGE =
  'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=800&q=80';

function mapBusinessDataToDirectoryBusiness(
  docId: string,
  data: Record<string, unknown>
): DirectoryBusiness {
  const cityRaw = String(data.city || 'Brasil').trim();
  const cityClean = cityRaw.replace(/\s*[-/,]\s*[A-Z]{2}$/i, '').trim() || 'Brasil';
  const neighborhood = String(data.neighborhood ?? data.bairro ?? '').trim();
  const explicitState = typeof data.uf === 'string' && data.uf.trim()
    ? data.uf.trim().toUpperCase()
    : typeof data.state === 'string'
    ? data.state.trim().toUpperCase()
    : '';
  const ufMatch = String(data.address || cityRaw).match(/[-/,\s]([A-Z]{2})\b\s*$/);
  const stateUf =
    explicitState.length === 2
      ? explicitState
      : ufMatch
      ? ufMatch[1]
      : undefined;
  const rawPrice = String(data.priceLevel || '$$');
  const priceLevel: DirectoryBusiness['priceLevel'] =
    rawPrice === '$' || rawPrice === '$$' || rawPrice === '$$$' || rawPrice === '$$$$'
      ? rawPrice
      : '$$';

  const whatsappOriginal = String(data.whatsapp || '').trim();
  const whatsappDigits = whatsappOriginal.replace(/\D/g, '');
  const whatsappNormalized =
    whatsappDigits.length >= 10 && whatsappDigits.length <= 11
      ? `55${whatsappDigits}`
      : whatsappDigits;

  const openingHoursStr =
    typeof data.openingHours === 'string' && data.openingHours.trim()
      ? data.openingHours.trim()
      : undefined;

  const latVal = typeof data.lat === 'number' ? data.lat : typeof data.latitude === 'number' ? data.latitude : undefined;
  const lngVal = typeof data.lng === 'number' ? data.lng : typeof data.longitude === 'number' ? data.longitude : undefined;

  const resolvedCategory = normalizeCategoryName(
    String(data.category || ''),
    'Serviços Profissionais & B2B'
  );
  const sanitizedSub = sanitizeSubcategoryForCategory(
    resolvedCategory,
    typeof data.subcategory === 'string' ? data.subcategory : undefined,
    getCatalogForSanitization()
  );

  const locationDisplay = stateUf
    ? neighborhood
      ? `${cityClean}, ${stateUf} - ${neighborhood}`
      : `${cityClean}, ${stateUf}`
    : neighborhood
    ? `${cityClean} - ${neighborhood}`
    : cityClean;

  return {
    id: docId,
    name: String(data.name || 'Empresa Local'),
    category: resolvedCategory,
    subcategory: sanitizedSub || resolvedCategory,
    ...(typeof data.unitLabel === 'string' && data.unitLabel.trim()
      ? { unitLabel: data.unitLabel.trim() }
      : {}),
    ...(typeof data.publicPath === 'string' && normalizePublicPath(data.publicPath)
      ? { publicPath: normalizePublicPath(data.publicPath) }
      : {}),
    rating: typeof data.rating === 'number' && data.rating > 0 ? data.rating : 0,
    reviewsCount: typeof data.reviewsCount === 'number' && data.reviewsCount > 0 ? data.reviewsCount : 0,
    location: locationDisplay,
    city: cityClean,
    state: stateUf,
    neighborhood,
    address: String(
      data.address || formatFallbackAddress(neighborhood, cityClean, stateUf)
    ),
    postalCode:
      typeof data.postalCode === 'string'
        ? data.postalCode.trim() || undefined
        : typeof data.cep === 'string'
        ? data.cep.trim() || undefined
        : undefined,
    lat: latVal,
    lng: lngVal,
    distanceKm: 1.5,
    priceLevel,
    openNow: true,
    closingTime: openingHoursStr || '18:00',
    openingHours: openingHoursStr,
    whatsapp: whatsappNormalized || whatsappOriginal,
    phone: String(data.whatsapp || data.phone || ''),
    email: typeof data.email === 'string' ? data.email.trim() || undefined : undefined,
    website: typeof data.website === 'string' ? data.website.trim() || undefined : undefined,
    instagram: typeof data.instagram === 'string' ? data.instagram.trim() || undefined : undefined,
    image:
      typeof data.image === 'string' && data.image.trim()
        ? data.image.trim()
        : DEFAULT_DIRECTORY_IMAGE,
    gallery: Array.isArray(data.gallery) && data.gallery.length > 0
      ? data.gallery.filter((img): img is string => typeof img === 'string' && img.trim().length > 0)
      : [
          typeof data.image === 'string' && data.image.trim()
            ? data.image.trim()
            : DEFAULT_DIRECTORY_IMAGE,
        ],
    description: String(data.description || 'Negócio local cadastrado no Guiaponto.'),
    featured: Boolean(data.featured),
    verified: Boolean(data.verified),
    tags: Array.isArray(data.tags)
      ? data.tags.filter((t): t is string => typeof t === 'string').slice(0, 6)
      : ['Atendimento Local', 'WhatsApp Direto'],
    amenities: data.verified
      ? ['Atendimento WhatsApp', 'Cadastro Verificado']
      : ['Atendimento WhatsApp', 'Aguardando Verificação'],
    popularServices: Array.isArray(data.popularServices) && data.popularServices.length > 0
      ? (data.popularServices as Array<{ name: string; price: string }>)
      : [
          {
            name: sanitizedSub || 'Atendimento & Orçamento',
            price: 'Sob consulta',
          },
        ],
  };
}

function mapFirestoreDocToDirectoryBusiness(
  docSnap: QueryDocumentSnapshot<DocumentData>
): DirectoryBusiness {
  return mapBusinessDataToDirectoryBusiness(docSnap.id, docSnap.data());
}

/**
 * Fetches a single business by its exact Firestore document ID (with safe fallback
 * to the local browser registry by exact ID only — never falls back to another business).
 */
export async function getBusinessByIdFromFirestore(
  rawBusinessId: string
): Promise<DirectoryBusiness | null> {
  const safeId = sanitizeId(rawBusinessId);
  if (!safeId) return null;

  const skipDirectFirestore =
    isFirestoreQuotaCooldownActive() ||
    safeId.startsWith('biz-local-') ||
    safeId.startsWith('local-');

  if (!skipDirectFirestore) {
    try {
      const snap = await getDoc(doc(db, 'businesses', safeId));
      if (snap.exists()) {
        return mapBusinessDataToDirectoryBusiness(snap.id, snap.data());
      }
    } catch (error) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      console.warn('[getBusinessByIdFromFirestore] Erro ao buscar empresa:', error);
    }

    // Fallback 1: check if ID belongs to a public active /ads document
    if (!isFirestoreQuotaCooldownActive()) {
      try {
        const adSnap = await getDoc(doc(db, 'ads', safeId));
        if (adSnap.exists()) {
          const data = adSnap.data();
          const bizName = String(data.businessName || data.title || 'Negócio Local').trim();
          const linkedBizId =
            typeof data.businessId === 'string' && data.businessId.trim()
              ? data.businessId.trim()
              : adSnap.id;
          return mapBusinessDataToDirectoryBusiness(linkedBizId, {
            name: bizName,
            category: normalizeCategoryName(String(data.category || ''), 'Serviços Profissionais & B2B'),
            subcategory: String(
              data.subcategory ||
                normalizeCategoryName(String(data.category || ''), 'Atendimento Local')
            ),
            description: String(data.description || `Atendimento local de ${bizName}.`),
            city: String(data.city || 'Brasil'),
            neighborhood: String(data.neighborhood || ''),
            address: String(data.address || data.city || 'Brasil'),
            whatsapp: String(data.whatsapp || ''),
            website: typeof data.website === 'string' ? data.website.trim() || undefined : undefined,
            image: sanitizeImageUrlForFirestore(typeof data.image === 'string' ? data.image : undefined),
            gallery: Array.isArray(data.gallery) ? data.gallery : undefined,
            featured: Boolean(data.featured),
            verified: false,
            rating: 0,
            reviewsCount: 0,
          });
        }
      } catch (adErr) {
        if (isFirestoreQuotaError(adErr)) markFirestoreQuotaExceeded();
      }
    }
  }

  const localEntry = readLocalBusinessesRegistry().find((entry) => entry.id === safeId);
  if (localEntry) {
    return mapBusinessDataToDirectoryBusiness(localEntry.id, {
      name: localEntry.name,
      category: localEntry.category,
      subcategory: localEntry.subcategory,
      description: localEntry.description,
      city: localEntry.city,
      neighborhood: localEntry.neighborhood,
      address: localEntry.address,
      whatsapp: localEntry.whatsapp,
      phone: localEntry.phone,
      website: localEntry.website,
      openingHours: localEntry.openingHours,
      image: localEntry.image,
      featured: localEntry.featured,
      verified: localEntry.verified,
      rating: localEntry.rating,
      reviewsCount: localEntry.reviewsCount,
    });
  }

  const localAd = readLocalAdsRegistry().find(
    (ad) => ad.id === safeId || ad.businessId === safeId
  );
  if (localAd) {
    return mapBusinessDataToDirectoryBusiness(localAd.businessId || localAd.id, {
      name: localAd.businessName || localAd.title,
      category: normalizeCategoryName(localAd.category),
      subcategory: localAd.subcategory || normalizeCategoryName(localAd.category),
      description: localAd.description,
      city: localAd.city,
      neighborhood: '',
      address: localAd.city,
      whatsapp: localAd.whatsapp,
      website: localAd.website,
      image: localAd.image,
      gallery: localAd.gallery,
      featured: localAd.featured,
      verified: false,
      rating: 0,
      reviewsCount: 0,
    });
  }

  const staticMatch = DIRECTORY_MOCK_DATA.find((b) => b.id === safeId);
  if (staticMatch) {
    return staticMatch;
  }

  // Fallback 2: server REST resolution when mobile Firestore SDK is offline/blocked
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(
        `/api/public/business-route?empresa=${encodeURIComponent(safeId)}`,
        { headers: { Accept: 'application/json' } }
      );
      if (res.ok) {
        const payload = (await res.json()) as { business?: Record<string, unknown> | null };
        if (payload?.business && typeof payload.business.name === 'string') {
          return mapBusinessDataToDirectoryBusiness(
            String(payload.business.id || safeId),
            payload.business
          );
        }
      }
    } catch {
      // Ignore network fallback error
    }
  }

  return null;
}

/**
 * Updates the owner's matching business document (image, category, description, whatsapp)
 * so changes made in the Ad Editor stay in sync across directory cards and public landing pages.
 */
export async function syncOwnerBusinessFromAdEdit(params: {
  businessId?: string;
  businessName: string;
  category?: string;
  subcategory?: string;
  description?: string;
  city?: string;
  neighborhood?: string;
  address?: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  alertEmail?: string;
  whatsapp?: string;
  website?: string;
  image?: string;
  gallery?: string[];
}): Promise<void> {
  const safeImage =
    params.image !== undefined
      ? sanitizeRemovableImageForFirestore(params.image)
      : undefined;
  const safeGallery =
    params.gallery !== undefined
      ? sanitizeGalleryForFirestore(params.gallery)
      : undefined;
  const safeCategory = params.category ? normalizeCategoryName(params.category) : undefined;
  const rawSafeSubcategory =
    params.subcategory !== undefined ? sanitizeText(params.subcategory, 120) : undefined;
  const safeSubcategory =
    rawSafeSubcategory !== undefined
      ? sanitizeSubcategoryForCategory(
          safeCategory,
          rawSafeSubcategory,
          getCatalogForSanitization()
        ) || ''
      : undefined;
  const safeCity = params.city?.trim() ? sanitizeText(params.city, 120) : undefined;
  const safeNeighborhood =
    params.bairro !== undefined
      ? sanitizeText(params.bairro, 100)
      : params.neighborhood !== undefined
      ? sanitizeText(params.neighborhood, 100)
      : undefined;
  const safeAddress = params.address?.trim() ? sanitizeText(params.address, 240) : undefined;
  const safeCep = params.cep !== undefined ? sanitizeText(params.cep, 12) : undefined;
  const safeUf = params.uf !== undefined ? sanitizeText(params.uf, 4).toUpperCase() : undefined;
  const safeLogradouro = params.logradouro !== undefined ? sanitizeText(params.logradouro, 160) : undefined;
  const safeNumero = params.numero !== undefined ? sanitizeText(params.numero, 24) : undefined;
  const safeComplemento = params.complemento !== undefined ? sanitizeText(params.complemento, 80) : undefined;
  const safeBairro = params.bairro !== undefined ? sanitizeText(params.bairro, 100) : undefined;
  const safeAlertEmail = params.alertEmail !== undefined ? sanitizeText(params.alertEmail, 180).toLowerCase() : undefined;
  const safeWhatsapp =
    params.whatsapp && !isPlaceholderWhatsApp(params.whatsapp)
      ? sanitizeText(params.whatsapp, 32)
      : undefined;
  const safeWebsite =
    params.website !== undefined ? normalizeOptionalWebsiteUrl(params.website) : undefined;

  let mirroredBiz: LocalBusinessRegistryEntry | null = null;
  try {
    const normName = slugifySegment(params.businessName);
    const localList = readLocalBusinessesRegistry();
    const match =
      localList.find(
        (b) =>
          (params.businessId && b.id === params.businessId) ||
          (normName && !isPlaceholderBusinessName(params.businessName) && slugifySegment(b.name) === normName)
      ) || localList.find((b) => !isPlaceholderBusinessName(b.name));
    if (match) {
      const targetCat = safeCategory || match.category;
      const effectiveSub =
        safeSubcategory !== undefined
          ? safeSubcategory
          : sanitizeSubcategoryForCategory(targetCat, match.subcategory, getCatalogForSanitization()) || '';
      mirroredBiz = {
        ...match,
        ...(safeCategory ? { category: safeCategory } : {}),
        subcategory: effectiveSub || undefined,
        ...(safeCity ? { city: safeCity } : {}),
        ...(safeNeighborhood !== undefined ? { neighborhood: safeNeighborhood } : {}),
        ...(safeAddress ? { address: safeAddress } : {}),
        ...(safeCep !== undefined ? { cep: safeCep } : {}),
        ...(safeUf !== undefined ? { uf: safeUf } : {}),
        ...(safeLogradouro !== undefined ? { logradouro: safeLogradouro } : {}),
        ...(safeNumero !== undefined ? { numero: safeNumero } : {}),
        ...(safeComplemento !== undefined ? { complemento: safeComplemento } : {}),
        ...(safeBairro !== undefined ? { bairro: safeBairro } : {}),
        ...(safeAlertEmail !== undefined ? { alertEmail: safeAlertEmail } : {}),
        ...(params.description ? { description: sanitizeText(params.description, 2000) } : {}),
        ...(safeWhatsapp ? { whatsapp: safeWhatsapp } : {}),
        ...(safeWebsite !== undefined ? { website: safeWebsite || undefined } : {}),
        ...(safeImage !== undefined ? { image: safeImage } : {}),
        ...(safeGallery !== undefined ? { gallery: safeGallery } : {}),
        updatedAtIso: new Date().toISOString(),
      };
      upsertLocalBusinessRegistry(mirroredBiz, { silent: true });
    }
  } catch {
    // Non-fatal
  }

  const user = getVerifiedCurrentUser();
  if (!user) {
    if (mirroredBiz) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: mirroredBiz });
    }
    dispatchGuiapontoSyncEvent('business');
    return;
  }

  try {
    let targetDocId = params.businessId ? sanitizeId(params.businessId) : '';
    if (!targetDocId) {
      const snap = await getDocs(
        query(collection(db, 'businesses'), where('ownerId', '==', sanitizeId(user.uid)), limit(10))
      );
      const normName = slugifySegment(params.businessName);
      const best =
        (!isPlaceholderBusinessName(params.businessName)
          ? snap.docs.find((d) => slugifySegment(String(d.data().name || '')) === normName)
          : undefined) ||
        snap.docs.find((d) => !isPlaceholderBusinessName(String(d.data().name || ''))) ||
        snap.docs[0];
      if (best) targetDocId = best.id;
    }

    if (targetDocId) {
      const ref = doc(db, 'businesses', targetDocId);
      const existing = await getDoc(ref);
      if (existing.exists()) {
        const existingCat = String(existing.data().category || '');
        const targetCategory = safeCategory || existingCat;
        const updates: Record<string, unknown> = {
          updatedAt: serverTimestamp(),
        };
        if (safeCategory) updates.category = safeCategory;
        if (safeSubcategory !== undefined) {
          updates.subcategory = safeSubcategory;
        } else if (typeof existing.data().subcategory === 'string' && existing.data().subcategory) {
          const cleanedExistingSub = sanitizeSubcategoryForCategory(
            targetCategory,
            String(existing.data().subcategory),
            getCatalogForSanitization()
          );
          if (!cleanedExistingSub) {
            updates.subcategory = '';
          }
        }
        if (safeCity) updates.city = safeCity;
        if (safeNeighborhood !== undefined) updates.neighborhood = safeNeighborhood;
        if (safeAddress) updates.address = safeAddress;
        if (safeCep !== undefined) updates.cep = safeCep;
        if (safeUf !== undefined) updates.uf = safeUf;
        if (safeLogradouro !== undefined) updates.logradouro = safeLogradouro;
        if (safeNumero !== undefined) updates.numero = safeNumero;
        if (safeComplemento !== undefined) updates.complemento = safeComplemento;
        if (safeBairro !== undefined) updates.bairro = safeBairro;
        if (safeAlertEmail !== undefined) updates.alertEmail = safeAlertEmail;
        if (params.description && params.description.trim().length >= 5) {
          updates.description = sanitizeText(params.description, 2000);
        }
        if (safeWhatsapp && safeWhatsapp.length >= 8) {
          updates.whatsapp = safeWhatsapp;
        }
        if (safeWebsite !== undefined) {
          updates.website = safeWebsite;
        }
        if (safeImage !== undefined) {
          updates.image = safeImage;
        }
        if (safeGallery !== undefined) {
          updates.gallery = safeGallery;
        }

        await updateDoc(ref, updates);
        invalidateVerifiedWhatsAppCache(targetDocId);
      }

      if (!mirroredBiz && targetDocId) {
        await syncToServerRegistryMirror({
          action: 'upsertBusiness',
          business: {
            id: targetDocId,
            name: params.businessName,
            ...(safeCategory ? { category: safeCategory } : {}),
            ...(safeSubcategory !== undefined ? { subcategory: safeSubcategory } : {}),
            ...(safeCity ? { city: safeCity } : {}),
            ...(safeWhatsapp ? { whatsapp: safeWhatsapp } : {}),
            ...(safeWebsite !== undefined ? { website: safeWebsite || undefined } : {}),
            ...(safeImage !== undefined ? { image: safeImage } : {}),
            ...(safeGallery !== undefined ? { gallery: safeGallery } : {}),
            updatedAtIso: new Date().toISOString(),
          },
        });
      }
    }

    if (mirroredBiz) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: mirroredBiz });
    }
    dispatchGuiapontoSyncEvent('business');
  } catch (err) {
    console.warn('[syncOwnerBusinessFromAdEdit] Non-fatal sync warning:', err);
    if (mirroredBiz) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: mirroredBiz });
    }
    dispatchGuiapontoSyncEvent('business');
  }
}

/**
 * Resolves a public business by friendly route (/{cidade}/{categoria}/{nome-do-negocio})
 * or legacy slug (/anuncio/{slug}), querying active Firestore businesses, active Firestore ads,
 * local registries, and static catalog — works cleanly even in incognito tabs.
 */
export async function findPublicBusinessByRoute(params: {
  citySlug?: string;
  categorySlug?: string;
  businessSlug: string;
  businessId?: string;
}): Promise<DirectoryBusiness | null> {
  const targetBizSlug = slugifySegment(params.businessSlug);
  const targetCitySlug = params.citySlug ? slugifySegment(params.citySlug) : '';
  const targetCatSlug = params.categorySlug ? slugifySegment(params.categorySlug) : '';
  const explicitId = params.businessId?.trim() ? sanitizeId(params.businessId.trim()) : '';

  // 0. If SSR embedded the resolved business JSON in <head>, hydrate immediately (fastest mobile load)
  if (typeof document !== 'undefined') {
    try {
      const ssrEl = document.getElementById('guiaponto-ssr-business');
      if (ssrEl?.textContent) {
        const parsed = JSON.parse(ssrEl.textContent) as Record<string, unknown>;
        const ssrId = typeof parsed?.id === 'string' ? parsed.id : '';
        const ssrName = typeof parsed?.name === 'string' ? parsed.name : '';
        if (
          ssrName &&
          ((explicitId && ssrId === explicitId) ||
            (targetBizSlug &&
              (extractCleanBusinessSlug(ssrName) === targetBizSlug ||
                slugifySegment(ssrName) === targetBizSlug)))
        ) {
          return mapBusinessDataToDirectoryBusiness(ssrId || explicitId || targetBizSlug, parsed);
        }
      }
    } catch {
      // Ignore malformed SSR hydration tag
    }
  }

  // 0b. If explicit businessId (?empresa=...) is present, resolve directly by ID first
  if (explicitId) {
    const directHit = await getBusinessByIdFromFirestore(explicitId);
    if (directHit) {
      return directHit;
    }
  }

  if (!targetBizSlug) return null;

  const exactRequestedPath =
    targetCitySlug && targetCatSlug && targetBizSlug
      ? `/${targetCitySlug}/${targetCatSlug}/${targetBizSlug}`
      : '';

  const scoreCandidate = (cand: {
    id?: string;
    name?: string;
    title?: string;
    city?: string;
    category?: string;
    subcategory?: string;
    publicPath?: string;
  }): number => {
    const normalizedCandPath = normalizePublicPath(cand.publicPath);
    if (exactRequestedPath && normalizedCandPath) {
      return normalizedCandPath === exactRequestedPath ? 200 : 0;
    }

    const idSlug = slugifySegment(cand.id);
    const nameSlug = extractCleanBusinessSlug(cand.name);
    const fullNameSlug = slugifySegment(cand.name);
    const titleSlug = extractCleanBusinessSlug(cand.title);
    const fullTitleSlug = slugifySegment(cand.title);

    let score = 0;
    if (
      nameSlug === targetBizSlug ||
      fullNameSlug === targetBizSlug ||
      titleSlug === targetBizSlug ||
      fullTitleSlug === targetBizSlug ||
      idSlug === targetBizSlug
    ) {
      score += 100;
    } else if (
      !exactRequestedPath &&
      ((nameSlug && (nameSlug.includes(targetBizSlug) || targetBizSlug.includes(nameSlug))) ||
        (titleSlug && (titleSlug.includes(targetBizSlug) || targetBizSlug.includes(titleSlug))))
    ) {
      score += 45;
    } else {
      return 0;
    }

    if (targetCitySlug) {
      const candCitySlug = slugifySegment(extractCleanCityName(cand.city));
      if (candCitySlug && candCitySlug === targetCitySlug) {
        score += 25;
      } else if (exactRequestedPath) {
        return 0;
      }
    }
    if (targetCatSlug) {
      const candCatSlug = buildCategoryUrlSlug(cand.category, cand.subcategory);
      if (candCatSlug && candCatSlug === targetCatSlug) score += 15;
    }
    return score;
  };

  let bestBusiness: DirectoryBusiness | null = null;
  let bestScore = 0;

  const consider = (biz: DirectoryBusiness, extraTitle?: string) => {
    const sc = scoreCandidate({
      id: biz.id,
      name: biz.name,
      title: extraTitle,
      city: biz.city,
      category: biz.category,
      subcategory: biz.subcategory,
      publicPath: biz.publicPath,
    });
    if (sc > bestScore) {
      bestScore = sc;
      bestBusiness = biz;
    }
  };

  // 1. Check server registry + cached SSR directory API FIRST (zero client Firestore read burn & works on mobile)
  if (typeof window !== 'undefined') {
    try {
      const qs = new URLSearchParams();
      if (explicitId) qs.set('empresa', explicitId);
      if (targetCitySlug) qs.set('citySlug', targetCitySlug);
      if (targetCatSlug) qs.set('categorySlug', targetCatSlug);
      qs.set('businessSlug', targetBizSlug);
      const res = await fetch(`/api/public/business-route?${qs.toString()}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const payload = (await res.json()) as { business?: Record<string, unknown> | null };
        if (payload?.business && typeof payload.business.name === 'string') {
          return mapBusinessDataToDirectoryBusiness(
            String(payload.business.id || explicitId || targetBizSlug),
            payload.business
          );
        }
      }
    } catch {
      // Fall through to local/static/Firestore fallbacks
    }
  }

  // 2. Check local browser registries (for same-browser preview / offline resilience)
  // Strict publication rule: never expose draft, pending_review, paused, suspended, or unverified units publicly
  for (const entry of readLocalBusinessesRegistry()) {
    if (entry.status !== 'active' || entry.verified !== true) continue;
    const normalizedEntryPath = normalizePublicPath(entry.publicPath);
    if (exactRequestedPath && normalizedEntryPath) {
      if (normalizedEntryPath === exactRequestedPath) {
        return mapBusinessDataToDirectoryBusiness(entry.id, {
          ...entry,
          category: normalizeCategoryName(entry.category),
        });
      }
      continue;
    }
    consider(
      mapBusinessDataToDirectoryBusiness(entry.id, {
        ...entry,
        category: normalizeCategoryName(entry.category),
      })
    );
  }
  if (!exactRequestedPath) {
    for (const ad of readLocalAdsRegistry()) {
      if (ad.status && ad.status !== 'Ativo') continue;
      consider(
        mapBusinessDataToDirectoryBusiness(ad.businessId || ad.id, {
          name: ad.businessName || ad.title,
          category: normalizeCategoryName(ad.category),
          subcategory: ad.subcategory || normalizeCategoryName(ad.category),
          description: ad.description,
          city: ad.city,
          neighborhood: '',
          address: ad.city,
          whatsapp: ad.whatsapp,
          website: ad.website,
          image: ad.image,
          gallery: ad.gallery,
          featured: ad.featured,
          verified: false,
          rating: 0,
          reviewsCount: 0,
        }),
        ad.title
      );
    }
  }

  // 3. Check static baseline catalog
  for (const item of DIRECTORY_MOCK_DATA) {
    consider(item);
  }

  const minThreshold = exactRequestedPath ? 100 : 45;
  if (bestScore >= minThreshold && bestBusiness) {
    return bestBusiness;
  }

  // 4. Bounded Firestore SDK fallback ONLY if still unresolved & not in quota cooldown
  if (!isFirestoreQuotaCooldownActive()) {
    try {
      const bizSnap = await getDocs(
        query(collection(db, 'businesses'), where('status', '==', 'active'), limit(100))
      );
      for (const d of bizSnap.docs) {
        const dData = d.data();
        if (dData?.verified !== true) continue;
        const normalizedDocPath =
          typeof dData.publicPath === 'string' ? normalizePublicPath(dData.publicPath) : '';
        if (exactRequestedPath && normalizedDocPath) {
          if (normalizedDocPath === exactRequestedPath) {
            return mapBusinessDataToDirectoryBusiness(d.id, dData);
          }
          continue;
        }
        consider(mapBusinessDataToDirectoryBusiness(d.id, dData));
      }
    } catch (err) {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
      console.warn('[findPublicBusinessByRoute] businesses query fallback:', err);
    }

    if (bestScore < 100 && !exactRequestedPath && !isFirestoreQuotaCooldownActive()) {
      try {
        const adsSnap = await getDocs(
          query(collection(db, 'ads'), where('status', '==', 'Ativo'), limit(100))
        );
        for (const d of adsSnap.docs) {
          const data = d.data();
          const bizName = String(data.businessName || data.title || 'Negócio Local').trim();
          const adTitle = String(data.title || bizName).trim();
          const mapped = mapBusinessDataToDirectoryBusiness(
            typeof data.businessId === 'string' && data.businessId.trim() ? data.businessId.trim() : d.id,
            {
              name: bizName,
              category: normalizeCategoryName(String(data.category || ''), 'Serviços Profissionais & B2B'),
              subcategory: String(
                data.subcategory ||
                  normalizeCategoryName(String(data.category || ''), 'Atendimento Local')
              ),
              description: String(data.description || `Atendimento local de ${bizName}.`),
              city: String(data.city || 'Brasil'),
              neighborhood: String(data.neighborhood || ''),
              address: String(data.address || data.city || 'Brasil'),
              whatsapp: String(data.whatsapp || ''),
              image: sanitizeImageUrlForFirestore(typeof data.image === 'string' ? data.image : undefined),
              gallery: Array.isArray(data.gallery) ? data.gallery : undefined,
              featured: Boolean(data.featured),
              verified: false,
              rating: 0,
              reviewsCount: 0,
            }
          );
          consider(mapped, adTitle);
        }
      } catch (err) {
        if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
        console.warn('[findPublicBusinessByRoute] ads query fallback:', err);
      }
    }
  }

  return bestScore >= minThreshold ? bestBusiness : null;
}

export interface PersistedLeadRecord {
  id: string;
  businessId: string;
  businessOwnerId: string;
  businessName: string;
  senderId?: string;
  channel: string;
  leadName: string;
  leadPhone: string;
  serviceOrSubject?: string;
  message: string;
  status: 'new' | 'contacted' | 'archived';
  createdAtIso: string;
  createdAtLabel: string;
  source: 'firestore' | 'local';
}

export async function getLeadsForBusinessFromFirestore(
  businessId: string
): Promise<PersistedLeadRecord[]> {
  const user = getVerifiedCurrentUser();
  if (!user || !businessId) return [];

  try {
    const snap = await getDocs(
      query(
        collection(db, 'leads'),
        where('businessOwnerId', '==', sanitizeId(user.uid)),
        limit(100)
      )
    );
    return snap.docs
      .map((d) => {
        const data = d.data();
        const ts =
          data.createdAt && typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
            ? (data.createdAt as { toDate: () => Date }).toDate()
            : new Date();
        return {
          id: d.id,
          businessId: String(data.businessId || ''),
          businessOwnerId: String(data.businessOwnerId || ''),
          businessName: String(data.businessName || ''),
          senderId: typeof data.senderId === 'string' ? data.senderId : undefined,
          channel: String(data.channel || 'Formulário da Landing Page'),
          leadName: String(data.leadName || 'Visitante'),
          leadPhone: String(data.leadPhone || ''),
          serviceOrSubject:
            typeof data.serviceOrSubject === 'string' ? data.serviceOrSubject : undefined,
          message: String(data.message || ''),
          status:
            data.status === 'contacted' || data.status === 'archived' ? data.status : 'new',
          createdAtIso: ts.toISOString(),
          createdAtLabel: formatReviewDatePtBr(ts),
          source: 'firestore' as const,
        };
      })
      .filter((item) => item.businessId === businessId);
  } catch {
    return [];
  }
}

export async function deleteLeadFromFirestore(leadId: string): Promise<boolean> {
  const user = getVerifiedCurrentUser();
  if (!user || !leadId) return false;
  const safeId = sanitizeId(leadId);
  try {
    const ref = doc(db, 'leads', safeId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return true;
    await deleteDoc(ref);
    return true;
  } catch (err) {
    console.warn('[deleteLeadFromFirestore] Error deleting lead:', err);
    return false;
  }
}

export interface AdminSubscriptionRecord {
  id: string;
  businessName: string;
  planId: 'premium' | 'enterprise';
  billingCycle: 'annual' | 'monthly';
  paymentMethod: 'pix' | 'card' | 'account_money' | 'boleto';
  amountBrl: number;
  status: 'approved' | 'in_process';
  dateLabel: string;
}

export async function getAllSubscriptionsForAdmin(
  forceRefresh = false
): Promise<AdminSubscriptionRecord[]> {
  const user = getVerifiedCurrentUser();
  if (!user) return [];

  if (!forceRefresh) {
    if (
      adminSubscriptionsCache &&
      Date.now() - adminSubscriptionsCache.fetchedAt < SUBSCRIPTIONS_CACHE_TTL_MS
    ) {
      return adminSubscriptionsCache.data;
    }
    if (adminSubscriptionsInFlight) {
      return adminSubscriptionsInFlight;
    }
    if (isFirestoreQuotaCooldownActive()) {
      return adminSubscriptionsCache?.data || [];
    }
  }

  const run = (async (): Promise<AdminSubscriptionRecord[]> => {
    try {
      const snap = await getDocs(
        query(collection(db, 'subscriptions'), limit(100))
      );
      const list: AdminSubscriptionRecord[] = snap.docs.map((d) => {
        const data = d.data();
        const ts = data.createdAt instanceof Timestamp ? data.createdAt.toDate() : new Date();
        return {
          id: d.id,
          businessName: String(data.businessName || 'Empresa Anunciante'),
          planId: data.planId === 'enterprise' ? 'enterprise' : 'premium',
          billingCycle: data.billingCycle === 'monthly' ? 'monthly' : 'annual',
          paymentMethod:
            data.paymentMethod === 'card' ||
            data.paymentMethod === 'boleto' ||
            data.paymentMethod === 'account_money'
              ? data.paymentMethod
              : 'pix',
          amountBrl: Number(data.amountBrl || 0),
          status: data.status === 'in_process' ? 'in_process' : 'approved',
          dateLabel: formatReviewDatePtBr(ts),
        };
      });
      adminSubscriptionsCache = { data: list, fetchedAt: Date.now() };
      return list;
    } catch (error) {
      if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
      return adminSubscriptionsCache?.data || [];
    }
  })();

  adminSubscriptionsInFlight = run;
  try {
    return await run;
  } finally {
    adminSubscriptionsInFlight = null;
  }
}

/**
 * Executes a composite-indexed, cursor-paginated query against `businesses`
 * strictly bounded by `limit(pageSize + 1)` to minimize Firestore document reads.
 */
export async function queryActiveBusinessesPaginated(
  params: BusinessDirectoryQueryParams = {}
): Promise<PaginatedBusinessesResult> {
  const safePageSize = Math.max(
    1,
    Math.min(
      DIRECTORY_FIRESTORE_MAX_PAGE_SIZE,
      Math.floor(params.pageSize ?? DIRECTORY_FIRESTORE_PAGE_SIZE)
    )
  );
  const path = 'businesses';

  // Always enforce status == 'active' to satisfy firestore.rules list constraint
  const constraints: QueryConstraint[] = [where('status', '==', 'active')];
  const indexParts: string[] = ['status==active'];

  const hasCategory = Boolean(params.category && params.category !== 'Todos');
  const hasSubcategory = Boolean(
    hasCategory && params.subcategory && params.subcategory !== 'Todas'
  );
  const hasNeighborhood = Boolean(
    params.neighborhood && params.neighborhood !== 'Todos os Bairros'
  );
  const hasPriceLevel = Boolean(params.priceLevel && params.priceLevel !== 'Todos');

  // Choose highest-selectivity equality filter backed by firestore.indexes.json
  if (hasCategory && params.category) {
    constraints.push(where('category', '==', params.category));
    indexParts.push(`category==${params.category}`);
    if (hasSubcategory && params.subcategory) {
      constraints.push(where('subcategory', '==', params.subcategory));
      indexParts.push(`subcategory==${params.subcategory}`);
    }
  } else if (hasNeighborhood && params.neighborhood) {
    constraints.push(where('neighborhood', '==', params.neighborhood));
    indexParts.push(`neighborhood==${params.neighborhood}`);
  } else if (params.onlyVerified) {
    constraints.push(where('verified', '==', true));
    indexParts.push('verified==true');
  } else if (hasPriceLevel && params.priceLevel) {
    constraints.push(where('priceLevel', '==', params.priceLevel));
    indexParts.push(`priceLevel==${params.priceLevel}`);
  }

  // Composite orderBy aligned with firestore.indexes.json
  if (params.sortBy === 'rating') {
    constraints.push(orderBy('rating', 'desc'), orderBy('reviewsCount', 'desc'));
    indexParts.push('orderBy(rating desc, reviewsCount desc)');
  } else if (params.sortBy === 'reviews') {
    constraints.push(orderBy('reviewsCount', 'desc'), orderBy('rating', 'desc'));
    indexParts.push('orderBy(reviewsCount desc, rating desc)');
  } else {
    constraints.push(orderBy('featured', 'desc'), orderBy('rating', 'desc'));
    indexParts.push('orderBy(featured desc, rating desc)');
  }

  if (params.cursor) {
    constraints.push(startAfter(params.cursor));
    indexParts.push('startAfter(cursor)');
  }

  // Fetch pageSize + 1 docs so we know `hasMore` without issuing an extra count() query
  constraints.push(limit(safePageSize + 1));
  indexParts.push(`limit(${safePageSize})`);

  const isDefaultFirstPage =
    !params.cursor &&
    !hasCategory &&
    !hasSubcategory &&
    !hasNeighborhood &&
    !hasPriceLevel &&
    !params.onlyVerified;
  const cacheKey = !params.cursor
    ? `${params.category || 'Todos'}|${params.subcategory || 'Todas'}|${params.neighborhood || ''}|${params.priceLevel || 'Todos'}|${params.onlyVerified ? '1' : '0'}|${params.sortBy || 'relevance'}|${safePageSize}`
    : '';

  if (cacheKey) {
    const cached = directoryPageCache.get(cacheKey);
    if (cached && Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS) {
      return cached.data;
    }
    const existingPromise = directoryPageInFlight.get(cacheKey);
    if (existingPromise) {
      return existingPromise;
    }
    if (isFirestoreQuotaCooldownActive()) {
      const inactiveLocalBizIds = new Set(
        readLocalBusinessesRegistry()
          .filter((b) => b.status !== 'active' || b.verified !== true)
          .map((b) => b.id)
      );
      const inactiveLocalAdBizIds = new Set(
        readLocalAdsRegistry()
          .filter((a) => a.status !== 'Ativo' && a.businessId)
          .map((a) => a.businessId as string)
      );
      const snapItems = isDefaultFirstPage
        ? readSnapshotCache<DirectoryBusiness>(SNAPSHOT_PUBLIC_DIRECTORY_KEY)
            .filter((b) => !inactiveLocalBizIds.has(b.id) && !inactiveLocalAdBizIds.has(b.id))
            .slice(0, safePageSize)
        : [];
      return {
        items: snapItems,
        lastDoc: null,
        hasMore: false,
        docsReadCount: 0,
        pageSizeApplied: safePageSize,
        queryPlanLabel: snapItems.length > 0 ? 'cached-snapshot-fallback' : 'quota-cooldown-fallback',
        usedFallbackIndex: true,
      };
    }
  }

  const executeQuery = async (): Promise<PaginatedBusinessesResult> => {
    try {
      const q = query(collection(db, path), ...constraints);
      const snap = await getDocs(q);
      const hasMore = snap.docs.length > safePageSize;
      const pageDocs = hasMore ? snap.docs.slice(0, safePageSize) : snap.docs;
      const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
      const items = pageDocs
        .map(mapFirestoreDocToDirectoryBusiness)
        .filter((b) => b.verified === true);

      const result: PaginatedBusinessesResult = {
        items,
        lastDoc,
        hasMore,
        docsReadCount: snap.size,
        pageSizeApplied: safePageSize,
        queryPlanLabel: indexParts.join(' + '),
        usedFallbackIndex: false,
      };
      if (cacheKey) {
        directoryPageCache.set(cacheKey, { data: result, fetchedAt: Date.now() });
        if (isDefaultFirstPage && items.length > 0) {
          writeSnapshotCache(SNAPSHOT_PUBLIC_DIRECTORY_KEY, items, 48);
        }
      }
      return result;
    } catch (error: any) {
      const code = String(error?.code || '');
      const msg = String(error?.message || '');

      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else if (code === 'failed-precondition' || msg.includes('requires an index')) {
        console.warn(
          '[Firestore Composite Index] Índice composto ainda não provisionado na nuvem; aplicando fallback paginado com limit():',
          msg
        );
        try {
          const fallbackConstraints: QueryConstraint[] = [
            where('status', '==', 'active'),
            ...(params.cursor ? [startAfter(params.cursor)] : []),
            limit(safePageSize + 1),
          ];
          const fallbackSnap = await getDocs(query(collection(db, path), ...fallbackConstraints));
          const hasMore = fallbackSnap.docs.length > safePageSize;
          const pageDocs = hasMore
            ? fallbackSnap.docs.slice(0, safePageSize)
            : fallbackSnap.docs;
          const lastDoc = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;
          const items = pageDocs
            .map(mapFirestoreDocToDirectoryBusiness)
            .filter((b) => b.verified === true);

          const result: PaginatedBusinessesResult = {
            items,
            lastDoc,
            hasMore,
            docsReadCount: fallbackSnap.size,
            pageSizeApplied: safePageSize,
            queryPlanLabel: `status==active + limit(${safePageSize}) [fallback]`,
            usedFallbackIndex: true,
          };
          if (cacheKey) {
            directoryPageCache.set(cacheKey, { data: result, fetchedAt: Date.now() });
            if (isDefaultFirstPage && items.length > 0) {
              writeSnapshotCache(SNAPSHOT_PUBLIC_DIRECTORY_KEY, items, 48);
            }
          }
          return result;
        } catch (fallbackErr) {
          if (isFirestoreQuotaError(fallbackErr)) markFirestoreQuotaExceeded();
          console.warn('[Firestore Directory Fallback Error]', fallbackErr);
        }
      } else if (code === 'permission-denied') {
        handleFirestoreError(error, OperationType.LIST, path);
      }

      const inactiveLocalBizIds = new Set(
        readLocalBusinessesRegistry()
          .filter((b) => b.status !== 'active' || b.verified !== true)
          .map((b) => b.id)
      );
      const inactiveLocalAdBizIds = new Set(
        readLocalAdsRegistry()
          .filter((a) => a.status !== 'Ativo' && a.businessId)
          .map((a) => a.businessId as string)
      );
      const snapItems = isDefaultFirstPage
        ? readSnapshotCache<DirectoryBusiness>(SNAPSHOT_PUBLIC_DIRECTORY_KEY)
            .filter((b) => !inactiveLocalBizIds.has(b.id) && !inactiveLocalAdBizIds.has(b.id))
            .slice(0, safePageSize)
        : [];
      return {
        items: snapItems,
        lastDoc: null,
        hasMore: false,
        docsReadCount: 0,
        pageSizeApplied: safePageSize,
        queryPlanLabel: snapItems.length > 0 ? 'cached-snapshot-fallback' : 'offline/static-fallback',
        usedFallbackIndex: true,
      };
    }
  };

  if (!cacheKey) {
    return executeQuery();
  }

  const promise = executeQuery();
  directoryPageInFlight.set(cacheKey, promise);
  try {
    return await promise;
  } finally {
    directoryPageInFlight.delete(cacheKey);
  }
}

// =========================================================================
// 2. REVIEWS & CONTRIBUTOR XP (Verified Consumers)
// =========================================================================
export interface PublicBusinessReviewRecord {
  id: string;
  businessId: string;
  businessName: string;
  category?: string;
  neighborhood?: string;
  authorId: string;
  authorName: string;
  authorPhotoURL?: string;
  authorVerified: boolean;
  authorLevel: number;
  rating: number;
  comment: string;
  highlights: string[];
  serviceEvaluated?: string;
  helpfulCount: number;
  xpEarned: number;
  status: 'published' | 'hidden';
  createdAtMs: number;
  createdAtLabel: string;
}

export async function saveReviewToFirestore(params: {
  businessId: string;
  businessName: string;
  category: string;
  neighborhood: string;
  rating: number;
  comment: string;
  highlights: string[];
  serviceEvaluated?: string;
  authorName: string;
  xpEarned: number;
  totalXp: number;
  level: number;
}): Promise<PublicBusinessReviewRecord | null> {
  const user = getVerifiedCurrentUser();
  if (!user) return null;

  const uid = sanitizeId(user.uid);
  const businessId = sanitizeId(params.businessId);
  const reviewId = sanitizeId(`rev-${uid.slice(0, 8)}-${Date.now()}`);
  const publicReviewPath = `businessReviews/${reviewId}`;

  const safeAuthorName = sanitizeText(params.authorName || user.displayName || 'Consumidor Verificado', 120, 'Consumidor Verificado');
  const safeRating = Math.max(1, Math.min(5, Math.round(params.rating)));
  const safeComment = sanitizeText(params.comment, 1500);
  const safeHighlights = params.highlights
    .slice(0, 6)
    .map((h) => sanitizeText(h, 60))
    .filter(Boolean);
  const safeService = params.serviceEvaluated ? sanitizeText(params.serviceEvaluated, 140) : '';
  const safeXp = Math.max(0, Math.min(500, Math.round(params.xpEarned)));
  const safeTotalXp = Math.max(0, Math.min(1000000, Math.round(params.totalXp)));
  const safeLevel = Math.max(1, Math.min(5, Math.round(params.level)));

  if (safeComment.length < 15) {
    throw new Error('O comentário deve ter pelo menos 15 caracteres.');
  }

  try {
    // Ensure author public profile exists before writing review (enforced by Firestore rules)
    const profileRef = doc(db, 'users', uid, 'public', 'profile');
    const profileSnap = await getDoc(profileRef);
    if (!profileSnap.exists()) {
      await setDoc(profileRef, {
        uid,
        displayName: safeAuthorName,
        ...(user.photoURL ? { photoURL: user.photoURL.slice(0, 500) } : {}),
        role: 'consumer',
        city: sanitizeText(params.neighborhood ? `${params.neighborhood}, Brasil` : 'Brasil', 120),
        xp: safeTotalXp,
        level: safeLevel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, {
        xp: safeTotalXp,
        level: safeLevel,
        updatedAt: serverTimestamp(),
      });
    }

    const publicReviewPayload: Record<string, unknown> = {
      businessId,
      businessName: sanitizeText(params.businessName, 140, 'Empresa Local'),
      category: sanitizeText(params.category, 100, 'Negócios Locais'),
      neighborhood: sanitizeText(params.neighborhood, 100, 'Brasil'),
      authorId: uid,
      authorName: safeAuthorName,
      ...(user.photoURL ? { authorPhotoURL: user.photoURL.slice(0, 500) } : {}),
      authorVerified: true,
      authorLevel: safeLevel,
      rating: safeRating,
      comment: safeComment,
      highlights: safeHighlights,
      ...(safeService ? { serviceEvaluated: safeService } : {}),
      helpfulCount: 0,
      xpEarned: safeXp,
      status: 'published',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(doc(db, 'businessReviews', reviewId), publicReviewPayload);

    // Also mirror into subcollection if parent Firestore business doc exists
    try {
      const parentSnap = await getDoc(doc(db, 'businesses', businessId));
      if (parentSnap.exists()) {
        await setDoc(doc(db, 'businesses', businessId, 'reviews', reviewId), {
          businessId,
          authorId: uid,
          authorName: safeAuthorName,
          businessName: sanitizeText(params.businessName, 140),
          category: sanitizeText(params.category, 100),
          neighborhood: sanitizeText(params.neighborhood, 100),
          rating: safeRating,
          comment: safeComment,
          highlights: safeHighlights,
          helpfulCount: 0,
          xpEarned: safeXp,
          status: 'published',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch {
      // Non-owner reads to unapproved businesses may fail silently; primary /businessReviews doc already persisted
    }

    const now = new Date();
    return {
      id: reviewId,
      businessId,
      businessName: sanitizeText(params.businessName, 140, 'Empresa Local'),
      category: sanitizeText(params.category, 100),
      neighborhood: sanitizeText(params.neighborhood, 100),
      authorId: uid,
      authorName: safeAuthorName,
      authorPhotoURL: user.photoURL || undefined,
      authorVerified: true,
      authorLevel: safeLevel,
      rating: safeRating,
      comment: safeComment,
      highlights: safeHighlights,
      serviceEvaluated: safeService || undefined,
      helpfulCount: 0,
      xpEarned: safeXp,
      status: 'published',
      createdAtMs: now.getTime(),
      createdAtLabel: formatReviewDatePtBr(now),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, publicReviewPath);
  }
}

export async function getBusinessReviewsFromFirestore(
  rawBusinessId: string
): Promise<PublicBusinessReviewRecord[]> {
  const businessId = sanitizeId(rawBusinessId);
  if (!businessId || isFirestoreQuotaCooldownActive()) {
    return [];
  }
  const path = 'businessReviews';
  try {
    const q = query(
      collection(db, path),
      where('businessId', '==', businessId),
      where('status', '==', 'published'),
      limit(100)
    );
    const snap = await getDocs(q);
    const mapped: PublicBusinessReviewRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const ts = data.createdAt instanceof Timestamp ? data.createdAt.toDate() : new Date();
      return {
        id: d.id,
        businessId: String(data.businessId || businessId),
        businessName: String(data.businessName || ''),
        category: typeof data.category === 'string' ? data.category : undefined,
        neighborhood: typeof data.neighborhood === 'string' ? data.neighborhood : undefined,
        authorId: String(data.authorId || ''),
        authorName: String(data.authorName || 'Consumidor Verificado'),
        authorPhotoURL: typeof data.authorPhotoURL === 'string' ? data.authorPhotoURL : undefined,
        authorVerified: Boolean(data.authorVerified ?? true),
        authorLevel: typeof data.authorLevel === 'number' ? data.authorLevel : 1,
        rating: typeof data.rating === 'number' ? data.rating : 5,
        comment: String(data.comment || ''),
        highlights: Array.isArray(data.highlights)
          ? data.highlights.filter((x): x is string => typeof x === 'string')
          : [],
        serviceEvaluated:
          typeof data.serviceEvaluated === 'string' ? data.serviceEvaluated : undefined,
        helpfulCount: typeof data.helpfulCount === 'number' ? data.helpfulCount : 0,
        xpEarned: typeof data.xpEarned === 'number' ? data.xpEarned : 50,
        status: data.status === 'hidden' ? 'hidden' : 'published',
        createdAtMs: ts.getTime(),
        createdAtLabel: formatReviewDatePtBr(ts),
      };
    });

    return mapped.sort((a, b) => b.createdAtMs - a.createdAtMs);
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateBusinessReviewInFirestore(params: {
  reviewId: string;
  rating: number;
  comment: string;
  highlights: string[];
  serviceEvaluated?: string;
}): Promise<void> {
  const user = getVerifiedCurrentUser();
  if (!user) throw new Error('Faça login com uma conta Google verificada para editar.');

  const reviewId = sanitizeId(params.reviewId);
  const path = `businessReviews/${reviewId}`;
  const safeComment = sanitizeText(params.comment, 1500);
  if (safeComment.length < 15) {
    throw new Error('O comentário deve ter pelo menos 15 caracteres.');
  }

  try {
    const updatePayload: Record<string, unknown> = {
      rating: Math.max(1, Math.min(5, Math.round(params.rating))),
      comment: safeComment,
      highlights: params.highlights
        .slice(0, 6)
        .map((h) => sanitizeText(h, 60))
        .filter(Boolean),
      updatedAt: serverTimestamp(),
    };
    if (params.serviceEvaluated) {
      updatePayload.serviceEvaluated = sanitizeText(params.serviceEvaluated, 140);
    }
    await updateDoc(doc(db, 'businessReviews', reviewId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteBusinessReviewFromFirestore(reviewIdInput: string): Promise<void> {
  const user = getVerifiedCurrentUser();
  if (!user) throw new Error('Faça login com uma conta Google verificada para excluir.');

  const reviewId = sanitizeId(reviewIdInput);
  const path = `businessReviews/${reviewId}`;
  try {
    await deleteDoc(doc(db, 'businessReviews', reviewId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function hasUserVotedReviewHelpful(reviewIdInput: string): Promise<boolean> {
  const user = getVerifiedCurrentUser();
  if (!user) return false;
  const reviewId = sanitizeId(reviewIdInput);
  const uid = sanitizeId(user.uid);
  try {
    const voteSnap = await getDoc(doc(db, 'businessReviews', reviewId, 'helpfulVotes', uid));
    return voteSnap.exists();
  } catch {
    return false;
  }
}

export async function markReviewHelpfulInFirestore(
  reviewIdInput: string
): Promise<{ voted: boolean; helpfulCount: number }> {
  const user = getVerifiedCurrentUser();
  if (!user) {
    throw new Error('AUTH_REQUIRED');
  }

  const reviewId = sanitizeId(reviewIdInput);
  const uid = sanitizeId(user.uid);
  const reviewRef = doc(db, 'businessReviews', reviewId);
  const voteRef = doc(db, 'businessReviews', reviewId, 'helpfulVotes', uid);
  const path = `businessReviews/${reviewId}/helpfulVotes/${uid}`;

  try {
    const [reviewSnap, voteSnap] = await Promise.all([getDoc(reviewRef), getDoc(voteRef)]);
    if (!reviewSnap.exists()) {
      throw new Error('Avaliação não encontrada.');
    }

    const currentCount = Number(reviewSnap.data().helpfulCount || 0);
    if (voteSnap.exists()) {
      return { voted: false, helpfulCount: currentCount };
    }

    const batch = writeBatch(db);
    batch.set(voteRef, {
      reviewId,
      voterId: uid,
      createdAt: serverTimestamp(),
    });
    batch.update(reviewRef, {
      helpfulCount: currentCount + 1,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();

    return { voted: true, helpfulCount: currentCount + 1 };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// =========================================================================
// 3. NEWSLETTER SUBSCRIPTIONS
// =========================================================================
export async function saveNewsletterSubscriptionToFirestore(params: {
  email: string;
  businessName: string;
  topics: string[];
}): Promise<boolean> {
  const user = getVerifiedCurrentUser();
  if (!user) return false;

  const uid = sanitizeId(user.uid);
  const path = `newsletterSubscribers/${uid}`;
  const docRef = doc(db, 'newsletterSubscribers', uid);

  const safeTopics = params.topics
    .slice(0, 10)
    .map((t) => sanitizeText(t, 60))
    .filter(Boolean);

  try {
    const existing = await getDoc(docRef);
    if (existing.exists()) {
      await updateDoc(docRef, {
        email: sanitizeText(params.email, 180),
        businessName: sanitizeText(params.businessName, 140, 'Negócio Local'),
        topics: safeTopics.length > 0 ? safeTopics : ['SEO Local'],
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(docRef, {
        userId: uid,
        email: sanitizeText(params.email, 180),
        businessName: sanitizeText(params.businessName, 140, 'Negócio Local'),
        topics: safeTopics.length > 0 ? safeTopics : ['SEO Local'],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return true;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export type BlogNewsletterSignupSource = 'blog-article' | 'home-article' | 'blog-index';

export interface BlogNewsletterSignupPayload {
  email: string;
  name?: string;
  sourceArticleSlug?: string;
  sourceArticleTitle?: string;
  category?: string;
  source: BlogNewsletterSignupSource;
}

export interface BlogNewsletterSignupResult {
  id: string;
  email: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function saveBlogNewsletterSignupToFirestore(
  params: BlogNewsletterSignupPayload
): Promise<BlogNewsletterSignupResult> {
  const normalizedEmail = sanitizeText(params.email, 180).toLowerCase();
  if (normalizedEmail.length < 5 || !EMAIL_PATTERN.test(normalizedEmail)) {
    throw new Error('Por favor, informe um endereço de e-mail válido.');
  }

  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const signupId = sanitizeId(`blog-sub-${Date.now()}-${randomSuffix}`);
  const path = `blogNewsletterSignups/${signupId}`;

  const cleanName = sanitizeText(params.name, 120);
  const cleanSlug = sanitizeText(params.sourceArticleSlug, 160);
  const cleanTitle = sanitizeText(params.sourceArticleTitle, 200);
  const cleanCategory = sanitizeText(params.category, 80);
  const verifiedUser = getVerifiedCurrentUser();

  const docData: Record<string, unknown> = {
    email: normalizedEmail,
    source: params.source,
    status: 'subscribed',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  if (cleanName) {
    docData.name = cleanName;
  }
  if (cleanSlug) {
    docData.sourceArticleSlug = cleanSlug;
  }
  if (cleanTitle) {
    docData.sourceArticleTitle = cleanTitle;
  }
  if (cleanCategory) {
    docData.category = cleanCategory;
  }
  if (verifiedUser) {
    docData.userId = sanitizeId(verifiedUser.uid);
  }

  try {
    await setDoc(doc(db, 'blogNewsletterSignups', signupId), docData);
    return { id: signupId, email: normalizedEmail };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// =========================================================================
// 4. REFERRALS
// =========================================================================
export async function saveReferralToFirestore(params: {
  businessName: string;
  ownerName: string;
  whatsapp: string;
  neighborhood: string;
  category: string;
}): Promise<string | null> {
  const user = getVerifiedCurrentUser();
  if (!user) return null;

  const uid = sanitizeId(user.uid);
  const referralId = sanitizeId(`ref-${uid.slice(0, 8)}-${Date.now()}`);
  const path = `referrals/${referralId}`;

  try {
    await setDoc(doc(db, 'referrals', referralId), {
      referrerId: uid,
      businessName: sanitizeText(params.businessName, 140),
      ownerName: sanitizeText(params.ownerName, 120),
      whatsapp: sanitizeText(params.whatsapp, 32),
      neighborhood: sanitizeText(params.neighborhood, 100),
      category: sanitizeText(params.category, 100),
      status: 'pending',
      rewardXp: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return referralId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// =========================================================================
// 5. BLOG ARTICLES (Public Read, Admin Write)
// =========================================================================
export async function getBlogArticlesFromFirestore(): Promise<Record<string, unknown>[]> {
  if (isFirestoreQuotaCooldownActive()) return [];
  const path = 'blogArticles';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      return [];
    }
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

// =========================================================================
// 6. PAID PLAN SUBSCRIPTIONS (CNPJ Mandatory)
// =========================================================================
export async function saveSubscriptionToFirestore(params: {
  businessName: string;
  customerName: string;
  customerEmail: string;
  cnpj: string;
  planId: 'premium' | 'enterprise';
  billingCycle: 'annual' | 'monthly';
  paymentMethod: 'pix' | 'card' | 'account_money' | 'boleto';
  amountBrl: number;
  mpPaymentId: string;
  status: 'approved' | 'in_process';
}): Promise<string | null> {
  const user = getVerifiedCurrentUser();
  if (!user) return null;

  const uid = sanitizeId(user.uid);
  const subId = sanitizeId(`sub-${uid.slice(0, 8)}-${Date.now()}`);
  const path = `subscriptions/${subId}`;

  try {
    await setDoc(doc(db, 'subscriptions', subId), {
      userId: uid,
      businessName: sanitizeText(params.businessName, 140),
      customerName: sanitizeText(params.customerName, 120),
      customerEmail: sanitizeText(params.customerEmail, 180),
      cnpj: sanitizeText(params.cnpj, 18),
      planId: params.planId,
      billingCycle: params.billingCycle,
      paymentMethod: params.paymentMethod,
      amountBrl: Number(params.amountBrl),
      mpPaymentId: sanitizeText(params.mpPaymentId, 80),
      status: params.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    // Also store the validated CNPJ in the owner's private info document
    const privateRef = doc(db, 'users', uid, 'private', 'info');
    const existingPriv = await getDoc(privateRef);
    if (existingPriv.exists()) {
      await updateDoc(privateRef, {
        document: sanitizeText(params.cnpj, 32),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(privateRef, {
        uid,
        email: sanitizeText(params.customerEmail || user.email || '', 180),
        document: sanitizeText(params.cnpj, 32),
        notifyOnWhatsAppForm: true,
        notifyOnLandingPageForm: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    return subId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

// =========================================================================
// 7. BUSINESS TAXONOMY CATALOG (15 Main Categories + 562 Subcategories)
// =========================================================================
export interface CategoryCatalogSyncSummary {
  categoriesWritten: number;
  subcategoriesWritten: number;
  syncedAt: string;
}

export async function syncCategoriesCatalogToFirestore(): Promise<CategoryCatalogSyncSummary> {
  const user = getVerifiedCurrentUser();
  if (!user) {
    throw new Error('Faça login com uma conta administradora verificada para sincronizar o catálogo no Firestore.');
  }

  let categoriesWritten = 0;
  let subcategoriesWritten = 0;

  try {
    // Write 15 Main Categories in a single batch
    const catBatch = writeBatch(db);
    for (let idx = 0; idx < MAIN_CATEGORIES.length; idx++) {
      const cat = MAIN_CATEGORIES[idx];
      const catId = sanitizeId(cat.id);
      const catRef = doc(db, 'categories', catId);
      const safeKeywords = cat.seoKeywords
        .slice(0, 15)
        .map((k) => sanitizeText(k, 120))
        .filter(Boolean);

      catBatch.set(catRef, {
        id: catId,
        slug: sanitizeText(cat.slug, 128),
        name: sanitizeText(cat.name, 120),
        shortDescription: sanitizeText(cat.shortDescription, 280),
        description: sanitizeText(cat.description, 1000),
        seoTitle: sanitizeText(cat.seoTitle, 160),
        seoDescription: sanitizeText(cat.seoDescription, 320),
        seoKeywords: safeKeywords.length > 0 ? safeKeywords : [sanitizeText(cat.name, 120)],
        subcategoryCount: cat.subcategories.length,
        sortOrder: idx,
        updatedAt: serverTimestamp(),
      }, { merge: true });
      categoriesWritten += 1;
    }
    await catBatch.commit();

    // Write Subcategories in Firestore-safe batches (<= 350 ops per batch)
    const allOps: Array<{ catId: string; catName: string; sub: SubcategoryDefinition }> = [];
    for (const cat of MAIN_CATEGORIES) {
      const catId = sanitizeId(cat.id);
      for (const sub of cat.subcategories) {
        allOps.push({ catId, catName: cat.name, sub });
      }
    }

    const CHUNK_SIZE = 350;
    for (let i = 0; i < allOps.length; i += CHUNK_SIZE) {
      const chunk = allOps.slice(i, i + CHUNK_SIZE);
      const subBatch = writeBatch(db);
      for (const item of chunk) {
        const subId = sanitizeId(item.sub.id);
        const subRef = doc(db, 'categories', item.catId, 'subcategories', subId);
        const safeSubKeywords = item.sub.seoKeywords
          .slice(0, 15)
          .map((k) => sanitizeText(k, 140))
          .filter(Boolean);

        subBatch.set(subRef, {
          id: subId,
          slug: sanitizeText(item.sub.slug, 128),
          parentCategoryId: item.catId,
          parentCategoryName: sanitizeText(item.catName, 120),
          name: sanitizeText(item.sub.name, 120),
          shortDescription: sanitizeText(item.sub.shortDescription, 280),
          seoTitle: sanitizeText(item.sub.seoTitle, 160),
          seoDescription: sanitizeText(item.sub.seoDescription, 360),
          seoKeywords: safeSubKeywords.length > 0 ? safeSubKeywords : [sanitizeText(item.sub.name, 120)],
          updatedAt: serverTimestamp(),
        }, { merge: true });
        subcategoriesWritten += 1;
      }
      await subBatch.commit();
    }

    return {
      categoriesWritten,
      subcategoriesWritten,
      syncedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'categories');
  }
}

export async function getCategoriesCatalogFromFirestore(): Promise<MainCategoryDefinition[]> {
  const path = 'categories';
  try {
    const q = query(collection(db, path), orderBy('sortOrder', 'asc'), limit(50));
    const snap = await getDocs(q);
    if (snap.empty) {
      return MAIN_CATEGORIES;
    }

    const remoteById = new Map<string, Record<string, unknown>>();
    for (const d of snap.docs) {
      remoteById.set(d.id, d.data());
    }

    return MAIN_CATEGORIES.map((localCat) => {
      const remote = remoteById.get(localCat.id);
      if (!remote) return localCat;
      return {
        ...localCat,
        name: typeof remote.name === 'string' ? remote.name : localCat.name,
        shortDescription:
          typeof remote.shortDescription === 'string'
            ? remote.shortDescription
            : localCat.shortDescription,
        description:
          typeof remote.description === 'string'
            ? remote.description
            : localCat.description,
        seoTitle:
          typeof remote.seoTitle === 'string'
            ? remote.seoTitle
            : localCat.seoTitle,
        seoDescription:
          typeof remote.seoDescription === 'string'
            ? remote.seoDescription
            : localCat.seoDescription,
      };
    });
  } catch {
    // Public catalog always stays available from static taxonomy fallback
    return MAIN_CATEGORIES;
  }
}

// =========================================================================
// 9. ADMIN BUSINESSES MANAGEMENT (Firestore + Local Registry Sync)
// =========================================================================

export interface AdminBusinessFirestoreRecord {
  id: string;
  ownerId: string;
  name: string;
  ownerName: string;
  document: string;
  email: string;
  alertEmail?: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  publicPath?: string;
  description?: string;
  neighborhood: string;
  city: string;
  address: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  whatsapp: string;
  website?: string;
  image?: string;
  gallery?: string[];
  plan: 'free' | 'premium' | 'enterprise';
  status: UnifiedBusinessStatus;
  featured: boolean;
  verified: boolean;
  rating: number;
  reviewsCount: number;
  joinedAt: string;
  createdAtIso?: string;
  updatedAtIso?: string;
  source: 'firestore' | 'local';
}

export async function getOwnerPrivateEmail(ownerId?: string): Promise<string> {
  const user = getVerifiedCurrentUser();
  const targetUid = ownerId ? sanitizeId(ownerId) : '';
  if (user && (!targetUid || targetUid === sanitizeId(user.uid))) {
    return String(user.email || '').trim();
  }
  if (
    !user ||
    !targetUid ||
    targetUid === 'local-merchant' ||
    targetUid === 'admin' ||
    targetUid === 'admin-master' ||
    isFirestoreQuotaCooldownActive()
  ) {
    return '';
  }
  try {
    const snap = await getDoc(doc(db, 'users', targetUid, 'private', 'info'));
    if (snap.exists()) {
      return String(snap.data()?.email || '').trim();
    }
  } catch (err) {
    if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
  }
  return '';
}

function formatFirestoreDatePtBr(raw: unknown): string {
  if (raw && typeof (raw as { toDate?: () => Date }).toDate === 'function') {
    const dt = (raw as { toDate: () => Date }).toDate();
    return formatReviewDatePtBr(dt);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return formatReviewDatePtBr(parsed);
    }
    return raw;
  }
  return 'Recente';
}

function isNewerIso(candidateIso?: string, currentIso?: string): boolean {
  if (!candidateIso) return false;
  if (!currentIso) return true;
  return candidateIso.localeCompare(currentIso) > 0;
}

export async function getAllBusinessesForAdmin(
  forceRefresh = false
): Promise<AdminBusinessFirestoreRecord[]> {
  if (!forceRefresh) {
    if (
      adminBusinessesCache &&
      Date.now() - adminBusinessesCache.fetchedAt < READ_CACHE_TTL_MS
    ) {
      return adminBusinessesCache.data;
    }
    if (adminBusinessesInFlight) {
      return adminBusinessesInFlight;
    }
  } else {
    clearFirestoreQuotaCooldown();
  }

  const run = (async (): Promise<AdminBusinessFirestoreRecord[]> => {
    const path = 'businesses';
    const merged = new Map<string, AdminBusinessFirestoreRecord>();
    let fetchedLiveFromFirestore = false;

    const serverMirrorPromise = fetchServerRegistryMirror(forceRefresh).catch(() =>
      buildEmptyServerMirror()
    );

    // 1. Fetch ALL live Firestore /businesses without orderBy
    const user = getVerifiedCurrentUser();
    if (user && (forceRefresh || !isFirestoreQuotaCooldownActive())) {
      try {
        const snap = await getDocs(query(collection(db, path), limit(200)));
        fetchedLiveFromFirestore = true;

        for (const d of snap.docs) {
          const data = d.data();
          const planRaw = String(data.plan || 'free');
          const plan: 'free' | 'premium' | 'enterprise' =
            planRaw === 'premium' || planRaw === 'enterprise' ? planRaw : 'free';
          const status: UnifiedBusinessStatus = normalizeUnifiedBusinessStatus(
            typeof data.status === 'string' ? data.status : 'pending_review',
            Boolean(data.verified)
          );
          const rawImg = typeof data.image === 'string' ? data.image : undefined;
          const resolvedImage = rawImg ? sanitizeRemovableImageForFirestore(rawImg) : '';
          const resolvedGallery = Array.isArray(data.gallery)
            ? data.gallery.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
            : undefined;
          const createdAtIso =
            data.createdAt && typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
              ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
              : new Date(0).toISOString();
          const updatedAtIso =
            data.updatedAt && typeof (data.updatedAt as { toDate?: () => Date }).toDate === 'function'
              ? (data.updatedAt as { toDate: () => Date }).toDate().toISOString()
              : createdAtIso;

          const nh = String(data.neighborhood ?? data.bairro ?? '').trim();
          const cityStr = String(data.city || 'Brasil').trim();
          const ufStr = typeof data.uf === 'string' && data.uf.trim() ? data.uf.trim().toUpperCase() : undefined;

          merged.set(d.id, {
            id: d.id,
            ownerId: String(data.ownerId || ''),
            name: String(data.name || 'Negócio Local'),
            ownerName: String(data.ownerName || 'Negócio Cadastrado'),
            document: String(data.document || ''),
            email: String(data.email || ''),
            ...(typeof data.alertEmail === 'string' && data.alertEmail.trim()
              ? { alertEmail: data.alertEmail.trim() }
              : {}),
            category: String(data.category || 'Serviços Profissionais'),
            subcategory: typeof data.subcategory === 'string' ? data.subcategory : undefined,
            ...(typeof data.unitLabel === 'string' && data.unitLabel.trim()
              ? { unitLabel: data.unitLabel.trim() }
              : {}),
            ...(typeof data.publicPath === 'string' && normalizePublicPath(data.publicPath)
              ? { publicPath: normalizePublicPath(data.publicPath) }
              : {}),
            description: typeof data.description === 'string' ? data.description : undefined,
            neighborhood: nh,
            city: cityStr,
            address: String(data.address || formatFallbackAddress(nh, cityStr, ufStr)),
            ...(typeof data.cep === 'string' && data.cep.trim() ? { cep: data.cep.trim() } : {}),
            ...(ufStr ? { uf: ufStr } : {}),
            ...(typeof data.logradouro === 'string' && data.logradouro.trim() ? { logradouro: data.logradouro.trim() } : {}),
            ...(typeof data.numero === 'string' && data.numero.trim() ? { numero: data.numero.trim() } : {}),
            ...(typeof data.complemento === 'string' && data.complemento.trim() ? { complemento: data.complemento.trim() } : {}),
            ...(typeof data.bairro === 'string' && data.bairro.trim() ? { bairro: data.bairro.trim() } : nh ? { bairro: nh } : {}),
            whatsapp: String(data.whatsapp || ''),
            ...(typeof data.website === 'string' && data.website.trim()
              ? { website: data.website.trim() }
              : {}),
            image: resolvedImage,
            ...(resolvedGallery !== undefined ? { gallery: resolvedGallery } : {}),
            plan,
            status,
            featured: Boolean(data.featured),
            verified: Boolean(data.verified),
            rating: typeof data.rating === 'number' && data.rating > 0 ? data.rating : 0,
            reviewsCount: typeof data.reviewsCount === 'number' ? data.reviewsCount : 0,
            joinedAt: formatFirestoreDatePtBr(data.createdAt),
            createdAtIso,
            updatedAtIso,
            source: 'firestore',
          });
        }
      } catch (error: any) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, OperationType.LIST, path);
        }
        console.warn('[Admin Businesses Sync] Fallback para cache local:', error);
      }
    }

    const serverMirror = await serverMirrorPromise;
    const deletedBizSet = new Set(serverMirror.deletedBusinessIds);

    // 1b. If Firestore was unavailable/quota-limited, hydrate from last verified snapshot
    if (!fetchedLiveFromFirestore) {
      for (const snapBiz of readSnapshotCache<AdminBusinessFirestoreRecord>(
        SNAPSHOT_ADMIN_BUSINESSES_KEY
      )) {
        if (!deletedBizSet.has(snapBiz.id) && !merged.has(snapBiz.id)) {
          merged.set(snapBiz.id, snapBiz);
        }
      }
    }

    const mergeIncomingBiz = (
      incoming: Partial<LocalBusinessRegistryEntry> & { id: string; name?: string; updatedAtIso?: string }
    ) => {
      if (!incoming?.id || deletedBizSet.has(incoming.id)) return;
      const existing = merged.get(incoming.id);
      if (existing) {
        const incomingIsNewer = isNewerIso(incoming.updatedAtIso, existing.updatedAtIso);
        const existingHasRealImg = Boolean(
          existing.image &&
          existing.image.trim().length > 0 &&
          existing.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
        );
        const incomingHasRealImg = Boolean(
          incoming.image &&
          incoming.image.trim().length > 0 &&
          incoming.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
        );
        if (incomingIsNewer || (!existingHasRealImg && incomingHasRealImg)) {
          merged.set(incoming.id, {
            ...existing,
            ...(incomingIsNewer && incoming.name ? { name: incoming.name } : {}),
            ...(incomingIsNewer && incoming.ownerName ? { ownerName: incoming.ownerName } : {}),
            ...(incomingIsNewer && incoming.document !== undefined ? { document: incoming.document } : {}),
            ...(incomingIsNewer && incoming.email !== undefined ? { email: incoming.email } : {}),
            ...(incomingIsNewer && incoming.alertEmail !== undefined ? { alertEmail: incoming.alertEmail } : {}),
            ...(incomingIsNewer && incoming.category ? { category: incoming.category } : {}),
            ...(incomingIsNewer && incoming.subcategory !== undefined ? { subcategory: incoming.subcategory } : {}),
            ...(incomingIsNewer && incoming.unitLabel !== undefined ? { unitLabel: incoming.unitLabel } : {}),
            ...(incomingIsNewer && incoming.publicPath ? { publicPath: incoming.publicPath } : {}),
            ...(incomingIsNewer && incoming.description !== undefined ? { description: incoming.description } : {}),
            ...(incomingIsNewer && incoming.neighborhood !== undefined ? { neighborhood: incoming.neighborhood } : {}),
            ...(incomingIsNewer && incoming.city ? { city: incoming.city } : {}),
            ...(incomingIsNewer && incoming.address ? { address: incoming.address } : {}),
            ...(incomingIsNewer && incoming.cep !== undefined ? { cep: incoming.cep } : {}),
            ...(incomingIsNewer && incoming.uf !== undefined ? { uf: incoming.uf } : {}),
            ...(incomingIsNewer && incoming.logradouro !== undefined ? { logradouro: incoming.logradouro } : {}),
            ...(incomingIsNewer && incoming.numero !== undefined ? { numero: incoming.numero } : {}),
            ...(incomingIsNewer && incoming.complemento !== undefined ? { complemento: incoming.complemento } : {}),
            ...(incomingIsNewer && incoming.bairro !== undefined ? { bairro: incoming.bairro } : {}),
            ...(incomingIsNewer && incoming.whatsapp !== undefined ? { whatsapp: incoming.whatsapp } : {}),
            ...(incomingIsNewer && incoming.website !== undefined ? { website: incoming.website } : {}),
            ...(incomingIsNewer && incoming.plan ? { plan: incoming.plan } : {}),
            ...(incomingIsNewer && incoming.status ? { status: incoming.status } : {}),
            ...(incomingIsNewer && typeof incoming.featured === 'boolean' ? { featured: incoming.featured } : {}),
            ...(incomingIsNewer && typeof incoming.verified === 'boolean' ? { verified: incoming.verified } : {}),
            ...(incoming.image !== undefined && (incomingIsNewer || !existingHasRealImg)
              ? { image: incoming.image }
              : {}),
            ...(incoming.gallery !== undefined && (incomingIsNewer || !existing.gallery?.length)
              ? { gallery: incoming.gallery }
              : {}),
            ...(incoming.updatedAtIso ? { updatedAtIso: incoming.updatedAtIso } : {}),
          });
        }
        return;
      }

      if (!incoming.name || isPlaceholderBusinessName(incoming.name)) return;
      const nh = String(incoming.neighborhood ?? incoming.bairro ?? '').trim();
      merged.set(incoming.id, {
        id: incoming.id,
        ownerId: incoming.ownerId || 'local-merchant',
        name: incoming.name,
        ownerName: incoming.ownerName || 'Responsável',
        document: incoming.document || '',
        email: incoming.email || '',
        ...(incoming.alertEmail ? { alertEmail: incoming.alertEmail } : {}),
        category: incoming.category || 'Serviços Profissionais & B2B',
        subcategory: incoming.subcategory,
        ...(incoming.unitLabel ? { unitLabel: incoming.unitLabel } : {}),
        ...(incoming.publicPath ? { publicPath: incoming.publicPath } : {}),
        description: incoming.description,
        neighborhood: nh,
        city: incoming.city || 'Brasil',
        address: incoming.address || formatFallbackAddress(nh, incoming.city || 'Brasil', incoming.uf),
        ...(incoming.cep ? { cep: incoming.cep } : {}),
        ...(incoming.uf ? { uf: incoming.uf } : {}),
        ...(incoming.logradouro ? { logradouro: incoming.logradouro } : {}),
        ...(incoming.numero ? { numero: incoming.numero } : {}),
        ...(incoming.complemento ? { complemento: incoming.complemento } : {}),
        ...(incoming.bairro ? { bairro: incoming.bairro } : {}),
        whatsapp: incoming.whatsapp || '',
        ...(incoming.website ? { website: incoming.website } : {}),
        image: incoming.image || '',
        gallery: incoming.gallery,
        plan: incoming.plan || 'free',
        status: incoming.status || 'pending_review',
        featured: Boolean(incoming.featured),
        verified: Boolean(incoming.verified),
        rating: incoming.rating || 0,
        reviewsCount: incoming.reviewsCount || 0,
        joinedAt: formatFirestoreDatePtBr(incoming.createdAtIso),
        createdAtIso: incoming.createdAtIso || new Date(0).toISOString(),
        updatedAtIso: incoming.updatedAtIso || incoming.createdAtIso,
        source: 'local',
      });
    };

    // 1c. Merge persistent server mirror businesses
    for (const srvBiz of serverMirror.businesses) {
      mergeIncomingBiz(srvBiz as LocalBusinessRegistryEntry & { updatedAtIso?: string });
    }

    // 2. Merge local businesses registry
    for (const localBiz of readLocalBusinessesRegistry()) {
      mergeIncomingBiz(localBiz);
    }

    // 3. Also check legacy guiaponto_registered_business key from earlier registrations
    if (typeof window !== 'undefined') {
      try {
        const rawLegacy = window.localStorage.getItem('guiaponto_registered_business');
        if (rawLegacy) {
          const legacy = JSON.parse(rawLegacy) as Record<string, any>;
          const legacyName = String(legacy?.businessName || '').trim();
          const legacyId = legacyName ? sanitizeId(`biz-reg-${legacyName.slice(0, 20)}`) : '';
          if (
            legacyName &&
            legacyId &&
            !deletedBizSet.has(legacyId) &&
            !Array.from(merged.values()).some(
              (b) => b.name.trim().toLowerCase() === legacyName.toLowerCase()
            )
          ) {
            merged.set(legacyId, {
              id: legacyId,
              ownerId: user?.uid || 'local-merchant',
              name: legacyName,
              ownerName: String(legacy.ownerName || 'Proprietário'),
              document: String(legacy.document || 'Cadastro PF/MEI'),
              email: String(legacy.email || ''),
              category: String(legacy.category || 'Serviços Profissionais'),
              description: String(legacy.description || ''),
              neighborhood: String(legacy.neighborhood || ''),
              city: String(legacy.cityRegion || 'Brasil'),
              address: String(legacy.address || legacy.cityRegion || 'Brasil'),
              whatsapp: String(legacy.whatsapp || ''),
              plan: 'free',
              status: 'pending_review',
              featured: false,
              verified: false,
              rating: 0,
              reviewsCount: 0,
              joinedAt: 'Cadastro recente',
              createdAtIso: String(legacy.createdAt || new Date().toISOString()),
              source: 'local',
            });
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }

    const sorted = Array.from(merged.values()).sort((a, b) =>
      String(b.createdAtIso || '').localeCompare(String(a.createdAtIso || ''))
    );

    adminBusinessesCache = { data: sorted, fetchedAt: Date.now() };
    writeSnapshotCache(SNAPSHOT_ADMIN_BUSINESSES_KEY, sorted, 300, true);
    return sorted;
  })();

  adminBusinessesInFlight = run;
  try {
    return await run;
  } finally {
    adminBusinessesInFlight = null;
  }
}

export async function createBusinessAsAdmin(payload: {
  id?: string;
  name: string;
  unitLabel?: string;
  publicPath?: string;
  ownerName?: string;
  document?: string;
  email?: string;
  alertEmail?: string;
  category: string;
  subcategory?: string;
  neighborhood: string;
  city: string;
  address: string;
  cep?: string;
  uf?: string;
  logradouro?: string;
  numero?: string;
  complemento?: string;
  bairro?: string;
  whatsapp: string;
  description?: string;
  plan: 'free' | 'premium' | 'enterprise';
  featured?: boolean;
  verified?: boolean;
}): Promise<string> {
  const user = getVerifiedCurrentUser();
  const ownerId = user ? sanitizeId(user.uid) : 'admin-master';
  const businessId = payload.id ? sanitizeId(payload.id) : sanitizeId(`biz-admin-${Date.now()}`);

  const safeName = sanitizeWithMin(payload.name, 2, 140, 'Negócio Guiaponto');
  const safeUnitLabel = payload.unitLabel ? sanitizeText(payload.unitLabel, 100) : undefined;
  const safeCategory = sanitizeWithMin(payload.category, 2, 120, 'Serviços Profissionais & B2B');
  const safeSubcategory = payload.subcategory?.trim()
    ? sanitizeText(payload.subcategory, 120)
    : undefined;
  const safeCity = sanitizeWithMin(payload.city, 2, 100, 'Brasil');
  const safeNeighborhood = sanitizeText(payload.bairro ?? payload.neighborhood, 100);
  const safeCep = payload.cep ? sanitizeText(payload.cep, 12) : undefined;
  const safeUf = payload.uf ? sanitizeText(payload.uf, 4).toUpperCase() : undefined;
  const safeLogradouro = payload.logradouro ? sanitizeText(payload.logradouro, 160) : undefined;
  const safeNumero = payload.numero ? sanitizeText(payload.numero, 24) : undefined;
  const safeComplemento = payload.complemento ? sanitizeText(payload.complemento, 80) : undefined;
  const safeBairro = payload.bairro !== undefined ? sanitizeText(payload.bairro, 100) : safeNeighborhood || undefined;
  const safeAlertEmail = payload.alertEmail ? sanitizeText(payload.alertEmail, 180).toLowerCase() : undefined;
  const fallbackAddr = formatFallbackAddress(safeNeighborhood, safeCity, safeUf);
  const safeAddress = sanitizeWithMin(
    payload.address || fallbackAddr,
    3,
    240,
    fallbackAddr
  );
  const safeWhatsapp = sanitizeWithMin(payload.whatsapp, 8, 32, '(11) 90000-0000');
  const safeDescription = sanitizeWithMin(
    payload.description || `Negócio físico cadastrado no Guiaponto em ${fallbackAddr}.`,
    5,
    2000,
    `Negócio físico cadastrado no Guiaponto em ${safeCity}.`
  );
  const featured = Boolean(payload.featured ?? payload.plan !== 'free');
  const isVerified = Boolean(payload.verified);
  const resolvedStatus: UnifiedBusinessStatus = isVerified ? 'active' : 'pending_review';
  const nowIso = new Date().toISOString();

  const reservedPublicPath = await reserveExclusiveBusinessPathClient({
    businessId,
    name: safeName,
    city: safeCity,
    category: safeCategory,
    subcategory: safeSubcategory,
    unitLabel: safeUnitLabel,
    neighborhood: safeNeighborhood,
    bairro: safeBairro,
    logradouro: safeLogradouro,
    numero: safeNumero,
    preferredPublicPath: payload.publicPath,
  });

  const createdLocalBiz: LocalBusinessRegistryEntry = {
    id: businessId,
    ownerId,
    name: safeName,
    ...(safeUnitLabel ? { unitLabel: safeUnitLabel } : {}),
    ...(reservedPublicPath ? { publicPath: reservedPublicPath } : {}),
    ownerName: payload.ownerName?.trim() || 'Responsável',
    document: payload.document ? sanitizeText(payload.document, 32) : '',
    email: payload.email ? sanitizeText(payload.email, 180) : '',
    ...(safeAlertEmail ? { alertEmail: safeAlertEmail } : {}),
    category: safeCategory,
    ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
    description: safeDescription,
    city: safeCity,
    neighborhood: safeNeighborhood,
    address: safeAddress,
    ...(safeCep ? { cep: safeCep } : {}),
    ...(safeUf ? { uf: safeUf } : {}),
    ...(safeLogradouro ? { logradouro: safeLogradouro } : {}),
    ...(safeNumero ? { numero: safeNumero } : {}),
    ...(safeComplemento ? { complemento: safeComplemento } : {}),
    ...(safeBairro ? { bairro: safeBairro } : {}),
    whatsapp: safeWhatsapp,
    plan: payload.plan,
    status: resolvedStatus,
    featured,
    verified: isVerified,
    rating: 0,
    reviewsCount: 0,
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };

  upsertLocalBusinessRegistry(createdLocalBiz, { silent: true });

  if (!user || isFirestoreQuotaCooldownActive()) {
    await syncToServerRegistryMirror({
      action: 'upsertBusiness',
      business: createdLocalBiz,
    });
    adminBusinessesCache = null;
    dispatchGuiapontoSyncEvent('business');
    return businessId;
  }

  const path = `businesses/${businessId}`;
  try {
    await setDoc(doc(db, 'businesses', businessId), {
      ownerId,
      name: safeName,
      ...(safeUnitLabel ? { unitLabel: safeUnitLabel } : {}),
      ...(reservedPublicPath ? { publicPath: reservedPublicPath } : {}),
      category: safeCategory,
      ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
      description: safeDescription,
      city: safeCity,
      neighborhood: safeNeighborhood,
      address: safeAddress,
      ...(safeCep ? { cep: safeCep } : {}),
      ...(safeUf ? { uf: safeUf } : {}),
      ...(safeLogradouro ? { logradouro: safeLogradouro } : {}),
      ...(safeNumero ? { numero: safeNumero } : {}),
      ...(safeComplemento ? { complemento: safeComplemento } : {}),
      ...(safeBairro ? { bairro: safeBairro } : {}),
      ...(safeAlertEmail ? { alertEmail: safeAlertEmail } : {}),
      whatsapp: safeWhatsapp,
      plan: payload.plan,
      status: resolvedStatus,
      featured,
      verified: isVerified,
      rating: 0,
      reviewsCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await syncToServerRegistryMirror({
      action: 'upsertBusiness',
      business: createdLocalBiz,
    });
    adminBusinessesCache = null;
    dispatchGuiapontoSyncEvent('business');
    return businessId;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      await syncToServerRegistryMirror({
        action: 'upsertBusiness',
        business: createdLocalBiz,
      });
      adminBusinessesCache = null;
      dispatchGuiapontoSyncEvent('business');
      return businessId;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateBusinessAsAdmin(
  businessId: string,
  updates: Partial<{
    name: string;
    ownerName: string;
    document: string;
    email: string;
    alertEmail: string;
    category: string;
    subcategory: string;
    unitLabel: string;
    publicPath: string;
    city: string;
    neighborhood: string;
    address: string;
    cep: string;
    uf: string;
    logradouro: string;
    numero: string;
    complemento: string;
    bairro: string;
    whatsapp: string;
    website: string;
    description: string;
    image: string;
    gallery: string[];
    status: UnifiedBusinessStatus;
    verified: boolean;
    featured: boolean;
    plan: 'free' | 'premium' | 'enterprise';
  }>
): Promise<void> {
  const safeId = sanitizeId(businessId);
  const nowIso = new Date().toISOString();
  const sanitizedUpdates: Record<string, unknown> = { ...updates };

  if (typeof updates.name === 'string') {
    sanitizedUpdates.name = sanitizeWithMin(updates.name, 2, 140, 'Empresa Local');
  }
  if (typeof updates.ownerName === 'string') {
    sanitizedUpdates.ownerName = sanitizeText(updates.ownerName, 120) || 'Responsável';
  }
  if (typeof updates.document === 'string') {
    sanitizedUpdates.document = sanitizeText(updates.document, 32);
  }
  if (typeof updates.email === 'string') {
    sanitizedUpdates.email = sanitizeText(updates.email, 180);
  }
  if (updates.alertEmail !== undefined) {
    sanitizedUpdates.alertEmail = sanitizeText(updates.alertEmail, 180).toLowerCase();
  }
  if (typeof updates.category === 'string') {
    sanitizedUpdates.category = normalizeCategoryName(updates.category);
  }
  if (updates.unitLabel !== undefined) {
    sanitizedUpdates.unitLabel = sanitizeText(updates.unitLabel, 100);
  }
  if (updates.publicPath !== undefined) {
    sanitizedUpdates.publicPath = normalizePublicPath(updates.publicPath);
  }
  if (updates.subcategory !== undefined) {
    const cachedMatch = adminBusinessesCache?.data?.find((b) => b.id === safeId);
    const targetCat =
      (typeof sanitizedUpdates.category === 'string' && sanitizedUpdates.category) ||
      readLocalBusinessesRegistry().find((b) => b.id === safeId)?.category ||
      cachedMatch?.category ||
      '';
    const cleanSub = sanitizeSubcategoryForCategory(
      targetCat,
      updates.subcategory,
      getCatalogForSanitization()
    );
    sanitizedUpdates.subcategory = cleanSub ? sanitizeText(cleanSub, 120) : '';
  }
  if (typeof updates.city === 'string') {
    sanitizedUpdates.city = sanitizeWithMin(updates.city, 2, 100, 'Brasil');
  }
  if (updates.neighborhood !== undefined) {
    sanitizedUpdates.neighborhood = sanitizeText(updates.neighborhood, 100);
  }
  if (updates.bairro !== undefined) {
    sanitizedUpdates.bairro = sanitizeText(updates.bairro, 100);
    if (updates.neighborhood === undefined) {
      sanitizedUpdates.neighborhood = sanitizedUpdates.bairro;
    }
  }
  if (updates.cep !== undefined) {
    sanitizedUpdates.cep = sanitizeText(updates.cep, 12);
  }
  if (updates.uf !== undefined) {
    sanitizedUpdates.uf = sanitizeText(updates.uf, 4).toUpperCase();
  }
  if (updates.logradouro !== undefined) {
    sanitizedUpdates.logradouro = sanitizeText(updates.logradouro, 160);
  }
  if (updates.numero !== undefined) {
    sanitizedUpdates.numero = sanitizeText(updates.numero, 24);
  }
  if (updates.complemento !== undefined) {
    sanitizedUpdates.complemento = sanitizeText(updates.complemento, 80);
  }
  if (typeof updates.address === 'string') {
    sanitizedUpdates.address = sanitizeWithMin(updates.address, 3, 240, 'Endereço Local');
  }
  if (typeof updates.whatsapp === 'string') {
    sanitizedUpdates.whatsapp = sanitizeWithMin(updates.whatsapp, 8, 32, '(11) 99999-0000');
  }
  if (updates.website !== undefined) {
    sanitizedUpdates.website = normalizeOptionalWebsiteUrl(updates.website);
  }
  if (typeof updates.description === 'string') {
    sanitizedUpdates.description = sanitizeWithMin(
      updates.description,
      5,
      2000,
      'Empresa cadastrada no Guiaponto.'
    );
  }
  if (updates.image !== undefined) {
    sanitizedUpdates.image = sanitizeRemovableImageForFirestore(updates.image);
  }
  if (updates.gallery !== undefined) {
    sanitizedUpdates.gallery = sanitizeGalleryForFirestore(updates.gallery);
  }

  // Strictly build Firestore-allowed update keys (never write ownerName/document/email to /businesses)
  const firestoreUpdates: Record<string, unknown> = {};
  const allowedBusinessFirestoreKeys = new Set([
    'name',
    'category',
    'subcategory',
    'unitLabel',
    'publicPath',
    'city',
    'neighborhood',
    'address',
    'cep',
    'uf',
    'logradouro',
    'numero',
    'complemento',
    'bairro',
    'alertEmail',
    'whatsapp',
    'website',
    'description',
    'image',
    'gallery',
    'status',
    'verified',
    'featured',
    'plan',
  ]);
  for (const [k, v] of Object.entries(sanitizedUpdates)) {
    if (allowedBusinessFirestoreKeys.has(k) && v !== undefined) {
      firestoreUpdates[k] = v;
    }
  }

  // Build local/server mirror business record even when not yet in localStorage
  const localItems = readLocalBusinessesRegistry();
  const cachedBiz = adminBusinessesCache?.data?.find((b) => b.id === safeId);
  const localMatch = localItems.find((b) => b.id === safeId);
  const baseBiz: LocalBusinessRegistryEntry | null = localMatch
    ? localMatch
    : cachedBiz
    ? {
        id: cachedBiz.id,
        ownerId: cachedBiz.ownerId || 'admin-master',
        name: cachedBiz.name,
        ownerName: cachedBiz.ownerName,
        document: cachedBiz.document,
        email: cachedBiz.email,
        category: cachedBiz.category,
        subcategory: cachedBiz.subcategory,
        description: cachedBiz.description || '',
        city: cachedBiz.city,
        neighborhood: cachedBiz.neighborhood,
        address: cachedBiz.address,
        whatsapp: cachedBiz.whatsapp,
        website: cachedBiz.website,
        image: cachedBiz.image,
        gallery: cachedBiz.gallery,
        plan: cachedBiz.plan,
        status: cachedBiz.status,
        featured: cachedBiz.featured,
        verified: cachedBiz.verified,
        rating: cachedBiz.rating,
        reviewsCount: cachedBiz.reviewsCount,
        createdAtIso: cachedBiz.createdAtIso || new Date(0).toISOString(),
        updatedAtIso: nowIso,
      }
    : null;

  if (baseBiz && !sanitizedUpdates.publicPath && !baseBiz.publicPath) {
    const fallbackPath = await reserveExclusiveBusinessPathClient({
      businessId: safeId,
      name: String(sanitizedUpdates.name || baseBiz.name || ''),
      city: String(sanitizedUpdates.city || baseBiz.city || ''),
      category: String(sanitizedUpdates.category || baseBiz.category || ''),
      subcategory:
        typeof sanitizedUpdates.subcategory === 'string'
          ? sanitizedUpdates.subcategory
          : baseBiz.subcategory,
      unitLabel:
        typeof sanitizedUpdates.unitLabel === 'string'
          ? sanitizedUpdates.unitLabel
          : baseBiz.unitLabel,
      neighborhood: String(sanitizedUpdates.neighborhood || baseBiz.neighborhood || ''),
      bairro:
        typeof sanitizedUpdates.bairro === 'string'
          ? sanitizedUpdates.bairro
          : baseBiz.bairro,
      logradouro:
        typeof sanitizedUpdates.logradouro === 'string'
          ? sanitizedUpdates.logradouro
          : baseBiz.logradouro,
      numero:
        typeof sanitizedUpdates.numero === 'string'
          ? sanitizedUpdates.numero
          : baseBiz.numero,
    }).catch(() => '');
    if (fallbackPath) {
      sanitizedUpdates.publicPath = fallbackPath;
      firestoreUpdates.publicPath = fallbackPath;
    }
  }

  const updatedLocalBiz: LocalBusinessRegistryEntry | null = baseBiz
    ? {
        ...baseBiz,
        ...(sanitizedUpdates as Partial<LocalBusinessRegistryEntry>),
        ...(updates.subcategory !== undefined
          ? {
              subcategory:
                typeof sanitizedUpdates.subcategory === 'string' &&
                sanitizedUpdates.subcategory.trim()
                  ? sanitizedUpdates.subcategory
                  : undefined,
            }
          : {}),
        updatedAtIso: nowIso,
      }
    : null;

  if (updatedLocalBiz) {
    upsertLocalBusinessRegistry(updatedLocalBiz, { silent: true });
  }

  // Update matching local ads silently so linked ad reflects business edits without firing premature refresh
  const syncedAdsForMirror: FirestoreAdRecord[] = [];
  const shouldPropagateToAd =
    typeof sanitizedUpdates.name === 'string' ||
    typeof sanitizedUpdates.category === 'string' ||
    updates.subcategory !== undefined ||
    typeof sanitizedUpdates.city === 'string' ||
    typeof sanitizedUpdates.whatsapp === 'string' ||
    updates.website !== undefined ||
    typeof sanitizedUpdates.description === 'string' ||
    updates.image !== undefined ||
    updates.gallery !== undefined ||
    typeof updates.featured === 'boolean';

  if (shouldPropagateToAd) {
    const localAds = readLocalAdsRegistry();
    for (const ad of localAds) {
      const matchesBiz =
        ad.businessId === safeId ||
        (!ad.businessId && baseBiz && slugifySegment(ad.businessName) === slugifySegment(baseBiz.name));
      if (matchesBiz) {
        const nextAd: FirestoreAdRecord = {
          ...ad,
          ...(typeof sanitizedUpdates.name === 'string' ? { businessName: sanitizedUpdates.name } : {}),
          ...(typeof sanitizedUpdates.category === 'string'
            ? { category: sanitizedUpdates.category }
            : {}),
          ...(updates.subcategory !== undefined
            ? {
                subcategory:
                  typeof sanitizedUpdates.subcategory === 'string' &&
                  sanitizedUpdates.subcategory.trim()
                    ? sanitizedUpdates.subcategory
                    : undefined,
              }
            : {}),
          ...(typeof sanitizedUpdates.city === 'string' ? { city: sanitizedUpdates.city } : {}),
          ...(typeof sanitizedUpdates.whatsapp === 'string' &&
          !isPlaceholderWhatsApp(sanitizedUpdates.whatsapp)
            ? { whatsapp: sanitizedUpdates.whatsapp }
            : {}),
          ...(updates.website !== undefined
            ? { website: String(sanitizedUpdates.website || '') || undefined }
            : {}),
          ...(typeof sanitizedUpdates.description === 'string'
            ? { description: sanitizedUpdates.description }
            : {}),
          ...(updates.image !== undefined
            ? { image: String(sanitizedUpdates.image ?? '') }
            : {}),
          ...(updates.gallery !== undefined
            ? { gallery: sanitizedUpdates.gallery as string[] }
            : {}),
          ...(typeof updates.featured === 'boolean' ? { featured: updates.featured } : {}),
          updatedAtIso: nowIso,
        };
        upsertLocalAdRegistry(nextAd, { silent: true });
        syncedAdsForMirror.push(nextAd);
      }
    }
  }

  const user = getVerifiedCurrentUser();
  if (!user || isFirestoreQuotaCooldownActive()) {
    await syncToServerRegistryMirror({
      action: 'upsertBusiness',
      business: updatedLocalBiz || {
        id: safeId,
        ...(sanitizedUpdates as Partial<LocalBusinessRegistryEntry>),
        updatedAtIso: nowIso,
      },
    });
    for (const syncedAd of syncedAdsForMirror) {
      await syncToServerRegistryMirror({ action: 'upsertAd', ad: syncedAd });
    }
    adminBusinessesCache = null;
    adminAdsCache = null;
    dispatchGuiapontoSyncEvent('business');
    if (shouldPropagateToAd) dispatchGuiapontoSyncEvent('ad');
    return;
  }

  const path = `businesses/${safeId}`;
  try {
    const docRef = doc(db, 'businesses', safeId);
    const snap = await getDoc(docRef);
    if (snap.exists() && Object.keys(firestoreUpdates).length > 0) {
      const existingCat = String(snap.data()?.category || '');
      if (updates.subcategory !== undefined && !firestoreUpdates.category) {
        const cleanSub = sanitizeSubcategoryForCategory(
          existingCat,
          updates.subcategory,
          getCatalogForSanitization()
        );
        firestoreUpdates.subcategory = cleanSub ? sanitizeText(cleanSub, 120) : '';
      }

      await updateDoc(docRef, {
        ...firestoreUpdates,
        updatedAt: serverTimestamp(),
      });
    }

    if (shouldPropagateToAd) {
      try {
        const adsSnap = await getDocs(
          query(collection(db, 'ads'), where('businessId', '==', safeId), limit(15))
        );
        for (const adDoc of adsSnap.docs) {
          const adUpdate: Record<string, unknown> = { updatedAt: serverTimestamp() };
          if (typeof firestoreUpdates.name === 'string') {
            adUpdate.businessName = firestoreUpdates.name;
          }
          if (typeof firestoreUpdates.category === 'string') {
            adUpdate.category = firestoreUpdates.category;
          }
          if (updates.subcategory !== undefined) {
            adUpdate.subcategory = firestoreUpdates.subcategory || '';
          }
          if (typeof firestoreUpdates.city === 'string') {
            adUpdate.city = firestoreUpdates.city;
          }
          if (
            typeof firestoreUpdates.whatsapp === 'string' &&
            !isPlaceholderWhatsApp(firestoreUpdates.whatsapp)
          ) {
            adUpdate.whatsapp = firestoreUpdates.whatsapp;
          }
          if (typeof firestoreUpdates.website === 'string') {
            adUpdate.website = firestoreUpdates.website;
          }
          if (typeof firestoreUpdates.description === 'string') {
            adUpdate.description = firestoreUpdates.description;
          }
          if (updates.image !== undefined) {
            adUpdate.image = firestoreUpdates.image;
          }
          if (updates.gallery !== undefined) {
            adUpdate.gallery = firestoreUpdates.gallery;
          }
          if (typeof updates.featured === 'boolean') {
            adUpdate.featured = updates.featured;
          }
          await updateDoc(adDoc.ref, adUpdate);
        }
      } catch {
        // Non-fatal ad sync warning
      }
    }

    await syncToServerRegistryMirror({
      action: 'upsertBusiness',
      business: updatedLocalBiz || {
        id: safeId,
        ...(sanitizedUpdates as Partial<LocalBusinessRegistryEntry>),
        updatedAtIso: nowIso,
      },
    });
    for (const syncedAd of syncedAdsForMirror) {
      await syncToServerRegistryMirror({ action: 'upsertAd', ad: syncedAd });
    }

    adminBusinessesCache = null;
    adminAdsCache = null;
    dispatchGuiapontoSyncEvent('business');
    if (shouldPropagateToAd) dispatchGuiapontoSyncEvent('ad');
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      await syncToServerRegistryMirror({
        action: 'upsertBusiness',
        business: updatedLocalBiz || {
          id: safeId,
          ...(sanitizedUpdates as Partial<LocalBusinessRegistryEntry>),
          updatedAtIso: nowIso,
        },
      });
      adminBusinessesCache = null;
      adminAdsCache = null;
      dispatchGuiapontoSyncEvent('business');
      if (shouldPropagateToAd) dispatchGuiapontoSyncEvent('ad');
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface PersistedLandingServiceItem {
  id: string;
  name: string;
  description: string;
  price: string;
  highlight?: boolean;
}

export interface PersistedBusinessLandingConfig {
  businessId: string;
  heroHeadline?: string;
  heroSubtitle?: string;
  primaryCtaLabel?: string;
  responseTimeBadge?: string;
  promoEnabled: boolean;
  promoTitle?: string;
  promoDiscount?: string;
  promoCode?: string;
  promoValidity?: string;
  paymentMethodsText?: string;
  services: PersistedLandingServiceItem[];
}

export interface SaveBusinessLandingPageResult {
  persistedToFirestore: boolean;
  requiresAuth: boolean;
  quotaExceeded?: boolean;
  finalImage: string;
  finalGallery: string[];
  finalCategory?: string;
  finalSubcategory?: string;
}

export async function getBusinessLandingConfigFromFirestore(
  rawBusinessId: string
): Promise<PersistedBusinessLandingConfig | null> {
  const safeId = sanitizeId(rawBusinessId);
  if (!safeId) return null;

  // 0. Check SSR embedded landing config tag first (instant mobile hydration, zero read cost)
  if (typeof document !== 'undefined') {
    try {
      const ssrCfgEl = document.getElementById('guiaponto-ssr-landing-config');
      if (ssrCfgEl?.textContent) {
        const parsed = JSON.parse(ssrCfgEl.textContent) as PersistedBusinessLandingConfig;
        if (parsed && parsed.businessId === safeId) {
          return parsed;
        }
      }
    } catch {
      // Ignore malformed SSR landing config tag
    }
  }

  const skipDirectFirestore =
    isFirestoreQuotaCooldownActive() ||
    safeId.startsWith('biz-local-') ||
    safeId.startsWith('local-');

  if (!skipDirectFirestore) {
    const path = `landingConfigs/${safeId}`;
    try {
      const snap = await getDoc(doc(db, 'landingConfigs', safeId));
      if (snap.exists()) {
        const data = snap.data();

        let parsedServices: PersistedLandingServiceItem[] = [];
        if (typeof data.servicesJson === 'string' && data.servicesJson.trim()) {
          try {
            const rawList = JSON.parse(data.servicesJson);
            if (Array.isArray(rawList)) {
              parsedServices = rawList
                .filter((item) => item && typeof item.name === 'string' && item.name.trim())
                .map((item, idx) => ({
                  id: typeof item.id === 'string' && item.id.trim() ? item.id.trim() : `srv-${idx + 1}`,
                  name: String(item.name).trim(),
                  description: typeof item.description === 'string' ? item.description : '',
                  price: typeof item.price === 'string' && item.price.trim() ? item.price.trim() : 'Sob consulta',
                  highlight: Boolean(item.highlight),
                }));
            }
          } catch {
            parsedServices = [];
          }
        }

        return {
          businessId: safeId,
          heroHeadline: typeof data.heroHeadline === 'string' ? data.heroHeadline : undefined,
          heroSubtitle: typeof data.heroSubtitle === 'string' ? data.heroSubtitle : undefined,
          primaryCtaLabel: typeof data.primaryCtaLabel === 'string' ? data.primaryCtaLabel : undefined,
          responseTimeBadge: typeof data.responseTimeBadge === 'string' ? data.responseTimeBadge : undefined,
          promoEnabled: Boolean(data.promoEnabled),
          promoTitle: typeof data.promoTitle === 'string' ? data.promoTitle : undefined,
          promoDiscount: typeof data.promoDiscount === 'string' ? data.promoDiscount : undefined,
          promoCode: typeof data.promoCode === 'string' ? data.promoCode : undefined,
          promoValidity: typeof data.promoValidity === 'string' ? data.promoValidity : undefined,
          paymentMethodsText:
            typeof data.paymentMethodsText === 'string' ? data.paymentMethodsText : undefined,
          services: parsedServices,
        };
      }
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else if (String((error as { code?: string })?.code || '') === 'permission-denied') {
        handleFirestoreError(error, OperationType.GET, path);
      }
    }
  }

  // Fallback to persistent server mirror API (captures edits on biz-local-* or during quota exhaustion)
  if (typeof window !== 'undefined') {
    try {
      const res = await fetch(`/api/public/landing-config/${encodeURIComponent(safeId)}`, {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const body = (await res.json()) as { landingConfig?: PersistedBusinessLandingConfig | null };
        if (body?.landingConfig && body.landingConfig.businessId === safeId) {
          return body.landingConfig;
        }
      }
    } catch {
      // Non-fatal fallback
    }
  }

  return null;
}

/**
 * Persists changes from the Landing Page Editor (single cover/gallery photo,
 * optional description/whatsapp, plus coupon/services/hero config) to both local
 * registries and Firestore (/businesses + /ads + /landingConfigs), enforcing the
 * strict 1-photo limit.
 */
export async function saveBusinessLandingPageChanges(params: {
  businessId: string;
  businessName: string;
  image: string;
  gallery: string[];
  category?: string;
  subcategory?: string;
  description?: string;
  whatsapp?: string;
  website?: string;
  businessSnapshot?: DirectoryBusiness;
  landingConfig?: Omit<PersistedBusinessLandingConfig, 'businessId'>;
}): Promise<SaveBusinessLandingPageResult> {
  const safeId = sanitizeId(params.businessId);
  const safeImageCandidate = sanitizeRemovableImageForFirestore(params.image);
  const sanitizedGalleryList = (Array.isArray(params.gallery) ? params.gallery : [])
    .map((url) => sanitizeRemovableImageForFirestore(url))
    .filter(Boolean)
    .slice(0, 1);

  const finalImage = safeImageCandidate || sanitizedGalleryList[0] || '';
  const finalGallery =
    sanitizedGalleryList.length > 0
      ? sanitizedGalleryList.slice(0, 1)
      : finalImage
      ? [finalImage]
      : [];

  const normBizName = slugifySegment(params.businessName);
  const safeWhatsapp =
    params.whatsapp && !isPlaceholderWhatsApp(params.whatsapp)
      ? sanitizeText(params.whatsapp, 32)
      : undefined;
  const safeWebsite =
    params.website !== undefined ? normalizeOptionalWebsiteUrl(params.website) : undefined;

  const safeCategory = params.category
    ? normalizeCategoryName(params.category)
    : params.businessSnapshot?.category
    ? normalizeCategoryName(params.businessSnapshot.category)
    : undefined;
  const safeSubcategory =
    params.subcategory !== undefined
      ? sanitizeSubcategoryForCategory(
          safeCategory,
          params.subcategory,
          getCatalogForSanitization()
        ) || ''
      : undefined;

  // 1. Always persist immediately in local business & ad registries
  try {
    const localBusinesses = readLocalBusinessesRegistry();
    const existingLocal =
      localBusinesses.find((b) => b.id === safeId) ||
      (normBizName
        ? localBusinesses.find((b) => !b.id && slugifySegment(b.name) === normBizName)
        : undefined);
    if (existingLocal) {
      const targetCat = safeCategory || existingLocal.category;
      const nextSub =
        safeSubcategory !== undefined
          ? safeSubcategory
          : sanitizeSubcategoryForCategory(
              targetCat,
              existingLocal.subcategory,
              getCatalogForSanitization()
            ) || '';
      upsertLocalBusinessRegistry({
        ...existingLocal,
        ...(safeCategory ? { category: safeCategory } : {}),
        subcategory: nextSub || undefined,
        image: finalImage,
        gallery: finalGallery,
        ...(params.description && params.description.trim().length >= 5
          ? { description: sanitizeText(params.description, 2000) }
          : {}),
        ...(safeWhatsapp && safeWhatsapp.length >= 8 ? { whatsapp: safeWhatsapp } : {}),
        ...(safeWebsite !== undefined ? { website: safeWebsite || undefined } : {}),
      });
    } else if (params.businessSnapshot) {
      const snap = params.businessSnapshot;
      const resolvedCat = safeCategory || sanitizeWithMin(snap.category, 2, 100, 'Serviços Profissionais & B2B');
      const resolvedSub =
        safeSubcategory !== undefined
          ? safeSubcategory
          : sanitizeSubcategoryForCategory(resolvedCat, snap.subcategory, getCatalogForSanitization()) || '';
      upsertLocalBusinessRegistry({
        id: safeId,
        ownerId: 'local-merchant',
        name: sanitizeWithMin(snap.name, 2, 140, 'Empresa Local'),
        category: resolvedCat,
        subcategory: resolvedSub ? sanitizeText(resolvedSub, 100) : undefined,
        description: sanitizeWithMin(
          params.description || snap.description,
          5,
          2000,
          'Empresa cadastrada no Guiaponto.'
        ),
        city: sanitizeWithMin(snap.city, 2, 100, 'Brasil'),
        neighborhood: sanitizeText(snap.neighborhood, 100),
        address: sanitizeWithMin(
          snap.address,
          3,
          240,
          formatFallbackAddress(snap.neighborhood || '', snap.city || 'Brasil', snap.state)
        ),
        whatsapp: sanitizeWithMin(
          safeWhatsapp || snap.whatsapp || snap.phone,
          8,
          32,
          '(11) 99999-0000'
        ),
        phone: snap.phone ? sanitizeText(snap.phone, 32) : undefined,
        ...(safeWebsite !== undefined
          ? { website: safeWebsite || undefined }
          : snap.website
          ? { website: normalizeOptionalWebsiteUrl(snap.website) || undefined }
          : {}),
        openingHours: snap.openingHours ? sanitizeText(snap.openingHours, 140) : undefined,
        image: finalImage,
        gallery: finalGallery,
        plan: 'free',
        status: 'active',
        featured: Boolean(snap.featured),
        verified: Boolean(snap.verified),
        rating: typeof snap.rating === 'number' ? snap.rating : 0,
        reviewsCount: typeof snap.reviewsCount === 'number' ? snap.reviewsCount : 0,
        createdAtIso: new Date().toISOString(),
      });
    }

    // Update any matching local ad registry records so Directory & Admin ads stay aligned
    const localAds = readLocalAdsRegistry();
    for (const ad of localAds) {
      const matchesAd =
        (ad.businessId && ad.businessId === safeId) ||
        (!ad.businessId &&
          normBizName &&
          (slugifySegment(ad.businessName) === normBizName ||
            slugifySegment(ad.title) === normBizName));
      if (matchesAd) {
        upsertLocalAdRegistry({
          ...ad,
          ...(safeCategory ? { category: safeCategory } : {}),
          ...(safeSubcategory !== undefined
            ? { subcategory: safeSubcategory || undefined }
            : {}),
          ...(safeWebsite !== undefined ? { website: safeWebsite || undefined } : {}),
          image: finalImage,
          gallery: finalGallery,
        });
      }
    }

    // Remove stale snapshot entries that might hold the old photo or category/subcategory
    purgeFromSnapshotCache<DirectoryBusiness>(
      SNAPSHOT_PUBLIC_DIRECTORY_KEY,
      (item) => item.id === safeId
    );
  } catch {
    // Non-fatal local storage update
  }

  // Mirror business updates & landing page config to persistent server registry IMMEDIATELY
  if (params.landingConfig) {
    const cfg = params.landingConfig;
    const mirroredServices = (Array.isArray(cfg.services) ? cfg.services : [])
      .slice(0, 1)
      .map((srv, idx) => ({
        id: sanitizeText(srv.id || `srv-${idx + 1}`, 60),
        name: sanitizeText(srv.name, 140),
        description: sanitizeText(srv.description, 320),
        price: sanitizeText(srv.price || 'Sob consulta', 60) || 'Sob consulta',
        highlight: Boolean(srv.highlight),
      }))
      .filter((srv) => srv.name.length > 0);

    void syncToServerRegistryMirror({
      action: 'upsertLandingConfig',
      landingConfig: {
        businessId: safeId,
        heroHeadline: sanitizeText(cfg.heroHeadline, 220),
        heroSubtitle: sanitizeText(cfg.heroSubtitle, 2000),
        primaryCtaLabel: sanitizeText(cfg.primaryCtaLabel, 80),
        responseTimeBadge: sanitizeText(cfg.responseTimeBadge, 100),
        promoEnabled: Boolean(cfg.promoEnabled),
        promoTitle: sanitizeText(cfg.promoTitle, 160),
        promoDiscount: sanitizeText(cfg.promoDiscount, 160),
        promoCode: sanitizeText(cfg.promoCode, 40),
        promoValidity: sanitizeText(cfg.promoValidity, 160),
        paymentMethodsText: sanitizeText(cfg.paymentMethodsText, 400),
        services: mirroredServices,
      },
    });
  }

  const syncedLocalBiz = readLocalBusinessesRegistry().find((b) => b.id === safeId);
  if (syncedLocalBiz) {
    void syncToServerRegistryMirror({
      action: 'upsertBusiness',
      business: syncedLocalBiz,
    });
  }

  const user = getVerifiedCurrentUser();
  if (!user || isFirestoreQuotaCooldownActive()) {
    const quotaActive = Boolean(user && isFirestoreQuotaCooldownActive());
    dispatchGuiapontoSyncEvent('business');
    dispatchGuiapontoSyncEvent('ad');
    return {
      persistedToFirestore: false,
      requiresAuth: !user,
      quotaExceeded: quotaActive,
      finalImage,
      finalGallery,
      finalCategory: safeCategory,
      finalSubcategory: safeSubcategory,
    };
  }

  const path = `businesses/${safeId}`;
  try {
    const bizRef = doc(db, 'businesses', safeId);
    let targetRef = bizRef;
    let existingSnap = await getDoc(bizRef);

    // Fallback lookup by exact business name if the passed ID differed
    if (!existingSnap.exists() && params.businessName.trim()) {
      const byNameSnap = await getDocs(
        query(
          collection(db, 'businesses'),
          where('name', '==', params.businessName.trim()),
          limit(1)
        )
      );
      if (!byNameSnap.empty) {
        targetRef = byNameSnap.docs[0].ref;
        existingSnap = byNameSnap.docs[0];
      }
    }

    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      const targetCat = safeCategory || String(existingData?.category || '');
      const updatePayload: Record<string, unknown> = {
        image: finalImage,
        gallery: finalGallery,
        updatedAt: serverTimestamp(),
      };
      if (safeCategory) {
        updatePayload.category = safeCategory;
      }
      if (safeSubcategory !== undefined) {
        updatePayload.subcategory = safeSubcategory ? sanitizeText(safeSubcategory, 120) : '';
      } else if (safeCategory && typeof existingData?.subcategory === 'string' && existingData.subcategory) {
        const cleaned = sanitizeSubcategoryForCategory(
          targetCat,
          existingData.subcategory,
          getCatalogForSanitization()
        );
        if (!cleaned) {
          updatePayload.subcategory = '';
        }
      }
      if (params.description && params.description.trim().length >= 5) {
        updatePayload.description = sanitizeText(params.description, 2000);
      }
      if (safeWhatsapp && safeWhatsapp.length >= 8) {
        updatePayload.whatsapp = safeWhatsapp;
      }
      if (safeWebsite !== undefined) {
        updatePayload.website = safeWebsite;
      }
      await updateDoc(targetRef, updatePayload);
    } else if (params.businessSnapshot) {
      const snap = params.businessSnapshot;
      const safeNeighborhood = sanitizeText(snap.neighborhood, 100);
      const safeCity = sanitizeWithMin(snap.city, 2, 100, 'Brasil');
      const safeAddress = sanitizeWithMin(
        snap.address,
        3,
        240,
        formatFallbackAddress(safeNeighborhood, safeCity, snap.state)
      );
      const resolvedCat = safeCategory || sanitizeWithMin(snap.category, 2, 120, 'Serviços Profissionais & B2B');
      const resolvedSub =
        safeSubcategory !== undefined
          ? safeSubcategory
          : sanitizeSubcategoryForCategory(resolvedCat, snap.subcategory, getCatalogForSanitization()) || '';
      const resolvedWebsite =
        safeWebsite !== undefined ? safeWebsite : normalizeOptionalWebsiteUrl(snap.website);
      const createPayload: Record<string, unknown> = {
        ownerId: sanitizeId(user.uid),
        name: sanitizeWithMin(snap.name, 2, 140, 'Empresa Local'),
        category: resolvedCat,
        ...(resolvedSub ? { subcategory: sanitizeText(resolvedSub, 120) } : {}),
        description: sanitizeWithMin(
          params.description || snap.description,
          5,
          2000,
          'Empresa cadastrada no Guiaponto.'
        ),
        city: safeCity,
        neighborhood: safeNeighborhood,
        address: safeAddress,
        whatsapp: sanitizeWithMin(
          safeWhatsapp || snap.whatsapp || snap.phone,
          8,
          32,
          '(11) 99999-0000'
        ),
        ...(snap.phone ? { phone: sanitizeText(snap.phone, 32) } : {}),
        ...(resolvedWebsite ? { website: resolvedWebsite } : {}),
        ...(snap.openingHours ? { openingHours: sanitizeText(snap.openingHours, 140) } : {}),
        image: finalImage,
        gallery: finalGallery,
        plan: 'free',
        status: 'active',
        featured: Boolean(snap.featured),
        verified: Boolean(snap.verified),
        rating:
          typeof snap.rating === 'number' && Number.isFinite(snap.rating)
            ? Math.min(5, Math.max(0, snap.rating))
            : 0,
        reviewsCount:
          typeof snap.reviewsCount === 'number' && Number.isInteger(snap.reviewsCount)
            ? Math.max(0, snap.reviewsCount)
            : 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(targetRef, createPayload);
    }

    // Persist Landing Page coupon, services, payment text, and hero texts in /landingConfigs/{safeId}
    if (params.landingConfig) {
      const cfg = params.landingConfig;
      const cleanServices = (Array.isArray(cfg.services) ? cfg.services : [])
        .slice(0, 1)
        .map((srv, idx) => ({
          id: sanitizeText(srv.id || `srv-${idx + 1}`, 60),
          name: sanitizeText(srv.name, 140),
          description: sanitizeText(srv.description, 320),
          price: sanitizeText(srv.price || 'Sob consulta', 60) || 'Sob consulta',
          highlight: Boolean(srv.highlight),
        }))
        .filter((srv) => srv.name.length > 0);

      let servicesJson = JSON.stringify(cleanServices);
      if (servicesJson.length > 11800) {
        servicesJson = JSON.stringify(cleanServices.slice(0, 1));
      }

      const configPath = `landingConfigs/${safeId}`;
      const configRef = doc(db, 'landingConfigs', safeId);
      const uidSafe = sanitizeId(user.uid);
      const configFields: Record<string, unknown> = {
        heroHeadline: sanitizeText(cfg.heroHeadline, 220),
        heroSubtitle: sanitizeText(cfg.heroSubtitle, 2000),
        primaryCtaLabel: sanitizeText(cfg.primaryCtaLabel, 80),
        responseTimeBadge: sanitizeText(cfg.responseTimeBadge, 100),
        promoEnabled: Boolean(cfg.promoEnabled),
        promoTitle: sanitizeText(cfg.promoTitle, 160),
        promoDiscount: sanitizeText(cfg.promoDiscount, 160),
        promoCode: sanitizeText(cfg.promoCode, 40),
        promoValidity: sanitizeText(cfg.promoValidity, 160),
        paymentMethodsText: sanitizeText(cfg.paymentMethodsText, 400),
        servicesJson,
        updatedByUid: uidSafe,
        updatedAt: serverTimestamp(),
      };

      try {
        const existingCfg = await getDoc(configRef);
        if (existingCfg.exists()) {
          await updateDoc(configRef, configFields);
        } else {
          await setDoc(configRef, {
            businessId: safeId,
            ...configFields,
            createdAt: serverTimestamp(),
          });
        }
      } catch (cfgErr) {
        if (isFirestoreQuotaError(cfgErr)) {
          markFirestoreQuotaExceeded();
          invalidateVerifiedWhatsAppCache(safeId);
          dispatchGuiapontoSyncEvent('business');
          dispatchGuiapontoSyncEvent('ad');
          return {
            persistedToFirestore: false,
            requiresAuth: false,
            quotaExceeded: true,
            finalImage,
            finalGallery,
            finalCategory: safeCategory,
            finalSubcategory: safeSubcategory,
          };
        }
        handleFirestoreError(cfgErr, OperationType.WRITE, configPath);
      }
    }

    // Sync any linked Firestore /ads docs so directory & public route enrichment stay consistent
    try {
      const adsByBizId = await getDocs(
        query(collection(db, 'ads'), where('businessId', '==', safeId), limit(10))
      );
      const adDocRefs = new Map<string, (typeof adsByBizId.docs)[number]['ref']>();
      for (const d of adsByBizId.docs) {
        adDocRefs.set(d.id, d.ref);
      }

      if (params.businessName.trim()) {
        const adsByBizName = await getDocs(
          query(
            collection(db, 'ads'),
            where('businessName', '==', params.businessName.trim()),
            limit(10)
          )
        );
        for (const d of adsByBizName.docs) {
          adDocRefs.set(d.id, d.ref);
        }
      }

      for (const ref of adDocRefs.values()) {
        const adUpdate: Record<string, unknown> = {
          image: finalImage,
          gallery: finalGallery,
          updatedAt: serverTimestamp(),
        };
        if (safeCategory) adUpdate.category = safeCategory;
        if (safeSubcategory !== undefined) adUpdate.subcategory = safeSubcategory || '';
        if (safeWebsite !== undefined) adUpdate.website = safeWebsite;
        await updateDoc(ref, adUpdate);
      }
    } catch (adSyncErr) {
      console.warn('[saveBusinessLandingPageChanges] Non-fatal ad sync warning:', adSyncErr);
    }

    invalidateVerifiedWhatsAppCache(safeId);
    dispatchGuiapontoSyncEvent('business');
    dispatchGuiapontoSyncEvent('ad');
    return {
      persistedToFirestore: true,
      requiresAuth: false,
      quotaExceeded: false,
      finalImage,
      finalGallery,
      finalCategory: safeCategory,
      finalSubcategory: safeSubcategory,
    };
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      invalidateVerifiedWhatsAppCache(safeId);
      dispatchGuiapontoSyncEvent('business');
      dispatchGuiapontoSyncEvent('ad');
      return {
        persistedToFirestore: false,
        requiresAuth: false,
        quotaExceeded: true,
        finalImage,
        finalGallery,
        finalCategory: safeCategory,
        finalSubcategory: safeSubcategory,
      };
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function clearLegacyLocalBusinessIfMatches(businessId: string, businessName?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const rawLegacy = window.localStorage.getItem('guiaponto_registered_business');
    if (rawLegacy) {
      const legacy = JSON.parse(rawLegacy) as Record<string, any>;
      const legacyName = String(legacy?.businessName || '').trim();
      const legacyId = legacyName ? sanitizeId(`biz-reg-${legacyName.slice(0, 20)}`) : '';
      const nameMatch =
        businessName &&
        legacyName &&
        legacyName.toLowerCase() === businessName.trim().toLowerCase();
      if (legacyId === businessId || nameMatch) {
        window.localStorage.removeItem('guiaponto_registered_business');
        window.localStorage.removeItem('guiaponto_first_ad');
      }
    }
  } catch {
    // Ignore storage error
  }
}

function clearLegacyLocalFirstAdIfMatches(adId: string, title?: string): void {
  if (typeof window === 'undefined') return;
  try {
    const rawFirstAd = window.localStorage.getItem('guiaponto_first_ad');
    if (rawFirstAd) {
      const firstAd = JSON.parse(rawFirstAd) as Record<string, any>;
      const firstTitle = String(firstAd?.title || '').trim();
      const legacyAdId = firstTitle ? sanitizeId(`ad-first-${firstTitle.slice(0, 20)}`) : '';
      const titleMatch =
        title && firstTitle && firstTitle.toLowerCase() === title.trim().toLowerCase();
      if (legacyAdId === adId || titleMatch) {
        window.localStorage.removeItem('guiaponto_first_ad');
      }
    }
  } catch {
    // Ignore storage error
  }
}

export async function deleteBusinessAsAdmin(
  businessId: string,
  businessName?: string
): Promise<void> {
  const rawId = String(businessId || '').trim();
  if (!rawId) return;

  const user = getVerifiedCurrentUser();
  const isLocalOnlyId = rawId.startsWith('biz-reg-');

  if (!user && !isLocalOnlyId) {
    throw new Error(
      'Sessão de administrador não verificada no Firebase. Faça login novamente com sua conta Admin para excluir no banco de dados.'
    );
  }

  const deletedAdIds = new Set<string>();
  const syntheticAdId = sanitizeId(`ad-biz-${rawId}`);
  deletedAdIds.add(syntheticAdId);
  sessionDeletedAdIds.add(syntheticAdId);

  // Sync server tombstone immediately so deleted entity does not resurface across sessions
  await syncToServerRegistryMirror({
    action: 'deleteBusiness',
    businessId: rawId,
    businessName: businessName?.trim(),
  });
  await syncToServerRegistryMirror({
    action: 'deleteAd',
    adId: syntheticAdId,
    businessId: rawId,
  });

  // 1. Delete from Cloud Firestore FIRST (before dispatching any sync event!)
  if (user && !isLocalOnlyId && !isFirestoreQuotaCooldownActive()) {
    try {
      await deleteDoc(doc(db, 'landingConfigs', rawId));
    } catch {
      // LandingConfig may not exist
    }
    const path = `businesses/${rawId}`;
    try {
      await deleteDoc(doc(db, 'businesses', rawId));
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    }

    // 2. Cascade-delete all linked /ads documents in Firestore so deleted companies never leave orphan ads
    try {
      const byBizIdSnap = await getDocs(
        query(collection(db, 'ads'), where('businessId', '==', rawId), limit(50))
      );
      for (const d of byBizIdSnap.docs) {
        deletedAdIds.add(d.id);
        sessionDeletedAdIds.add(d.id);
      }
      await Promise.all(byBizIdSnap.docs.map((d) => deleteDoc(d.ref)));
    } catch (err) {
      console.warn('[deleteBusinessAsAdmin] Non-fatal cascade ads by businessId warning:', err);
    }

    try {
      await deleteDoc(doc(db, 'ads', syntheticAdId));
    } catch {
      // Synthetic ad doc may not exist; safe to ignore
    }

    if (businessName && businessName.trim()) {
      try {
        const byNameSnap = await getDocs(
          query(collection(db, 'ads'), where('businessName', '==', businessName.trim()), limit(50))
        );
        const matchingDocs = byNameSnap.docs.filter((d) => {
          const bid = d.data()?.businessId;
          return !bid || bid === rawId;
        });
        for (const d of matchingDocs) {
          deletedAdIds.add(d.id);
          sessionDeletedAdIds.add(d.id);
        }
        await Promise.all(matchingDocs.map((d) => deleteDoc(d.ref)));
      } catch (err) {
        console.warn('[deleteBusinessAsAdmin] Non-fatal cascade ads by name warning:', err);
      }
    }
  }

  // Also sync deleteAd for all collected ad IDs to server mirror
  for (const adId of deletedAdIds) {
    sessionDeletedAdIds.add(adId);
    removeLocalAdRegistry(adId, true);
    void syncToServerRegistryMirror({ action: 'deleteAd', adId, businessId: rawId }).catch(() => {});
  }

  // 3. Clean local & snapshot caches silently so deleted items cannot be resurrected from localStorage
  removeLocalBusinessRegistry(rawId, true);
  clearLegacyLocalBusinessIfMatches(rawId, businessName);
  purgeFromSnapshotCache<AdminBusinessFirestoreRecord>(
    SNAPSHOT_ADMIN_BUSINESSES_KEY,
    (b) => b.id === rawId
  );
  purgeFromSnapshotCache<FirestoreAdRecord>(
    SNAPSHOT_ADMIN_ADS_KEY,
    (a) =>
      deletedAdIds.has(a.id) ||
      a.businessId === rawId ||
      a.id === syntheticAdId ||
      Boolean(
        businessName &&
          businessName.trim() &&
          !a.businessId &&
          a.businessName.trim().toLowerCase() === businessName.trim().toLowerCase()
      )
  );
  purgeFromSnapshotCache<DirectoryBusiness>(
    SNAPSHOT_PUBLIC_DIRECTORY_KEY,
    (b) => b.id === rawId
  );
  try {
    const localAds = readLocalAdsRegistry();
    const normTargetName = (businessName || '').trim().toLowerCase();
    const remainingAds = localAds.filter((a) => {
      if (deletedAdIds.has(a.id)) return false;
      if (a.businessId && a.businessId === rawId) return false;
      if (a.id === syntheticAdId) return false;
      if (
        normTargetName &&
        !a.businessId &&
        a.businessName.trim().toLowerCase() === normTargetName
      ) {
        return false;
      }
      return true;
    });
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(remainingAds));
    }
  } catch {
    // Ignore storage error
  }

  // 4. Invalidate read caches & notify listeners ONLY AFTER Firestore deletion has completed
  invalidateFirestoreReadCaches('all');
  dispatchGuiapontoSyncEvent('business');
  dispatchGuiapontoSyncEvent('ad');
}

/**
 * Merges two duplicate business units into a single canonical registration.
 * Consolidates the chosen primary subcategory/category, merges photos/data,
 * re-links associated ads, and deletes the duplicate document cleanly.
 */
export async function mergeDuplicateBusinessesAsAdmin(options: {
  canonicalBusinessId: string;
  duplicateBusinessId: string;
  preferredSubcategory?: string;
  preferredCategory?: string;
  duplicateBusinessName?: string;
}): Promise<void> {
  const { canonicalBusinessId, duplicateBusinessId, preferredSubcategory, preferredCategory, duplicateBusinessName } = options;
  if (!canonicalBusinessId || !duplicateBusinessId || canonicalBusinessId === duplicateBusinessId) {
    throw new Error('IDs inválidos para união de cadastros.');
  }

  // 1. Invalidate caches and retrieve records
  const allBiz = await getAllBusinessesForAdmin(true);
  const canonical = allBiz.find((b) => b.id === canonicalBusinessId);
  const duplicate = allBiz.find((b) => b.id === duplicateBusinessId);

  if (!canonical || !duplicate) {
    throw new Error('Um ou ambos os cadastros não foram encontrados no banco.');
  }

  // 2. Prepare merged payload for canonical record without losing complementary data
  const finalCategory = preferredCategory || canonical.category || duplicate.category;
  const finalSubcategory = preferredSubcategory || duplicate.subcategory || canonical.subcategory;

  const mergedGallery = Array.from(
    new Set([...(canonical.gallery || []), ...(duplicate.gallery || [])])
  ).slice(0, 6);

  const mergedVerified = Boolean(canonical.verified || duplicate.verified);
  const mergedStatus: UnifiedBusinessStatus =
    canonical.status === 'active' || duplicate.status === 'active'
      ? 'active'
      : canonical.status;

  await updateBusinessAsAdmin(canonicalBusinessId, {
    category: finalCategory,
    subcategory: finalSubcategory,
    email: canonical.email || duplicate.email,
    alertEmail: canonical.alertEmail || duplicate.alertEmail || canonical.email || duplicate.email,
    ownerName:
      canonical.ownerName && canonical.ownerName !== 'Empreendedor'
        ? canonical.ownerName
        : duplicate.ownerName || canonical.ownerName,
    document: canonical.document || duplicate.document,
    whatsapp: canonical.whatsapp || duplicate.whatsapp,
    website: canonical.website || duplicate.website,
    description:
      (canonical.description || '').length >= (duplicate.description || '').length
        ? canonical.description
        : duplicate.description,
    image: canonical.image || duplicate.image,
    cep: (canonical as any).cep || (duplicate as any).cep,
    uf: (canonical as any).uf || (duplicate as any).uf,
    logradouro: (canonical as any).logradouro || (duplicate as any).logradouro,
    numero: (canonical as any).numero || (duplicate as any).numero,
    complemento: (canonical as any).complemento || (duplicate as any).complemento,
    bairro: (canonical as any).bairro || (duplicate as any).bairro,
    gallery: mergedGallery.length > 0 ? mergedGallery : undefined,
    verified: mergedVerified,
    status: mergedStatus,
    featured: Boolean(canonical.featured || duplicate.featured),
  });

  // 3. Re-link any ads pointing to duplicateBusinessId (Firestore + local/mirror) to point to canonicalBusinessId
  const user = getVerifiedCurrentUser();
  if (user && !isFirestoreQuotaCooldownActive()) {
    try {
      const adsSnap = await getDocs(
        query(collection(db, 'ads'), where('businessId', '==', duplicateBusinessId), limit(50))
      );
      for (const adDoc of adsSnap.docs) {
        await updateDoc(adDoc.ref, {
          businessId: canonicalBusinessId,
          category: finalCategory,
          subcategory: finalSubcategory,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      console.warn('[mergeDuplicateBusinessesAsAdmin] Re-linking ads warning:', err);
    }
  }

  try {
    const localAds = readLocalAdsRegistry().filter((a) => a.businessId === duplicateBusinessId);
    for (const ad of localAds) {
      await updateAdAsAdmin(ad.id, {
        businessId: canonicalBusinessId,
        category: finalCategory,
        subcategory: finalSubcategory,
        skipBusinessStatusSync: true,
      });
    }
  } catch (err) {
    console.warn('[mergeDuplicateBusinessesAsAdmin] Local ads re-link warning:', err);
  }

  // 4. Delete the duplicate record safely
  await deleteBusinessAsAdmin(duplicateBusinessId, duplicateBusinessName || duplicate.name);

  invalidateFirestoreReadCaches('all');
  dispatchGuiapontoSyncEvent('business');
  dispatchGuiapontoSyncEvent('ad');
}

/**
 * Removes ONLY the ad of a company, keeping the company profile and ficha intact
 * so the business remains registered and the merchant can create a new ad.
 */
export async function deleteCompanyAdAsAdmin(
  businessId: string,
  businessName?: string,
  adId?: string
): Promise<void> {
  const rawBizId = String(businessId || '').trim();
  const rawAdId = String(adId || '').trim();
  if (!rawBizId && !rawAdId) return;

  const user = getVerifiedCurrentUser();
  const isLocalOnly = rawBizId.startsWith('biz-reg-') || rawAdId.startsWith('ad-reg-');

  if (!user && !isLocalOnly) {
    throw new Error(
      'Sessão de administrador não verificada no Firebase. Faça login novamente com sua conta Admin para excluir no banco de dados.'
    );
  }

  const deletedAdIds = new Set<string>();
  const syntheticAdId = rawBizId ? sanitizeId(`ad-biz-${rawBizId}`) : '';
  if (syntheticAdId) {
    deletedAdIds.add(syntheticAdId);
    sessionDeletedAdIds.add(syntheticAdId);
  }
  if (rawAdId) {
    deletedAdIds.add(rawAdId);
    sessionDeletedAdIds.add(rawAdId);
  }

  // 1. Delete matching /ads documents from Firestore
  if (user && !isLocalOnly && !isFirestoreQuotaCooldownActive()) {
    if (rawAdId) {
      try {
        await deleteDoc(doc(db, 'ads', rawAdId));
      } catch (err) {
        console.warn('[deleteCompanyAdAsAdmin] Non-fatal delete ad by id warning:', err);
      }
    }

    if (rawBizId) {
      try {
        const byBizIdSnap = await getDocs(
          query(collection(db, 'ads'), where('businessId', '==', rawBizId), limit(50))
        );
        for (const d of byBizIdSnap.docs) {
          deletedAdIds.add(d.id);
          sessionDeletedAdIds.add(d.id);
        }
        await Promise.all(byBizIdSnap.docs.map((d) => deleteDoc(d.ref)));
      } catch (err) {
        console.warn('[deleteCompanyAdAsAdmin] Non-fatal query ads by businessId warning:', err);
      }

      if (syntheticAdId) {
        try {
          await deleteDoc(doc(db, 'ads', syntheticAdId));
        } catch {
          // Synthetic doc may not exist
        }
      }

      // Mark the business doc as explicitly having no active ad so synthetic ads won't regenerate
      try {
        await updateDoc(doc(db, 'businesses', rawBizId), {
          hasAd: false,
          adDeleted: true,
          adSuppressed: true,
          updatedAt: serverTimestamp(),
          updatedAtIso: new Date().toISOString(),
        });
      } catch (err) {
        console.warn('[deleteCompanyAdAsAdmin] Non-fatal update business flag warning:', err);
      }
    }

    if (businessName && businessName.trim()) {
      try {
        const byNameSnap = await getDocs(
          query(collection(db, 'ads'), where('businessName', '==', businessName.trim()), limit(50))
        );
        const matchingDocs = byNameSnap.docs.filter((d) => {
          const bid = d.data()?.businessId;
          return !bid || (rawBizId && bid === rawBizId);
        });
        for (const d of matchingDocs) {
          deletedAdIds.add(d.id);
          sessionDeletedAdIds.add(d.id);
        }
        await Promise.all(matchingDocs.map((d) => deleteDoc(d.ref)));
      } catch (err) {
        console.warn('[deleteCompanyAdAsAdmin] Non-fatal query ads by name warning:', err);
      }
    }
  }

  // 2. Sync tombstones to server mirror for all ad IDs
  for (const aId of deletedAdIds) {
    sessionDeletedAdIds.add(aId);
    removeLocalAdRegistry(aId, true);
    await syncToServerRegistryMirror({
      action: 'deleteAd',
      adId: aId,
      businessId: rawBizId || undefined,
    }).catch(() => {});
  }

  // 3. Purge from local snapshot cache
  purgeFromSnapshotCache<FirestoreAdRecord>(
    SNAPSHOT_ADMIN_ADS_KEY,
    (a) =>
      deletedAdIds.has(a.id) ||
      (Boolean(rawBizId) && a.businessId === rawBizId) ||
      (Boolean(syntheticAdId) && a.id === syntheticAdId) ||
      Boolean(
        businessName &&
          businessName.trim() &&
          !a.businessId &&
          a.businessName.trim().toLowerCase() === businessName.trim().toLowerCase()
      )
  );

  // 4. Clean local storage registry
  try {
    const localAds = readLocalAdsRegistry();
    const normTargetName = (businessName || '').trim().toLowerCase();
    const remainingAds = localAds.filter((a) => {
      if (deletedAdIds.has(a.id)) return false;
      if (rawBizId && a.businessId && a.businessId === rawBizId) return false;
      if (syntheticAdId && a.id === syntheticAdId) return false;
      if (
        normTargetName &&
        !a.businessId &&
        a.businessName.trim().toLowerCase() === normTargetName
      ) {
        return false;
      }
      return true;
    });
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(remainingAds));
    }
  } catch {
    // Ignore storage error
  }

  // 5. If business is in local registry, mark hasAd: false
  if (rawBizId) {
    try {
      const reg = readLocalBusinessesRegistry();
      const updated = reg.map((b) =>
        b.id === rawBizId ? { ...b, hasAd: false, adDeleted: true } : b
      );
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(LOCAL_BUSINESSES_REGISTRY_KEY, JSON.stringify(updated));
      }
    } catch {
      // Ignore storage error
    }
  }

  // 6. Invalidate caches and dispatch sync event
  invalidateFirestoreReadCaches('ad');
  dispatchGuiapontoSyncEvent('ad');
}

/**
 * Allows an authenticated merchant owner to self-service delete their own
 * business ficha (plus its landingConfig and linked ads).
 */
export async function deleteBusinessAsOwner(
  businessId: string,
  businessName?: string
): Promise<void> {
  const rawId = String(businessId || '').trim();
  if (!rawId) return;

  const user = getVerifiedCurrentUser();
  const isLocalOnlyId =
    rawId.startsWith('biz-reg-') ||
    rawId.startsWith('local-reg-') ||
    rawId.startsWith('biz-local-');

  await syncToServerRegistryMirror({
    action: 'deleteBusiness',
    businessId: rawId,
  });

  if (user && !isLocalOnlyId && !isFirestoreQuotaCooldownActive()) {
    const uid = sanitizeId(user.uid);
    // Delete landingConfigs BEFORE deleting parent business doc (rules check parent business ownership)
    try {
      await deleteDoc(doc(db, 'landingConfigs', rawId));
    } catch {
      // LandingConfig may not exist
    }

    // Delete owner's ads linked to this business first
    try {
      const ownerAdsSnap = await getDocs(
        query(collection(db, 'ads'), where('ownerId', '==', uid), limit(50))
      );
      const normTarget = normalizeDedupText(businessName);
      for (const adDoc of ownerAdsSnap.docs) {
        const data = adDoc.data();
        const bid = typeof data?.businessId === 'string' ? data.businessId : '';
        const bNameNorm = normalizeDedupText(String(data?.businessName || ''));
        if (
          bid === rawId ||
          adDoc.id === sanitizeId(`ad-biz-${rawId}`) ||
          (normTarget && !bid && bNameNorm === normTarget)
        ) {
          await deleteDoc(adDoc.ref).catch(() => {});
          await syncToServerRegistryMirror({ action: 'deleteAd', adId: adDoc.id }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('[deleteBusinessAsOwner] Non-fatal linked ads cleanup:', err);
    }

    const path = `businesses/${rawId}`;
    try {
      await deleteDoc(doc(db, 'businesses', rawId));
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    }
  }

  removeLocalBusinessRegistry(rawId, true);
  clearLegacyLocalBusinessIfMatches(rawId, businessName);
  purgeFromSnapshotCache<AdminBusinessFirestoreRecord>(
    SNAPSHOT_ADMIN_BUSINESSES_KEY,
    (b) => b.id === rawId
  );
  purgeFromSnapshotCache<FirestoreAdRecord>(
    SNAPSHOT_ADMIN_ADS_KEY,
    (a) =>
      a.businessId === rawId ||
      a.id === sanitizeId(`ad-biz-${rawId}`) ||
      Boolean(
        businessName &&
          businessName.trim() &&
          !a.businessId &&
          normalizeDedupText(a.businessName) === normalizeDedupText(businessName)
      )
  );
  if (user) {
    const uid = sanitizeId(user.uid);
    purgeFromSnapshotCache<Record<string, unknown>>(
      `${SNAPSHOT_USER_BUSINESSES_PREFIX}${uid}`,
      (b) => String(b.id || '') === rawId
    );
    purgeFromSnapshotCache<FirestoreAdRecord>(
      `${SNAPSHOT_USER_ADS_PREFIX}${uid}`,
      (a) =>
        a.businessId === rawId ||
        a.id === sanitizeId(`ad-biz-${rawId}`) ||
        Boolean(
          businessName &&
            businessName.trim() &&
            !a.businessId &&
            normalizeDedupText(a.businessName) === normalizeDedupText(businessName)
        )
    );
  }
  purgeFromSnapshotCache<DirectoryBusiness>(
    SNAPSHOT_PUBLIC_DIRECTORY_KEY,
    (b) => b.id === rawId
  );
  try {
    const localAds = readLocalAdsRegistry();
    const normTargetName = normalizeDedupText(businessName);
    const remainingAds = localAds.filter((a) => {
      if (a.businessId && a.businessId === rawId) return false;
      if (a.id === sanitizeId(`ad-biz-${rawId}`)) return false;
      if (normTargetName && !a.businessId && normalizeDedupText(a.businessName) === normTargetName) {
        return false;
      }
      return true;
    });
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(remainingAds));
      window.localStorage.removeItem('guiaponto_editor_preview_ad');
    }
  } catch {
    // Ignore storage error
  }

  invalidateFirestoreReadCaches('all');
  dispatchGuiapontoSyncEvent('business');
  dispatchGuiapontoSyncEvent('ad');
}

export async function rollbackFailedBusinessRegistration(businessId: string): Promise<void> {
  const rawId = String(businessId || '').trim();
  if (!rawId) return;

  try {
    await syncToServerRegistryMirror({
      action: 'deleteBusiness',
      businessId: rawId,
    });
  } catch {
    // Non-fatal
  }

  const user = getVerifiedCurrentUser();
  if (user && !isFirestoreQuotaCooldownActive()) {
    try {
      await deleteDoc(doc(db, 'businesses', rawId));
    } catch {
      // Non-fatal rollback cleanup
    }
  }

  removeLocalBusinessRegistry(rawId, true);
  purgeFromSnapshotCache<AdminBusinessFirestoreRecord>(
    SNAPSHOT_ADMIN_BUSINESSES_KEY,
    (b) => b.id === rawId
  );
  purgeFromSnapshotCache<DirectoryBusiness>(
    SNAPSHOT_PUBLIC_DIRECTORY_KEY,
    (b) => b.id === rawId
  );
  adminBusinessesCache = null;
  dispatchGuiapontoSyncEvent('business');
}

// =========================================================================
// 10. COMMERCIAL AD LISTINGS (/ads/{adId} — Merchant & Admin Manager Sync)
// =========================================================================

export type FirestoreAdStatus = 'Ativo' | 'Pausado' | 'Expirado' | 'Pendente';

export interface FirestoreAdPayload {
  id?: string;
  ownerId?: string;
  businessId?: string;
  businessName: string;
  title: string;
  category: string;
  subcategory?: string;
  price?: string;
  description?: string;
  city?: string;
  whatsapp?: string;
  website?: string;
  image?: string;
  gallery?: string[];
  status?: FirestoreAdStatus;
  featured?: boolean;
  clicks?: number;
  impressions?: number;
}

export interface FirestoreAdRecord {
  id: string;
  ownerId: string;
  businessId?: string;
  businessName: string;
  title: string;
  category: string;
  subcategory?: string;
  price: string;
  description: string;
  city: string;
  whatsapp: string;
  website?: string;
  image: string;
  gallery?: string[];
  status: FirestoreAdStatus;
  featured: boolean;
  clicks: number;
  impressions: number;
  createdAtLabel: string;
  createdAtIso: string;
  updatedAtIso?: string;
  source: 'firestore' | 'business' | 'local';
}

export function readLocalAdsRegistry(): FirestoreAdRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ADS_REGISTRY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FirestoreAdRecord[]) : [];
  } catch {
    return [];
  }
}

export function upsertLocalAdRegistry(
  record: FirestoreAdRecord,
  options?: { silent?: boolean }
): void {
  if (typeof window === 'undefined') return;
  const stampedRecord: FirestoreAdRecord = {
    ...record,
    updatedAtIso: record.updatedAtIso || new Date().toISOString(),
  };
  const current = readLocalAdsRegistry();
  const recSig = `${normalizeDedupText(stampedRecord.businessName)}::${normalizeDedupText(stampedRecord.title)}`;
  const next = [
    stampedRecord,
    ...current.filter((item) => {
      if (item.id === stampedRecord.id) return false;
      if (
        stampedRecord.businessId &&
        item.businessId &&
        item.businessId === stampedRecord.businessId &&
        item.ownerId === stampedRecord.ownerId
      ) {
        return false;
      }
      const itemSig = `${normalizeDedupText(item.businessName)}::${normalizeDedupText(item.title)}`;
      if (recSig !== '::' && itemSig === recSig && item.ownerId === stampedRecord.ownerId) {
        return false;
      }
      return true;
    }),
  ].slice(0, 150);
  safeWriteLocalArray(LOCAL_ADS_REGISTRY_KEY, next);
  if (!options?.silent) {
    dispatchGuiapontoSyncEvent('ad');
  }
}

export function removeLocalAdRegistry(adId: string, silent = false): void {
  if (typeof window === 'undefined') return;
  try {
    const current = readLocalAdsRegistry();
    const next = current.filter((item) => item.id !== adId);
    window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(next));
    if (!silent) {
      dispatchGuiapontoSyncEvent('ad');
    }
  } catch {
    // Ignore storage error
  }
}

export async function saveAdToFirestore(
  payload: FirestoreAdPayload & { enforcePlan?: 'gratuito' | 'premium' | 'enterprise' }
): Promise<string> {
  const user = getVerifiedCurrentUser();
  const safeBusinessName = sanitizeWithMin(payload.businessName, 2, 140, 'Negócio Guiaponto');
  const safeTitle = sanitizeWithMin(payload.title, 2, 160, 'Anúncio Comercial Guiaponto');
  const normTargetSig = `${normalizeDedupText(safeBusinessName)}::${normalizeDedupText(safeTitle)}`;
  const normBizName = normalizeDedupText(safeBusinessName);
  let targetBusinessId = payload.businessId ? sanitizeId(payload.businessId) : '';

  const isPlaceholderOwnerId = (candidate?: string | null) => {
    const clean = String(candidate || '').trim();
    return !clean || clean === 'local-merchant' || clean === 'admin' || clean === 'admin-master';
  };

  const callerIsAdmin = Boolean(user && isAdminEmail(user.email));
  let ownerId = user ? sanitizeId(user.uid) : 'local-merchant';
  if (callerIsAdmin) {
    const canMatchByBizName = Boolean(normBizName) && !isPlaceholderBusinessName(safeBusinessName);
    const adminBizMatch =
      (targetBusinessId
        ? readLocalBusinessesRegistry().find((b) => b.id === targetBusinessId) ||
          adminBusinessesCache?.data?.find((b) => b.id === targetBusinessId)
        : undefined) ||
      (canMatchByBizName
        ? readLocalBusinessesRegistry().find((b) => normalizeDedupText(b.name) === normBizName) ||
          adminBusinessesCache?.data?.find((b) => normalizeDedupText(b.name) === normBizName)
        : undefined);

    if (!targetBusinessId && adminBizMatch?.id) {
      targetBusinessId = sanitizeId(adminBizMatch.id);
    }

    if (!isPlaceholderOwnerId(payload.ownerId)) {
      ownerId = sanitizeId(String(payload.ownerId));
    } else if (adminBizMatch && !isPlaceholderOwnerId(adminBizMatch.ownerId)) {
      ownerId = sanitizeId(adminBizMatch.ownerId);
    } else if (targetBusinessId && !isFirestoreQuotaCooldownActive()) {
      try {
        const bizSnap = await getDoc(doc(db, 'businesses', targetBusinessId));
        const bizOwner = bizSnap.exists() ? String(bizSnap.data()?.ownerId || '') : '';
        if (!isPlaceholderOwnerId(bizOwner)) {
          ownerId = sanitizeId(bizOwner);
        }
      } catch {
        // Non-fatal fallback to current user UID
      }
    }
  }

  const rawPayloadId = String(payload.id || '').trim();
  const isSyntheticAdId =
    !rawPayloadId ||
    /^(first-ad-published|local-ad-|editor-ad-|ad-biz-|ad-first-)|^local$|-local$/i.test(
      rawPayloadId
    );

  // Deduplicate on write: resolve canonical Firestore ad ID even when title changed or synthetic ID is passed
  let adId = !isSyntheticAdId ? sanitizeId(rawPayloadId) : '';
  if (!adId && user && !isFirestoreQuotaCooldownActive()) {
    try {
      const existingAdsSnap = await getDocs(
        query(collection(db, 'ads'), where('ownerId', '==', ownerId), limit(50))
      );
      const byBusinessId = targetBusinessId
        ? existingAdsSnap.docs.find((d) => String(d.data()?.businessId || '') === targetBusinessId)
        : undefined;
      const bySignature = existingAdsSnap.docs.find((d) => {
        const data = d.data();
        const sig = `${normalizeDedupText(String(data?.businessName || ''))}::${normalizeDedupText(
          String(data?.title || '')
        )}`;
        return sig === normTargetSig;
      });
      const byBizName = normBizName
        ? existingAdsSnap.docs.find(
            (d) => normalizeDedupText(String(d.data()?.businessName || '')) === normBizName
          )
        : undefined;
      const singleFreeMatch =
        isSyntheticAdId && payload.enforcePlan === 'gratuito' && existingAdsSnap.docs.length > 0
          ? existingAdsSnap.docs[0]
          : undefined;
      const matchedDoc = byBusinessId || bySignature || byBizName || singleFreeMatch;
      if (matchedDoc) {
        adId = matchedDoc.id;
      }
    } catch {
      // Non-fatal; fall back to local check / new ID
    }
  }

  if (!adId) {
    const localRegistry = readLocalAdsRegistry();
    const localDup = localRegistry.find((a) => {
      if (a.ownerId !== ownerId) return false;
      if (targetBusinessId && a.businessId === targetBusinessId) return true;
      if (`${normalizeDedupText(a.businessName)}::${normalizeDedupText(a.title)}` === normTargetSig) {
        return true;
      }
      if (normBizName && normalizeDedupText(a.businessName) === normBizName) return true;
      return false;
    });
    adId =
      localDup && !/^(first-ad-published|local-ad-|editor-ad-|ad-biz-|ad-first-)|-local$/i.test(localDup.id)
        ? localDup.id
        : sanitizeId(`ad-${ownerId.slice(0, 8)}-${Date.now()}`);
  }
  const safeCategory = sanitizeWithMin(
    normalizeCategoryName(payload.category, 'Serviços Profissionais & B2B'),
    2,
    120,
    'Serviços Profissionais & B2B'
  );
  const sanitizedSub = sanitizeSubcategoryForCategory(
    safeCategory,
    payload.subcategory,
    getCatalogForSanitization()
  );
  const safeSubcategory = sanitizedSub ? sanitizeText(sanitizedSub, 120) : undefined;
  const safePrice = sanitizeWithMin(payload.price || 'Sob Consulta', 1, 80, 'Sob Consulta');
  const safeDescription = sanitizeWithMin(
    payload.description || `Anúncio publicado por ${safeBusinessName} no Guiaponto.`,
    2,
    2500,
    `Anúncio publicado por ${safeBusinessName} no Guiaponto.`
  );
  const safeCity = sanitizeWithMin(payload.city || 'Brasil', 2, 120, 'Brasil');
  const preferredWhatsapp = pickPreferredWhatsApp(payload.whatsapp);
  const safeWhatsapp = sanitizeText(preferredWhatsapp, 32);
  const safeWebsite =
    payload.website !== undefined ? normalizeOptionalWebsiteUrl(payload.website) : undefined;
  let explicitImageUpdate: string | undefined;
  if (payload.image !== undefined) {
    if (payload.image === '') {
      explicitImageUpdate = '';
    } else {
      const cleanedImg = sanitizeRemovableImageForFirestore(payload.image);
      if (!cleanedImg && payload.image.trim().length > 0) {
        throw new Error(
          'IMAGE_TOO_LARGE: A foto selecionada excede o tamanho máximo suportado (198 KB após compressão). Tente outra imagem.'
        );
      }
      explicitImageUpdate = cleanedImg;
    }
  }
  const safeGallery =
    payload.gallery !== undefined ? sanitizeGalleryForFirestore(payload.gallery) : undefined;
  const safeStatus: FirestoreAdStatus =
    payload.status === 'Pausado' ||
    payload.status === 'Expirado' ||
    payload.status === 'Pendente'
      ? payload.status
      : 'Ativo';
  const safeFeatured = callerIsAdmin ? Boolean(payload.featured) : false;
  const safeClicks = Math.max(0, Math.floor(payload.clicks ?? 0));
  const safeImpressions = Math.max(0, Math.floor(payload.impressions ?? 0));

  sessionDeletedAdIds.delete(adId);
  if (targetBusinessId) {
    const syntheticBizAdId = sanitizeId(`ad-biz-${targetBusinessId}`);
    sessionDeletedAdIds.delete(syntheticBizAdId);
    removeLocalAdRegistry(syntheticBizAdId, true);
  }

  // Enforce Free plan 1-ad limit only for authenticated users (never block guest registrations)
  if (user && payload.enforcePlan === 'gratuito') {
    const existingOwnerAds = await getUserAdsFromFirestore(true);
    const isUpdatingExisting = existingOwnerAds.some(
      (item) =>
        item.id === adId ||
        (targetBusinessId && item.businessId === targetBusinessId) ||
        (normBizName && normalizeDedupText(item.businessName) === normBizName)
    );
    if (!isUpdatingExisting && existingOwnerAds.length >= 1) {
      throw new Error(
        'FREE_PLAN_AD_LIMIT: O plano Grátis permite apenas 1 anúncio ativo. Edite seu anúncio existente ou faça upgrade para o Plano Pro.'
      );
    }
  }

  const nowIso = new Date().toISOString();
  const existingLocalAd = readLocalAdsRegistry().find((a) => a.id === adId);
  let preservedCreatedAtIso = existingLocalAd?.createdAtIso || '';
  let preservedCreatedAtLabel = existingLocalAd?.createdAtLabel || '';

  const path = `ads/${adId}`;
  let adRef = doc(db, 'ads', adId);
  let existingSnap: Awaited<ReturnType<typeof getDoc>> | null = null;
  if (user && !isFirestoreQuotaCooldownActive()) {
    try {
      existingSnap = await getDoc(adRef);
      if (existingSnap.exists()) {
        const snapData = existingSnap.data() as Record<string, unknown> | undefined;
        const snapOwnerId = String(snapData?.ownerId || '');
        if (!callerIsAdmin && snapOwnerId && snapOwnerId !== ownerId) {
          // Existing document belongs to another owner: allocate a fresh ID for this user instead of hitting PERMISSION_DENIED
          adId = sanitizeId(`ad-${ownerId.slice(0, 8)}-${Date.now()}`);
          adRef = doc(db, 'ads', adId);
          existingSnap = null;
        } else if (snapData?.createdAt && typeof (snapData.createdAt as { toDate?: () => Date }).toDate === 'function') {
          preservedCreatedAtIso = (snapData.createdAt as { toDate: () => Date }).toDate().toISOString();
          preservedCreatedAtLabel = formatFirestoreDatePtBr(snapData.createdAt);
        }
      }
    } catch {
      existingSnap = null;
    }
  }

  const finalCreatedAtIso = preservedCreatedAtIso || nowIso;
  const finalCreatedAtLabel =
    preservedCreatedAtLabel || (preservedCreatedAtIso ? formatFirestoreDatePtBr(preservedCreatedAtIso) : 'Hoje');

  const resolvedWebsite =
    safeWebsite !== undefined ? safeWebsite : existingLocalAd?.website || '';
  const existingFirestoreImg =
    existingSnap && existingSnap.exists() && typeof (existingSnap.data() as Record<string, unknown>)?.image === 'string'
      ? sanitizeRemovableImageForFirestore(String((existingSnap.data() as Record<string, unknown>).image))
      : undefined;
  const resolvedLocalImage =
    explicitImageUpdate !== undefined
      ? explicitImageUpdate
      : existingFirestoreImg !== undefined
      ? existingFirestoreImg
      : existingLocalAd?.image || '';

  const localRecord: FirestoreAdRecord = {
    id: adId,
    ownerId,
    ...(targetBusinessId ? { businessId: targetBusinessId } : existingLocalAd?.businessId ? { businessId: existingLocalAd.businessId } : {}),
    businessName: safeBusinessName,
    title: safeTitle,
    category: safeCategory,
    ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
    price: safePrice,
    description: safeDescription,
    city: safeCity,
    whatsapp: safeWhatsapp,
    ...(resolvedWebsite ? { website: resolvedWebsite } : {}),
    image: resolvedLocalImage,
    ...(safeGallery !== undefined
      ? { gallery: safeGallery }
      : existingLocalAd?.gallery
      ? { gallery: existingLocalAd.gallery }
      : {}),
    status: safeStatus,
    featured: safeFeatured,
    clicks: existingLocalAd?.clicks ?? safeClicks,
    impressions: existingLocalAd?.impressions ?? safeImpressions,
    createdAtLabel: finalCreatedAtLabel,
    createdAtIso: finalCreatedAtIso,
    updatedAtIso: nowIso,
    source: user ? 'firestore' : 'local',
  };

  if (isSyntheticAdId && rawPayloadId && rawPayloadId !== adId) {
    removeLocalAdRegistry(rawPayloadId, true);
  }

  // Persist silently first so Admin Panel does not refetch stale Firestore/mirror data mid-write
  upsertLocalAdRegistry(localRecord, { silent: true });

  const mappedBizStatus: 'active' | 'pending_review' | 'paused' | 'suspended' =
    safeStatus === 'Pausado'
      ? 'paused'
      : safeStatus === 'Expirado'
      ? 'suspended'
      : safeStatus === 'Pendente'
      ? 'pending_review'
      : 'active';

  // Sync status + website to matching local business registry & public caches
  let syncedLocalBiz: LocalBusinessRegistryEntry | null = null;
  try {
    const localBusinesses = readLocalBusinessesRegistry();
    const matchedBiz = localBusinesses.find(
      (b) =>
        (targetBusinessId && b.id === targetBusinessId) ||
        (normBizName && normalizeDedupText(b.name) === normBizName)
    );
    if (matchedBiz) {
      syncedLocalBiz = {
        ...matchedBiz,
        status: mappedBizStatus,
        ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
        updatedAtIso: nowIso,
      };
      upsertLocalBusinessRegistry(syncedLocalBiz, { silent: true });
    }
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('guiaponto_editor_preview_ad');
      const rawFirst = window.localStorage.getItem('guiaponto_first_ad');
      if (rawFirst) {
        const parsedFirst = JSON.parse(rawFirst);
        if (
          !parsedFirst?.ownerUid ||
          parsedFirst.ownerUid === 'local-merchant' ||
          parsedFirst.ownerUid === ownerId
        ) {
          window.localStorage.setItem(
            'guiaponto_first_ad',
            JSON.stringify({
              ...parsedFirst,
              id: adId,
              ownerUid: ownerId,
              businessName: safeBusinessName,
              title: safeTitle,
              price: safePrice,
              description: safeDescription,
              category: safeCategory,
              ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
              city: safeCity,
              whatsapp: safeWhatsapp,
              ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
              status: safeStatus,
            })
          );
        }
      }
    }
  } catch {
    // Non-fatal
  }

  if (safeStatus !== 'Ativo') {
    purgeFromSnapshotCache<DirectoryBusiness>(
      SNAPSHOT_PUBLIC_DIRECTORY_KEY,
      (b) =>
        b.id === adId ||
        (Boolean(targetBusinessId) && b.id === targetBusinessId) ||
        (Boolean(normBizName) && normalizeDedupText(b.name) === normBizName)
    );
  }
  directoryPageCache.clear();

  if (!user || isFirestoreQuotaCooldownActive()) {
    await syncToServerRegistryMirror({
      action: 'upsertAd',
      ad: localRecord,
    });
    if (syncedLocalBiz) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: syncedLocalBiz });
    }
    adminAdsCache = null;
    adminBusinessesCache = null;
    userAdsCache.clear();
    dispatchGuiapontoSyncEvent('ad');
    dispatchGuiapontoSyncEvent('business');
    return adId;
  }

  try {
    if (existingSnap && existingSnap.exists()) {
      const existingData = existingSnap.data() as Record<string, unknown> | undefined;
      const effectiveUpdateStatus: FirestoreAdStatus =
        !callerIsAdmin && safeStatus === 'Expirado' ? 'Ativo' : safeStatus;
      const updateBody: Record<string, unknown> = {
        businessName: safeBusinessName,
        title: safeTitle,
        category: safeCategory,
        subcategory: safeSubcategory ?? '',
        price: safePrice,
        description: safeDescription,
        city: safeCity,
        whatsapp: safeWhatsapp,
        ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
        ...(explicitImageUpdate !== undefined ? { image: explicitImageUpdate } : {}),
        ...(safeGallery !== undefined ? { gallery: safeGallery } : {}),
        status: effectiveUpdateStatus,
        updatedAt: serverTimestamp(),
      };
      if (callerIsAdmin && typeof payload.featured === 'boolean') {
        const existingFeatured = Boolean(existingData?.featured);
        if (existingFeatured !== payload.featured) {
          updateBody.featured = payload.featured;
        }
      }
      await updateDoc(adRef, updateBody);
    } else {
      const effectiveCreateStatus: FirestoreAdStatus =
        !callerIsAdmin && safeStatus === 'Expirado' ? 'Ativo' : safeStatus;
      const createDoc: Record<string, unknown> = {
        id: adId,
        ownerId,
        ...(targetBusinessId ? { businessId: targetBusinessId } : {}),
        businessName: safeBusinessName,
        title: safeTitle,
        category: safeCategory,
        ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
        price: safePrice,
        description: safeDescription,
        city: safeCity,
        whatsapp: safeWhatsapp,
        ...(safeWebsite ? { website: safeWebsite } : {}),
        image: resolvedLocalImage,
        ...(safeGallery !== undefined ? { gallery: safeGallery } : {}),
        status: effectiveCreateStatus,
        featured: callerIsAdmin ? safeFeatured : false,
        clicks: 0,
        impressions: safeImpressions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      await setDoc(adRef, createDoc);
    }

    // Keep linked Firestore /businesses/{targetBusinessId} status and website synced with the ad
    const resolvedBizSyncId = targetBusinessId || localRecord.businessId || syncedLocalBiz?.id || '';
    if (resolvedBizSyncId) {
      try {
        const bizRef = doc(db, 'businesses', resolvedBizSyncId);
        const bizSnap = await getDoc(bizRef);
        if (bizSnap.exists()) {
          const bizUpdates: Record<string, unknown> = {
            status: mappedBizStatus,
            updatedAt: serverTimestamp(),
          };
          if (safeWebsite !== undefined) {
            bizUpdates.website = safeWebsite;
          }
          if (explicitImageUpdate !== undefined) {
            bizUpdates.image = explicitImageUpdate;
          }
          if (safeGallery !== undefined) {
            bizUpdates.gallery = safeGallery;
          }
          await updateDoc(bizRef, bizUpdates);
        }
      } catch (bizSyncErr) {
        console.warn('[saveAdToFirestore] Non-fatal business status/website sync warning:', bizSyncErr);
      }
    }

    await syncToServerRegistryMirror({
      action: 'upsertAd',
      ad: localRecord,
    });
    if (syncedLocalBiz) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: syncedLocalBiz });
    }
    adminAdsCache = null;
    adminBusinessesCache = null;
    userAdsCache.clear();
    directoryPageCache.clear();
    dispatchGuiapontoSyncEvent('ad');
    dispatchGuiapontoSyncEvent('business');
    return adId;
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      await syncToServerRegistryMirror({
        action: 'upsertAd',
        ad: localRecord,
      });
      if (syncedLocalBiz) {
        await syncToServerRegistryMirror({ action: 'upsertBusiness', business: syncedLocalBiz });
      }
      adminAdsCache = null;
      adminBusinessesCache = null;
      userAdsCache.clear();
      dispatchGuiapontoSyncEvent('ad');
      dispatchGuiapontoSyncEvent('business');
      return adId;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function promoteLocalMerchantDraftsToFirestore(): Promise<void> {
  const user = getVerifiedCurrentUser();
  if (!user || isFirestoreQuotaCooldownActive() || typeof window === 'undefined') return;

  const localBusinesses = readLocalBusinessesRegistry().filter(
    (b) => b.ownerId === 'local-merchant' && !isPlaceholderBusinessName(b.name)
  );
  if (localBusinesses.length === 0) return;

  let existingUserBusinesses: Record<string, unknown>[] = [];
  try {
    existingUserBusinesses = await getUserBusinessesFromFirestore(true).catch(() => []);
  } catch {
    // Non-fatal
  }

  const processedAddressKeys = new Set<string>();

  for (const localBiz of localBusinesses) {
    if (sessionDeletedAdIds.has(localBiz.id)) continue;

    const normName = localBiz.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const addrKey = buildPhysicalAddressKey(localBiz);
    const dedupeKey = `${normName}#${addrKey}`;

    // If an earlier draft in this session already saved this unit, remove the duplicate draft and skip
    if (processedAddressKeys.has(dedupeKey)) {
      removeLocalBusinessRegistry(localBiz.id, true);
      continue;
    }

    const matchedBiz = existingUserBusinesses.find(
      (b) =>
        b.id === localBiz.id ||
        isPlaceholderBusinessName(String(b.name || '')) ||
        (normName === String(b.name || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim() &&
          arePhysicalAddressesDuplicate(b as any, localBiz))
    );
    const matchedBizId = typeof matchedBiz?.id === 'string' ? matchedBiz.id : undefined;

    try {
      await saveBusinessToFirestore({
        ...(matchedBizId ? { id: matchedBizId } : {}),
        name: localBiz.name,
        category: localBiz.category,
        subcategory: localBiz.subcategory,
        unitLabel: localBiz.unitLabel,
        publicPath: localBiz.publicPath,
        description: localBiz.description,
        city: localBiz.city,
        neighborhood: localBiz.neighborhood,
        address: localBiz.address,
        cep: localBiz.cep,
        logradouro: localBiz.logradouro,
        numero: localBiz.numero,
        complemento: localBiz.complemento,
        bairro: localBiz.bairro,
        uf: localBiz.uf,
        whatsapp: localBiz.whatsapp,
        phone: localBiz.phone,
        website: localBiz.website,
        openingHours: localBiz.openingHours,
        image: localBiz.image,
        document: localBiz.document,
        email: localBiz.email,
        status: localBiz.status === 'draft' ? 'draft' : 'pending_review',
        allowUpdateExistingUnit: true,
      });
      processedAddressKeys.add(dedupeKey);
      removeLocalBusinessRegistry(localBiz.id, true);
    } catch {
      // Keep local draft safely for retry without creating duplicate/empty docs
    }
  }
}

export async function updateAdAsAdmin(
  adId: string,
  updates: Partial<{
    ownerId: string;
    businessId: string;
    businessName: string;
    title: string;
    category: string;
    subcategory: string;
    price: string;
    description: string;
    city: string;
    whatsapp: string;
    website: string;
    image: string;
    gallery: string[];
    status: FirestoreAdStatus;
    featured: boolean;
    skipBusinessStatusSync: boolean;
  }>
): Promise<void> {
  const safeId = sanitizeId(adId);
  const isSyntheticId =
    /^(first-ad-published|local-ad-|editor-ad-|ad-biz-|ad-first-)|^local$|-local$/i.test(
      safeId
    );
  const nowIso = new Date().toISOString();
  const { skipBusinessStatusSync, ...adFieldUpdates } = updates;
  const safeWebsite =
    adFieldUpdates.website !== undefined
      ? normalizeOptionalWebsiteUrl(adFieldUpdates.website)
      : undefined;
  const sanitizedImage =
    adFieldUpdates.image !== undefined
      ? sanitizeRemovableImageForFirestore(adFieldUpdates.image)
      : undefined;
  const sanitizedGallery =
    adFieldUpdates.gallery !== undefined
      ? sanitizeGalleryForFirestore(adFieldUpdates.gallery)
      : undefined;

  // Look up existing record in local registry OR adminAdsCache so Firestore-backed ads get cached cleanly
  const localAds = readLocalAdsRegistry();
  const existingLocal =
    localAds.find((item) => item.id === safeId) ||
    adminAdsCache?.data?.find((item) => item.id === safeId);

  const updatedLocalAd: FirestoreAdRecord = existingLocal
    ? {
        ...existingLocal,
        ...adFieldUpdates,
        ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
        ...(sanitizedImage !== undefined ? { image: sanitizedImage } : {}),
        ...(sanitizedGallery !== undefined ? { gallery: sanitizedGallery } : {}),
        updatedAtIso: nowIso,
      }
    : {
        id: safeId,
        ownerId: adFieldUpdates.ownerId || 'admin-master',
        ...(adFieldUpdates.businessId ? { businessId: adFieldUpdates.businessId } : {}),
        businessName: adFieldUpdates.businessName || adFieldUpdates.title || 'Negócio Guiaponto',
        title: adFieldUpdates.title || adFieldUpdates.businessName || 'Anúncio Guiaponto',
        category: adFieldUpdates.category || 'Serviços Profissionais & B2B',
        ...(adFieldUpdates.subcategory !== undefined ? { subcategory: adFieldUpdates.subcategory } : {}),
        price: adFieldUpdates.price || 'Sob Consulta',
        description: adFieldUpdates.description || 'Anúncio publicado no Guiaponto.',
        city: adFieldUpdates.city || 'Brasil',
        whatsapp: adFieldUpdates.whatsapp || '',
        ...(safeWebsite ? { website: safeWebsite } : {}),
        image: sanitizedImage !== undefined ? sanitizedImage : '',
        ...(sanitizedGallery !== undefined ? { gallery: sanitizedGallery } : {}),
        status: adFieldUpdates.status || 'Ativo',
        featured: Boolean(adFieldUpdates.featured),
        clicks: 0,
        impressions: 0,
        createdAtLabel: 'Recente',
        createdAtIso: nowIso,
        updatedAtIso: nowIso,
        source: 'local',
      };

  upsertLocalAdRegistry(updatedLocalAd, { silent: true });

  // Sync matching local business registry silently so public page & directory reflect photo/field moderation & pause
  const targetBizName = adFieldUpdates.businessName || existingLocal?.businessName;
  const targetBizId =
    adFieldUpdates.businessId ||
    existingLocal?.businessId ||
    (safeId.startsWith('ad-biz-') ? safeId.replace(/^ad-biz-/, '') : undefined);
  const mappedBizStatus: 'active' | 'pending_review' | 'paused' | 'suspended' | undefined =
    skipBusinessStatusSync
      ? undefined
      : adFieldUpdates.status === 'Ativo'
      ? 'active'
      : adFieldUpdates.status === 'Pendente'
      ? 'pending_review'
      : adFieldUpdates.status === 'Pausado'
      ? 'paused'
      : adFieldUpdates.status === 'Expirado'
      ? 'suspended'
      : undefined;

  let updatedBizMirror: LocalBusinessRegistryEntry | null = null;
  try {
    const localBusinesses = readLocalBusinessesRegistry();
    const normBizName = targetBizName ? slugifySegment(targetBizName) : '';
    const bizMatch =
      (targetBizId ? localBusinesses.find((b) => b.id === targetBizId) : undefined) ||
      (!targetBizId && normBizName
        ? localBusinesses.find((b) => slugifySegment(b.name) === normBizName)
        : undefined);
    const cachedBizFallback =
      !bizMatch
        ? (targetBizId ? adminBusinessesCache?.data?.find((b) => b.id === targetBizId) : undefined) ||
          (!targetBizId && normBizName
            ? adminBusinessesCache?.data?.find((b) => slugifySegment(b.name) === normBizName)
            : undefined)
        : undefined;
    const baseBizEntry: LocalBusinessRegistryEntry | null = bizMatch
      ? bizMatch
      : cachedBizFallback
      ? {
          id: cachedBizFallback.id,
          ownerId: cachedBizFallback.ownerId || 'admin-master',
          name: cachedBizFallback.name,
          ownerName: cachedBizFallback.ownerName,
          document: cachedBizFallback.document,
          email: cachedBizFallback.email,
          category: cachedBizFallback.category,
          subcategory: cachedBizFallback.subcategory,
          description: cachedBizFallback.description || '',
          city: cachedBizFallback.city,
          neighborhood: cachedBizFallback.neighborhood,
          address: cachedBizFallback.address,
          whatsapp: cachedBizFallback.whatsapp,
          website: cachedBizFallback.website,
          image: cachedBizFallback.image,
          gallery: cachedBizFallback.gallery,
          plan: cachedBizFallback.plan,
          status: cachedBizFallback.status,
          featured: cachedBizFallback.featured,
          verified: cachedBizFallback.verified,
          rating: cachedBizFallback.rating,
          reviewsCount: cachedBizFallback.reviewsCount,
          createdAtIso: cachedBizFallback.createdAtIso || new Date(0).toISOString(),
          updatedAtIso: nowIso,
        }
      : null;

    if (baseBizEntry) {
      updatedBizMirror = {
        ...baseBizEntry,
        ...(updates.category ? { category: sanitizeText(updates.category, 100) } : {}),
        ...(updates.subcategory !== undefined
          ? { subcategory: sanitizeText(updates.subcategory, 100) || undefined }
          : {}),
        ...(updates.description ? { description: sanitizeText(updates.description, 2000) } : {}),
        ...(updates.city ? { city: sanitizeText(updates.city, 100) } : {}),
        ...(updates.whatsapp && !isPlaceholderWhatsApp(updates.whatsapp)
          ? { whatsapp: sanitizeText(updates.whatsapp, 32) }
          : {}),
        ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
        ...(sanitizedImage !== undefined ? { image: sanitizedImage } : {}),
        ...(sanitizedGallery !== undefined ? { gallery: sanitizedGallery } : {}),
        ...(mappedBizStatus !== undefined ? { status: mappedBizStatus } : {}),
        ...(typeof updates.featured === 'boolean' ? { featured: updates.featured } : {}),
        updatedAtIso: nowIso,
      };
      upsertLocalBusinessRegistry(updatedBizMirror, { silent: true });
    }
  } catch {
    // Non-fatal
  }

  try {
    if (typeof window !== 'undefined') {
      window.localStorage.removeItem('guiaponto_editor_preview_ad');
      const rawFirst = window.localStorage.getItem('guiaponto_first_ad');
      if (rawFirst) {
        const parsedFirst = JSON.parse(rawFirst);
        if (
          !parsedFirst?.id ||
          parsedFirst.id === safeId ||
          (targetBizName &&
            normalizeDedupText(String(parsedFirst.businessName || '')) === normalizeDedupText(targetBizName))
        ) {
          window.localStorage.setItem(
            'guiaponto_first_ad',
            JSON.stringify({
              ...parsedFirst,
              ...(updates.title !== undefined ? { title: updates.title } : {}),
              ...(updates.price !== undefined ? { price: updates.price } : {}),
              ...(updates.description !== undefined ? { description: updates.description } : {}),
              ...(updates.category !== undefined ? { category: updates.category } : {}),
              ...(updates.subcategory !== undefined ? { subcategory: updates.subcategory } : {}),
              ...(safeWebsite !== undefined ? { website: safeWebsite } : {}),
              ...(updates.status !== undefined ? { status: updates.status } : {}),
            })
          );
        }
      }
    }
  } catch {
    // Non-fatal
  }

  if (mappedBizStatus && mappedBizStatus !== 'active') {
    purgeFromSnapshotCache<DirectoryBusiness>(
      SNAPSHOT_PUBLIC_DIRECTORY_KEY,
      (b) =>
        b.id === safeId ||
        (Boolean(targetBizId) && b.id === targetBizId) ||
        (!targetBizId && Boolean(targetBizName) && normalizeDedupText(b.name) === normalizeDedupText(targetBizName))
    );
  }
  directoryPageCache.clear();

  const user = getVerifiedCurrentUser();
  if (!user || isFirestoreQuotaCooldownActive()) {
    await syncToServerRegistryMirror({ action: 'upsertAd', ad: updatedLocalAd });
    if (updatedBizMirror) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: updatedBizMirror });
    }
    adminAdsCache = null;
    adminBusinessesCache = null;
    userAdsCache.clear();
    dispatchGuiapontoSyncEvent('ad');
    dispatchGuiapontoSyncEvent('business');
    return;
  }

  let effectiveAdId = safeId;
  const path = `ads/${effectiveAdId}`;
  try {
    let adRef = doc(db, 'ads', effectiveAdId);
    let snap = await getDoc(adRef);
    let resolvedBusinessId = targetBizId ? sanitizeId(targetBizId) : '';
    let resolvedBusinessName = targetBizName || '';

    // Resolve synthetic IDs to an existing canonical Firestore /ads document before creating a duplicate
    if (!snap.exists() && isSyntheticId) {
      try {
        const ownerScopeId = sanitizeId(updates.ownerId || user.uid);
        const ownerAdsSnap = await getDocs(
          query(collection(db, 'ads'), where('ownerId', '==', ownerScopeId), limit(50))
        );
        const normTargetBiz = resolvedBusinessName ? normalizeDedupText(resolvedBusinessName) : '';
        const matchedCanonical =
          (resolvedBusinessId
            ? ownerAdsSnap.docs.find((d) => String(d.data()?.businessId || '') === resolvedBusinessId)
            : undefined) ||
          (normTargetBiz
            ? ownerAdsSnap.docs.find(
                (d) => normalizeDedupText(String(d.data()?.businessName || '')) === normTargetBiz
              )
            : undefined) ||
          (ownerAdsSnap.docs.length === 1 ? ownerAdsSnap.docs[0] : undefined);
        if (matchedCanonical) {
          effectiveAdId = matchedCanonical.id;
          adRef = matchedCanonical.ref;
          snap = matchedCanonical;
          removeLocalAdRegistry(safeId, true);
          updatedLocalAd.id = effectiveAdId;
          upsertLocalAdRegistry(updatedLocalAd, { silent: true });
        }
      } catch {
        // Non-fatal
      }
    }

    if (snap.exists()) {
      const existingData = snap.data();
      if (!resolvedBusinessId && typeof existingData.businessId === 'string') {
        resolvedBusinessId = sanitizeId(existingData.businessId);
      }
      if (!resolvedBusinessName && typeof existingData.businessName === 'string') {
        resolvedBusinessName = existingData.businessName;
      }

      const cleanUpdates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (updates.businessName !== undefined) {
        cleanUpdates.businessName = sanitizeWithMin(updates.businessName, 2, 140, 'Negócio Guiaponto');
      }
      if (updates.title !== undefined) {
        cleanUpdates.title = sanitizeWithMin(updates.title, 2, 160, 'Anúncio Guiaponto');
      }
      if (updates.category !== undefined) {
        cleanUpdates.category = sanitizeWithMin(
          normalizeCategoryName(updates.category, updates.category),
          2,
          120,
          'Serviços Profissionais & B2B'
        );
      }
      if (updates.subcategory !== undefined) {
        const targetCatForSub =
          (typeof cleanUpdates.category === 'string' && cleanUpdates.category) ||
          String(existingData.category || '');
        const cleanedSub = sanitizeSubcategoryForCategory(
          targetCatForSub,
          updates.subcategory,
          getCatalogForSanitization()
        );
        cleanUpdates.subcategory = cleanedSub ? sanitizeText(cleanedSub, 120) : '';
      } else if (updates.category !== undefined && typeof existingData.subcategory === 'string' && existingData.subcategory) {
        const cleanedExistingSub = sanitizeSubcategoryForCategory(
          String(cleanUpdates.category),
          existingData.subcategory,
          getCatalogForSanitization()
        );
        if (!cleanedExistingSub) {
          cleanUpdates.subcategory = '';
        }
      }
      if (updates.price !== undefined) {
        cleanUpdates.price = sanitizeWithMin(updates.price, 1, 80, 'Sob Consulta');
      }
      if (updates.description !== undefined) {
        cleanUpdates.description = sanitizeWithMin(updates.description, 2, 2500, 'Anúncio no Guiaponto.');
      }
      if (updates.city !== undefined) {
        cleanUpdates.city = sanitizeWithMin(updates.city, 2, 120, 'Brasil');
      }
      if (updates.whatsapp !== undefined) {
        cleanUpdates.whatsapp = sanitizeText(updates.whatsapp, 32);
      }
      if (safeWebsite !== undefined) {
        cleanUpdates.website = safeWebsite;
      }
      if (sanitizedImage !== undefined) {
        cleanUpdates.image = sanitizedImage;
      }
      if (sanitizedGallery !== undefined) {
        cleanUpdates.gallery = sanitizedGallery;
      }
      if (updates.status !== undefined) {
        cleanUpdates.status = updates.status;
      }
      const callerIsAdmin = isAdminEmail(user.email);
      if (callerIsAdmin && typeof updates.featured === 'boolean') {
        cleanUpdates.featured = updates.featured;
      }

      await updateDoc(adRef, cleanUpdates);
    } else {
      const callerIsAdmin = isAdminEmail(user.email);
      const resolvedOwnerId = sanitizeId(
        updates.ownerId && updates.ownerId !== 'local-merchant'
          ? updates.ownerId
          : user.uid
      );
      const safeBizName = sanitizeWithMin(
        resolvedBusinessName || updates.title || 'Negócio Guiaponto',
        2,
        140,
        'Negócio Guiaponto'
      );
      const safeTitle = sanitizeWithMin(
        updates.title || safeBizName,
        2,
        160,
        safeBizName
      );
      const safeCategory = sanitizeWithMin(
        normalizeCategoryName(updates.category || existingLocal?.category || 'Serviços Profissionais & B2B'),
        2,
        100,
        'Serviços Profissionais & B2B'
      );
      const safeSubcategory =
        updates.subcategory !== undefined
          ? sanitizeText(updates.subcategory, 100)
          : existingLocal?.subcategory;
      const safePrice = sanitizeWithMin(
        updates.price || existingLocal?.price || 'Sob Consulta',
        1,
        80,
        'Sob Consulta'
      );
      const safeDescription = sanitizeWithMin(
        updates.description ||
          existingLocal?.description ||
          `Anúncio oficial de ${safeBizName} no Guiaponto.`,
        2,
        2500,
        `Anúncio oficial de ${safeBizName} no Guiaponto.`
      );
      const safeCity = sanitizeWithMin(
        updates.city || existingLocal?.city || 'Brasil',
        2,
        120,
        'Brasil'
      );
      const safeWhatsapp = sanitizeText(
        updates.whatsapp !== undefined ? updates.whatsapp : existingLocal?.whatsapp || '',
        32
      );
      const rawStatus: FirestoreAdStatus =
        updates.status === 'Pausado' ||
        updates.status === 'Expirado' ||
        updates.status === 'Pendente'
          ? updates.status
          : 'Ativo';
      const safeStatus: FirestoreAdStatus =
        !callerIsAdmin && rawStatus === 'Expirado' ? 'Ativo' : rawStatus;

      const canonicalId = isSyntheticId
        ? sanitizeId(`ad-${resolvedOwnerId.slice(0, 8)}-${Date.now()}`)
        : effectiveAdId;
      if (canonicalId !== effectiveAdId) {
        effectiveAdId = canonicalId;
        adRef = doc(db, 'ads', effectiveAdId);
        removeLocalAdRegistry(safeId, true);
        updatedLocalAd.id = effectiveAdId;
        upsertLocalAdRegistry(updatedLocalAd, { silent: true });
      }

      const createDoc: Record<string, unknown> = {
        id: effectiveAdId,
        ownerId: resolvedOwnerId,
        ...(resolvedBusinessId ? { businessId: resolvedBusinessId } : {}),
        businessName: safeBizName,
        title: safeTitle,
        category: safeCategory,
        ...(safeSubcategory ? { subcategory: safeSubcategory } : {}),
        price: safePrice,
        description: safeDescription,
        city: safeCity,
        whatsapp: safeWhatsapp,
        ...(safeWebsite ? { website: safeWebsite } : {}),
        image: sanitizedImage !== undefined ? sanitizedImage : existingLocal?.image || '',
        ...(sanitizedGallery !== undefined
          ? { gallery: sanitizedGallery }
          : existingLocal?.gallery
          ? { gallery: sanitizeGalleryForFirestore(existingLocal.gallery) }
          : {}),
        status: safeStatus,
        featured: callerIsAdmin ? Boolean(updates.featured ?? existingLocal?.featured ?? false) : false,
        clicks: 0,
        impressions: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      await setDoc(adRef, createDoc);
    }

    // Propagate review, status, featured, website, photo moderation & field edits to linked Firestore /businesses doc
    const shouldSyncBiz =
      sanitizedImage !== undefined ||
      sanitizedGallery !== undefined ||
      updates.category !== undefined ||
      updates.subcategory !== undefined ||
      updates.description !== undefined ||
      updates.city !== undefined ||
      updates.whatsapp !== undefined ||
      safeWebsite !== undefined ||
      mappedBizStatus !== undefined ||
      typeof updates.featured === 'boolean';

    if (shouldSyncBiz) {
      try {
        let bizDocRef = resolvedBusinessId ? doc(db, 'businesses', resolvedBusinessId) : null;
        let bizSnap = bizDocRef ? await getDoc(bizDocRef) : null;

        if ((!bizSnap || !bizSnap.exists()) && resolvedBusinessName) {
          const byNameSnap = await getDocs(
            query(
              collection(db, 'businesses'),
              where('name', '==', resolvedBusinessName),
              limit(1)
            )
          );
          if (!byNameSnap.empty) {
            bizDocRef = byNameSnap.docs[0].ref;
            bizSnap = byNameSnap.docs[0];
          }
        }

        if (bizDocRef && bizSnap && bizSnap.exists()) {
          const bizUpdates: Record<string, unknown> = {
            updatedAt: serverTimestamp(),
          };
          if (updates.category && updates.category.trim().length >= 2) {
            bizUpdates.category = sanitizeText(normalizeCategoryName(updates.category, updates.category), 120);
          }
          const targetBizCategory =
            (typeof bizUpdates.category === 'string' && bizUpdates.category) ||
            String(bizSnap.data().category || '');
          if (updates.subcategory !== undefined) {
            const cleanedSub = sanitizeSubcategoryForCategory(
              targetBizCategory,
              updates.subcategory,
              getCatalogForSanitization()
            );
            bizUpdates.subcategory = cleanedSub ? sanitizeText(cleanedSub, 120) : '';
          } else if (bizUpdates.category && typeof bizSnap.data().subcategory === 'string' && bizSnap.data().subcategory) {
            const cleanedExistingSub = sanitizeSubcategoryForCategory(
              targetBizCategory,
              String(bizSnap.data().subcategory),
              getCatalogForSanitization()
            );
            if (!cleanedExistingSub) {
              bizUpdates.subcategory = '';
            }
          }
          if (updates.description && updates.description.trim().length >= 5) {
            bizUpdates.description = sanitizeText(updates.description, 2000);
          }
          if (updates.city && updates.city.trim().length >= 2) {
            bizUpdates.city = sanitizeText(updates.city, 100);
          }
          if (updates.whatsapp && updates.whatsapp.trim().length >= 8 && !isPlaceholderWhatsApp(updates.whatsapp)) {
            bizUpdates.whatsapp = sanitizeText(updates.whatsapp, 32);
          }
          if (safeWebsite !== undefined) {
            bizUpdates.website = safeWebsite;
          }
          if (sanitizedImage !== undefined) {
            bizUpdates.image = sanitizedImage;
          }
          if (sanitizedGallery !== undefined) {
            bizUpdates.gallery = sanitizedGallery;
          }
          if (mappedBizStatus !== undefined) {
            bizUpdates.status = mappedBizStatus;
          }
          if (typeof updates.featured === 'boolean') {
            bizUpdates.featured = updates.featured;
          }
          await updateDoc(bizDocRef, bizUpdates);
        }
      } catch (syncErr) {
        console.warn('[updateAdAsAdmin] Non-fatal linked business sync warning:', syncErr);
      }
    }

    await syncToServerRegistryMirror({ action: 'upsertAd', ad: updatedLocalAd });
    if (updatedBizMirror) {
      await syncToServerRegistryMirror({ action: 'upsertBusiness', business: updatedBizMirror });
    }
    adminAdsCache = null;
    adminBusinessesCache = null;
    userAdsCache.clear();
    directoryPageCache.clear();
    dispatchGuiapontoSyncEvent('ad');
    if (shouldSyncBiz || updatedBizMirror) {
      dispatchGuiapontoSyncEvent('business');
    }
  } catch (error) {
    if (isFirestoreQuotaError(error)) {
      markFirestoreQuotaExceeded();
      await syncToServerRegistryMirror({ action: 'upsertAd', ad: updatedLocalAd });
      if (updatedBizMirror) {
        await syncToServerRegistryMirror({ action: 'upsertBusiness', business: updatedBizMirror });
      }
      adminAdsCache = null;
      adminBusinessesCache = null;
      userAdsCache.clear();
      dispatchGuiapontoSyncEvent('ad');
      dispatchGuiapontoSyncEvent('business');
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteAdFromFirestore(
  adId: string,
  options?: {
    businessId?: string;
    businessName?: string;
    title?: string;
    source?: string;
    preserveBusiness?: boolean;
    deleteBusinessProfile?: boolean;
  }
): Promise<void> {
  const rawId = String(adId || '').trim();
  if (!rawId) return;

  sessionDeletedAdIds.add(rawId);
  invalidateFirestoreReadCaches('ad');

  if (typeof window !== 'undefined') {
    window.localStorage.removeItem('guiaponto_first_ad');
    window.localStorage.removeItem('guiaponto_editor_preview_ad');
  }

  const user = getVerifiedCurrentUser();
  const isLocalFirstAd =
    rawId.startsWith('ad-first-') ||
    rawId.startsWith('local-ad-') ||
    rawId === 'first-ad-published' ||
    rawId.endsWith('-local');
  const isBusinessBackedListing =
    options?.deleteBusinessProfile === true ||
    (options?.preserveBusiness !== true && options?.source === 'business-full-wipe');

  if (!user && !isLocalFirstAd) {
    throw new Error(
      'Sessão de administrador não verificada no Firebase. Faça login novamente com sua conta Admin para excluir no banco de dados.'
    );
  }

  await syncToServerRegistryMirror({ action: 'deleteAd', adId: rawId, businessId: options?.businessId });
  if (options?.businessId) {
    const syntheticBizAdId = sanitizeId(`ad-biz-${options.businessId}`);
    sessionDeletedAdIds.add(syntheticBizAdId);
    await syncToServerRegistryMirror({ action: 'deleteAd', adId: syntheticBizAdId, businessId: options.businessId });
  }
  if (isBusinessBackedListing) {
    const linkedBizId = (options?.businessId || rawId.replace(/^ad-biz-/, '')).trim();
    if (linkedBizId) {
      await syncToServerRegistryMirror({ action: 'deleteBusiness', businessId: linkedBizId, businessName: options?.businessName });
    }
  }

  let deletedBusiness = false;

  // 1. Delete from Cloud Firestore FIRST (before any local sync event fires!)
  if (user && !isLocalFirstAd && !isFirestoreQuotaCooldownActive()) {
    const path = `ads/${rawId}`;
    try {
      await deleteDoc(doc(db, 'ads', rawId));
    } catch (error) {
      if (isFirestoreQuotaError(error)) {
        markFirestoreQuotaExceeded();
      } else if (!isBusinessBackedListing) {
        handleFirestoreError(error, OperationType.DELETE, path);
      }
    }

    if (isBusinessBackedListing && !isFirestoreQuotaCooldownActive()) {
      const linkedBizId = (options?.businessId || rawId.replace(/^ad-biz-/, '')).trim();
      if (linkedBizId) {
        const bizPath = `businesses/${linkedBizId}`;
        try {
          await deleteDoc(doc(db, 'businesses', linkedBizId));
          deletedBusiness = true;
          removeLocalBusinessRegistry(linkedBizId, true);
          clearLegacyLocalBusinessIfMatches(linkedBizId, options?.businessName);
        } catch (error) {
          if (isFirestoreQuotaError(error)) {
            markFirestoreQuotaExceeded();
            deletedBusiness = true;
            removeLocalBusinessRegistry(linkedBizId, true);
            clearLegacyLocalBusinessIfMatches(linkedBizId, options?.businessName);
          } else {
            handleFirestoreError(error, OperationType.DELETE, bizPath);
          }
        }
      }
    }
  } else if (user && isLocalFirstAd && !isFirestoreQuotaCooldownActive() && options?.title) {
    // Also clean any matching Firestore ad created from the same local draft/title
    try {
      const uid = sanitizeId(user.uid);
      const ownerAdsSnap = await getDocs(
        query(collection(db, 'ads'), where('ownerId', '==', uid), limit(20))
      );
      const normTitle = normalizeDedupText(options.title);
      for (const d of ownerAdsSnap.docs) {
        const dTitle = normalizeDedupText(String(d.data()?.title || ''));
        if (normTitle && dTitle === normTitle) {
          sessionDeletedAdIds.add(d.id);
          await deleteDoc(d.ref).catch(() => {});
          await syncToServerRegistryMirror({ action: 'deleteAd', adId: d.id }).catch(() => {});
          removeLocalAdRegistry(d.id, true);
        }
      }
    } catch {
      // Non-fatal
    }
  } else if (isBusinessBackedListing) {
    const linkedBizId = (options?.businessId || rawId.replace(/^ad-biz-/, '')).trim();
    if (linkedBizId) {
      deletedBusiness = true;
      removeLocalBusinessRegistry(linkedBizId, true);
      clearLegacyLocalBusinessIfMatches(linkedBizId, options?.businessName);
    }
  }

  // 2. Clean local & snapshot caches silently
  removeLocalAdRegistry(rawId, true);
  if (options?.title) {
    const normTitle = normalizeDedupText(options.title);
    for (const localItem of readLocalAdsRegistry()) {
      if (normTitle && normalizeDedupText(localItem.title) === normTitle) {
        sessionDeletedAdIds.add(localItem.id);
        removeLocalAdRegistry(localItem.id, true);
      }
    }
  }
  clearLegacyLocalFirstAdIfMatches(rawId, options?.title);
  purgeFromSnapshotCache<FirestoreAdRecord>(
    SNAPSHOT_ADMIN_ADS_KEY,
    (a) => a.id === rawId || sessionDeletedAdIds.has(a.id)
  );
  if (user) {
    purgeFromSnapshotCache<FirestoreAdRecord>(
      `${SNAPSHOT_USER_ADS_PREFIX}${sanitizeId(user.uid)}`,
      (a) => a.id === rawId || sessionDeletedAdIds.has(a.id)
    );
  }
  if (deletedBusiness) {
    const linkedBizId = (options?.businessId || rawId.replace(/^ad-biz-/, '')).trim();
    if (linkedBizId) {
      purgeFromSnapshotCache<AdminBusinessFirestoreRecord>(
        SNAPSHOT_ADMIN_BUSINESSES_KEY,
        (b) => b.id === linkedBizId
      );
      purgeFromSnapshotCache<DirectoryBusiness>(
        SNAPSHOT_PUBLIC_DIRECTORY_KEY,
        (b) => b.id === linkedBizId
      );
    }
  }

  // 3. Invalidate all ad/business caches & notify listeners ONLY AFTER Firestore deletion has completed
  invalidateFirestoreReadCaches(deletedBusiness ? 'all' : 'ad');
  dispatchGuiapontoSyncEvent('ad');
  if (deletedBusiness) {
    dispatchGuiapontoSyncEvent('business');
  }
}

function mapAdDocToRecord(docId: string, data: Record<string, unknown>): FirestoreAdRecord {
  const statusRaw = String(data.status || 'Ativo');
  const status: FirestoreAdStatus =
    statusRaw === 'Pausado' || statusRaw === 'Expirado' || statusRaw === 'Pendente'
      ? statusRaw
      : 'Ativo';
  const rawImg = typeof data.image === 'string' ? data.image : undefined;
  const resolvedImage = rawImg ? sanitizeRemovableImageForFirestore(rawImg) : '';
  const resolvedGallery = Array.isArray(data.gallery)
    ? data.gallery.filter((g): g is string => typeof g === 'string' && g.trim().length > 0)
    : undefined;
  const createdAtIso =
    data.createdAt && typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
      ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
      : new Date(0).toISOString();
  const updatedAtIso =
    data.updatedAt && typeof (data.updatedAt as { toDate?: () => Date }).toDate === 'function'
      ? (data.updatedAt as { toDate: () => Date }).toDate().toISOString()
      : createdAtIso;

  return {
    id: docId,
    ownerId: String(data.ownerId || ''),
    businessId: typeof data.businessId === 'string' ? data.businessId : undefined,
    businessName: String(data.businessName || 'Negócio Cadastrado'),
    title: String(data.title || 'Anúncio Guiaponto'),
    category: typeof data.category === 'string' && data.category.trim()
      ? data.category.trim()
      : 'Serviços Profissionais & B2B',
    subcategory:
      typeof data.subcategory === 'string' && data.subcategory.trim()
        ? data.subcategory.trim()
        : Array.isArray(data.tags) &&
          typeof data.tags[0] === 'string' &&
          data.tags[0].trim() &&
          !/^(atendimento presencial|plano|guiaponto|whatsapp)/i.test(data.tags[0].trim())
        ? data.tags[0].trim()
        : undefined,
    price: String(data.price || 'Sob Consulta'),
    description: String(data.description || ''),
    city: String(data.city || 'Brasil'),
    whatsapp: isPlaceholderWhatsApp(String(data.whatsapp || '')) ? '' : String(data.whatsapp || ''),
    ...(typeof data.website === 'string' && normalizeOptionalWebsiteUrl(data.website)
      ? { website: normalizeOptionalWebsiteUrl(data.website) }
      : {}),
    image: resolvedImage,
    ...(resolvedGallery !== undefined ? { gallery: resolvedGallery } : {}),
    status,
    featured: Boolean(data.featured),
    clicks: typeof data.clicks === 'number' ? data.clicks : 0,
    impressions: typeof data.impressions === 'number' ? data.impressions : 0,
    createdAtLabel: formatFirestoreDatePtBr(data.createdAt),
    createdAtIso,
    updatedAtIso,
    source: 'firestore',
  };
}

export async function getUserAdsFromFirestore(
  forceRefresh = false
): Promise<FirestoreAdRecord[]> {
  const user = getVerifiedCurrentUser();
  const cacheUid = user ? sanitizeId(user.uid) : 'guest';
  const snapshotKey = `${SNAPSHOT_USER_ADS_PREFIX}${cacheUid}`;

  if (!forceRefresh) {
    const cached = userAdsCache.get(cacheUid);
    if (cached && Date.now() - cached.fetchedAt < READ_CACHE_TTL_MS) {
      return cached.data;
    }
    const existingPromise = userAdsInFlight.get(cacheUid);
    if (existingPromise) {
      return existingPromise;
    }
  } else {
    clearFirestoreQuotaCooldown();
  }

  const run = (async (): Promise<FirestoreAdRecord[]> => {
    const path = 'ads';
    const merged = new Map<string, FirestoreAdRecord>();
    let fetchedLiveFromFirestore = false;

    const [serverMirror, userBusinesses] = await Promise.all([
      fetchServerRegistryMirror(forceRefresh).catch(() => buildEmptyServerMirror()),
      user ? getUserBusinessesFromFirestore(forceRefresh).catch(() => []) : Promise.resolve([]),
    ]);

    const deletedAdSet = new Set([
      ...serverMirror.deletedAdIds,
      ...Array.from(sessionDeletedAdIds),
    ]);
    const userBizIds = new Set<string>();
    const userBizNames = new Set<string>();
    for (const biz of userBusinesses) {
      const bid = typeof biz.id === 'string' ? biz.id.trim() : '';
      const bname = typeof biz.name === 'string' ? normalizeDedupText(biz.name) : '';
      if (bid) userBizIds.add(bid);
      if (bname) userBizNames.add(bname);
    }

    const mergeUserAd = (incoming: FirestoreAdRecord) => {
      if (!incoming?.id || deletedAdSet.has(incoming.id)) return;
      const existing = merged.get(incoming.id);
      if (!existing) {
        merged.set(incoming.id, incoming);
        return;
      }
      const incomingIsNewer = isNewerIso(incoming.updatedAtIso, existing.updatedAtIso);
      const existingHasRealImg = Boolean(
        existing.image &&
          existing.image.trim().length > 0 &&
          existing.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
      );
      const incomingHasRealImg = Boolean(
        incoming.image &&
          incoming.image.trim().length > 0 &&
          incoming.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
      );
      if (incomingIsNewer || (!existingHasRealImg && incomingHasRealImg)) {
        merged.set(incoming.id, {
          ...existing,
          ...(incomingIsNewer ? incoming : {}),
          ...(incoming.image !== undefined && (incomingIsNewer || !existingHasRealImg)
            ? { image: incoming.image }
            : { image: existing.image }),
          ...(incoming.gallery !== undefined && (incomingIsNewer || !existing.gallery?.length)
            ? { gallery: incoming.gallery }
            : {}),
        });
      }
    };

    if (user && (forceRefresh || !isFirestoreQuotaCooldownActive())) {
      try {
        // Query WITHOUT orderBy so documents missing createdAt are never skipped
        const snap = await getDocs(
          query(
            collection(db, path),
            where('ownerId', '==', cacheUid),
            limit(60)
          )
        );
        fetchedLiveFromFirestore = true;
        for (const d of snap.docs) {
          if (!deletedAdSet.has(d.id)) {
            mergeUserAd(mapAdDocToRecord(d.id, d.data()));
          }
        }
      } catch (error: any) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      }

      // Also resolve active ads linked by businessId (e.g. previously created/edited from Admin)
      if (!isFirestoreQuotaCooldownActive() && userBizIds.size > 0) {
        for (const bizId of Array.from(userBizIds).slice(0, 10)) {
          try {
            const byBizSnap = await getDocs(
              query(
                collection(db, path),
                where('businessId', '==', bizId),
                where('status', '==', 'Ativo'),
                limit(10)
              )
            );
            for (const d of byBizSnap.docs) {
              if (!deletedAdSet.has(d.id)) {
                mergeUserAd(mapAdDocToRecord(d.id, d.data()));
              }
            }
          } catch {
            // Non-fatal: active-status businessId fallback query
          }
        }
      }
    }

    if (!fetchedLiveFromFirestore) {
      for (const snapAd of readSnapshotCache<FirestoreAdRecord>(snapshotKey)) {
        if (!deletedAdSet.has(snapAd.id)) {
          mergeUserAd(snapAd);
        }
      }
    }

    // Merge server mirror ads belonging to this user or their businesses
    for (const srvAd of serverMirror.ads) {
      if (!srvAd?.id || deletedAdSet.has(srvAd.id)) continue;
      const matchesOwner = Boolean(user && srvAd.ownerId === cacheUid);
      const matchesBizId = Boolean(srvAd.businessId && userBizIds.has(srvAd.businessId));
      const matchesLocalBizName = Boolean(
        srvAd.ownerId === 'local-merchant' &&
          srvAd.businessName &&
          userBizNames.has(normalizeDedupText(srvAd.businessName))
      );
      if (matchesOwner || matchesBizId || matchesLocalBizName) {
        mergeUserAd(srvAd as FirestoreAdRecord);
      }
    }

    for (const localAd of readLocalAdsRegistry()) {
      if (!deletedAdSet.has(localAd.id)) {
        const matchesUserOrBiz =
          !user ||
          localAd.ownerId === cacheUid ||
          localAd.ownerId === 'local-merchant' ||
          Boolean(localAd.businessId && userBizIds.has(localAd.businessId));
        if (matchesUserOrBiz) {
          mergeUserAd(localAd);
        }
      }
    }

    const deduped = deduplicateAdRecords(
      Array.from(merged.values()).filter((a) => !deletedAdSet.has(a.id))
    ).sort((a, b) => {
      const aTime = Date.parse(a.updatedAtIso || a.createdAtIso || '') || 0;
      const bTime = Date.parse(b.updatedAtIso || b.createdAtIso || '') || 0;
      return bTime - aTime;
    });

    if (fetchedLiveFromFirestore || deduped.length > 0) {
      userAdsCache.set(cacheUid, { data: deduped, fetchedAt: Date.now() });
      writeSnapshotCache(snapshotKey, deduped, 60, true);
    }
    return deduped;
  })();

  userAdsInFlight.set(cacheUid, run);
  try {
    return await run;
  } finally {
    userAdsInFlight.delete(cacheUid);
  }
}

export async function getAllAdsForAdmin(
  preloadedBusinesses?: AdminBusinessFirestoreRecord[],
  forceRefresh = false
): Promise<FirestoreAdRecord[]> {
  if (!forceRefresh) {
    if (adminAdsCache && Date.now() - adminAdsCache.fetchedAt < READ_CACHE_TTL_MS) {
      return adminAdsCache.data;
    }
    if (adminAdsInFlight) {
      return adminAdsInFlight;
    }
  } else {
    clearFirestoreQuotaCooldown();
  }

  const run = (async (): Promise<FirestoreAdRecord[]> => {
    const path = 'ads';
    const merged = new Map<string, FirestoreAdRecord>();
    const user = getVerifiedCurrentUser();
    let fetchedLiveFromFirestore = false;

    const serverMirrorPromise = fetchServerRegistryMirror(forceRefresh).catch(() =>
      buildEmptyServerMirror()
    );

    // 1. Live Firestore /ads collection WITHOUT orderBy so no doc missing createdAt is ever skipped
    if (user && (forceRefresh || !isFirestoreQuotaCooldownActive())) {
      try {
        const snap = await getDocs(query(collection(db, path), limit(200)));
        fetchedLiveFromFirestore = true;
        for (const d of snap.docs) {
          merged.set(d.id, mapAdDocToRecord(d.id, d.data()));
        }
      } catch (error: any) {
        if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
        if (error?.code === 'permission-denied') {
          handleFirestoreError(error, OperationType.LIST, path);
        }
        console.warn('[Admin Ads Sync] Fallback para cache local:', error);
      }
    }

    const serverMirror = await serverMirrorPromise;
    const deletedAdSet = new Set(serverMirror.deletedAdIds);
    const deletedBizSet = new Set(serverMirror.deletedBusinessIds);

    // 1b. If Firestore was unavailable/quota-limited, hydrate from last verified snapshot so ads stay visible
    if (!fetchedLiveFromFirestore) {
      for (const snapAd of readSnapshotCache<FirestoreAdRecord>(SNAPSHOT_ADMIN_ADS_KEY)) {
        if (
          !deletedAdSet.has(snapAd.id) &&
          !(snapAd.businessId && deletedBizSet.has(snapAd.businessId)) &&
          !merged.has(snapAd.id)
        ) {
          merged.set(snapAd.id, snapAd);
        }
      }
    }

    const mergeIncomingAd = (incoming: Partial<FirestoreAdRecord> & { id: string }) => {
      if (
        !incoming?.id ||
        deletedAdSet.has(incoming.id) ||
        (incoming.businessId && deletedBizSet.has(incoming.businessId))
      ) {
        return;
      }
      const existing = merged.get(incoming.id);
      if (existing) {
        const incomingIsNewer = isNewerIso(incoming.updatedAtIso, existing.updatedAtIso);
        const existingHasRealImg = Boolean(
          existing.image &&
          existing.image.trim().length > 0 &&
          existing.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
        );
        const incomingHasRealImg = Boolean(
          incoming.image &&
          incoming.image.trim().length > 0 &&
          incoming.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
        );
        if (incomingIsNewer || (!existingHasRealImg && incomingHasRealImg)) {
          merged.set(incoming.id, {
            ...existing,
            ...(incomingIsNewer && incoming.businessId ? { businessId: incoming.businessId } : {}),
            ...(incomingIsNewer && incoming.businessName ? { businessName: incoming.businessName } : {}),
            ...(incomingIsNewer && incoming.title ? { title: incoming.title } : {}),
            ...(incomingIsNewer && incoming.category ? { category: incoming.category } : {}),
            ...(incomingIsNewer && incoming.subcategory !== undefined ? { subcategory: incoming.subcategory } : {}),
            ...(incomingIsNewer && incoming.price ? { price: incoming.price } : {}),
            ...(incomingIsNewer && incoming.description !== undefined ? { description: incoming.description } : {}),
            ...(incomingIsNewer && incoming.city ? { city: incoming.city } : {}),
            ...(incomingIsNewer && incoming.whatsapp !== undefined ? { whatsapp: incoming.whatsapp } : {}),
            ...(incomingIsNewer && incoming.website !== undefined ? { website: incoming.website } : {}),
            ...(incomingIsNewer && incoming.status ? { status: incoming.status } : {}),
            ...(incomingIsNewer && typeof incoming.featured === 'boolean' ? { featured: incoming.featured } : {}),
            ...(incoming.image !== undefined && (incomingIsNewer || !existingHasRealImg)
              ? { image: incoming.image }
              : {}),
            ...(incoming.gallery !== undefined && (incomingIsNewer || !existing.gallery?.length)
              ? { gallery: incoming.gallery }
              : {}),
            ...(incoming.updatedAtIso ? { updatedAtIso: incoming.updatedAtIso } : {}),
          });
        }
        return;
      }

      if (!incoming.title && !incoming.businessName) return;
      merged.set(incoming.id, {
        id: incoming.id,
        ownerId: incoming.ownerId || 'local-merchant',
        ...(incoming.businessId ? { businessId: incoming.businessId } : {}),
        businessName: incoming.businessName || incoming.title || 'Negócio Cadastrado',
        title: incoming.title || incoming.businessName || 'Anúncio Guiaponto',
        category: incoming.category || 'Serviços Profissionais & B2B',
        ...(incoming.subcategory ? { subcategory: incoming.subcategory } : {}),
        price: incoming.price || 'Sob Consulta',
        description: incoming.description || '',
        city: incoming.city || 'Brasil',
        whatsapp: incoming.whatsapp || '',
        ...(incoming.website ? { website: incoming.website } : {}),
        image: incoming.image || '',
        ...(incoming.gallery ? { gallery: incoming.gallery } : {}),
        status: incoming.status || 'Ativo',
        featured: Boolean(incoming.featured),
        clicks: incoming.clicks ?? 0,
        impressions: incoming.impressions ?? 0,
        createdAtLabel: incoming.createdAtLabel || formatFirestoreDatePtBr(incoming.createdAtIso),
        createdAtIso: incoming.createdAtIso || new Date(0).toISOString(),
        updatedAtIso: incoming.updatedAtIso || incoming.createdAtIso,
        source: incoming.source || 'local',
      });
    };

    // 1c. Merge server mirror ads (cross-session / cross-browser / quota-safe sync)
    for (const srvAd of serverMirror.ads) {
      if (srvAd?.id) mergeIncomingAd(srvAd as FirestoreAdRecord);
    }

    // 2. Merge local ads registry (immediately shows edits or ads created before Firestore read catches up)
    for (const localAd of readLocalAdsRegistry()) {
      mergeIncomingAd(localAd);
    }

    // 3. Also check legacy guiaponto_first_ad key from initial registration modal
    if (typeof window !== 'undefined') {
      try {
        const rawFirstAd = window.localStorage.getItem('guiaponto_first_ad');
        const rawRegBiz = window.localStorage.getItem('guiaponto_registered_business');
        if (rawFirstAd) {
          const firstAd = JSON.parse(rawFirstAd) as Record<string, any>;
          const regBiz = rawRegBiz ? (JSON.parse(rawRegBiz) as Record<string, any>) : null;
          const firstTitle = String(firstAd?.title || '').trim();
          const legacyAdId = firstTitle ? sanitizeId(`ad-first-${firstTitle.slice(0, 20)}`) : '';
          const rawFirstStatus = String(firstAd?.status || 'Ativo');
          const resolvedFirstStatus: FirestoreAdStatus =
            rawFirstStatus === 'Pausado' || rawFirstStatus === 'Expirado' || rawFirstStatus === 'Pendente'
              ? rawFirstStatus
              : 'Ativo';
          const resolvedFirstWebsite = normalizeOptionalWebsiteUrl(
            String(firstAd?.website || regBiz?.website || '')
          );
          if (
            firstTitle &&
            legacyAdId &&
            !deletedAdSet.has(legacyAdId) &&
            !Array.from(merged.values()).some(
              (a) => a.title.trim().toLowerCase() === firstTitle.toLowerCase()
            )
          ) {
            merged.set(legacyAdId, {
              id: legacyAdId,
              ownerId: user?.uid || 'local-merchant',
              businessName: String(regBiz?.businessName || 'Empresa Cadastrada'),
              title: firstTitle,
              category: String(firstAd.category || regBiz?.category || 'Serviços Profissionais'),
              ...((firstAd.subcategory || regBiz?.subcategory)
                ? { subcategory: String(firstAd.subcategory || regBiz?.subcategory).trim() }
                : {}),
              price: String(firstAd.price || 'Atendimento via WhatsApp'),
              description: String(firstAd.description || ''),
              city: String(regBiz?.cityRegion || 'Brasil'),
              whatsapp: String(regBiz?.whatsapp || ''),
              ...(resolvedFirstWebsite ? { website: resolvedFirstWebsite } : {}),
              image: '',
              status: resolvedFirstStatus,
              featured: false,
              clicks: 0,
              impressions: 0,
              createdAtLabel: 'Recente',
              createdAtIso: String(regBiz?.createdAt || new Date(0).toISOString()),
              source: 'local',
            });
          }
        }
      } catch {
        // Ignore malformed storage
      }
    }

    // 4. Reconcile linked businesses & backfill missing real photo/gallery/subcategory/website
    try {
      const allBusinesses =
        preloadedBusinesses ?? (await getAllBusinessesForAdmin(forceRefresh));
      const bizById = new Map<string, AdminBusinessFirestoreRecord>();
      const bizByNormName = new Map<string, AdminBusinessFirestoreRecord>();
      for (const b of allBusinesses) {
        if (deletedBizSet.has(b.id)) continue;
        bizById.set(b.id, b);
        const normB = normalizeDedupText(b.name);
        if (normB && !bizByNormName.has(normB)) bizByNormName.set(normB, b);
      }

      const existingBusinessIds = new Set<string>();
      const existingBusinessNames = new Set<string>();

      for (const [adKey, ad] of merged.entries()) {
        if (ad.businessId) existingBusinessIds.add(ad.businessId);
        const norm = normalizeDedupText(ad.businessName);
        if (norm) existingBusinessNames.add(norm);

        const linkedBiz =
          (ad.businessId ? bizById.get(ad.businessId) : undefined) ||
          (norm ? bizByNormName.get(norm) : undefined);

        if (linkedBiz) {
          const adHasRealImg = Boolean(
            ad.image && ad.image.trim().length > 0 && ad.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
          );
          const bizHasRealImg = Boolean(
            linkedBiz.image &&
            linkedBiz.image.trim().length > 0 &&
            linkedBiz.image.trim() !== DEFAULT_AD_FALLBACK_IMAGE
          );
          const bizIsNotOlderThanAd = !isNewerIso(ad.updatedAtIso, linkedBiz.updatedAtIso);

          const nextSubcategory = !ad.subcategory && linkedBiz.subcategory?.trim()
            ? linkedBiz.subcategory.trim()
            : ad.subcategory;
          const nextImage = !adHasRealImg && bizHasRealImg && bizIsNotOlderThanAd
            ? linkedBiz.image
            : ad.image;
          const nextGallery = (!ad.gallery || ad.gallery.length === 0) && linkedBiz.gallery?.length
            ? linkedBiz.gallery
            : ad.gallery;
          const nextWebsite = !ad.website && linkedBiz.website ? linkedBiz.website : ad.website;

          if (
            nextSubcategory !== ad.subcategory ||
            nextImage !== ad.image ||
            nextGallery !== ad.gallery ||
            nextWebsite !== ad.website
          ) {
            merged.set(adKey, {
              ...ad,
              ...(nextSubcategory ? { subcategory: nextSubcategory } : {}),
              ...(nextImage !== undefined ? { image: nextImage } : {}),
              ...(nextGallery ? { gallery: nextGallery } : {}),
              ...(nextWebsite ? { website: nextWebsite } : {}),
            });
          }
        }
      }

      const seenSyntheticBizNames = new Set<string>();
      for (const biz of allBusinesses) {
        if (deletedBizSet.has(biz.id)) continue;
        if (
          (biz as any).adDeleted ||
          (biz as any).hasAd === false ||
          (biz as any).adSuppressed
        ) {
          continue;
        }
        const normBiz = normalizeDedupText(biz.name);
        const syntheticId = sanitizeId(`ad-biz-${biz.id}`);
        if (deletedAdSet.has(syntheticId)) continue;
        const alreadyRepresented =
          merged.has(syntheticId) ||
          existingBusinessIds.has(biz.id) ||
          (normBiz.length > 0 && existingBusinessNames.has(normBiz)) ||
          (normBiz.length > 0 && seenSyntheticBizNames.has(normBiz));

        if (!alreadyRepresented) {
          if (normBiz) seenSyntheticBizNames.add(normBiz);
          const mappedStatus: FirestoreAdStatus =
            biz.status === 'active'
              ? 'Ativo'
              : biz.status === 'paused' || biz.status === 'suspended'
              ? 'Pausado'
              : 'Pendente';

          merged.set(syntheticId, {
            id: syntheticId,
            ownerId: biz.ownerId || user?.uid || 'local-merchant',
            businessId: biz.id,
            businessName: biz.name,
            title: biz.name,
            category: biz.category || 'Serviços Profissionais & B2B',
            ...(biz.subcategory ? { subcategory: biz.subcategory } : {}),
            price: 'Sob Consulta',
            description:
              biz.description ||
              `Ficha comercial de ${biz.name} em ${biz.city || 'Brasil'} publicada na vitrine do Guiaponto.`,
            city: biz.city || 'Brasil',
            whatsapp: isPlaceholderWhatsApp(biz.whatsapp || '') ? '' : biz.whatsapp || '',
            ...(biz.website ? { website: biz.website } : {}),
            image: biz.image || '',
            ...(biz.gallery && biz.gallery.length > 0 ? { gallery: biz.gallery } : {}),
            status: mappedStatus,
            featured: Boolean(biz.featured),
            clicks: 0,
            impressions: 0,
            createdAtLabel: biz.joinedAt || 'Recente',
            createdAtIso: biz.createdAtIso || new Date(0).toISOString(),
            updatedAtIso: biz.updatedAtIso || biz.createdAtIso,
            source: 'business',
          });
        }
      }
    } catch (bizMergeErr) {
      console.warn('[Admin Ads Sync] Non-fatal business listing merge warning:', bizMergeErr);
    }

    const deduped = deduplicateAdRecords(Array.from(merged.values()));
    adminAdsCache = { data: deduped, fetchedAt: Date.now() };
    writeSnapshotCache(SNAPSHOT_ADMIN_ADS_KEY, deduped, 300, true);
    return deduped;
  })();

  adminAdsInFlight = run;
  try {
    return await run;
  } finally {
    adminAdsInFlight = null;
  }
}

/**
 * Permanently purges duplicate documents from Cloud Firestore `/ads` (same normalized businessName + title)
 * and `/businesses` (same normalized name + ownerId) while preserving the highest-quality canonical document.
 */
export async function cleanupDuplicateAdsAsAdmin(): Promise<{
  removedAdsCount: number;
  removedBusinessesCount: number;
}> {
  const user = getVerifiedCurrentUser();
  if (!user) {
    throw new Error(
      'Sessão de administrador não verificada no Firebase. Faça login com sua conta Admin para limpar duplicados.'
    );
  }

  let removedAdsCount = 0;
  let removedBusinessesCount = 0;

  // 1. Clean duplicate /ads docs in Firestore
  try {
    const adsSnap = await getDocs(query(collection(db, 'ads'), limit(500)));
    const adGroups = new Map<string, Array<{ id: string; record: FirestoreAdRecord }>>();
    const catalog = getCatalogForSanitization();
    for (const d of adsSnap.docs) {
      const rec = mapAdDocToRecord(d.id, d.data());
      const normBiz = normalizeDedupText(rec.businessName);
      const normTitle = normalizeDedupText(rec.title);
      if (!normBiz || !normTitle) continue;
      // Sanitize stale cross-category subcategory on active ads while scanning
      const rawSub = typeof d.data().subcategory === 'string' ? d.data().subcategory : '';
      if (rawSub && !sanitizeSubcategoryForCategory(rec.category, rawSub, catalog)) {
        try {
          await updateDoc(d.ref, { subcategory: '', updatedAt: serverTimestamp() });
        } catch {
          // Non-fatal
        }
      }
      const key = isPlaceholderBusinessName(rec.businessName)
        ? `owner-placeholder::${rec.ownerId}`
        : `${normBiz}::${normTitle}`;
      const list = adGroups.get(key) || [];
      list.push({ id: d.id, record: rec });
      adGroups.set(key, list);
    }

    const adsToDelete: string[] = [];
    for (const group of adGroups.values()) {
      if (group.length <= 1) continue;
      group.sort((a, b) => {
        const diff = scoreAdRecordQuality(b.record) - scoreAdRecordQuality(a.record);
        if (diff !== 0) return diff;
        return String(b.record.createdAtIso || '').localeCompare(String(a.record.createdAtIso || ''));
      });
      // Keep group[0], delete group[1..n]
      for (let i = 1; i < group.length; i++) {
        adsToDelete.push(group[i].id);
      }
    }

    for (const dupId of adsToDelete) {
      await deleteDoc(doc(db, 'ads', dupId));
      removeLocalAdRegistry(dupId, true);
      removedAdsCount++;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'ads');
  }

  // 2. Clean duplicate /businesses docs in Firestore (same normalized name + orphan placeholder docs like "Minha Empresa")
  try {
    const bizSnap = await getDocs(query(collection(db, 'businesses'), limit(500)));
    const catalog = getCatalogForSanitization();
    const bizDocs = bizSnap.docs.map((d) => {
      const data = d.data();
      const name = String(data.name || '');
      const ownerId = String(data.ownerId || '');
      const category = String(data.category || '');
      const sub = typeof data.subcategory === 'string' ? data.subcategory : '';
      const publicPath = typeof data.publicPath === 'string' ? normalizePublicPath(data.publicPath) : '';
      const unitKey = normalizeDedupText(
        publicPath ||
          [
            typeof data.unitLabel === 'string' ? data.unitLabel : '',
            typeof data.city === 'string' ? data.city : '',
            typeof data.bairro === 'string' ? data.bairro : typeof data.neighborhood === 'string' ? data.neighborhood : '',
            typeof data.address === 'string' ? data.address : '',
          ]
            .filter(Boolean)
            .join('::')
      );
      const score =
        (isPlaceholderBusinessName(name) ? -50 : 25) +
        (data.status === 'active' ? 20 : 0) +
        (data.verified ? 15 : 0) +
        (data.featured ? 10 : 0) +
        (typeof data.image === 'string' && data.image.trim().length > 10 ? 8 : 0) +
        (Array.isArray(data.gallery) && data.gallery.length > 0 ? 5 : 0) +
        (typeof data.description === 'string' && data.description.trim().length > 20 ? 4 : 0);
      const createdAtIso =
        data.createdAt && typeof (data.createdAt as { toDate?: () => Date }).toDate === 'function'
          ? (data.createdAt as { toDate: () => Date }).toDate().toISOString()
          : new Date(0).toISOString();
      return { id: d.id, ref: d.ref, name, ownerId, category, sub, unitKey, score, createdAtIso };
    });

    const ownersWithRealBiz = new Set(
      bizDocs.filter((b) => b.ownerId && !isPlaceholderBusinessName(b.name)).map((b) => b.ownerId)
    );

    const bizGroups = new Map<string, typeof bizDocs>();
    const bizToDelete = new Set<string>();

    for (const b of bizDocs) {
      // Remove orphan placeholder docs ("Minha Empresa") whenever the same owner has a real named company
      if (isPlaceholderBusinessName(b.name) && b.ownerId && ownersWithRealBiz.has(b.ownerId)) {
        bizToDelete.add(b.id);
        continue;
      }
      // Also clear stale cross-category subcategory leaks (e.g. "Açaiteria" on "Educação")
      if (b.sub && !sanitizeSubcategoryForCategory(b.category, b.sub, catalog)) {
        try {
          await updateDoc(b.ref, { subcategory: '', updatedAt: serverTimestamp() });
        } catch {
          // Non-fatal
        }
      }
      const normName = normalizeDedupText(b.name);
      if (!normName) continue;
      // Preserve distinct units of the same brand across different unitKeys/addresses
      const groupKey = `${normName}::${b.unitKey || b.id}`;
      const list = bizGroups.get(groupKey) || [];
      list.push(b);
      bizGroups.set(groupKey, list);
    }

    for (const group of bizGroups.values()) {
      if (group.length <= 1) continue;
      group.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.createdAtIso.localeCompare(a.createdAtIso);
      });
      for (let i = 1; i < group.length; i++) {
        bizToDelete.add(group[i].id);
      }
    }

    for (const dupBizId of bizToDelete) {
      await deleteDoc(doc(db, 'businesses', dupBizId));
      removeLocalBusinessRegistry(dupBizId, true);
      removedBusinessesCount++;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'businesses');
  }

  // 3. Also deduplicate localStorage registries silently
  try {
    if (typeof window !== 'undefined') {
      const cleanLocalAds = deduplicateAdRecords(readLocalAdsRegistry());
      window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(cleanLocalAds));

      const rawLocalBiz = readLocalBusinessesRegistry();
      const hasRealLocalBiz = rawLocalBiz.some((b) => !isPlaceholderBusinessName(b.name));
      const seenLocalBiz = new Set<string>();
      const cleanLocalBiz = rawLocalBiz.filter((b) => {
        if (hasRealLocalBiz && isPlaceholderBusinessName(b.name)) return false;
        const key = `${normalizeDedupText(b.name)}::${normalizeDedupText(
          b.publicPath || `${b.city}|${b.unitLabel || b.address || b.id}`
        )}`;
        if (!normalizeDedupText(b.name) || seenLocalBiz.has(key)) return false;
        seenLocalBiz.add(key);
        return true;
      });
      window.localStorage.setItem(LOCAL_BUSINESSES_REGISTRY_KEY, JSON.stringify(cleanLocalBiz));
    }
  } catch {
    // Ignore storage error
  }

  dispatchGuiapontoSyncEvent('business');
  dispatchGuiapontoSyncEvent('ad');
  return { removedAdsCount, removedBusinessesCount };
}

// =========================================================================
// 11. WHATSAPP DEFAULT GREETING TEMPLATES (ID-Scoped Firestore + Local Sync)
// =========================================================================
export interface OwnerBusinessGreetingContext {
  id: string;
  name: string;
  whatsapp: string;
  whatsappGreetingTemplate?: string;
}

/**
 * Resolves the signed-in merchant's primary business record from Firestore
 * (strictly matched by preferredBusinessId or ownerId == currentUser.uid)
 * with safe fallback to the local registry so the greeting generator always
 * binds to the exact business ID.
 */
export async function fetchOwnerPrimaryBusinessForGreeting(params?: {
  preferredBusinessId?: string | null;
  preferredBusinessName?: string | null;
}): Promise<OwnerBusinessGreetingContext | null> {
  const preferredId = params?.preferredBusinessId
    ? sanitizeId(params.preferredBusinessId)
    : '';
  const preferredNameLower = String(params?.preferredBusinessName || '')
    .trim()
    .toLowerCase();
  const user = getVerifiedCurrentUser();

  // 1. Direct lookup by exact Firestore document ID when available
  if (preferredId) {
    try {
      const snap = await getDoc(doc(db, 'businesses', preferredId));
      if (snap.exists()) {
        const data = snap.data();
        const template =
          typeof data.whatsappGreetingTemplate === 'string' &&
          data.whatsappGreetingTemplate.trim()
            ? data.whatsappGreetingTemplate.trim()
            : getSavedWhatsAppGreeting(
                snap.id,
                String(data.name || params?.preferredBusinessName || '')
              ) || undefined;
        return {
          id: snap.id,
          name: String(data.name || params?.preferredBusinessName || 'Meu Negócio'),
          whatsapp: String(data.whatsapp || ''),
          whatsappGreetingTemplate: template,
        };
      }
    } catch {
      // Fall through to owner query / local registry
    }
  }

  // 2. Owner-scoped Firestore query (bounded with limit(5))
  if (user) {
    try {
      const uid = sanitizeId(user.uid);
      const q = query(
        collection(db, 'businesses'),
        where('ownerId', '==', uid),
        limit(5)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const matchedDoc =
          (preferredNameLower
            ? snap.docs.find(
                (d) =>
                  String(d.data().name || '')
                    .trim()
                    .toLowerCase() === preferredNameLower
              )
            : undefined) || snap.docs[0];
        const data = matchedDoc.data();
        const template =
          typeof data.whatsappGreetingTemplate === 'string' &&
          data.whatsappGreetingTemplate.trim()
            ? data.whatsappGreetingTemplate.trim()
            : getSavedWhatsAppGreeting(
                matchedDoc.id,
                String(data.name || '')
              ) || undefined;
        return {
          id: matchedDoc.id,
          name: String(data.name || params?.preferredBusinessName || 'Meu Negócio'),
          whatsapp: String(data.whatsapp || ''),
          whatsappGreetingTemplate: template,
        };
      }
    } catch {
      // Non-fatal fallback to local registry
    }
  }

  // 3. Fallback to local business registry (exact ID first, then exact name)
  const localEntries = readLocalBusinessesRegistry();
  const localMatch =
    (preferredId
      ? localEntries.find((entry) => entry.id === preferredId)
      : undefined) ||
    (preferredNameLower
      ? localEntries.find(
          (entry) => entry.name.trim().toLowerCase() === preferredNameLower
        )
      : undefined) ||
    localEntries[0];

  if (localMatch) {
    const template =
      localMatch.whatsappGreetingTemplate?.trim() ||
      getSavedWhatsAppGreeting(localMatch.id, localMatch.name) ||
      undefined;
    return {
      id: localMatch.id,
      name: localMatch.name,
      whatsapp: localMatch.whatsapp,
      whatsappGreetingTemplate: template,
    };
  }

  return null;
}

/**
 * Persists a business owner's default WhatsApp greeting message both to
 * ID-scoped localStorage (instant preview/fallback) and to Cloud Firestore
 * at `/businesses/{businessId}.whatsappGreetingTemplate`.
 */
export async function saveBusinessWhatsAppGreeting(params: {
  businessId?: string | null;
  businessName: string;
  greetingTemplate: string;
}): Promise<{ savedToFirestore: boolean; businessId: string }> {
  const cleanTemplate = sanitizeText(params.greetingTemplate, 600);
  const cleanName = sanitizeText(params.businessName, 140, 'Negócio Local');
  const user = getVerifiedCurrentUser();

  let targetBusinessId = params.businessId ? sanitizeId(params.businessId) : '';

  // Resolve target ID from Firestore owner docs if not explicitly provided
  if (!targetBusinessId && user) {
    try {
      const uid = sanitizeId(user.uid);
      const q = query(
        collection(db, 'businesses'),
        where('ownerId', '==', uid),
        limit(5)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const lowerName = cleanName.toLowerCase();
        const bestDoc =
          snap.docs.find(
            (d) => String(d.data().name || '').trim().toLowerCase() === lowerName
          ) || snap.docs[0];
        targetBusinessId = bestDoc.id;
      }
    } catch {
      // Ignore lookup failure; continue with local fallback
    }
  }

  // Fallback to matching local registry entry ID
  if (!targetBusinessId) {
    const localEntries = readLocalBusinessesRegistry();
    const lowerName = cleanName.toLowerCase();
    const localMatch = localEntries.find(
      (entry) => entry.name.trim().toLowerCase() === lowerName
    );
    targetBusinessId =
      localMatch?.id ||
      sanitizeId(`biz-local-${cleanName.toLowerCase().slice(0, 40)}`);
  }

  // 1. Always save locally scoped by businessId (and mirrored in local business registry)
  saveWhatsAppGreetingLocally({
    businessId: targetBusinessId,
    businessName: cleanName,
    template: cleanTemplate,
  });

  if (typeof window !== 'undefined') {
    try {
      const localEntries = readLocalBusinessesRegistry();
      const existingIdx = localEntries.findIndex(
        (entry) =>
          entry.id === targetBusinessId ||
          entry.name.trim().toLowerCase() === cleanName.toLowerCase()
      );
      if (existingIdx >= 0) {
        const updatedEntry: LocalBusinessRegistryEntry = {
          ...localEntries[existingIdx],
          whatsappGreetingTemplate: cleanTemplate,
        };
        upsertLocalBusinessRegistry(updatedEntry);
      }
    } catch {
      // Non-fatal
    }
  }

  invalidateVerifiedWhatsAppCache(targetBusinessId);

  // 2. Sync to Cloud Firestore when authenticated and document exists
  if (!user || !targetBusinessId) {
    return { savedToFirestore: false, businessId: targetBusinessId };
  }

  const docRef = doc(db, 'businesses', targetBusinessId);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      return { savedToFirestore: false, businessId: targetBusinessId };
    }

    await updateDoc(docRef, {
      whatsappGreetingTemplate: cleanTemplate,
      updatedAt: serverTimestamp(),
    });

    invalidateVerifiedWhatsAppCache(targetBusinessId);
    dispatchGuiapontoSyncEvent('business');
    return { savedToFirestore: true, businessId: targetBusinessId };
  } catch (error: any) {
    // If user is in demo/preview mode without ownership of the sample doc, keep local persistence cleanly
    if (error?.code === 'permission-denied') {
      return { savedToFirestore: false, businessId: targetBusinessId };
    }
    console.warn('[WhatsAppGreeting] Sync Firestore fallback:', error);
    return { savedToFirestore: false, businessId: targetBusinessId };
  }
}

// =========================================================================
// 12. USER PROFILE & AVATAR PERSISTENCE (Firebase Auth, Firestore & Local Cache)
// =========================================================================

export interface SaveUserProfilePayload {
  ownerUid?: string;
  name: string;
  email?: string;
  phone?: string;
  avatar?: string;
  bio?: string;
  businessName?: string;
}

export interface SaveUserProfileResult {
  savedToFirestore: boolean;
  savedLocally: boolean;
  avatarUrl: string;
  name: string;
  error?: string;
}

export const LOCAL_USER_PROFILE_CUSTOM_KEY = 'guiaponto_user_profile_custom_v1';

export function readSavedUserProfileCustom(): SaveUserProfilePayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_USER_PROFILE_CUSTOM_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SaveUserProfilePayload;
    const user = getVerifiedCurrentUser();
    if (user && parsed?.ownerUid && parsed.ownerUid !== sanitizeId(user.uid)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function writeSavedUserProfileCustom(profile: SaveUserProfilePayload): void {
  if (typeof window === 'undefined') return;
  try {
    const user = getVerifiedCurrentUser();
    const payload: SaveUserProfilePayload = {
      ...profile,
      ...(user ? { ownerUid: sanitizeId(user.uid) } : profile.ownerUid ? { ownerUid: profile.ownerUid } : {}),
    };
    window.localStorage.setItem(LOCAL_USER_PROFILE_CUSTOM_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal
  }
}

export async function saveUserProfileToFirestore(
  params: SaveUserProfilePayload
): Promise<SaveUserProfileResult> {
  const user = getVerifiedCurrentUser();
  const cleanName = sanitizeWithMin(params.name, 1, 120, 'Usuário Guiaponto');
  const cleanEmail = params.email ? sanitizeText(params.email, 180) : '';
  const cleanPhone = params.phone ? sanitizeText(params.phone, 32) : '';
  const cleanAvatar = params.avatar ? params.avatar.trim() : '';
  const cleanBio = params.bio ? sanitizeText(params.bio, 1000) : '';
  const cleanBusinessName = params.businessName ? sanitizeText(params.businessName, 140) : '';

  // 1. Strictly persist only personal account profile in localStorage (NEVER mutate company/ad listings)
  writeSavedUserProfileCustom({
    ...(user ? { ownerUid: sanitizeId(user.uid) } : {}),
    name: cleanName,
    email: cleanEmail,
    phone: cleanPhone,
    avatar: cleanAvatar,
    bio: cleanBio,
    businessName: cleanBusinessName,
  });

  if (!user) {
    return {
      savedToFirestore: false,
      savedLocally: true,
      avatarUrl: cleanAvatar,
      name: cleanName,
    };
  }

  const uid = sanitizeId(user.uid);

  // 2. Update Firebase Auth user profile (displayName & photoURL) if photo is a valid URL
  try {
    const isWebUrl = cleanAvatar.startsWith('https://') || cleanAvatar.startsWith('http://');
    const authPhoto = isWebUrl && cleanAvatar.length <= 1500 ? cleanAvatar : undefined;
    await updateProfile(user, {
      displayName: cleanName,
      ...(authPhoto !== undefined ? { photoURL: authPhoto } : {}),
    });
  } catch (authErr) {
    console.warn('[saveUserProfileToFirestore] Non-fatal auth updateProfile warning:', authErr);
  }

  let savedPublic = false;
  let savedPrivate = false;

  // 3. Update Firestore /users/{uid}/public/profile (strictly honoring firestore.rules)
  try {
    const publicRef = doc(db, 'users', uid, 'public', 'profile');
    const existingPub = await getDoc(publicRef);
    const isWebUrl = cleanAvatar.startsWith('https://') || cleanAvatar.startsWith('http://');
    const firestorePhoto = isWebUrl && cleanAvatar.length <= 500 ? cleanAvatar : undefined;

    if (existingPub.exists()) {
      const pubUpdates: Record<string, unknown> = {
        displayName: cleanName,
        updatedAt: serverTimestamp(),
      };
      if (firestorePhoto !== undefined) {
        pubUpdates.photoURL = firestorePhoto;
      }
      await updateDoc(publicRef, pubUpdates);
      savedPublic = true;
    } else {
      await setDoc(publicRef, {
        uid,
        displayName: cleanName,
        ...(firestorePhoto ? { photoURL: firestorePhoto } : {}),
        role: 'merchant',
        city: 'Brasil',
        xp: 0,
        level: 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      savedPublic = true;
    }
  } catch (pubErr) {
    console.warn('[saveUserProfileToFirestore] Non-fatal public profile update warning:', pubErr);
  }

  // 4. Update Firestore /users/{uid}/private/info
  try {
    const privateRef = doc(db, 'users', uid, 'private', 'info');
    const existingPriv = await getDoc(privateRef);
    const targetEmail = cleanEmail || user.email || '';

    if (existingPriv.exists()) {
      const privUpdates: Record<string, unknown> = {
        updatedAt: serverTimestamp(),
      };
      if (targetEmail.length >= 3) {
        privUpdates.email = targetEmail;
      }
      if (cleanPhone) {
        privUpdates.phone = cleanPhone;
      }
      await updateDoc(privateRef, privUpdates);
      savedPrivate = true;
    } else {
      await setDoc(privateRef, {
        uid,
        ...(targetEmail.length >= 3 ? { email: targetEmail } : {}),
        ...(cleanPhone ? { phone: cleanPhone } : {}),
        notifyOnWhatsAppForm: true,
        notifyOnLandingPageForm: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      savedPrivate = true;
    }
  } catch (privErr) {
    console.warn('[saveUserProfileToFirestore] Non-fatal private profile update warning:', privErr);
  }

  return {
    savedToFirestore: savedPublic || savedPrivate,
    savedLocally: true,
    avatarUrl: cleanAvatar,
    name: cleanName,
  };
}



