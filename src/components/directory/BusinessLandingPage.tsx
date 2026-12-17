/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowLeft,
  Star,
  MapPin,
  Phone,
  MessageSquare,
  ShieldCheck,
  Clock,
  Check,
  CheckCircle2,
  Share2,
  ChevronDown,
  Award,
  Copy,
  ExternalLink,
  Globe,
  X,
  Navigation,
} from 'lucide-react';
import { DirectoryBusiness, isBusinessVerifiedSorocaba } from '../../data/directoryBusinessesData';
import {
  getPinnedBadgesForPublicProfile,
  Badge3DIcon,
  DigitalAchievementBadge,
} from '../dashboard/BadgeShowcase';
import { BusinessReviewsSection } from './BusinessReviewsSection';
import {
  buildWhatsAppUrl,
  DEFAULT_WHATSAPP_GREETING,
  formatWhatsAppDisplay,
  getSavedWhatsAppGreeting,
  interpolateWhatsAppTemplate,
  isPlaceholderWhatsApp,
  pickPreferredWhatsApp,
  verifyBusinessWhatsAppByFirestoreId,
} from '../../utils/whatsapp';
import { notifyOwnerOnWhatsAppButtonClick } from '../../services/notificationService';
import {
  trackBusinessPageVisit,
  trackWhatsAppClick,
} from '../../services/businessAnalyticsService';
import { applyBusinessLandingHeadSeo } from '../../services/siteSeoManager';
import type { SchemaReviewInput } from '../../services/localBusinessSchema';
import {
  buildFriendlyBusinessUrl,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  sanitizeSubcategoryForCategory,
} from '../../utils/businessUrl';
import { useCategoriesCatalog } from '../../services/categoriesStore';
import { getBusinessLandingConfigFromFirestore } from '../../services/firestoreSyncService';

export interface ServiceItem {
  id: string;
  name: string;
  description: string;
  price: string;
  highlight?: boolean;
}

export interface GalleryPhoto {
  id: string;
  url: string;
  caption: string;
  tag: string;
}

export interface FAQItem {
  id: string;
  question: string;
  answer: string;
}

interface BusinessLandingPageProps {
  business: DirectoryBusiness;
  onBackToDirectory: () => void;
  onBackToHome: () => void;
  onContactWhatsApp: (businessName: string, whatsapp?: string, businessId?: string) => void;
  onOpenContributorProfile?: () => void;
}

const LANDING_CONFIG_STORAGE_PREFIX = 'guiaponto_landing_config_v1:';
const DEFAULT_PAYMENT_METHODS_TEXT =
  'Aceitamos PIX com desconto, cartões de crédito em até 12x e cartões de débito.';

interface SavedLandingConfig {
  bannerUrl?: string;
  galleryPhoto?: GalleryPhoto | null;
  category?: string;
  subcategory?: string;
  heroHeadline?: string;
  heroSubtitle?: string;
  primaryCtaLabel?: string;
  responseTimeBadge?: string;
  website?: string;
  promoEnabled?: boolean;
  promoTitle?: string;
  promoDiscount?: string;
  promoCode?: string;
  promoValidity?: string;
  paymentMethodsText?: string;
  services?: ServiceItem[];
}

function readSavedLandingConfig(businessId: string): SavedLandingConfig | null {
  if (typeof window === 'undefined' || !businessId) return null;
  try {
    const raw = window.localStorage.getItem(`${LANDING_CONFIG_STORAGE_PREFIX}${businessId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SavedLandingConfig) : null;
  } catch {
    return null;
  }
}

export function BusinessLandingPage({
  business,
  onBackToDirectory,
  onBackToHome,
  onContactWhatsApp: _onContactWhatsApp,
  onOpenContributorProfile,
}: BusinessLandingPageProps) {
  const [liveRatingSummary, setLiveRatingSummary] = useState<{
    averageRating: number;
    totalReviewsCount: number;
  }>({
    averageRating: business.rating,
    totalReviewsCount: business.reviewsCount,
  });
  const [realSchemaReviews, setRealSchemaReviews] = useState<SchemaReviewInput[]>([]);

  const handleAggregateStatsChange = useCallback(
    (nextStats: { averageRating: number; totalReviewsCount: number }) => {
      setLiveRatingSummary(nextStats);
    },
    []
  );

  const handleRealReviewsChange = useCallback((reviews: SchemaReviewInput[]) => {
    setRealSchemaReviews(reviews);
  }, []);

  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pinnedAchievements, setPinnedAchievements] = useState<DigitalAchievementBadge[]>(() =>
    getPinnedBadgesForPublicProfile()
  );
  const [hoveredPublicBadgeId, setHoveredPublicBadgeId] = useState<string | null>(null);

  useEffect(() => {
    const syncBadges = () => {
      setPinnedAchievements(getPinnedBadgesForPublicProfile());
    };
    window.addEventListener('guiaponto-badges-updated', syncBadges);
    window.addEventListener('storage', syncBadges);
    return () => {
      window.removeEventListener('guiaponto-badges-updated', syncBadges);
      window.removeEventListener('storage', syncBadges);
    };
  }, []);

  const { categories: liveCategoriesCatalog } = useCategoriesCatalog();
  const initialSavedConfig = useMemo(() => readSavedLandingConfig(business.id), [business.id]);

  const [displayCategory, setDisplayCategory] = useState<string>(() =>
    normalizeCategoryName(
      initialSavedConfig?.category || business.category || 'Serviços Profissionais & B2B'
    )
  );
  const [displaySubcategory, setDisplaySubcategory] = useState<string>(() => {
    const baseCat = normalizeCategoryName(
      initialSavedConfig?.category || business.category || 'Serviços Profissionais & B2B'
    );
    const rawSub =
      initialSavedConfig?.subcategory !== undefined
        ? initialSavedConfig.subcategory
        : business.subcategory;
    return sanitizeSubcategoryForCategory(baseCat, rawSub, liveCategoriesCatalog) || '';
  });
  const [bannerUrl, setBannerUrl] = useState<string>(
    () => business.image?.trim() || initialSavedConfig?.bannerUrl?.trim() || ''
  );
  const [heroHeadline, setHeroHeadline] = useState<string>(
    () =>
      initialSavedConfig?.heroHeadline ||
      `${business.name}: Referência em ${business.subcategory || business.category} em ${business.city}`
  );
  const [heroSubtitle, setHeroSubtitle] = useState<string>(
    () =>
      initialSavedConfig?.heroSubtitle ||
      `${business.description} Atendimento prioritário para clientes de ${business.neighborhood}, ${business.city} e toda a região.`
  );
  const [primaryCtaLabel, setPrimaryCtaLabel] = useState<string>(
    () => initialSavedConfig?.primaryCtaLabel || 'Chamar no WhatsApp'
  );
  const [responseTimeBadge, setResponseTimeBadge] = useState<string>(
    () => initialSavedConfig?.responseTimeBadge || 'Atendimento direto pelo WhatsApp'
  );

  const cleanPublicWebsite = useMemo(() => {
    return (
      normalizeOptionalWebsiteUrl(
        (business as any).website || initialSavedConfig?.website
      ) || ''
    );
  }, [business, initialSavedConfig]);

  const initialPreferredWa = pickPreferredWhatsApp(business.whatsapp, business.phone);
  const initialBusinessWhatsapp = initialPreferredWa
    ? formatWhatsAppDisplay(initialPreferredWa) || initialPreferredWa
    : '';
  const [whatsappNumber, setWhatsappNumber] = useState<string>(initialBusinessWhatsapp);

  useEffect(() => {
    let cancelled = false;
    const immediatePreferred = pickPreferredWhatsApp(business.whatsapp, business.phone);
    const immediateWhatsapp = immediatePreferred
      ? formatWhatsAppDisplay(immediatePreferred) || immediatePreferred
      : '';
    setWhatsappNumber(immediateWhatsapp);

    void verifyBusinessWhatsAppByFirestoreId({
      businessId: business.id,
      candidateWhatsapp: business.whatsapp,
      fallbackPhone: business.phone,
    }).then((verified) => {
      if (cancelled) return;
      if (verified.whatsapp && !isPlaceholderWhatsApp(verified.whatsapp)) {
        const authoritativeDisplay = verified.formatted || verified.whatsapp;
        if (authoritativeDisplay) {
          setWhatsappNumber(authoritativeDisplay);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [business.id, business.whatsapp, business.phone]);

  const [promoEnabled, setPromoEnabled] = useState<boolean>(
    () => Boolean(initialSavedConfig?.promoEnabled && initialSavedConfig?.promoCode?.trim())
  );
  const [promoTitle, setPromoTitle] = useState<string>(
    () => initialSavedConfig?.promoTitle ?? 'Condição Exclusiva para Clientes Guiaponto'
  );
  const [promoDiscount, setPromoDiscount] = useState<string>(
    () => initialSavedConfig?.promoDiscount ?? ''
  );
  const [promoCode, setPromoCode] = useState<string>(
    () => initialSavedConfig?.promoCode ?? ''
  );
  const [promoValidity, setPromoValidity] = useState<string>(
    () => initialSavedConfig?.promoValidity ?? ''
  );
  const [paymentMethodsText, setPaymentMethodsText] = useState<string>(
    () => initialSavedConfig?.paymentMethodsText?.trim() || DEFAULT_PAYMENT_METHODS_TEXT
  );
  const [copiedCoupon, setCopiedCoupon] = useState<boolean>(false);
  const [copiedProfileUrl, setCopiedProfileUrl] = useState<boolean>(false);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareResetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const buildGalleryFromBusiness = useCallback((biz: DirectoryBusiness): GalleryPhoto[] => {
    const savedConfig = readSavedLandingConfig(biz.id);
    const galleryUrls = Array.isArray(biz.gallery)
      ? biz.gallery.filter((u): u is string => typeof u === 'string' && u.trim().length > 0).map((u) => u.trim())
      : [];
    const primaryUrl =
      biz.image?.trim() ||
      galleryUrls[0] ||
      savedConfig?.galleryPhoto?.url?.trim() ||
      savedConfig?.bannerUrl?.trim() ||
      '';

    const uniqueUrls = Array.from(
      new Set([primaryUrl, ...galleryUrls].filter((u) => Boolean(u && u.trim())))
    );
    if (uniqueUrls.length === 0) return [];

    return uniqueUrls.map((url, idx) => ({
      id: idx === 0 ? savedConfig?.galleryPhoto?.id || 'photo-1' : `photo-${idx + 1}`,
      url,
      caption:
        idx === 0
          ? savedConfig?.galleryPhoto?.caption || `Fachada e estrutura principal — ${biz.name}`
          : `${biz.name} — Foto ${idx + 1}`,
      tag: idx === 0 ? savedConfig?.galleryPhoto?.tag || 'Estrutura' : 'Ambiente',
    }));
  }, []);

  const [galleryPhotos, setGalleryPhotos] = useState<GalleryPhoto[]>(() =>
    buildGalleryFromBusiness(business)
  );
  const [selectedGalleryFilter, setSelectedGalleryFilter] = useState<string>('Todas');
  const [lightboxPhoto, setLightboxPhoto] = useState<GalleryPhoto | null>(null);

  const initialServices = useMemo<ServiceItem[]>(
    () =>
      (Array.isArray(initialSavedConfig?.services)
        ? initialSavedConfig.services
        : business.popularServices.map((srv, idx) => ({
            id: `srv-${idx + 1}`,
            name: srv.name,
            description: `Atendimento completo com garantia de qualidade em ${business.neighborhood}, ${business.city}.`,
            price: srv.price,
            highlight: idx === 0,
          }))
      ).slice(0, 6),
    [initialSavedConfig, business.popularServices, business.neighborhood, business.city]
  );
  const [services, setServices] = useState<ServiceItem[]>(() => initialServices);

  // Sync whenever viewed business changes
  useEffect(() => {
    const savedConfig = readSavedLandingConfig(business.id);
    const nextPhotos = buildGalleryFromBusiness(business);
    setGalleryPhotos(nextPhotos);
    setBannerUrl(
      business.image?.trim() ||
        nextPhotos[0]?.url?.trim() ||
        savedConfig?.bannerUrl?.trim() ||
        ''
    );

    const nextCategory = normalizeCategoryName(
      business.category || savedConfig?.category || 'Serviços Profissionais & B2B'
    );
    const nextSubcategory =
      sanitizeSubcategoryForCategory(
        nextCategory,
        business.subcategory ?? savedConfig?.subcategory,
        liveCategoriesCatalog
      ) || '';
    setDisplayCategory(nextCategory);
    setDisplaySubcategory(nextSubcategory);

    setHeroHeadline(
      savedConfig?.heroHeadline ||
        `${business.name}: Referência em ${nextSubcategory || nextCategory} em ${business.city}`
    );
    setHeroSubtitle(
      savedConfig?.heroSubtitle ||
        `${business.description} Atendimento prioritário para clientes de ${business.neighborhood}, ${business.city} e toda a região.`
    );
    setPrimaryCtaLabel(savedConfig?.primaryCtaLabel || 'Chamar no WhatsApp');
    setResponseTimeBadge(savedConfig?.responseTimeBadge || 'Resposta média em 4 minutos');
    const hasSavedCoupon = Boolean(savedConfig?.promoEnabled && savedConfig?.promoCode?.trim());
    setPromoEnabled(hasSavedCoupon);
    setPromoTitle(savedConfig?.promoTitle ?? 'Condição Exclusiva para Clientes Guiaponto');
    setPromoDiscount(savedConfig?.promoDiscount ?? '');
    setPromoCode(savedConfig?.promoCode ?? '');
    setPromoValidity(savedConfig?.promoValidity ?? '');
    setPaymentMethodsText(
      savedConfig?.paymentMethodsText?.trim() || DEFAULT_PAYMENT_METHODS_TEXT
    );

    const nextServices: ServiceItem[] = (
      Array.isArray(savedConfig?.services)
        ? savedConfig.services
        : business.popularServices.map((srv, idx) => ({
            id: `srv-${idx + 1}`,
            name: srv.name,
            description: `Atendimento completo com garantia de qualidade em ${business.neighborhood}, ${business.city}.`,
            price: srv.price,
            highlight: idx === 0,
          }))
    ).slice(0, 6);
    setServices(nextServices);
  }, [business, buildGalleryFromBusiness, liveCategoriesCatalog]);

  // Hydrate public landing display config from Firestore / server mirror
  useEffect(() => {
    let cancelled = false;
    void getBusinessLandingConfigFromFirestore(business.id).then((remoteCfg) => {
      if (cancelled || !remoteCfg) return;
      if (remoteCfg.heroHeadline) setHeroHeadline(remoteCfg.heroHeadline);
      if (remoteCfg.heroSubtitle) setHeroSubtitle(remoteCfg.heroSubtitle);
      if (remoteCfg.primaryCtaLabel) setPrimaryCtaLabel(remoteCfg.primaryCtaLabel);
      if (remoteCfg.responseTimeBadge) setResponseTimeBadge(remoteCfg.responseTimeBadge);
      const hasRemoteCoupon = Boolean(remoteCfg.promoEnabled && remoteCfg.promoCode?.trim());
      setPromoEnabled(hasRemoteCoupon);
      if (remoteCfg.promoTitle !== undefined) setPromoTitle(remoteCfg.promoTitle);
      if (remoteCfg.promoDiscount !== undefined) setPromoDiscount(remoteCfg.promoDiscount);
      if (remoteCfg.promoCode !== undefined) setPromoCode(remoteCfg.promoCode);
      if (remoteCfg.promoValidity !== undefined) setPromoValidity(remoteCfg.promoValidity);
      if (remoteCfg.paymentMethodsText !== undefined) {
        setPaymentMethodsText(
          remoteCfg.paymentMethodsText.trim() || DEFAULT_PAYMENT_METHODS_TEXT
        );
      }
      if (Array.isArray(remoteCfg.services) && remoteCfg.services.length > 0) {
        setServices(remoteCfg.services.slice(0, 6));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [business.id]);

  const faqs = useMemo<FAQItem[]>(() => {
    const items: FAQItem[] = [
      {
        id: 'faq-1',
        question: `Como funciona o atendimento direto em ${business.city}?`,
        answer: `Clique em "Chamar no WhatsApp" nesta página para iniciar uma conversa direta com nosso especialista${
          business.neighborhood ? ` em ${business.neighborhood}` : ''
        }. Respondemos em poucos minutos.`,
      },
    ];
    if (promoEnabled && promoCode.trim()) {
      items.push({
        id: 'faq-2',
        question: 'Como utilizar o cupom de desconto exclusivo do Guiaponto?',
        answer: `Basta copiar o código ${promoCode.trim()} nesta Landing Page e informá-lo ao iniciar a conversa pelo WhatsApp.`,
      });
    }
    items.push({
      id: 'faq-3',
      question: 'Quais formas de pagamento e garantias são oferecidas?',
      answer: paymentMethodsText.trim() || DEFAULT_PAYMENT_METHODS_TEXT,
    });
    return items;
  }, [business.city, business.neighborhood, promoEnabled, promoCode, paymentMethodsText]);
  const [openFaqId, setOpenFaqId] = useState<string | null>('faq-1');

  useEffect(() => {
    applyBusinessLandingHeadSeo(business, {
      averageRating: liveRatingSummary.averageRating,
      reviewsCount: liveRatingSummary.totalReviewsCount,
      reviews: realSchemaReviews,
      services: services.map((s) => ({
        name: s.name,
        description: s.description,
        price: s.price,
      })),
      faqs: faqs.map((f) => ({
        question: f.question,
        answer: f.answer,
      })),
    });
  }, [
    business,
    liveRatingSummary.averageRating,
    liveRatingSummary.totalReviewsCount,
    realSchemaReviews,
    services,
    faqs,
  ]);

  const directWhatsAppHref = useMemo(() => {
    const targetPhone = pickPreferredWhatsApp(whatsappNumber, business.whatsapp, business.phone);
    if (!targetPhone) return '';
    const template =
      getSavedWhatsAppGreeting(business.id, business.name) || DEFAULT_WHATSAPP_GREETING;
    const message = interpolateWhatsAppTemplate(template, {
      businessName: business.name,
      keyword: displaySubcategory || business.subcategory || displayCategory || business.category,
      neighborhood: business.neighborhood,
      city: business.city,
    });
    return buildWhatsAppUrl(targetPhone, message);
  }, [
    whatsappNumber,
    business.whatsapp,
    business.phone,
    business.id,
    business.name,
    business.subcategory,
    business.category,
    business.neighborhood,
    business.city,
    displaySubcategory,
    displayCategory,
  ]);

  useEffect(() => {
    trackBusinessPageVisit(business.id);
  }, [business.id]);

  const handleTrackDirectWhatsAppClick = useCallback(() => {
    trackWhatsAppClick(business.id, 'landing-whatsapp');
    void notifyOwnerOnWhatsAppButtonClick({
      businessName: business.name,
    });
  }, [business.id, business.name]);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3500);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (shareResetTimerRef.current) clearTimeout(shareResetTimerRef.current);
    };
  }, []);

  const businessProfileUrl = useMemo(() => {
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://www.guiaponto.com.br';
    return buildFriendlyBusinessUrl(
      {
        city: business.city,
        category: business.category,
        subcategory: business.subcategory,
        name: business.name,
      },
      origin
    );
  }, [business.city, business.category, business.subcategory, business.name]);

  const handleShareBusinessProfile = useCallback(async () => {
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(businessProfileUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const textarea = document.createElement('textarea');
        textarea.value = businessProfileUrl;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        copied = document.execCommand('copy');
        document.body.removeChild(textarea);
      } catch {
        copied = false;
      }
    }

    setCopiedProfileUrl(true);
    showToast('Link copiado!');
    if (shareResetTimerRef.current) {
      clearTimeout(shareResetTimerRef.current);
    }
    shareResetTimerRef.current = setTimeout(() => {
      setCopiedProfileUrl(false);
    }, 2500);
  }, [businessProfileUrl, showToast]);

  const handleCopyCoupon = () => {
    void navigator.clipboard.writeText(promoCode);
    setCopiedCoupon(true);
    showToast(`Cupom ${promoCode} copiado! Informe ao chamar no WhatsApp.`);
    setTimeout(() => setCopiedCoupon(false), 3000);
  };

  const galleryTags = ['Todas', ...Array.from(new Set(galleryPhotos.map((p) => p.tag)))];
  const filteredGallery =
    selectedGalleryFilter === 'Todas'
      ? galleryPhotos
      : galleryPhotos.filter((p) => p.tag === selectedGalleryFilter);

  const isLocalVerified = isBusinessVerifiedSorocaba(business);

  useEffect(() => {
    if (typeof window === 'undefined' || window.location.hash !== '#orcamento') return;
    const timer = window.setTimeout(() => {
      const targetEl = document.getElementById('orcamento');
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [business.id]);

  return (
    <div className="min-h-screen bg-white text-slate-900 font-sans antialiased selection:bg-[#FE3A18] selection:text-white">
      {/* Toast Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            role="status"
            aria-live="polite"
            className="fixed top-4 sm:top-5 inset-x-4 sm:inset-x-auto sm:right-5 sm:max-w-md z-50 bg-slate-950 text-white px-4 sm:px-5 py-3 rounded-xl shadow-xl border border-slate-800 flex items-center gap-2.5 text-xs font-semibold"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ================= TOP BAR (PUBLIC BUSINESS PROFILE) ================= */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3 sm:gap-6 lg:gap-8">
          <button
            type="button"
            onClick={onBackToDirectory}
            className="text-sm sm:text-base font-bold tracking-tight text-slate-900 hover:text-[#FE3A18] transition-colors flex items-center gap-2 min-w-0 flex-1 md:flex-initial cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4 text-[#FE3A18] shrink-0" />
            <span className="truncate">{business.name}</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#sobre" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Visão Geral
            </a>
            <a href="#servicos" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Serviços &amp; Preços
            </a>
            {galleryPhotos.length > 0 && (
              <a href="#galeria" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
                Galeria de Fotos
              </a>
            )}
            <a href="#avaliacoes" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Depoimentos
            </a>
            <a href="#contato" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Localização &amp; WhatsApp
            </a>
          </nav>

          <div className="flex items-center shrink-0 min-w-0">
            <a
              href={directWhatsAppHref || '#contato'}
              target={directWhatsAppHref ? '_blank' : undefined}
              rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
              onClick={directWhatsAppHref ? handleTrackDirectWhatsAppClick : undefined}
              className="px-2.5 sm:px-4 py-2 text-[11px] sm:text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 transition-colors max-w-[150px] sm:max-w-none shrink-0 cursor-pointer flex items-center gap-1.5"
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{primaryCtaLabel}</span>
            </a>
          </div>
        </div>
      </header>

      {/* ================= 1. HERO SECTION ================= */}
      <section id="sobre" className="relative bg-slate-950 text-white overflow-hidden">
        {/* Mobile: Full uncropped main photo in natural aspect ratio above text */}
        {(bannerUrl?.trim() || business.image?.trim()) && (
          <div className="lg:hidden w-full bg-slate-950">
            <img
              src={bannerUrl?.trim() || business.image?.trim()}
              alt={business.name}
              fetchPriority="high"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-auto block"
              onError={(e) => {
                const fallback = business.image?.trim();
                const target = e.currentTarget as HTMLImageElement;
                if (fallback && target.src !== fallback) {
                  target.src = fallback;
                } else if (target.parentElement) {
                  target.parentElement.style.display = 'none';
                }
              }}
            />
          </div>
        )}

        {/* Desktop: Full-bleed background backdrop with measured contrast scrim */}
        <div className="hidden lg:block absolute inset-0">
          {(bannerUrl?.trim() || business.image?.trim()) && (
            <img
              src={bannerUrl?.trim() || business.image?.trim()}
              alt={business.name}
              fetchPriority="high"
              decoding="async"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover opacity-55"
              onError={(e) => {
                const fallback = business.image?.trim();
                const target = e.currentTarget as HTMLImageElement;
                if (fallback && target.src !== fallback) {
                  target.src = fallback;
                } else {
                  target.style.display = 'none';
                }
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/75 to-slate-950/40" />
        </div>

        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-12 sm:pt-8 sm:pb-16 lg:pt-24 lg:pb-24 relative z-10">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-end">
            <div className="lg:col-span-8 min-w-0 space-y-5 sm:space-y-6">
              <div className="flex flex-wrap items-center gap-2 text-xs sm:text-sm font-medium text-slate-300">
                <span className="text-[#FE3A18] font-semibold">
                  {displayCategory || business.category}
                </span>
                {(displaySubcategory || business.subcategory) && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{displaySubcategory || business.subcategory}</span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="flex items-center gap-1 text-emerald-400 font-semibold">
                  <ShieldCheck className="w-4 h-4" />
                  {isLocalVerified ? 'Empresa Verificada Brasil' : 'Cadastro Oficial Guiaponto'}
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  {business.neighborhood ? `${business.neighborhood}, ` : ''}
                  {business.city} - {business.state || 'BR'}
                </span>
              </div>

              <h1
                className="text-3xl sm:text-5xl lg:text-6xl font-black tracking-tight text-white leading-[1.08] max-w-3xl"
                style={{ textWrap: 'balance' }}
              >
                {heroHeadline}
              </h1>

              <p className="text-base sm:text-lg text-slate-200 leading-relaxed max-w-2xl whitespace-pre-line">
                {heroSubtitle}
              </p>

              <div className="pt-2 flex flex-wrap items-center gap-3 sm:gap-4">
                <a
                  href={directWhatsAppHref || '#contato'}
                  target={directWhatsAppHref ? '_blank' : undefined}
                  rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
                  onClick={directWhatsAppHref ? handleTrackDirectWhatsAppClick : undefined}
                  className="w-full sm:w-auto justify-center text-center px-5 sm:px-7 py-3.5 sm:py-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-sm sm:text-base shadow-xl shadow-[#FE3A18]/25 transition-all flex items-center gap-2.5 cursor-pointer whitespace-normal sm:whitespace-nowrap shrink-0"
                >
                  <MessageSquare className="w-5 h-5 shrink-0" />
                  <span>{primaryCtaLabel}</span>
                </a>

                {cleanPublicWebsite && (
                  <a
                    href={cleanPublicWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto justify-center text-center px-5 py-3.5 sm:py-4 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-sm sm:text-base transition-colors flex items-center gap-2 whitespace-normal sm:whitespace-nowrap shrink-0"
                    title="Acessar o site oficial da empresa em nova aba"
                  >
                    <Globe className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Visitar Site Oficial</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-300 shrink-0" />
                  </a>
                )}

                <button
                  type="button"
                  onClick={() => void handleShareBusinessProfile()}
                  aria-label="Compartilhar perfil da empresa"
                  title="Copiar link do perfil para compartilhar"
                  className="w-full sm:w-auto justify-center text-center px-5 py-3.5 sm:py-4 rounded-xl bg-white/10 hover:bg-white/20 text-white border border-white/20 font-semibold text-sm transition-colors flex items-center gap-2 cursor-pointer whitespace-normal sm:whitespace-nowrap shrink-0"
                >
                  {copiedProfileUrl ? (
                    <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Share2 className="w-4 h-4 text-slate-200 shrink-0" />
                  )}
                  <span>{copiedProfileUrl ? 'Link copiado!' : 'Compartilhar'}</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-4 min-w-0">
              <div className="bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-5">
                <a
                  href="#avaliacoes"
                  className="flex items-center justify-between gap-3 pb-4 border-b border-slate-800 hover:opacity-90 transition-opacity"
                >
                  <div className="min-w-0">
                    <span className="text-xs text-slate-400 block">Reputação Verificada</span>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-3xl font-black text-white font-mono tabular-nums">
                        {liveRatingSummary.averageRating.toFixed(1)}
                      </span>
                      <div className="flex items-center text-amber-400">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <Star
                            key={star}
                            className={`w-4 h-4 ${
                              star <= Math.round(liveRatingSummary.averageRating)
                                ? 'fill-amber-400 text-amber-400'
                                : 'text-slate-600'
                            }`}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <span className="text-lg font-bold text-white block">
                      {liveRatingSummary.totalReviewsCount}
                    </span>
                    <span className="text-xs text-slate-400">avaliações reais</span>
                  </div>
                </a>

                <div className="space-y-3 text-xs sm:text-sm text-slate-300">
                  <div className="flex items-start sm:items-center justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Status de Atendimento:</span>
                    <span className="font-semibold text-emerald-400 text-right min-w-0 break-words">
                      {business.openNow
                        ? `Aberto agora · Até ${business.closingTime}`
                        : `Abre às 08:00`}
                    </span>
                  </div>
                  <div className="flex items-start sm:items-center justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Tempo de Resposta:</span>
                    <span className="font-semibold text-white text-right min-w-0 break-words">
                      {responseTimeBadge}
                    </span>
                  </div>
                  <div className="flex items-start sm:items-center justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Telefone Direto:</span>
                    <span className="font-mono font-semibold text-white tabular-nums text-right min-w-0 break-words">
                      {whatsappNumber || 'Não informado'}
                    </span>
                  </div>
                  <div className="flex items-start sm:items-center justify-between gap-3">
                    <span className="text-slate-400 shrink-0">Localização:</span>
                    <span className="font-semibold text-white text-right min-w-0 break-words">
                      {business.neighborhood ? `${business.neighborhood}, ` : ''}
                      {business.city}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="mt-12 pt-8 border-t border-white/10 grid grid-cols-2 lg:grid-cols-4 gap-6">
            <div>
              <div className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums">
                {liveRatingSummary.totalReviewsCount > 0
                  ? `${liveRatingSummary.averageRating.toFixed(1)} ★`
                  : 'Sem avaliações'}
              </div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">
                {liveRatingSummary.totalReviewsCount > 0
                  ? `${liveRatingSummary.totalReviewsCount} ${
                      liveRatingSummary.totalReviewsCount === 1 ? 'avaliação verificada' : 'avaliações verificadas'
                    } no Guiaponto`
                  : 'Seja o primeiro cliente a avaliar esta empresa'}
              </div>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black text-emerald-400">
                {isBusinessVerifiedSorocaba(business) ? 'Verificada' : 'Cadastrada'}
              </div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">
                {isBusinessVerifiedSorocaba(business)
                  ? 'Ficha oficial validada pela moderação Guiaponto'
                  : 'Ficha empresarial registrada no Guiaponto'}
              </div>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black text-white truncate">
                {displaySubcategory || displayCategory}
              </div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">
                Categoria principal de atendimento desta unidade
              </div>
            </div>
            <div>
              <div className="text-xl sm:text-2xl font-black text-white font-mono tabular-nums">
                {business.state || 'BR'}
              </div>
              <div className="text-xs sm:text-sm text-slate-400 mt-1">
                Atendimento em{' '}
                {business.neighborhood ? `${business.neighborhood}, ` : ''}
                {business.city} - {business.state || 'Brasil'}
              </div>
            </div>
          </div>

          {pinnedAchievements.length > 0 && (
            <div className="mt-8 pt-6 border-t border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-amber-400">
                  <Award className="w-4 h-4 text-[#FE3A18]" />
                  <span>Conquistas Digitais 3D Fixadas ({pinnedAchievements.length})</span>
                </div>
                <span className="text-[11px] text-slate-400">
                  Insígnias auditadas na rede Guiaponto Brasil
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {pinnedAchievements.map((badge) => (
                  <motion.div
                    key={badge.id}
                    whileHover={{ y: -4, scale: 1.02 }}
                    onMouseEnter={() => setHoveredPublicBadgeId(badge.id)}
                    onMouseLeave={() => setHoveredPublicBadgeId(null)}
                    className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-900/90 backdrop-blur-md border border-white/15 hover:border-amber-400/50 transition-all shadow-lg"
                  >
                    <div className="shrink-0">
                      <Badge3DIcon
                        iconType={badge.iconType}
                        palette={badge.palette}
                        size="sm"
                        isHovered={hoveredPublicBadgeId === badge.id}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <span
                        className={`text-[10px] font-black uppercase tracking-wider ${badge.palette.badgeText} block`}
                      >
                        {badge.rarity}
                      </span>
                      <h3 className="text-xs sm:text-sm font-black text-white truncate">
                        {badge.title}
                      </h3>
                      <span className="text-[11px] font-semibold text-emerald-400 block truncate">
                        {badge.trustBoostLabel}
                      </span>
                    </div>
                  </motion.div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* ================= 2. EXCLUSIVE COUPON BAR (IF ACTIVE) ================= */}
      {promoEnabled && (promoCode.trim() || promoDiscount.trim()) && (
        <section className="bg-slate-900 text-white border-b border-slate-800 py-6 px-4 sm:px-6 lg:px-8">
          <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
            <div className="space-y-1">
              <div className="text-xs font-semibold text-amber-400">
                {promoTitle} · {promoValidity}
              </div>
              <h2 className="text-lg sm:text-xl font-bold text-white">
                {promoDiscount} para contatos iniciados por esta página
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
              <div className="px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center gap-3">
                <span className="text-xs text-slate-400">Cupom:</span>
                <span className="font-mono font-bold text-sm text-emerald-400 tracking-wider">
                  {promoCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyCoupon}
                  className="text-xs font-semibold text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>{copiedCoupon ? 'Copiado!' : 'Copiar'}</span>
                </button>
              </div>

              <a
                href={directWhatsAppHref || '#contato'}
                target={directWhatsAppHref ? '_blank' : undefined}
                rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
                onClick={directWhatsAppHref ? handleTrackDirectWhatsAppClick : undefined}
                className="w-full sm:w-auto text-center px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs sm:text-sm transition-colors whitespace-normal sm:whitespace-nowrap shrink-0"
              >
                Resgatar Benefício no WhatsApp
              </a>
            </div>
          </div>
        </section>
      )}

      {/* ================= 3. SERVICES, CATALOG & DIFFERENTIALS ================= */}
      <section id="servicos" className="py-14 sm:py-20 px-4 sm:px-6 lg:px-8 max-w-7xl mx-auto">
        <div className="flex flex-col md:flex-row md:items-end justify-between mb-8 sm:mb-12 gap-6">
          <div className="space-y-2">
            <div className="text-xs font-semibold text-[#FE3A18]">
              Catálogo Oficial · {business.name}
            </div>
            <h2 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900">
              Serviços, Soluções e Valores de Referência
            </h2>
            <p className="text-slate-600 text-sm sm:text-base max-w-2xl">
              Selecione o serviço desejado para iniciar um atendimento direto pelo WhatsApp, sem formulários nem espera.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8">
          <div className="lg:col-span-8 min-w-0 space-y-4">
            {services.map((srv, index) => (
              <div
                key={srv.id}
                className="p-4 sm:p-6 rounded-2xl bg-white border border-slate-200 hover:border-slate-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono font-bold text-[#FE3A18]">
                      {String(index + 1).padStart(2, '0')}.
                    </span>
                    <span>
                      Disponível em {business.neighborhood ? `${business.neighborhood}, ` : ''}
                      {business.city}
                    </span>
                    {srv.highlight && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-emerald-700">Mais Solicitado</span>
                      </>
                    )}
                  </div>
                  <h3 className="text-lg font-bold text-slate-900">{srv.name}</h3>
                  <p className="text-sm text-slate-600 leading-relaxed">{srv.description}</p>
                </div>

                <div className="flex flex-wrap sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0 pt-3 sm:pt-0 border-t sm:border-t-0 border-slate-100">
                  <div className="text-left sm:text-right">
                    <span className="text-[11px] text-slate-400 block">Investimento / Valor</span>
                    <span className="text-lg font-black text-slate-900 font-mono tabular-nums">
                      {srv.price}
                    </span>
                  </div>

                  <a
                    href={directWhatsAppHref || '#contato'}
                    target={directWhatsAppHref ? '_blank' : undefined}
                    rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
                    onClick={directWhatsAppHref ? handleTrackDirectWhatsAppClick : undefined}
                    className="w-full sm:w-auto text-center px-4 py-2.5 sm:py-2 rounded-lg bg-slate-900 hover:bg-[#FE3A18] text-white font-semibold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Chamar no WhatsApp
                  </a>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-4 min-w-0 space-y-6">
            <div className="p-5 sm:p-6 rounded-2xl bg-slate-50 border border-slate-200 space-y-5">
              <h3 className="text-base font-bold text-slate-900">
                Diferenciais e Comodidades no Local
              </h3>
              <ul className="space-y-3 text-sm text-slate-700">
                {business.amenities.map((amenity, i) => (
                  <li key={i} className="flex items-center gap-2.5">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{amenity}</span>
                  </li>
                ))}
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Atendimento via WhatsApp sem fila de espera</span>
                </li>
                <li className="flex items-center gap-2.5">
                  <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Orçamento transparente em {business.city} e região</span>
                </li>
              </ul>

              <div className="pt-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
                <div className="font-semibold text-slate-900">Especialidades Cadastradas:</div>
                <p className="leading-relaxed">{business.tags.join(' · ')}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= 4. PUBLIC PHOTO GALLERY ================= */}
      {galleryPhotos.length > 0 && (
        <section
          id="galeria"
          className="py-14 sm:py-20 bg-slate-50 border-y border-slate-200 px-4 sm:px-6 lg:px-8"
        >
          <div className="max-w-7xl mx-auto space-y-8 sm:space-y-10">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[#FE3A18]">
                  Portfólio Visual &amp; Estrutura Física
                </div>
                <h2 className="text-2xl sm:text-4xl font-black tracking-tight text-slate-900">
                  Galeria de Fotos — {business.name}
                </h2>
                <p className="text-slate-600 text-sm sm:text-base max-w-2xl">
                  Conheça de perto nossas instalações, equipe e padrão de entrega em{' '}
                  {business.neighborhood ? `${business.neighborhood}, ` : ''}
                  {business.city}.
                </p>
              </div>

              {galleryTags.length > 2 && (
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/80 rounded-xl max-w-full">
                  {galleryTags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => setSelectedGalleryFilter(tag)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedGalleryFilter === tag
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {filteredGallery.map((photo, idx) => (
                <div
                  key={photo.id}
                  onClick={() => setLightboxPhoto(photo)}
                  className={`group relative rounded-2xl overflow-hidden bg-slate-950 sm:bg-slate-200 border border-slate-200 cursor-pointer flex flex-col sm:block ${
                    idx === 0 && filteredGallery.length === 1
                      ? 'sm:col-span-2 lg:col-span-2 sm:h-80'
                      : 'sm:h-72'
                  }`}
                >
                  {photo.url?.trim() ? (
                    <img
                      src={photo.url.trim()}
                      alt={photo.caption}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-auto block sm:h-full sm:object-cover group-hover:scale-105 transition-transform duration-500"
                    />
                  ) : (
                    <div className="w-full h-48 sm:h-full bg-slate-800" />
                  )}
                  <div className="p-4 sm:p-5 sm:absolute sm:inset-0 bg-slate-950 sm:bg-transparent sm:bg-gradient-to-t sm:from-slate-950/85 sm:via-slate-950/20 sm:to-transparent opacity-100 sm:opacity-90 sm:group-hover:opacity-100 transition-opacity flex flex-col justify-end">
                    <div className="text-xs text-slate-300">
                      {photo.tag} · Clique para ampliar
                    </div>
                    <h3 className="text-sm sm:text-base font-bold text-white mt-0.5">
                      {photo.caption}
                    </h3>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* ================= 5. VERIFIED CONSUMER STAR RATINGS & REVIEWS ================= */}
      <BusinessReviewsSection
        business={business}
        availableServices={services.map((s) => s.name)}
        promoCode={promoEnabled ? promoCode : ''}
        onOpenContributorProfile={onOpenContributorProfile}
        onAggregateStatsChange={handleAggregateStatsChange}
        onRealReviewsChange={handleRealReviewsChange}
      />

      {/* ================= 6. DIRECT WHATSAPP CTA, FAQ & LOCATION ================= */}
      <section id="contato" className="py-14 sm:py-20 bg-slate-950 text-white px-4 sm:px-6 lg:px-8">
        <div
          id="orcamento"
          className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start"
        >
          <div className="lg:col-span-7 min-w-0 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-8 space-y-6">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-emerald-400">
                Atendimento Direto · {business.city} &amp; Região
              </div>
              <h2 className="text-2xl sm:text-3xl font-black text-white">
                Fale Direto com {business.name} no WhatsApp
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Clique no botão abaixo para abrir a conversa diretamente no WhatsApp da empresa com a saudação já preenchida, sem precisar preencher formulários ou informar e-mail.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="text-[11px] uppercase tracking-wider font-bold text-slate-400 block">
                    Canal Oficial Verificado
                  </span>
                  <span className="text-lg sm:text-xl font-black font-mono text-white tabular-nums">
                    {whatsappNumber || 'WhatsApp Comercial'}
                  </span>
                </div>
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
                  {responseTimeBadge}
                </span>
              </div>

              {promoEnabled && promoCode.trim() && (
                <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500/30 text-xs text-emerald-200">
                  Mencione o cupom{' '}
                  <strong className="font-mono text-emerald-300">{promoCode}</strong> ({promoDiscount}) na conversa pelo WhatsApp.
                </div>
              )}

              <a
                href={directWhatsAppHref || '#contato'}
                target={directWhatsAppHref ? '_blank' : undefined}
                rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
                onClick={directWhatsAppHref ? handleTrackDirectWhatsAppClick : undefined}
                className="w-full py-4 px-6 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm sm:text-base shadow-lg shadow-emerald-600/25 transition-all flex items-center justify-center gap-2.5 cursor-pointer"
              >
                <MessageSquare className="w-5 h-5 shrink-0" />
                <span>Chamar no WhatsApp Agora</span>
              </a>
            </div>
          </div>

          <div className="lg:col-span-5 min-w-0 space-y-8">
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 space-y-4">
              <h3 className="text-base font-bold text-white">
                Localização e Canais de Atendimento
              </h3>

              <div className="space-y-3 text-xs sm:text-sm text-slate-300">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-[#FE3A18] shrink-0 mt-1" />
                  <div>
                    <div className="font-semibold text-white">{business.address}</div>
                    <div className="text-slate-400">
                      {business.neighborhood ? `${business.neighborhood}, ` : ''}
                      {business.city} - {business.state || 'BR'}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="font-mono font-semibold text-white tabular-nums">
                    {whatsappNumber || 'Não informado'}
                  </span>
                </div>

                <div className="flex items-center gap-3">
                  <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Segunda a Sexta das 08:00 às {business.closingTime} · Sábados até 18:00
                  </span>
                </div>

                {cleanPublicWebsite && (
                  <div className="flex items-center gap-3">
                    <Globe className="w-4 h-4 text-sky-400 shrink-0" />
                    <a
                      href={cleanPublicWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sky-300 hover:text-sky-200 underline font-medium text-xs sm:text-sm flex items-center gap-1.5 truncate"
                    >
                      <span>{cleanPublicWebsite.replace(/^https?:\/\//i, '')}</span>
                      <ExternalLink className="w-3 h-3 shrink-0" />
                    </a>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-800 flex flex-col sm:flex-row gap-2">
                {cleanPublicWebsite && (
                  <a
                    href={cleanPublicWebsite}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-[#FE3A18]/20 hover:bg-[#FE3A18]/30 border border-[#FE3A18]/40 text-white font-semibold text-xs text-center flex items-center justify-center gap-1.5"
                    title="Acessar o site oficial da empresa em nova aba"
                  >
                    <Globe className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                    <span>Visitar Site Oficial</span>
                  </a>
                )}
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                    `${business.name} ${business.address}`
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs text-center flex items-center justify-center gap-1.5"
                >
                  <Navigation className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>Traçar Rota no Google Maps</span>
                </a>
                <button
                  type="button"
                  onClick={() => void handleShareBusinessProfile()}
                  aria-label="Copiar link do perfil"
                  className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-xs flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedProfileUrl ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                  )}
                  <span>{copiedProfileUrl ? 'Link copiado!' : 'Compartilhar Perfil'}</span>
                </button>
              </div>
            </div>

            <div className="space-y-3">
              <h3 className="text-base font-bold text-white">
                Perguntas Frequentes sobre {business.name}
              </h3>

              <div className="space-y-2.5">
                {faqs.map((faq) => {
                  const isOpen = openFaqId === faq.id;
                  return (
                    <div
                      key={faq.id}
                      className="rounded-xl bg-slate-900 border border-slate-800 overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => setOpenFaqId(isOpen ? null : faq.id)}
                        className="w-full p-4 text-left flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-white cursor-pointer"
                      >
                        <span>{faq.question}</span>
                        <ChevronDown
                          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                            isOpen ? 'rotate-180 text-[#FE3A18]' : ''
                          }`}
                        />
                      </button>
                      {isOpen && (
                        <div className="px-4 pb-4 text-xs text-slate-300 leading-relaxed border-t border-slate-800/80 pt-3">
                          {faq.answer}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ================= QUIET FOOTER ================= */}
      <footer className="bg-slate-950 text-slate-400 border-t border-slate-900 py-10 px-4 sm:px-6 lg:px-8 text-xs">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div>
            Página Oficial de <strong className="text-white">{business.name}</strong> no Diretório Comercial Guiaponto Brasil.
          </div>
          <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-6">
            <button
              type="button"
              onClick={onBackToDirectory}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Voltar ao Diretório
            </button>
            <button
              type="button"
              onClick={onBackToHome}
              className="hover:text-white transition-colors cursor-pointer"
            >
              Página Inicial Guiaponto
            </button>
          </div>
        </div>
      </footer>

      {/* ================= LIGHTBOX MODAL FOR GALLERY PHOTOS ================= */}
      <AnimatePresence>
        {lightboxPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxPhoto(null)}
            className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="max-w-4xl w-full max-h-[92dvh] my-auto bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-2xl flex flex-col"
            >
              <div className="relative h-[45dvh] sm:h-[60dvh] bg-black shrink-0 flex items-center justify-center">
                {lightboxPhoto.url?.trim() && (
                  <img
                    src={lightboxPhoto.url.trim()}
                    alt={lightboxPhoto.caption}
                    loading="lazy"
                    decoding="async"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                )}
                <button
                  type="button"
                  onClick={() => setLightboxPhoto(null)}
                  className="absolute top-3 right-3 sm:top-4 sm:right-4 p-2 rounded-full bg-black/60 text-white hover:bg-black cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4 text-white">
                <div className="min-w-0">
                  <span className="text-xs text-emerald-400 font-semibold">{lightboxPhoto.tag}</span>
                  <h4 className="text-sm font-bold">{lightboxPhoto.caption}</h4>
                </div>
                <a
                  href={directWhatsAppHref || '#contato'}
                  target={directWhatsAppHref ? '_blank' : undefined}
                  rel={directWhatsAppHref ? 'noopener noreferrer' : undefined}
                  onClick={() => {
                    setLightboxPhoto(null);
                    if (directWhatsAppHref) handleTrackDirectWhatsAppClick();
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 text-center"
                >
                  Chamar no WhatsApp
                </a>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
