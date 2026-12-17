/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { slugifySegment } from '../utils/businessUrl';
import { parseCityAndUf } from '../utils/cepLookup';

// =========================================================================
// 1. GLOBAL SETTINGS LOCAL + EVENT SYNC (Item 5 & 6)
// =========================================================================
export const GLOBAL_SETTINGS_STORAGE_KEY = 'guiaponto_global_free_plan_config';
export const GUIAPONTO_GLOBAL_SETTINGS_EVENT = 'guiaponto:global-settings-updated';

export interface PlatformGlobalSettings {
  freePlanAdLimit: number;
  freePlanAiAssistantEnabled: boolean;
  freePlanAiAssistantQuota: number;
  freePlanAdOptimizerEnabled: boolean;
  freePlanAdOptimizerQuota: number;
  freePlanClickLimit: number;
  freePlanPhotoLimit: number;
  cityCentralizationEnabled: boolean;
  aiAutoModerationEnabled: boolean;
}

export const DEFAULT_PLATFORM_GLOBAL_SETTINGS: PlatformGlobalSettings = {
  freePlanAdLimit: 1,
  freePlanAiAssistantEnabled: false,
  freePlanAiAssistantQuota: 0,
  freePlanAdOptimizerEnabled: false,
  freePlanAdOptimizerQuota: 0,
  freePlanClickLimit: 10,
  freePlanPhotoLimit: 1,
  cityCentralizationEnabled: true,
  aiAutoModerationEnabled: true,
};

export function readLocalGlobalSettings(): PlatformGlobalSettings {
  if (typeof window === 'undefined') return { ...DEFAULT_PLATFORM_GLOBAL_SETTINGS };
  try {
    const raw = window.localStorage.getItem(GLOBAL_SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PLATFORM_GLOBAL_SETTINGS };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const cityCentralization =
      typeof parsed.cityCentralizationEnabled === 'boolean'
        ? parsed.cityCentralizationEnabled
        : typeof parsed.sorocabaGeoLockEnabled === 'boolean'
        ? parsed.sorocabaGeoLockEnabled
        : DEFAULT_PLATFORM_GLOBAL_SETTINGS.cityCentralizationEnabled;

    return {
      freePlanAdLimit:
        typeof parsed.freePlanAdLimit === 'number'
          ? parsed.freePlanAdLimit
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanAdLimit,
      freePlanAiAssistantEnabled:
        typeof parsed.freePlanAiAssistantEnabled === 'boolean'
          ? parsed.freePlanAiAssistantEnabled
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanAiAssistantEnabled,
      freePlanAiAssistantQuota:
        typeof parsed.freePlanAiAssistantQuota === 'number'
          ? parsed.freePlanAiAssistantQuota
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanAiAssistantQuota,
      freePlanAdOptimizerEnabled:
        typeof parsed.freePlanAdOptimizerEnabled === 'boolean'
          ? parsed.freePlanAdOptimizerEnabled
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanAdOptimizerEnabled,
      freePlanAdOptimizerQuota:
        typeof parsed.freePlanAdOptimizerQuota === 'number'
          ? parsed.freePlanAdOptimizerQuota
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanAdOptimizerQuota,
      freePlanClickLimit:
        typeof parsed.freePlanClickLimit === 'number'
          ? parsed.freePlanClickLimit
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanClickLimit,
      freePlanPhotoLimit:
        typeof parsed.freePlanPhotoLimit === 'number'
          ? parsed.freePlanPhotoLimit
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.freePlanPhotoLimit,
      cityCentralizationEnabled: cityCentralization,
      aiAutoModerationEnabled:
        typeof parsed.aiAutoModerationEnabled === 'boolean'
          ? parsed.aiAutoModerationEnabled
          : DEFAULT_PLATFORM_GLOBAL_SETTINGS.aiAutoModerationEnabled,
    };
  } catch {
    return { ...DEFAULT_PLATFORM_GLOBAL_SETTINGS };
  }
}

export function writeLocalGlobalSettings(settings: PlatformGlobalSettings): void {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem(GLOBAL_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  window.dispatchEvent(
    new CustomEvent(GUIAPONTO_GLOBAL_SETTINGS_EVENT, { detail: settings })
  );
}

// =========================================================================
// 2. OFFICIAL ANNOUNCEMENTS (Admin Broadcast -> All Businesses) — Item 4
// =========================================================================
export interface OfficialAnnouncementRecord {
  id: string;
  title: string;
  message: string;
  createdAtIso: string;
  createdAtLabel: string;
  active: boolean;
}

const LOCAL_ANNOUNCEMENTS_KEY = 'guiaponto_official_announcements_v1';
const LOCAL_READ_ANNOUNCEMENTS_KEY = 'guiaponto_read_announcements_v1';
export const GUIAPONTO_ANNOUNCEMENTS_EVENT = 'guiaponto:official-announcements-updated';

function formatPtBrTimestamp(raw: unknown): { iso: string; label: string } {
  let dt = new Date();
  if (raw instanceof Timestamp) {
    dt = raw.toDate();
  } else if (
    raw &&
    typeof raw === 'object' &&
    'toDate' in raw &&
    typeof (raw as { toDate?: () => Date }).toDate === 'function'
  ) {
    dt = (raw as { toDate: () => Date }).toDate();
  } else if (typeof raw === 'string' && raw.trim()) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) dt = parsed;
  }

  return {
    iso: dt.toISOString(),
    label: dt.toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }),
  };
}

export function readLocalAnnouncements(): OfficialAnnouncementRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_ANNOUNCEMENTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as OfficialAnnouncementRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalAnnouncements(items: OfficialAnnouncementRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_ANNOUNCEMENTS_KEY, JSON.stringify(items.slice(0, 40)));
    window.dispatchEvent(new CustomEvent(GUIAPONTO_ANNOUNCEMENTS_EVENT));
  } catch {
    // Ignore storage quota error
  }
}

export function getReadAnnouncementIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(LOCAL_READ_ANNOUNCEMENTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

export function markAnnouncementIdsAsRead(ids: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getReadAnnouncementIds();
    ids.forEach((id) => current.add(id));
    window.localStorage.setItem(
      LOCAL_READ_ANNOUNCEMENTS_KEY,
      JSON.stringify(Array.from(current).slice(-100))
    );
  } catch {
    // Ignore
  }
}

export async function publishOfficialAnnouncement(params: {
  title?: string;
  message: string;
}): Promise<OfficialAnnouncementRecord> {
  const cleanMessage = params.message.trim().slice(0, 1200);
  if (cleanMessage.length < 2) {
    throw new Error('Escreva a mensagem do comunicado oficial antes de enviar.');
  }
  const cleanTitle = (params.title?.trim() || 'Comunicado Oficial do Guiaponto').slice(0, 140);
  const id = `ann-${Date.now()}`;
  const now = new Date();
  const record: OfficialAnnouncementRecord = {
    id,
    title: cleanTitle,
    message: cleanMessage,
    createdAtIso: now.toISOString(),
    createdAtLabel: formatPtBrTimestamp(now.toISOString()).label,
    active: true,
  };

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    const path = `officialAnnouncements/${id}`;
    try {
      await setDoc(doc(db, 'officialAnnouncements', id), {
        id,
        title: cleanTitle,
        message: cleanMessage,
        createdByUid: user.uid,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const existing = readLocalAnnouncements().filter((a) => a.id !== id);
  writeLocalAnnouncements([record, ...existing]);
  return record;
}

export function subscribeOfficialAnnouncements(
  callback: (items: OfficialAnnouncementRecord[]) => void
): () => void {
  const emitMerged = (remoteItems: OfficialAnnouncementRecord[]) => {
    const map = new Map<string, OfficialAnnouncementRecord>();
    for (const r of remoteItems) map.set(r.id, r);
    for (const l of readLocalAnnouncements()) {
      if (!map.has(l.id)) map.set(l.id, l);
    }
    const merged = Array.from(map.values())
      .filter((item) => item.active !== false)
      .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    callback(merged);
  };

  emitMerged([]);

  const handleLocalEvt = () => emitMerged([]);
  if (typeof window !== 'undefined') {
    window.addEventListener(GUIAPONTO_ANNOUNCEMENTS_EVENT, handleLocalEvt);
  }

  let unsubFirestore = () => {};
  try {
    const q = query(
      collection(db, 'officialAnnouncements'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    unsubFirestore = onSnapshot(
      q,
      (snap) => {
        const remote = snap.docs.map((d) => {
          const data = d.data();
          const ts = formatPtBrTimestamp(data.createdAt);
          return {
            id: d.id,
            title: String(data.title || 'Comunicado Oficial do Guiaponto'),
            message: String(data.message || ''),
            createdAtIso: ts.iso,
            createdAtLabel: ts.label,
            active: data.active !== false,
          };
        });
        emitMerged(remote);
      },
      () => {
        emitMerged([]);
      }
    );
  } catch {
    // Fallback to local
  }

  return () => {
    unsubFirestore();
    if (typeof window !== 'undefined') {
      window.removeEventListener(GUIAPONTO_ANNOUNCEMENTS_EVENT, handleLocalEvt);
    }
  };
}

// =========================================================================
// 3. PROMO COUPONS BY CITY + UF (Item 2)
// =========================================================================
export interface PromoCouponRecord {
  id: string;
  code: string;
  discountPct: number;
  targetPlan: 'Pro' | 'Agência' | 'Todos';
  scope: 'city' | 'brazil';
  city?: string;
  uf?: string;
  usesCount: number;
  maxUses: number;
  active: boolean;
}

const LOCAL_COUPONS_KEY = 'guiaponto_promo_coupons_v2';

export function readLocalPromoCoupons(): PromoCouponRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_COUPONS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PromoCouponRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeLocalPromoCoupons(coupons: PromoCouponRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_COUPONS_KEY, JSON.stringify(coupons.slice(0, 100)));
  } catch {
    // Ignore storage error
  }
}

/**
 * Validates whether a business (defined by Cidade + UF, independent of neighborhood)
 * is eligible to redeem a given promo coupon.
 */
export function isCouponEligibleForBusiness(
  coupon: PromoCouponRecord,
  businessLocation: { city?: string; uf?: string }
): { eligible: boolean; reason: string } {
  if (!coupon.active) {
    return { eligible: false, reason: 'Este cupom está pausado.' };
  }
  if (coupon.usesCount >= coupon.maxUses) {
    return { eligible: false, reason: 'Este cupom atingiu o limite máximo de resgates.' };
  }
  if (coupon.scope === 'brazil') {
    return { eligible: true, reason: 'Válido para negócios em todo o Brasil.' };
  }

  const parsedBiz =
    businessLocation.uf
      ? { cidade: (businessLocation.city || '').trim(), uf: businessLocation.uf.trim().toUpperCase() }
      : parseCityAndUf(businessLocation.city);

  const bizCitySlug = slugifySegment(parsedBiz.cidade);
  const bizUf = parsedBiz.uf.trim().toUpperCase();
  const couponCitySlug = slugifySegment(coupon.city || '');
  const couponUf = (coupon.uf || '').trim().toUpperCase();

  if (!bizCitySlug || !bizUf) {
    return {
      eligible: false,
      reason: `Informe Cidade e UF da empresa para validar este cupom exclusivo de ${coupon.city} - ${coupon.uf}.`,
    };
  }

  if (bizCitySlug === couponCitySlug && bizUf === couponUf) {
    return {
      eligible: true,
      reason: `Cupom válido para todos os bairros de ${coupon.city} - ${coupon.uf}.`,
    };
  }

  return {
    eligible: false,
    reason: `Cupom exclusivo para negócios em ${coupon.city} - ${coupon.uf} (sua empresa está em ${parsedBiz.cidade} - ${bizUf}).`,
  };
}

export async function fetchPromoCoupons(): Promise<PromoCouponRecord[]> {
  const merged = new Map<string, PromoCouponRecord>();
  try {
    const snap = await getDocs(query(collection(db, 'promoCoupons'), limit(100)));
    for (const d of snap.docs) {
      const data = d.data();
      merged.set(d.id, {
        id: d.id,
        code: String(data.code || '').toUpperCase(),
        discountPct: Number(data.discountPct || 10),
        targetPlan:
          data.targetPlan === 'Agência' || data.targetPlan === 'Todos'
            ? data.targetPlan
            : 'Pro',
        scope: data.scope === 'city' ? 'city' : 'brazil',
        city: typeof data.city === 'string' ? data.city : undefined,
        uf: typeof data.uf === 'string' ? data.uf.toUpperCase() : undefined,
        usesCount: Number(data.usesCount || 0),
        maxUses: Number(data.maxUses || 100),
        active: data.active !== false,
      });
    }
  } catch {
    // Fallback to local
  }

  for (const local of readLocalPromoCoupons()) {
    if (!merged.has(local.id)) {
      merged.set(local.id, local);
    }
  }

  const list = Array.from(merged.values());
  writeLocalPromoCoupons(list);
  return list;
}

export async function createPromoCoupon(params: {
  code: string;
  discountPct: number;
  targetPlan: 'Pro' | 'Agência' | 'Todos';
  scope: 'city' | 'brazil';
  city?: string;
  uf?: string;
  maxUses?: number;
}): Promise<PromoCouponRecord> {
  const cleanCode = params.code.trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);
  if (cleanCode.length < 2) {
    throw new Error('Informe um código de cupom válido (mínimo 2 caracteres).');
  }
  if (params.scope === 'city') {
    if (!params.city?.trim() || !params.uf?.trim()) {
      throw new Error('Para cupons municipais, informe a Cidade e o Estado (UF).');
    }
  }

  const id = `coup-${Date.now()}`;
  const record: PromoCouponRecord = {
    id,
    code: cleanCode,
    discountPct: Math.max(1, Math.min(95, Math.round(params.discountPct))),
    targetPlan: params.targetPlan,
    scope: params.scope,
    ...(params.scope === 'city'
      ? {
          city: params.city!.trim().slice(0, 100),
          uf: params.uf!.trim().toUpperCase().slice(0, 2),
        }
      : {}),
    usesCount: 0,
    maxUses: Math.max(1, Math.round(params.maxUses || 100)),
    active: true,
  };

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    const path = `promoCoupons/${id}`;
    try {
      await setDoc(doc(db, 'promoCoupons', id), {
        ...record,
        createdByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const current = readLocalPromoCoupons().filter((c) => c.id !== id);
  writeLocalPromoCoupons([record, ...current]);
  return record;
}

export async function togglePromoCouponStatus(
  couponId: string,
  nextActive: boolean
): Promise<void> {
  const current = readLocalPromoCoupons().map((c) =>
    c.id === couponId ? { ...c, active: nextActive } : c
  );
  writeLocalPromoCoupons(current);

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    try {
      await updateDoc(doc(db, 'promoCoupons', couponId), {
        active: nextActive,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // Non-fatal if local-only coupon
    }
  }
}

export async function deletePromoCoupon(couponId: string): Promise<void> {
  const current = readLocalPromoCoupons().filter((c) => c.id !== couponId);
  writeLocalPromoCoupons(current);

  const user = auth.currentUser;
  if (user && user.emailVerified) {
    try {
      await deleteDoc(doc(db, 'promoCoupons', couponId));
    } catch {
      // Non-fatal
    }
  }
}
