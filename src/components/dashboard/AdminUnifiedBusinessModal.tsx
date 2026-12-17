/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileEdit,
  Globe,
  Image as ImageIcon,
  Images,
  Loader2,
  Lock,
  Mail,
  PauseCircle,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  getOwnerPrivateEmail,
  readLocalBusinessesRegistry,
  saveBusinessToFirestore,
  updateBusinessAsAdmin,
} from '../../services/firestoreSyncService';
import {
  PRINCIPAL_KEYWORD_HELPER_TEXT,
  PRINCIPAL_KEYWORD_LABEL,
  isValidCatalogKeyword,
  resolveParentCategoryForKeywordFromStore,
  useCategoriesCatalog,
} from '../../services/categoriesStore';
import {
  RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT,
  UnifiedBusinessStatus,
  buildFriendlyBusinessPath,
  compressImageFileToDataUrl,
  getUnifiedFichaStatus,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  normalizeUnifiedBusinessStatus,
  sanitizeSubcategoryForCategory,
} from '../../utils/businessUrl';
import {
  EMPTY_PHYSICAL_ADDRESS,
  PhysicalAddressFieldsValue,
  formatCityUf,
  formatFullPhysicalAddress,
  parseLegacyPhysicalAddress,
  validatePhysicalAddress,
} from '../../utils/cepLookup';
import { CepAddressFields } from '../ui/CepAddressFields';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';
import type { AdminManagedAd } from './AdminAdsManagerSection';
import type { AdminManagedBusiness } from './MasterAdminPanelSPA';

export interface AdminUnifiedBusinessSavePayload {
  business: AdminManagedBusiness;
  ad?: AdminManagedAd | null;
  isNewAd?: boolean;
}

interface AdminUnifiedBusinessModalProps {
  isOpen: boolean;
  business: AdminManagedBusiness | null;
  linkedAd?: AdminManagedAd | null;
  mode?: 'admin' | 'owner';
  isDarkMode?: boolean;
  userPlan?: 'gratuito' | 'premium' | 'enterprise';
  onClose: () => void;
  onSaved: (result: AdminUnifiedBusinessSavePayload) => void;
  onNotify: (message: string) => void;
  onDeleteBusiness?: (businessId: string, businessName?: string) => Promise<void> | void;
}

const ADMIN_STATUS_OPTIONS: Array<{ value: UnifiedBusinessStatus; label: string }> = [
  { value: 'draft', label: 'Rascunho' },
  { value: 'pending_review', label: 'Aguardando verificação' },
  { value: 'active', label: 'Publicada' },
  { value: 'paused', label: 'Pausada' },
  { value: 'suspended', label: 'Suspensa' },
];

export const AdminUnifiedBusinessModal: React.FC<AdminUnifiedBusinessModalProps> = ({
  isOpen,
  business,
  linkedAd = null,
  mode = 'admin',
  isDarkMode = false,
  userPlan,
  onClose,
  onSaved,
  onNotify,
  onDeleteBusiness,
}) => {
  const isOwnerMode = mode === 'owner';
  const { categories: liveCategoriesCatalog, categoryNames } = useCategoriesCatalog();

  const [confirmDeleteBusiness, setConfirmDeleteBusiness] = useState(false);
  const [isDeletingBusiness, setIsDeletingBusiness] = useState(false);

  // Unified unit ficha fields (1 unit = 1 ficha = 1 exclusive URL)
  const [formName, setFormName] = useState('');
  const [formUnitLabel, setFormUnitLabel] = useState('');
  const [formOwnerName, setFormOwnerName] = useState('');
  const [formCnpj, setFormCnpj] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [isLoadingLoginEmail, setIsLoadingLoginEmail] = useState(false);
  const [formAlertEmail, setFormAlertEmail] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState('');
  const [physicalAddress, setPhysicalAddress] =
    useState<PhysicalAddressFieldsValue>(EMPTY_PHYSICAL_ADDRESS);
  const [formWebsite, setFormWebsite] = useState('');
  const [formCategory, setFormCategory] = useState(
    categoryNames[0] || 'Serviços Profissionais & B2B'
  );
  const [formSubcategory, setFormSubcategory] = useState('');
  const [formPlan, setFormPlan] = useState<'Gratuito' | 'Pro' | 'Agência'>('Gratuito');

  // Decoupled verification + status (pause NEVER clears verified)
  const [formVerified, setFormVerified] = useState(false);
  const [formStatus, setFormStatus] = useState<UnifiedBusinessStatus>('pending_review');
  const [formFeatured, setFormFeatured] = useState(false);

  const [formDescription, setFormDescription] = useState('');
  const [formImage, setFormImage] = useState('');
  const [formGallery, setFormGallery] = useState<string[]>([]);
  const [newGalleryUrl, setNewGalleryUrl] = useState('');

  const [photoError, setPhotoError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const mainPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const lastInitKeyRef = useRef<string>('');

  // Stabilized initialization: only reset form state when opening a different ficha
  useEffect(() => {
    if (!isOpen || !business) {
      lastInitKeyRef.current = '';
      return;
    }
    const initKey = `${mode}:${business.id}`;
    if (lastInitKeyRef.current === initKey) return;
    lastInitKeyRef.current = initKey;

    const rawKeyword = (business.subcategory || linkedAd?.subcategory || '').trim();
    const silentCat = normalizeCategoryName(
      (rawKeyword
        ? resolveParentCategoryForKeywordFromStore(rawKeyword, liveCategoriesCatalog)
        : '') ||
        business.category ||
        linkedAd?.category ||
        categoryNames[0] ||
        'Serviços Profissionais & B2B'
    );
    const resolvedSub =
      (isValidCatalogKeyword(rawKeyword, liveCategoriesCatalog)
        ? rawKeyword
        : sanitizeSubcategoryForCategory(silentCat, rawKeyword, liveCategoriesCatalog)) || '';

    const bizPhoto = business.image?.trim() || '';
    const adPhoto = linkedAd?.image?.trim() || '';
    const mergedPhoto = bizPhoto || adPhoto;

    const bizGallery = Array.isArray(business.gallery) ? business.gallery.filter(Boolean) : [];
    const adGallery = Array.isArray(linkedAd?.gallery) ? linkedAd.gallery.filter(Boolean) : [];
    const mergedGallery = bizGallery.length > 0 ? bizGallery : adGallery;

    const parsedAddress = parseLegacyPhysicalAddress(
      business.address,
      business.city || linkedAd?.city,
      business.neighborhood
    );
    const initialAddress: PhysicalAddressFieldsValue = {
      cep: String(business.cep || parsedAddress.cep || '').trim(),
      logradouro: String(business.logradouro || parsedAddress.logradouro || '').trim(),
      numero: String(business.numero || parsedAddress.numero || '').trim(),
      complemento: String(business.complemento || parsedAddress.complemento || '').trim(),
      bairro: String(business.bairro || business.neighborhood || parsedAddress.bairro || '').trim(),
      cidade: String(parsedAddress.cidade || '').trim(),
      uf: String(business.uf || parsedAddress.uf || '').trim().toUpperCase(),
    };

    const rawAlertEmail = String(business.alertEmail || business.email || '').trim();
    const cleanAlertInitial =
      rawAlertEmail && !/^contato@(empresa|guiaponto|negocio)\.com\.br$/i.test(rawAlertEmail)
        ? rawAlertEmail
        : '';

    const resolvedOwnerPlan: 'Gratuito' | 'Pro' | 'Agência' =
      userPlan === 'enterprise'
        ? 'Agência'
        : userPlan === 'premium'
        ? 'Pro'
        : business.plan || 'Gratuito';

    const initialVerified =
      typeof business.verified === 'boolean'
        ? business.verified
        : business.status === 'Verificado';

    const initialRawStatus = business.rawStatus
      ? normalizeUnifiedBusinessStatus(business.rawStatus, initialVerified)
      : business.status === 'Suspenso'
      ? 'suspended'
      : business.status === 'Pausado'
      ? 'paused'
      : initialVerified
      ? 'active'
      : 'pending_review';

    setFormName(business.name || '');
    setFormUnitLabel(business.unitLabel || '');
    setFormOwnerName(business.ownerName || 'Responsável');
    setFormCnpj(
      business.cnpj && business.cnpj !== 'Cadastro PF/MEI' ? business.cnpj : ''
    );
    setLoginEmail(
      business.email && !/^contato@(empresa|guiaponto|negocio)\.com\.br$/i.test(business.email)
        ? business.email
        : ''
    );
    setFormAlertEmail(cleanAlertInitial);
    setFormWhatsapp(business.whatsapp || linkedAd?.whatsapp || '');
    setPhysicalAddress(initialAddress);
    setFormWebsite(
      normalizeOptionalWebsiteUrl(business.website || linkedAd?.website || '') || ''
    );
    setFormCategory(silentCat);
    setFormSubcategory(resolvedSub);
    setFormPlan(resolvedOwnerPlan);
    setFormVerified(initialVerified);
    setFormStatus(initialRawStatus);
    setFormFeatured(Boolean(business.featuredInNeighborhood ?? linkedAd?.featured));

    setFormDescription(
      business.description ||
        linkedAd?.description ||
        `Ficha oficial de ${business.name} em ${business.city || 'sua cidade'} no Guiaponto.`
    );
    setFormImage(mergedPhoto);
    setFormGallery(mergedGallery);
    setNewGalleryUrl('');
    setConfirmDeleteBusiness(false);
    setPhotoError(null);
    setModalError(null);
  }, [isOpen, business, linkedAd, mode, userPlan, categoryNames, liveCategoriesCatalog]);

  // Fetch read-only E-mail de Login from Firebase Auth / users/{ownerId}/private/info
  useEffect(() => {
    if (!isOpen || !business) return;
    let cancelled = false;
    setIsLoadingLoginEmail(true);
    void getOwnerPrivateEmail(business.ownerId)
      .then((privateEmail) => {
        if (cancelled) return;
        const cleaned = String(privateEmail || '').trim();
        if (cleaned) {
          setLoginEmail(cleaned);
          setFormAlertEmail((prev) => prev || cleaned);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setIsLoadingLoginEmail(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, business]);

  const isPaidPlan = formPlan === 'Pro' || formPlan === 'Agência';

  const resolvedFormCity = useMemo(
    () => formatCityUf(physicalAddress.cidade, physicalAddress.uf) || business?.city || '',
    [physicalAddress.cidade, physicalAddress.uf, business?.city]
  );

  const fullFormattedAddress = useMemo(
    () => formatFullPhysicalAddress(physicalAddress) || business?.address || resolvedFormCity,
    [physicalAddress, business?.address, resolvedFormCity]
  );

  const publicPagePath = useMemo(() => {
    if (!business) return '/';
    return buildFriendlyBusinessPath({
      publicPath: business.publicPath,
      city: resolvedFormCity || business.city,
      category: formCategory || business.category,
      subcategory: formSubcategory || business.subcategory,
      name: formName || business.name,
      unitLabel: formUnitLabel || business.unitLabel,
    });
  }, [business, resolvedFormCity, formCategory, formSubcategory, formName, formUnitLabel]);

  const statusMeta = useMemo(
    () => getUnifiedFichaStatus({ status: formStatus, verified: formVerified }),
    [formStatus, formVerified]
  );

  if (!isOpen || !business) return null;

  const surfaceBg = isDarkMode
    ? 'bg-slate-900 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200 text-slate-900';
  const headerBg = isDarkMode
    ? 'bg-slate-950/80 border-slate-800'
    : 'bg-slate-50/70 border-slate-200';
  const cardBg = isDarkMode
    ? 'bg-slate-800/60 border-slate-700'
    : 'bg-slate-50 border-slate-200';
  const labelCls = `block text-xs font-bold mb-1 ${
    isDarkMode ? 'text-slate-300' : 'text-slate-700'
  }`;
  const inputCls = `w-full px-3.5 py-2 rounded-xl border text-sm focus:outline-none focus:border-[#FE3A18] ${
    isDarkMode
      ? 'border-slate-700 bg-slate-800 text-slate-100 placeholder:text-slate-500'
      : 'border-slate-300 bg-white text-slate-900 placeholder:text-slate-400'
  }`;

  const handleMainPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPhotoError('Selecione uma imagem válida (JPG, PNG, WebP ou GIF).');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setPhotoError('A imagem deve ter no máximo 8 MB.');
      return;
    }
    setPhotoError(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 1280,
        maxDataUrlChars: 185_000,
      });
      if (!compressed || compressed.length > 195_000) {
        setPhotoError('Imagem muito grande após compressão. Tente um arquivo menor.');
        return;
      }
      setFormImage(compressed);
    } catch {
      setPhotoError('Erro ao processar a foto principal.');
    }
  };

  const handleGalleryPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!isPaidPlan) {
      setPhotoError('A galeria de fotos (até 6 fotos) é exclusiva dos planos Pro e Agência.');
      return;
    }
    if (!file) return;
    if (formGallery.length >= 6) {
      setPhotoError('A galeria suporta no máximo 6 fotos por ficha.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setPhotoError('Selecione uma imagem válida para a galeria.');
      return;
    }
    setPhotoError(null);
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 640,
        maxDataUrlChars: 95_000,
      });
      if (!compressed || compressed.length > 110_000) {
        setPhotoError('Foto da galeria muito grande após compressão. Tente uma imagem menor.');
        return;
      }
      setFormGallery((prev) => [...prev, compressed].slice(0, 6));
    } catch {
      setPhotoError('Erro ao processar a foto da galeria.');
    }
  };

  const handleAddGalleryUrl = () => {
    if (!isPaidPlan) {
      setPhotoError('A galeria de fotos (até 6 fotos) é exclusiva dos planos Pro e Agência.');
      return;
    }
    const clean = newGalleryUrl.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) {
      setPhotoError('Informe uma URL válida começando com https:// ou http://.');
      return;
    }
    if (formGallery.length >= 6) {
      setPhotoError('A galeria suporta no máximo 6 fotos por ficha.');
      return;
    }
    setPhotoError(null);
    setFormGallery((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 6)));
    setNewGalleryUrl('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    if (isOwnerMode && formStatus === 'suspended') {
      setModalError('Esta unidade está suspensa pelo administrador e não pode ser editada.');
      return;
    }

    const cleanName = formName.trim();
    const cleanUnitLabel = formUnitLabel.trim();
    const cleanAlertEmail = formAlertEmail.trim().toLowerCase();
    const cleanSubcategory = formSubcategory.trim();
    const cleanOwnerName = formOwnerName.trim() || 'Responsável';
    const cleanCnpj = formCnpj.trim();
    const cleanWhatsapp = formWhatsapp.trim();
    const cleanImage = formImage.trim();
    const cleanGallery = isPaidPlan
      ? formGallery.map((g) => g.trim()).filter(Boolean).slice(0, 6)
      : undefined;

    if (cleanName.length < 2) {
      setModalError('Informe o nome comercial da unidade com pelo menos 2 caracteres.');
      return;
    }
    if (!cleanAlertEmail || !cleanAlertEmail.includes('@') || !cleanAlertEmail.includes('.')) {
      setModalError('Informe um E-mail para Alertas de Clientes válido.');
      return;
    }
    const addressError = validatePhysicalAddress(physicalAddress);
    if (addressError) {
      setModalError(addressError);
      return;
    }
    if (!cleanSubcategory || !isValidCatalogKeyword(cleanSubcategory, liveCategoriesCatalog)) {
      setModalError(
        'Selecione uma palavra-chave principal oficial do catálogo antes de salvar.'
      );
      return;
    }

    const cleanCity = formatCityUf(physicalAddress.cidade, physicalAddress.uf);
    const cleanNeighborhood = physicalAddress.bairro.trim();
    const cleanAddress = formatFullPhysicalAddress(physicalAddress);
    const cleanCategory = normalizeCategoryName(
      resolveParentCategoryForKeywordFromStore(cleanSubcategory, liveCategoriesCatalog) ||
        formCategory
    );
    const cleanDescription =
      formDescription.trim() ||
      `Ficha oficial de ${cleanName} em ${cleanCity} no Guiaponto.`;
    const cleanWebsite = normalizeOptionalWebsiteUrl(formWebsite) || undefined;
    if (formWebsite.trim() && !cleanWebsite) {
      setModalError('Informe uma URL de site válida (ex: https://suaempresa.com.br).');
      return;
    }

    setIsSaving(true);
    setModalError(null);

    const firestorePlan: 'free' | 'premium' | 'enterprise' =
      formPlan === 'Agência' ? 'enterprise' : formPlan === 'Pro' ? 'premium' : 'free';
    const ownerEnforcePlan: 'gratuito' | 'premium' | 'enterprise' =
      formPlan === 'Agência' ? 'enterprise' : formPlan === 'Pro' ? 'premium' : 'gratuito';
    const nextMrr = formPlan === 'Agência' ? 149.0 : formPlan === 'Pro' ? 24.75 : 0;
    const nextCycle: AdminManagedBusiness['billingCycle'] =
      formPlan === 'Gratuito' ? 'Isento' : 'Anual';

    const hasRealBizId = Boolean(
      business.id &&
        !business.id.startsWith('local-') &&
        business.id !== 'owner-workspace-biz'
    );

    // Owner cannot set verified=true or active without Master approval; Admin keeps verified decoupled from pause
    const finalVerified: boolean = isOwnerMode
      ? formVerified
      : formStatus === 'active'
      ? true
      : formVerified;
    const finalStatus: UnifiedBusinessStatus = isOwnerMode
      ? !finalVerified && formStatus === 'active'
        ? 'pending_review'
        : formStatus
      : formStatus === 'active' && !finalVerified
      ? 'pending_review'
      : formStatus;

    try {
      let savedBusinessId = business.id;

      if (isOwnerMode) {
        const persistedId = await saveBusinessToFirestore({
          ...(hasRealBizId ? { id: business.id } : {}),
          name: cleanName,
          unitLabel: cleanUnitLabel || undefined,
          category: cleanCategory,
          subcategory: cleanSubcategory,
          description: cleanDescription,
          city: cleanCity,
          neighborhood: cleanNeighborhood,
          address: cleanAddress,
          cep: physicalAddress.cep.trim(),
          uf: physicalAddress.uf.trim().toUpperCase(),
          logradouro: physicalAddress.logradouro.trim(),
          numero: physicalAddress.numero.trim(),
          complemento: physicalAddress.complemento.trim(),
          bairro: cleanNeighborhood,
          whatsapp: cleanWhatsapp,
          website: cleanWebsite,
          alertEmail: cleanAlertEmail,
          image: cleanImage,
          ...(isPaidPlan ? { gallery: cleanGallery } : {}),
          status: finalStatus,
          publicPath: business.publicPath,
          enforcePlan: ownerEnforcePlan,
          allowUpdateExistingUnit: true,
        });
        if (persistedId) {
          savedBusinessId = persistedId;
        }
      } else {
        await updateBusinessAsAdmin(business.id, {
          name: cleanName,
          unitLabel: cleanUnitLabel,
          ownerName: cleanOwnerName,
          document: cleanCnpj,
          alertEmail: cleanAlertEmail,
          category: cleanCategory,
          subcategory: cleanSubcategory,
          city: cleanCity,
          neighborhood: cleanNeighborhood,
          address: cleanAddress,
          cep: physicalAddress.cep.trim(),
          uf: physicalAddress.uf.trim().toUpperCase(),
          logradouro: physicalAddress.logradouro.trim(),
          numero: physicalAddress.numero.trim(),
          complemento: physicalAddress.complemento.trim(),
          bairro: cleanNeighborhood,
          ...(cleanWhatsapp ? { whatsapp: cleanWhatsapp } : {}),
          website: cleanWebsite,
          description: cleanDescription,
          image: cleanImage,
          ...(isPaidPlan ? { gallery: cleanGallery } : {}),
          plan: firestorePlan,
          status: finalStatus,
          verified: finalVerified,
          featured: formFeatured,
        });
      }

      const localSavedEntry = readLocalBusinessesRegistry().find(
        (item) => item.id === savedBusinessId
      );
      const savedPublicPath =
        localSavedEntry?.publicPath || business.publicPath || publicPagePath;
      const legacyUiStatus: AdminManagedBusiness['status'] =
        finalStatus === 'suspended'
          ? 'Suspenso'
          : finalStatus === 'paused'
          ? 'Pausado'
          : finalVerified
          ? 'Verificado'
          : 'Pendente';

      const updatedBusiness: AdminManagedBusiness = {
        ...business,
        id: savedBusinessId,
        name: cleanName,
        unitLabel: cleanUnitLabel || undefined,
        publicPath: savedPublicPath,
        ownerName: cleanOwnerName,
        cnpj: cleanCnpj || 'Cadastro PF/MEI',
        email: loginEmail || business.email || '',
        alertEmail: cleanAlertEmail,
        whatsapp: cleanWhatsapp,
        website: cleanWebsite,
        address: cleanAddress,
        neighborhood: cleanNeighborhood,
        city: cleanCity,
        cep: physicalAddress.cep.trim(),
        uf: physicalAddress.uf.trim().toUpperCase(),
        logradouro: physicalAddress.logradouro.trim(),
        numero: physicalAddress.numero.trim(),
        complemento: physicalAddress.complemento.trim(),
        bairro: cleanNeighborhood,
        category: cleanCategory,
        subcategory: cleanSubcategory,
        description: cleanDescription,
        image: cleanImage,
        gallery: isPaidPlan ? cleanGallery : business.gallery,
        plan: formPlan,
        billingCycle: nextCycle,
        mrrContribution: nextMrr,
        status: legacyUiStatus,
        rawStatus: finalStatus,
        verified: finalVerified,
        featuredInNeighborhood: isOwnerMode
          ? Boolean(business.featuredInNeighborhood)
          : formFeatured,
      };

      const savedMeta = getUnifiedFichaStatus({
        status: finalStatus,
        verified: finalVerified,
      });

      onSaved({ business: updatedBusiness, ad: null, isNewAd: false });
      onNotify(
        `Ficha de "${cleanName}" salva com sucesso (${savedMeta.shortBadge}).`
      );
      onClose();
    } catch (err: any) {
      console.error('[AdminUnifiedBusinessModal] Erro ao salvar ficha unificada:', err);
      setModalError(
        err?.message || 'Não foi possível salvar as alterações no banco de dados. Tente novamente.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-unified-biz-title"
    >
      <div className={`w-full max-w-4xl max-h-[92vh] rounded-3xl border shadow-2xl flex flex-col overflow-hidden ${surfaceBg}`}>
        {/* Top Header */}
        <div className={`px-5 sm:px-6 py-4 border-b flex flex-wrap items-center justify-between gap-3 ${headerBg}`}>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-black uppercase tracking-wider text-[#FE3A18]">
                {isOwnerMode ? 'Meu Negócio · Ficha da Unidade' : 'Master · Ficha Unificada'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                  formPlan === 'Agência'
                    ? 'bg-purple-100 text-purple-800'
                    : formPlan === 'Pro'
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                Plano {formPlan}
              </span>
              <span
                className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                  statusMeta.tone === 'emerald'
                    ? 'bg-emerald-100 text-emerald-800'
                    : statusMeta.tone === 'amber'
                    ? 'bg-amber-100 text-amber-800'
                    : statusMeta.tone === 'indigo'
                    ? 'bg-indigo-100 text-indigo-800'
                    : statusMeta.tone === 'rose'
                    ? 'bg-rose-100 text-rose-800'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {statusMeta.shortBadge}
              </span>
            </div>
            <h3
              id="admin-unified-biz-title"
              className={`text-base sm:text-lg font-black truncate mt-0.5 ${
                isDarkMode ? 'text-white' : 'text-slate-900'
              }`}
            >
              {formName || business.name}
              {formUnitLabel ? ` · ${formUnitLabel}` : ''}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={publicPagePath}
              className={`px-3 py-2 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
                isDarkMode
                  ? 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-100'
                  : 'bg-white hover:bg-slate-100 border-slate-200 text-slate-800'
              }`}
              title="Abrir página pública exclusiva da unidade"
            >
              <ExternalLink className="w-3.5 h-3.5 text-[#FE3A18]" />
              <span>Abrir Página Pública</span>
            </a>
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving || isDeletingBusiness}
              aria-label="Fechar ficha do negócio"
              className={`p-2 rounded-xl cursor-pointer shrink-0 ${
                isDarkMode
                  ? 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                  : 'bg-slate-200/70 hover:bg-slate-300/70 text-slate-700'
              }`}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-6 py-5 space-y-6">
          {modalError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          {/* SECTION 1: DADOS DA UNIDADE, ENDEREÇO & PALAVRA-CHAVE */}
          <div className="space-y-4">
            <div className={`flex flex-wrap items-center justify-between gap-2 pb-2 border-b ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
              <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                <Building2 className="w-4 h-4 text-[#FE3A18]" />
                <span>1. Dados da Unidade, Endereço &amp; Contatos</span>
              </h4>
              <span className={`text-[11px] font-medium ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                1 unidade = 1 ficha = 1 URL exclusiva
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
              <div>
                <label className={labelCls}>
                  Nome Comercial da Unidade *
                </label>
                <input
                  type="text"
                  required
                  maxLength={140}
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>
                  Identificação da Unidade / Filial (opcional)
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={formUnitLabel}
                  onChange={(e) => setFormUnitLabel(e.target.value)}
                  placeholder="Ex: Unidade Centro, Filial 2"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>
                  Plano da Unidade {isOwnerMode && '(Somente leitura)'}
                </label>
                {isOwnerMode ? (
                  <div className={`w-full px-3.5 py-2 rounded-xl border text-sm font-bold flex items-center justify-between ${isDarkMode ? 'border-slate-700 bg-slate-800/80 text-slate-300' : 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                    <span>
                      {formPlan === 'Agência'
                        ? 'Agência (Galeria 6 fotos)'
                        : formPlan === 'Pro'
                        ? 'Pro (Galeria 6 fotos)'
                        : 'Gratuito (1 foto)'}
                    </span>
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                  </div>
                ) : (
                  <select
                    value={formPlan}
                    onChange={(e) =>
                      setFormPlan(e.target.value as 'Gratuito' | 'Pro' | 'Agência')
                    }
                    className={`${inputCls} font-bold cursor-pointer`}
                  >
                    <option value="Gratuito">Gratuito (R$ 0 · 1 foto)</option>
                    <option value="Pro">Pro (R$ 24,75 · Galeria 6 fotos)</option>
                    <option value="Agência">Agência (R$ 149 · Galeria 6 fotos)</option>
                  </select>
                )}
              </div>

              <div>
                <label className={labelCls}>
                  Responsável
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={formOwnerName}
                  onChange={(e) => setFormOwnerName(e.target.value)}
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>
                  CNPJ / CPF
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={formCnpj}
                  onChange={(e) => setFormCnpj(e.target.value)}
                  placeholder="Opcional"
                  className={inputCls}
                />
              </div>

              <div>
                <label className={labelCls}>
                  WhatsApp Comercial *
                </label>
                <input
                  type="text"
                  maxLength={32}
                  value={formWhatsapp}
                  onChange={(e) => setFormWhatsapp(e.target.value)}
                  placeholder="(11) 99999-9999"
                  className={inputCls}
                />
              </div>

              {/* URL Exclusiva Reservada */}
              <div className="sm:col-span-2 lg:col-span-3">
                <div className={`px-3.5 py-2.5 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${cardBg}`}>
                  <div className="flex items-center gap-2 min-w-0">
                    <Globe className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                    <span className="font-bold">URL pública exclusiva:</span>
                    <code className="font-mono text-[11px] truncate text-[#FE3A18]">
                      guiaponto.com.br{publicPagePath}
                    </code>
                  </div>
                  <span className={`text-[11px] font-semibold ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    ID: <span className="font-mono">{business.id}</span>
                  </span>
                </div>
              </div>

              {/* E-mail de Login (read-only) vs E-mail para Alertas de Clientes */}
              <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className={labelCls}>
                    E-mail de Login (Conta Firebase · Somente leitura)
                  </label>
                  <div className={`w-full px-3.5 py-2 rounded-xl border text-sm flex items-center gap-2 ${isDarkMode ? 'border-slate-700 bg-slate-800/70 text-slate-300' : 'border-slate-200 bg-slate-100 text-slate-700'}`}>
                    <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span className="truncate font-mono text-xs">
                      {isLoadingLoginEmail
                        ? 'Consultando conta...'
                        : loginEmail || 'Pendente de regularização'}
                    </span>
                  </div>
                  <p className={`text-[11px] mt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Identifica o responsável pela conta. Nunca é alterado pelo e-mail de alertas.
                  </p>
                </div>

                <div>
                  <label className={labelCls}>
                    <span className="inline-flex items-center gap-1">
                      <Mail className="w-3.5 h-3.5 text-[#FE3A18]" />
                      <span>E-mail para Alertas de Clientes *</span>
                    </span>
                  </label>
                  <input
                    type="email"
                    required
                    maxLength={180}
                    value={formAlertEmail}
                    onChange={(e) => setFormAlertEmail(e.target.value)}
                    placeholder="Ex: seuemail@empresa.com.br"
                    className={inputCls}
                  />
                  <p className={`text-[11px] mt-1 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    Recebe avisos de leads, mensagens e comunicados desta unidade.
                  </p>
                </div>
              </div>

              {/* Structured Physical Address with CEP auto-fill */}
              <div className="sm:col-span-2 lg:col-span-3">
                <CepAddressFields
                  value={physicalAddress}
                  onChange={setPhysicalAddress}
                  isDarkMode={isDarkMode}
                />
              </div>

              {/* Single Flat Mandatory 562-Keyword Selector */}
              <div className="sm:col-span-2 lg:col-span-3">
                <KeywordAutocompleteInput
                  id="unified-biz-subcategory"
                  label={`${PRINCIPAL_KEYWORD_LABEL} *`}
                  helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                  value={formSubcategory}
                  allowCustom={false}
                  showCategoryBadge={false}
                  isDarkMode={isDarkMode}
                  required
                  onChange={(kw, parentCat) => {
                    setFormSubcategory(kw);
                    setFormCategory(
                      parentCat ||
                        resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog)
                    );
                  }}
                />
              </div>

              <div className="sm:col-span-2 lg:col-span-3">
                <label className={labelCls}>
                  Site ou Link Oficial da Empresa (opcional)
                </label>
                <div className="relative">
                  <Globe className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="url"
                    maxLength={240}
                    value={formWebsite}
                    onChange={(e) => setFormWebsite(e.target.value)}
                    placeholder="https://suaempresa.com.br"
                    className={`${inputCls} pl-9`}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: SITUAÇÃO DA FICHA, DESCRIÇÃO & FOTOS */}
          <div className="space-y-4 pt-2">
            <div className={`flex flex-wrap items-center justify-between gap-2 pb-2 border-b ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
              <h4 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                <ShieldCheck className="w-4 h-4 text-[#FE3A18]" />
                <span>2. Situação da Ficha, Descrição &amp; Fotos</span>
              </h4>
              {business.joinedAt && (
                <span className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                  Cadastro:{' '}
                  <strong className={isDarkMode ? 'text-slate-200' : 'text-slate-700'}>
                    {business.joinedAt}
                  </strong>
                </span>
              )}
            </div>

            {/* Unified Status + Verification Panel */}
            <div className={`p-4 rounded-2xl border space-y-3 ${cardBg}`}>
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className={`text-xs font-black flex items-center gap-1.5 ${isDarkMode ? 'text-white' : 'text-slate-900'}`}>
                    {statusMeta.code === 'active' && statusMeta.isVerified ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : statusMeta.code === 'paused' ? (
                      <PauseCircle className="w-4 h-4 text-amber-600" />
                    ) : statusMeta.code === 'draft' ? (
                      <FileEdit className="w-4 h-4 text-slate-500" />
                    ) : statusMeta.code === 'suspended' ? (
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                    ) : (
                      <Clock className="w-4 h-4 text-indigo-600" />
                    )}
                    <span>Situação Atual: {statusMeta.label}</span>
                  </div>
                  <p className={`text-[11px] mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {statusMeta.detailLabel}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold inline-flex items-center gap-1 ${
                      formVerified
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {formVerified ? <ShieldCheck className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                    <span>{formVerified ? 'Verificada (Master)' : 'Não verificada'}</span>
                  </span>
                </div>
              </div>

              {isOwnerMode ? (
                <div className="pt-2 border-t border-slate-200/70 flex flex-wrap items-center justify-between gap-2">
                  {formStatus === 'suspended' ? (
                    <span className="text-xs font-bold text-rose-600">
                      Esta ficha foi suspensa pelo administrador. Entre em contato com o suporte para revisão.
                    </span>
                  ) : formVerified ? (
                    <>
                      <span className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        Sua verificação Master permanece preservada ao retirar do ar ou republicar.
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setFormStatus('active')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                            formStatus === 'active'
                              ? 'bg-emerald-600 text-white'
                              : isDarkMode
                              ? 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Publicada (No ar)
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormStatus('paused')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                            formStatus === 'paused'
                              ? 'bg-amber-600 text-white'
                              : isDarkMode
                              ? 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Retirar do ar (Pausar)
                        </button>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className={`text-[11px] ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                        A publicação pública ocorre após aprovação do Administrador Master.
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setFormStatus('draft')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                            formStatus === 'draft'
                              ? 'bg-slate-800 text-white'
                              : isDarkMode
                              ? 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Salvar como Rascunho
                        </button>
                        <button
                          type="button"
                          onClick={() => setFormStatus('pending_review')}
                          className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                            formStatus === 'pending_review'
                              ? 'bg-indigo-600 text-white'
                              : isDarkMode
                              ? 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700'
                              : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          Enviar para Verificação
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ) : (
                <div className="pt-2 border-t border-slate-200/70 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Situação da Ficha
                    </span>
                    {(!formVerified || formStatus !== 'active') && (
                      <button
                        type="button"
                        onClick={() => {
                          setFormVerified(true);
                          setFormStatus('active');
                        }}
                        className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold cursor-pointer inline-flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Aprovar e Publicar Agora</span>
                      </button>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ADMIN_STATUS_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => {
                          setFormStatus(opt.value);
                          if (opt.value === 'active') {
                            setFormVerified(true);
                          }
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-extrabold cursor-pointer transition-colors ${
                          formStatus === opt.value
                            ? opt.value === 'active'
                              ? 'bg-emerald-600 text-white'
                              : opt.value === 'pending_review'
                              ? 'bg-indigo-600 text-white'
                              : opt.value === 'paused'
                              ? 'bg-amber-600 text-white'
                              : opt.value === 'suspended'
                              ? 'bg-rose-600 text-white'
                              : 'bg-slate-800 text-white'
                            : isDarkMode
                            ? 'bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-700'
                            : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      Selo de Verificação Master (independente de pausa)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setFormVerified(true)}
                        className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                          formVerified
                            ? 'bg-emerald-600 text-white'
                            : isDarkMode
                            ? 'bg-slate-900 border border-slate-700 text-slate-300'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        Verificada
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFormVerified(false);
                          if (formStatus === 'active') {
                            setFormStatus('pending_review');
                          }
                        }}
                        className={`px-3 py-1 rounded-lg text-xs font-extrabold cursor-pointer ${
                          !formVerified
                            ? 'bg-amber-500 text-white'
                            : isDarkMode
                            ? 'bg-slate-900 border border-slate-700 text-slate-300'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        Não verificada
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {isOwnerMode ? (
              <div className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border ${cardBg}`}>
                <span className={`text-xs font-bold flex items-center gap-1.5 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <Sparkles className="w-4 h-4 text-[#FE3A18] shrink-0" />
                  <span>Destaque na vitrine e no topo da região</span>
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-500">
                  <Lock className="w-3.5 h-3.5" />
                  <span>{formFeatured ? 'Destaque Ativo' : 'Gerenciado pelo Master'}</span>
                </span>
              </div>
            ) : (
              <label className={`flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border cursor-pointer ${cardBg}`}>
                <span className={`text-xs font-bold flex items-center gap-1.5 ${isDarkMode ? 'text-slate-200' : 'text-slate-800'}`}>
                  <Sparkles className="w-4 h-4 text-[#FE3A18] shrink-0" />
                  <span>Destacar unidade na vitrine e no topo da região</span>
                </span>
                <input
                  type="checkbox"
                  checked={formFeatured}
                  onChange={(e) => setFormFeatured(e.target.checked)}
                  className="w-4 h-4 accent-[#FE3A18] cursor-pointer"
                />
              </label>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className={labelCls}>
                  Descrição Comercial da Unidade *
                </label>
                <span className="text-[11px] text-slate-400 tabular-nums">
                  {formDescription.length}/2000
                </span>
              </div>
              <textarea
                rows={3}
                maxLength={2000}
                value={formDescription}
                onChange={(e) => setFormDescription(e.target.value)}
                className={`${inputCls} leading-relaxed resize-y`}
              />
            </div>

            {/* Foto Principal & Galeria (Gated by Plan) */}
            <div className={`pt-3 border-t space-y-4 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h5 className={`text-xs font-black uppercase tracking-wider flex items-center gap-1.5 ${isDarkMode ? 'text-slate-200' : 'text-slate-700'}`}>
                    <ImageIcon className="w-4 h-4 text-[#FE3A18]" />
                    <span>Foto Principal &amp; Galeria da Unidade</span>
                  </h5>
                  <p className={`text-[11px] mt-0.5 ${isDarkMode ? 'text-slate-400' : 'text-slate-500'}`}>
                    {RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT}
                  </p>
                </div>
                <span className={`text-[11px] font-bold tabular-nums ${isDarkMode ? 'text-slate-300' : 'text-slate-600'}`}>
                  Galeria: {isPaidPlan ? `${formGallery.length}/6` : 'Bloqueada (Gratuito)'}
                </span>
              </div>

              {photoError && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>{photoError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
                <div className="sm:col-span-4">
                  <div className={`aspect-[4/3] rounded-xl border overflow-hidden flex items-center justify-center ${cardBg}`}>
                    {formImage.trim() ? (
                      <img
                        src={formImage.trim()}
                        alt={formName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="text-xs text-slate-400 font-semibold px-3 text-center">
                        Sem foto principal
                      </span>
                    )}
                  </div>
                </div>

                <div className="sm:col-span-8 space-y-3">
                  <div className="space-y-2">
                    <input
                      type="url"
                      value={formImage}
                      onChange={(e) => setFormImage(e.target.value)}
                      placeholder="URL da imagem principal (https://...)"
                      className={`${inputCls} text-xs`}
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        ref={mainPhotoInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleMainPhotoUpload}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => mainPhotoInputRef.current?.click()}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer ${
                          isDarkMode
                            ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                        }`}
                      >
                        <Upload className="w-3.5 h-3.5" />
                        <span>{formImage ? 'Trocar foto principal' : 'Enviar foto principal'}</span>
                      </button>
                      {formImage && (
                        <button
                          type="button"
                          onClick={() => setFormImage('')}
                          className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remover foto</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Galeria de Fotos (0/6) — Exclusiva Planos Pro e Agência */}
                  {isPaidPlan ? (
                    <div className={`pt-2 border-t space-y-2 ${isDarkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                      <div className={`text-[11px] font-bold ${isDarkMode ? 'text-slate-300' : 'text-slate-700'}`}>
                        Galeria de Fotos ({formGallery.length}/6) · {RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT}
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="url"
                          value={newGalleryUrl}
                          onChange={(e) => setNewGalleryUrl(e.target.value)}
                          placeholder="Adicionar URL na galeria..."
                          className={`${inputCls} text-xs py-1.5 flex-1`}
                        />
                        <button
                          type="button"
                          onClick={handleAddGalleryUrl}
                          className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>URL</span>
                        </button>
                        <input
                          ref={galleryPhotoInputRef}
                          type="file"
                          accept="image/*"
                          onChange={handleGalleryPhotoUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          onClick={() => galleryPhotoInputRef.current?.click()}
                          className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 ${
                            isDarkMode
                              ? 'bg-slate-800 hover:bg-slate-700 text-slate-100'
                              : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                          }`}
                        >
                          <Images className="w-3.5 h-3.5" />
                          <span>Upload</span>
                        </button>
                      </div>

                      {formGallery.some((u) => u && u.trim().length > 0) && (
                        <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                          {formGallery
                            .filter((u) => u && u.trim().length > 0)
                            .map((url, idx) => (
                              <div
                                key={`${url.slice(0, 24)}-${idx}`}
                                className="relative aspect-square rounded-lg overflow-hidden border border-slate-200 group"
                              >
                                <img
                                  src={url.trim()}
                                  alt={`Galeria ${idx + 1}`}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover"
                                />
                                <button
                                  type="button"
                                  onClick={() => setFormImage(url.trim())}
                                  title="Definir como foto principal"
                                  className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded bg-slate-950/75 text-white text-[9px] font-bold opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                                >
                                  Principal
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFormGallery((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  aria-label="Remover foto da galeria"
                                  className="absolute top-1 right-1 p-1 rounded-md bg-slate-950/75 text-white hover:bg-rose-600 cursor-pointer"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ))}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-amber-900 text-xs flex items-start gap-2.5">
                      <Lock className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                      <div>
                        <div className="font-bold">
                          Galeria de Fotos (0/6) exclusiva dos planos Pro e Agência
                        </div>
                        <div className="text-[11px] text-amber-800 mt-0.5">
                          No Plano Gratuito apenas 1 foto principal é permitida. Faça upgrade para Pro ou Agência para liberar até 6 fotos adicionais.
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className={`pt-4 border-t flex flex-col gap-3 ${isDarkMode ? 'border-slate-800' : 'border-slate-200'}`}>
            {confirmDeleteBusiness && onDeleteBusiness && (
              <div className="w-full p-4 rounded-2xl bg-rose-50 border border-rose-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-rose-950">
                <div className="flex items-start gap-2.5">
                  <Trash2 className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="font-black">
                      Excluir definitivamente &ldquo;{formName || business.name}
                      {formUnitLabel ? ` (${formUnitLabel})` : ''}&rdquo;?
                    </div>
                    <div className="text-rose-900/90">
                      Endereço: <strong>{fullFormattedAddress}</strong>. Esta ação remove a ficha única da busca pública, dos painéis e libera a URL exclusiva. O seu login e demais unidades não são afetados.
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteBusiness(false)}
                    disabled={isDeletingBusiness}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setIsDeletingBusiness(true);
                      try {
                        await onDeleteBusiness(business.id, formName || business.name);
                        setConfirmDeleteBusiness(false);
                        onClose();
                      } catch (err: any) {
                        console.error('Erro ao excluir unidade:', err);
                        onNotify(err?.message || 'Erro ao excluir a unidade.');
                      } finally {
                        setIsDeletingBusiness(false);
                      }
                    }}
                    disabled={isDeletingBusiness}
                    className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shadow-sm"
                  >
                    {isDeletingBusiness ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>Confirmar Exclusão</span>
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {onDeleteBusiness && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteBusiness(true)}
                  disabled={isSaving || isDeletingBusiness}
                  className="px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                  <span>{isOwnerMode ? 'Excluir meu negócio' : 'Excluir Unidade'}</span>
                </button>
              )}

              <div className="flex items-center gap-2.5 ml-auto">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={isSaving || isDeletingBusiness}
                  className={`px-4 py-2.5 rounded-xl border text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0 ${
                    isDarkMode
                      ? 'border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200'
                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSaving || isDeletingBusiness || (isOwnerMode && formStatus === 'suspended')}
                  className="px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
                >
                  {isSaving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Salvando Ficha...</span>
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      <span>Salvar Alterações</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
