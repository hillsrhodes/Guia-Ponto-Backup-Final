import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  X,
  Mail,
  Building2,
  FileText,
  Clock,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  LayoutDashboard,
  ChevronDown,
  ChevronUp,
  Copy,
  MessageSquare,
  Globe,
  Phone,
  Upload,
  Image as ImageIcon,
  Save,
  Send,
  Trash2,
  AlertTriangle,
  Edit3,
  Sparkles,
} from 'lucide-react';
import {
  getOwnerEmailPreferences,
  saveOwnerEmailPreferences,
} from '../../services/notificationService';
import {
  getUserBusinessesFromFirestore,
  readLocalBusinessesRegistry,
  saveBusinessToFirestore,
  findExistingBusinessByUnit,
  type ExistingBusinessUnitMatch,
} from '../../services/firestoreSyncService';
import { useFirebase } from '../../contexts/FirebaseContext';
import { formatCnpj } from '../../utils/cnpjValidator';
import { CepAddressFields } from './CepAddressFields';
import { KeywordAutocompleteInput } from './KeywordAutocompleteInput';
import {
  PRINCIPAL_KEYWORD_HELPER_TEXT,
  PRINCIPAL_KEYWORD_LABEL,
  isValidCatalogKeyword,
  resolveParentCategoryForKeywordFromStore,
  useCategoriesCatalog,
} from '../../services/categoriesStore';
import {
  EMPTY_PHYSICAL_ADDRESS,
  PhysicalAddressFieldsValue,
  formatCityUf,
  formatFullPhysicalAddress,
  validatePhysicalAddress,
} from '../../utils/cepLookup';
import {
  buildFriendlyBusinessPath,
  buildFriendlyBusinessUrl,
  compressImageFileToDataUrl,
  getUnifiedFichaStatus,
  isPlaceholderBusinessName,
  normalizeCategoryName,
  normalizeOptionalWebsiteUrl,
  sanitizeSubcategoryForCategory,
  type UnifiedBusinessStatus,
} from '../../utils/businessUrl';

export interface RegisteredBusinessProfile {
  businessId?: string;
  ownerId?: string;
  ownerName: string;
  email: string;
  businessName: string;
  unitLabel?: string;
  publicPath?: string;
  status?: UnifiedBusinessStatus;
  category: string;
  subcategory?: string;
  document: string;
  cityRegion: string;
  uf?: string;
  neighborhood?: string;
  cep?: string;
  address: string;
  whatsapp: string;
  website?: string;
  openingHours: string;
  description: string;
  image?: string;
  createdAt: string;
}

export interface FirstAdDraftPayload {
  title: string;
  category: string;
  subcategory?: string;
  price: string;
  description: string;
  website?: string;
}

interface RegisterBusinessModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialDraft?: {
    businessName?: string;
    whatsapp?: string;
  } | null;
  onCompleteRegistration?: (
    profile: RegisteredBusinessProfile,
    firstAd?: FirstAdDraftPayload
  ) => void;
}

export const RegisterBusinessModal: React.FC<RegisterBusinessModalProps> = ({
  isOpen,
  onClose,
  initialDraft,
  onCompleteRegistration,
}) => {
  const { isAuthenticated, user: firebaseUser } = useFirebase();
  const { categories: liveCategoriesCatalog, categoryNames } = useCategoriesCatalog();

  const [step, setStep] = useState<'entry' | 'company_form' | 'completed'>('entry');

  // Step 1 fields
  const [businessName, setBusinessName] = useState('');
  const [unitLabel, setUnitLabel] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [physicalAddress, setPhysicalAddress] =
    useState<PhysicalAddressFieldsValue>(EMPTY_PHYSICAL_ADDRESS);
  const [email, setEmail] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [step1Error, setStep1Error] = useState('');

  // Step 2 fields
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [website, setWebsite] = useState('');
  const [description, setDescription] = useState('');
  const [photoDataUrl, setPhotoDataUrl] = useState('');
  const [photoError, setPhotoError] = useState('');
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [document, setDocument] = useState('');
  const [openingHours, setOpeningHours] = useState(
    'Seg a Sex: 08h às 18h | Sáb: 09h às 13h'
  );
  const [step2Error, setStep2Error] = useState('');
  const [savingIntent, setSavingIntent] = useState<UnifiedBusinessStatus | null>(null);
  const [existingFreeBusiness, setExistingFreeBusiness] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [existingUnitsCount, setExistingUnitsCount] = useState(0);

  // "Uma unidade = um cadastro" duplicate unit detection & edit state
  const [duplicateDetected, setDuplicateDetected] = useState<ExistingBusinessUnitMatch | null>(null);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [isEditingExisting, setIsEditingExisting] = useState(false);
  const [editingBusinessId, setEditingBusinessId] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);

  const [firestoreBizPlan, setFirestoreBizPlan] = useState<'gratuito' | 'premium' | 'enterprise'>('gratuito');
  const lastAccountUidRef = useRef<string | null>(firebaseUser?.uid || null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const activePlan = useMemo<'gratuito' | 'premium' | 'enterprise'>(() => {
    if (!isOpen) return 'gratuito';
    if (firestoreBizPlan !== 'gratuito') return firestoreBizPlan;
    const uid = firebaseUser?.uid || null;
    if (!uid) return 'gratuito';
    try {
      const raw = localStorage.getItem('guiaponto_active_subscription');
      if (!raw) return 'gratuito';
      const parsed = JSON.parse(raw);
      if (parsed?.ownerUid && parsed.ownerUid !== uid) {
        return 'gratuito';
      }
      const status = String(parsed?.status || '').toLowerCase();
      if (status !== 'approved') {
        return 'gratuito';
      }
      if (parsed?.planId === 'enterprise') return 'enterprise';
      if (parsed?.planId === 'premium' || parsed?.planId === 'pro') return 'premium';
      return 'gratuito';
    } catch {
      return 'gratuito';
    }
  }, [isOpen, firestoreBizPlan, firebaseUser?.uid]);

  // Step 3 state
  const [savedProfile, setSavedProfile] =
    useState<RegisteredBusinessProfile | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const cityRegion = useMemo(
    () => formatCityUf(physicalAddress.cidade, physicalAddress.uf),
    [physicalAddress.cidade, physicalAddress.uf]
  );

  useEffect(() => {
    if (category && categoryNames.length > 0 && !categoryNames.includes(category)) {
      setCategory('');
    }
  }, [categoryNames, category]);

  useEffect(() => {
    const currentUid = firebaseUser?.uid || null;
    if (lastAccountUidRef.current !== currentUid) {
      lastAccountUidRef.current = currentUid;
      setBusinessName('');
      setUnitLabel('');
      setWhatsapp('');
      setPhysicalAddress(EMPTY_PHYSICAL_ADDRESS);
      setEmail('');
      setOwnerName('');
      setCategory('');
      setSubcategory('');
      setWebsite('');
      setDescription('');
      setPhotoDataUrl('');
      setPhotoError('');
      setDocument('');
      setExistingFreeBusiness(null);
      setExistingUnitsCount(0);
      setFirestoreBizPlan('gratuito');
      setDuplicateDetected(null);
      setIsEditingExisting(false);
      setEditingBusinessId(null);
      setIsCheckingDuplicate(false);
      isSubmittingRef.current = false;
    }
    if (!isOpen) return;
    setStep('entry');
    setStep1Error('');
    setStep2Error('');
    setPhotoError('');
    setSavingIntent(null);
    setShowOptionalDetails(false);
    setCopiedLink(false);
    setDuplicateDetected(null);
    setIsEditingExisting(false);
    setEditingBusinessId(null);
    setIsCheckingDuplicate(false);
    isSubmittingRef.current = false;
    if (initialDraft?.businessName) {
      setBusinessName(initialDraft.businessName);
    }
    if (initialDraft?.whatsapp) {
      setWhatsapp(initialDraft.whatsapp);
    }
    if (firebaseUser?.email) {
      setEmail((prev) => prev || firebaseUser.email || '');
    }

    if (!isAuthenticated) {
      setExistingFreeBusiness(null);
      setExistingUnitsCount(0);
      setFirestoreBizPlan('gratuito');
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const userBusinesses = await getUserBusinessesFromFirestore();
        if (cancelled) return;
        let detectedPlan: 'gratuito' | 'premium' | 'enterprise' = 'gratuito';
        for (const biz of userBusinesses) {
          const p = String((biz as any).plan || '').toLowerCase();
          if (p === 'enterprise') {
            detectedPlan = 'enterprise';
            break;
          }
          if ((p === 'premium' || p === 'pro') && detectedPlan === 'gratuito') {
            detectedPlan = 'premium';
          }
        }
        setFirestoreBizPlan(detectedPlan);
        const realUnits = userBusinesses.filter(
          (b) => !isPlaceholderBusinessName(String(b.name || ''))
        );
        setExistingUnitsCount(realUnits.length);

        const sortedBiz = [...userBusinesses].sort((a, b) => {
          const aP = isPlaceholderBusinessName(String(a.name || '')) ? 1 : 0;
          const bP = isPlaceholderBusinessName(String(b.name || '')) ? 1 : 0;
          return aP - bP;
        });
        const primaryBiz = sortedBiz[0];

        if (detectedPlan === 'gratuito' && primaryBiz && typeof primaryBiz.id === 'string') {
          const primaryName = String(primaryBiz.name || '').trim();
          setExistingFreeBusiness({
            id: primaryBiz.id,
            name: primaryName || 'Sua Empresa',
          });
          if (!initialDraft?.businessName && primaryName && !isPlaceholderBusinessName(primaryName)) {
            setBusinessName((prev) => prev || primaryName);
          }
          if (!initialDraft?.whatsapp && typeof primaryBiz.whatsapp === 'string') {
            setWhatsapp((prev) => prev || String(primaryBiz.whatsapp));
          }
          if (typeof primaryBiz.category === 'string' && primaryBiz.category.trim()) {
            const cleanCat = normalizeCategoryName(primaryBiz.category);
            setCategory(cleanCat);
            if (typeof primaryBiz.subcategory === 'string' && primaryBiz.subcategory.trim()) {
              const cleanSub = sanitizeSubcategoryForCategory(
                cleanCat,
                primaryBiz.subcategory,
                liveCategoriesCatalog
              );
              setSubcategory(cleanSub || '');
            }
          }
          if (typeof primaryBiz.website === 'string' && primaryBiz.website.trim()) {
            setWebsite((prev) => prev || normalizeOptionalWebsiteUrl(String(primaryBiz.website)));
          }
        } else {
          setExistingFreeBusiness(null);
        }
      } catch {
        if (!cancelled) {
          setExistingFreeBusiness(null);
          setExistingUnitsCount(0);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialDraft, isAuthenticated, firebaseUser?.uid, firebaseUser?.email, liveCategoriesCatalog]);

  const effectiveDescription = useMemo(() => {
    if (description.trim()) return description.trim();
    const baseName = businessName.trim() || 'Nossa empresa';
    const unitSuffix = unitLabel.trim() ? ` (${unitLabel.trim()})` : '';
    const specialty = subcategory || category || 'atendimento especializado';
    const region = cityRegion.trim() || 'todo o Brasil';
    return `${baseName}${unitSuffix} — Atendimento especializado em ${specialty} para ${region}. Fale direto no WhatsApp e solicite seu orçamento.`;
  }, [description, businessName, unitLabel, subcategory, category, cityRegion]);

  const previewFriendlyPath = useMemo(() => {
    return buildFriendlyBusinessPath({
      city: cityRegion || 'sua-cidade',
      category: category || 'servicos-profissionais',
      subcategory: subcategory || undefined,
      name: businessName.trim() || 'seu-negocio',
      unitLabel: unitLabel.trim() || undefined,
    });
  }, [cityRegion, category, subcategory, businessName, unitLabel]);

  if (!isOpen) return null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setPhotoError('');
    try {
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 1280,
        maxDataUrlChars: 185_000,
      });
      if (!compressed || compressed.length > 195_000) {
        setPhotoError('Imagem muito grande após compressão. Tente um arquivo menor.');
        return;
      }
      setPhotoDataUrl(compressed);
    } catch {
      setPhotoError('Erro ao processar a foto da unidade.');
    }
  };

  const handleEntrySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    const trimmedBiz = businessName.trim();
    const trimmedWhatsapp = whatsapp.trim();
    const trimmedEmail = email.trim();

    if (!trimmedBiz || trimmedBiz.length < 2) {
      setStep1Error('Informe o nome comercial da unidade para continuar.');
      return;
    }
    if (!trimmedWhatsapp) {
      setStep1Error('Informe o WhatsApp para receber contatos dos clientes.');
      return;
    }
    const addrErr = validatePhysicalAddress(physicalAddress);
    if (addrErr) {
      setStep1Error(addrErr);
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setStep1Error('Informe um e-mail válido para alertas de clientes.');
      return;
    }

    setStep1Error('');
    setDuplicateDetected(null);

    // Rule: "uma unidade = um cadastro".
    // Check if this account already registered this business at this exact physical unit (including complement)
    if (!isEditingExisting) {
      try {
        isSubmittingRef.current = true;
        setIsCheckingDuplicate(true);
        const duplicateMatch = await findExistingBusinessByUnit({
          ownerId: firebaseUser?.uid,
          email: trimmedEmail,
          alertEmail: trimmedEmail,
          whatsapp: trimmedWhatsapp,
          businessName: trimmedBiz,
          address: physicalAddress,
          excludeBusinessId: editingBusinessId || undefined,
        });

        if (duplicateMatch) {
          setDuplicateDetected(duplicateMatch);
          return;
        }
      } catch (err) {
        console.warn('Erro ao verificar duplicidade de endereço:', err);
      } finally {
        setIsCheckingDuplicate(false);
        isSubmittingRef.current = false;
      }
    }

    const currentPrefs = getOwnerEmailPreferences();
    saveOwnerEmailPreferences({
      ...currentPrefs,
      ownerEmail: trimmedEmail,
    });

    setStep('company_form');
  };

  const handleStartEditExisting = (match: ExistingBusinessUnitMatch) => {
    setIsEditingExisting(true);
    setEditingBusinessId(match.id);
    setDuplicateDetected(null);
    setStep1Error('');
    setStep2Error('');

    if (match.name) setBusinessName(match.name);
    if (match.whatsapp) setWhatsapp(match.whatsapp);
    if (match.category) setCategory(match.category);
    if (match.subcategory) setSubcategory(match.subcategory);
    if (match.description) setDescription(match.description);
    if (match.website) setWebsite(match.website);
    if (match.image) setPhotoDataUrl(match.image);
    if (match.unitLabel) setUnitLabel(match.unitLabel);
    if (match.document) setDocument(match.document);
    if (match.openingHours) setOpeningHours(match.openingHours);

    // Move to step 2: "Alterar a palavra-chave deve atualizar o cadastro existente"
    setStep('company_form');
  };

  const handleSaveUnit = async (targetStatus: 'draft' | 'pending_review') => {
    if (savingIntent || isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    const addrErr = validatePhysicalAddress(physicalAddress);
    if (!businessName.trim() || !whatsapp.trim() || addrErr) {
      setStep2Error(addrErr || 'Verifique nome comercial, WhatsApp e endereço físico.');
      isSubmittingRef.current = false;
      return;
    }
    const cleanSubcategory = subcategory.trim();
    if (!cleanSubcategory || !isValidCatalogKeyword(cleanSubcategory, liveCategoriesCatalog)) {
      setStep2Error(
        'Selecione uma palavra-chave principal oficial do catálogo antes de salvar.'
      );
      isSubmittingRef.current = false;
      return;
    }

    const cleanWebsite = normalizeOptionalWebsiteUrl(website);
    if (website.trim() && !cleanWebsite) {
      setStep2Error('Informe um link ou site válido (ex: https://suaempresa.com.br).');
      isSubmittingRef.current = false;
      return;
    }

    setStep2Error('');
    setSavingIntent(targetStatus);

    const derivedOwner =
      ownerName.trim() ||
      email.split('@')[0]?.replace(/[._-]+/g, ' ').trim() ||
      businessName.trim();

    const cityResolved = formatCityUf(physicalAddress.cidade, physicalAddress.uf);
    const neighborhoodResolved = physicalAddress.bairro.trim();
    const fullAddressResolved = formatFullPhysicalAddress(physicalAddress);
    const cleanCategory = normalizeCategoryName(
      resolveParentCategoryForKeywordFromStore(cleanSubcategory, liveCategoriesCatalog) ||
        category
    );
    const cleanUnitLabel = unitLabel.trim() || undefined;
    const cleanImage = photoDataUrl.trim() || undefined;

    const targetBusinessId =
      editingBusinessId ||
      (isAuthenticated && activePlan === 'gratuito' && existingFreeBusiness
        ? existingFreeBusiness.id
        : undefined);

    try {
      const savedBusinessId = await saveBusinessToFirestore({
        ...(targetBusinessId ? { id: targetBusinessId } : {}),
        name: businessName.trim(),
        unitLabel: cleanUnitLabel,
        category: cleanCategory,
        subcategory: cleanSubcategory,
        description: effectiveDescription,
        city: cityResolved,
        neighborhood: neighborhoodResolved,
        address: fullAddressResolved,
        cep: physicalAddress.cep.trim() || undefined,
        uf: physicalAddress.uf.trim().toUpperCase() || undefined,
        logradouro: physicalAddress.logradouro.trim() || undefined,
        numero: physicalAddress.numero.trim() || undefined,
        complemento: physicalAddress.complemento.trim() || undefined,
        bairro: neighborhoodResolved || undefined,
        whatsapp: whatsapp.trim(),
        website: cleanWebsite,
        openingHours: openingHours.trim(),
        image: cleanImage,
        document: document.trim(),
        email: email.trim(),
        alertEmail: email.trim().toLowerCase(),
        status: targetStatus,
        ...(isAuthenticated ? { enforcePlan: activePlan } : {}),
        allowUpdateExistingUnit: isEditingExisting || Boolean(targetBusinessId),
      });

      const resolvedLocalEntry = savedBusinessId
        ? readLocalBusinessesRegistry().find((b) => b.id === savedBusinessId)
        : undefined;
      const finalPublicPath = resolvedLocalEntry?.publicPath || previewFriendlyPath;

      const profile: RegisteredBusinessProfile = {
        businessId: savedBusinessId || targetBusinessId,
        ...(firebaseUser?.uid ? { ownerId: firebaseUser.uid } : {}),
        ownerName: derivedOwner,
        email: email.trim(),
        businessName: businessName.trim(),
        ...(cleanUnitLabel ? { unitLabel: cleanUnitLabel } : {}),
        publicPath: finalPublicPath,
        status: targetStatus,
        category: cleanCategory,
        subcategory: cleanSubcategory,
        document: document.trim(),
        cityRegion: cityResolved,
        uf: physicalAddress.uf.trim().toUpperCase(),
        neighborhood: neighborhoodResolved,
        cep: physicalAddress.cep.trim(),
        address: fullAddressResolved,
        whatsapp: whatsapp.trim(),
        ...(cleanWebsite ? { website: cleanWebsite } : {}),
        openingHours: openingHours.trim(),
        description: effectiveDescription,
        ...(cleanImage ? { image: cleanImage } : {}),
        createdAt: new Date().toISOString(),
      };

      try {
        localStorage.setItem('guiaponto_registered_business', JSON.stringify(profile));
      } catch {
        // Ignore storage error
      }

      setSavedProfile(profile);
      setStep('completed');
    } catch (err: any) {
      const msg = String(err?.message || '');
      if (msg.includes('DUPLICATE_UNIT_DETECTED')) {
        const parts = msg.split(':');
        setDuplicateDetected({
          id: (err as any).existingBusinessId || parts[1] || '',
          name: (err as any).existingBusinessName || parts[2] || businessName,
          subcategory: (err as any).existingSubcategory || parts[3] || subcategory,
          category: cleanCategory,
          address: (err as any).existingAddress || fullAddressResolved,
        });
        setStep('entry');
        setStep1Error('Você já cadastrou este negócio no mesmo endereço.');
      } else if (msg.includes('FREE_PLAN_BUSINESS_LIMIT')) {
        setStep2Error(
          'O Plano Gratuito permite apenas 1 ficha de negócio cadastrada. Edite sua ficha atual em Meu Negócio ou faça upgrade para cadastrar outras unidades.'
        );
      } else {
        setStep2Error(
          'Não foi possível salvar a ficha do negócio agora. Tente novamente em instantes.'
        );
      }
      console.error('Erro ao salvar ficha da unidade:', err);
    } finally {
      setSavingIntent(null);
      isSubmittingRef.current = false;
    }
  };

  const handleGoToDashboard = () => {
    if (savedProfile && onCompleteRegistration) {
      onCompleteRegistration(savedProfile, undefined);
    }
    onClose();
  };

  const reservedPublicUrl = savedProfile
    ? buildFriendlyBusinessUrl(
        {
          publicPath: savedProfile.publicPath,
          city: savedProfile.cityRegion,
          category: savedProfile.category,
          subcategory: savedProfile.subcategory,
          name: savedProfile.businessName,
          unitLabel: savedProfile.unitLabel,
        },
        typeof window !== 'undefined'
          ? window.location.origin
          : 'https://www.guiaponto.com.br'
      )
    : '';

  const handleCopyPublicUrl = () => {
    if (!reservedPublicUrl) return;
    navigator.clipboard?.writeText(reservedPublicUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const completedStatusMeta = savedProfile
    ? getUnifiedFichaStatus({
        status: savedProfile.status || 'pending_review',
        verified: false,
      })
    : null;

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/75 backdrop-blur-sm animate-fadeIn overflow-y-auto">
      <div className="relative w-full max-w-2xl bg-white rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-100 overflow-hidden max-h-[92dvh] my-auto flex flex-col">
        {/* Top Progress Header */}
        <div className="bg-slate-900 text-white px-4 sm:px-6 py-4 flex items-center justify-between gap-2 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-[#FE3A18] flex items-center justify-center text-white shrink-0 shadow-sm">
              {step === 'completed' ? (
                <CheckCircle2 className="w-5 h-5" />
              ) : (
                <Building2 className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-orange-400">
                {step === 'entry'
                  ? 'Passo 1 de 2 · Dados da Unidade'
                  : step === 'company_form'
                  ? 'Passo 2 de 2 · Ficha Única & URL Exclusiva'
                  : completedStatusMeta?.label || 'Ficha Salva'}
              </div>
              <h3 className="text-base sm:text-lg font-extrabold text-white leading-tight mt-0.5 truncate">
                {step === 'entry'
                  ? 'Cadastrar meu negócio'
                  : step === 'company_form'
                  ? 'Complete sua ficha e escolha como salvar'
                  : savedProfile?.status === 'draft'
                  ? 'Ficha salva como Rascunho'
                  : 'Ficha enviada para verificação'}
              </h3>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition-colors shrink-0 cursor-pointer"
            aria-label="Fechar"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Progress Bar */}
        <div className="bg-slate-50 px-4 sm:px-6 py-2.5 border-b border-slate-200/80 flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                step === 'entry'
                  ? 'bg-[#FE3A18] text-white'
                  : 'bg-emerald-600 text-white'
              }`}
            >
              {step === 'entry' ? '1' : '✓'}
            </span>
            <span
              className={`text-xs font-bold ${
                step === 'entry' ? 'text-slate-900' : 'text-emerald-700'
              }`}
            >
              Identificação
            </span>
          </div>

          <div className="flex-1 h-1.5 rounded-full bg-slate-200 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                step === 'entry'
                  ? 'w-1/2 bg-[#FE3A18]'
                  : step === 'company_form'
                  ? 'w-5/6 bg-[#FE3A18]'
                  : 'w-full bg-emerald-500'
              }`}
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`w-6 h-6 rounded-full text-xs font-bold flex items-center justify-center ${
                step === 'company_form'
                  ? 'bg-[#FE3A18] text-white'
                  : step === 'completed'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-500'
              }`}
            >
              {step === 'completed' ? '✓' : '2'}
            </span>
            <span
              className={`text-xs font-bold ${
                step === 'company_form'
                  ? 'text-slate-900'
                  : step === 'completed'
                  ? 'text-emerald-700'
                  : 'text-slate-500'
              }`}
            >
              Ficha da Unidade
            </span>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-4 sm:p-7 overflow-y-auto flex-1">
          {step === 'entry' && (
            <form onSubmit={handleEntrySubmit} className="space-y-4">
              <p className="text-xs sm:text-sm text-slate-600">
                Cada unidade cadastrada recebe sua própria ficha e uma URL pública exclusiva no Guiaponto. Preencha os dados uma única vez.
              </p>

              {activePlan === 'gratuito' && existingFreeBusiness && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 font-medium">
                  <strong>Plano Gratuito (1 ficha por conta):</strong> Você já possui{' '}
                  <strong>{existingFreeBusiness.name}</strong> cadastrado. Ao salvar, atualizaremos essa ficha existente sem duplicá-la.
                </div>
              )}

              {activePlan !== 'gratuito' && existingUnitsCount > 0 && (
                <div className="p-3 rounded-xl bg-sky-50 border border-sky-200 text-xs text-sky-900 font-medium">
                  <strong>Nova unidade ({existingUnitsCount} cadastrada(s)):</strong> Como você possui plano pago, esta unidade receberá uma ficha própria e uma URL pública exclusiva mesmo se compartilhar o nome da rede.
                </div>
              )}

              {step1Error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                  {step1Error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Nome Comercial da Empresa *
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      autoFocus={!businessName}
                      value={businessName}
                      onChange={(e) => {
                        setBusinessName(e.target.value);
                        if (duplicateDetected) setDuplicateDetected(null);
                      }}
                      placeholder="Ex: Sodiê Doces, Colégio Nexus, Clínica Vida..."
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white text-slate-900 font-medium text-sm focus:ring-2 focus:ring-[#FE3A18] focus:border-[#FE3A18] outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Unidade / Filial (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={100}
                    value={unitLabel}
                    onChange={(e) => setUnitLabel(e.target.value)}
                    placeholder="Ex: Unidade Campolim, Loja Centro..."
                    className="w-full px-3.5 py-3 rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white text-slate-900 font-medium text-sm focus:ring-2 focus:ring-[#FE3A18] focus:border-[#FE3A18] outline-none transition-all"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    WhatsApp para Clientes *
                  </label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="tel"
                      required
                      value={whatsapp}
                      onChange={(e) => {
                        setWhatsapp(e.target.value);
                        if (duplicateDetected) setDuplicateDetected(null);
                      }}
                      placeholder="(11) 99999-9999"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white text-slate-900 font-medium text-sm focus:ring-2 focus:ring-[#FE3A18] focus:border-[#FE3A18] outline-none transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    E-mail para Alertas de Clientes *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (duplicateDetected) setDuplicateDetected(null);
                      }}
                      placeholder="Ex: seuemail@seunegocio.com.br"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-300 bg-slate-50/60 focus:bg-white text-slate-900 font-medium text-sm focus:ring-2 focus:ring-[#FE3A18] focus:border-[#FE3A18] outline-none transition-all"
                    />
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <CepAddressFields
                    value={physicalAddress}
                    onChange={(nextVal) => {
                      setPhysicalAddress(nextVal);
                      if (duplicateDetected) setDuplicateDetected(null);
                    }}
                    compact
                  />
                </div>
              </div>

              {duplicateDetected && (
                <div className="p-4 sm:p-5 rounded-2xl bg-amber-50 border-2 border-amber-300 text-amber-950 space-y-3 shadow-xs">
                  <div className="flex items-center gap-2 font-black text-sm text-amber-900">
                    <AlertTriangle className="w-5 h-5 text-[#FE3A18] shrink-0" />
                    <span>Você já cadastrou este negócio</span>
                  </div>
                  <p className="text-xs sm:text-sm text-amber-900/90 leading-relaxed">
                    Identificamos que sua conta já possui uma ficha cadastrada para <strong>"{duplicateDetected.name}"</strong> neste mesmo endereço físico (considerando o complemento):
                    <span className="block mt-1 font-semibold text-slate-900 bg-white/80 px-2.5 py-1.5 rounded-lg border border-amber-200">
                      {duplicateDetected.address || formatFullPhysicalAddress(physicalAddress)}
                    </span>
                  </p>
                  <p className="text-xs text-amber-800 leading-relaxed">
                    A regra do Guiaponto é <strong>uma unidade = um cadastro</strong>. Para alterar a palavra-chave ({duplicateDetected.subcategory || duplicateDetected.category || 'atual'}), fotos ou dados, você pode editar o cadastro existente sem gerar duplicidades.
                  </p>
                  <div className="pt-1 flex flex-wrap items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => handleStartEditExisting(duplicateDetected)}
                      className="px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-xs shadow-md shadow-[#FE3A18]/20 inline-flex items-center gap-1.5 cursor-pointer transition-all hover:scale-102"
                    >
                      <Edit3 className="w-4 h-4" />
                      <span>Editar meu negócio</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDuplicateDetected(null)}
                      className="px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-slate-700 font-bold text-xs hover:bg-slate-50 cursor-pointer"
                    >
                      Revisar endereço
                    </button>
                  </div>
                </div>
              )}

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isCheckingDuplicate}
                  className="w-full py-3.5 px-6 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] disabled:opacity-60 text-white font-extrabold text-sm shadow-lg shadow-[#FE3A18]/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <span>
                    {isCheckingDuplicate
                      ? 'Verificando cadastro da unidade...'
                      : isEditingExisting
                      ? 'Continuar para editar palavra-chave e ficha'
                      : 'Continuar para Palavra-chave, Foto e Descrição'}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-1 text-xs text-slate-500">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Cadastro gratuito · Uma unidade = uma ficha = uma URL exclusiva
                </span>
              </div>
            </form>
          )}

          {step === 'company_form' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSaveUnit('pending_review');
              }}
              className="space-y-5"
            >
              {/* Compact Identity Summary Bar */}
              <div className="bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <span className="font-extrabold text-slate-900">
                    {businessName}
                    {unitLabel.trim() ? ` (${unitLabel.trim()})` : ''}
                  </span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-slate-600">{cityRegion}</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-emerald-700 font-semibold">{whatsapp}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep('entry')}
                  className="text-xs font-bold text-[#FE3A18] hover:underline flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Alterar
                </button>
              </div>

              {isEditingExisting && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs font-medium flex flex-wrap items-center justify-between gap-2 shadow-2xs">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>
                      <strong>Modo de Edição da Unidade:</strong> Alterar a palavra-chave abaixo atualizará o cadastro existente sem gerar duplicidades.
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setIsEditingExisting(false);
                        setEditingBusinessId(null);
                        setStep('entry');
                      }}
                      className="text-[11px] font-bold text-emerald-800 hover:underline cursor-pointer"
                    >
                      Cadastrar outra filial
                    </button>
                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                      1 unidade = 1 cadastro
                    </span>
                  </div>
                </div>
              )}

              {step2Error && (
                <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                  {step2Error}
                </div>
              )}

              {/* Mandatory 562-Keyword Selector */}
              <div>
                <KeywordAutocompleteInput
                  id="register-business-subcategory"
                  label={`${PRINCIPAL_KEYWORD_LABEL} *`}
                  helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                  value={subcategory}
                  allowCustom={false}
                  showCategoryBadge={false}
                  required
                  onChange={(kw, parentCat) => {
                    setSubcategory(kw);
                    setCategory(
                      parentCat ||
                        resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog)
                    );
                    if (step2Error) setStep2Error('');
                  }}
                />
              </div>

              {/* Unified Ficha Content & Exclusive URL Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                    <Building2 className="w-4 h-4 text-[#FE3A18]" />
                    <span>Ficha da Unidade · Apresentação e Foto</span>
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 flex items-center gap-1">
                    <MessageSquare className="w-3.5 h-3.5" />
                    WhatsApp direto: {whatsapp}
                  </span>
                </div>

                {/* Reserved Exclusive URL Preview */}
                <div className="px-3 py-2 rounded-xl bg-white border border-slate-200 text-[11px]">
                  <span className="font-bold text-slate-500 uppercase tracking-wider block">
                    Prévia da URL Pública Exclusiva desta Unidade
                  </span>
                  <span className="font-mono text-slate-800 break-all">
                    https://www.guiaponto.com.br{previewFriendlyPath}
                  </span>
                </div>

                {/* Principal Photo Upload */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-4">
                    <div className="aspect-[4/3] rounded-xl border border-slate-200 bg-white overflow-hidden flex items-center justify-center">
                      {photoDataUrl ? (
                        <img
                          src={photoDataUrl}
                          alt={businessName || 'Foto da unidade'}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <div className="text-center text-slate-400 px-2">
                          <ImageIcon className="w-5 h-5 mx-auto mb-1" />
                          <span className="text-[11px] font-semibold">Sem foto</span>
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="sm:col-span-8 space-y-2">
                    <label className="block text-[11px] font-bold text-slate-600">
                      Foto Principal do Negócio (opcional)
                    </label>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => photoInputRef.current?.click()}
                        className="px-3 py-2 rounded-xl bg-white border border-slate-300 hover:border-[#FE3A18] text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Upload className="w-3.5 h-3.5 text-[#FE3A18]" />
                        <span>{photoDataUrl ? 'Trocar Foto' : 'Enviar Foto'}</span>
                      </button>
                      {photoDataUrl && (
                        <button
                          type="button"
                          onClick={() => setPhotoDataUrl('')}
                          className="px-3 py-2 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Remover</span>
                        </button>
                      )}
                    </div>
                    {photoError && (
                      <p className="text-[11px] font-semibold text-rose-600">{photoError}</p>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Site ou Link Oficial da Empresa (opcional)
                  </label>
                  <div className="relative">
                    <Globe className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      maxLength={300}
                      value={website}
                      onChange={(e) => {
                        setWebsite(e.target.value);
                        if (step2Error) setStep2Error('');
                      }}
                      placeholder="https://suaempresa.com.br ou instagram.com/suaempresa"
                      className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-medium text-xs sm:text-sm focus:ring-2 focus:ring-[#FE3A18] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">
                    Descrição do negócio / serviços (opcional)
                  </label>
                  <textarea
                    rows={3}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder={effectiveDescription}
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 font-medium text-xs sm:text-sm focus:ring-2 focus:ring-[#FE3A18] outline-none resize-none"
                  />
                </div>
              </div>

              {/* Progressive Disclosure for Optional Details */}
              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowOptionalDetails((prev) => !prev)}
                  className="w-full px-4 py-2.5 bg-white hover:bg-slate-50 flex items-center justify-between text-xs font-bold text-slate-700 cursor-pointer transition-colors"
                >
                  <span>Adicionar horário, responsável ou CNPJ (opcional)</span>
                  {showOptionalDetails ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>

                {showOptionalDetails && (
                  <div className="p-4 bg-slate-50/70 border-t border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Seu Nome (opcional)
                      </label>
                      <input
                        type="text"
                        value={ownerName}
                        onChange={(e) => setOwnerName(e.target.value)}
                        placeholder="Ex: Alexandre Oliveira"
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#FE3A18]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        CNPJ (opcional)
                      </label>
                      <div className="relative">
                        <FileText className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={document}
                          onChange={(e) => setDocument(formatCnpj(e.target.value))}
                          maxLength={18}
                          placeholder="00.000.000/0001-00"
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#FE3A18]"
                        />
                      </div>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] font-bold text-slate-600 mb-1">
                        Horário de Atendimento
                      </label>
                      <div className="relative">
                        <Clock className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={openingHours}
                          onChange={(e) => setOpeningHours(e.target.value)}
                          className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs sm:text-sm outline-none focus:ring-2 focus:ring-[#FE3A18]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Explicit Status Actions: Draft vs Send for Verification */}
              <div className="pt-1 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setStep('entry')}
                  disabled={Boolean(savingIntent)}
                  className="px-4 py-3 rounded-xl border border-slate-300 text-slate-700 font-bold text-xs sm:text-sm hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Voltar
                </button>
                <button
                  type="button"
                  disabled={Boolean(savingIntent)}
                  onClick={() => void handleSaveUnit('draft')}
                  className="flex-1 py-3 px-4 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-60 text-slate-800 font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Save className="w-4 h-4 shrink-0 text-slate-600" />
                  <span>
                    {savingIntent === 'draft'
                      ? 'Salvando rascunho...'
                      : 'Salvar para concluir depois'}
                  </span>
                </button>
                <button
                  type="submit"
                  disabled={Boolean(savingIntent) || isSubmittingRef.current}
                  className="flex-1 py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-extrabold text-xs sm:text-sm shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <Send className="w-4 h-4 shrink-0" />
                  <span>
                    {savingIntent === 'pending_review'
                      ? 'Salvando alterações...'
                      : isEditingExisting
                      ? 'Atualizar meu negócio'
                      : 'Enviar para verificação'}
                  </span>
                </button>
              </div>
            </form>
          )}

          {step === 'completed' && savedProfile && completedStatusMeta && (
            <div className="text-center space-y-5 py-2">
              <div
                className={`w-16 h-16 rounded-2xl border flex items-center justify-center mx-auto shadow-sm ${
                  savedProfile.status === 'draft'
                    ? 'bg-slate-100 border-slate-200 text-slate-700'
                    : 'bg-amber-100 border-amber-200 text-amber-700'
                }`}
              >
                {savedProfile.status === 'draft' ? (
                  <Save className="w-8 h-8" />
                ) : (
                  <Clock className="w-8 h-8" />
                )}
              </div>

              <div>
                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-xs font-black uppercase ${
                    savedProfile.status === 'draft'
                      ? 'bg-slate-100 text-slate-700'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  {completedStatusMeta.label}
                </span>
                <h4 className="text-2xl font-extrabold text-slate-900 mt-2">
                  {savedProfile.status === 'draft'
                    ? 'Rascunho salvo com sucesso!'
                    : 'Ficha enviada para verificação!'}
                </h4>
                <p className="text-sm text-slate-600 mt-1 max-w-md mx-auto">
                  {savedProfile.status === 'draft'
                    ? `Os dados de ${savedProfile.businessName} foram salvos com segurança e permanecem fora da busca pública até você enviar para verificação.`
                    : `A ficha de ${savedProfile.businessName} em ${savedProfile.cityRegion} já está na fila de aprovação do Admin Master. Assim que aprovada, será publicada na URL exclusiva abaixo.`}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-3 text-xs">
                <div>
                  <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                    Ficha da Unidade
                  </span>
                  <p className="text-sm font-extrabold text-slate-900 mt-0.5">
                    {savedProfile.businessName}
                    {savedProfile.unitLabel ? ` · ${savedProfile.unitLabel}` : ''}
                  </p>
                  <p className="text-slate-600 mt-0.5">
                    {savedProfile.subcategory || savedProfile.category} · {savedProfile.address}
                  </p>
                </div>

                <div className="pt-2 border-t border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      URL Pública Exclusiva Reservada
                    </span>
                    <span className="font-mono text-[11px] text-slate-700 break-all">
                      {reservedPublicUrl}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyPublicUrl}
                    className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:border-[#FE3A18] text-slate-800 font-bold text-xs flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5 text-[#FE3A18]" />
                    <span>{copiedLink ? 'Link Copiado!' : 'Copiar Link'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto px-5 py-3.5 rounded-xl border border-slate-300 text-slate-700 font-bold text-sm hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Voltar ao Guia
                </button>
                <button
                  type="button"
                  onClick={handleGoToDashboard}
                  className="w-full sm:flex-1 py-3.5 px-6 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-extrabold text-sm shadow-lg flex items-center justify-center gap-2 transition-all cursor-pointer"
                >
                  <LayoutDashboard className="w-4 h-4 text-orange-400" />
                  <span>Ir para Meu Negócio no Painel</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
