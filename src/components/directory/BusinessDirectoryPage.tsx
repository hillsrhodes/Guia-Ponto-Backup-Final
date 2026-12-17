/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Search,
  MapPin,
  Star,
  MessageSquare,
  Sparkles,
  ShieldCheck,
  Filter,
  SlidersHorizontal,
  Grid,
  List,
  Clock,
  Phone,
  ArrowLeft,
  X,
  Check,
  CheckCircle2,
  ExternalLink,
  ChevronDown,
  Navigation,
  DollarSign,
  Building2,
  RefreshCw,
  Share2,
  Award,
  Zap,
  Info,
  LocateFixed,
  Compass,
  Loader2
} from 'lucide-react';
import {
  SOROCABA_REGIONAL_HUBS,
  calculateHaversineDistanceKm,
  estimateTravelTimeMinutes,
  SorocabaHubPoint
} from '../../utils/sorocabaGeolocation';
import { useSorocabaGeolocationCenter } from '../../hooks/useSorocabaGeolocationCenter';
import { ContributorSummaryStrip } from '../contributor/ContributorSummaryStrip';
import { useFirebase } from '../../contexts/FirebaseContext';

import {
  DirectoryBusiness,
  DIRECTORY_MOCK_DATA,
  BUSINESS_COORDINATES_MAP,
  isBusinessVerifiedSorocaba,
  BRAZIL_UFS
} from '../../data/directoryBusinessesData';

import {
  useCategoriesCatalog,
  resolveDynamicCategoryMatch
} from '../../services/categoriesStore';
import {
  GUIAPONTO_GLOBAL_SETTINGS_EVENT,
  readLocalGlobalSettings
} from '../../services/platformAdminDataService';
import { subscribeToPanelPermissions } from '../../services/panelPermissionsService';
import { parseCityAndUf } from '../../utils/cepLookup';
import { applyDirectoryHeadSeo } from '../../services/siteSeoManager';
import { trackSearchImpressions } from '../../services/businessAnalyticsService';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  DIRECTORY_FIRESTORE_PAGE_SIZE,
  fetchServerRegistryMirror,
  GUIAPONTO_DATA_SYNC_EVENT,
  queryActiveBusinessesPaginated,
  readLocalBusinessesRegistry,
  ServerRegistryMirrorSnapshot
} from '../../services/firestoreSyncService';
import {
  formatWhatsAppDisplay,
  pickPreferredWhatsApp
} from '../../utils/whatsapp';
import {
  extractCleanBusinessSlug,
  isPlaceholderBusinessName,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  sanitizeSubcategoryForCategory
} from '../../utils/businessUrl';

export { DIRECTORY_MOCK_DATA, isBusinessVerifiedSorocaba, BRAZIL_UFS };
export type { DirectoryBusiness };

const NEIGHBORHOODS_LIST = [
  'Todos os Bairros',
  'Centro',
  'Paulista',
  'Copacabana',
  'Savassi',
  'Batel',
  'Moinhos de Vento',
  'Asa Sul',
  'Boa Viagem',
  'Setor Bueno',
  'Barra'
];

const RADIUS_PRESETS = [
  { value: 5, label: 'Até 5 km (Bairro)' },
  { value: 15, label: 'Até 15 km (Cidade)' },
  { value: 50, label: 'Até 50 km (Região Metropolitana)' },
  { value: 250, label: 'Até 250 km (Estado / Interior)' },
  { value: 5000, label: 'Todo o Brasil (Nacional)' },
];

function normalizeSearchValue(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function calculateSorocabaPriorityScore(biz: DirectoryBusiness, query: string): number {
  let score = 0;

  // Official 'Verificado Brasil' seal boost
  if (isBusinessVerifiedSorocaba(biz)) score += 50;

  // Featured boost
  if (biz.featured) score += 30;

  // Proximity boost (closer to user's real/selected coordinates gets higher priority)
  score += Math.max(0, 40 - biz.distanceKm * 0.5);

  // Rating boost
  score += biz.rating * 6;

  // Query match boost on local terms
  if (query) {
    const q = query.toLowerCase();
    if (biz.name.toLowerCase().includes(q)) score += 40;
    if (biz.neighborhood.toLowerCase().includes(q) || biz.city.toLowerCase().includes(q)) score += 35;
    if (biz.tags.some(t => t.toLowerCase().includes(q))) score += 20;
  }

  return score;
}

interface BusinessDirectoryPageProps {
  onBackToHome: () => void;
  onOpenRegisterModal: () => void;
  onOpenLoginModal: () => void;
  onOpenExecutiveDashboard: () => void;
  onContactWhatsApp: (businessName: string, whatsapp?: string, businessId?: string) => void;
  onOpenBusinessLanding?: (business: DirectoryBusiness) => void;
  onOpenContributorProfile?: () => void;
  initialCategory?: string;
  initialSubcategory?: string;
  initialSearch?: string;
  initialCity?: string;
  initialRadius?: number;
  initialUf?: string;
}

export function BusinessDirectoryPage({
  onBackToHome,
  onOpenRegisterModal,
  onOpenLoginModal,
  onOpenExecutiveDashboard,
  onContactWhatsApp,
  onOpenBusinessLanding,
  onOpenContributorProfile,
  initialCategory = 'Todos',
  initialSubcategory = 'Todas',
  initialSearch = '',
  initialCity = '',
  initialRadius = 5000,
  initialUf = 'TODOS'
}: BusinessDirectoryPageProps) {
  const { isAuthenticated, user: firebaseUser } = useFirebase();
  const { categories: liveCategoriesCatalog, categoryNames: liveCategoryNames } =
    useCategoriesCatalog();
  const CATEGORIES_LIST = useMemo(() => ['Todos', ...liveCategoryNames], [liveCategoryNames]);

  // Registered-city centralization setting (controlled by Admin Master Configurações Globais)
  const [cityCentralizationEnabled, setCityCentralizationEnabled] = useState<boolean>(
    () => readLocalGlobalSettings().cityCentralizationEnabled
  );
  const [registeredUserCityLabel, setRegisteredUserCityLabel] = useState<string | null>(null);
  const hasManualLocationOverrideRef = useRef<boolean>(
    Boolean((initialUf && initialUf !== 'TODOS') || (initialCity && initialCity.trim()))
  );

  // Filter States
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [cityQuery, setCityQuery] = useState(initialCity);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [selectedSubcategory, setSelectedSubcategory] = useState(initialSubcategory);
  const [selectedNeighborhood, setSelectedNeighborhood] = useState('Todos os Bairros');
  const [selectedUf, setSelectedUf] = useState<string>(initialUf || 'TODOS');
  const [maxRadiusKm, setMaxRadiusKm] = useState<number>(initialRadius);
  const [prioritizeSorocaba, setPrioritizeSorocaba] = useState<boolean>(true);
  const [onlyVerifiedSorocaba, setOnlyVerifiedSorocaba] = useState<boolean>(false);
  const [minRating, setMinRating] = useState<number>(0);
  const [onlyVerified, setOnlyVerified] = useState<boolean>(true);
  const [onlyOpenNow, setOnlyOpenNow] = useState<boolean>(false);
  const [selectedPriceLevel, setSelectedPriceLevel] = useState<string>('Todos');
  const [sortBy, setSortBy] = useState<'relevance' | 'rating' | 'reviews' | 'distance'>('relevance');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showRegionalMap, setShowRegionalMap] = useState<boolean>(true);
  const [selectedMapPinBusinessId, setSelectedMapPinBusinessId] = useState<string>('b1');

  // Keep cityCentralizationEnabled synced with Admin Master (Firestore + localStorage)
  useEffect(() => {
    const syncLocal = () => {
      setCityCentralizationEnabled(readLocalGlobalSettings().cityCentralizationEnabled);
    };
    const unsub = subscribeToPanelPermissions((perms) => {
      if (perms && typeof perms.cityCentralizationEnabled === 'boolean') {
        setCityCentralizationEnabled(perms.cityCentralizationEnabled);
      }
    });
    window.addEventListener(GUIAPONTO_GLOBAL_SETTINGS_EVENT, syncLocal);
    return () => {
      unsub();
      window.removeEventListener(GUIAPONTO_GLOBAL_SETTINGS_EVENT, syncLocal);
    };
  }, []);

  // Centralização pela cidade cadastrada:
  // - Se ativa e o usuário possui cidade cadastrada, usa Cidade + UF como referência inicial
  // - Nunca sobrescreve escolha manual do usuário na busca
  // - Visitantes sem cidade cadastrada (ou com configuração desativada) navegam livremente
  useEffect(() => {
    if (!cityCentralizationEnabled) {
      setRegisteredUserCityLabel(null);
      return;
    }
    try {
      const rawReg = localStorage.getItem('guiaponto_registered_business');
      if (!rawReg) {
        setRegisteredUserCityLabel(null);
        return;
      }
      const reg = JSON.parse(rawReg) as { cityRegion?: string; uf?: string };
      const parsed = parseCityAndUf(reg.cityRegion || '');
      const uf = (reg.uf || parsed.uf || '').toUpperCase();
      const cidade = parsed.cidade;
      if (cidade && uf) {
        setRegisteredUserCityLabel(`${cidade} - ${uf}`);
        if (!hasManualLocationOverrideRef.current && selectedUf === 'TODOS') {
          setSelectedUf(uf);
        }
      } else {
        setRegisteredUserCityLabel(null);
      }
    } catch {
      setRegisteredUserCityLabel(null);
    }
  }, [cityCentralizationEnabled, isAuthenticated, selectedUf]);

  useEffect(() => {
    if (initialUf) {
      if (initialUf !== 'TODOS') {
        hasManualLocationOverrideRef.current = true;
      }
      setSelectedUf(initialUf);
    }
  }, [initialUf]);

  useEffect(() => {
    setSearchQuery(initialSearch || '');
  }, [initialSearch]);

  useEffect(() => {
    if (initialCity && initialCity.trim()) {
      hasManualLocationOverrideRef.current = true;
    }
    setCityQuery(initialCity || '');
  }, [initialCity]);

  useEffect(() => {
    setSelectedCategory(initialCategory || 'Todos');
  }, [initialCategory]);

  useEffect(() => {
    setSelectedSubcategory(initialSubcategory || 'Todas');
  }, [initialSubcategory]);

  const activeMainCategoryMeta = useMemo(
    () =>
      liveCategoriesCatalog.find(
        (c) =>
          c.name.toLowerCase() === selectedCategory.toLowerCase() ||
          c.slug.toLowerCase() === selectedCategory.toLowerCase()
      ),
    [liveCategoriesCatalog, selectedCategory]
  );

  const availableSubcategories = useMemo(
    () => activeMainCategoryMeta?.subcategories || [],
    [activeMainCategoryMeta]
  );

  const activeSubcategoryMeta = useMemo(
    () =>
      availableSubcategories.find(
        (s) =>
          s.name.toLowerCase() === selectedSubcategory.toLowerCase() ||
          s.slug.toLowerCase() === selectedSubcategory.toLowerCase()
      ),
    [availableSubcategories, selectedSubcategory]
  );

  const handleSelectMainCategory = (catName: string) => {
    setSelectedCategory(catName);
    setSelectedSubcategory('Todas');
  };

  // Hook for nationwide geolocation centering across Brazil
  const {
    userCoords,
    activeHubId,
    isLocating: isDetectingGps,
    statusMessage: gpsStatusNotice,
    forceLockRegion,
    mapEmbedUrl,
    forceCenterSorocaba,
    selectHub,
    refreshGpsWithSorocabaLock,
    setForceLockRegion
  } = useSorocabaGeolocationCenter({
    autoDetectOnMount: true,
    defaultHubId: 'sorocaba',
    enforceRegionLock: false
  });
  const [dismissedGpsNotice, setDismissedGpsNotice] = useState<boolean>(false);

  // Firestore Paginated Query States (bounded by DIRECTORY_FIRESTORE_PAGE_SIZE = 9)
  const [firestoreBusinesses, setFirestoreBusinesses] = useState<DirectoryBusiness[]>([]);
  const [firestoreCursor, setFirestoreCursor] = useState<QueryDocumentSnapshot<DocumentData> | null>(null);
  const [firestoreHasMore, setFirestoreHasMore] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);
  const [visibleCount, setVisibleCount] = useState<number>(DIRECTORY_FIRESTORE_PAGE_SIZE);
  const [serverMirrorSnapshot, setServerMirrorSnapshot] =
    useState<ServerRegistryMirrorSnapshot | null>(null);

  // Hydrate persistent server mirror (enables cross-device / mobile Buscar Negocios visibility)
  useEffect(() => {
    let cancelled = false;
    const syncMirror = (force = false) => {
      void fetchServerRegistryMirror(force)
        .then((snapshot) => {
          if (!cancelled) {
            setServerMirrorSnapshot(snapshot);
          }
        })
        .catch(() => {});
    };
    syncMirror(false);
    const handleSyncEvent = () => syncMirror(true);
    window.addEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSyncEvent);
    return () => {
      cancelled = true;
      window.removeEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSyncEvent);
    };
  }, []);

  // Merge Firestore paginated active businesses + server mirror + localStorage draft + static directory catalog, then calculate Haversine distance
  const businessesWithLiveDistance = useMemo(() => {
    const merged: DirectoryBusiness[] = [];
    const seenIds = new Set<string>();
    const deletedBusinessIds = new Set(serverMirrorSnapshot?.deletedBusinessIds || []);
    const deletedAdIds = new Set(serverMirrorSnapshot?.deletedAdIds || []);
    const slugToIndex = new Map<string, number>();
    const imageToIndex = new Map<string, number>();
    const phoneCityToIndex = new Map<string, number>();
    const descCityToIndex = new Map<string, number>();

    const defaultLocalImg =
      'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=600&q=80';
    const isFallbackImage = (img?: string) =>
      !img ||
      img.trim() === '' ||
      img.includes('photo-1517248135467-4c7edcad34c4') ||
      img.includes('photo-1556742049-0cfed4f6a45d') ||
      img.includes('photo-1629909613654-28e377c37b09') ||
      img.includes('photo-1497366216548-37526070297c');

    const hiddenUnitIds = new Set<string>();

    const normalizeIdentityText = (value?: string) =>
      String(value || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();

    const getUnitDedupeKeys = (biz: DirectoryBusiness, aliasSlugs?: string[]) => {
      const publicPathKey = normalizeIdentityText(biz.publicPath);
      if (publicPathKey) {
        return [`path::${publicPathKey}`];
      }
      const cityKey = normalizeIdentityText(biz.city);
      const unitQualifier = normalizeIdentityText(
        biz.unitLabel || biz.address || biz.neighborhood || biz.id
      );
      const primarySlug = extractCleanBusinessSlug(biz.name);
      return Array.from(
        new Set(
          [primarySlug, ...(aliasSlugs || [])]
            .filter(Boolean)
            .map((s) => `unit::${s}::${cityKey}::${unitQualifier}`)
        )
      );
    };

    const getIdentityKeys = (biz: DirectoryBusiness) => {
      const cityKey = normalizeIdentityText(biz.city);
      const imageKey =
        !isFallbackImage(biz.image) && biz.image.trim().length > 20 ? biz.image.trim() : '';
      const phoneDigits = String(biz.whatsapp || biz.phone || '').replace(/\D/g, '');
      const phoneCityKey = phoneDigits.length >= 8 ? `${phoneDigits}::${cityKey}` : '';
      const descNorm = normalizeIdentityText(biz.description);
      const descCityKey = descNorm.length >= 30 ? `${descNorm.slice(0, 70)}::${cityKey}` : '';
      return { imageKey, phoneCityKey, descCityKey };
    };

    const registerIdentityKeys = (biz: DirectoryBusiness, idx: number, unitKeys: string[]) => {
      for (const k of unitKeys) {
        slugToIndex.set(k, idx);
      }
      const { imageKey, phoneCityKey, descCityKey } = getIdentityKeys(biz);
      if (imageKey && !imageToIndex.has(imageKey)) imageToIndex.set(imageKey, idx);
      if (phoneCityKey && !phoneCityToIndex.has(phoneCityKey)) phoneCityToIndex.set(phoneCityKey, idx);
      if (descCityKey && !descCityToIndex.has(descCityKey)) descCityToIndex.set(descCityKey, idx);
    };

    const localBusinesses: Array<DirectoryBusiness & { _aliasSlugs?: string[] }> = [];
    try {
      const registryEntries = readLocalBusinessesRegistry();

      for (const entry of registryEntries) {
        if (
          entry?.id &&
          (entry.status === 'paused' ||
            entry.status === 'suspended' ||
            entry.status === 'draft' ||
            entry.status === 'pending_review' ||
            entry.verified !== true)
        ) {
          hiddenUnitIds.add(entry.id);
        }
      }
      if (serverMirrorSnapshot) {
        for (const sb of serverMirrorSnapshot.businesses || []) {
          if (
            sb?.id &&
            (sb.status === 'paused' ||
              sb.status === 'suspended' ||
              sb.status === 'draft' ||
              sb.status === 'pending_review' ||
              sb.verified !== true)
          ) {
            hiddenUnitIds.add(sb.id);
          }
        }
      }

      for (const entry of registryEntries) {
        if (!entry?.name?.trim()) continue;
        if (
          entry.status === 'paused' ||
          entry.status === 'suspended' ||
          deletedBusinessIds.has(entry.id) ||
          hiddenUnitIds.has(entry.id)
        ) {
          continue;
        }
        const entryWhatsapp = pickPreferredWhatsApp(entry.whatsapp);
        const cityClean =
          String(entry.city || 'São Paulo')
            .replace(/\s*-\s*[A-Z]{2}$/i, '')
            .trim() || 'São Paulo';
        const ufMatch = String(entry.address || entry.city || '').match(/\b([A-Z]{2})\b\s*$/);
        const stateUf = ufMatch ? ufMatch[1] : 'BR';
        const resolvedImg = entry.image || defaultLocalImg;
        const cleanCategory = normalizeCategoryName(entry.category || 'Serviços & Profissionais');
        const cleanSub =
          sanitizeSubcategoryForCategory(cleanCategory, entry.subcategory, liveCategoriesCatalog) ||
          cleanCategory;
        const entryWebsite = normalizeOptionalWebsiteUrl(entry.website);
        localBusinesses.push({
          id: entry.id,
          name: entry.name.trim(),
          category: cleanCategory,
          subcategory: cleanSub,
          unitLabel: entry.unitLabel || '',
          publicPath: entry.publicPath || '',
          rating: 5.0,
          reviewsCount: 1,
          location: entry.neighborhood
            ? `${cityClean}, ${stateUf} - ${entry.neighborhood}`
            : `${cityClean}, ${stateUf}`,
          city: cityClean,
          state: stateUf,
          neighborhood: entry.neighborhood || '',
          address:
            entry.address ||
            [entry.neighborhood, `${cityClean} - ${stateUf}`].filter(Boolean).join(', '),
          distanceKm: 0.7,
          priceLevel: '$$',
          openNow: true,
          closingTime: entry.openingHours || '18:00',
          whatsapp: entryWhatsapp,
          phone: formatWhatsAppDisplay(entryWhatsapp) || entryWhatsapp,
          ...(entryWebsite ? { website: entryWebsite } : {}),
          image: resolvedImg,
          gallery: [resolvedImg],
          description: entry.description || 'Empresa cadastrada na rede Guiaponto.',
          featured: Boolean(entry.featured),
          verified: Boolean(entry.verified),
          tags: ['#DestaqueLocal', cleanCategory],
          amenities: entry.verified
            ? ['Atendimento via WhatsApp', 'Verificado Guiaponto']
            : ['Atendimento via WhatsApp', 'Aguardando Verificação'],
          popularServices: [
            { name: cleanSub || 'Atendimento Principal', price: 'Sob Consulta' }
          ]
        });
      }

      const rawReg = localStorage.getItem('guiaponto_registered_business');
      const rawAd = localStorage.getItem('guiaponto_first_ad');
      const reg = rawReg ? JSON.parse(rawReg) : {};

      if (rawReg || rawAd) {
        const ad = rawAd ? JSON.parse(rawAd) : {};
        const adStatus = String(ad?.status || 'Ativo');
        const regBizId = typeof ad?.businessId === 'string' ? ad.businessId : '';
        const ownerMismatch =
          Boolean(reg?.ownerId && firebaseUser?.uid && reg.ownerId !== firebaseUser.uid);
        const displayName = String(reg.businessName || ad.businessName || ad.title || 'Meu Negócio').trim();
        const regSlug = extractCleanBusinessSlug(displayName);
        const isPausedOrDeleted =
          adStatus === 'Pausado' ||
          adStatus === 'Expirado' ||
          (regBizId ? deletedBusinessIds.has(regBizId) || hiddenUnitIds.has(regBizId) : false);

        if (!ownerMismatch && !isPausedOrDeleted && displayName && !isPlaceholderBusinessName(displayName)) {
          const adImg = ad.image || defaultLocalImg;
          const resolvedRegWhatsapp = pickPreferredWhatsApp(reg.whatsapp, ad.whatsapp);
          const cleanCategory = normalizeCategoryName(
            reg.category || ad.category || 'Serviços & Profissionais'
          );
          const cleanSub =
            sanitizeSubcategoryForCategory(
              cleanCategory,
              reg.subcategory || ad.subcategory,
              liveCategoriesCatalog
            ) || cleanCategory;
          const regWebsite = normalizeOptionalWebsiteUrl(reg.website || ad.website);
          const aliasSlugs = [
            regSlug,
            ad.title ? extractCleanBusinessSlug(String(ad.title)) : '',
          ].filter(Boolean);
          localBusinesses.push({
            id: regBizId || 'local-reg-' + regSlug,
            name: displayName,
            category: cleanCategory,
            subcategory: cleanSub,
            rating: 5.0,
            reviewsCount: 1,
            location: reg.cityRegion || 'Brasil',
            city: (reg.cityRegion || 'Brasil').split(/[/-]/)[0]?.trim() || 'Brasil',
            state: 'BR',
            neighborhood: reg.neighborhood || '',
            address: reg.address || reg.cityRegion || 'Atendimento em Todo o Brasil',
            distanceKm: 0.8,
            priceLevel: '$$',
            openNow: true,
            closingTime: '22:00',
            whatsapp: resolvedRegWhatsapp,
            phone: formatWhatsAppDisplay(resolvedRegWhatsapp) || resolvedRegWhatsapp,
            ...(regWebsite ? { website: regWebsite } : {}),
            image: adImg,
            gallery: [adImg],
            description: reg.description || ad.description || 'Anúncio cadastrado na rede Guiaponto Brasil.',
            featured: false,
            verified: false,
            tags: ['#DestaqueBrasil', cleanCategory],
            amenities: ['Atendimento via WhatsApp', 'Aguardando Verificação'],
            popularServices: [{ name: ad.title || 'Atendimento Principal', price: ad.price || 'Sob Consulta' }],
            _aliasSlugs: aliasSlugs,
          });
        }
      }
    } catch {
      // ignore
    }

    // Merge persistent server mirror active & verified businesses
    if (serverMirrorSnapshot) {
      for (const entry of serverMirrorSnapshot.businesses || []) {
        if (
          !entry?.id ||
          deletedBusinessIds.has(entry.id) ||
          hiddenUnitIds.has(entry.id) ||
          entry.status !== 'active' ||
          entry.verified !== true
        ) {
          continue;
        }
        if (!entry.name?.trim()) continue;
        const entryWhatsapp = pickPreferredWhatsApp(entry.whatsapp, entry.phone);
        const cityClean =
          String(entry.city || 'Brasil')
            .replace(/\s*-\s*[A-Z]{2}$/i, '')
            .trim() || 'Brasil';
        const ufMatch = String(entry.address || entry.city || '').match(/\b([A-Z]{2})\b\s*$/);
        const stateUf = ufMatch ? ufMatch[1] : 'BR';
        const resolvedImg = entry.image || defaultLocalImg;
        const cleanCategory = normalizeCategoryName(entry.category || 'Serviços Profissionais & B2B');
        const cleanSub =
          sanitizeSubcategoryForCategory(cleanCategory, entry.subcategory, liveCategoriesCatalog) ||
          cleanCategory;
        const mirrorWebsite = normalizeOptionalWebsiteUrl(entry.website);
        localBusinesses.push({
          id: entry.id,
          name: entry.name.trim(),
          category: cleanCategory,
          subcategory: cleanSub,
          unitLabel: (entry as any).unitLabel || '',
          publicPath: (entry as any).publicPath || '',
          rating: typeof entry.rating === 'number' && entry.rating > 0 ? entry.rating : 5.0,
          reviewsCount:
            typeof entry.reviewsCount === 'number' && entry.reviewsCount > 0
              ? entry.reviewsCount
              : 1,
          location: entry.neighborhood
            ? `${cityClean}, ${stateUf} - ${entry.neighborhood}`
            : `${cityClean}, ${stateUf}`,
          city: cityClean,
          state: stateUf,
          neighborhood: entry.neighborhood || '',
          address:
            entry.address ||
            [entry.neighborhood, `${cityClean} - ${stateUf}`].filter(Boolean).join(', '),
          distanceKm: 0.7,
          priceLevel: '$$',
          openNow: true,
          closingTime: entry.openingHours || '18:00',
          whatsapp: entryWhatsapp,
          phone: formatWhatsAppDisplay(entryWhatsapp) || entryWhatsapp,
          ...(mirrorWebsite ? { website: mirrorWebsite } : {}),
          image: resolvedImg,
          gallery:
            Array.isArray(entry.gallery) && entry.gallery.length > 0
              ? entry.gallery
              : [resolvedImg],
          description: entry.description || 'Empresa cadastrada na rede Guiaponto.',
          featured: Boolean(entry.featured),
          verified: Boolean(entry.verified),
          tags: ['#DestaqueLocal', cleanCategory],
          amenities: entry.verified
            ? ['Atendimento via WhatsApp', 'Verificado Guiaponto']
            : ['Atendimento via WhatsApp', 'Aguardando Verificação'],
          popularServices: [
            { name: cleanSub || 'Atendimento Principal', price: 'Sob Consulta' }
          ]
        });
      }

      for (const ad of serverMirrorSnapshot.ads || []) {
        if (!ad?.id || deletedAdIds.has(ad.id)) continue;
        if (ad.businessId && (deletedBusinessIds.has(ad.businessId) || hiddenUnitIds.has(ad.businessId))) {
          continue;
        }
        if (ad.status !== 'Ativo') continue;
        const adName = String(ad.businessName || ad.title || '').trim();
        if (!adName) continue;
        const adImg = ad.image || defaultLocalImg;
        const adWhatsapp = pickPreferredWhatsApp(ad.whatsapp);
        const cityClean =
          String(ad.city || 'Brasil')
            .replace(/\s*-\s*[A-Z]{2}$/i, '')
            .trim() || 'Brasil';
        const cleanCategory = normalizeCategoryName(ad.category || 'Serviços Profissionais & B2B');
        const cleanSub =
          sanitizeSubcategoryForCategory(cleanCategory, ad.subcategory, liveCategoriesCatalog) ||
          cleanCategory;
        const adWebsite = normalizeOptionalWebsiteUrl(ad.website);
        localBusinesses.push({
          id: ad.businessId || ad.id,
          name: adName,
          category: cleanCategory,
          subcategory: cleanSub,
          rating: 5.0,
          reviewsCount: 1,
          location: cityClean,
          city: cityClean,
          state: 'BR',
          neighborhood: '',
          address: ad.city || cityClean,
          distanceKm: 0.8,
          priceLevel: '$$',
          openNow: true,
          closingTime: '18:00',
          whatsapp: adWhatsapp,
          phone: formatWhatsAppDisplay(adWhatsapp) || adWhatsapp,
          ...(adWebsite ? { website: adWebsite } : {}),
          image: adImg,
          gallery:
            Array.isArray(ad.gallery) && ad.gallery.length > 0 ? ad.gallery : [adImg],
          description: ad.description || 'Anúncio publicado na rede Guiaponto Brasil.',
          featured: Boolean(ad.featured),
          verified: false,
          tags: ['#DestaqueBrasil', cleanCategory],
          amenities: ['Atendimento via WhatsApp', 'Aguardando Verificação'],
          popularServices: [
            { name: ad.title || cleanSub || 'Atendimento Principal', price: ad.price || 'Sob Consulta' }
          ],
          _aliasSlugs: [
            extractCleanBusinessSlug(adName),
            ad.title ? extractCleanBusinessSlug(ad.title) : '',
          ].filter(Boolean),
        });
      }
    }

    const upsertBusinessUnique = (
      rawBiz: DirectoryBusiness & { _aliasSlugs?: string[] },
      allowUpgradeExisting: boolean
    ) => {
      const { _aliasSlugs, ...cleanBiz } = rawBiz;
      if (deletedBusinessIds.has(cleanBiz.id) || hiddenUnitIds.has(cleanBiz.id)) return;
      const cleanCategory = normalizeCategoryName(cleanBiz.category);
      const cleanSubcategory =
        sanitizeSubcategoryForCategory(cleanCategory, cleanBiz.subcategory, liveCategoriesCatalog) ||
        cleanCategory;
      const normalizedBiz: DirectoryBusiness = {
        ...cleanBiz,
        category: cleanCategory,
        subcategory: cleanSubcategory,
      };
      const candidateSlugs = getUnitDedupeKeys(normalizedBiz, _aliasSlugs);

      let matchedIndex: number | undefined;
      for (const s of candidateSlugs) {
        if (slugToIndex.has(s)) {
          matchedIndex = slugToIndex.get(s);
          break;
        }
      }

      // Collapse generic placeholder entries ("Minha Empresa", etc.) that duplicate a real business
      // sharing the same custom image, WhatsApp+city, or description+city.
      if (matchedIndex === undefined) {
        const { imageKey, phoneCityKey, descCityKey } = getIdentityKeys(normalizedBiz);
        const fingerprintMatch =
          (imageKey ? imageToIndex.get(imageKey) : undefined) ??
          (phoneCityKey ? phoneCityToIndex.get(phoneCityKey) : undefined) ??
          (descCityKey ? descCityToIndex.get(descCityKey) : undefined);

        if (fingerprintMatch !== undefined) {
          const candidateExisting = merged[fingerprintMatch];
          if (
            isPlaceholderBusinessName(normalizedBiz.name) ||
            isPlaceholderBusinessName(candidateExisting.name)
          ) {
            matchedIndex = fingerprintMatch;
          }
        }
      }

      if (seenIds.has(normalizedBiz.id) || matchedIndex !== undefined) {
        if (matchedIndex !== undefined) {
          const existing = merged[matchedIndex];
          const incomingIsRealOverPlaceholder =
            isPlaceholderBusinessName(existing.name) &&
            !isPlaceholderBusinessName(normalizedBiz.name);

          if (incomingIsRealOverPlaceholder) {
            const upgradedImage =
              !isFallbackImage(normalizedBiz.image) ? normalizedBiz.image : existing.image;
            const upgradedWhatsapp =
              pickPreferredWhatsApp(normalizedBiz.whatsapp, existing.whatsapp) ||
              normalizedBiz.whatsapp;
            merged[matchedIndex] = {
              ...normalizedBiz,
              image: upgradedImage,
              whatsapp: upgradedWhatsapp,
              phone: formatWhatsAppDisplay(upgradedWhatsapp) || normalizedBiz.phone,
            };
            seenIds.add(normalizedBiz.id);
            registerIdentityKeys(merged[matchedIndex], matchedIndex, candidateSlugs);
            return;
          }

          if (allowUpgradeExisting) {
            const upgradedImage =
              isFallbackImage(existing.image) && !isFallbackImage(normalizedBiz.image)
                ? normalizedBiz.image
                : existing.image;
            const upgradedWhatsapp =
              pickPreferredWhatsApp(existing.whatsapp, normalizedBiz.whatsapp) ||
              existing.whatsapp;
            merged[matchedIndex] = {
              ...existing,
              image: upgradedImage,
              gallery:
                upgradedImage && upgradedImage !== existing.image
                  ? [upgradedImage, ...existing.gallery.filter((g) => g !== upgradedImage)]
                  : existing.gallery,
              whatsapp: upgradedWhatsapp,
              phone: formatWhatsAppDisplay(upgradedWhatsapp) || existing.phone,
            };
            registerIdentityKeys(merged[matchedIndex], matchedIndex, candidateSlugs);
          }
        }
        return;
      }

      const idx = merged.length;
      seenIds.add(normalizedBiz.id);
      merged.push(normalizedBiz);
      registerIdentityKeys(normalizedBiz, idx, candidateSlugs);
    };

    // 1. Prioritize authoritative Firestore businesses (real named entries first so placeholders never win)
    const sortedFirestoreBusinesses = [...firestoreBusinesses].sort((a, b) => {
      const aPlaceholder = isPlaceholderBusinessName(a.name) ? 1 : 0;
      const bPlaceholder = isPlaceholderBusinessName(b.name) ? 1 : 0;
      return aPlaceholder - bPlaceholder;
    });
    for (const biz of sortedFirestoreBusinesses) {
      upsertBusinessUnique(biz, false);
    }

    // 2. Merge local registry / editor preview without ever creating duplicate cards
    for (const biz of localBusinesses) {
      upsertBusinessUnique(biz, true);
    }

    // 3. Append static directory catalog entries that do not collide
    for (const biz of DIRECTORY_MOCK_DATA) {
      upsertBusinessUnique(biz, false);
    }

    return merged
      .filter((biz) => biz.verified === true)
      .map((biz) => {
        const coords = BUSINESS_COORDINATES_MAP[biz.id];
        if (!coords) return biz;
        const liveDist = calculateHaversineDistanceKm(
          userCoords.lat,
          userCoords.lng,
          coords.lat,
          coords.lng
        );
        return {
          ...biz,
          distanceKm: Math.max(0.2, liveDist)
        };
      });
  }, [
    firestoreBusinesses,
    liveCategoriesCatalog,
    serverMirrorSnapshot,
    firebaseUser?.uid,
    userCoords.lat,
    userCoords.lng
  ]);

  // Top 3 nearest business suggestions based on real proximity to user's location
  const nearestSuggestions = useMemo(() => {
    return [...businessesWithLiveDistance]
      .sort((a, b) => a.distanceKm - b.distanceKm)
      .slice(0, 3);
  }, [businessesWithLiveDistance]);

  const availableCitySuggestions = useMemo(() => {
    const citySet = new Set<string>([
      'São Paulo',
      'Rio de Janeiro',
      'Belo Horizonte',
      'Curitiba',
      'Porto Alegre',
      'Brasília',
      'Salvador',
      'Fortaleza',
      'Recife',
      'Florianópolis',
      'Goiânia',
      'Campinas',
      'Sorocaba',
      'Ribeirão Preto',
      'Manaus',
      'Belém',
      'Vitória',
      'Natal',
      'João Pessoa',
      'Campo Grande',
      'Cuiabá',
      'Maceió',
      'São Luís',
      'Teresina',
      'Aracaju',
      'Londrina',
      'Joinville',
      'Uberlândia',
      'Santos',
      'Niterói',
    ]);
    for (const biz of businessesWithLiveDistance) {
      const clean = String(biz.city || '').trim();
      if (clean && clean.toLowerCase() !== 'brasil') {
        citySet.add(clean);
      }
    }
    return Array.from(citySet).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [businessesWithLiveDistance]);

  // Fetch initial bounded Firestore page (limit 9 + 1) using composite indexes whenever primary server filters change
  useEffect(() => {
    let cancelled = false;
    setVisibleCount(DIRECTORY_FIRESTORE_PAGE_SIZE);

    const timer = setTimeout(async () => {
      try {
        const res = await queryActiveBusinessesPaginated({
          category: selectedCategory,
          subcategory: selectedSubcategory,
          neighborhood: selectedNeighborhood,
          priceLevel: selectedPriceLevel,
          onlyVerified,
          sortBy,
          pageSize: DIRECTORY_FIRESTORE_PAGE_SIZE,
          cursor: null
        });
        if (cancelled) return;
        setFirestoreBusinesses(res.items);
        setFirestoreCursor(res.lastDoc);
        setFirestoreHasMore(res.hasMore);
      } catch {
        // Keep local catalog responsive if offline
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    selectedCategory,
    selectedSubcategory,
    selectedNeighborhood,
    selectedPriceLevel,
    onlyVerified,
    sortBy
  ]);

  // AJAX Simulation States
  const [isAjaxLoading, setIsAjaxLoading] = useState<boolean>(false);
  const [ajaxResponseTime, setAjaxResponseTime] = useState<number>(38);
  const [filteredResults, setFilteredResults] = useState<DirectoryBusiness[]>(DIRECTORY_MOCK_DATA);
  const [ajaxQueryCount, setAjaxQueryCount] = useState<number>(1);
  const [selectedBusinessForModal, setSelectedBusinessForModal] = useState<DirectoryBusiness | null>(null);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState<boolean>(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  // Debounce ref for AJAX query
  const debounceTimerRef = useRef<NodeJS.Timeout | null>(null);

  const paginatedResults = useMemo(
    () => filteredResults.slice(0, visibleCount),
    [filteredResults, visibleCount]
  );

  useEffect(() => {
    if (isAjaxLoading || paginatedResults.length === 0) return;
    const contextKey = `dir:${selectedCategory}:${selectedSubcategory}:${searchQuery}:${cityQuery}:${selectedUf}:${visibleCount}`;
    trackSearchImpressions(
      paginatedResults.map((b) => String(b.id)),
      contextKey
    );
  }, [
    isAjaxLoading,
    paginatedResults,
    selectedCategory,
    selectedSubcategory,
    searchQuery,
    cityQuery,
    selectedUf,
    visibleCount,
  ]);

  const hasMoreResults = visibleCount < filteredResults.length || firestoreHasMore;

  const handleLoadMoreBusinesses = async () => {
    setVisibleCount((prev) => prev + DIRECTORY_FIRESTORE_PAGE_SIZE);
    if (!firestoreHasMore || !firestoreCursor || isLoadingMore) return;

    setIsLoadingMore(true);
    try {
      const nextRes = await queryActiveBusinessesPaginated({
        category: selectedCategory,
        subcategory: selectedSubcategory,
        neighborhood: selectedNeighborhood,
        priceLevel: selectedPriceLevel,
        onlyVerified,
        sortBy,
        pageSize: DIRECTORY_FIRESTORE_PAGE_SIZE,
        cursor: firestoreCursor
      });

      setFirestoreBusinesses((prev) => {
        const existingIds = new Set(prev.map((item) => item.id));
        const additions = nextRes.items.filter((item) => !existingIds.has(item.id));
        return [...prev, ...additions];
      });
      setFirestoreCursor(nextRes.lastDoc);
      setFirestoreHasMore(nextRes.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  };

  // Browser Geolocation API Handler powered by useSorocabaGeolocationCenter
  const handleActivateBrowserGeolocation = async () => {
    setDismissedGpsNotice(false);
    const result = await refreshGpsWithSorocabaLock();
    setSortBy('distance');
    setToastMessage(`Localização centralizada: ${result.nearestHub.name} (${result.nearestHub.city})`);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // Manual Regional Hub Anchor Handler
  const handleSelectSorocabaHub = (hub: SorocabaHubPoint) => {
    setDismissedGpsNotice(false);
    selectHub(hub);
    setToastMessage(`Busca de negócios e mapa centralizados em ${hub.name} (${hub.city})!`);
    setTimeout(() => setToastMessage(null), 2800);
  };

  // Reset Center to National Hub (São Paulo / Brasil)
  const handleForceSorocabaDefaultCenter = () => {
    setDismissedGpsNotice(false);
    const forced = forceCenterSorocaba('sao-paulo');
    setMaxRadiusKm(5000);
    setSelectedUf('TODOS');
    setToastMessage(`Mapa centralizado em ${forced.label} — cobertura nacional ativa!`);
    setTimeout(() => setToastMessage(null), 3200);
  };

  // Real count of published businesses per category matching current non-category filters (Item 10)
  const categoryBusinessCounts = useMemo(() => {
    let base = [...businessesWithLiveDistance];

    if (searchQuery.trim()) {
      const query = normalizeSearchValue(searchQuery);
      base = base.filter(
        (b) =>
          normalizeSearchValue(b.name).includes(query) ||
          normalizeSearchValue(b.category).includes(query) ||
          normalizeSearchValue(b.subcategory).includes(query) ||
          normalizeSearchValue(b.description).includes(query) ||
          normalizeSearchValue(b.neighborhood).includes(query) ||
          normalizeSearchValue(b.city).includes(query) ||
          normalizeSearchValue(b.state || '').includes(query) ||
          normalizeSearchValue(b.address || '').includes(query) ||
          b.tags.some((t) => normalizeSearchValue(t).includes(query)) ||
          (b.popularServices || []).some((s) => normalizeSearchValue(s.name).includes(query))
      );
    }
    if (cityQuery.trim()) {
      const normalizedCity = normalizeSearchValue(cityQuery);
      base = base.filter(
        (b) =>
          normalizeSearchValue(b.city).includes(normalizedCity) ||
          normalizeSearchValue(b.neighborhood).includes(normalizedCity) ||
          normalizeSearchValue(b.location).includes(normalizedCity) ||
          normalizeSearchValue(b.address).includes(normalizedCity)
      );
    }
    if (selectedNeighborhood !== 'Todos os Bairros') {
      const normNh = normalizeSearchValue(selectedNeighborhood);
      base = base.filter(
        (b) =>
          normalizeSearchValue(b.neighborhood) === normNh ||
          normalizeSearchValue(b.city) === normNh
      );
    }
    if (selectedUf && selectedUf !== 'TODOS') {
      const targetUf = selectedUf.toUpperCase();
      base = base.filter(
        (b) =>
          (b.state && b.state.toUpperCase() === targetUf) ||
          b.location.toUpperCase().includes(targetUf) ||
          b.address.toUpperCase().includes(`- ${targetUf}`)
      );
    }
    if (selectedUf === 'TODOS' && !cityQuery.trim() && maxRadiusKm < 5000) {
      base = base.filter((b) => b.distanceKm <= maxRadiusKm);
    }
    if (minRating > 0) {
      base = base.filter((b) => b.rating >= minRating);
    }
    if (onlyVerifiedSorocaba) {
      base = base.filter((b) => isBusinessVerifiedSorocaba(b));
    }
    if (onlyVerified) {
      base = base.filter((b) => b.verified);
    }
    if (onlyOpenNow) {
      base = base.filter((b) => b.openNow);
    }
    if (selectedPriceLevel !== 'Todos') {
      base = base.filter((b) => b.priceLevel === selectedPriceLevel);
    }

    const counts: Record<string, number> = { Todos: base.length };
    for (const catName of liveCategoryNames) {
      counts[catName] = base.filter((b) =>
        resolveDynamicCategoryMatch(b, catName, 'Todas', liveCategoriesCatalog)
      ).length;
    }
    return counts;
  }, [
    businessesWithLiveDistance,
    searchQuery,
    cityQuery,
    selectedNeighborhood,
    selectedUf,
    maxRadiusKm,
    minRating,
    onlyVerifiedSorocaba,
    onlyVerified,
    onlyOpenNow,
    selectedPriceLevel,
    liveCategoryNames,
    liveCategoriesCatalog,
  ]);

  // Trigger simulated AJAX filter on state change
  useEffect(() => {
    setIsAjaxLoading(true);

    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }

    debounceTimerRef.current = setTimeout(() => {
      const startTime = performance.now();

      let results = [...businessesWithLiveDistance];

      // 1. Text Search (Name, category, subcategory, description, tags, services, neighborhood, city)
      if (searchQuery.trim()) {
        const query = normalizeSearchValue(searchQuery);
        results = results.filter(b =>
          normalizeSearchValue(b.name).includes(query) ||
          normalizeSearchValue(b.category).includes(query) ||
          normalizeSearchValue(b.subcategory).includes(query) ||
          normalizeSearchValue(b.description).includes(query) ||
          normalizeSearchValue(b.neighborhood).includes(query) ||
          normalizeSearchValue(b.city).includes(query) ||
          normalizeSearchValue(b.state || '').includes(query) ||
          normalizeSearchValue(b.address || '').includes(query) ||
          b.tags.some(t => normalizeSearchValue(t).includes(query)) ||
          (b.popularServices || []).some(s => normalizeSearchValue(s.name).includes(query))
        );
      }

      // 1.5. City Search (Dedicated Cidade input — matches city, neighborhood, location or address)
      if (cityQuery.trim()) {
        const normalizedCity = normalizeSearchValue(cityQuery);
        results = results.filter(b =>
          normalizeSearchValue(b.city).includes(normalizedCity) ||
          normalizeSearchValue(b.neighborhood).includes(normalizedCity) ||
          normalizeSearchValue(b.location).includes(normalizedCity) ||
          normalizeSearchValue(b.address).includes(normalizedCity)
        );
      }

      // 2. Main Category & Subcategory Filter (supports live catalog, newly created & renamed categories/subcategories)
      if (selectedCategory !== 'Todos' || selectedSubcategory !== 'Todas') {
        results = results.filter((b) =>
          resolveDynamicCategoryMatch(
            b,
            selectedCategory,
            selectedSubcategory,
            liveCategoriesCatalog
          )
        );
      }

      // 3. Neighborhood Filter
      if (selectedNeighborhood !== 'Todos os Bairros') {
        const normNh = normalizeSearchValue(selectedNeighborhood);
        results = results.filter(b =>
          normalizeSearchValue(b.neighborhood) === normNh ||
          normalizeSearchValue(b.city) === normNh
        );
      }

      // 3.5. Brazilian State (UF) Filter
      if (selectedUf && selectedUf !== 'TODOS') {
        const targetUf = selectedUf.toUpperCase();
        results = results.filter(b =>
          (b.state && b.state.toUpperCase() === targetUf) ||
          b.location.toUpperCase().includes(targetUf) ||
          b.address.toUpperCase().includes(`- ${targetUf}`)
        );
      }

      // 4. Radius Filter (Raio de Alcance em km a partir da localização atual do usuário)
      if (selectedUf === 'TODOS' && !cityQuery.trim() && maxRadiusKm < 5000) {
        results = results.filter(b => b.distanceKm <= maxRadiusKm);
      }

      // 5. Rating Filter
      if (minRating > 0) {
        results = results.filter(b => b.rating >= minRating);
      }

      // 6. Only Verified Brasil Seal
      if (onlyVerifiedSorocaba) {
        results = results.filter(b => isBusinessVerifiedSorocaba(b));
      }

      // 7. Only General Verified
      if (onlyVerified) {
        results = results.filter(b => b.verified);
      }

      // 8. Only Open Now
      if (onlyOpenNow) {
        results = results.filter(b => b.openNow);
      }

      // 9. Price Level
      if (selectedPriceLevel !== 'Todos') {
        results = results.filter(b => b.priceLevel === selectedPriceLevel);
      }

      // 10. Nationwide Relevance, Proximity & Rating Sorting
      if (sortBy === 'rating') {
        results.sort((a, b) => b.rating - a.rating);
      } else if (sortBy === 'reviews') {
        results.sort((a, b) => b.reviewsCount - a.reviewsCount);
      } else if (sortBy === 'distance') {
        results.sort((a, b) => a.distanceKm - b.distanceKm);
      } else {
        // Relevance: Verified & Featured nationwide businesses + proximity score
        results.sort((a, b) => {
          if (prioritizeSorocaba) {
            const scoreA = calculateSorocabaPriorityScore(a, searchQuery);
            const scoreB = calculateSorocabaPriorityScore(b, searchQuery);
            if (scoreB !== scoreA) return scoreB - scoreA;
          }
          if (a.featured && !b.featured) return -1;
          if (!a.featured && b.featured) return 1;
          return b.rating - a.rating;
        });
      }

      const endTime = performance.now();
      const calculatedDuration = Math.max(18, Math.round(endTime - startTime + Math.random() * 25));

      setFilteredResults(results);
      setAjaxResponseTime(calculatedDuration);
      setIsAjaxLoading(false);
      setAjaxQueryCount(prev => prev + 1);
    }, 180);

    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
      }
    };
  }, [
    businessesWithLiveDistance,
    searchQuery,
    cityQuery,
    selectedCategory,
    selectedSubcategory,
    selectedNeighborhood,
    selectedUf,
    maxRadiusKm,
    prioritizeSorocaba,
    onlyVerifiedSorocaba,
    minRating,
    onlyVerified,
    onlyOpenNow,
    selectedPriceLevel,
    sortBy,
    liveCategoriesCatalog
  ]);

  // Synchronize live On-Page SEO metadata (title, meta description, keywords & JSON-LD) while browsing filters
  useEffect(() => {
    const cityLabel =
      cityQuery.trim() ||
      (selectedUf !== 'TODOS'
        ? BRAZIL_UFS.find((s) => s.uf === selectedUf)?.name || 'Brasil'
        : 'Brasil');
    applyDirectoryHeadSeo({
      category: selectedCategory,
      subcategory: selectedSubcategory,
      search: searchQuery,
      city: cityLabel,
      businesses: filteredResults
    });
  }, [
    selectedCategory,
    selectedSubcategory,
    searchQuery,
    cityQuery,
    selectedUf,
    filteredResults
  ]);

  const handleClearFilters = () => {
    hasManualLocationOverrideRef.current = true;
    setSearchQuery('');
    setCityQuery('');
    setSelectedCategory('Todos');
    setSelectedSubcategory('Todas');
    setSelectedNeighborhood('Todos os Bairros');
    setSelectedUf('TODOS');
    setMaxRadiusKm(5000);
    setPrioritizeSorocaba(true);
    setOnlyVerifiedSorocaba(false);
    setMinRating(0);
    setOnlyVerified(false);
    setOnlyOpenNow(false);
    setSelectedPriceLevel('Todos');
    setSortBy('relevance');
    setToastMessage('Filtros restaurados para todo o Brasil!');
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleSubmitDirectorySearch = (e: React.FormEvent) => {
    e.preventDefault();
    const target = document.getElementById('directory-results');
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleShareBusiness = (biz: DirectoryBusiness) => {
    if (navigator.share) {
      navigator.share({
        title: biz.name,
        text: `${biz.name} no Guiaponto: ${biz.description}`,
        url: window.location.href
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(`${window.location.origin}?empresa=${biz.id}`);
      setToastMessage(`Link de ${biz.name} copiado para a área de transferência!`);
      setTimeout(() => setToastMessage(null), 3000);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased">
      {/* Top Notification Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="fixed top-4 sm:top-6 inset-x-4 sm:inset-x-auto sm:right-6 sm:max-w-md z-50 bg-slate-950 text-white px-4 sm:px-5 py-3 rounded-2xl shadow-2xl border border-white/10 flex items-center gap-3 text-xs font-bold"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header & Navigation Bar */}
      <header className="sticky top-0 z-40 backdrop-blur-md bg-white/95 border-b border-slate-200/80 shadow-xs">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-4">
          
          <div className="flex items-center gap-2.5 sm:gap-6 min-w-0">
            <button
              onClick={onBackToHome}
              className="px-2.5 sm:px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer shrink-0"
              title="Voltar para a página inicial"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">Início</span>
            </button>

            <a
              href="#"
              onClick={(e) => { e.preventDefault(); onBackToHome(); }}
              className="flex items-center gap-2 group shrink-0"
              aria-label="Guiaponto — Voltar ao início"
            >
              <img
                src="/assets/aistudio/LOGO_Guiaponto_74ed481f.png"
                alt="Guiaponto"
                width={136}
                height={43}
                decoding="async"
                fetchPriority="high"
                referrerPolicy="no-referrer"
                className="h-8 sm:h-9 w-auto object-contain group-hover:scale-[1.03] transition-transform"
              />
            </a>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              onClick={onOpenExecutiveDashboard}
              className="hidden sm:flex px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-xs shadow-md transition-all items-center gap-2 cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FE3A18]" />
              <span>{isAuthenticated ? 'Meu Painel' : 'Entrar no Painel'}</span>
            </button>

            <button
              onClick={onOpenRegisterModal}
              className="px-3 sm:px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-black text-[11px] sm:text-xs shadow-lg shadow-[#FE3A18]/25 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-4 h-4 shrink-0" />
              <span className="sm:hidden">Anunciar</span>
              <span className="hidden sm:inline">Anunciar Minha Empresa</span>
            </button>
          </div>
        </div>
      </header>

      {/* Directory Hero Banner */}
      <section className="bg-gradient-to-b from-slate-900 via-slate-900 to-slate-950 text-white pt-12 pb-16 px-4 sm:px-6 lg:px-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-96 h-96 bg-[#FE3A18]/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-80 h-80 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="max-w-7xl mx-auto space-y-6 relative z-10">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-slate-200 text-xs font-bold border border-white/10">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>Negócios Verificados em Todo o Brasil (26 Estados + DF)</span>
              </div>
              <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white">
                Buscar Negócios
              </h1>
              <p className="text-sm sm:text-base text-slate-300 max-w-2xl leading-relaxed">
                Perto de você ou em todo o Brasil.
              </p>
            </div>

            {/* AJAX Live Query Badge */}
            <div className="bg-white/10 backdrop-blur-md rounded-2xl p-4 border border-white/10 shrink-0 w-full md:w-auto sm:min-w-[240px] space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] uppercase font-bold text-slate-400 flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${isAjaxLoading ? 'bg-amber-400 animate-ping' : 'bg-emerald-400'}`} />
                  Filtro AJAX Ativo
                </span>
                <span className="text-[10px] font-black bg-emerald-500/20 text-emerald-300 px-2 py-0.5 rounded-full">
                  {ajaxResponseTime}ms
                </span>
              </div>
              <div className="text-xl font-black text-white">
                {filteredResults.length} negócios encontrados
              </div>
              <div className="text-[10px] text-slate-400">
                {isAjaxLoading ? 'Processando requisição assíncrona...' : `Consulta #${ajaxQueryCount} realizada com sucesso`}
              </div>
            </div>
          </div>

          {/* Complete Multi-Field Search Bar (Nome, Tipo de Negócio, Cidade, Estado/UF) */}
          <form
            onSubmit={handleSubmitDirectorySearch}
            role="search"
            aria-label="Pesquisar negócios na vitrine"
            className="bg-white rounded-2xl p-4 sm:p-5 shadow-xl border border-slate-200/90 space-y-3"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
              {/* 1. Nome ou palavra-chave */}
              <div className="sm:col-span-2 lg:col-span-4 min-w-0">
                <label
                  htmlFor="directory-search-name"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Nome do negócio ou serviço
                </label>
                <div className="relative flex items-center">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                  <input
                    id="directory-search-name"
                    type="text"
                    placeholder="Ex.: pizzaria, clínica, oficina ou nome..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-medium placeholder:text-slate-400 focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Limpar busca por nome"
                      className="absolute right-2.5 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>

              {/* 2. Tipo de negócio / Categoria */}
              <div className="lg:col-span-3 min-w-0">
                <label
                  htmlFor="directory-search-category"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Tipo de negócio
                </label>
                <div className="relative flex items-center">
                  <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                  <select
                    id="directory-search-category"
                    value={selectedCategory}
                    onChange={(e) => handleSelectMainCategory(e.target.value)}
                    className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-medium focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none cursor-pointer transition-colors"
                  >
                    <option value="Todos">Todos os tipos</option>
                    {liveCategoryNames.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* 3. Cidade */}
              <div className="lg:col-span-2 min-w-0">
                <label
                  htmlFor="directory-search-city"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Cidade
                </label>
                <div className="relative flex items-center">
                  <MapPin className="w-4 h-4 text-[#FE3A18] absolute left-3.5 pointer-events-none" />
                  <input
                    id="directory-search-city"
                    type="text"
                    list="directory-city-suggestions"
                    placeholder="Ex.: Campinas, Curitiba..."
                    value={cityQuery}
                    onChange={(e) => {
                      hasManualLocationOverrideRef.current = true;
                      setCityQuery(e.target.value);
                    }}
                    className="w-full pl-9 pr-8 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-medium placeholder:text-slate-400 focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none transition-colors"
                  />
                  {cityQuery && (
                    <button
                      type="button"
                      onClick={() => setCityQuery('')}
                      aria-label="Limpar cidade"
                      className="absolute right-2 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <datalist id="directory-city-suggestions">
                  {availableCitySuggestions.map((city) => (
                    <option key={city} value={city} />
                  ))}
                </datalist>
              </div>

              {/* 4. Estado (UF) */}
              <div className="lg:col-span-2 min-w-0">
                <label
                  htmlFor="directory-search-uf"
                  className="block text-xs font-semibold text-slate-600 mb-1.5"
                >
                  Estado (UF)
                </label>
                <select
                  id="directory-search-uf"
                  value={selectedUf}
                  onChange={(e) => {
                    hasManualLocationOverrideRef.current = true;
                    setSelectedUf(e.target.value);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-slate-900 text-sm font-medium focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none cursor-pointer transition-colors"
                >
                  <option value="TODOS">Todos (Brasil)</option>
                  {BRAZIL_UFS.map((st) => (
                    <option key={st.uf} value={st.uf}>
                      {st.uf} — {st.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* 5. Pesquisar Submit */}
              <div className="sm:col-span-2 lg:col-span-1 flex items-center gap-2">
                <button
                  type="submit"
                  className="w-full px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  <span className="lg:hidden xl:inline">Buscar</span>
                </button>
              </div>
            </div>

            {/* Secondary quick controls row: Bairro, Alcance & Limpar */}
            <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="font-medium text-slate-500">Bairro:</span>
                  <select
                    value={selectedNeighborhood}
                    onChange={(e) => setSelectedNeighborhood(e.target.value)}
                    aria-label="Filtrar por bairro"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold focus:outline-none focus:border-[#FE3A18] cursor-pointer"
                  >
                    {NEIGHBORHOODS_LIST.map((nh) => (
                      <option key={nh} value={nh}>
                        {nh}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-slate-600">
                  <span className="font-medium text-slate-500">Alcance:</span>
                  <select
                    value={maxRadiusKm}
                    onChange={(e) => setMaxRadiusKm(Number(e.target.value))}
                    aria-label="Raio de alcance"
                    className="px-2.5 py-1.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-800 text-xs font-semibold focus:outline-none focus:border-[#FE3A18] cursor-pointer"
                  >
                    {RADIUS_PRESETS.map((r) => (
                      <option key={r.value} value={r.value}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs text-slate-500">
                <span className="tabular-nums font-medium">
                  <strong className="text-slate-900">{filteredResults.length}</strong>{' '}
                  {filteredResults.length === 1 ? 'negócio encontrado' : 'negócios encontrados'}
                </span>
                {(searchQuery ||
                  cityQuery ||
                  selectedUf !== 'TODOS' ||
                  selectedCategory !== 'Todos' ||
                  selectedSubcategory !== 'Todas' ||
                  selectedNeighborhood !== 'Todos os Bairros' ||
                  maxRadiusKm !== 5000) && (
                  <button
                    type="button"
                    onClick={handleClearFilters}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#FE3A18] hover:text-[#d92f11] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAjaxLoading ? 'animate-spin' : ''}`} />
                    Limpar filtros
                  </button>
                )}
              </div>
            </div>
          </form>

          {/* Automatic Location Selector (Browser Geolocation API + National Brazil Hubs) */}
          <div className="bg-white/10 backdrop-blur-md rounded-3xl p-4 sm:p-5 border border-white/15 space-y-3.5">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="flex items-start sm:items-center gap-3">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                  userCoords.isGpsActive
                    ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/30'
                    : 'bg-[#FE3A18]/20 text-[#FE3A18] border border-[#FE3A18]/30'
                }`}>
                  <LocateFixed className={`w-5 h-5 ${isDetectingGps ? 'animate-spin' : ''}`} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-black uppercase tracking-wider text-white">
                      Seletor de Localização Automática (GPS Brasil)
                    </span>
                    <span className={`text-[10px] font-extrabold px-2 py-0.5 rounded-full ${
                      userCoords.isGpsActive
                        ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                        : 'bg-white/10 text-slate-300'
                    }`}>
                      {userCoords.isGpsActive ? 'GPS do Navegador Ativo' : 'Cobertura Nacional · Brasil'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Origem atual: <strong className="text-white">{userCoords.label}</strong>{' '}
                    <span className="text-slate-400 font-mono text-[11px]">
                      ({userCoords.lat.toFixed(4)}, {userCoords.lng.toFixed(4)})
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleActivateBrowserGeolocation}
                  disabled={isDetectingGps}
                  className="px-4 py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white font-black text-xs shadow-lg shadow-emerald-500/25 transition-all flex items-center gap-2 cursor-pointer"
                >
                  {isDetectingGps ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <LocateFixed className="w-4 h-4" />
                  )}
                  <span>
                    {isDetectingGps
                      ? 'Detectando GPS...'
                      : userCoords.isGpsActive
                      ? 'Atualizar Meu GPS'
                      : 'Ativar Localização Automática (GPS)'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleForceSorocabaDefaultCenter}
                  className="px-3.5 py-2.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white font-bold text-xs transition-all flex items-center gap-1.5 cursor-pointer"
                  title="Ver todas as empresas do Brasil sem limite geográfico"
                >
                  <Compass className="w-4 h-4 text-[#FE3A18]" />
                  <span>Ver Todo o Brasil</span>
                </button>
              </div>
            </div>

            {gpsStatusNotice && !dismissedGpsNotice && (
              <div className="text-[11px] font-semibold text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-3.5 py-2 flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <Compass className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>{gpsStatusNotice}</span>
                </span>
                <button
                  type="button"
                  onClick={() => setDismissedGpsNotice(true)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Quick National Brazil Reference Hubs */}
            <div className="pt-2 border-t border-white/10 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              <span className="text-[11px] font-bold text-slate-400 shrink-0 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-[#FE3A18]" />
                Polos no Brasil:
              </span>
              {SOROCABA_REGIONAL_HUBS.map((hub) => {
                const isSelected = activeHubId === hub.id;
                return (
                  <button
                    key={hub.id}
                    type="button"
                    onClick={() => handleSelectSorocabaHub(hub)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                      isSelected
                        ? 'bg-white text-slate-900 shadow-md font-black'
                        : 'bg-white/5 hover:bg-white/15 text-slate-300 border border-white/10'
                    }`}
                  >
                    <span className={`w-1.5 h-1.5 rounded-full ${isSelected ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                    <span>{hub.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Categories Pills Strip */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none pt-1">
            {CATEGORIES_LIST.map((cat) => (
              <button
                key={cat}
                onClick={() => handleSelectMainCategory(cat)}
                className={`px-4 py-2 rounded-2xl text-xs font-bold transition-all shrink-0 cursor-pointer flex items-center gap-1.5 ${
                  selectedCategory === cat
                    ? 'bg-[#FE3A18] text-white shadow-lg shadow-[#FE3A18]/30 scale-105'
                    : 'bg-white/10 hover:bg-white/20 text-slate-200 border border-white/10'
                }`}
              >
                <span>{cat}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Main Content Area: Contributor Summary + Sidebar Filters & Results Grid */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-10 space-y-6 sm:space-y-8">
        {onOpenContributorProfile && (
          <ContributorSummaryStrip onOpenProfileModal={onOpenContributorProfile} />
        )}

        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 lg:gap-8">
          
          {/* ================= LEFT SIDEBAR FILTERS (AJAX CONTROLS) ================= */}
          <aside className="lg:col-span-1 min-w-0 space-y-4 lg:space-y-6">
            {/* Mobile Collapsible Filter Trigger */}
            <div className="lg:hidden">
              <button
                type="button"
                onClick={() => setMobileFiltersOpen((prev) => !prev)}
                aria-expanded={mobileFiltersOpen}
                className="w-full px-4 py-3.5 rounded-2xl bg-white border border-slate-200/80 shadow-sm flex items-center justify-between gap-3 text-slate-900 font-black text-sm cursor-pointer"
              >
                <span className="flex items-center gap-2">
                  <SlidersHorizontal className="w-4 h-4 text-[#FE3A18]" />
                  <span>Filtros Avançados & Raio ({maxRadiusKm} km)</span>
                </span>
                <span className="text-xs font-bold px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
                  {mobileFiltersOpen ? 'Ocultar' : 'Abrir'}
                </span>
              </button>
            </div>

            <div className={`${mobileFiltersOpen ? 'block' : 'hidden lg:block'} bg-white rounded-3xl p-4 sm:p-6 border border-slate-200/80 shadow-sm space-y-6 lg:sticky lg:top-28`}>
              
              <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                <div className="flex items-center gap-2 text-slate-900 font-black text-base">
                  <SlidersHorizontal className="w-4 h-4 text-[#FE3A18]" />
                  <span>Filtros AJAX</span>
                </div>
                {(selectedCategory !== 'Todos' || selectedSubcategory !== 'Todas' || selectedNeighborhood !== 'Todos os Bairros' || selectedUf !== 'TODOS' || cityQuery || maxRadiusKm !== 5000 || onlyVerifiedSorocaba || minRating > 0 || onlyVerified || onlyOpenNow || selectedPriceLevel !== 'Todos' || searchQuery) && (
                  <button
                    onClick={handleClearFilters}
                    className="text-xs font-bold text-[#FE3A18] hover:underline cursor-pointer"
                  >
                    Limpar
                  </button>
                )}
              </div>

              {/* AJAX Query Indicator Pill */}
              <div className="bg-slate-50 rounded-2xl p-3 border border-slate-200/60 flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-600 flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-amber-500" />
                  Tempo de Busca:
                </span>
                <span className="font-black text-slate-900 bg-white px-2 py-0.5 rounded-lg border border-slate-200 tabular-nums">
                  {ajaxResponseTime} ms
                </span>
              </div>

              {/* Brazilian States (UF) & City Filter */}
              <div className="space-y-2.5 pt-1 pb-3 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <label htmlFor="directory-sidebar-uf" className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-[#FE3A18]" />
                    <span>Estado (UF) & Cidade</span>
                  </label>
                  {(selectedUf !== 'TODOS' || cityQuery) && (
                    <button
                      type="button"
                      onClick={() => {
                        hasManualLocationOverrideRef.current = true;
                        setSelectedUf('TODOS');
                        setCityQuery('');
                      }}
                      className="text-[10px] font-black text-[#FE3A18] hover:underline cursor-pointer"
                    >
                      Limpar local
                    </button>
                  )}
                </div>
                {cityCentralizationEnabled && registeredUserCityLabel && !hasManualLocationOverrideRef.current && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800 flex items-center justify-between gap-2">
                    <span>Referência: {registeredUserCityLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        hasManualLocationOverrideRef.current = true;
                        setSelectedUf('TODOS');
                      }}
                      className="underline text-emerald-900 cursor-pointer shrink-0"
                    >
                      Todo o Brasil
                    </button>
                  </div>
                )}
                <select
                  id="directory-sidebar-uf"
                  value={selectedUf}
                  onChange={(e) => {
                    hasManualLocationOverrideRef.current = true;
                    setSelectedUf(e.target.value);
                  }}
                  className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FE3A18] cursor-pointer"
                >
                  <option value="TODOS">Todos os Estados (Brasil Inteiro)</option>
                  {BRAZIL_UFS.map((st) => (
                    <option key={st.uf} value={st.uf}>
                      {st.uf} — {st.name} ({st.region})
                    </option>
                  ))}
                </select>
                <div className="relative">
                  <input
                    id="directory-sidebar-city"
                    type="text"
                    list="directory-city-suggestions"
                    value={cityQuery}
                    onChange={(e) => {
                      hasManualLocationOverrideRef.current = true;
                      setCityQuery(e.target.value);
                    }}
                    placeholder="Filtrar por cidade (ex.: Sorocaba)"
                    className="w-full px-3 py-2 pr-7 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#FE3A18]"
                  />
                  {cityQuery && (
                    <button
                      type="button"
                      onClick={() => setCityQuery('')}
                      aria-label="Limpar filtro de cidade"
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Reach Radius Selector (Seletor de Raio de Alcance) */}
              <div className="space-y-3 pt-1 pb-2 border-b border-slate-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                    <Navigation className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Raio de Alcance</span>
                  </label>
                  <span className="text-xs font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    {maxRadiusKm >= 5000 ? 'Todo o Brasil' : `Até ${maxRadiusKm} km`}
                  </span>
                </div>

                <input
                  type="range"
                  min={5}
                  max={250}
                  step={5}
                  value={Math.min(maxRadiusKm, 250)}
                  onChange={(e) => setMaxRadiusKm(Number(e.target.value))}
                  className="w-full h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-[#FE3A18]"
                />

                <div className="grid grid-cols-5 gap-1">
                  {[
                    { km: 5, label: '5km' },
                    { km: 15, label: '15km' },
                    { km: 50, label: '50km' },
                    { km: 250, label: '250km' },
                    { km: 5000, label: 'Brasil' }
                  ].map((opt) => (
                    <button
                      key={opt.km}
                      type="button"
                      onClick={() => setMaxRadiusKm(opt.km)}
                      className={`py-1.5 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                        maxRadiusKm === opt.km
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <p className="text-[11px] text-slate-500 leading-snug">
                  A partir de <strong className="text-slate-700">{userCoords.label.split(',')[0]}</strong>:{' '}
                  {maxRadiusKm <= 5 && 'Entorno imediato do bairro'}
                  {maxRadiusKm > 5 && maxRadiusKm <= 15 && 'Área urbana da cidade'}
                  {maxRadiusKm > 15 && maxRadiusKm <= 50 && 'Região Metropolitana'}
                  {maxRadiusKm > 50 && maxRadiusKm < 5000 && 'Estado e cidades próximas'}
                  {maxRadiusKm >= 5000 && 'Cobertura em todo o território brasileiro'}
                </p>
              </div>

              {/* Category Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                    Tipo de Negócio ({liveCategoriesCatalog.length})
                  </label>
                </div>
                <div className="space-y-1 max-h-56 overflow-y-auto pr-1">
                  {CATEGORIES_LIST.map((cat) => {
                    const realCount = categoryBusinessCounts[cat] ?? 0;
                    return (
                      <button
                        key={cat}
                        onClick={() => handleSelectMainCategory(cat)}
                        className={`w-full px-3 py-2 rounded-xl text-xs font-semibold text-left transition-colors flex items-center justify-between gap-2 cursor-pointer ${
                          selectedCategory === cat
                            ? 'bg-[#FE3A18]/10 text-[#FE3A18] font-bold'
                            : 'text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{cat}</span>
                        <span className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] text-slate-400 font-bold tabular-nums">
                            {realCount}
                          </span>
                          {selectedCategory === cat && <Check className="w-3.5 h-3.5 shrink-0" />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Dependent Subcategory Selector */}
              {availableSubcategories.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="directory-sidebar-subcategory" className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                      Palavra-chave ({availableSubcategories.length})
                    </label>
                    {selectedSubcategory !== 'Todas' && (
                      <button
                        type="button"
                        onClick={() => setSelectedSubcategory('Todas')}
                        className="text-[10px] font-black text-[#FE3A18] hover:underline cursor-pointer"
                      >
                        Todas
                      </button>
                    )}
                  </div>
                  <select
                    id="directory-sidebar-subcategory"
                    value={selectedSubcategory}
                    onChange={(e) => setSelectedSubcategory(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#FE3A18] cursor-pointer"
                  >
                    <option value="Todas">Todas em {activeMainCategoryMeta?.name || selectedCategory}</option>
                    {availableSubcategories.map((sub) => (
                      <option key={sub.id} value={sub.name}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                  {activeSubcategoryMeta && (
                    <p className="text-[11px] text-slate-500 leading-snug">
                      {activeSubcategoryMeta.shortDescription}
                    </p>
                  )}
                </div>
              )}

              {/* Minimum Rating Selector */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                  Avaliação Mínima
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { value: 0, label: 'Todas' },
                    { value: 4.5, label: '4.5+' },
                    { value: 4.8, label: '4.8+' },
                    { value: 5.0, label: '5.0 ★' }
                  ].map((r) => (
                    <button
                      key={r.value}
                      onClick={() => setMinRating(r.value)}
                      className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        minRating === r.value
                          ? 'bg-amber-500 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price Level */}
              <div className="space-y-2 pt-2 border-t border-slate-100">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                  Faixa de Preço
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {['Todos', '$', '$$', '$$$'].map((lvl) => (
                    <button
                      key={lvl}
                      onClick={() => setSelectedPriceLevel(lvl)}
                      className={`py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                        selectedPriceLevel === lvl
                          ? 'bg-slate-900 text-white shadow-sm'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {lvl}
                    </button>
                  ))}
                </div>
              </div>

              {/* Fast Toggles: National Priority & Verified Filters */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <label className="text-xs font-bold uppercase tracking-wider text-slate-500 block">
                  Relevância & Selos Oficiais
                </label>

                <label className="flex items-center justify-between cursor-pointer group bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200/80">
                  <span className="text-xs font-extrabold text-emerald-900 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>Selo Verificado Local</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={onlyVerifiedSorocaba}
                    onChange={(e) => setOnlyVerifiedSorocaba(e.target.checked)}
                    className="w-4 h-4 text-emerald-600 rounded accent-emerald-600 cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer group">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-[#FE3A18]" />
                    Priorizar Próximos & Verificados
                  </span>
                  <input
                    type="checkbox"
                    checked={prioritizeSorocaba}
                    onChange={(e) => setPrioritizeSorocaba(e.target.checked)}
                    className="w-4 h-4 text-[#FE3A18] rounded accent-[#FE3A18] cursor-pointer"
                  />
                </label>

                <label className="flex items-center justify-between cursor-pointer group">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-emerald-600" />
                    Aberto Agora
                  </span>
                  <input
                    type="checkbox"
                    checked={onlyOpenNow}
                    onChange={(e) => setOnlyOpenNow(e.target.checked)}
                    className="w-4 h-4 text-[#FE3A18] rounded accent-[#FE3A18] cursor-pointer"
                  />
                </label>
              </div>

              {/* Callout box to register business */}
              <div className="bg-gradient-to-br from-[#FE3A18]/10 via-rose-50 to-orange-50 rounded-2xl p-4 border border-[#FE3A18]/20 space-y-2.5">
                <div className="flex items-center gap-2 text-[#FE3A18] font-black text-xs uppercase tracking-wide">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Seja Encontrado</span>
                </div>
                <p className="text-xs text-slate-700 leading-snug">
                  Tem uma empresa na sua cidade? Receba o selo <strong>Verificado Local</strong> e ganhe destaque prioritário.
                </p>
                <button
                  onClick={onOpenRegisterModal}
                  className="w-full py-2.5 px-3 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-xs shadow-md transition-all cursor-pointer"
                >
                  Cadastrar meu negócio
                </button>
              </div>

            </div>
          </aside>

          {/* ================= RIGHT RESULTS COLUMN ================= */}
          <main className="lg:col-span-3 min-w-0 space-y-6">

            {/* Real-Proximity Suggestions Strip (Sugestões Baseadas na Proximidade Real em Sorocaba) */}
            <div className="bg-gradient-to-r from-slate-900 via-slate-900 to-slate-800 rounded-3xl p-5 text-white border border-slate-800 shadow-lg space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
                    <Compass className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-xs sm:text-sm font-black tracking-tight flex flex-wrap items-center gap-1.5 sm:gap-2">
                      <span>Sugestões Mais Próximas de Você</span>
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300">
                        Proximidade Real
                      </span>
                    </h2>
                    <p className="text-[11px] text-slate-400">
                      Calculado a partir de <strong className="text-slate-200">{userCoords.label}</strong>
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSortBy('distance')}
                  className="text-[11px] font-bold text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer self-start sm:self-auto"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>Ordenar por menor distância</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {nearestSuggestions.map((item, idx) => (
                  <div
                    key={item.id}
                    onClick={() =>
                      onOpenBusinessLanding
                        ? onOpenBusinessLanding(item)
                        : setSelectedBusinessForModal(item)
                    }
                    className="bg-white/5 hover:bg-white/10 border border-white/10 rounded-2xl p-3.5 transition-all cursor-pointer flex flex-col justify-between gap-2 group"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 flex items-center gap-1">
                          <Navigation className="w-2.5 h-2.5" />
                          {item.distanceKm.toFixed(1)} km • ~{estimateTravelTimeMinutes(item.distanceKm)} min
                        </span>
                        <span className="text-[10px] font-bold text-amber-400 flex items-center gap-0.5">
                          <Star className="w-3 h-3 fill-amber-400" />
                          {item.rating.toFixed(1)}
                        </span>
                      </div>
                      <h3 className="text-xs font-extrabold text-white group-hover:text-[#FE3A18] transition-colors truncate pt-0.5">
                        {idx + 1}. {item.name}
                      </h3>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.neighborhood}, {item.city}
                      </p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[10px] font-bold">
                      {isBusinessVerifiedSorocaba(item) ? (
                        <span className="text-emerald-400 flex items-center gap-1">
                          <ShieldCheck className="w-3 h-3" />
                          Verificado Brasil
                        </span>
                      ) : (
                        <span className="text-slate-400 truncate">
                          {item.category.split(' & ')[0]}
                        </span>
                      )}
                      <span className="text-slate-300 group-hover:text-white underline shrink-0">
                        Abrir Landing Page →
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Interactive National Brazil Geolocation Map Panel */}
            <div className="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
              <div className="p-4 sm:p-5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-2xl bg-[#FE3A18]/20 border border-[#FE3A18]/40 flex items-center justify-center text-[#FE3A18] shrink-0">
                    <MapPin className="w-4 h-4" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="text-xs sm:text-sm font-black tracking-tight text-white">
                        Mapa Interativo Guiaponto Brasil
                      </h3>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                        {forceLockRegion ? 'Foco na Cidade Selecionada' : 'Exploração Nacional · Todo o Brasil'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-300">
                      Coordenadas centralizadas: <strong className="text-white">{userCoords.label}</strong>{' '}
                      <span className="font-mono text-slate-400">
                        ({userCoords.lat.toFixed(4)}, {userCoords.lng.toFixed(4)})
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-start sm:self-auto">
                  <button
                    type="button"
                    onClick={() => setForceLockRegion(!forceLockRegion)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer border ${
                      forceLockRegion
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                        : 'bg-white/10 text-slate-300 border-white/15'
                    }`}
                  >
                    {forceLockRegion ? '● Foco Local Ativo' : '○ Explorar Brasil'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowRegionalMap(!showRegionalMap)}
                    className="px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    {showRegionalMap ? 'Recolher Mapa' : 'Expandir Mapa'}
                  </button>
                </div>
              </div>

              {showRegionalMap && (
                <div className="grid grid-cols-1 lg:grid-cols-12">
                  {/* Live Map Centered on Active Brazil Coordinates */}
                  <div className="lg:col-span-7 relative min-h-[270px] bg-slate-100 border-b lg:border-b-0 lg:border-r border-slate-200">
                    {mapEmbedUrl?.trim() ? (
                      <iframe
                        title="Mapa Interativo Guiaponto Brasil"
                        src={mapEmbedUrl.trim()}
                        className="w-full h-full min-h-[270px] border-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full min-h-[270px] flex items-center justify-center text-slate-400 text-xs font-semibold">
                        Mapa indisponível no momento
                      </div>
                    )}
                    <div className="absolute bottom-2.5 left-2.5 right-2.5 bg-slate-950/85 backdrop-blur-md text-white px-3 py-2 rounded-xl border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="flex items-center gap-1.5 font-bold text-emerald-300 min-w-0 truncate">
                        <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Centro: {userCoords.label}</span>
                      </span>
                      <button
                        type="button"
                        onClick={handleForceSorocabaDefaultCenter}
                        className="text-orange-300 hover:text-white font-black underline cursor-pointer shrink-0"
                      >
                        Resetar Mapa Brasil
                      </button>
                    </div>
                  </div>

                  {/* Interactive Business Pins List */}
                  <div className="lg:col-span-5 p-4 bg-slate-50/70 flex flex-col justify-between space-y-3 max-h-[290px] overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-black uppercase tracking-wider text-slate-500">
                        Pontos Comerciais no Mapa ({filteredResults.length})
                      </span>
                      <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                        Cobertura Brasil
                      </span>
                    </div>

                    <div className="space-y-2">
                      {filteredResults.slice(0, 5).map((biz) => {
                        const coords = BUSINESS_COORDINATES_MAP[biz.id] || { lat: -23.5505, lng: -46.6333 };
                        const isSelectedPin = selectedMapPinBusinessId === biz.id;
                        return (
                          <div
                            key={biz.id}
                            onClick={() => {
                              setSelectedMapPinBusinessId(biz.id);
                              selectHub({
                                id: biz.id,
                                name: biz.name,
                                neighborhood: biz.neighborhood,
                                city: biz.city,
                                label: `${biz.neighborhood}, ${biz.city} - ${biz.state || 'BR'}`,
                                lat: coords.lat,
                                lng: coords.lng,
                                description: biz.category
                              });
                            }}
                            className={`p-2.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-2 ${
                              isSelectedPin
                                ? 'bg-white border-[#FE3A18] shadow-xs'
                                : 'bg-white/80 hover:bg-white border-slate-200/80'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-extrabold text-slate-900 truncate flex items-center gap-1.5">
                                <MapPin className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                                <span className="truncate">{biz.name}</span>
                              </div>
                              <div className="text-[10px] text-slate-500 truncate pl-5">
                                {biz.neighborhood}, {biz.city} • {coords.lat.toFixed(4)}, {coords.lng.toFixed(4)}
                              </div>
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                                {biz.distanceKm.toFixed(1)} km
                              </span>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if (onOpenBusinessLanding) {
                                    onOpenBusinessLanding(biz);
                                  } else {
                                    setSelectedBusinessForModal(biz);
                                  }
                                }}
                                className="px-2.5 py-1.5 min-h-[32px] rounded-lg bg-slate-900 hover:bg-[#FE3A18] text-white text-[10px] font-bold cursor-pointer"
                              >
                                Abrir
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              )}
            </div>
            {/* SEO Category & Subcategory Brief Description Context Banner */}
            {(activeMainCategoryMeta || activeSubcategoryMeta) && (
              <div className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold text-slate-500">
                      <span className="uppercase tracking-wider text-[#FE3A18]">
                        {activeMainCategoryMeta?.name || selectedCategory}
                      </span>
                      {activeMainCategoryMeta && (
                        <>
                          <span>•</span>
                          <span>{activeMainCategoryMeta.subcategories.length} especialidades cadastradas</span>
                        </>
                      )}
                      {activeSubcategoryMeta && (
                        <>
                          <span>•</span>
                          <span className="text-slate-900 font-extrabold">{activeSubcategoryMeta.name}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-black text-slate-900">
                      {activeSubcategoryMeta
                        ? `${activeSubcategoryMeta.name} em Todo o Brasil`
                        : activeMainCategoryMeta?.name}
                    </h2>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {activeSubcategoryMeta
                        ? activeSubcategoryMeta.shortDescription
                        : activeMainCategoryMeta?.shortDescription}
                    </p>
                  </div>

                  {activeSubcategoryMeta && (
                    <button
                      type="button"
                      onClick={() => setSelectedSubcategory('Todas')}
                      className="px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold shrink-0 cursor-pointer"
                    >
                      Ver todas de {activeMainCategoryMeta?.name.split(' & ')[0]}
                    </button>
                  )}
                </div>

                {availableSubcategories.length > 0 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pt-2 border-t border-slate-100 pb-1 scrollbar-none">
                    <span className="text-[11px] font-bold text-slate-400 shrink-0 mr-1">
                      Especialidades:
                    </span>
                    {availableSubcategories.slice(0, 14).map((sub) => {
                      const isActiveSub =
                        activeSubcategoryMeta?.id === sub.id ||
                        selectedSubcategory === sub.name;
                      return (
                        <button
                          key={sub.id}
                          type="button"
                          onClick={() =>
                            setSelectedSubcategory(isActiveSub ? 'Todas' : sub.name)
                          }
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors shrink-0 cursor-pointer border ${
                            isActiveSub
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-[#FE3A18] hover:text-[#FE3A18]'
                          }`}
                        >
                          {sub.name}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {/* Top Bar: Sort By, View Mode & Result Stats */}
            <div id="directory-results" className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm space-y-4 scroll-mt-24">
              <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
                  <span className="text-xs font-bold text-slate-500 tabular-nums">
                    Exibindo <strong className="text-slate-900">{paginatedResults.length}</strong> de <strong className="text-slate-900">{filteredResults.length}</strong> negócios ({cityQuery.trim() ? <>Cidade: <strong>{cityQuery.trim()}</strong></> : selectedUf !== 'TODOS' ? <>Estado: <strong>{selectedUf}</strong></> : maxRadiusKm >= 5000 ? <strong>Todo o Brasil</strong> : <>Raio: <strong>até {maxRadiusKm} km</strong> de {userCoords.label.split(',')[0]}</>})
                  </span>
                  {isAjaxLoading && (
                    <span className="text-xs text-[#FE3A18] font-bold flex items-center gap-1.5 animate-pulse">
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      <span>Atualizando resultados...</span>
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2.5 sm:gap-3 w-full sm:w-auto justify-between sm:justify-end">
                  {/* Sort dropdown */}
                  <div className="flex items-center gap-2 flex-1 sm:flex-initial min-w-0">
                    <span className="text-xs font-bold text-slate-400 hidden sm:inline">Ordenar:</span>
                    <select
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as any)}
                      className="w-full sm:w-auto min-w-0 px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-800 focus:outline-none cursor-pointer"
                    >
                      <option value="relevance">Relevância & Destaques Brasil</option>
                      <option value="rating">Melhor Avaliados (Nota)</option>
                      <option value="reviews">Mais Populares (Avaliações)</option>
                      <option value="distance">Mais Próximos de Mim (km)</option>
                    </select>
                  </div>

                  {/* Grid / List View Toggle */}
                  <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200 shrink-0">
                    <button
                      onClick={() => setViewMode('grid')}
                      className={`p-2 rounded-lg transition-all cursor-pointer ${
                        viewMode === 'grid' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                      }`}
                      title="Visualização em Grade"
                    >
                      <Grid className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => setViewMode('list')}
                      className={`p-2 rounded-lg transition-all cursor-pointer ${
                        viewMode === 'list' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-900'
                      }`}
                      title="Visualização em Lista"
                    >
                      <List className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Active National Prioritization & Quick Filter Pills */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setPrioritizeSorocaba(!prioritizeSorocaba)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer border ${
                      prioritizeSorocaba
                        ? 'bg-[#FE3A18]/10 text-[#FE3A18] border-[#FE3A18]/30'
                        : 'bg-slate-100 text-slate-500 border-slate-200'
                    }`}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Relevância & Proximidade: {prioritizeSorocaba ? 'ATIVA' : 'DESATIVADA'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setOnlyVerifiedSorocaba(!onlyVerifiedSorocaba)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center gap-1.5 transition-all cursor-pointer border ${
                      onlyVerifiedSorocaba
                        ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                        : 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Apenas Selo &apos;Verificado Brasil&apos;</span>
                  </button>
                </div>

                <span className="text-[11px] text-slate-400 font-semibold">
                  26 Estados + DF • Distâncias calculadas em tempo real via Geolocation
                </span>
              </div>
            </div>

            {/* Empty State */}
            {filteredResults.length === 0 && !isAjaxLoading && (
              <div className="bg-white rounded-3xl p-12 text-center border border-slate-200/80 shadow-sm space-y-4">
                <div className="w-16 h-16 rounded-3xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <Search className="w-8 h-8" />
                </div>
                <h3 className="text-xl font-bold text-slate-900">Nenhuma empresa encontrada neste raio</h3>
                <p className="text-sm text-slate-500 max-w-md mx-auto">
                  Não encontramos nenhuma empresa dentro do raio de {maxRadiusKm} km a partir de {userCoords.label} com os filtros selecionados. Tente ampliar o raio de alcance ou redefinir os filtros.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {maxRadiusKm < 5000 && (
                    <button
                      onClick={() => setMaxRadiusKm(5000)}
                      className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors cursor-pointer"
                    >
                      Expandir para Todo o Brasil
                    </button>
                  )}
                  <button
                    onClick={handleClearFilters}
                    className="px-6 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs transition-colors cursor-pointer"
                  >
                    Restaurar Todos os Filtros
                  </button>
                </div>
              </div>
            )}

            {/* Results Grid / List (Paginated) */}
            <div className={viewMode === 'grid' ? 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6' : 'space-y-4'}>
              <AnimatePresence mode="popLayout">
                {paginatedResults.map((biz, index) => {
                  const isLocalVerified = isBusinessVerifiedSorocaba(biz);

                  if (viewMode === 'list') {
                    return (
                      <motion.div
                        layout
                        key={biz.id}
                        initial={{ opacity: 0, y: 20 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, scale: 0.95 }}
                        transition={{ duration: 0.3, ease: 'easeOut', delay: Math.min(index * 0.03, 0.3) }}
                        className="bg-white rounded-3xl p-5 border border-slate-200/80 shadow-sm hover:shadow-xl transition-all duration-300 flex flex-col sm:flex-row items-center gap-6 group"
                      >
                      <div className="relative w-full sm:w-56 h-48 sm:h-44 rounded-2xl overflow-hidden bg-slate-100 shrink-0 flex items-center justify-center">
                        {biz.image?.trim() ? (
                          <img
                            src={biz.image.trim()}
                            alt={biz.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center text-white/30 text-3xl font-black select-none">
                            {(biz.name || 'G').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                          {biz.featured && (
                            <span className="bg-[#FE3A18] text-white text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full shadow-md w-fit">
                              Destaque
                            </span>
                          )}
                          {isLocalVerified && (
                            <span className="bg-emerald-600/95 backdrop-blur-md text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full shadow-md flex items-center gap-1 w-fit">
                              <ShieldCheck className="w-3 h-3" />
                              Verificado Brasil
                            </span>
                          )}
                        </div>
                        <span className="absolute bottom-3 left-3 bg-black/60 backdrop-blur-md text-white text-[10px] font-bold px-2 py-0.5 rounded-md">
                          {biz.priceLevel}
                        </span>
                      </div>

                      <div className="flex-1 min-w-0 space-y-2 w-full">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-[#FE3A18]">
                              {biz.subcategory || biz.category}
                            </span>
                            {isLocalVerified && (
                              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1">
                                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                                Verificado Brasil
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 bg-amber-500 text-white px-2 py-0.5 rounded-lg text-xs font-black shadow-xs">
                            <Star className="w-3.5 h-3.5 fill-white" />
                            <span>{biz.rating.toFixed(1)}</span>
                            <span className="opacity-80 text-[10px]">({biz.reviewsCount})</span>
                          </div>
                        </div>

                        <h3 className="text-lg font-black text-slate-900 group-hover:text-[#FE3A18] transition-colors truncate">
                          {biz.name}
                        </h3>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500">
                          <span className="flex items-center gap-1 min-w-0">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{biz.location}</span>
                          </span>
                          <span aria-hidden="true">•</span>
                          <span className="text-emerald-600 font-bold">{biz.distanceKm} km da sua origem</span>
                        </div>

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {biz.description}
                        </p>

                        <div className="flex flex-wrap gap-1.5 pt-1">
                          {biz.tags.slice(0, 3).map((tag, i) => (
                            <span key={i} className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col gap-2 w-full sm:w-44 shrink-0 sm:border-l sm:border-slate-100 sm:pl-6">
                        <span className={`text-[11px] font-bold flex items-center gap-1.5 ${biz.openNow ? 'text-emerald-600' : 'text-slate-400'}`}>
                          <Clock className="w-3.5 h-3.5" />
                          {biz.openNow ? 'Aberto Agora' : 'Fechado no momento'}
                        </span>

                        <button
                          onClick={() =>
                            onContactWhatsApp(biz.name, biz.whatsapp || biz.phone, biz.id)
                          }
                          className="w-full py-2.5 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" />
                          <span>WhatsApp</span>
                        </button>

                        <button
                          onClick={() =>
                            onOpenBusinessLanding
                              ? onOpenBusinessLanding(biz)
                              : setSelectedBusinessForModal(biz)
                          }
                          className="w-full py-2 px-3 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white font-bold text-xs transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          <span>Landing Page Completa</span>
                        </button>

                        {normalizeOptionalWebsiteUrl(biz.website) && (
                          <a
                            href={normalizeOptionalWebsiteUrl(biz.website)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#FE3A18]" />
                            <span>Visitar Site</span>
                          </a>
                        )}
                      </div>
                    </motion.div>
                  );
                }

                // Grid View Card
                return (
                  <motion.div
                    layout
                    key={biz.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95 }}
                    transition={{ duration: 0.3, ease: 'easeOut', delay: Math.min(index * 0.03, 0.3) }}
                    className="bg-white rounded-3xl overflow-hidden border border-slate-200/80 shadow-sm hover:shadow-2xl transition-all duration-300 hover:-translate-y-1.5 group flex flex-col justify-between"
                  >
                    <div>
                      {/* Image header */}
                      <div className="relative h-48 overflow-hidden bg-slate-100 flex items-center justify-center">
                        {biz.image?.trim() ? (
                          <img
                            src={biz.image.trim()}
                            alt={biz.name}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center text-white/30 text-3xl font-black select-none">
                            {(biz.name || 'G').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-slate-900/60 via-transparent to-transparent" />

                        <div className="absolute top-3 left-3 flex flex-col gap-1.5">
                          {biz.featured && (
                            <span className="bg-[#FE3A18] text-white text-[10px] font-black uppercase tracking-wider px-2.5 py-0.5 rounded-full shadow-lg w-fit">
                              Destaque
                            </span>
                          )}
                          {isLocalVerified && (
                            <span className="bg-emerald-600/95 backdrop-blur-md text-white text-[10px] font-extrabold px-2.5 py-0.5 rounded-full shadow-lg flex items-center gap-1 w-fit border border-emerald-400/30">
                              <ShieldCheck className="w-3 h-3 text-emerald-200" />
                              Verificado Brasil
                            </span>
                          )}
                        </div>

                        <div className="absolute top-3 right-3 flex items-center gap-1">
                          <button
                            onClick={() => handleShareBusiness(biz)}
                            className="p-1.5 rounded-full bg-black/40 backdrop-blur-md text-white hover:bg-white hover:text-slate-900 transition-colors"
                            title="Compartilhar empresa"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-lg bg-black/50 backdrop-blur-md truncate max-w-[65%]">
                            {biz.subcategory || biz.category.split(' & ')[0]}
                          </span>
                          <div className="flex items-center gap-1 bg-amber-500 text-white px-2 py-0.5 rounded-lg text-xs font-black shadow-xs">
                            <Star className="w-3.5 h-3.5 fill-white" />
                            <span>{biz.rating.toFixed(1)}</span>
                            <span className="opacity-80 text-[10px]">({biz.reviewsCount})</span>
                          </div>
                        </div>
                      </div>

                      {/* Content */}
                      <div className="p-5 space-y-2.5">
                        <div className="flex items-center justify-between text-xs gap-1">
                          <span className="text-slate-400 font-semibold truncate">{biz.subcategory}</span>
                          <span className="font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                            {biz.priceLevel}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <h3 className="text-lg font-black text-slate-900 group-hover:text-[#FE3A18] transition-colors leading-snug line-clamp-1">
                            {biz.name}
                          </h3>
                          {isLocalVerified && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200/80 px-2 py-0.5 rounded-md">
                              <ShieldCheck className="w-3 h-3 text-emerald-600" />
                              <span>Empresa Verificada • Guiaponto Brasil</span>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 text-xs text-slate-500">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{biz.location}</span>
                          <span className="text-emerald-600 font-bold shrink-0">({biz.distanceKm} km)</span>
                        </div>

                        <p className="text-xs text-slate-600 line-clamp-2 leading-relaxed">
                          {biz.description}
                        </p>

                        <div className="flex flex-wrap gap-1 pt-1">
                          {biz.tags.slice(0, 3).map((tag, i) => (
                            <span key={i} className="text-[10px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                              {tag}
                            </span>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Card Footer Actions */}
                    <div className="p-5 pt-0 space-y-2">
                      <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 pt-3 border-t border-slate-100">
                        <span className={`flex items-center gap-1 ${biz.openNow ? 'text-emerald-600' : 'text-slate-400'}`}>
                          <Clock className="w-3 h-3" />
                          {biz.openNow ? 'Aberto Agora' : 'Fechado'}
                        </span>
                        <button
                          onClick={() => setSelectedBusinessForModal(biz)}
                          className="text-slate-600 hover:text-[#FE3A18] hover:underline cursor-pointer"
                        >
                          Resumo Rápido
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <button
                          onClick={() =>
                            onOpenBusinessLanding
                              ? onOpenBusinessLanding(biz)
                              : setSelectedBusinessForModal(biz)
                          }
                          className="py-2.5 px-2.5 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white font-bold text-xs transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">Página Completa</span>
                        </button>

                        <button
                          onClick={() =>
                            onContactWhatsApp(biz.name, biz.whatsapp || biz.phone, biz.id)
                          }
                          className="py-2.5 px-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md shadow-emerald-500/20 transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">WhatsApp</span>
                        </button>
                      </div>

                      {normalizeOptionalWebsiteUrl(biz.website) && (
                        <a
                          href={normalizeOptionalWebsiteUrl(biz.website)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs transition-colors flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                          <span>Visitar Site da Empresa</span>
                        </a>
                      )}
                    </div>
                  </motion.div>
                );
              })}
              </AnimatePresence>
            </div>

            {/* Pagination Footer & Cursor Load-More */}
            {filteredResults.length > 0 && (
              <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-600 font-medium text-center sm:text-left">
                  Mostrando <strong className="text-slate-900">{paginatedResults.length}</strong> de{' '}
                  <strong className="text-slate-900">{filteredResults.length}</strong> empresas filtradas
                  <span className="text-slate-400"> · Página de até {DIRECTORY_FIRESTORE_PAGE_SIZE} itens</span>
                </div>

                {hasMoreResults ? (
                  <button
                    type="button"
                    disabled={isLoadingMore}
                    onClick={() => void handleLoadMoreBusinesses()}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-[#FE3A18] disabled:opacity-60 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer"
                  >
                    {isLoadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        <span>Carregando próxima página...</span>
                      </>
                    ) : (
                      <>
                        <span>Carregar mais empresas (+{DIRECTORY_FIRESTORE_PAGE_SIZE})</span>
                        <ChevronDown className="w-3.5 h-3.5" />
                      </>
                    )}
                  </button>
                ) : (
                  <span className="text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl">
                    Todos os resultados desta busca foram carregados
                  </span>
                )}
              </div>
            )}

            {/* Bottom Promotional Card */}
            <div className="bg-gradient-to-r from-slate-900 to-slate-950 text-white rounded-3xl p-5 sm:p-8 border border-slate-800 shadow-xl flex flex-col md:flex-row items-center justify-between gap-6">
              <div className="space-y-2 text-center md:text-left">
                <span className="text-xs font-black uppercase tracking-wider text-[#FE3A18] bg-[#FE3A18]/20 px-3 py-1 rounded-full">
                  Busca de Negócios Guiaponto • Todo o Brasil
                </span>
                <h3 className="text-2xl font-black">Sua empresa não possui selo Verificado na sua cidade?</h3>
                <p className="text-xs sm:text-sm text-slate-300 max-w-xl">
                  Cadastre seu negócio em menos de 2 minutos, conquiste o selo oficial de verificação local e receba leads diretos no WhatsApp todos os dias.
                </p>
              </div>

              <button
                onClick={onOpenRegisterModal}
                className="w-full md:w-auto text-center px-6 py-3.5 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-black text-sm shadow-xl shadow-[#FE3A18]/30 transition-all shrink-0 cursor-pointer"
              >
                Cadastrar meu negócio
              </button>
            </div>

          </main>
        </div>
      </div>

      {/* ================= MODAL: FICHA COMPLETA DA EMPRESA ================= */}
      {selectedBusinessForModal && (
        <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <motion.div
            initial={{ scale: 0.95, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            exit={{ scale: 0.95, opacity: 0 }}
            className="bg-white rounded-2xl sm:rounded-3xl max-w-2xl w-full max-h-[92dvh] flex flex-col overflow-hidden shadow-2xl my-auto text-slate-900 space-y-0"
          >
            {/* Modal Cover Image */}
            <div className="relative h-48 sm:h-64 bg-slate-900 shrink-0 flex items-center justify-center">
              {selectedBusinessForModal.image?.trim() ? (
                <img
                  src={selectedBusinessForModal.image.trim()}
                  alt={selectedBusinessForModal.name}
                  loading="lazy"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              ) : (
                <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950 flex items-center justify-center text-white/25 text-5xl font-black select-none">
                  {(selectedBusinessForModal.name || 'G').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/30 to-transparent" />
              
              <button
                onClick={() => setSelectedBusinessForModal(null)}
                className="absolute top-3 right-3 sm:top-4 sm:right-4 w-9 h-9 rounded-full bg-black/50 text-white flex items-center justify-center hover:bg-black/80 transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>

              <div className="absolute bottom-4 left-4 right-4 sm:left-6 sm:right-6 text-white space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-bold bg-[#FE3A18] px-2.5 py-0.5 rounded-full">
                    {selectedBusinessForModal.category}
                  </span>
                  {isBusinessVerifiedSorocaba(selectedBusinessForModal) ? (
                    <span className="text-xs font-extrabold bg-emerald-600 px-2.5 py-0.5 rounded-full flex items-center gap-1 shadow-md">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verificado Brasil
                    </span>
                  ) : selectedBusinessForModal.verified ? (
                    <span className="text-xs font-bold bg-emerald-500/80 px-2 py-0.5 rounded-full flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" /> Verificado Guiaponto
                    </span>
                  ) : null}
                </div>
                <h3 className="text-xl sm:text-2xl font-black leading-tight">{selectedBusinessForModal.name}</h3>
                <p className="text-xs text-slate-300 truncate">{selectedBusinessForModal.subcategory}</p>
              </div>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-6 space-y-5 sm:space-y-6 flex-1 overflow-y-auto">
              
              {/* Rating & Quick Stats */}
              <div className="grid grid-cols-3 gap-2 sm:gap-3 bg-slate-50 p-3 sm:p-4 rounded-2xl border border-slate-100 text-center">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Avaliação</span>
                  <div className="text-base sm:text-lg font-black text-slate-900 flex items-center justify-center gap-1 mt-0.5">
                    <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
                    <span>{selectedBusinessForModal.rating.toFixed(1)}</span>
                  </div>
                  <span className="text-[10px] text-slate-500">{selectedBusinessForModal.reviewsCount} opiniões</span>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Status</span>
                  <div className="text-xs font-bold text-emerald-600 mt-1">
                    {selectedBusinessForModal.openNow ? 'Aberto Agora' : 'Fechado'}
                  </div>
                  <span className="text-[10px] text-slate-500">{selectedBusinessForModal.closingTime}</span>
                </div>

                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Preço</span>
                  <div className="text-sm font-black text-slate-900 mt-1">
                    {selectedBusinessForModal.priceLevel}
                  </div>
                  <span className="text-[10px] text-slate-500">Custo-benefício</span>
                </div>
              </div>

              {/* Description */}
              <div className="space-y-2">
                <h4 className="text-sm font-extrabold text-slate-900">Sobre o Estabelecimento</h4>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {selectedBusinessForModal.description}
                </p>
              </div>

              {/* Address and Contact info */}
              <div className="space-y-2.5 bg-slate-50 p-4 rounded-2xl border border-slate-100 text-xs">
                <div className="flex items-start gap-2.5">
                  <MapPin className="w-4 h-4 text-[#FE3A18] shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-slate-900 block">{selectedBusinessForModal.address}</span>
                    <span className="text-slate-500">{selectedBusinessForModal.neighborhood}, {selectedBusinessForModal.city}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 pt-2 border-t border-slate-200/60">
                  <Phone className="w-4 h-4 text-slate-400 shrink-0" />
                  <span className="font-semibold text-slate-700">
                    {formatWhatsAppDisplay(
                      pickPreferredWhatsApp(
                        selectedBusinessForModal.whatsapp,
                        selectedBusinessForModal.phone
                      )
                    ) || selectedBusinessForModal.phone}
                  </span>
                </div>
              </div>

              {/* Popular Services & Prices */}
              {selectedBusinessForModal.popularServices.length > 0 && (
                <div className="space-y-3">
                  <h4 className="text-sm font-extrabold text-slate-900">Destaques do Cardápio / Serviços</h4>
                  <div className="space-y-2">
                    {selectedBusinessForModal.popularServices.map((srv, idx) => (
                      <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-100 text-xs">
                        <span className="font-bold text-slate-800">{srv.name}</span>
                        <span className="font-black text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-lg border border-emerald-100">
                          {srv.price}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Amenities */}
              <div className="space-y-2">
                <h4 className="text-sm font-extrabold text-slate-900">Comodidades & Diferenciais</h4>
                <div className="flex flex-wrap gap-2">
                  {selectedBusinessForModal.amenities.map((item, i) => (
                    <span key={i} className="text-xs font-semibold px-3 py-1 rounded-xl bg-slate-100 text-slate-700 flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      <span>{item}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* Action Buttons */}
              <div className="space-y-2.5 pt-3">
                {onOpenBusinessLanding && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = selectedBusinessForModal;
                      setSelectedBusinessForModal(null);
                      onOpenBusinessLanding(target);
                    }}
                    className="w-full py-3 px-4 rounded-2xl bg-slate-900 hover:bg-[#FE3A18] text-white font-extrabold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4" />
                    <span>Abrir Página Completa do Negócio</span>
                  </button>
                )}

                <div className="flex items-center gap-3">
                  <button
                    onClick={() => {
                      const name = selectedBusinessForModal.name;
                      const businessId = selectedBusinessForModal.id;
                      const whatsapp = pickPreferredWhatsApp(
                        selectedBusinessForModal.whatsapp,
                        selectedBusinessForModal.phone
                      );
                      setSelectedBusinessForModal(null);
                      onContactWhatsApp(name, whatsapp, businessId);
                    }}
                    className="flex-1 py-3.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-sm shadow-lg shadow-emerald-500/25 transition-all flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <MessageSquare className="w-4 h-4" />
                    <span>Falar Direto no WhatsApp</span>
                  </button>

                  <button
                    onClick={() => handleShareBusiness(selectedBusinessForModal)}
                    className="p-3.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                    title="Compartilhar"
                  >
                    <Share2 className="w-5 h-5" />
                  </button>
                </div>
              </div>

            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
