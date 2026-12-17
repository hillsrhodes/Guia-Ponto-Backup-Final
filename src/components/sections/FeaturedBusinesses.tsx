/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useRef, useMemo, useEffect } from 'react';
import { motion, useScroll, useTransform } from 'motion/react';
import {
  Star,
  MapPin,
  MessageSquare,
  Sparkles,
  Building2,
  ArrowRight,
  LocateFixed,
  Navigation,
  ShieldCheck,
  Loader2,
  Compass,
  Search,
  X,
  RefreshCw
} from 'lucide-react';
import {
  SOROCABA_REGIONAL_HUBS,
  calculateHaversineDistanceKm,
  estimateTravelTimeMinutes,
  SorocabaHubPoint
} from '../../utils/sorocabaGeolocation';
import { useSorocabaGeolocationCenter } from '../../hooks/useSorocabaGeolocationCenter';
import {
  fetchServerRegistryMirror,
  GUIAPONTO_DATA_SYNC_EVENT,
  queryActiveBusinessesPaginated,
  readLocalBusinessesRegistry,
} from '../../services/firestoreSyncService';
import { BRAZIL_UFS, type DirectoryBusiness } from '../../data/directoryBusinessesData';
import {
  useCategoriesCatalog,
  resolveDynamicCategoryMatch,
  PRINCIPAL_KEYWORD_LABEL
} from '../../services/categoriesStore';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';
import { isPlaceholderBusinessName } from '../../utils/businessUrl';
import { trackSearchImpressions } from '../../services/businessAnalyticsService';

function normalizeShowcaseSearch(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

interface FeaturedBusinessItem {
  id: string | number;
  name: string;
  category: string;
  rating: number;
  reviews: number;
  location: string;
  lat: number;
  lng: number;
  image: string;
  whatsapp: string;
  tags: string[];
  featured: boolean;
  verified?: boolean;
  directoryBusiness?: DirectoryBusiness;
}

interface FeaturedBusinessWithDistance extends FeaturedBusinessItem {
  distanceKm: number;
}

interface FeaturedBusinessesProps {
  onContactWhatsApp: (businessName: string, whatsapp?: string, businessId?: string) => void;
  onOpenDirectory?: (category?: string, search?: string, city?: string, uf?: string) => void;
  onOpenBusinessLanding?: (businessId: string) => void;
  onOpenBusinessObject?: (business: DirectoryBusiness) => void;
  onOpenRegisterModal?: () => void;
}

const FEATURED_SKELETON_COUNT = 6;


const STATE_CAPITAL_COORDINATES: Record<string, { lat: number; lng: number }> = {
  SP: { lat: -23.5505, lng: -46.6333 },
  RJ: { lat: -22.9068, lng: -43.1729 },
  MG: { lat: -19.9167, lng: -43.9345 },
  DF: { lat: -15.7975, lng: -47.8919 },
  PR: { lat: -25.4284, lng: -49.2733 },
  RS: { lat: -30.0346, lng: -51.2177 },
  SC: { lat: -27.5954, lng: -48.5480 },
  BA: { lat: -12.9777, lng: -38.5016 },
  PE: { lat: -8.0476, lng: -34.8770 },
  CE: { lat: -3.7319, lng: -38.5267 },
  GO: { lat: -16.6869, lng: -49.2648 },
  AM: { lat: -3.1190, lng: -60.0217 },
  PA: { lat: -1.4558, lng: -48.4902 },
  ES: { lat: -20.3155, lng: -40.3128 },
  MT: { lat: -15.6010, lng: -56.0974 },
  MS: { lat: -20.4697, lng: -54.6201 },
  RN: { lat: -5.7945, lng: -35.2110 },
  PB: { lat: -7.1153, lng: -34.8610 },
  AL: { lat: -9.6658, lng: -35.7351 },
  SE: { lat: -10.9472, lng: -37.0731 },
  PI: { lat: -5.0920, lng: -42.8038 },
  MA: { lat: -2.5307, lng: -44.3068 },
  RO: { lat: -8.7619, lng: -63.9039 },
  AC: { lat: -9.9753, lng: -67.8249 },
  TO: { lat: -10.1840, lng: -48.3336 },
  AP: { lat: 0.0349, lng: -51.0694 },
  RR: { lat: 2.8235, lng: -60.6758 },
};

function resolveCoordinatesForBusiness(biz: DirectoryBusiness): { lat: number; lng: number } {
  if (typeof biz.lat === 'number' && typeof biz.lng === 'number' && (biz.lat !== 0 || biz.lng !== 0)) {
    return { lat: biz.lat, lng: biz.lng };
  }
  const haystack = `${biz.neighborhood || ''} ${biz.city || ''} ${biz.location || ''}`.toLowerCase();
  const matchedHub = SOROCABA_REGIONAL_HUBS.find(
    (hub) =>
      haystack.includes(hub.name.toLowerCase()) ||
      haystack.includes(hub.neighborhood.toLowerCase()) ||
      haystack.includes(hub.city.toLowerCase())
  );
  if (matchedHub) {
    return { lat: matchedHub.lat, lng: matchedHub.lng };
  }
  const ufMatch = String(biz.state || '').trim().toUpperCase();
  if (ufMatch && STATE_CAPITAL_COORDINATES[ufMatch]) {
    return STATE_CAPITAL_COORDINATES[ufMatch];
  }
  return { lat: -23.5015, lng: -47.4526 };
}

function mapDirectoryBusinessToFeaturedItem(biz: DirectoryBusiness): FeaturedBusinessItem {
  const coords = resolveCoordinatesForBusiness(biz);
  const isFeatured = Boolean(
    biz.featured ||
    (biz as any).featuredInNeighborhood ||
    (biz as any).isFeatured ||
    (biz as any).highlighted
  );
  const displayCategory = biz.subcategory?.trim() || biz.category;
  const cleanLocation =
    biz.location ||
    [
      [biz.city, biz.state].filter(Boolean).join(', '),
      biz.neighborhood
    ]
      .filter(Boolean)
      .join(' - ');
  return {
    id: biz.id,
    name: biz.name,
    category: displayCategory,
    rating: biz.rating || 5.0,
    reviews: biz.reviewsCount || 0,
    location: cleanLocation,
    lat: coords.lat,
    lng: coords.lng,
    image: biz.image,
    whatsapp: biz.whatsapp,
    tags: biz.tags && biz.tags.length > 0 ? biz.tags.slice(0, 3) : ['Atendimento Local', 'WhatsApp Direto'],
    featured: isFeatured,
    verified: Boolean(biz.verified),
    directoryBusiness: biz,
  };
}

function BusinessCardSkeleton({ showLandingButton }: { showLandingButton: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="rounded-3xl bg-white border border-slate-200/85 shadow-sm overflow-hidden flex flex-col justify-between"
    >
      <div>
        {/* Image Header Skeleton (exact h-56 match) */}
        <div className="relative h-56 overflow-hidden gp-skeleton">
          {/* Left-edge badge placeholders */}
          <div className="absolute top-3.5 left-0 flex flex-col items-start gap-2">
            <div className="h-6 w-28 rounded-r-lg gp-skeleton-dark" />
            <div className="h-6 w-36 rounded-r-lg gp-skeleton-dark" />
          </div>

          {/* Bottom Strip: Category + Proximity + Star Rating */}
          <div className="absolute bottom-3.5 left-4 right-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="h-6 w-32 rounded-lg gp-skeleton-dark" />
              <div className="h-6 w-16 rounded-lg gp-skeleton-dark" />
            </div>
            <div className="h-6 w-16 rounded-lg gp-skeleton-dark shrink-0" />
          </div>
        </div>

        {/* Content Area Skeleton */}
        <div className="p-6">
          {/* Title */}
          <div className="h-6 w-4/5 rounded-lg gp-skeleton mb-2.5" />

          {/* Perceived-Value Authority Sub-Strip */}
          <div className="h-5 w-52 rounded-md gp-skeleton mb-3.5" />

          {/* Location + Travel Time Row */}
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="h-4 w-44 rounded-md gp-skeleton" />
            <div className="h-5 w-20 rounded-md gp-skeleton shrink-0" />
          </div>

          {/* Tags */}
          <div className="flex flex-wrap gap-1.5 mb-6">
            <div className="h-6 w-20 rounded-md gp-skeleton" />
            <div className="h-6 w-28 rounded-md gp-skeleton" />
            <div className="h-6 w-24 rounded-md gp-skeleton" />
          </div>
        </div>
      </div>

      {/* Action Footer Skeleton */}
      <div className="p-5 sm:p-6 pt-0 space-y-2">
        {showLandingButton && <div className="h-10 w-full rounded-xl gp-skeleton" />}
        <div className="h-11 w-full rounded-xl gp-skeleton" />
      </div>
    </div>
  );
}

function BusinessCard({
  biz,
  onContactWhatsApp,
  onOpenBusinessLanding,
  onOpenBusinessObject
}: {
  biz: FeaturedBusinessWithDistance;
  index: number;
  onContactWhatsApp: (name: string, whatsapp?: string, businessId?: string) => void;
  onOpenBusinessLanding?: (businessId: string) => void;
  onOpenBusinessObject?: (business: DirectoryBusiness) => void;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: cardRef,
    offset: ["start 0.95", "start 0.65"]
  });

  const opacity = useTransform(scrollYProgress, [0, 1], [0.2, 1]);
  const scale = useTransform(scrollYProgress, [0, 1], [0.88, 1]);
  const y = useTransform(scrollYProgress, [0, 1], [50, 0]);

  const handleOpenLanding = () => {
    if (biz.directoryBusiness && onOpenBusinessObject) {
      onOpenBusinessObject(biz.directoryBusiness);
      return;
    }
    if (onOpenBusinessLanding) {
      const normalizedId = String(biz.id).startsWith('b') ? String(biz.id) : `b${biz.id}`;
      onOpenBusinessLanding(normalizedId);
    }
  };

  const canOpenLanding = Boolean(
    (biz.directoryBusiness && onOpenBusinessObject) || onOpenBusinessLanding
  );

  return (
    <motion.div
      ref={cardRef}
      style={{ opacity, scale, y }}
      className={`gp-business-card group flex flex-col justify-between ${
        biz.featured ? 'gp-business-card--featured' : ''
      }`}
    >
      {/* Top-Right Diagonal CSS Corner Ribbon (Featured PRO vs Verified) */}
      {(biz.featured || biz.verified) && (
        <div className="gp-corner-ribbon-box" aria-hidden="true">
          {biz.featured ? (
            <div className="gp-corner-ribbon gp-corner-ribbon--featured">
              ★ Destaque
            </div>
          ) : (
            <div className="gp-corner-ribbon gp-corner-ribbon--verified">
              ✓ Verificado
            </div>
          )}
        </div>
      )}

      <div>
        {/* Image & CSS Flag Ribbons */}
        <div className="relative h-56 overflow-hidden bg-slate-100 flex items-center justify-center">
          {biz.image?.trim() ? (
            <img
              src={biz.image.trim()}
              alt={biz.name}
              loading="lazy"
              decoding="async"
              width={800}
              height={560}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-900 flex items-center justify-center text-white/30 text-4xl font-black select-none">
              {(biz.name || 'G').charAt(0).toUpperCase()}
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-900/15 to-transparent" />

          {/* Left-Edge CSS 3D Flag Ribbons with V-Notch Tail & Shimmer */}
          <div className="absolute top-3.5 left-0 flex flex-col items-start gap-1.5 z-10">
            {biz.featured && (
              <span className="gp-flag-ribbon gp-flag-ribbon--featured">
                <Sparkles className="w-3 h-3 text-amber-200 shrink-0" />
                <span>Destaque Pro</span>
              </span>
            )}
            {biz.verified && (
              <span className="gp-flag-ribbon gp-flag-ribbon--verified">
                <ShieldCheck className="w-3 h-3 text-emerald-100 shrink-0" />
                <span>Verificado Brasil</span>
              </span>
            )}
          </div>

          {/* Bottom Strip: Category + Proximity + Star Rating */}
          <div className="absolute bottom-3.5 left-4 right-4 flex items-center justify-between gap-2 text-white z-10">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-black/55 backdrop-blur-md truncate">
                {biz.category}
              </span>
              <span className="bg-slate-950/85 backdrop-blur-md text-emerald-300 border border-emerald-500/35 text-[11px] font-black px-2 py-0.5 rounded-lg shadow flex items-center gap-1 shrink-0">
                <Navigation className="w-3 h-3 text-emerald-400" />
                <span>{biz.distanceKm.toFixed(1)} km</span>
              </span>
            </div>

            <div className="flex items-center gap-1 bg-amber-500 text-white px-2.5 py-1 rounded-lg text-xs font-bold shadow shrink-0">
              <Star className="w-3.5 h-3.5 fill-white" />
              <span>{biz.rating.toFixed(1)}</span>
              <span className="opacity-85 text-[10px]">({biz.reviews})</span>
            </div>
          </div>
        </div>

        {/* Content */}
        <div className="p-6">
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <h3
              onClick={handleOpenLanding}
              className="text-xl font-bold text-slate-900 group-hover:text-[#FE3A18] transition-colors cursor-pointer leading-snug"
            >
              {biz.name}
            </h3>
          </div>

          {/* Perceived-Value Authority Sub-Strip */}
          <div className="flex items-center gap-2 mb-3">
            {biz.featured ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#FE3A18] bg-orange-50 border border-[#FE3A18]/20 px-2.5 py-0.5 rounded-md">
                <Sparkles className="w-3 h-3 text-[#FE3A18]" />
                Vitrine Patrocinada · Prioridade no Topo
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-md">
                <ShieldCheck className="w-3 h-3 text-emerald-600" />
                Empresa Auditada pelo Guiaponto
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-4">
            <div className="flex items-center gap-1.5 min-w-0 flex-1">
              <MapPin className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span className="truncate">{biz.location}</span>
            </div>
            <span className="text-[11px] font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md shrink-0 whitespace-nowrap">
              ~{estimateTravelTimeMinutes(biz.distanceKm)} min daqui
            </span>
          </div>

          {/* Tags */}
          <div className="flex flex-wrap gap-1.5 mb-6">
            {biz.tags.map((tag: string, i: number) => (
              <span key={i} className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-slate-100 text-slate-600">
                {tag}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="p-5 sm:p-6 pt-0 space-y-2">
        {canOpenLanding && (
          <button
            type="button"
            onClick={handleOpenLanding}
            className="gp-lift-interactive w-full py-2.5 px-3 sm:px-4 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white font-semibold text-xs flex items-center justify-center gap-2 text-center cursor-pointer"
          >
            <ArrowRight className="w-3.5 h-3.5 shrink-0" />
            <span>Ver Landing Page Completa da Empresa</span>
          </button>
        )}
        <button
          onClick={() =>
            onContactWhatsApp(
              biz.name,
              biz.whatsapp,
              biz.directoryBusiness?.id ||
                (String(biz.id).startsWith('b') ? String(biz.id) : `b${biz.id}`)
            )
          }
          className="gp-lift-interactive w-full py-3 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold text-sm shadow-lg shadow-emerald-500/20 hover:shadow-emerald-500/30 flex items-center justify-center gap-2 group/btn cursor-pointer"
        >
          <MessageSquare className="w-4 h-4 shrink-0" />
          <span>Contato Direto via WhatsApp</span>
        </button>
      </div>
    </motion.div>
  );
}

export function FeaturedBusinesses({
  onContactWhatsApp,
  onOpenDirectory,
  onOpenBusinessLanding,
  onOpenBusinessObject,
  onOpenRegisterModal
}: FeaturedBusinessesProps) {
  const { categories: liveCategoriesCatalog } =
    useCategoriesCatalog();
  const [selectedCategory, setSelectedCategory] = useState('Todos');
  const [selectedKeyword, setSelectedKeyword] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [cityQuery, setCityQuery] = useState('');
  const [selectedUf, setSelectedUf] = useState('TODOS');
  const [sortByProximity, setSortByProximity] = useState<boolean>(true);
  const [firestoreBusinesses, setFirestoreBusinesses] = useState<FeaturedBusinessItem[]>([]);
  const [isLoadingFirestore, setIsLoadingFirestore] = useState<boolean>(true);
  const [syncTick, setSyncTick] = useState<number>(0);

  useEffect(() => {
    const handleSync = () => setSyncTick((t) => t + 1);
    window.addEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSync);
    return () => window.removeEventListener(GUIAPONTO_DATA_SYNC_EVENT, handleSync);
  }, []);

  const {
    userCoords,
    activeHubId,
    isLocating: isLocatingGps,
    statusMessage: gpsFeedback,
    selectHub,
    refreshGpsWithSorocabaLock
  } = useSorocabaGeolocationCenter({
    autoDetectOnMount: true,
    defaultHubId: 'sao-paulo',
    enforceRegionLock: false
  });
  const userOrigin = {
    lat: userCoords.lat,
    lng: userCoords.lng,
    label: userCoords.label,
    isGps: userCoords.isGpsActive
  };

  // Load active businesses from Cloud Firestore whenever the category filter or sync changes
  useEffect(() => {
    let cancelled = false;
    if (firestoreBusinesses.length === 0) {
      setIsLoadingFirestore(true);
    }

    const fetchFeaturedFromFirestore = async () => {
      try {
        const [result, serverMirror] = await Promise.all([
          queryActiveBusinessesPaginated({
            category: selectedCategory,
            sortBy: 'relevance',
            pageSize: 36,
            cursor: null
          }).catch(() => ({ items: [], hasMore: false, nextCursor: null })),
          fetchServerRegistryMirror().catch(() => null),
        ]);
        if (cancelled) return;
        const hiddenUnitIds = new Set<string>();
        for (const b of readLocalBusinessesRegistry()) {
          if (
            b.id &&
            (b.status === 'paused' ||
              b.status === 'suspended' ||
              b.status === 'draft' ||
              b.status === 'pending_review')
          ) {
            hiddenUnitIds.add(b.id);
          }
        }
        if (serverMirror?.businesses) {
          for (const sb of serverMirror.businesses) {
            if (
              sb?.id &&
              (sb.status === 'paused' ||
                sb.status === 'suspended' ||
                sb.status === 'draft' ||
                sb.status === 'pending_review')
            ) {
              hiddenUnitIds.add(sb.id);
            }
          }
        }
        if (serverMirror?.deletedBusinessIds) {
          for (const id of serverMirror.deletedBusinessIds) hiddenUnitIds.add(id);
        }

        const mergedMap = new Map<string, DirectoryBusiness>();
        for (const item of result.items) {
          if (!hiddenUnitIds.has(String(item.id))) {
            mergedMap.set(String(item.id), item);
          }
        }

        if (serverMirror?.businesses) {
          for (const mb of serverMirror.businesses) {
            if (mb && mb.id && !hiddenUnitIds.has(mb.id) && !mergedMap.has(mb.id)) {
              const catMatch =
                !selectedCategory ||
                selectedCategory === 'Todos' ||
                mb.category === selectedCategory;
              if (catMatch && mb.status === 'active' && mb.verified === true) {
                const mbCity = mb.city || 'Brasil';
                const mbNeigh = mb.neighborhood || '';
                mergedMap.set(mb.id, {
                  id: mb.id,
                  name: mb.name,
                  category: mb.category || 'Serviços Profissionais',
                  subcategory: mb.subcategory || '',
                  unitLabel: (mb as any).unitLabel || '',
                  publicPath: (mb as any).publicPath || '',
                  location: `${mbCity}${mbNeigh ? ` - ${mbNeigh}` : ''}`,
                  city: mbCity,
                  state: (mb as any).state || 'SP',
                  neighborhood: mbNeigh,
                  address: mb.address || '',
                  whatsapp: mb.whatsapp || '',
                  phone: mb.phone || '',
                  image: mb.image || '',
                  gallery: Array.isArray(mb.gallery) ? mb.gallery : [],
                  description: mb.description || '',
                  rating: typeof mb.rating === 'number' ? mb.rating : 5.0,
                  reviewsCount: typeof mb.reviewsCount === 'number' ? mb.reviewsCount : 0,
                  distanceKm: 0,
                  priceLevel: '$$',
                  openNow: true,
                  closingTime: '18:00',
                  featured: Boolean(mb.featured),
                  verified: Boolean(mb.verified),
                  tags: ['Atendimento Local', 'WhatsApp Direto'],
                  amenities: ['Atendimento via WhatsApp', 'Atendimento Local'],
                  popularServices: [],
                });
              }
            }
          }
        }

        if (mergedMap.size === 0) {
          for (const lb of readLocalBusinessesRegistry()) {
            if (lb && lb.id && !hiddenUnitIds.has(lb.id) && !mergedMap.has(lb.id)) {
              const catMatch =
                !selectedCategory ||
                selectedCategory === 'Todos' ||
                lb.category === selectedCategory;
              if (catMatch && lb.status === 'active' && lb.verified === true) {
                const lbCity = lb.city || 'Brasil';
                const lbNeigh = lb.neighborhood || '';
                mergedMap.set(lb.id, {
                  id: lb.id,
                  name: lb.name,
                  category: lb.category || 'Serviços Profissionais',
                  subcategory: lb.subcategory || '',
                  unitLabel: lb.unitLabel || '',
                  publicPath: lb.publicPath || '',
                  location: `${lbCity}${lbNeigh ? ` - ${lbNeigh}` : ''}`,
                  city: lbCity,
                  state: (lb as any).state || 'SP',
                  neighborhood: lbNeigh,
                  address: lb.address || '',
                  whatsapp: lb.whatsapp || '',
                  phone: lb.phone || '',
                  image: lb.image || '',
                  gallery: Array.isArray(lb.gallery) ? lb.gallery : [],
                  description: lb.description || '',
                  rating: typeof lb.rating === 'number' ? lb.rating : 5.0,
                  reviewsCount: typeof lb.reviewsCount === 'number' ? lb.reviewsCount : 0,
                  distanceKm: 0,
                  priceLevel: '$$',
                  openNow: true,
                  closingTime: '18:00',
                  featured: Boolean(lb.featured),
                  verified: Boolean(lb.verified),
                  tags: ['Atendimento Local', 'WhatsApp Direto'],
                  amenities: ['Atendimento via WhatsApp', 'Atendimento Local'],
                  popularServices: [],
                });
              }
            }
          }
        }

        setFirestoreBusinesses(
          Array.from(mergedMap.values()).map(mapDirectoryBusinessToFeaturedItem)
        );
      } catch {
        if (!cancelled) {
          setFirestoreBusinesses([]);
        }
      } finally {
        if (!cancelled) {
          setIsLoadingFirestore(false);
        }
      }
    };

    void fetchFeaturedFromFirestore();

    return () => {
      cancelled = true;
    };
  }, [selectedCategory, syncTick]);

  const handleUseBrowserGps = async () => {
    await refreshGpsWithSorocabaLock();
    setSortByProximity(true);
  };

  const handleSelectHub = (hub: SorocabaHubPoint) => {
    selectHub(hub);
    setSortByProximity(true);
  };

  const categories = ['Todos', 'Restaurantes & Gastronomia', 'Casa de Repouso & Cuidado', 'Imobiliárias & Arquitetura', 'Saúde & Estética'];

  const hasActiveSearchFilters = Boolean(
    searchQuery.trim() ||
    cityQuery.trim() ||
    selectedUf !== 'TODOS' ||
    selectedCategory !== 'Todos'
  );

  const citySuggestions = useMemo(() => {
    const cities = new Set<string>([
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
      'Vitória',
    ]);
    for (const item of firestoreBusinesses) {
      const c = item.directoryBusiness?.city?.trim();
      if (c && c.toLowerCase() !== 'brasil') {
        cities.add(c);
      }
    }
    return Array.from(cities).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }, [firestoreBusinesses]);

  const filteredBusinesses = useMemo<FeaturedBusinessWithDistance[]>(() => {
    const merged: FeaturedBusinessItem[] = [];
    const seenIds = new Set<string>();
    const seenUnitKeys = new Set<string>();
    const seenImageKeys = new Set<string>();
    const seenDescKeys = new Set<string>();

    const sortedItems = [...firestoreBusinesses].sort((a, b) => {
      const aP = isPlaceholderBusinessName(a.name) ? 1 : 0;
      const bP = isPlaceholderBusinessName(b.name) ? 1 : 0;
      return aP - bP;
    });

    // Show only real active businesses fetched from Cloud Firestore (deduplicated per unit, keeping multi-unit entries)
    sortedItems.forEach((item) => {
      const idKey = String(item.id);
      const nameKey = normalizeShowcaseSearch(item.name);
      const publicPathKey = normalizeShowcaseSearch(item.directoryBusiness?.publicPath || '');
      const cityKey = normalizeShowcaseSearch(item.directoryBusiness?.city || '');
      const unitQualifier = normalizeShowcaseSearch(
        item.directoryBusiness?.unitLabel ||
          item.directoryBusiness?.address ||
          item.directoryBusiness?.neighborhood ||
          idKey
      );
      const unitKey = publicPathKey
        ? `path::${publicPathKey}`
        : nameKey
        ? `unit::${nameKey}::${cityKey}::${unitQualifier}`
        : '';
      const imgKey =
        item.image &&
        !item.image.includes('photo-1517248135467-4c7edcad34c4') &&
        !item.image.includes('photo-1556742049-0cfed4f6a45d')
          ? item.image.trim()
          : '';
      const descNorm = normalizeShowcaseSearch(item.directoryBusiness?.description || '');
      const descKey = descNorm.length >= 30 ? descNorm.slice(0, 70) : '';

      if (seenIds.has(idKey)) return;
      if (unitKey && seenUnitKeys.has(unitKey)) return;
      if (
        isPlaceholderBusinessName(item.name) &&
        ((imgKey && seenImageKeys.has(imgKey)) || (descKey && seenDescKeys.has(descKey)))
      ) {
        return;
      }

      seenIds.add(idKey);
      if (unitKey) seenUnitKeys.add(unitKey);
      if (imgKey) seenImageKeys.add(imgKey);
      if (descKey) seenDescKeys.add(descKey);
      merged.push(item);
    });

    const normQuery = normalizeShowcaseSearch(searchQuery);
    const normKeyword = normalizeShowcaseSearch(selectedKeyword);
    const targetUf = selectedUf.toUpperCase();
    const rawUserHubCity = userCoords.label.split(' - ')[0].split(',')[0].trim();
    const activeNavCity = cityQuery.trim() || rawUserHubCity;

    const matched = merged.filter((item) => {
      const biz = item.directoryBusiness;

      // REQUIREMENT: Homepage featured showcase ONLY shows VERIFIED + EXPLICITLY FEATURED companies
      const isVerifiedBiz = Boolean(biz?.verified === true || item.verified === true);
      if (!isVerifiedBiz) return false;

      const isFeaturedBiz = Boolean(
        item.featured ||
        biz?.featured ||
        (biz as any)?.featuredInNeighborhood ||
        (biz as any)?.isFeatured ||
        (biz as any)?.highlighted
      );
      if (!isFeaturedBiz) return false;

      if (normKeyword) {
        const kwHaystack = normalizeShowcaseSearch(
          [biz?.subcategory, biz?.category, item.category, item.name, ...(item.tags || [])]
            .filter(Boolean)
            .join(' ')
        );
        if (!kwHaystack.includes(normKeyword)) return false;
      }

      if (selectedCategory !== 'Todos' && biz) {
        const matchesCat = resolveDynamicCategoryMatch(
          biz,
          selectedCategory,
          'Todas',
          liveCategoriesCatalog
        );
        if (!matchesCat) return false;
      }

      if (normQuery) {
        const haystack = normalizeShowcaseSearch(
          [
            item.name,
            item.category,
            biz?.subcategory,
            biz?.description,
            item.location,
            biz?.city,
            biz?.neighborhood,
            biz?.state,
            ...(item.tags || []),
          ]
            .filter(Boolean)
            .join(' ')
        );
        if (!haystack.includes(normQuery)) return false;
      }

      // Region navigation filtering: only show featured companies in the region user is navigating
      if (activeNavCity && activeNavCity.toLowerCase() !== 'brasil') {
        const cityHaystack = normalizeShowcaseSearch(
          [biz?.city, biz?.neighborhood, item.location, biz?.address]
            .filter(Boolean)
            .join(' ')
        );
        const normNavCity = normalizeShowcaseSearch(activeNavCity);
        if (!cityHaystack.includes(normNavCity)) {
          return false;
        }
      }

      if (targetUf && targetUf !== 'TODOS') {
        const bizState = (biz?.state || '').toUpperCase();
        const locUpper = `${item.location || ''} ${biz?.address || ''}`.toUpperCase();
        const matchesUf =
          bizState === targetUf ||
          locUpper.includes(`- ${targetUf}`) ||
          locUpper.includes(`, ${targetUf}`) ||
          locUpper.includes(`/${targetUf}`);
        if (!matchesUf) return false;
      }

      return true;
    });

    const withDistance = matched.slice(0, hasActiveSearchFilters ? 12 : FEATURED_SKELETON_COUNT).map((b) => ({
      ...b,
      distanceKm: Math.max(0.2, calculateHaversineDistanceKm(userOrigin.lat, userOrigin.lng, b.lat, b.lng))
    }));

    if (sortByProximity) {
      return [...withDistance].sort((a, b) => a.distanceKm - b.distanceKm);
    }
    return withDistance;
  }, [
    firestoreBusinesses,
    userOrigin.lat,
    userOrigin.lng,
    userCoords.label,
    sortByProximity,
    searchQuery,
    cityQuery,
    selectedUf,
    selectedCategory,
    selectedKeyword,
    liveCategoriesCatalog,
    hasActiveSearchFilters,
  ]);

  useEffect(() => {
    if (isLoadingFirestore || filteredBusinesses.length === 0) return;
    const contextKey = `vitrine:${selectedCategory}:${selectedKeyword}:${cityQuery}:${selectedUf}`;
    trackSearchImpressions(
      filteredBusinesses.map((b) => String(b.id)),
      contextKey
    );
  }, [
    isLoadingFirestore,
    filteredBusinesses,
    selectedCategory,
    selectedKeyword,
    cityQuery,
    selectedUf,
  ]);

  const handleClearShowcaseFilters = () => {
    setSearchQuery('');
    setSelectedKeyword('');
    setCityQuery('');
    setSelectedUf('TODOS');
    setSelectedCategory('Todos');
  };

  const handleShowcaseSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (onOpenDirectory && filteredBusinesses.length === 0 && hasActiveSearchFilters) {
      onOpenDirectory(
        selectedCategory !== 'Todos' ? selectedCategory : 'Todos',
        searchQuery.trim(),
        cityQuery.trim(),
        selectedUf
      );
    }
  };

  return (
    <section id="destaques" className="py-24 bg-slate-50 relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 gap-6">
          <div>
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FE3A18]/10 text-[#FE3A18] text-xs font-semibold mb-3">
              <Sparkles className="w-4 h-4 text-[#FE3A18]" />
              <span>Vitrine Nacional • Todo o Brasil</span>
            </div>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-slate-900">
              Sugestões de Negócios em Todo o Brasil
            </h2>
            <p className="text-slate-600 mt-2 text-base">
              Ative sua localização automática para ordenar as sugestões pela distância real até você ou busque por qualquer cidade e estado do país.
            </p>
          </div>

          {/* Category Filter Tabs */}
          <div className="flex flex-wrap gap-2">
            {categories.map((cat) => (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`gp-lift-interactive px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-[#FE3A18] text-white shadow-md shadow-[#FE3A18]/20'
                    : 'bg-white text-slate-600 hover:bg-slate-100 border border-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Structured Search Bar for Vitrine Nacional (Nome, Tipo de Negócio, Cidade, Estado) */}
        <form
          onSubmit={handleShowcaseSearchSubmit}
          role="search"
          aria-label="Pesquisar na vitrine de negócios"
          className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/90 shadow-xs mb-6 space-y-3"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-2 lg:col-span-4 min-w-0">
              <label
                htmlFor="vitrine-search-name"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Nome do negócio ou serviço
              </label>
              <div className="relative flex items-center">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 pointer-events-none" />
                <input
                  id="vitrine-search-name"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Ex.: restaurante, clínica, eletricista ou nome..."
                  className="w-full pl-10 pr-8 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none transition-colors"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Limpar busca por nome"
                    className="absolute right-2.5 text-slate-400 hover:text-slate-700 cursor-pointer p-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-3 min-w-0">
              <KeywordAutocompleteInput
                id="vitrine-search-keyword"
                label={PRINCIPAL_KEYWORD_LABEL}
                value={selectedKeyword}
                showCategoryBadge={false}
                placeholder="Ex.: Pizzaria, Academia, Escola..."
                onChange={(kw, parentCat) => {
                  setSelectedKeyword(kw);
                  if (!kw.trim()) {
                    setSelectedCategory('Todos');
                  } else if (parentCat) {
                    setSelectedCategory(parentCat);
                  }
                }}
              />
            </div>

            <div className="lg:col-span-2 min-w-0">
              <label
                htmlFor="vitrine-search-city"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Cidade
              </label>
              <div className="relative flex items-center">
                <MapPin className="w-4 h-4 text-[#FE3A18] absolute left-3 pointer-events-none" />
                <input
                  id="vitrine-search-city"
                  type="text"
                  list="vitrine-city-suggestions"
                  value={cityQuery}
                  onChange={(e) => setCityQuery(e.target.value)}
                  placeholder="Ex.: São Paulo..."
                  className="w-full pl-9 pr-7 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none transition-colors"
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
              <datalist id="vitrine-city-suggestions">
                {citySuggestions.map((city) => (
                  <option key={city} value={city} />
                ))}
              </datalist>
            </div>

            <div className="lg:col-span-2 min-w-0">
              <label
                htmlFor="vitrine-search-uf"
                className="block text-xs font-semibold text-slate-600 mb-1.5"
              >
                Estado (UF)
              </label>
              <select
                id="vitrine-search-uf"
                value={selectedUf}
                onChange={(e) => setSelectedUf(e.target.value)}
                className="w-full px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm text-slate-900 font-medium focus:bg-white focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 focus:outline-none cursor-pointer transition-colors"
              >
                <option value="TODOS">Todos (BR)</option>
                {BRAZIL_UFS.map((st) => (
                  <option key={st.uf} value={st.uf}>
                    {st.uf} — {st.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-1">
              <button
                type="button"
                onClick={() => {
                  if (onOpenDirectory) {
                    onOpenDirectory(
                      selectedCategory !== 'Todos' ? selectedCategory : 'Todos',
                      searchQuery.trim(),
                      cityQuery.trim(),
                      selectedUf
                    );
                  }
                }}
                className="w-full px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white font-bold text-sm transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
                title="Pesquisar na vitrine completa"
              >
                <Search className="w-4 h-4 shrink-0" />
                <span className="lg:hidden xl:inline">Buscar</span>
              </button>
            </div>
          </div>

          {hasActiveSearchFilters && (
            <div className="pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span className="tabular-nums">
                <strong className="text-slate-900">{filteredBusinesses.length}</strong>{' '}
                {filteredBusinesses.length === 1 ? 'negócio encontrado na vitrine' : 'negócios encontrados na vitrine'}
                {cityQuery.trim() ? ` · Cidade: ${cityQuery.trim()}` : ''}
                {selectedUf !== 'TODOS' ? ` · Estado: ${selectedUf}` : ''}
              </span>
              <div className="flex items-center gap-3">
                {onOpenDirectory && (
                  <button
                    type="button"
                    onClick={() =>
                      onOpenDirectory(
                        selectedCategory !== 'Todos' ? selectedCategory : 'Todos',
                        searchQuery.trim(),
                        cityQuery.trim(),
                        selectedUf
                      )
                    }
                    className="font-semibold text-slate-800 hover:text-[#FE3A18] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Ver todos os resultados →
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleClearShowcaseFilters}
                  className="inline-flex items-center gap-1 font-semibold text-[#FE3A18] hover:text-[#d92f11] cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Limpar filtros
                </button>
              </div>
            </div>
          )}
        </form>

        {/* Automatic Geolocation Selector Bar for Featured Suggestions */}
        <div className="bg-white rounded-3xl p-4 sm:p-5 border border-slate-200/80 shadow-sm mb-10 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
                <Compass className="w-5 h-5" />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Centralizar Sugestões por Proximidade:
                  </span>
                  <span className="text-xs font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                    {userOrigin.label}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  {gpsFeedback || 'Use o GPS do navegador ou selecione um polo comercial no Brasil para recalcular as distâncias.'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleUseBrowserGps}
                disabled={isLocatingGps}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-xs shadow-sm transition-all flex items-center gap-2 cursor-pointer"
              >
                {isLocatingGps ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <LocateFixed className="w-4 h-4" />
                )}
                <span>{userOrigin.isGps ? 'GPS Brasil Ativo' : 'Localização Automática (GPS)'}</span>
              </button>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-100 flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
            <span className="text-[11px] font-bold text-slate-400 shrink-0">Capitais / Polos:</span>
            {SOROCABA_REGIONAL_HUBS.slice(0, 8).map((hub) => (
              <button
                key={hub.id}
                type="button"
                onClick={() => handleSelectHub(hub)}
                className={`px-3 py-1 rounded-xl text-[11px] font-bold transition-all shrink-0 cursor-pointer ${
                  activeHubId === hub.id
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                {hub.label}
              </button>
            ))}
          </div>
        </div>

        {/* Business Cards Grid (Skeleton Loading while fetching from Firestore) */}
        {isLoadingFirestore ? (
          <div
            role="status"
            aria-live="polite"
            aria-busy="true"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8"
          >
            <span className="sr-only">Carregando empresas em destaque...</span>
            {Array.from({ length: FEATURED_SKELETON_COUNT }).map((_, index) => (
              <BusinessCardSkeleton
                key={`featured-skeleton-${index}`}
                showLandingButton={Boolean(onOpenBusinessLanding || onOpenBusinessObject)}
              />
            ))}
          </div>
        ) : filteredBusinesses.length === 0 ? (
          <div className="rounded-3xl bg-white border border-slate-200/90 shadow-sm p-8 sm:p-12 text-center max-w-3xl mx-auto space-y-5">
            <div className="w-14 h-14 rounded-2xl bg-[#FE3A18]/10 text-[#FE3A18] flex items-center justify-center mx-auto">
              <Building2 className="w-7 h-7" />
            </div>
            <div className="space-y-2">
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                {hasActiveSearchFilters
                  ? 'Nenhum negócio encontrado com esses filtros na vitrine'
                  : 'Seja uma das primeiras empresas em destaque'}
              </h3>
              <p className="text-sm text-slate-600 max-w-xl mx-auto leading-relaxed">
                {hasActiveSearchFilters
                  ? 'Tente ajustar o nome, cidade, estado ou tipo de negócio, ou abra a busca completa para explorar todas as empresas cadastradas.'
                  : 'A vitrine oficial do Guiaponto exibe apenas empresas reais cadastradas e verificadas. Cadastre seu negócio agora gratuitamente para aparecer nas buscas locais com botão direto para o seu WhatsApp.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              {hasActiveSearchFilters && onOpenDirectory && (
                <button
                  type="button"
                  onClick={() =>
                    onOpenDirectory(
                      selectedCategory !== 'Todos' ? selectedCategory : 'Todos',
                      searchQuery.trim(),
                      cityQuery.trim(),
                      selectedUf
                    )
                  }
                  className="px-5 py-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-sm transition-colors inline-flex items-center gap-2 cursor-pointer"
                >
                  <Search className="w-4 h-4" />
                  <span>Buscar na Vitrine Completa</span>
                </button>
              )}
              {hasActiveSearchFilters && (
                <button
                  type="button"
                  onClick={handleClearShowcaseFilters}
                  className="px-5 py-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-sm transition-colors cursor-pointer"
                >
                  Limpar Filtros
                </button>
              )}
              {onOpenRegisterModal && (
                <button
                  type="button"
                  onClick={onOpenRegisterModal}
                  className="px-6 py-3.5 rounded-xl bg-[#FE3A18] hover:bg-[#e53212] text-white font-extrabold text-sm shadow-lg shadow-[#FE3A18]/25 transition-all inline-flex items-center gap-2 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Cadastrar meu negócio</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
            {filteredBusinesses.map((biz, index) => (
              <BusinessCard
                key={biz.id}
                biz={biz}
                index={index}
                onContactWhatsApp={onContactWhatsApp}
                onOpenBusinessLanding={onOpenBusinessLanding}
                onOpenBusinessObject={onOpenBusinessObject}
              />
            ))}
          </div>
        )}

        {/* View All Businesses in Directory Button */}
        {onOpenDirectory && (
          <div className="mt-14 text-center">
            <button
              onClick={() =>
                onOpenDirectory(
                  selectedCategory !== 'Todos' ? selectedCategory : undefined,
                  searchQuery.trim() || undefined,
                  cityQuery.trim() || undefined,
                  selectedUf !== 'TODOS' ? selectedUf : undefined
                )
              }
              className="w-full sm:w-auto px-5 sm:px-8 py-3.5 sm:py-4 rounded-2xl bg-white hover:bg-slate-900 text-slate-900 hover:text-white border-2 border-slate-900 font-extrabold text-sm shadow-md hover:shadow-xl transition-all inline-flex flex-wrap items-center justify-center gap-2 sm:gap-3 group cursor-pointer text-center"
            >
              <Building2 className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span>Buscar Todos os Negócios</span>
              <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
            </button>
          </div>
        )}

      </div>
    </section>
  );
}
