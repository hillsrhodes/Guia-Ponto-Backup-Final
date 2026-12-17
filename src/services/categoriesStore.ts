/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  MAIN_CATEGORIES,
  MainCategoryDefinition,
  SubcategoryDefinition,
  normalizeCategoryText,
  resolveParentCategoryNameForKeyword,
} from '../data/categoriesCatalog';
import {
  normalizeCategoryName,
  sanitizeSubcategoryForCategory,
  slugifySegment,
} from '../utils/businessUrl';
import {
  readLocalAdsRegistry,
  readLocalBusinessesRegistry,
  LOCAL_ADS_REGISTRY_KEY,
  LOCAL_BUSINESSES_REGISTRY_KEY,
  GUIAPONTO_DATA_SYNC_EVENT,
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from './firestoreSyncService';

export interface ManagedCategory extends MainCategoryDefinition {
  aliases?: string[];
  sortOrder?: number;
  isCustom?: boolean;
}

const LOCAL_CATEGORIES_CACHE_KEY = 'guiaponto_dynamic_categories_v1';
const LOCAL_CATEGORIES_SYNCED_AT_KEY = 'guiaponto_dynamic_categories_synced_at_v1';
const CATEGORIES_CACHE_TTL_MS = 30 * 60 * 1000; // 30 minutes persistent cache to save ~200 Firestore reads per load
export const GUIAPONTO_CATEGORIES_UPDATED_EVENT = 'guiaponto:categories-updated';

let inMemoryCategories: ManagedCategory[] | null = null;
let hasHydratedFromFirestore = false;
let firestoreHydrationPromise: Promise<ManagedCategory[]> | null = null;

function hasFreshPersistentCategoriesCache(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const rawTs = window.localStorage.getItem(LOCAL_CATEGORIES_SYNCED_AT_KEY);
    const rawData = window.localStorage.getItem(LOCAL_CATEGORIES_CACHE_KEY);
    if (!rawTs || !rawData) return false;
    const ts = Number(rawTs);
    return Number.isFinite(ts) && Date.now() - ts < CATEGORIES_CACHE_TTL_MS;
  } catch {
    return false;
  }
}

function markPersistentCategoriesSynced(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CATEGORIES_SYNCED_AT_KEY, String(Date.now()));
  } catch {
    // Non-fatal
  }
}

function sanitizeId(raw: string): string {
  const cleaned = slugifySegment(raw).replace(/[^a-zA-Z0-9_-]/g, '-');
  return (cleaned || `cat-${Date.now()}`).slice(0, 120);
}

function buildBaselineCategories(): ManagedCategory[] {
  return MAIN_CATEGORIES.map((cat, idx) => ({
    ...cat,
    aliases: [],
    sortOrder: idx,
    subcategories: cat.subcategories.map((sub) => ({ ...sub })),
  }));
}

function readCachedCategories(): ManagedCategory[] {
  if (inMemoryCategories) return inMemoryCategories;
  const baseline = buildBaselineCategories();
  if (typeof window === 'undefined') {
    inMemoryCategories = baseline;
    return baseline;
  }
  try {
    const raw = window.localStorage.getItem(LOCAL_CATEGORIES_CACHE_KEY);
    if (!raw) {
      inMemoryCategories = baseline;
      return baseline;
    }
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      inMemoryCategories = mergeWithBaseline(parsed as ManagedCategory[]);
      return inMemoryCategories;
    }
  } catch {
    // Ignore malformed cache
  }
  inMemoryCategories = baseline;
  return baseline;
}

function writeCachedCategories(next: ManagedCategory[]): void {
  inMemoryCategories = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCAL_CATEGORIES_CACHE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota error
    }
    window.dispatchEvent(new CustomEvent(GUIAPONTO_CATEGORIES_UPDATED_EVENT));
  }
}

function mergeWithBaseline(remoteList: ManagedCategory[]): ManagedCategory[] {
  const byId = new Map<string, ManagedCategory>();
  for (const base of buildBaselineCategories()) {
    byId.set(base.id, base);
  }
  for (const remote of remoteList) {
    const existing = byId.get(remote.id);
    if (existing) {
      const subById = new Map<string, SubcategoryDefinition>();
      for (const s of existing.subcategories) {
        subById.set(s.id, {
          ...s,
          parentCategoryName: remote.name || existing.name,
        });
      }
      for (const s of remote.subcategories || []) {
        subById.set(s.id, {
          ...s,
          parentCategoryId: remote.id,
          parentCategoryName: remote.name || existing.name,
        });
      }
      const mergedAliases = Array.from(
        new Set([
          ...(existing.aliases || []),
          ...(remote.aliases || []),
          ...(existing.name !== remote.name ? [existing.name] : []),
        ])
      ).filter((a) => a && a !== remote.name);

      byId.set(remote.id, {
        ...existing,
        ...remote,
        aliases: mergedAliases,
        subcategories: Array.from(subById.values()),
      });
    } else {
      byId.set(remote.id, {
        ...remote,
        aliases: remote.aliases || [],
        subcategories: (remote.subcategories || []).map((s) => ({
          ...s,
          parentCategoryId: remote.id,
          parentCategoryName: remote.name,
        })),
      });
    }
  }
  return Array.from(byId.values()).sort(
    (a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999)
  );
}

export async function refreshCategoriesFromFirestore(
  force = false
): Promise<ManagedCategory[]> {
  if (!force && hasHydratedFromFirestore && inMemoryCategories) {
    return inMemoryCategories;
  }
  if (!force && hasFreshPersistentCategoriesCache()) {
    hasHydratedFromFirestore = true;
    return readCachedCategories();
  }
  if (!force && isFirestoreQuotaCooldownActive()) {
    return readCachedCategories();
  }
  if (!force && firestoreHydrationPromise) {
    return firestoreHydrationPromise;
  }

  firestoreHydrationPromise = (async () => {
    try {
      const snap = await getDocs(
        query(collection(db, 'categories'), orderBy('sortOrder', 'asc'), limit(120))
      );
      if (snap.empty) {
        hasHydratedFromFirestore = true;
        markPersistentCategoriesSynced();
        return readCachedCategories();
      }

      const remoteCats: ManagedCategory[] = await Promise.all(
        snap.docs.map(async (catDoc) => {
          const data = catDoc.data();
          const catId = catDoc.id;
          const catName = String(data.name || catId).trim();
          let subcats: SubcategoryDefinition[] = [];
          try {
            const subSnap = await getDocs(
              query(collection(db, 'categories', catId, 'subcategories'), limit(200))
            );
            subcats = subSnap.docs.map((sd) => {
              const sData = sd.data();
              return {
                id: sd.id,
                slug: String(sData.slug || sd.id),
                parentCategoryId: catId,
                parentCategoryName: catName,
                name: String(sData.name || sd.id).trim(),
                shortDescription: String(sData.shortDescription || `${sData.name} no Guiaponto.`),
                seoTitle: String(sData.seoTitle || `${sData.name} | Guiaponto`),
                seoDescription: String(sData.seoDescription || `Encontre ${sData.name} no Guiaponto.`),
                seoKeywords: Array.isArray(sData.seoKeywords)
                  ? sData.seoKeywords.filter((k): k is string => typeof k === 'string')
                  : [String(sData.name || sd.id)],
              };
            });
          } catch (subErr) {
            if (isFirestoreQuotaError(subErr)) markFirestoreQuotaExceeded();
            subcats = [];
          }

          const baselineMatch = MAIN_CATEGORIES.find((m) => m.id === catId);
          return {
            id: catId,
            slug: String(data.slug || catId),
            name: catName,
            aliases: Array.isArray(data.aliases)
              ? data.aliases.filter((a): a is string => typeof a === 'string')
              : [],
            shortDescription: String(data.shortDescription || `Negócios de ${catName} no Brasil.`),
            description: String(data.description || `Guia completo de ${catName} em todo o Brasil.`),
            badge: baselineMatch?.badge || 'Nacional',
            color: baselineMatch?.color || 'from-slate-700 to-slate-900',
            iconName: baselineMatch?.iconName || 'Briefcase',
            localCount: baselineMatch?.localCount ?? 0,
            regionalCount: baselineMatch?.regionalCount ?? 0,
            topNeighborhoods: baselineMatch?.topNeighborhoods || [],
            verifiedPercentage: baselineMatch?.verifiedPercentage || '100%',
            seoTitle: String(data.seoTitle || `${catName} no Brasil | Guiaponto`),
            seoDescription: String(data.seoDescription || `Encontre ${catName} perto de você no Guiaponto.`),
            seoKeywords: Array.isArray(data.seoKeywords)
              ? data.seoKeywords.filter((k): k is string => typeof k === 'string')
              : [catName],
            subcategories: subcats,
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : 50,
            isCustom: !baselineMatch,
          };
        })
      );

      const merged = mergeWithBaseline(remoteCats);
      hasHydratedFromFirestore = true;
      writeCachedCategories(merged);
      markPersistentCategoriesSynced();
      return merged;
    } catch (err) {
      if (isFirestoreQuotaError(err)) markFirestoreQuotaExceeded();
      return readCachedCategories();
    } finally {
      firestoreHydrationPromise = null;
    }
  })();

  return firestoreHydrationPromise;
}

export const PRINCIPAL_KEYWORD_LABEL = 'Palavra-chave principal do negócio';
export const PRINCIPAL_KEYWORD_HELPER_TEXT =
  'O que seu cliente digitaria no Google para encontrar o produto que você vende ou o serviço que oferece?';

export function getDynamicCategoriesSnapshot(): ManagedCategory[] {
  return readCachedCategories();
}

export function getFlatKeywordsSnapshot(
  categoriesList: ManagedCategory[] = readCachedCategories()
): SubcategoryDefinition[] {
  const deduped = new Map<string, SubcategoryDefinition>();
  for (const cat of categoriesList) {
    for (const sub of cat.subcategories || []) {
      const name = String(sub.name || '').trim();
      const norm = normalizeCategoryText(name);
      if (!name || !norm || deduped.has(norm)) continue;
      deduped.set(norm, {
        ...sub,
        parentCategoryId: cat.id,
        parentCategoryName: cat.name,
      });
    }
  }
  return Array.from(deduped.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
  );
}

export function findCatalogKeyword(
  rawKeyword?: string | null,
  categoriesList: ManagedCategory[] = readCachedCategories()
): SubcategoryDefinition | undefined {
  const clean = String(rawKeyword || '').trim();
  if (!clean) return undefined;
  const norm = normalizeCategoryText(clean);
  if (!norm || norm === 'todas' || norm === 'todos' || norm === 'geral') return undefined;
  const all = getFlatKeywordsSnapshot(categoriesList);
  return all.find(
    (k) =>
      normalizeCategoryText(k.name) === norm ||
      k.slug === slugifySegment(clean) ||
      k.id === clean
  );
}

export function isValidCatalogKeyword(
  rawKeyword?: string | null,
  categoriesList: ManagedCategory[] = readCachedCategories()
): boolean {
  return Boolean(findCatalogKeyword(rawKeyword, categoriesList));
}

export function resolveParentCategoryForKeywordFromStore(
  rawKeyword?: string | null,
  categoriesList: ManagedCategory[] = readCachedCategories()
): string {
  const matched = findCatalogKeyword(rawKeyword, categoriesList);
  if (matched?.parentCategoryName) {
    return matched.parentCategoryName;
  }
  return resolveParentCategoryNameForKeyword(rawKeyword, 'Serviços Profissionais');
}

export function sanitizeSubcategoryWithLiveCatalog(
  categoryName?: string | null,
  subcategoryName?: string | null
): string | undefined {
  return sanitizeSubcategoryForCategory(categoryName, subcategoryName, readCachedCategories());
}

export function resolveDynamicCategoryMatch(
  businessOrCategory:
    | string
    | { category: string; subcategory?: string; tags?: string[]; name?: string; description?: string },
  selectedCategory: string,
  selectedSubcategoryOrCategories?: string | ManagedCategory[],
  maybeCategories?: ManagedCategory[]
): boolean {
  const isObj = typeof businessOrCategory === 'object' && businessOrCategory !== null;
  const businessCategory = isObj ? businessOrCategory.category : businessOrCategory;
  const businessSubcategory = isObj ? businessOrCategory.subcategory || '' : '';
  const selectedSubcategory =
    typeof selectedSubcategoryOrCategories === 'string'
      ? selectedSubcategoryOrCategories
      : 'Todas';
  const categories = Array.isArray(selectedSubcategoryOrCategories)
    ? selectedSubcategoryOrCategories
    : maybeCategories || readCachedCategories();

  const matchesMain = (() => {
    if (!selectedCategory || selectedCategory === 'Todos') return true;
    const normalizedBizCategory = normalizeCategoryName(businessCategory, businessCategory);
    const bizNorm = slugifySegment(normalizedBizCategory);
    const selNorm = slugifySegment(normalizeCategoryName(selectedCategory, selectedCategory));
    if (!bizNorm || !selNorm) return false;
    if (bizNorm === selNorm) return true;

    const targetCat = categories.find(
      (c) =>
        slugifySegment(c.name) === selNorm ||
        slugifySegment(c.slug) === selNorm ||
        (c.aliases || []).some((a) => slugifySegment(a) === selNorm)
    );
    if (!targetCat) return false;

    if (slugifySegment(targetCat.name) === bizNorm) return true;
    if ((targetCat.aliases || []).some((a) => slugifySegment(a) === bizNorm)) return true;

    // Never match a business into a second category via stale subcategory if its main category already maps to another known catalog category
    const bizHasExplicitOtherCategory = categories.some(
      (c) =>
        slugifySegment(c.name) === bizNorm ||
        slugifySegment(c.slug) === bizNorm ||
        (c.aliases || []).some((a) => slugifySegment(a) === bizNorm)
    );
    if (
      !bizHasExplicitOtherCategory &&
      businessSubcategory &&
      targetCat.subcategories.some(
        (s) =>
          slugifySegment(s.name) === slugifySegment(businessSubcategory) ||
          slugifySegment(s.slug) === slugifySegment(businessSubcategory)
      )
    ) {
      return true;
    }
    return false;
  })();

  if (!matchesMain) return false;

  if (!selectedSubcategory || selectedSubcategory === 'Todas') return true;
  const subNorm = slugifySegment(selectedSubcategory);
  if (!subNorm) return true;
  if (slugifySegment(businessSubcategory) === subNorm) return true;
  if (isObj && businessOrCategory.tags?.some((t) => slugifySegment(t) === subNorm)) return true;
  if (isObj && businessOrCategory.name && slugifySegment(businessOrCategory.name).includes(subNorm)) {
    return true;
  }
  return false;
}

function getVerifiedAdminUser() {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  return user;
}

export async function createCategoryAsAdmin(params: {
  name: string;
  shortDescription?: string;
  description?: string;
}): Promise<ManagedCategory> {
  const cleanName = params.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Informe um nome de categoria com pelo menos 2 caracteres.');
  }

  const current = readCachedCategories();
  const duplicate = current.find(
    (c) => slugifySegment(c.name) === slugifySegment(cleanName)
  );
  if (duplicate) {
    throw new Error(`A categoria "${duplicate.name}" já existe no catálogo.`);
  }

  const id = sanitizeId(cleanName);
  const slug = slugifySegment(cleanName) || id;
  const shortDesc = (
    params.shortDescription?.trim() ||
    `Empresas, serviços e especialistas presenciais de ${cleanName} em todo o Brasil.`
  ).slice(0, 280);
  const fullDesc = (
    params.description?.trim() ||
    `Diretório oficial de ${cleanName} no Guiaponto Brasil com avaliações reais e contato direto no WhatsApp.`
  ).slice(0, 1000);
  const seoTitle = `${cleanName} no Brasil | Guiaponto`.slice(0, 160);
  const seoDescription = `Encontre empresas e serviços de ${cleanName} perto de você no Guiaponto.`.slice(0, 320);
  const sortOrder = Math.min(499, current.length);

  const created: ManagedCategory = {
    id,
    slug,
    name: cleanName,
    aliases: [],
    shortDescription: shortDesc.length >= 10 ? shortDesc : `${cleanName} — guia completo de negócios locais.`,
    description: fullDesc.length >= 10 ? fullDesc : `${cleanName} — diretório comercial brasileiro.`,
    badge: 'Nova Categoria',
    color: 'from-[#FE3A18] to-orange-600',
    iconName: 'Briefcase',
    localCount: 0,
    regionalCount: 0,
    topNeighborhoods: [],
    verifiedPercentage: '100%',
    seoTitle: seoTitle.length >= 5 ? seoTitle : `${cleanName} | Guiaponto`,
    seoDescription: seoDescription.length >= 10 ? seoDescription : `Encontre ${cleanName} no Guiaponto.`,
    seoKeywords: [cleanName.toLowerCase(), `${cleanName.toLowerCase()} brasil`],
    subcategories: [],
    sortOrder,
    isCustom: true,
  };

  const user = getVerifiedAdminUser();
  if (user) {
    const path = `categories/${id}`;
    try {
      await setDoc(doc(db, 'categories', id), {
        id: created.id,
        slug: created.slug,
        name: created.name,
        aliases: [],
        shortDescription: created.shortDescription,
        description: created.description,
        seoTitle: created.seoTitle,
        seoDescription: created.seoDescription,
        seoKeywords: created.seoKeywords,
        subcategoryCount: 0,
        sortOrder: created.sortOrder,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  writeCachedCategories([...current, created]);
  return created;
}

export async function createSubcategoryAsAdmin(params: {
  parentCategoryId: string;
  name: string;
  shortDescription?: string;
}): Promise<SubcategoryDefinition> {
  const cleanName = params.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Informe um nome de subcategoria com pelo menos 2 caracteres.');
  }

  const current = readCachedCategories();
  const parent = current.find((c) => c.id === params.parentCategoryId);
  if (!parent) {
    throw new Error('Selecione uma categoria principal válida.');
  }

  const duplicate = parent.subcategories.find(
    (s) => slugifySegment(s.name) === slugifySegment(cleanName)
  );
  if (duplicate) {
    throw new Error(
      `A subcategoria "${duplicate.name}" já existe em "${parent.name}".`
    );
  }

  const subId = sanitizeId(`${parent.slug}-${cleanName}`);
  const subSlug = slugifySegment(cleanName) || subId;
  const shortDesc = (
    params.shortDescription?.trim() ||
    `${cleanName} em ${parent.name} com atendimento presencial.`
  ).slice(0, 280);
  const seoTitle = `${cleanName} — ${parent.name} | Guiaponto`.slice(0, 160);
  const seoDescription = `Encontre ${cleanName} (${parent.name}) com avaliações e WhatsApp no Guiaponto.`.slice(0, 360);

  const createdSub: SubcategoryDefinition = {
    id: subId,
    slug: subSlug,
    parentCategoryId: parent.id,
    parentCategoryName: parent.name,
    name: cleanName,
    shortDescription: shortDesc.length >= 5 ? shortDesc : `${cleanName} no Guiaponto.`,
    seoTitle: seoTitle.length >= 5 ? seoTitle : `${cleanName} | Guiaponto`,
    seoDescription: seoDescription.length >= 10 ? seoDescription : `Encontre ${cleanName} no Guiaponto.`,
    seoKeywords: [cleanName.toLowerCase(), parent.name.toLowerCase()],
  };

  const user = getVerifiedAdminUser();
  if (user) {
    const parentRef = doc(db, 'categories', parent.id);
    const subRef = doc(db, 'categories', parent.id, 'subcategories', subId);
    try {
      // Ensure parent category doc exists in Firestore first
      const parentSnap = await getDoc(parentRef);
      if (!parentSnap.exists()) {
        await setDoc(parentRef, {
          id: parent.id,
          slug: parent.slug,
          name: parent.name,
          aliases: parent.aliases || [],
          shortDescription: parent.shortDescription.slice(0, 280),
          description: parent.description.slice(0, 1000),
          seoTitle: parent.seoTitle.slice(0, 160),
          seoDescription: parent.seoDescription.slice(0, 320),
          seoKeywords: parent.seoKeywords.length > 0 ? parent.seoKeywords.slice(0, 15) : [parent.name],
          subcategoryCount: parent.subcategories.length + 1,
          sortOrder: parent.sortOrder ?? 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        await updateDoc(parentRef, {
          subcategoryCount: parent.subcategories.length + 1,
          updatedAt: serverTimestamp(),
        });
      }

      await setDoc(subRef, {
        id: createdSub.id,
        slug: createdSub.slug,
        parentCategoryId: parent.id,
        parentCategoryName: parent.name,
        name: createdSub.name,
        shortDescription: createdSub.shortDescription,
        seoTitle: createdSub.seoTitle,
        seoDescription: createdSub.seoDescription,
        seoKeywords: createdSub.seoKeywords,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `categories/${parent.id}/subcategories/${subId}`
      );
    }
  }

  const nextCategories = current.map((cat) =>
    cat.id === parent.id
      ? { ...cat, subcategories: [...cat.subcategories, createdSub] }
      : cat
  );
  writeCachedCategories(nextCategories);
  return createdSub;
}

/**
 * Renames a category while preserving all links of existing businesses & ads:
 * 1) Records old name in category `aliases` so existing queries/filters keep matching
 * 2) Updates matching `/businesses` and `/ads` records in Firestore and local registries
 */
export async function renameCategoryAsAdmin(params: {
  categoryId: string;
  newName: string;
}): Promise<{ updatedBusinesses: number; updatedAds: number }> {
  const cleanNewName = params.newName.trim().slice(0, 120);
  if (cleanNewName.length < 2) {
    throw new Error('Informe um nome válido com pelo menos 2 caracteres.');
  }

  const current = readCachedCategories();
  const target = current.find((c) => c.id === params.categoryId);
  if (!target) {
    throw new Error('Categoria não encontrada.');
  }
  const oldName = target.name;
  if (oldName === cleanNewName) {
    return { updatedBusinesses: 0, updatedAds: 0 };
  }

  const conflict = current.find(
    (c) => c.id !== target.id && slugifySegment(c.name) === slugifySegment(cleanNewName)
  );
  if (conflict) {
    throw new Error(`Já existe outra categoria chamada "${conflict.name}".`);
  }

  const nextAliases = Array.from(
    new Set([...(target.aliases || []), oldName])
  )
    .filter((a) => a && a !== cleanNewName)
    .slice(0, 20);

  let updatedBusinesses = 0;
  let updatedAds = 0;

  // Update local browser registries immediately so UI reflects rename across tabs
  if (typeof window !== 'undefined') {
    try {
      const localBiz = readLocalBusinessesRegistry();
      let bizChanged = false;
      const nextBiz = localBiz.map((b) => {
        if (slugifySegment(b.category) === slugifySegment(oldName)) {
          bizChanged = true;
          updatedBusinesses += 1;
          return { ...b, category: cleanNewName };
        }
        return b;
      });
      if (bizChanged) {
        window.localStorage.setItem(LOCAL_BUSINESSES_REGISTRY_KEY, JSON.stringify(nextBiz));
      }

      const localAds = readLocalAdsRegistry();
      let adsChanged = false;
      const nextAds = localAds.map((a) => {
        if (slugifySegment(a.category) === slugifySegment(oldName)) {
          adsChanged = true;
          updatedAds += 1;
          return { ...a, category: cleanNewName };
        }
        return a;
      });
      if (adsChanged) {
        window.localStorage.setItem(LOCAL_ADS_REGISTRY_KEY, JSON.stringify(nextAds));
      }
      if (bizChanged || adsChanged) {
        window.dispatchEvent(new CustomEvent(GUIAPONTO_DATA_SYNC_EVENT, { detail: { entity: 'ad' } }));
      }
    } catch {
      // Non-fatal
    }
  }

  const user = getVerifiedAdminUser();
  if (user) {
    const catRef = doc(db, 'categories', target.id);
    try {
      const catSnap = await getDoc(catRef);
      const seoTitle = `${cleanNewName} no Brasil | Guiaponto`.slice(0, 160);
      const seoDescription = `Encontre empresas e serviços de ${cleanNewName} perto de você no Guiaponto.`.slice(0, 320);

      if (catSnap.exists()) {
        await updateDoc(catRef, {
          name: cleanNewName,
          aliases: nextAliases,
          seoTitle,
          seoDescription,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(catRef, {
          id: target.id,
          slug: target.slug,
          name: cleanNewName,
          aliases: nextAliases,
          shortDescription: target.shortDescription.slice(0, 280),
          description: target.description.slice(0, 1000),
          seoTitle,
          seoDescription,
          seoKeywords: target.seoKeywords.length > 0 ? target.seoKeywords.slice(0, 15) : [cleanNewName],
          subcategoryCount: target.subcategories.length,
          sortOrder: target.sortOrder ?? 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Propagate rename to matching Firestore /businesses and /ads so every link stays intact
      const [bizSnap, adsSnap, subSnap] = await Promise.all([
        getDocs(query(collection(db, 'businesses'), where('category', '==', oldName), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'ads'), where('category', '==', oldName), limit(200))).catch(() => null),
        getDocs(query(collection(db, 'categories', target.id, 'subcategories'), limit(200))).catch(() => null),
      ]);

      const batch = writeBatch(db);
      let ops = 0;

      if (bizSnap && !bizSnap.empty) {
        for (const d of bizSnap.docs) {
          batch.update(d.ref, { category: cleanNewName, updatedAt: serverTimestamp() });
          updatedBusinesses += 1;
          ops += 1;
        }
      }
      if (adsSnap && !adsSnap.empty) {
        for (const d of adsSnap.docs) {
          batch.update(d.ref, { category: cleanNewName, updatedAt: serverTimestamp() });
          updatedAds += 1;
          ops += 1;
        }
      }
      if (subSnap && !subSnap.empty) {
        for (const d of subSnap.docs) {
          batch.update(d.ref, { parentCategoryName: cleanNewName, updatedAt: serverTimestamp() });
          ops += 1;
        }
      }
      if (ops > 0) {
        await batch.commit();
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `categories/${target.id}`);
    }
  }

  const nextCategories = current.map((cat) =>
    cat.id === target.id
      ? {
          ...cat,
          name: cleanNewName,
          aliases: nextAliases,
          subcategories: cat.subcategories.map((sub) => ({
            ...sub,
            parentCategoryName: cleanNewName,
          })),
        }
      : cat
  );
  writeCachedCategories(nextCategories);
  return { updatedBusinesses, updatedAds };
}

export async function renameSubcategoryAsAdmin(params: {
  parentCategoryId: string;
  subcategoryId: string;
  newName: string;
}): Promise<void> {
  const cleanNewName = params.newName.trim().slice(0, 120);
  if (cleanNewName.length < 2) {
    throw new Error('Informe um nome válido com pelo menos 2 caracteres.');
  }

  const current = readCachedCategories();
  const parent = current.find((c) => c.id === params.parentCategoryId);
  if (!parent) throw new Error('Categoria principal não encontrada.');
  const targetSub = parent.subcategories.find((s) => s.id === params.subcategoryId);
  if (!targetSub) throw new Error('Subcategoria não encontrada.');
  const oldSubName = targetSub.name;
  if (oldSubName === cleanNewName) return;

  const user = getVerifiedAdminUser();
  if (user) {
    const subRef = doc(db, 'categories', parent.id, 'subcategories', targetSub.id);
    try {
      const subSnap = await getDoc(subRef);
      if (subSnap.exists()) {
        await updateDoc(subRef, {
          name: cleanNewName,
          seoTitle: `${cleanNewName} — ${parent.name} | Guiaponto`.slice(0, 160),
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(subRef, {
          id: targetSub.id,
          slug: targetSub.slug,
          parentCategoryId: parent.id,
          parentCategoryName: parent.name,
          name: cleanNewName,
          shortDescription: targetSub.shortDescription.slice(0, 280),
          seoTitle: `${cleanNewName} — ${parent.name} | Guiaponto`.slice(0, 160),
          seoDescription: targetSub.seoDescription.slice(0, 360),
          seoKeywords: targetSub.seoKeywords.length > 0 ? targetSub.seoKeywords.slice(0, 15) : [cleanNewName],
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Update matching businesses & ads referencing old subcategory
      const [bizSnap, adsSnap] = await Promise.all([
        getDocs(query(collection(db, 'businesses'), where('subcategory', '==', oldSubName), limit(150))).catch(() => null),
        getDocs(query(collection(db, 'ads'), where('subcategory', '==', oldSubName), limit(150))).catch(() => null),
      ]);
      const batch = writeBatch(db);
      let ops = 0;
      bizSnap?.docs.forEach((d) => {
        batch.update(d.ref, { subcategory: cleanNewName, updatedAt: serverTimestamp() });
        ops += 1;
      });
      adsSnap?.docs.forEach((d) => {
        batch.update(d.ref, { subcategory: cleanNewName, updatedAt: serverTimestamp() });
        ops += 1;
      });
      if (ops > 0) await batch.commit();
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `categories/${parent.id}/subcategories/${targetSub.id}`
      );
    }
  }

  const nextCategories = current.map((cat) =>
    cat.id === parent.id
      ? {
          ...cat,
          subcategories: cat.subcategories.map((sub) =>
            sub.id === targetSub.id ? { ...sub, name: cleanNewName } : sub
          ),
        }
      : cat
  );
  writeCachedCategories(nextCategories);
}

/**
 * Live React hook returning the current Categories & Subcategories catalog
 * synced across Firestore, Admin Master edits, Registration, Ad Editor, and Public Search.
 */
export function useCategoriesCatalog() {
  const [categories, setCategories] = useState<ManagedCategory[]>(() =>
    readCachedCategories()
  );
  const [isLoading, setIsLoading] = useState<boolean>(!hasHydratedFromFirestore);

  useEffect(() => {
    let mounted = true;

    const handleUpdate = () => {
      if (mounted) {
        setCategories([...readCachedCategories()]);
      }
    };

    window.addEventListener(GUIAPONTO_CATEGORIES_UPDATED_EVENT, handleUpdate);

    void refreshCategoriesFromFirestore(false)
      .then((loaded) => {
        if (mounted) {
          setCategories([...loaded]);
          setIsLoading(false);
        }
      })
      .catch(() => {
        if (mounted) setIsLoading(false);
      });

    return () => {
      mounted = false;
      window.removeEventListener(GUIAPONTO_CATEGORIES_UPDATED_EVENT, handleUpdate);
    };
  }, []);

  const categoryNames = useMemo(
    () => categories.map((c) => c.name),
    [categories]
  );

  const flatKeywords = useMemo(
    () => getFlatKeywordsSnapshot(categories),
    [categories]
  );

  const getSubcategoriesForCategory = (categoryName: string): SubcategoryDefinition[] => {
    const targetSlug = slugifySegment(categoryName);
    const match = categories.find(
      (c) =>
        slugifySegment(c.name) === targetSlug ||
        (c.aliases || []).some((a) => slugifySegment(a) === targetSlug)
    );
    return match?.subcategories || [];
  };

  return {
    categories,
    categoryNames,
    flatKeywords,
    totalKeywordsCount: flatKeywords.length,
    resolveParentCategoryForKeyword: (kw?: string | null) =>
      resolveParentCategoryForKeywordFromStore(kw, categories),
    isValidCatalogKeyword: (kw?: string | null) =>
      isValidCatalogKeyword(kw, categories),
    getSubcategoriesForCategory,
    isLoading,
    refresh: () => refreshCategoriesFromFirestore(true),
  };
}

export async function createKeywordAsAdmin(params: {
  name: string;
  shortDescription?: string;
}): Promise<SubcategoryDefinition> {
  const cleanName = params.name.trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Informe uma palavra-chave com pelo menos 2 caracteres.');
  }

  const current = readCachedCategories();
  const flat = getFlatKeywordsSnapshot(current);
  const existing = flat.find(
    (k) => normalizeCategoryText(k.name) === normalizeCategoryText(cleanName)
  );
  if (existing) {
    throw new Error(`A palavra-chave "${existing.name}" já existe no catálogo.`);
  }

  // Silently use an internal container category doc in Firestore so legacy paths keep working
  const fallbackParent =
    current.find((c) => c.id === 'servicos-profissionais') ||
    current[0];
  if (!fallbackParent) {
    throw new Error('Catálogo base ainda não carregado.');
  }

  return createSubcategoryAsAdmin({
    parentCategoryId: fallbackParent.id,
    name: cleanName,
    shortDescription:
      params.shortDescription?.trim() ||
      `Empresas e serviços de ${cleanName} com atendimento pelo WhatsApp.`,
  });
}

export async function renameKeywordAsAdmin(params: {
  parentCategoryId: string;
  subcategoryId: string;
  newName: string;
}): Promise<void> {
  return renameSubcategoryAsAdmin(params);
}
