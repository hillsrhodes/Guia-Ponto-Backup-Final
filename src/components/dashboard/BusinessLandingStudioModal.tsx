/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Globe,
  Loader2,
  Plus,
  Printer,
  QrCode,
  Save,
  ShieldCheck,
  Sparkles,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {
  buildFriendlyBusinessUrl,
  compressImageFileToDataUrl,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT,
  sanitizeSubcategoryForCategory,
} from '../../utils/businessUrl';
import {
  PRINCIPAL_KEYWORD_HELPER_TEXT,
  PRINCIPAL_KEYWORD_LABEL,
  isValidCatalogKeyword,
  resolveParentCategoryForKeywordFromStore,
  useCategoriesCatalog,
} from '../../services/categoriesStore';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';
import {
  getBusinessLandingConfigFromFirestore,
  saveBusinessLandingPageChanges,
} from '../../services/firestoreSyncService';
import { formatWhatsAppDisplay, pickPreferredWhatsApp } from '../../utils/whatsapp';

export interface LandingStudioServiceItem {
  id: string;
  name: string;
  description: string;
  price: string;
  highlight?: boolean;
}

export interface LandingStudioTargetBusiness {
  id: string;
  name: string;
  city: string;
  state?: string;
  neighborhood?: string;
  category: string;
  subcategory?: string;
  description?: string;
  whatsapp?: string;
  phone?: string;
  website?: string;
  image?: string;
  gallery?: string[];
  verified?: boolean;
  popularServices?: Array<{ name: string; price: string }>;
}

interface BusinessLandingStudioModalProps {
  isOpen: boolean;
  business: LandingStudioTargetBusiness | null;
  isDarkMode?: boolean;
  initialTab?: 'banner' | 'conversion' | 'qrcode';
  onClose: () => void;
  onSaved?: (updated: Partial<LandingStudioTargetBusiness>) => void;
  onNotify?: (message: string) => void;
}

const LANDING_CONFIG_STORAGE_PREFIX = 'guiaponto_landing_config_v1:';
const DEFAULT_PAYMENT_METHODS_TEXT =
  'Aceitamos PIX com desconto, cartões de crédito em até 12x e cartões de débito.';

interface SavedLandingConfig {
  bannerUrl?: string;
  galleryPhoto?: { id: string; url: string; caption: string; tag: string } | null;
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
  services?: LandingStudioServiceItem[];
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

function writeSavedLandingConfig(businessId: string, config: SavedLandingConfig): void {
  if (typeof window === 'undefined' || !businessId) return;
  try {
    window.localStorage.setItem(
      `${LANDING_CONFIG_STORAGE_PREFIX}${businessId}`,
      JSON.stringify(config)
    );
  } catch {
    // Non-fatal
  }
}

const PRESET_BANNERS = [
  {
    label: 'Arquitetura Comercial',
    url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1600&q=80',
  },
  {
    label: 'Gastronomia & Atendimento',
    url: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1600&q=80',
  },
  {
    label: 'Clínica & Saúde',
    url: 'https://images.unsplash.com/photo-1629909613654-28e377c37b09?auto=format&fit=crop&w=1600&q=80',
  },
  {
    label: 'Serviços & Performance',
    url: 'https://images.unsplash.com/photo-1486006920555-c77dce18193b?auto=format&fit=crop&w=1600&q=80',
  },
];

const QR_PLACEMENT_PRESETS = [
  {
    id: 'balcao_loja',
    label: 'Display de Balcão / Caixa',
    defaultCta: 'Escaneie no Balcão para Ver Nosso Perfil e Contato',
  },
  {
    id: 'mesa_cardapio',
    label: 'Prisma de Mesa / Catálogo',
    defaultCta: 'Acesse Nosso Catálogo e Serviços pelo Celular',
  },
  {
    id: 'vitrine_adesivo',
    label: 'Adesivo de Vitrine / Fachada',
    defaultCta: 'Aponte a Câmera para Ver Preços e Falar no WhatsApp',
  },
  {
    id: 'panfleto_cartao',
    label: 'Cartão de Visita / Panfleto',
    defaultCta: 'Conheça Nossa Estrutura e Avaliações Verificadas',
  },
  {
    id: 'sacola_delivery',
    label: 'Embalagem / Sacola Delivery',
    defaultCta: 'Acesse Nosso Atendimento VIP pelo QR Code',
  },
];

const QR_COLOR_SCHEMES = [
  { id: 'slate', label: 'Preto Executivo', dark: '#0F172A', light: '#FFFFFF' },
  { id: 'brand', label: 'Laranja Guiaponto', dark: '#FE3A18', light: '#FFFFFF' },
  { id: 'emerald', label: 'Verde Verificado', dark: '#047857', light: '#FFFFFF' },
  { id: 'navy', label: 'Azul Corporativo', dark: '#1E3A8A', light: '#FFFFFF' },
];

export const BusinessLandingStudioModal: React.FC<BusinessLandingStudioModalProps> = ({
  isOpen,
  business,
  isDarkMode = false,
  initialTab = 'banner',
  onClose,
  onSaved,
  onNotify,
}) => {
  const { categories: liveCategoriesCatalog } = useCategoriesCatalog();
  const [activeTab, setActiveTab] = useState<'banner' | 'conversion' | 'qrcode'>(initialTab);

  const [editedCategory, setEditedCategory] = useState('Serviços Profissionais & B2B');
  const [editedSubcategory, setEditedSubcategory] = useState('');
  const [bannerUrl, setBannerUrl] = useState('');
  const [customBannerInput, setCustomBannerInput] = useState('');
  const [heroHeadline, setHeroHeadline] = useState('');
  const [heroSubtitle, setHeroSubtitle] = useState('');
  const [primaryCtaLabel, setPrimaryCtaLabel] = useState('Chamar no WhatsApp');
  const [responseTimeBadge, setResponseTimeBadge] = useState('Resposta média em 4 minutos');
  const [editedWebsite, setEditedWebsite] = useState('');
  const [paymentMethodsText, setPaymentMethodsText] = useState(DEFAULT_PAYMENT_METHODS_TEXT);

  const [promoEnabled, setPromoEnabled] = useState(false);
  const [promoTitle, setPromoTitle] = useState('Condição Exclusiva para Clientes Guiaponto');
  const [promoDiscount, setPromoDiscount] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [promoValidity, setPromoValidity] = useState('');

  const [serviceName, setServiceName] = useState('');
  const [servicePrice, setServicePrice] = useState('');
  const [serviceDesc, setServiceDesc] = useState('');

  const [qrPlacement, setQrPlacement] = useState('balcao_loja');
  const [qrTargetAction, setQrTargetAction] = useState<'perfil' | 'cupom' | 'orcamento'>('perfil');
  const [qrColorId, setQrColorId] = useState('slate');
  const [qrCustomHeadline, setQrCustomHeadline] = useState(
    'Escaneie para Acessar Nosso Perfil Público Oficial'
  );
  const [qrIncludeCouponBadge, setQrIncludeCouponBadge] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [copiedQrLink, setCopiedQrLink] = useState(false);

  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const lastInitBusinessIdRef = useRef<string>('');

  useEffect(() => {
    if (!isOpen) {
      lastInitBusinessIdRef.current = '';
      return;
    }
    setActiveTab(initialTab);
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen || !business) return;
    if (lastInitBusinessIdRef.current === business.id) return;
    lastInitBusinessIdRef.current = business.id;

    const saved = readSavedLandingConfig(business.id);
    const baseCat = normalizeCategoryName(
      saved?.category || business.category || 'Serviços Profissionais & B2B'
    );
    const baseSub =
      sanitizeSubcategoryForCategory(
        baseCat,
        business.subcategory ?? saved?.subcategory,
        liveCategoriesCatalog
      ) || '';
    const neighborhood = business.neighborhood || '';
    const cityName = business.city || 'Brasil';

    setEditedCategory(baseCat);
    setEditedSubcategory(baseSub);
    setBannerUrl(
      business.image?.trim() ||
        saved?.bannerUrl?.trim() ||
        saved?.galleryPhoto?.url?.trim() ||
        ''
    );
    setHeroHeadline(
      saved?.heroHeadline ||
        `${business.name}: Referência em ${baseSub || baseCat} em ${cityName}`
    );
    setHeroSubtitle(
      saved?.heroSubtitle ||
        `${business.description || business.name} Atendimento prioritário para clientes de ${
          neighborhood ? `${neighborhood}, ` : ''
        }${cityName} e região.`
    );
    setPrimaryCtaLabel(saved?.primaryCtaLabel || 'Chamar no WhatsApp');
    setResponseTimeBadge(saved?.responseTimeBadge || 'Resposta média em 4 minutos');
    setEditedWebsite(
      normalizeOptionalWebsiteUrl(business.website || saved?.website) || ''
    );
    setPaymentMethodsText(saved?.paymentMethodsText?.trim() || DEFAULT_PAYMENT_METHODS_TEXT);

    const hasCoupon = Boolean(saved?.promoEnabled && saved?.promoCode?.trim());
    setPromoEnabled(hasCoupon);
    setPromoTitle(saved?.promoTitle || 'Condição Exclusiva para Clientes Guiaponto');
    setPromoDiscount(saved?.promoDiscount || '');
    setPromoCode(saved?.promoCode || '');
    setPromoValidity(saved?.promoValidity || '');
    setQrTargetAction(hasCoupon ? 'cupom' : 'perfil');
    setQrIncludeCouponBadge(hasCoupon);

    const firstService =
      Array.isArray(saved?.services) && saved.services.length > 0
        ? saved.services[0]
        : business.popularServices?.[0]
        ? {
            id: 'srv-1',
            name: business.popularServices[0].name,
            price: business.popularServices[0].price,
            description: `Atendimento completo com garantia de qualidade em ${cityName}.`,
          }
        : null;
    setServiceName(firstService?.name || '');
    setServicePrice(firstService?.price || '');
    setServiceDesc(firstService?.description || '');
    setErrorMsg(null);
    setFeedbackMsg(null);

    let cancelled = false;
    void getBusinessLandingConfigFromFirestore(business.id).then((remote) => {
      if (cancelled || !remote) return;
      if (remote.heroHeadline) setHeroHeadline(remote.heroHeadline);
      if (remote.heroSubtitle) setHeroSubtitle(remote.heroSubtitle);
      if (remote.primaryCtaLabel) setPrimaryCtaLabel(remote.primaryCtaLabel);
      if (remote.responseTimeBadge) setResponseTimeBadge(remote.responseTimeBadge);
      if (remote.paymentMethodsText !== undefined) {
        setPaymentMethodsText(remote.paymentMethodsText.trim() || DEFAULT_PAYMENT_METHODS_TEXT);
      }
      const hasRemoteCoupon = Boolean(remote.promoEnabled && remote.promoCode?.trim());
      setPromoEnabled(hasRemoteCoupon);
      if (remote.promoTitle !== undefined) setPromoTitle(remote.promoTitle);
      if (remote.promoDiscount !== undefined) setPromoDiscount(remote.promoDiscount);
      if (remote.promoCode !== undefined) setPromoCode(remote.promoCode);
      if (remote.promoValidity !== undefined) setPromoValidity(remote.promoValidity);
      setQrIncludeCouponBadge(hasRemoteCoupon);
      if (Array.isArray(remote.services) && remote.services.length > 0) {
        setServiceName(remote.services[0].name || '');
        setServicePrice(remote.services[0].price || '');
        setServiceDesc(remote.services[0].description || '');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, business, liveCategoriesCatalog]);

  const activeQrScheme = useMemo(
    () => QR_COLOR_SCHEMES.find((s) => s.id === qrColorId) || QR_COLOR_SCHEMES[0],
    [qrColorId]
  );

  const dynamicPublicProfileUrl = useMemo(() => {
    if (!business) return '';
    const origin =
      typeof window !== 'undefined'
        ? window.location.origin
        : 'https://www.guiaponto.com.br';
    const baseFriendlyUrl = buildFriendlyBusinessUrl(
      {
        city: business.city,
        category: editedCategory || business.category,
        subcategory: editedSubcategory || business.subcategory,
        name: business.name,
      },
      origin
    );
    const params = new URLSearchParams();
    params.set('utm_source', qrPlacement);
    params.set('utm_medium', 'qrcode_offline_guiaponto');
    if (qrTargetAction === 'cupom' && promoEnabled && promoCode.trim()) {
      params.set('cupom', promoCode.trim());
    }
    const hash = qrTargetAction === 'orcamento' ? '#orcamento' : '';
    return `${baseFriendlyUrl}?${params.toString()}${hash}`;
  }, [
    business,
    editedCategory,
    editedSubcategory,
    qrPlacement,
    qrTargetAction,
    promoEnabled,
    promoCode,
  ]);

  useEffect(() => {
    if (!isOpen || !dynamicPublicProfileUrl) return;
    let mounted = true;
    QRCode.toDataURL(dynamicPublicProfileUrl, {
      width: 520,
      margin: 2,
      errorCorrectionLevel: 'H',
      color: {
        dark: activeQrScheme.dark,
        light: activeQrScheme.light,
      },
    })
      .then((url) => {
        if (mounted) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [isOpen, dynamicPublicProfileUrl, activeQrScheme]);

  const whatsappDisplay = useMemo(() => {
    if (!business) return '';
    const pref = pickPreferredWhatsApp(business.whatsapp, business.phone);
    return pref ? formatWhatsAppDisplay(pref) || pref : '';
  }, [business]);

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('Selecione um arquivo de imagem válido (JPG, PNG ou WebP).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setErrorMsg('A imagem selecionada excede 8 MB.');
      return;
    }
    setIsUploadingPhoto(true);
    setErrorMsg(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 900,
        maxDataUrlChars: 175_000,
      });
      setBannerUrl(compressed);
      setFeedbackMsg('Nova foto carregada! Clique em "Salvar Alterações" para gravar.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Falha ao processar a imagem.');
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleSave = useCallback(async () => {
    if (!business || isSaving || isUploadingPhoto) return;
    setIsSaving(true);
    setErrorMsg(null);
    setFeedbackMsg(null);

    const trimmedKeyword = editedSubcategory.trim();
    if (!trimmedKeyword || !isValidCatalogKeyword(trimmedKeyword, liveCategoriesCatalog)) {
      setErrorMsg('Selecione uma palavra-chave oficial válida da lista antes de salvar.');
      setIsSaving(false);
      return;
    }

    const effectivePromoCode = promoEnabled ? promoCode.trim().toUpperCase() : '';
    const effectivePromoEnabled = Boolean(promoEnabled && effectivePromoCode.length > 0);
    if (promoEnabled && !effectivePromoCode) {
      setErrorMsg('Informe o código do cupom antes de salvar ou desative a oferta.');
      setIsSaving(false);
      return;
    }

    const cleanCategory = normalizeCategoryName(
      resolveParentCategoryForKeywordFromStore(trimmedKeyword, liveCategoriesCatalog) ||
        editedCategory ||
        business.category ||
        'Serviços Profissionais & B2B'
    );
    const cleanSubcategory =
      sanitizeSubcategoryForCategory(
        cleanCategory,
        trimmedKeyword,
        liveCategoriesCatalog
      ) || trimmedKeyword;

    const cleanPhoto = bannerUrl.trim();
    const servicesToSave: LandingStudioServiceItem[] = serviceName.trim()
      ? [
          {
            id: 'srv-1',
            name: serviceName.trim(),
            price: servicePrice.trim() || 'Sob consulta',
            description:
              serviceDesc.trim() ||
              `Serviço especializado realizado em ${business.city}.`,
            highlight: true,
          },
        ]
      : [];

    const effectivePaymentText =
      paymentMethodsText.trim() || DEFAULT_PAYMENT_METHODS_TEXT;
    const cleanWebsite = normalizeOptionalWebsiteUrl(editedWebsite) || undefined;
    const savedPhotoObj = cleanPhoto
      ? {
          id: 'photo-1',
          url: cleanPhoto,
          caption: `${business.name} — Foto Oficial`,
          tag: 'Estrutura',
        }
      : null;

    writeSavedLandingConfig(business.id, {
      bannerUrl: cleanPhoto,
      galleryPhoto: savedPhotoObj,
      category: cleanCategory,
      subcategory: cleanSubcategory,
      heroHeadline,
      heroSubtitle,
      primaryCtaLabel,
      responseTimeBadge,
      website: cleanWebsite,
      promoEnabled: effectivePromoEnabled,
      promoTitle,
      promoDiscount: effectivePromoEnabled ? promoDiscount.trim() : '',
      promoCode: effectivePromoCode,
      promoValidity: effectivePromoEnabled ? promoValidity.trim() : '',
      paymentMethodsText: effectivePaymentText,
      services: servicesToSave,
    });

    try {
      const result = await saveBusinessLandingPageChanges({
        businessId: business.id,
        businessName: business.name,
        image: cleanPhoto,
        gallery: cleanPhoto ? [cleanPhoto] : [],
        category: cleanCategory,
        subcategory: cleanSubcategory,
        description: heroSubtitle.trim().length >= 5 ? heroSubtitle.trim() : undefined,
        whatsapp: whatsappDisplay,
        website: cleanWebsite,
        landingConfig: {
          heroHeadline,
          heroSubtitle,
          primaryCtaLabel,
          responseTimeBadge,
          promoEnabled: effectivePromoEnabled,
          promoTitle,
          promoDiscount: effectivePromoEnabled ? promoDiscount.trim() : '',
          promoCode: effectivePromoCode,
          promoValidity: effectivePromoEnabled ? promoValidity.trim() : '',
          paymentMethodsText: effectivePaymentText,
          services: servicesToSave,
        },
      });

      onSaved?.({
        category: result.finalCategory || cleanCategory,
        subcategory:
          result.finalSubcategory !== undefined ? result.finalSubcategory : cleanSubcategory,
        website: cleanWebsite,
        image: result.finalImage,
        gallery: result.finalGallery,
        popularServices: servicesToSave.map((s) => ({ name: s.name, price: s.price })),
      });
      const msg = 'Página pública e configurações salvas com sucesso!';
      setFeedbackMsg(msg);
      onNotify?.(msg);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar as alterações da página pública.'
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    business,
    isSaving,
    isUploadingPhoto,
    editedSubcategory,
    editedCategory,
    liveCategoriesCatalog,
    promoEnabled,
    promoCode,
    promoTitle,
    promoDiscount,
    promoValidity,
    bannerUrl,
    serviceName,
    servicePrice,
    serviceDesc,
    paymentMethodsText,
    editedWebsite,
    heroHeadline,
    heroSubtitle,
    primaryCtaLabel,
    responseTimeBadge,
    whatsappDisplay,
    onSaved,
    onNotify,
  ]);

  const handleDownloadQrOnly = () => {
    if (!qrDataUrl || !business) return;
    const link = document.createElement('a');
    link.download = `qrcode-${business.id}-${qrPlacement}-guiaponto.png`;
    link.href = qrDataUrl;
    link.click();
    setFeedbackMsg(`QR Code de ${business.name} baixado em alta resolução!`);
  };

  const handleDownloadPrintableStandee = () => {
    if (!qrDataUrl || !business) return;
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 1200;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const qrImg = new Image();
    qrImg.onload = () => {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#FE3A18';
      ctx.fillRect(0, 0, canvas.width, 18);
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.roundRect(60, 70, 780, 1020, 32);
      ctx.fill();

      ctx.fillStyle = business.verified ? '#047857' : '#475569';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      const areaLabel = (business.neighborhood || business.city || 'BRASIL').toUpperCase();
      ctx.fillText(
        business.verified
          ? `✓ EMPRESA VERIFICADA GUIAPONTO · ${areaLabel}`
          : `CADASTRO OFICIAL GUIAPONTO · ${areaLabel}`,
        canvas.width / 2,
        140
      );

      ctx.fillStyle = '#0F172A';
      ctx.font = '900 40px sans-serif';
      ctx.fillText(business.name.slice(0, 34), canvas.width / 2, 205);

      ctx.fillStyle = '#64748B';
      ctx.font = '600 22px sans-serif';
      ctx.fillText(
        `${editedSubcategory || editedCategory || business.category} · ${business.city} - ${
          business.state || 'BR'
        }`,
        canvas.width / 2,
        245
      );

      ctx.fillStyle = '#FE3A18';
      ctx.font = 'bold 26px sans-serif';
      ctx.fillText(qrCustomHeadline.slice(0, 48), canvas.width / 2, 310);

      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 4;
      ctx.strokeRect(220, 350, 460, 460);
      ctx.drawImage(qrImg, 235, 365, 430, 430);

      if (qrIncludeCouponBadge && promoEnabled && promoCode.trim()) {
        ctx.fillStyle = '#ECFDF5';
        ctx.fillRect(160, 845, 580, 85);
        ctx.strokeStyle = '#10B981';
        ctx.lineWidth = 2;
        ctx.strokeRect(160, 845, 580, 85);
        ctx.fillStyle = '#065F46';
        ctx.font = 'bold 24px monospace';
        ctx.fillText(
          `CUPOM ATIVO: ${promoCode} (${promoDiscount.slice(0, 26)})`,
          canvas.width / 2,
          896
        );
      }

      ctx.fillStyle = '#334155';
      ctx.font = '600 22px sans-serif';
      ctx.fillText(
        'Aponte a câmera do celular para acessar nosso perfil público oficial',
        canvas.width / 2,
        995
      );
      ctx.fillStyle = '#94A3B8';
      ctx.font = '500 18px monospace';
      ctx.fillText(`Guiaponto Brasil · ${whatsappDisplay}`, canvas.width / 2, 1045);

      const link = document.createElement('a');
      link.download = `placa-qr-${business.id}-guiaponto.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      setFeedbackMsg('Placa de Balcão pronta para impressão baixada com sucesso!');
    };
    qrImg.src = qrDataUrl;
  };

  if (!isOpen || !business) return null;

  const surfaceCls = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const cardCls = isDarkMode
    ? 'bg-slate-950/70 border-slate-800'
    : 'bg-slate-50 border-slate-200';
  const inputCls = isDarkMode
    ? 'w-full px-3.5 py-2.5 rounded-xl border border-slate-700 bg-slate-950 text-sm text-white focus:outline-none focus:border-[#FE3A18]'
    : 'w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18]';
  const labelCls = `block text-xs font-bold mb-1 ${
    isDarkMode ? 'text-slate-300' : 'text-slate-700'
  }`;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={`Personalizar Página Pública e QR Code — ${business.name}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full max-w-4xl max-h-[92dvh] my-auto rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${surfaceCls}`}
      >
        {/* Header */}
        <div
          className={`px-5 py-4 border-b flex items-center justify-between gap-3 shrink-0 ${
            isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <div className="min-w-0">
            <h3 className="text-base sm:text-lg font-black flex items-center gap-2 truncate">
              <Sparkles className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <span className="truncate">Personalizar Página Pública &amp; QR Code</span>
            </h3>
            <p className={`text-xs truncate ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
              {business.name} · Gestão exclusiva no painel autenticado
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Sub-tabs */}
        <div
          className={`px-5 py-3 border-b flex items-center gap-2 overflow-x-auto shrink-0 ${
            isDarkMode ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          <button
            type="button"
            onClick={() => setActiveTab('banner')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'banner'
                ? 'bg-[#FE3A18] text-white'
                : isDarkMode
                ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Edit3 className="w-3.5 h-3.5" />
            <span>1. Banner &amp; Textos</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('conversion')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'conversion'
                ? 'bg-[#FE3A18] text-white'
                : isDarkMode
                ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Tag className="w-3.5 h-3.5" />
            <span>2. Cupom &amp; Serviço em Destaque</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('qrcode')}
            className={`px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap cursor-pointer inline-flex items-center gap-1.5 ${
              activeTab === 'qrcode'
                ? 'bg-[#FE3A18] text-white'
                : isDarkMode
                ? 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>3. QR Code &amp; Placa de Balcão</span>
          </button>
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-semibold flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {feedbackMsg && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedbackMsg}</span>
            </div>
          )}

          {activeTab === 'banner' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <div className={`lg:col-span-7 p-4 rounded-2xl border space-y-3.5 ${cardCls}`}>
                <KeywordAutocompleteInput
                  id="studio-modal-keyword"
                  label={PRINCIPAL_KEYWORD_LABEL}
                  helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                  value={editedSubcategory}
                  allowCustom={false}
                  showCategoryBadge={false}
                  required
                  isDarkMode={isDarkMode}
                  onChange={(kw, parentCat) => {
                    setEditedSubcategory(kw);
                    const resolved =
                      parentCat ||
                      resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog);
                    if (resolved) setEditedCategory(normalizeCategoryName(resolved));
                  }}
                />

                <div>
                  <label className={labelCls}>Título Principal da Página</label>
                  <input
                    type="text"
                    value={heroHeadline}
                    onChange={(e) => setHeroHeadline(e.target.value)}
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className={labelCls}>Subtítulo / Proposta de Valor</label>
                  <textarea
                    rows={3}
                    value={heroSubtitle}
                    onChange={(e) => setHeroSubtitle(e.target.value)}
                    className={inputCls}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Texto do Botão WhatsApp</label>
                    <input
                      type="text"
                      value={primaryCtaLabel}
                      onChange={(e) => setPrimaryCtaLabel(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Selo de Tempo de Resposta</label>
                    <input
                      type="text"
                      value={responseTimeBadge}
                      onChange={(e) => setResponseTimeBadge(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Site ou Link Oficial (opcional)</label>
                  <div className="relative">
                    <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="url"
                      value={editedWebsite}
                      onChange={(e) => setEditedWebsite(e.target.value)}
                      placeholder="https://suaempresa.com.br"
                      className={`${inputCls} pl-9`}
                    />
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Formas de Pagamento Aceitas (FAQ)</label>
                  <textarea
                    rows={2}
                    value={paymentMethodsText}
                    onChange={(e) => setPaymentMethodsText(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div className={`lg:col-span-5 p-4 rounded-2xl border space-y-3.5 ${cardCls}`}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold">Foto Principal / Banner</span>
                  <span className="text-[11px] text-slate-400">
                    {bannerUrl.trim() ? '1/1 foto' : '0/1 foto'}
                  </span>
                </div>

                {bannerUrl.trim() && (
                  <div className="relative h-32 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700">
                    <img
                      src={bannerUrl.trim()}
                      alt={business.name}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <button
                      type="button"
                      onClick={() => setBannerUrl('')}
                      className="absolute top-2 right-2 p-1.5 rounded-lg bg-rose-600 text-white cursor-pointer"
                      title="Remover foto"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                <p className="text-[11px] text-slate-500">
                  {RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT}
                </p>

                <label className="w-full py-2.5 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs cursor-pointer flex items-center justify-center gap-2">
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>
                    {isUploadingPhoto ? 'Processando...' : 'Enviar Foto do Dispositivo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={isUploadingPhoto}
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="hidden"
                  />
                </label>

                <div className="flex gap-2">
                  <input
                    type="url"
                    placeholder="Ou cole a URL da foto..."
                    value={customBannerInput}
                    onChange={(e) => setCustomBannerInput(e.target.value)}
                    className={`${inputCls} text-xs py-2`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const trimmed = customBannerInput.trim();
                      if (!trimmed) return;
                      if (!/^https?:\/\//i.test(trimmed) && !/^data:image\//i.test(trimmed)) {
                        setErrorMsg('Informe uma URL válida (https://...).');
                        return;
                      }
                      setBannerUrl(trimmed);
                      setCustomBannerInput('');
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    Aplicar
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {PRESET_BANNERS.map((p, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setBannerUrl(p.url)}
                      className={`p-1.5 rounded-xl border text-left flex items-center gap-2 text-[11px] font-semibold cursor-pointer ${
                        isDarkMode
                          ? 'border-slate-700 hover:bg-slate-800'
                          : 'border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      <img
                        src={p.url}
                        alt={p.label}
                        className="w-8 h-6 rounded object-cover shrink-0"
                      />
                      <span className="truncate">{p.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'conversion' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div className={`p-4 rounded-2xl border space-y-4 ${cardCls}`}>
                <div className="flex items-center justify-between gap-2">
                  <h4 className="text-sm font-black">Cupom Promocional na Página</h4>
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={promoEnabled}
                      onChange={(e) => setPromoEnabled(e.target.checked)}
                      className="accent-[#FE3A18]"
                    />
                    <span>Ativar cupom</span>
                  </label>
                </div>

                {!promoEnabled ? (
                  <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
                    <p className="text-xs text-slate-500">
                      Nenhum cupom ativo na página pública desta unidade.
                    </p>
                    <button
                      type="button"
                      onClick={() => setPromoEnabled(true)}
                      className="px-3 py-1.5 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5 text-[#FE3A18]" />
                      <span>Criar Cupom</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <div>
                      <label className={labelCls}>Benefício / Desconto</label>
                      <input
                        type="text"
                        value={promoDiscount}
                        onChange={(e) => setPromoDiscount(e.target.value)}
                        placeholder="Ex: 15% OFF ou Avaliação Cortesia"
                        className={inputCls}
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className={labelCls}>Código do Cupom</label>
                        <input
                          type="text"
                          value={promoCode}
                          onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                          placeholder="GUIAPONTO15"
                          className={`${inputCls} font-mono`}
                        />
                      </div>
                      <div>
                        <label className={labelCls}>Validade</label>
                        <input
                          type="text"
                          value={promoValidity}
                          onChange={(e) => setPromoValidity(e.target.value)}
                          placeholder="Válido esta semana"
                          className={inputCls}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className={`p-4 rounded-2xl border space-y-3.5 ${cardCls}`}>
                <h4 className="text-sm font-black">Serviço / Produto em Destaque</h4>
                <div>
                  <label className={labelCls}>Nome do Serviço</label>
                  <input
                    type="text"
                    value={serviceName}
                    onChange={(e) => setServiceName(e.target.value)}
                    placeholder="Ex: Inspeção Subaquática Completa"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Valor de Referência</label>
                  <input
                    type="text"
                    value={servicePrice}
                    onChange={(e) => setServicePrice(e.target.value)}
                    placeholder="Ex: Sob consulta ou R$ 250,00"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label className={labelCls}>Descrição Curta</label>
                  <textarea
                    rows={2}
                    value={serviceDesc}
                    onChange={(e) => setServiceDesc(e.target.value)}
                    placeholder="Descreva o diferencial deste atendimento..."
                    className={inputCls}
                  />
                </div>
              </div>
            </div>
          )}

          {activeTab === 'qrcode' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className={`lg:col-span-7 p-4 rounded-2xl border space-y-4 ${cardCls}`}>
                <div>
                  <label className={labelCls}>Local de Uso do QR Code</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {QR_PLACEMENT_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setQrPlacement(preset.id);
                          setQrCustomHeadline(preset.defaultCta);
                        }}
                        className={`p-2.5 rounded-xl border text-left text-xs font-bold flex items-center justify-between cursor-pointer ${
                          qrPlacement === preset.id
                            ? 'bg-[#FE3A18]/10 border-[#FE3A18] text-[#FE3A18]'
                            : isDarkMode
                            ? 'border-slate-800 text-slate-300'
                            : 'border-slate-200 text-slate-700'
                        }`}
                      >
                        <span className="truncate">{preset.label}</span>
                        {qrPlacement === preset.id && <Check className="w-3.5 h-3.5 shrink-0" />}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className={labelCls}>Frase na Placa Impressa</label>
                    <input
                      type="text"
                      value={qrCustomHeadline}
                      onChange={(e) => setQrCustomHeadline(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Cor do QR Code</label>
                    <select
                      value={qrColorId}
                      onChange={(e) => setQrColorId(e.target.value)}
                      className={inputCls}
                    >
                      {QR_COLOR_SCHEMES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={dynamicPublicProfileUrl}
                    className={`${inputCls} flex-1 min-w-0 font-mono text-xs`}
                  />
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard.writeText(dynamicPublicProfileUrl);
                      setCopiedQrLink(true);
                      setTimeout(() => setCopiedQrLink(false), 2500);
                    }}
                    className="px-3.5 py-2.5 rounded-xl bg-slate-900 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>{copiedQrLink ? 'Copiado!' : 'Copiar Link'}</span>
                  </button>
                </div>

                <div className="flex flex-wrap gap-2.5">
                  <button
                    type="button"
                    onClick={handleDownloadPrintableStandee}
                    className="px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Printer className="w-4 h-4" />
                    <span>Baixar Placa Pronta (PNG)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadQrOnly}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-emerald-400" />
                    <span>Baixar Apenas QR Code</span>
                  </button>
                </div>
              </div>

              <div className="lg:col-span-5 flex justify-center">
                <div className="w-full max-w-xs bg-white text-slate-900 rounded-2xl p-5 shadow-xl border-t-8 border-[#FE3A18] space-y-3 text-center border border-slate-200">
                  <div className="text-[10px] font-bold flex items-center justify-center gap-1 text-emerald-700">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>
                      {business.verified
                        ? 'EMPRESA VERIFICADA GUIAPONTO'
                        : 'CADASTRO OFICIAL GUIAPONTO'}
                    </span>
                  </div>
                  <div>
                    <h4 className="text-base font-black text-slate-900">{business.name}</h4>
                    <p className="text-[11px] text-slate-500">
                      {editedSubcategory || editedCategory} · {business.city}
                    </p>
                  </div>
                  <div className="text-xs font-bold text-[#FE3A18]">{qrCustomHeadline}</div>
                  <div className="mx-auto w-40 h-40 p-2 rounded-xl border border-slate-200 flex items-center justify-center bg-white">
                    {qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt={`QR Code ${business.name}`}
                        className="w-full h-full object-contain"
                      />
                    ) : (
                      <span className="text-xs text-slate-400">Gerando...</span>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className={`px-5 py-4 border-t flex items-center justify-end gap-3 shrink-0 ${
            isDarkMode ? 'border-slate-800 bg-slate-950/60' : 'border-slate-200 bg-slate-50'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            className={`px-4 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
              isDarkMode
                ? 'border-slate-700 text-slate-200 hover:bg-slate-800'
                : 'border-slate-200 text-slate-700 hover:bg-slate-100'
            }`}
          >
            Fechar
          </button>
          <button
            type="button"
            disabled={isSaving || isUploadingPhoto}
            onClick={() => void handleSave()}
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-extrabold inline-flex items-center gap-2 cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{isSaving ? 'Salvando...' : 'Salvar Alterações'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
