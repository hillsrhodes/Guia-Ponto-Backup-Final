/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useRef, useCallback, lazy, Suspense, type ComponentType } from 'react';
import { ScrollProgress } from './components/motion/ScrollProgress';
import { ParallaxBackground } from './components/motion/ParallaxBackground';
import { Navbar } from './components/sections/Navbar';
import { useFirebase } from './contexts/FirebaseContext';
import { PanelAuthGate } from './components/auth/PanelAuthGate';
import {
  findPublicBusinessByRoute,
  getBusinessByIdFromFirestore,
  getUserAdsFromFirestore,
  getUserBusinessesFromFirestore,
  promoteLocalMerchantDraftsToFirestore,
  readLocalBusinessesRegistry,
  saveAdToFirestore,
  saveBusinessToFirestore
} from './services/firestoreSyncService';
import {
  buildFriendlyBusinessPath,
  parsePublicBusinessRoute
} from './utils/businessUrl';
import {
  DEFAULT_WHATSAPP_GREETING,
  buildWhatsAppUrl,
  getSavedWhatsAppGreeting,
  interpolateWhatsAppTemplate,
  pickPreferredWhatsApp,
} from './utils/whatsapp';
import { HeroSearch } from './components/sections/HeroSearch';
import { HomeQuickAdDashboard } from './components/sections/HomeQuickAdDashboard';
import { StatsBanner } from './components/sections/StatsBanner';
import { AIAdTechShowcase } from './components/sections/AIAdTechShowcase';
import { CategoryBentoGrid } from './components/sections/CategoryBentoGrid';
import { HowItWorksTimeline } from './components/sections/HowItWorksTimeline';
import { FeaturedBusinesses } from './components/sections/FeaturedBusinesses';
import { MobileAdMockupSection } from './components/sections/MobileAdMockupSection';
import { PricingSection } from './components/sections/PricingSection';
import { TestimonialsGoogleSection } from './components/sections/TestimonialsGoogleSection';
import { BusinessInsightsSection } from './components/sections/BusinessInsightsSection';
import { FAQSection } from './components/sections/FAQSection';
import { CTAFinal } from './components/sections/CTAFinal';
import { Footer } from './components/sections/Footer';
import { FloatingWhatsAppButton } from './components/ui/FloatingWhatsAppButton';
import { SimulatedEmailNotificationToast } from './components/ui/SimulatedEmailNotificationToast';
import { notifyOwnerOnWhatsAppButtonClick } from './services/notificationService';
import { trackWhatsAppClick } from './services/businessAnalyticsService';
import {
  DIRECTORY_MOCK_DATA,
  DirectoryBusiness
} from './data/directoryBusinessesData';
import {
  applyHomeHeadSeo,
  applyDirectoryHeadSeo,
  applyBusinessLandingHeadSeo
} from './services/siteSeoManager';
import {
  CookieConsentBanner,
  LegalCenterModal,
  LegalTabType
} from './components/legal/LegalComplianceHub';
import type { BlogCategoryFilter } from './components/blog/BlogPage';
import type {
  RegisteredBusinessProfile,
  FirstAdDraftPayload
} from './components/ui/RegisterBusinessModal';

// Resilient lazy loader: retries transient network/Vite hiccups and performs
// a single guarded reload if a stale chunk hash is requested after an update.
const CHUNK_RELOAD_GUARD_KEY = 'guiaponto_chunk_reload_ts';

function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /Failed to fetch dynamically imported module|Importing a module script failed|Loading chunk|ChunkLoadError|Outdated Optimize Dep|error loading dynamically imported module/i.test(
    msg
  );
}

function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(async () => {
    let lastError: unknown;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        return await factory();
      } catch (err) {
        lastError = err;
        if (attempt === 0) {
          await new Promise((resolve) => setTimeout(resolve, 350));
        }
      }
    }

    if (typeof window !== 'undefined' && isChunkLoadError(lastError)) {
      try {
        const lastReloadRaw = window.sessionStorage.getItem(CHUNK_RELOAD_GUARD_KEY);
        const lastReloadTs = lastReloadRaw ? Number(lastReloadRaw) : 0;
        const now = Date.now();
        if (!lastReloadTs || now - lastReloadTs > 15_000) {
          window.sessionStorage.setItem(CHUNK_RELOAD_GUARD_KEY, String(now));
          window.location.reload();
          return new Promise<{ default: T }>(() => {});
        }
      } catch {
        // Ignore sessionStorage restrictions and fall through to ErrorBoundary
      }
    }

    throw lastError;
  });
}

// Code-split secondary SPAs, pages, and interactive modals
const BusinessDirectoryPage = lazyWithRetry(() =>
  import('./components/directory/BusinessDirectoryPage').then((m) => ({
    default: m.BusinessDirectoryPage
  }))
);
const BusinessLandingPage = lazyWithRetry(() =>
  import('./components/directory/BusinessLandingPage').then((m) => ({
    default: m.BusinessLandingPage
  }))
);
const BlogPage = lazyWithRetry(() =>
  import('./components/blog/BlogPage').then((m) => ({
    default: m.BlogPage
  }))
);
const AlexandreDashboardSPA = lazyWithRetry(() =>
  import('./components/dashboard/AlexandreDashboardSPA').then((m) => ({
    default: m.AlexandreDashboardSPA
  }))
);
const MasterAdminPanelSPA = lazyWithRetry(() =>
  import('./components/dashboard/MasterAdminPanelSPA').then((m) => ({
    default: m.MasterAdminPanelSPA
  }))
);
const RegisterBusinessModal = lazyWithRetry(() =>
  import('./components/ui/RegisterBusinessModal').then((m) => ({
    default: m.RegisterBusinessModal
  }))
);
const LoginModal = lazyWithRetry(() =>
  import('./components/ui/LoginModal').then((m) => ({
    default: m.LoginModal
  }))
);
const WhatsAppModal = lazyWithRetry(() =>
  import('./components/ui/WhatsAppModal').then((m) => ({
    default: m.WhatsAppModal
  }))
);
const MercadoPagoCheckoutModal = lazyWithRetry(() =>
  import('./components/ui/MercadoPagoCheckoutModal').then((m) => ({
    default: m.MercadoPagoCheckoutModal
  }))
);
const CacildaAICreatorModal = lazyWithRetry(() =>
  import('./components/dashboard/CacildaAICreatorModal').then((m) => ({
    default: m.CacildaAICreatorModal
  }))
);
const UserDashboard = lazyWithRetry(() =>
  import('./components/dashboard/UserDashboard').then((m) => ({
    default: m.UserDashboard
  }))
);
const ContributorProfileModal = lazyWithRetry(() =>
  import('./components/contributor/ContributorProfileModal').then((m) => ({
    default: m.ContributorProfileModal
  }))
);

function ViewLoadingFallback() {
  return (
    <div
      className="min-h-screen bg-white flex flex-col items-center justify-center gap-3 text-slate-600"
      role="status"
      aria-live="polite"
    >
      <div className="w-9 h-9 rounded-full border-3 border-slate-200 border-t-[#FE3A18] animate-spin" />
      <span className="text-xs font-bold tracking-wide text-slate-500">
        Carregando Guiaponto...
      </span>
    </div>
  );
}

export default function App() {
  const [registerModalOpen, setRegisterModalOpen] = useState(false);
  const [registerPrefill, setRegisterPrefill] = useState<{
    businessName?: string;
    whatsapp?: string;
  } | null>(null);
  const [newlyRegisteredProfile, setNewlyRegisteredProfile] =
    useState<RegisteredBusinessProfile | null>(null);
  const [newlyPublishedFirstAd, setNewlyPublishedFirstAd] =
    useState<FirstAdDraftPayload | null>(null);
  const [cacildaModalOpen, setCacildaModalOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [executiveDashboardOpen, setExecutiveDashboardOpen] = useState(false);
  const [dashboardIntentTab, setDashboardIntentTab] = useState<'overview' | 'ads' | null>(null);
  const [dashboardAutoEditFirstAd, setDashboardAutoEditFirstAd] = useState(false);
  const [masterAdminOpen, setMasterAdminOpen] = useState(false);
  const [ownerHasExistingBusiness, setOwnerHasExistingBusiness] = useState(false);
  const [ownerHasExistingAd, setOwnerHasExistingAd] = useState(false);
  const [resolvingPublicRoute, setResolvingPublicRoute] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (parsePublicBusinessRoute(window.location.pathname)) return true;
    const searchParams = new URLSearchParams(window.location.search);
    return Boolean(searchParams.get('empresa'));
  });
  const [publishedAd, setPublishedAd] = useState<any>(null);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [activeWhatsAppContact, setActiveWhatsAppContact] = useState<{
    businessName: string;
    whatsapp?: string;
    businessId?: string;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'business' | 'consumer'>('business');
  const [legalModalTab, setLegalModalTab] = useState<LegalTabType | null>(null);
  const { user, isAuthenticated, canAccessAdminPanel, authReady } = useFirebase();
  const syncedPendingBusinessRef = useRef<string | null>(null);
  const initialRouteAuthRetriedRef = useRef<boolean>(false);
  const [mercadoPagoModalOpen, setMercadoPagoModalOpen] = useState<boolean>(false);
  const [mercadoPagoPlanId, setMercadoPagoPlanId] = useState<'premium' | 'enterprise'>('premium');
  const [contributorProfileOpen, setContributorProfileOpen] = useState<boolean>(false);

  const readScopedPaidPlan = (uid?: string | null): boolean => {
    if (!uid) return false;
    try {
      const raw = localStorage.getItem('guiaponto_active_subscription');
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      if (parsed?.ownerUid && parsed.ownerUid !== uid) {
        return false;
      }
      const status = String(parsed?.status || '').toLowerCase();
      if (status !== 'approved') {
        return false;
      }
      return parsed?.planId === 'premium' || parsed?.planId === 'pro' || parsed?.planId === 'enterprise';
    } catch {
      return false;
    }
  };

  const [hasPaidPlan, setHasPaidPlan] = useState<boolean>(() => readScopedPaidPlan(user?.uid || null));

  useEffect(() => {
    setHasPaidPlan(readScopedPaidPlan(user?.uid || null));
    const syncPaidPlan = (event?: Event) => {
      try {
        const uid = user?.uid || null;
        if (!uid) {
          setHasPaidPlan(false);
          return;
        }
        const customDetail = (event as CustomEvent | undefined)?.detail;
        const raw = customDetail ? null : localStorage.getItem('guiaponto_active_subscription');
        const parsed = customDetail || (raw ? JSON.parse(raw) : null);
        if (!parsed) {
          setHasPaidPlan(false);
          return;
        }
        if (parsed?.ownerUid && parsed.ownerUid !== uid) {
          return;
        }
        const status = String(parsed?.status || '').toLowerCase();
        if (status !== 'approved') {
          setHasPaidPlan(false);
          return;
        }
        setHasPaidPlan(
          parsed?.planId === 'premium' || parsed?.planId === 'pro' || parsed?.planId === 'enterprise'
        );
      } catch {
        setHasPaidPlan(false);
      }
    };
    const handleAuthChanged = () => {
      setHasPaidPlan(false);
    };
    window.addEventListener('guiaponto-mercadopago-subscription-updated', syncPaidPlan);
    window.addEventListener('guiaponto:auth-changed', handleAuthChanged);
    return () => {
      window.removeEventListener('guiaponto-mercadopago-subscription-updated', syncPaidPlan);
      window.removeEventListener('guiaponto:auth-changed', handleAuthChanged);
    };
  }, [user?.uid]);

  // If user registered a business draft BEFORE signing in, persist it once authenticated (never double-save!)
  useEffect(() => {
    if (!isAuthenticated) {
      syncedPendingBusinessRef.current = null;
      return;
    }
    if (!newlyRegisteredProfile) return;
    const syncKey = `${newlyRegisteredProfile.businessName}:${newlyRegisteredProfile.createdAt}`;
    if (syncedPendingBusinessRef.current === syncKey) return;
    syncedPendingBusinessRef.current = syncKey;

    const normBizName = newlyRegisteredProfile.businessName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

    // RegisterBusinessModal already saves directly to Firestore when the user is signed in;
    // only run this fallback sync if the business was saved locally while signed out (ownerId === 'local-merchant').
    const alreadySyncedForUser = readLocalBusinessesRegistry().some(
      (b) =>
        b.ownerId !== 'local-merchant' &&
        b.name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .toLowerCase()
          .trim() === normBizName
    );
    if (alreadySyncedForUser) return;

    const cityParts = newlyRegisteredProfile.cityRegion.split('-');
    const neighborhood =
      newlyRegisteredProfile.neighborhood?.trim() ||
      cityParts[0]?.trim() ||
      newlyRegisteredProfile.cityRegion;
    void (async () => {
      try {
        await saveBusinessToFirestore({
          id: newlyRegisteredProfile.businessId,
          name: newlyRegisteredProfile.businessName,
          unitLabel: newlyRegisteredProfile.unitLabel,
          publicPath: newlyRegisteredProfile.publicPath,
          status:
            newlyRegisteredProfile.status === 'draft' ? 'draft' : 'pending_review',
          category: newlyRegisteredProfile.category,
          subcategory: newlyRegisteredProfile.subcategory,
          description: newlyRegisteredProfile.description,
          city: newlyRegisteredProfile.cityRegion,
          uf: newlyRegisteredProfile.uf,
          cep: newlyRegisteredProfile.cep,
          neighborhood,
          address: newlyRegisteredProfile.address || newlyRegisteredProfile.cityRegion,
          whatsapp: newlyRegisteredProfile.whatsapp,
          website: newlyRegisteredProfile.website,
          openingHours: newlyRegisteredProfile.openingHours,
          document: newlyRegisteredProfile.document,
          email: newlyRegisteredProfile.email,
          alertEmail: newlyRegisteredProfile.email?.toLowerCase(),
          image: newlyRegisteredProfile.image,
          allowUpdateExistingUnit: true,
        });
      } catch (err) {
        console.warn('Pending business Firestore sync skipped:', err);
      }
    })();
  }, [isAuthenticated, newlyRegisteredProfile]);

  // Track whether the authenticated merchant already has a registered business or ad (Items 12 & 13)
  useEffect(() => {
    let cancelled = false;
    if (!isAuthenticated) {
      setOwnerHasExistingBusiness(false);
      setOwnerHasExistingAd(false);
      return;
    }

    const checkOwnerEntities = async () => {
      try {
        await promoteLocalMerchantDraftsToFirestore().catch(() => {});
        if (cancelled) return;
        const [bizList, adList] = await Promise.all([
          getUserBusinessesFromFirestore(true).catch(() => []),
          getUserAdsFromFirestore(true).catch(() => []),
        ]);
        if (cancelled) return;
        let hasLocalBiz = Boolean(newlyRegisteredProfile);
        let hasLocalAd = Boolean(newlyPublishedFirstAd);
        try {
          if (!hasLocalBiz && localStorage.getItem('guiaponto_registered_business')) {
            hasLocalBiz = bizList.length > 0;
          }
          const rawFirstAd = localStorage.getItem('guiaponto_first_ad');
          if (!hasLocalAd && rawFirstAd) {
            const parsedFirst = JSON.parse(rawFirstAd) as { ownerUid?: string };
            if (!parsedFirst?.ownerUid || parsedFirst.ownerUid === 'local-merchant') {
              hasLocalAd = true;
            }
          }
        } catch {
          // ignore storage errors
        }
        setOwnerHasExistingBusiness(bizList.length > 0 || adList.length > 0 || hasLocalBiz);
        setOwnerHasExistingAd(adList.length > 0 || hasLocalAd);
        const hasPaidBiz = bizList.some((b) => {
          const p = String((b as any).plan || '').toLowerCase();
          return p === 'premium' || p === 'pro' || p === 'enterprise';
        });
        if (hasPaidBiz) {
          setHasPaidPlan(true);
        }
      } catch {
        // non-fatal
      }
    };

    void checkOwnerEntities();
    window.addEventListener('guiaponto:data-synced', checkOwnerEntities);
    return () => {
      cancelled = true;
      window.removeEventListener('guiaponto:data-synced', checkOwnerEntities);
    };
  }, [isAuthenticated, newlyRegisteredProfile, newlyPublishedFirstAd]);

  // "Cadastrar meu negócio" — free accounts edit their existing ficha in Meu Negócio; paid plans can register new units
  const openRegisterModal = (prefill?: { businessName?: string; whatsapp?: string }) => {
    if (isAuthenticated && (ownerHasExistingBusiness || ownerHasExistingAd) && !hasPaidPlan && !prefill?.businessName) {
      setDashboardIntentTab('ads');
      setDashboardAutoEditFirstAd(true);
      setExecutiveDashboardOpen(true);
      return;
    }
    setRegisterPrefill(prefill || null);
    setRegisterModalOpen(true);
  };

  // Unified business CTA handler (1 unit = 1 ficha = 1 exclusive URL)
  const handleOpenCreateOrEditAd = (prefill?: { businessName?: string; whatsapp?: string }) => {
    if (isAuthenticated && (ownerHasExistingBusiness || ownerHasExistingAd)) {
      if (!hasPaidPlan) {
        setDashboardIntentTab('ads');
        setDashboardAutoEditFirstAd(true);
        setExecutiveDashboardOpen(true);
        return;
      }
      if (!prefill?.businessName) {
        setDashboardIntentTab('ads');
        setDashboardAutoEditFirstAd(false);
        setExecutiveDashboardOpen(true);
        return;
      }
    }
    setRegisterPrefill(prefill || null);
    setRegisterModalOpen(true);
  };

  // Directory, Blog & Individual Business Landing Page View States
  const [currentView, setCurrentView] = useState<'home' | 'directory' | 'business-landing' | 'blog'>('home');
  const [blogInitialCategory, setBlogInitialCategory] = useState<BlogCategoryFilter>('Todos');
  const [selectedLandingBusiness, setSelectedLandingBusiness] = useState<DirectoryBusiness | null>(null);
  const [directoryInitialCategory, setDirectoryInitialCategory] = useState<string>('Todos');
  const [directoryInitialSubcategory, setDirectoryInitialSubcategory] = useState<string>('Todas');
  const [directoryInitialSearch, setDirectoryInitialSearch] = useState<string>('');
  const [directoryInitialCity, setDirectoryInitialCity] = useState<string>('');
  const [directoryInitialRadius, setDirectoryInitialRadius] = useState<number>(5000);
  const [directoryInitialUf, setDirectoryInitialUf] = useState<string>('TODOS');

  // Automatically route friendly URLs (/{cidade}/{categoria}/{nome-do-negocio}), legacy /anuncio/{slug}, and query params
  const resolveCurrentLocation = useCallback(async (isCancelled?: () => boolean) => {
    const params = new URLSearchParams(window.location.search);
    const empresaId = params.get('empresa')?.trim() || undefined;
    const parsedRoute = parsePublicBusinessRoute(window.location.pathname);

    if (parsedRoute) {
      setResolvingPublicRoute(true);
      try {
        const found = await findPublicBusinessByRoute({
          citySlug: parsedRoute.citySlug,
          categorySlug: parsedRoute.categorySlug,
          businessSlug: parsedRoute.businessSlug,
          businessId: empresaId,
        });
        if (isCancelled?.()) return;
        if (found) {
          const canonicalPath = buildFriendlyBusinessPath({
            publicPath: found.publicPath,
            city: found.city,
            category: found.category,
            subcategory: found.subcategory,
            name: found.name,
            unitLabel: found.unitLabel,
          });
          const preservedParams = new URLSearchParams(window.location.search);
          preservedParams.delete('empresa');
          const searchSuffix = preservedParams.toString() ? `?${preservedParams.toString()}` : '';
          const hashSuffix = window.location.hash || '';
          const nextUrl = `${canonicalPath}${searchSuffix}${hashSuffix}`;
          const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          if (currentUrl !== nextUrl) {
            try {
              window.history.replaceState({}, '', nextUrl);
            } catch {
              // ignore history restrictions
            }
          }
          setSelectedLandingBusiness(found);
          setCurrentView('business-landing');
        } else {
          setDirectoryInitialSearch(parsedRoute.businessSlug.replace(/-/g, ' '));
          setCurrentView('directory');
        }
      } finally {
        if (!isCancelled?.()) setResolvingPublicRoute(false);
      }
      return;
    }

    if (empresaId) {
      setResolvingPublicRoute(true);
      try {
        const targetBiz = await getBusinessByIdFromFirestore(empresaId);
        if (isCancelled?.()) return;
        if (targetBiz) {
          const friendlyPath = buildFriendlyBusinessPath({
            publicPath: targetBiz.publicPath,
            city: targetBiz.city,
            category: targetBiz.category,
            subcategory: targetBiz.subcategory,
            name: targetBiz.name,
            unitLabel: targetBiz.unitLabel,
          });
          const preservedParams = new URLSearchParams(window.location.search);
          preservedParams.delete('empresa');
          const searchSuffix = preservedParams.toString() ? `?${preservedParams.toString()}` : '';
          const hashSuffix = window.location.hash || '';
          try {
            window.history.replaceState({}, '', `${friendlyPath}${searchSuffix}${hashSuffix}`);
          } catch {
            // ignore
          }
          setSelectedLandingBusiness(targetBiz);
          setCurrentView('business-landing');
        } else {
          setCurrentView('directory');
        }
      } finally {
        if (!isCancelled?.()) setResolvingPublicRoute(false);
      }
      return;
    }

    const buscaParam = params.get('busca');
    const cidadeParam = params.get('cidade');
    const categoriaParam = params.get('categoria');
    const subcategoriaParam = params.get('subcategoria');
    const viewParam = params.get('view');
    const ufParam = params.get('uf');

    if (ufParam) {
      setDirectoryInitialUf(ufParam.toUpperCase());
    }
    if (cidadeParam) {
      setDirectoryInitialCity(cidadeParam);
    }

    if (
      !empresaId &&
      (buscaParam || cidadeParam || categoriaParam || subcategoriaParam || viewParam === 'vitrine' || ufParam)
    ) {
      if (categoriaParam) setDirectoryInitialCategory(categoriaParam);
      if (subcategoriaParam) setDirectoryInitialSubcategory(subcategoriaParam);
      if (buscaParam) setDirectoryInitialSearch(buscaParam);
      setCurrentView('directory');
    }

    const adminParam = params.get('admin');
    if (adminParam === 'true' || adminParam === '1') {
      setMasterAdminOpen(true);
    }

    const legalParam = params.get('legal');
    if (legalParam === 'privacidade' || legalParam === 'privacy') {
      setLegalModalTab('privacy');
    } else if (legalParam === 'termos' || legalParam === 'terms') {
      setLegalModalTab('terms');
    } else if (legalParam === 'cookies') {
      setLegalModalTab('cookies');
    }

    const blogParam = params.get('blog');
    if (blogParam) {
      if (
        blogParam === 'SEO Local' ||
        blogParam === 'Marketing' ||
        blogParam === 'Crescimento Digital'
      ) {
        setBlogInitialCategory(blogParam);
      }
      setCurrentView('blog');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void resolveCurrentLocation(() => cancelled);

    const handlePopState = () => {
      const hasEmpresaQuery = new URLSearchParams(window.location.search).has('empresa');
      if (parsePublicBusinessRoute(window.location.pathname) || hasEmpresaQuery) {
        void resolveCurrentLocation(() => cancelled);
      } else {
        setSelectedLandingBusiness(null);
        setCurrentView('home');
      }
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      cancelled = true;
      window.removeEventListener('popstate', handlePopState);
    };
  }, [resolveCurrentLocation]);

  // If Firebase Auth finishes restoring after initial route lookup missed a pending/owned record, retry once
  useEffect(() => {
    if (!authReady || initialRouteAuthRetriedRef.current) return;
    if (currentView === 'business-landing') return;
    const hasEmpresaQuery = new URLSearchParams(window.location.search).has('empresa');
    if (parsePublicBusinessRoute(window.location.pathname) || hasEmpresaQuery) {
      initialRouteAuthRetriedRef.current = true;
      let cancelled = false;
      void resolveCurrentLocation(() => cancelled);
      return () => {
        cancelled = true;
      };
    }
  }, [authReady, isAuthenticated, currentView, resolveCurrentLocation]);

  // Sync dynamic On-Page SEO metadata, canonical URL, OpenGraph & JSON-LD per active route
  useEffect(() => {
    if (masterAdminOpen) {
      document.title = 'Painel Administrativo Master | Guiaponto';
      return;
    }
    if (executiveDashboardOpen) {
      document.title = 'Escritório Digital do Empreendedor | Guiaponto';
      return;
    }
    if (currentView === 'business-landing' && selectedLandingBusiness) {
      applyBusinessLandingHeadSeo(selectedLandingBusiness);
      return;
    }
    if (currentView === 'directory') {
      applyDirectoryHeadSeo({
        category: directoryInitialCategory,
        subcategory: directoryInitialSubcategory,
        search: directoryInitialSearch,
        businesses: DIRECTORY_MOCK_DATA
      });
      return;
    }
    if (currentView === 'home') {
      applyHomeHeadSeo();
    }
  }, [
    currentView,
    selectedLandingBusiness,
    directoryInitialCategory,
    directoryInitialSubcategory,
    directoryInitialSearch,
    masterAdminOpen,
    executiveDashboardOpen
  ]);

  const pendingHomeSectionRef = useRef<string | null>(null);

  const scrollToHomeSectionElement = (sectionId: string) => {
    const attemptScroll = () => {
      const target = document.getElementById(sectionId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return true;
      }
      return false;
    };

    if (attemptScroll()) {
      // Settling pass in case content-visibility: auto expands layout height above target
      window.setTimeout(() => {
        attemptScroll();
      }, 220);
    }
  };

  useEffect(() => {
    if (currentView !== 'home' || !pendingHomeSectionRef.current) return;
    const sectionId = pendingHomeSectionRef.current;
    pendingHomeSectionRef.current = null;
    const rafId = window.requestAnimationFrame(() => {
      scrollToHomeSectionElement(sectionId);
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [currentView]);

  const handleGoHome = () => {
    pendingHomeSectionRef.current = null;
    if (window.location.pathname !== '/') {
      try {
        window.history.pushState({}, '', '/');
      } catch {
        // ignore
      }
    }
    setCurrentView('home');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateHomeSection = (sectionId: string) => {
    if (currentView !== 'home') {
      pendingHomeSectionRef.current = sectionId;
      if (window.location.pathname !== '/') {
        try {
          window.history.pushState({}, '', '/');
        } catch {
          // ignore
        }
      }
      setCurrentView('home');
      return;
    }
    scrollToHomeSectionElement(sectionId);
  };

  const handleOpenBlog = (category?: BlogCategoryFilter) => {
    setBlogInitialCategory(category || 'Todos');
    setCurrentView('blog');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDirectory = (
    category?: string,
    search?: string,
    radiusKm?: number,
    uf?: string,
    subcategory?: string,
    city?: string
  ) => {
    if (category) setDirectoryInitialCategory(category);
    if (subcategory !== undefined) {
      setDirectoryInitialSubcategory(subcategory);
    } else if (category) {
      setDirectoryInitialSubcategory('Todas');
    }
    if (search !== undefined) setDirectoryInitialSearch(search);
    if (city !== undefined) setDirectoryInitialCity(city);
    if (radiusKm !== undefined) setDirectoryInitialRadius(radiusKm);
    if (uf !== undefined) setDirectoryInitialUf(uf);
    if (parsePublicBusinessRoute(window.location.pathname)) {
      try {
        window.history.pushState({}, '', '/?view=vitrine');
      } catch {
        // ignore
      }
    }
    setCurrentView('directory');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenBusinessLanding = (business: DirectoryBusiness) => {
    setSelectedLandingBusiness(business);
    setCurrentView('business-landing');
    const friendlyPath = buildFriendlyBusinessPath({
      publicPath: business.publicPath,
      city: business.city,
      category: business.category,
      subcategory: business.subcategory,
      name: business.name,
      unitLabel: business.unitLabel,
    });
    if (window.location.pathname !== friendlyPath) {
      try {
        window.history.pushState({}, '', friendlyPath);
      } catch {
        // ignore
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenBusinessLandingById = (businessId: string) => {
    void getBusinessByIdFromFirestore(businessId).then((found) => {
      if (found) {
        handleOpenBusinessLanding(found);
      } else {
        handleOpenDirectory();
      }
    });
  };

  const handleSelectCategory = (
    categoryName: string,
    radiusKm?: number,
    subcategoryName?: string
  ) => {
    handleOpenDirectory(categoryName, '', radiusKm, undefined, subcategoryName || 'Todas');
  };

  const handleSelectPlan = (planName: string) => {
    const lower = planName.toLowerCase();
    if (lower.includes('enterprise') || lower.includes('agência') || lower.includes('agencia')) {
      if (!isAuthenticated) {
        setLoginModalOpen(true);
        return;
      }
      setMercadoPagoPlanId('enterprise');
      setMercadoPagoModalOpen(true);
      return;
    }
    if (planName.toLowerCase().includes('premium') || planName.toLowerCase().includes('pro')) {
      if (!isAuthenticated) {
        setLoginModalOpen(true);
        return;
      }
      setMercadoPagoPlanId('premium');
      setMercadoPagoModalOpen(true);
      return;
    }
    openRegisterModal();
  };

  const handleTriggerWhatsAppContact = (
    businessName: string,
    whatsapp?: string,
    businessId?: string
  ) => {
    trackWhatsAppClick(businessId, 'directory-whatsapp');
    void notifyOwnerOnWhatsAppButtonClick({
      businessName
    });
    const targetPhone = pickPreferredWhatsApp(whatsapp);
    if (!targetPhone) return;
    const template =
      getSavedWhatsAppGreeting(businessId, businessName) || DEFAULT_WHATSAPP_GREETING;
    const message = interpolateWhatsAppTemplate(template, {
      businessName,
    });
    const url = buildWhatsAppUrl(targetPhone, message);
    if (url) {
      window.open(url, '_blank');
    }
  };

  const renderSharedModals = () => (
    <Suspense fallback={null}>
      {registerModalOpen && (
        <RegisterBusinessModal
          isOpen={registerModalOpen}
          initialDraft={registerPrefill}
          onClose={() => {
            setRegisterModalOpen(false);
            setRegisterPrefill(null);
          }}
          onCompleteRegistration={(profile, firstAd) => {
            setNewlyRegisteredProfile(profile);
            setNewlyPublishedFirstAd(firstAd || null);
            setRegisterModalOpen(false);
            setRegisterPrefill(null);
            setDashboardIntentTab('ads');
            setDashboardAutoEditFirstAd(false);
            setExecutiveDashboardOpen(true);
          }}
        />
      )}

      {cacildaModalOpen && (
        <CacildaAICreatorModal
          isOpen={cacildaModalOpen}
          isPaidPlan={hasPaidPlan}
          onUpgradePlan={() => {
            setCacildaModalOpen(false);
            setMercadoPagoPlanId('premium');
            setMercadoPagoModalOpen(true);
          }}
          onClose={() => setCacildaModalOpen(false)}
          onPublishSuccess={async (ad) => {
            let savedRegBiz: Record<string, any> | null = null;
            try {
              const rawBiz = localStorage.getItem('guiaponto_registered_business');
              if (rawBiz) savedRegBiz = JSON.parse(rawBiz);
            } catch {
              // ignore
            }
            const existingBusinesses = await getUserBusinessesFromFirestore(true).catch(() => []);
            const primaryBiz = existingBusinesses[0] as Record<string, any> | undefined;
            const resolvedBizName = String(
              primaryBiz?.name || savedRegBiz?.businessName || ad.title || 'Negócio Guiaponto'
            ).trim();
            const resolvedCity = String(
              ad.city || primaryBiz?.city || savedRegBiz?.cityRegion || 'Brasil'
            ).trim();
            const resolvedWhatsapp = String(
              ad.whatsapp || primaryBiz?.whatsapp || savedRegBiz?.whatsapp || ''
            ).trim();

            let linkedBusinessId: string | undefined =
              typeof primaryBiz?.id === 'string' && primaryBiz.id ? primaryBiz.id : undefined;

            if (!linkedBusinessId) {
              try {
                linkedBusinessId =
                  (await saveBusinessToFirestore({
                    name: resolvedBizName,
                    category: ad.category || savedRegBiz?.category || 'Serviços Profissionais & B2B',
                    subcategory: savedRegBiz?.subcategory,
                    description:
                      ad.description || savedRegBiz?.description || `Negócio ${resolvedBizName} no Guiaponto.`,
                    city: resolvedCity,
                    uf: savedRegBiz?.uf,
                    cep: savedRegBiz?.cep,
                    neighborhood: savedRegBiz?.neighborhood || '',
                    address: savedRegBiz?.address || resolvedCity,
                    whatsapp: resolvedWhatsapp,
                    website: savedRegBiz?.website,
                    openingHours: savedRegBiz?.openingHours,
                    document: savedRegBiz?.document,
                    email: savedRegBiz?.email,
                    alertEmail: savedRegBiz?.email?.toLowerCase(),
                    allowUpdateExistingUnit: true,
                  })) || undefined;
              } catch {
                // Do not block ad creation if business profile already exists or failed non-critically
              }
            }

            const savedAdId = await saveAdToFirestore({
              businessId: linkedBusinessId,
              businessName: resolvedBizName,
              title: String(ad.title || resolvedBizName),
              category: String(ad.category || primaryBiz?.category || 'Serviços Profissionais & B2B'),
              subcategory: savedRegBiz?.subcategory || primaryBiz?.subcategory || undefined,
              price: String(ad.price || 'Sob Consulta'),
              description: String(ad.description || ''),
              city: resolvedCity,
              whatsapp: resolvedWhatsapp,
              status: 'Ativo',
              featured: false,
              enforcePlan: hasPaidPlan ? 'premium' : 'gratuito',
            });

            const persistedAd = {
              ...ad,
              id: savedAdId,
              businessId: linkedBusinessId,
              businessName: resolvedBizName,
            };
            try {
              localStorage.setItem('guiaponto_first_ad', JSON.stringify(persistedAd));
            } catch {
              // ignore
            }
            setPublishedAd(persistedAd);
            setDashboardOpen(true);
          }}
        />
      )}

      {dashboardOpen && (
        <PanelAuthGate
          requiredRole="user"
          onBackToHome={() => setDashboardOpen(false)}
          onOpenRegister={() => {
            setDashboardOpen(false);
            openRegisterModal();
          }}
        >
          <UserDashboard
            isOpen={dashboardOpen}
            onClose={() => setDashboardOpen(false)}
            publishedAd={publishedAd}
            isPaidPlan={hasPaidPlan}
            onUpgradePlan={() => {
              setDashboardOpen(false);
              setMercadoPagoPlanId('premium');
              setMercadoPagoModalOpen(true);
            }}
          />
        </PanelAuthGate>
      )}

      {loginModalOpen && (
        <LoginModal
          isOpen={loginModalOpen}
          onClose={() => setLoginModalOpen(false)}
          onLoginMerchant={() => {
            setLoginModalOpen(false);
            setExecutiveDashboardOpen(true);
          }}
          onLoginAdmin={() => {
            setLoginModalOpen(false);
            setMasterAdminOpen(true);
          }}
          onLoginContributor={() => {
            setLoginModalOpen(false);
            setContributorProfileOpen(true);
          }}
        />
      )}

      {contributorProfileOpen && (
        <ContributorProfileModal
          isOpen={contributorProfileOpen}
          onClose={() => setContributorProfileOpen(false)}
          onExploreDirectoryToReview={() => handleOpenDirectory()}
        />
      )}

      {activeWhatsAppContact !== null && (
        <WhatsAppModal
          businessName={activeWhatsAppContact.businessName}
          businessWhatsapp={activeWhatsAppContact.whatsapp}
          businessId={activeWhatsAppContact.businessId}
          onClose={() => setActiveWhatsAppContact(null)}
        />
      )}

      {mercadoPagoModalOpen && (
        <MercadoPagoCheckoutModal
          isOpen={mercadoPagoModalOpen}
          onClose={() => setMercadoPagoModalOpen(false)}
          initialPlanId={mercadoPagoPlanId}
        />
      )}

      {legalModalTab && (
        <LegalCenterModal
          activeTab={legalModalTab}
          onClose={() => setLegalModalTab(null)}
          onChangeTab={(tab) => setLegalModalTab(tab)}
        />
      )}
    </Suspense>
  );

  // If Master Admin Console is open, enforce Firebase Admin authentication gate
  if (masterAdminOpen) {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <PanelAuthGate
          requiredRole="admin"
          onBackToHome={() => setMasterAdminOpen(false)}
          onSwitchToUserPanel={() => {
            setMasterAdminOpen(false);
            setExecutiveDashboardOpen(true);
          }}
        >
          <MasterAdminPanelSPA
            onBackToHome={() => setMasterAdminOpen(false)}
            onSwitchToMerchantDashboard={() => {
              setMasterAdminOpen(false);
              setExecutiveDashboardOpen(true);
            }}
          />
        </PanelAuthGate>
        <SimulatedEmailNotificationToast />
      </Suspense>
    );
  }

  // If resolving a direct public friendly URL (e.g. /{cidade}/{categoria}/{nome-do-negocio}), show loader cleanly
  if (resolvingPublicRoute) {
    return <ViewLoadingFallback />;
  }

  // If executive dashboard is open, enforce Firebase User authentication gate
  if (executiveDashboardOpen) {
    return (
      <Suspense fallback={<ViewLoadingFallback />}>
        <PanelAuthGate
          requiredRole="user"
          pendingBusinessName={newlyRegisteredProfile?.businessName}
          onBackToHome={() => {
            setDashboardAutoEditFirstAd(false);
            setDashboardIntentTab(null);
            setExecutiveDashboardOpen(false);
          }}
          onOpenRegister={() => {
            setExecutiveDashboardOpen(false);
            openRegisterModal();
          }}
        >
          <AlexandreDashboardSPA
            initialRegisteredProfile={newlyRegisteredProfile}
            initialFirstAd={newlyPublishedFirstAd}
            initialTab={
              dashboardIntentTab ||
              (newlyRegisteredProfile || newlyPublishedFirstAd ? 'ads' : 'overview')
            }
            autoEditFirstAd={dashboardAutoEditFirstAd}
            onAutoEditHandled={() => setDashboardAutoEditFirstAd(false)}
            onOpenRegisterBusinessModal={() => {
              setDashboardAutoEditFirstAd(false);
              setExecutiveDashboardOpen(false);
              setRegisterPrefill(null);
              setRegisterModalOpen(true);
            }}
            onBackToHome={() => {
              setDashboardAutoEditFirstAd(false);
              setDashboardIntentTab(null);
              setExecutiveDashboardOpen(false);
            }}
            onViewAdInDirectory={(adInfo) => {
              setDashboardAutoEditFirstAd(false);
              setDashboardIntentTab(null);
              setExecutiveDashboardOpen(false);
              if (adInfo?.id) {
                void getBusinessByIdFromFirestore(adInfo.id).then((found) => {
                  if (found) {
                    handleOpenBusinessLanding(found);
                  } else {
                    handleOpenDirectory('Todos', adInfo?.name || adInfo?.title || '', undefined, 'TODOS', 'Todas');
                  }
                });
                return;
              }
              if (adInfo?.name || adInfo?.title) {
                const targetPath = buildFriendlyBusinessPath({
                  city: adInfo.city,
                  category: adInfo.category,
                  name: adInfo.name || adInfo.title,
                });
                void findPublicBusinessByRoute({
                  citySlug: targetPath.split('/')[1],
                  categorySlug: targetPath.split('/')[2],
                  businessSlug: targetPath.split('/')[3],
                }).then((found) => {
                  if (found) {
                    handleOpenBusinessLanding(found);
                  } else {
                    handleOpenDirectory('Todos', adInfo?.title || '', undefined, 'TODOS', 'Todas');
                  }
                });
                return;
              }
              handleOpenDirectory('Todos', adInfo?.title || '', undefined, 'TODOS', 'Todas');
            }}
            onOpenAdminPanel={
              canAccessAdminPanel
                ? () => {
                    setExecutiveDashboardOpen(false);
                    setMasterAdminOpen(true);
                  }
                : undefined
            }
          />
        </PanelAuthGate>
        <SimulatedEmailNotificationToast />
      </Suspense>
    );
  }

  // If individual Business Landing Page view is active
  if (currentView === 'business-landing' && selectedLandingBusiness) {
    return (
      <div className="min-h-screen bg-white text-slate-900 font-sans antialiased selection:bg-[#FE3A18] selection:text-white relative overflow-x-clip">
        <Suspense fallback={<ViewLoadingFallback />}>
          <BusinessLandingPage
            business={selectedLandingBusiness}
            onBackToDirectory={() => {
              setCurrentView('directory');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onBackToHome={() => {
              setCurrentView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onContactWhatsApp={(biz, phone, id) =>
              handleTriggerWhatsAppContact(biz, phone, id)
            }
            onOpenContributorProfile={() => setContributorProfileOpen(true)}
          />
        </Suspense>

        <Footer
          onGoHome={handleGoHome}
          onNavigateSection={handleNavigateHomeSection}
          onSelectCategory={(cat) => handleOpenDirectory(cat, '')}
          onOpenDirectory={() => handleOpenDirectory('Todos', '')}
          onOpenBlog={() => handleOpenBlog()}
          onOpenLegalModal={(tab) => setLegalModalTab(tab)}
        />

        {renderSharedModals()}

        <SimulatedEmailNotificationToast />
        <CookieConsentBanner onOpenLegalModal={(tab) => setLegalModalTab(tab)} />
      </div>
    );
  }

  // If dedicated Blog Page view is active
  if (currentView === 'blog') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased selection:bg-[#FE3A18] selection:text-white relative overflow-x-clip">
        <Suspense fallback={<ViewLoadingFallback />}>
          <BlogPage
            initialCategory={blogInitialCategory}
            onBackToHome={() => {
              setCurrentView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenDirectory={() => handleOpenDirectory()}
            onOpenRegisterModal={() => openRegisterModal()}
          />
        </Suspense>

        <Footer
          onGoHome={handleGoHome}
          onNavigateSection={handleNavigateHomeSection}
          onSelectCategory={(cat) => handleOpenDirectory(cat, '')}
          onOpenDirectory={() => handleOpenDirectory('Todos', '')}
          onOpenBlog={() => handleOpenBlog()}
          onOpenLegalModal={(tab) => setLegalModalTab(tab)}
          onOpenAdminPanel={() => setMasterAdminOpen(true)}
        />

        {renderSharedModals()}

        <CookieConsentBanner onOpenLegalModal={(tab) => setLegalModalTab(tab)} />
        <SimulatedEmailNotificationToast />
      </div>
    );
  }

  // If directory view is active, render the full Business Directory Page with AJAX filters
  if (currentView === 'directory') {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 font-sans antialiased selection:bg-[#FE3A18] selection:text-white relative overflow-x-clip">
        <Suspense fallback={<ViewLoadingFallback />}>
          <BusinessDirectoryPage
            onBackToHome={() => {
              setCurrentView('home');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenRegisterModal={() => openRegisterModal()}
            onOpenLoginModal={() => setLoginModalOpen(true)}
            onOpenExecutiveDashboard={() => {
              if (!isAuthenticated) {
                setLoginModalOpen(true);
              } else {
                setExecutiveDashboardOpen(true);
              }
            }}
            onContactWhatsApp={(biz, phone, id) =>
              handleTriggerWhatsAppContact(biz, phone, id)
            }
            onOpenBusinessLanding={handleOpenBusinessLanding}
            onOpenContributorProfile={() => setContributorProfileOpen(true)}
            initialCategory={directoryInitialCategory}
            initialSubcategory={directoryInitialSubcategory}
            initialSearch={directoryInitialSearch}
            initialCity={directoryInitialCity}
            initialRadius={directoryInitialRadius}
            initialUf={directoryInitialUf}
          />
        </Suspense>

        <Footer
          onGoHome={handleGoHome}
          onNavigateSection={handleNavigateHomeSection}
          onSelectCategory={(cat) => handleOpenDirectory(cat, '')}
          onOpenDirectory={() => handleOpenDirectory('Todos', '')}
          onOpenBlog={() => handleOpenBlog()}
          onOpenLegalModal={(tab) => setLegalModalTab(tab)}
          onOpenAdminPanel={() => setMasterAdminOpen(true)}
        />

        {renderSharedModals()}

        <CookieConsentBanner onOpenLegalModal={(tab) => setLegalModalTab(tab)} />
        <SimulatedEmailNotificationToast />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans antialiased selection:bg-[#FE3A18] selection:text-white relative overflow-x-clip">
      <div className="relative w-full">
        {/* Scroll Progress Bar */}
        <ScrollProgress />

        {/* Navigation */}
        <Navbar
          onOpenRegisterModal={() => openRegisterModal()}
          onOpenLoginModal={() => setLoginModalOpen(true)}
          onOpenExecutiveDashboard={() => {
            if (!isAuthenticated) {
              setLoginModalOpen(true);
            } else {
              setExecutiveDashboardOpen(true);
            }
          }}
          onOpenAdminPanel={canAccessAdminPanel ? () => setMasterAdminOpen(true) : undefined}
          onOpenDirectory={() => handleOpenDirectory()}
          onOpenBlog={() => handleOpenBlog()}
          activeTab={activeTab}
          setActiveTab={setActiveTab}
        />

        {/* Above-the-fold Hero & Search (Priority Paint) */}
        <HeroSearch
          onOpenRegisterModal={(prefill) => handleOpenCreateOrEditAd(prefill)}
          onOpenDirectory={(search, city, uf) => {
            const cleanedCity =
              city && !/todo o brasil|regi[aã]o|p[oó]lo/i.test(city)
                ? city.split(',')[city.includes(',') ? 1 : 0]?.trim() || city.trim()
                : '';
            handleOpenDirectory('Todos', search || '', undefined, uf || 'TODOS', 'Todas', cleanedCity);
          }}
          onSelectCategory={(category, uf, subcategory) => handleOpenDirectory(category, '', undefined, uf, subcategory || 'Todas', '')}
          onSelectBusiness={(business) => handleOpenBusinessLanding(business)}
          onOpenContributorProfile={() => setContributorProfileOpen(true)}
          activeTab={activeTab}
          initialUf={directoryInitialUf}
        />

        {isAuthenticated && (
          <HomeQuickAdDashboard
            hasPaidPlan={hasPaidPlan}
            registeredProfile={newlyRegisteredProfile}
            firstAdDraft={newlyPublishedFirstAd}
            onOpenFullDashboard={(tab) => {
              setDashboardIntentTab(tab || 'overview');
              setDashboardAutoEditFirstAd(false);
              setExecutiveDashboardOpen(true);
            }}
            onCreateFreeAd={() => handleOpenCreateOrEditAd()}
            onUpgradePlan={() => {
              setMercadoPagoPlanId('premium');
              setMercadoPagoModalOpen(true);
            }}
            onViewAdInDirectory={(adInfo) => {
              if (adInfo?.id) {
                void getBusinessByIdFromFirestore(adInfo.id).then((found) => {
                  if (found) {
                    handleOpenBusinessLanding(found);
                  } else {
                    handleOpenDirectory('Todos', adInfo?.name || adInfo?.title || '', undefined, 'TODOS', 'Todas');
                  }
                });
                return;
              }
              if (adInfo?.name || adInfo?.title) {
                const targetPath = buildFriendlyBusinessPath({
                  city: adInfo.city,
                  category: adInfo.category,
                  name: adInfo.name || adInfo.title,
                });
                void findPublicBusinessByRoute({
                  citySlug: targetPath.split('/')[1],
                  categorySlug: targetPath.split('/')[2],
                  businessSlug: targetPath.split('/')[3],
                }).then((found) => {
                  if (found) {
                    handleOpenBusinessLanding(found);
                  } else {
                    handleOpenDirectory('Todos', adInfo?.title || '', undefined, 'TODOS', 'Todas');
                  }
                });
                return;
              }
              handleOpenDirectory('Todos', adInfo?.title || '', undefined, 'TODOS', 'Todas');
            }}
          />
        )}

        <StatsBanner />

        {/* Main Content & Interactive Highlights */}
        <main className="relative">
          <ParallaxBackground />

          {/* Below-the-fold sections with CSS content-visibility: auto */}
          <div className="gp-cv-auto">
            <AIAdTechShowcase onOpenRegisterModal={() => handleOpenCreateOrEditAd()} />
          </div>

        <div className="gp-cv-auto">
          <CategoryBentoGrid
            onSelectCategory={handleSelectCategory}
            onOpenRegisterModal={() => openRegisterModal()}
          />
        </div>

        <div className="gp-cv-auto">
          <HowItWorksTimeline onOpenRegisterModal={() => openRegisterModal()} />
        </div>

        <div className="gp-cv-auto">
          <FeaturedBusinesses
            onContactWhatsApp={(biz, phone, id) =>
              handleTriggerWhatsAppContact(biz, phone, id)
            }
            onOpenDirectory={(category, search, city, uf) =>
              handleOpenDirectory(
                category || 'Todos',
                search ?? '',
                undefined,
                uf || 'TODOS',
                'Todas',
                city ?? ''
              )
            }
            onOpenBusinessLanding={handleOpenBusinessLandingById}
            onOpenBusinessObject={handleOpenBusinessLanding}
            onOpenRegisterModal={() => openRegisterModal()}
          />
        </div>

        <div className="gp-cv-auto">
          <MobileAdMockupSection
            onOpenRegisterModal={() => handleOpenCreateOrEditAd()}
            onContactWhatsApp={(biz, phone, id) =>
              handleTriggerWhatsAppContact(biz, phone, id)
            }
          />
        </div>

        <div className="gp-cv-auto">
          <PricingSection onSelectPlan={handleSelectPlan} />
        </div>

        <div className="gp-cv-auto">
          <TestimonialsGoogleSection
            onOpenDirectory={() => handleOpenDirectory()}
            onOpenRegisterModal={() => openRegisterModal()}
          />
        </div>

        <div className="gp-cv-auto">
          <BusinessInsightsSection
            onOpenRegisterModal={() => openRegisterModal()}
            onOpenBlog={(category) => handleOpenBlog(category)}
          />
        </div>

        <div className="gp-cv-auto">
          <FAQSection />
        </div>

        <div className="gp-cv-auto">
          <CTAFinal onOpenRegisterModal={() => openRegisterModal()} />
        </div>
      </main>
    </div>

      {/* Footer */}
      <div className="gp-cv-auto">
        <Footer
          onGoHome={handleGoHome}
          onNavigateSection={handleNavigateHomeSection}
          onSelectCategory={(cat) => handleOpenDirectory(cat, '')}
          onOpenDirectory={() => handleOpenDirectory('Todos', '')}
          onOpenBlog={() => handleOpenBlog()}
          onOpenLegalModal={(tab) => setLegalModalTab(tab)}
          onOpenAdminPanel={() => setMasterAdminOpen(true)}
        />
      </div>

      {/* Floating WhatsApp Button */}
      <FloatingWhatsAppButton onClick={() => handleTriggerWhatsAppContact('Guiaponto Atendimento & Suporte')} />

      {/* On-Demand Lazy Modals */}
      {renderSharedModals()}

      <SimulatedEmailNotificationToast />

      {/* LGPD Cookie Banner */}
      <CookieConsentBanner onOpenLegalModal={(tab) => setLegalModalTab(tab)} />
    </div>
  );
}
