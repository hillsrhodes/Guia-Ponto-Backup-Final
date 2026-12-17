/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Eye,
  Image as ImageIcon,
  Images,
  Megaphone,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FirestoreAdRecord,
  FirestoreAdStatus,
  cleanupDuplicateAdsAsAdmin,
  deleteAdFromFirestore,
  saveAdToFirestore,
  updateAdAsAdmin,
} from '../../services/firestoreSyncService';
import {
  PRINCIPAL_KEYWORD_HELPER_TEXT,
  PRINCIPAL_KEYWORD_LABEL,
  isValidCatalogKeyword,
  resolveParentCategoryForKeywordFromStore,
  useCategoriesCatalog
} from '../../services/categoriesStore';
import {
  compressImageFileToDataUrl,
  normalizeCategoryName,
  sanitizeSubcategoryForCategory,
} from '../../utils/businessUrl';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';

export interface AdminManagedAd extends FirestoreAdRecord {
  isDemo?: boolean;
}

interface AdminAdsManagerSectionProps {
  ads: AdminManagedAd[];
  businessNames: string[];
  isLoading: boolean;
  onRefresh: () => Promise<void> | void;
  onAdsChange: React.Dispatch<React.SetStateAction<AdminManagedAd[]>>;
  onNotify: (message: string) => void;
}

const DEFAULT_AD_IMAGE =
  'https://images.unsplash.com/photo-1556742049-0cfed4f6a45d?auto=format&fit=crop&w=800&q=80';

const AD_STATUS_OPTIONS: FirestoreAdStatus[] = ['Ativo', 'Pendente', 'Pausado', 'Expirado'];

export function AdminAdsManagerSection({
  ads,
  businessNames,
  isLoading,
  onRefresh,
  onAdsChange,
  onNotify,
}: AdminAdsManagerSectionProps) {
  const { categories: liveCategoriesCatalog, categoryNames } = useCategoriesCatalog();

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'Todos' | FirestoreAdStatus>('Todos');
  const [originFilter, setOriginFilter] = useState<'Todas' | 'firestore' | 'business' | 'local'>('Todas');
  const [categoryFilter, setCategoryFilter] = useState('Todas');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSyncingAction, setIsSyncingAction] = useState<string | null>(null);
  const [isCleaningDuplicates, setIsCleaningDuplicates] = useState(false);

  // Create / Edit Modal state (Full editable fields + Main Photo & Gallery Moderation)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAd, setEditingAd] = useState<AdminManagedAd | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formBusinessName, setFormBusinessName] = useState('');
  const [formCategory, setFormCategory] = useState(
    categoryNames[0] || 'Restaurantes & Gastronomia'
  );
  const [formSubcategory, setFormSubcategory] = useState('');
  const [formPrice, setFormPrice] = useState('Sob Consulta');
  const [formCity, setFormCity] = useState('');
  const [formWhatsapp, setFormWhatsapp] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formStatus, setFormStatus] = useState<FirestoreAdStatus>('Ativo');
  const [formFeatured, setFormFeatured] = useState(false);
  const [formImage, setFormImage] = useState('');
  const [formGallery, setFormGallery] = useState<string[]>([]);
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSavingModal, setIsSavingModal] = useState(false);

  const mainPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryPhotoInputRef = useRef<HTMLInputElement | null>(null);

  const uniqueBusinessNames = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of businessNames) {
      const trimmed = (raw || '').trim();
      if (!trimmed) continue;
      const norm = trimmed.toLowerCase();
      if (seen.has(norm)) continue;
      seen.add(norm);
      list.push(trimmed);
    }
    return list;
  }, [businessNames]);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(categoryNames);
    ads.forEach((ad) => {
      if (ad.category) set.add(ad.category);
    });
    return Array.from(set);
  }, [ads, categoryNames]);

  const metrics = useMemo(() => {
    const total = ads.length;
    const active = ads.filter((a) => a.status === 'Ativo').length;
    const pending = ads.filter((a) => a.status === 'Pendente').length;
    const paused = ads.filter((a) => a.status === 'Pausado').length;
    const expired = ads.filter((a) => a.status === 'Expirado').length;
    const attention = pending + paused;
    const featured = ads.filter((a) => a.featured).length;
    const businessBacked = ads.filter((a) => a.source === 'business').length;
    const directAds = ads.filter((a) => a.source === 'firestore').length;
    const totalClicks = ads.reduce((acc, a) => acc + (a.clicks || 0), 0);
    return {
      total,
      active,
      pending,
      paused,
      expired,
      attention,
      featured,
      businessBacked,
      directAds,
      totalClicks,
    };
  }, [ads]);

  const statusCounts: Record<'Todos' | FirestoreAdStatus, number> = {
    Todos: metrics.total,
    Ativo: metrics.active,
    Pendente: metrics.pending,
    Pausado: metrics.paused,
    Expirado: metrics.expired,
  };

  const filteredAds = useMemo(() => {
    const normalizeStr = (val?: string) =>
      String(val || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
    const q = normalizeStr(searchQuery);
    return ads.filter((ad) => {
      const matchesQuery =
        !q ||
        normalizeStr(ad.title).includes(q) ||
        normalizeStr(ad.businessName).includes(q) ||
        normalizeStr(ad.category).includes(q) ||
        normalizeStr(ad.subcategory).includes(q) ||
        normalizeStr(ad.description).includes(q) ||
        normalizeStr(ad.city).includes(q);
      const matchesStatus = statusFilter === 'Todos' || ad.status === statusFilter;
      const matchesOrigin = originFilter === 'Todas' || ad.source === originFilter;
      const matchesCategory = categoryFilter === 'Todas' || ad.category === categoryFilter;
      return matchesQuery && matchesStatus && matchesOrigin && matchesCategory;
    });
  }, [ads, searchQuery, statusFilter, originFilter, categoryFilter]);

  const openCreateModal = () => {
    setEditingAd(null);
    setFormTitle('');
    setFormBusinessName(businessNames[0] || '');
    setFormCategory(categoryNames[0] || 'Restaurantes & Gastronomia');
    setFormSubcategory('');
    setFormPrice('Sob Consulta');
    setFormCity('');
    setFormWhatsapp('');
    setFormDescription('');
    setFormStatus('Ativo');
    setFormFeatured(false);
    setFormImage(DEFAULT_AD_IMAGE);
    setFormGallery([]);
    setNewGalleryUrl('');
    setPhotoError(null);
    setModalError(null);
    setModalOpen(true);
  };

  const openEditModal = (ad: AdminManagedAd) => {
    const resolvedCat =
      ad.category || categoryNames[0] || 'Serviços Profissionais & B2B';
    setEditingAd(ad);
    setFormTitle(ad.title);
    setFormBusinessName(ad.businessName);
    setFormCategory(resolvedCat);
    setFormSubcategory(
      sanitizeSubcategoryForCategory(
        resolvedCat,
        ad.subcategory,
        liveCategoriesCatalog
      ) || ''
    );
    setFormPrice(ad.price || 'Sob Consulta');
    setFormCity(ad.city || 'Brasil');
    setFormWhatsapp(ad.whatsapp || '');
    setFormDescription(ad.description || '');
    setFormStatus(ad.status);
    setFormFeatured(Boolean(ad.featured));
    setFormImage(ad.image || '');
    setFormGallery(Array.isArray(ad.gallery) ? ad.gallery.filter(Boolean) : []);
    setNewGalleryUrl('');
    setPhotoError(null);
    setModalError(null);
    setModalOpen(true);
  };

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
      const compressed = await compressImageFileToDataUrl(file);
      if (!compressed || compressed.length > 195_000) {
        setPhotoError('Imagem muito grande após compressão. Tente um arquivo menor.');
        return;
      }
      setFormImage(compressed);
    } catch {
      setPhotoError('Erro ao processar a foto principal.');
    }
  };

  const handleRemoveMainPhotoPolicy = () => {
    setFormImage('');
    setPhotoError(null);
    onNotify('Foto principal removida para moderação. Clique em "Salvar Alterações" para persistir.');
  };

  const handleGalleryPhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (formGallery.length >= 6) {
      setPhotoError('A galeria suporta no máximo 6 fotos por anúncio.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setPhotoError('Selecione uma imagem válida para a galeria.');
      return;
    }
    setPhotoError(null);
    try {
      const compressed = await compressImageFileToDataUrl(file);
      if (!compressed || compressed.length > 195_000) {
        setPhotoError('Foto da galeria muito grande. Tente uma imagem menor.');
        return;
      }
      setFormGallery((prev) => [...prev, compressed].slice(0, 6));
    } catch {
      setPhotoError('Erro ao processar a foto da galeria.');
    }
  };

  const handleAddGalleryUrl = () => {
    const clean = newGalleryUrl.trim();
    if (!clean) return;
    if (!/^https?:\/\//i.test(clean)) {
      setPhotoError('Informe uma URL válida começando com https:// ou http://.');
      return;
    }
    if (formGallery.length >= 6) {
      setPhotoError('A galeria suporta no máximo 6 fotos por anúncio.');
      return;
    }
    setPhotoError(null);
    setFormGallery((prev) => (prev.includes(clean) ? prev : [...prev, clean].slice(0, 6)));
    setNewGalleryUrl('');
  };

  const handleRemoveGalleryPhoto = (idx: number) => {
    setFormGallery((prev) => prev.filter((_, i) => i !== idx));
  };

  const handlePromoteGalleryToMain = (url: string) => {
    setFormImage(url);
  };

  const saveAdModalWithStatus = async (overrideStatus?: FirestoreAdStatus) => {
    if (!formTitle.trim() || !formBusinessName.trim()) return;

    const trimmedKeyword = formSubcategory.trim();
    if (!trimmedKeyword || !isValidCatalogKeyword(trimmedKeyword, liveCategoriesCatalog)) {
      setModalError('Selecione uma palavra-chave oficial válida da lista antes de salvar.');
      return;
    }

    const resolvedCategory = normalizeCategoryName(
      resolveParentCategoryForKeywordFromStore(trimmedKeyword, liveCategoriesCatalog) ||
        formCategory ||
        'Serviços Profissionais & B2B'
    );

    setIsSavingModal(true);
    setModalError(null);

    try {
      const finalStatus = overrideStatus ?? formStatus;
      const cleanTitle = formTitle.trim();
      const cleanBusiness = formBusinessName.trim();
      const cleanCity = formCity.trim() || 'Brasil';
      const cleanDescription =
        formDescription.trim() ||
        `Anúncio oficial de ${cleanBusiness} em ${cleanCity} no Guiaponto.`;
      const cleanImage = formImage.trim();
      const cleanGallery = formGallery.map((g) => g.trim()).filter(Boolean).slice(0, 6);
      const cleanSubcategory = trimmedKeyword;

      if (editingAd) {
        if (!editingAd.isDemo) {
          await updateAdAsAdmin(editingAd.id, {
            ownerId: editingAd.ownerId,
            businessId: editingAd.businessId,
            title: cleanTitle,
            businessName: cleanBusiness,
            category: resolvedCategory,
            subcategory: cleanSubcategory,
            price: formPrice.trim() || 'Sob Consulta',
            city: cleanCity,
            whatsapp: formWhatsapp.trim(),
            description: cleanDescription,
            image: cleanImage,
            gallery: cleanGallery,
            status: finalStatus,
            featured: formFeatured,
          });
        } else {
          await saveAdToFirestore({
            id: editingAd.id,
            ownerId: editingAd.ownerId,
            businessId: editingAd.businessId,
            businessName: cleanBusiness,
            title: cleanTitle,
            category: resolvedCategory,
            subcategory: cleanSubcategory || undefined,
            price: formPrice.trim() || 'Sob Consulta',
            city: cleanCity,
            whatsapp: formWhatsapp.trim(),
            description: cleanDescription,
            image: cleanImage,
            gallery: cleanGallery,
            status: finalStatus,
            featured: formFeatured,
          });
        }

        onAdsChange((prev) =>
          prev.map((item) =>
            item.id === editingAd.id
              ? {
                  ...item,
                  title: cleanTitle,
                  businessName: cleanBusiness,
                  category: resolvedCategory,
                  subcategory: cleanSubcategory || undefined,
                  price: formPrice.trim() || 'Sob Consulta',
                  city: cleanCity,
                  whatsapp: formWhatsapp.trim(),
                  description: cleanDescription,
                  image: cleanImage,
                  gallery: cleanGallery,
                  status: finalStatus,
                  featured: formFeatured,
                  source: 'firestore',
                }
              : item
          )
        );

        onNotify(
          overrideStatus === 'Ativo'
            ? `Anúncio "${cleanTitle}" revisado, aprovado e publicado no Firestore!`
            : `Anúncio "${cleanTitle}" revisado e atualizado (incluindo fotos e galeria) no Firestore!`
        );
      } else {
        const newId = await saveAdToFirestore({
          businessName: cleanBusiness,
          title: cleanTitle,
          category: resolvedCategory,
          subcategory: cleanSubcategory || undefined,
          price: formPrice.trim() || 'Sob Consulta',
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          description: cleanDescription,
          image: cleanImage,
          gallery: cleanGallery,
          status: finalStatus,
          featured: formFeatured,
        });

        const createdRecord: AdminManagedAd = {
          id: newId,
          ownerId: 'admin',
          businessName: cleanBusiness,
          title: cleanTitle,
          category: resolvedCategory,
          subcategory: cleanSubcategory || undefined,
          price: formPrice.trim() || 'Sob Consulta',
          description: cleanDescription,
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          image: cleanImage,
          gallery: cleanGallery,
          status: finalStatus,
          featured: formFeatured,
          clicks: 0,
          impressions: 0,
          createdAtLabel: 'Agora mesmo',
          createdAtIso: new Date().toISOString(),
          source: 'firestore',
          isDemo: false,
        };

        onAdsChange((prev) => [createdRecord, ...prev.filter((a) => a.id !== newId)]);
        onNotify(`Novo anúncio "${cleanTitle}" publicado no Gerenciador de Anúncios!`);
      }

      setModalOpen(false);
      setEditingAd(null);
    } catch (err: any) {
      console.error('Erro ao salvar anúncio no painel admin:', err);
      setModalError(
        err?.message ||
          'Erro ao sincronizar no Firestore. Verifique sua conexão e tente novamente.'
      );
    } finally {
      setIsSavingModal(false);
    }
  };

  const handleSaveAdModal = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveAdModalWithStatus();
  };

  const handleChangeStatus = async (ad: AdminManagedAd, nextStatus: FirestoreAdStatus) => {
    setIsSyncingAction(ad.id);
    onAdsChange((prev) =>
      prev.map((item) =>
        item.id === ad.id ? { ...item, status: nextStatus, source: 'firestore' } : item
      )
    );
    try {
      if (!ad.isDemo) {
        await updateAdAsAdmin(ad.id, {
          ownerId: ad.ownerId,
          businessId: ad.businessId,
          businessName: ad.businessName,
          title: ad.title,
          category: ad.category,
          subcategory: ad.subcategory,
          price: ad.price,
          description: ad.description,
          city: ad.city,
          whatsapp: ad.whatsapp,
          image: ad.image,
          gallery: ad.gallery,
          featured: ad.featured,
          status: nextStatus,
        });
      }
      onNotify(
        nextStatus === 'Ativo' && ad.status === 'Pendente'
          ? `Anúncio "${ad.title}" aprovado na revisão e ativado na vitrine!`
          : `Status do anúncio "${ad.title}" alterado para ${nextStatus} no Firestore.`
      );
    } catch (err) {
      console.error('Erro ao atualizar status do anúncio:', err);
      onNotify(`Não foi possível sincronizar o status de "${ad.title}" no Firestore.`);
      void onRefresh();
    } finally {
      setIsSyncingAction(null);
    }
  };

  const handleToggleFeatured = async (ad: AdminManagedAd) => {
    setIsSyncingAction(ad.id);
    const nextFeatured = !ad.featured;
    onAdsChange((prev) =>
      prev.map((item) =>
        item.id === ad.id ? { ...item, featured: nextFeatured, source: 'firestore' } : item
      )
    );
    try {
      if (!ad.isDemo) {
        await updateAdAsAdmin(ad.id, {
          ownerId: ad.ownerId,
          businessId: ad.businessId,
          businessName: ad.businessName,
          title: ad.title,
          category: ad.category,
          subcategory: ad.subcategory,
          price: ad.price,
          description: ad.description,
          city: ad.city,
          whatsapp: ad.whatsapp,
          image: ad.image,
          gallery: ad.gallery,
          status: ad.status,
          featured: nextFeatured,
        });
      }
      onNotify(
        nextFeatured
          ? `Anúncio "${ad.title}" destacado no topo do diretório!`
          : `Destaque removido de "${ad.title}".`
      );
    } catch (err) {
      console.error('Erro ao alternar destaque do anúncio:', err);
      onNotify('Não foi possível sincronizar o destaque no Firestore.');
      void onRefresh();
    } finally {
      setIsSyncingAction(null);
    }
  };

  const handleDeleteAd = async (ad: AdminManagedAd) => {
    setIsSyncingAction(ad.id);
    setConfirmDeleteId(null);
    try {
      if (!ad.isDemo) {
        await deleteAdFromFirestore(ad.id, {
          businessId: ad.businessId,
          businessName: ad.businessName,
          title: ad.title,
          source: ad.source,
          preserveBusiness: true,
        });
      }
      onAdsChange((prev) => prev.filter((item) => item.id !== ad.id));
      onNotify(`Anúncio "${ad.title}" excluído permanentemente do banco de dados.`);
    } catch (err: any) {
      console.error('Erro ao excluir anúncio:', err);
      onNotify(
        err?.message
          ? `Falha ao excluir "${ad.title}": ${err.message}`
          : `Erro ao excluir "${ad.title}" no banco de dados.`
      );
      void onRefresh();
    } finally {
      setIsSyncingAction(null);
    }
  };

  const handleCleanupDuplicates = async () => {
    setIsCleaningDuplicates(true);
    try {
      const result = await cleanupDuplicateAdsAsAdmin();
      await onRefresh();
      const total = result.removedAdsCount + result.removedBusinessesCount;
      if (total > 0) {
        onNotify(
          `Limpeza concluída: ${result.removedAdsCount} anúncio(s) e ${result.removedBusinessesCount} cadastro(s) duplicado(s) removido(s) definitivamente.`
        );
      } else {
        onNotify('Nenhum registro duplicado encontrado no banco de dados.');
      }
    } catch (err: any) {
      console.error('Erro ao limpar duplicados:', err);
      onNotify(
        err?.message || 'Não foi possível limpar duplicados no banco de dados.'
      );
    } finally {
      setIsCleaningDuplicates(false);
    }
  };

  const handlePreviewInDirectory = (ad: AdminManagedAd) => {
    try {
      window.localStorage.setItem(
        'guiaponto_editor_preview_ad',
        JSON.stringify({
          id: ad.id,
          title: ad.title,
          category: ad.category,
          subcategory: ad.subcategory,
          price: ad.price,
          description: ad.description || `Anúncio publicado por ${ad.businessName} no Guiaponto.`,
          image: ad.image,
          gallery: ad.gallery,
          cityRegion: ad.city,
          whatsapp: ad.whatsapp,
        })
      );
    } catch {
      // Ignore storage error
    }
    const params = new URLSearchParams({ view: 'vitrine', busca: ad.title });
    window.location.href = `/?${params.toString()}`;
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Total de Anúncios</span>
            <Megaphone className="w-4 h-4 text-[#FE3A18]" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2 font-mono tabular-nums">
            {metrics.total}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {metrics.directAds} anúncios + {metrics.businessBacked} fichas da vitrine
          </div>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Anúncios Ativos</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-emerald-700 mt-2 font-mono tabular-nums">
            {metrics.active}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {metrics.featured} em destaque prioritário
          </div>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Aguardando Revisão / Pausados</span>
            <PauseCircle className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-black text-amber-700 mt-2 font-mono tabular-nums">
            {metrics.attention}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            {metrics.pending} pendentes de revisão · {metrics.paused} pausados
          </div>
        </div>

        <div className="bg-white rounded-3xl p-5 border border-slate-200 shadow-xs">
          <div className="flex items-center justify-between text-xs font-bold text-slate-500">
            <span>Cliques Registrados</span>
            <Sparkles className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-black text-slate-900 mt-2 font-mono tabular-nums">
            {metrics.totalClicks.toLocaleString('pt-BR')}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Soma dos anúncios gerenciados
          </div>
        </div>
      </div>

      {/* Controls & Filters Bar */}
      <div className="bg-white rounded-3xl p-4 sm:p-6 border border-slate-200 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 w-full lg:max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar anúncio por título, empresa, categoria, descrição ou cidade..."
              className="w-full pl-11 pr-4 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-xs sm:text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCleanupDuplicates()}
              disabled={isCleaningDuplicates || isLoading}
              className="px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
              title="Remove registros duplicados antigos no banco de dados preservando o cadastro principal"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isCleaningDuplicates ? 'Limpando...' : 'Limpar duplicados'}</span>
            </button>

            <button
              type="button"
              onClick={() => void onRefresh()}
              disabled={isLoading}
              className="px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Atualizando...' : 'Atualizar lista'}</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 shadow-sm transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Novo Anúncio</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-bold text-slate-500 mr-1">Status:</span>
            {(['Todos', ...AD_STATUS_OPTIONS] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap shrink-0 transition-colors cursor-pointer tabular-nums ${
                  statusFilter === status
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
                }`}
              >
                {status} ({statusCounts[status]})
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="admin-ads-origin-filter"
                className="text-xs font-bold text-slate-500 shrink-0"
              >
                Origem:
              </label>
              <select
                id="admin-ads-origin-filter"
                value={originFilter}
                onChange={(e) =>
                  setOriginFilter(e.target.value as 'Todas' | 'firestore' | 'business' | 'local')
                }
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#FE3A18] cursor-pointer"
              >
                <option value="Todas">Todos ({metrics.total})</option>
                <option value="firestore">Anúncios (/ads) ({metrics.directAds})</option>
                <option value="business">Fichas da Vitrine ({metrics.businessBacked})</option>
                <option value="local">Recém-criados (Local)</option>
              </select>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="admin-ads-category-filter"
                className="text-xs font-bold text-slate-500 shrink-0"
              >
                Categoria:
              </label>
              <select
                id="admin-ads-category-filter"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-800 focus:outline-none focus:border-[#FE3A18] cursor-pointer"
              >
                <option value="Todas">Todas as categorias</option>
                {availableCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Ads Table */}
      <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
        {filteredAds.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <Megaphone className="w-6 h-6" />
            </div>
            <p className="text-sm font-black text-slate-900">
              Nenhum anúncio encontrado para os filtros aplicados.
            </p>
            <p className="text-xs text-slate-500">
              Crie um anúncio diretamente aqui ou clique em &ldquo;Atualizar lista&rdquo; para carregar novos cadastros.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-600">
                  <th className="py-4 px-5">Anúncio &amp; Fotos</th>
                  <th className="py-4 px-5">Categoria / Cidade</th>
                  <th className="py-4 px-5">Preço / Oferta</th>
                  <th className="py-4 px-5">Status</th>
                  <th className="py-4 px-5 text-right">Desempenho</th>
                  <th className="py-4 px-5 text-right">Ações Admin</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs sm:text-sm">
                {filteredAds.map((ad) => {
                  const busy = isSyncingAction === ad.id;
                  const galleryCount = Array.isArray(ad.gallery) ? ad.gallery.length : 0;
                  return (
                    <tr key={ad.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-4 px-5 align-top">
                        <div className="flex items-start gap-3">
                          {ad.image?.trim() ? (
                            <img
                              src={ad.image.trim()}
                              alt={ad.title}
                              referrerPolicy="no-referrer"
                              className="w-14 h-14 rounded-xl object-cover border border-slate-200 shrink-0 bg-slate-100"
                            />
                          ) : (
                            <div
                              className="w-14 h-14 rounded-xl border border-dashed border-amber-300 bg-amber-50 text-amber-700 flex flex-col items-center justify-center shrink-0 text-[9px] font-bold text-center px-1"
                              title="Foto principal removida / sem imagem"
                            >
                              <ImageIcon className="w-4 h-4 mb-0.5" />
                              <span>Sem foto</span>
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="font-black text-slate-900 leading-snug">
                              {ad.title}
                            </div>
                            <div className="text-xs text-slate-600 font-semibold mt-0.5">
                              {ad.businessName}
                            </div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1">
                              <span
                                className={`text-[10px] font-extrabold px-2 py-0.5 rounded-md ${
                                  ad.isDemo
                                    ? 'bg-slate-100 text-slate-600'
                                    : ad.source === 'firestore'
                                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                    : ad.source === 'business'
                                    ? 'bg-indigo-50 text-indigo-700 border border-indigo-200'
                                    : 'bg-sky-50 text-sky-700 border border-sky-200'
                                }`}
                              >
                                {ad.isDemo
                                  ? 'Catálogo Base'
                                  : ad.source === 'firestore'
                                  ? 'Anúncio Firestore'
                                  : ad.source === 'business'
                                  ? 'Ficha da Vitrine'
                                  : 'Recém-criado'}
                              </span>
                              {galleryCount > 0 && (
                                <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-700">
                                  +{galleryCount} na galeria
                                </span>
                              )}
                              {ad.featured && (
                                <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-md bg-amber-50 text-amber-800 border border-amber-200">
                                  ★ Destaque
                                </span>
                              )}
                              <span className="text-[10px] text-slate-400">
                                Criado: {ad.createdAtLabel}
                              </span>
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-4 px-5 align-top">
                        <div className="font-bold text-slate-800">{ad.category}</div>
                        {ad.subcategory && (
                          <div className="text-[11px] font-semibold text-[#FE3A18]">
                            {ad.subcategory}
                          </div>
                        )}
                        <div className="text-xs text-slate-500 mt-0.5">{ad.city}</div>
                        {ad.whatsapp && (
                          <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                            {ad.whatsapp}
                          </div>
                        )}
                      </td>

                      <td className="py-4 px-5 align-top">
                        <span className="font-extrabold text-slate-900 text-xs">
                          {ad.price || 'Sob Consulta'}
                        </span>
                      </td>

                      <td className="py-4 px-5 align-top">
                        <select
                          aria-label={`Status de ${ad.title}`}
                          value={ad.status}
                          disabled={busy}
                          onChange={(e) =>
                            void handleChangeStatus(ad, e.target.value as FirestoreAdStatus)
                          }
                          className={`px-2.5 py-1.5 rounded-xl border text-xs font-extrabold cursor-pointer focus:outline-none focus:border-[#FE3A18] ${
                            ad.status === 'Ativo'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : ad.status === 'Pendente'
                              ? 'bg-amber-50 border-amber-200 text-amber-800'
                              : ad.status === 'Pausado'
                              ? 'bg-slate-100 border-slate-200 text-slate-700'
                              : 'bg-rose-50 border-rose-200 text-rose-700'
                          }`}
                        >
                          {AD_STATUS_OPTIONS.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-4 px-5 align-top text-right font-mono tabular-nums">
                        <div className="font-bold text-slate-900">
                          {ad.clicks.toLocaleString('pt-BR')} cliques
                        </div>
                        <div className="text-xs text-slate-500">
                          {ad.impressions.toLocaleString('pt-BR')} views
                        </div>
                      </td>

                      <td className="py-4 px-5 align-top text-right">
                        <div className="flex flex-wrap items-center justify-end gap-1.5">
                          {ad.status === 'Pendente' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleChangeStatus(ad, 'Ativo')}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors disabled:opacity-60"
                              title="Aprovar revisão e publicar anúncio como Ativo"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Aprovar</span>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openEditModal(ad)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                            title="Revisar conteúdo, editar todos os campos e moderar fotos"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Revisar &amp; Editar</span>
                          </button>

                          {ad.status !== 'Pendente' && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleChangeStatus(
                                  ad,
                                  ad.status === 'Ativo' ? 'Pausado' : 'Ativo'
                                )
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                                ad.status === 'Ativo'
                                  ? 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              }`}
                              title={ad.status === 'Ativo' ? 'Pausar anúncio' : 'Ativar anúncio'}
                            >
                              {ad.status === 'Ativo' ? (
                                <>
                                  <PauseCircle className="w-3.5 h-3.5" />
                                  <span>Pausar</span>
                                </>
                              ) : (
                                <>
                                  <PlayCircle className="w-3.5 h-3.5" />
                                  <span>Ativar</span>
                                </>
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleToggleFeatured(ad)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-bold border whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                              ad.featured
                                ? 'bg-amber-50 border-amber-300 text-amber-800'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                            title="Destacar anúncio no topo"
                          >
                            {ad.featured ? 'Topo ★' : 'Destacar'}
                          </button>

                          <button
                            type="button"
                            onClick={() => handlePreviewInDirectory(ad)}
                            className="p-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer shrink-0"
                            title="Visualizar no diretório"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {confirmDeleteId === ad.id ? (
                            <div className="inline-flex items-center gap-1 bg-rose-50 border border-rose-200 rounded-lg px-2 py-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeleteAd(ad)}
                                className="text-[11px] font-extrabold text-rose-700 hover:underline whitespace-nowrap cursor-pointer disabled:opacity-60"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 whitespace-nowrap cursor-pointer"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => setConfirmDeleteId(ad.id)}
                              className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer shrink-0 disabled:opacity-60"
                              title="Excluir permanentemente"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Full Create / Edit & Photo Moderation Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-[70] bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-slate-200 sticky top-0 bg-white z-10">
              <div>
                <span className="text-[11px] font-black uppercase tracking-wider text-[#FE3A18]">
                  Gerenciador de Anúncios · Revisão, Edição Completa &amp; Moderação
                </span>
                <h3 className="text-lg font-black text-slate-900">
                  {editingAd ? 'Revisar e Editar Anúncio' : 'Criar Novo Anúncio'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                aria-label="Fechar modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editingAd && (
              <div className="mx-6 mt-5 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-700">
                  <span className="font-black text-slate-900">Decisão de Revisão Admin:</span>{' '}
                  {editingAd.source === 'business'
                    ? 'Origem: Ficha da Vitrine (/businesses). Ao salvar, cria/sincroniza automaticamente o anúncio completo.'
                    : 'Edite qualquer campo abaixo e defina o status de aprovação.'}
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {AD_STATUS_OPTIONS.map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setFormStatus(st)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold whitespace-nowrap cursor-pointer transition-colors ${
                        formStatus === st
                          ? st === 'Ativo'
                            ? 'bg-emerald-600 text-white'
                            : st === 'Pendente'
                            ? 'bg-amber-500 text-white'
                            : st === 'Pausado'
                            ? 'bg-slate-800 text-white'
                            : 'bg-rose-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {st === 'Ativo' ? 'Aprovar (Ativo)' : st}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <form onSubmit={handleSaveAdModal} className="p-6 space-y-5">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{modalError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Título do Anúncio *
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Ex.: Almoço Executivo Completo — Atendimento Presencial"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Negócio Anunciante *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={140}
                    list="admin-ads-business-suggestions"
                    value={formBusinessName}
                    onChange={(e) => setFormBusinessName(e.target.value)}
                    placeholder="Nome do negócio"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                  />
                  <datalist id="admin-ads-business-suggestions">
                    {uniqueBusinessNames.map((name) => (
                      <option key={name} value={name} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <KeywordAutocompleteInput
                    id="admin-ads-manager-subcategory"
                    label={PRINCIPAL_KEYWORD_LABEL}
                    helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                    value={formSubcategory}
                    allowCustom={false}
                    showCategoryBadge={false}
                    required
                    onChange={(kw, parentCat) => {
                      setFormSubcategory(kw);
                      const resolvedParent =
                        parentCat ||
                        resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog);
                      if (resolvedParent) {
                        setFormCategory(normalizeCategoryName(resolvedParent));
                      }
                    }}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Preço / Condição
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={formPrice}
                    onChange={(e) => setFormPrice(e.target.value)}
                    placeholder="R$ 49,90 ou Sob Consulta"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Cidade / UF
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    placeholder="Ex: Curitiba - PR"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    WhatsApp Comercial
                  </label>
                  <input
                    type="text"
                    maxLength={32}
                    value={formWhatsapp}
                    onChange={(e) => setFormWhatsapp(e.target.value)}
                    placeholder="(11) 99999-0000"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Descrição do Anúncio
                </label>
                <textarea
                  rows={3}
                  maxLength={2500}
                  value={formDescription}
                  onChange={(e) => setFormDescription(e.target.value)}
                  placeholder="Descreva oferta, diferenciais presenciais e chamada para contato no WhatsApp..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                />
              </div>

              {/* MAIN PHOTO & POLICY MODERATION */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-900">
                    <ImageIcon className="w-4 h-4 text-[#FE3A18]" />
                    <span>Foto Principal do Anúncio (Edição &amp; Moderação)</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <input
                      ref={mainPhotoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleMainPhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => mainPhotoInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#FE3A18]" />
                      <span>Substituir Foto</span>
                    </button>
                    {formImage && (
                      <button
                        type="button"
                        onClick={handleRemoveMainPhotoPolicy}
                        className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Remover Foto (Violação)</span>
                      </button>
                    )}
                  </div>
                </div>

                {photoError && (
                  <p className="text-xs font-bold text-rose-600">{photoError}</p>
                )}

                <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3">
                  {formImage.trim() ? (
                    <img
                      src={formImage.trim()}
                      alt={formTitle || 'Foto principal'}
                      referrerPolicy="no-referrer"
                      className="w-24 h-24 rounded-xl object-cover border border-slate-300 shrink-0 bg-white"
                    />
                  ) : (
                    <div className="w-24 h-24 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50 text-amber-800 flex flex-col items-center justify-center text-[10px] font-bold text-center p-2 shrink-0">
                      <ShieldAlert className="w-5 h-5 mb-1" />
                      <span>Foto removida (anúncio mantido)</span>
                    </div>
                  )}

                  <div className="flex-1 w-full space-y-1.5">
                    <label className="block text-[11px] font-semibold text-slate-600">
                      Ou informe a URL da nova foto principal:
                    </label>
                    <input
                      type="text"
                      value={formImage}
                      onChange={(e) => setFormImage(e.target.value)}
                      placeholder="https://... (deixe em branco para manter sem foto)"
                      className="w-full px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs focus:border-[#FE3A18] focus:outline-none"
                    />
                    <p className="text-[11px] text-slate-500">
                      Você pode trocar ou remover uma imagem fora das políticas mantendo o anúncio publicado. A alteração reflete no painel do dono e na página pública.
                    </p>
                  </div>
                </div>
              </div>

              {/* GALLERY MODERATION */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-black text-slate-900">
                    <Images className="w-4 h-4 text-indigo-600" />
                    <span>Galeria de Fotos ({formGallery.length}/6)</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={galleryPhotoInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleGalleryPhotoUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={formGallery.length >= 6}
                      onClick={() => galleryPhotoInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 disabled:opacity-50 border border-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-indigo-600" />
                      <span>Enviar p/ Galeria</span>
                    </button>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={newGalleryUrl}
                    onChange={(e) => setNewGalleryUrl(e.target.value)}
                    placeholder="Adicionar foto na galeria por URL (https://...)"
                    className="flex-1 px-3 py-2 rounded-xl bg-white border border-slate-200 text-xs focus:border-[#FE3A18] focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={formGallery.length >= 6 || !newGalleryUrl.trim()}
                    onClick={handleAddGalleryUrl}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                  >
                    + Adicionar URL
                  </button>
                </div>

                {formGallery.filter((u) => u && u.trim().length > 0).length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    Nenhuma foto adicional na galeria deste anúncio.
                  </p>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    {formGallery
                      .filter((u) => u && u.trim().length > 0)
                      .map((url, idx) => (
                      <div
                        key={`${idx}-${url.slice(0, 32)}`}
                        className="relative group rounded-xl overflow-hidden border border-slate-200 bg-white"
                      >
                        <img
                          src={url.trim()}
                          alt={`Galeria ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="w-full h-24 object-cover"
                        />
                        <div className="p-1.5 flex items-center justify-between gap-1 bg-white border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => handlePromoteGalleryToMain(url)}
                            className="text-[10px] font-bold text-slate-700 hover:text-[#FE3A18] cursor-pointer truncate"
                            title="Definir como foto principal"
                          >
                            Usar como capa
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveGalleryPhoto(idx)}
                            className="p-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer shrink-0"
                            title="Remover foto da galeria"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center pt-1">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Status de Publicação
                  </label>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as FirestoreAdStatus)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold focus:bg-white focus:border-[#FE3A18] focus:outline-none"
                  >
                    {AD_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="flex items-center gap-2.5 pt-5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formFeatured}
                    onChange={(e) => setFormFeatured(e.target.checked)}
                    className="w-4 h-4 accent-[#FE3A18] rounded cursor-pointer"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    Fixar como Anúncio em Destaque (★)
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-4 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Cancelar
                </button>
                {editingAd && formStatus !== 'Ativo' && (
                  <button
                    type="button"
                    disabled={isSavingModal}
                    onClick={() => void saveAdModalWithStatus('Ativo')}
                    className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Aprovar e Publicar</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={isSavingModal}
                  className="px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold whitespace-nowrap cursor-pointer disabled:opacity-60"
                >
                  {isSavingModal
                    ? 'Salvando no Firestore...'
                    : editingAd
                    ? 'Salvar Revisão & Alterações'
                    : 'Publicar Anúncio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
