/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Image as ImageIcon,
  Images,
  Loader2,
  Plus,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  FirestoreAdStatus,
  saveAdToFirestore,
  updateAdAsAdmin,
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
  compressImageFileToDataUrl,
  sanitizeSubcategoryForCategory,
} from '../../utils/businessUrl';
import { KeywordAutocompleteInput } from '../ui/KeywordAutocompleteInput';
import type { AdminManagedAd } from './AdminAdsManagerSection';

const AD_STATUS_OPTIONS: FirestoreAdStatus[] = ['Ativo', 'Pendente', 'Pausado', 'Expirado'];

export interface AdminAdEditorPrefill {
  ownerId?: string;
  businessId?: string;
  businessName: string;
  category?: string;
  subcategory?: string;
  city?: string;
  whatsapp?: string;
}

interface AdminAdEditorModalProps {
  isOpen: boolean;
  editingAd: AdminManagedAd | null;
  prefillBusiness?: AdminAdEditorPrefill | null;
  businessNames: string[];
  onClose: () => void;
  onSaved: (savedAd: AdminManagedAd, isNew: boolean) => void;
  onNotify: (message: string) => void;
}

export const AdminAdEditorModal: React.FC<AdminAdEditorModalProps> = ({
  isOpen,
  editingAd,
  prefillBusiness,
  businessNames,
  onClose,
  onSaved,
  onNotify,
}) => {
  const { categories: liveCategoriesCatalog, categoryNames } = useCategoriesCatalog();

  const [formTitle, setFormTitle] = useState('');
  const [formBusinessName, setFormBusinessName] = useState('');
  const [formCategory, setFormCategory] = useState(
    categoryNames[0] || 'Serviços Profissionais & B2B'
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
  const [isSaving, setIsSaving] = useState(false);

  const mainPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const galleryPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const lastInitKeyRef = useRef<string>('');

  useEffect(() => {
    if (!isOpen) {
      lastInitKeyRef.current = '';
      return;
    }
    const initKey = editingAd
      ? `edit:${editingAd.id}`
      : `new:${prefillBusiness?.businessId || prefillBusiness?.businessName || 'empty'}`;
    if (lastInitKeyRef.current === initKey) return;
    lastInitKeyRef.current = initKey;

    if (editingAd) {
      const resolvedCat =
        editingAd.category || categoryNames[0] || 'Serviços Profissionais & B2B';
      const initialKw =
        editingAd.subcategory ||
        (isValidCatalogKeyword(editingAd.category, liveCategoriesCatalog) ? editingAd.category : '') ||
        '';
      setFormTitle(editingAd.title || '');
      setFormBusinessName(editingAd.businessName || '');
      setFormCategory(
        initialKw ? resolveParentCategoryForKeywordFromStore(initialKw, liveCategoriesCatalog) : resolvedCat
      );
      setFormSubcategory(
        sanitizeSubcategoryForCategory(
          resolvedCat,
          initialKw,
          liveCategoriesCatalog
        ) || ''
      );
      setFormPrice(editingAd.price || 'Sob Consulta');
      setFormCity(editingAd.city || 'Brasil');
      setFormWhatsapp(editingAd.whatsapp || '');
      setFormDescription(editingAd.description || '');
      setFormStatus(editingAd.status || 'Ativo');
      setFormFeatured(Boolean(editingAd.featured));
      setFormImage(editingAd.image || '');
      setFormGallery(Array.isArray(editingAd.gallery) ? editingAd.gallery.filter(Boolean) : []);
    } else {
      const resolvedCat =
        prefillBusiness?.category || categoryNames[0] || 'Serviços Profissionais & B2B';
      const initialKw = prefillBusiness?.subcategory || '';
      setFormTitle('');
      setFormBusinessName(prefillBusiness?.businessName || businessNames[0] || '');
      setFormCategory(
        initialKw ? resolveParentCategoryForKeywordFromStore(initialKw, liveCategoriesCatalog) : resolvedCat
      );
      setFormSubcategory(
        sanitizeSubcategoryForCategory(
          resolvedCat,
          initialKw,
          liveCategoriesCatalog
        ) || ''
      );
      setFormPrice('Sob Consulta');
      setFormCity(prefillBusiness?.city || 'Brasil');
      setFormWhatsapp(prefillBusiness?.whatsapp || '');
      setFormDescription('');
      setFormStatus('Ativo');
      setFormFeatured(false);
      setFormImage('');
      setFormGallery([]);
    }
    setNewGalleryUrl('');
    setPhotoError(null);
    setModalError(null);
  }, [isOpen, editingAd, prefillBusiness, businessNames, categoryNames, liveCategoriesCatalog]);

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

  if (!isOpen) return null;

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
      const compressed = await compressImageFileToDataUrl(file, {
        maxDimension: 640,
        maxDataUrlChars: 95_000,
      });
      if (!compressed || compressed.length > 110_000) {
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = formTitle.trim();
    const cleanBusiness = formBusinessName.trim();
    if (cleanTitle.length < 2) {
      setModalError('Informe um título com pelo menos 2 caracteres.');
      return;
    }
    if (cleanBusiness.length < 2) {
      setModalError('Informe o nome da empresa vinculada.');
      return;
    }
    if (!isValidCatalogKeyword(formSubcategory, liveCategoriesCatalog)) {
      setModalError('Selecione uma palavra-chave oficial da lista para continuar.');
      return;
    }

    setIsSaving(true);
    setModalError(null);

    try {
      const cleanCity = formCity.trim() || 'Brasil';
      const cleanPrice = formPrice.trim() || 'Sob Consulta';
      const cleanDescription =
        formDescription.trim() ||
        `Anúncio oficial de ${cleanBusiness} em ${cleanCity} no Guiaponto.`;
      const cleanImage = formImage.trim();
      const cleanGallery = formGallery.map((g) => g.trim()).filter(Boolean).slice(0, 6);
      const cleanSubcategory = formSubcategory.trim();
      const silentCategory = resolveParentCategoryForKeywordFromStore(
        cleanSubcategory,
        liveCategoriesCatalog
      );
      const targetBusinessId = editingAd?.businessId || prefillBusiness?.businessId;

      if (editingAd) {
        await updateAdAsAdmin(editingAd.id, {
          ownerId: editingAd.ownerId,
          businessId: targetBusinessId,
          businessName: cleanBusiness,
          title: cleanTitle,
          category: silentCategory,
          subcategory: cleanSubcategory,
          price: cleanPrice,
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          description: cleanDescription,
          image: cleanImage,
          gallery: cleanGallery,
          status: formStatus,
          featured: formFeatured,
        });

        const updated: AdminManagedAd = {
          ...editingAd,
          businessId: targetBusinessId,
          businessName: cleanBusiness,
          title: cleanTitle,
          category: silentCategory,
          subcategory: cleanSubcategory || undefined,
          price: cleanPrice,
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          description: cleanDescription,
          image: cleanImage,
          gallery: cleanGallery,
          status: formStatus,
          featured: formFeatured,
          source: 'firestore',
        };

        onSaved(updated, false);
        onNotify(`Anúncio "${cleanTitle}" revisado e atualizado pelo Admin no Firestore.`);
      } else {
        const newId = await saveAdToFirestore({
          ownerId: prefillBusiness?.ownerId,
          businessId: targetBusinessId,
          businessName: cleanBusiness,
          title: cleanTitle,
          category: silentCategory,
          subcategory: cleanSubcategory || undefined,
          price: cleanPrice,
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          description: cleanDescription,
          image: cleanImage,
          gallery: cleanGallery,
          status: formStatus,
          featured: formFeatured,
        });

        const created: AdminManagedAd = {
          id: newId,
          ownerId: prefillBusiness?.ownerId || 'admin',
          businessId: targetBusinessId,
          businessName: cleanBusiness,
          title: cleanTitle,
          category: silentCategory,
          subcategory: cleanSubcategory || undefined,
          price: cleanPrice,
          description: cleanDescription,
          city: cleanCity,
          whatsapp: formWhatsapp.trim(),
          image: cleanImage,
          gallery: cleanGallery,
          status: formStatus,
          featured: formFeatured,
          clicks: 0,
          impressions: 0,
          createdAtLabel: 'Agora mesmo',
          createdAtIso: new Date().toISOString(),
          source: 'firestore',
          isDemo: false,
        };

        onSaved(created, true);
        onNotify(`Anúncio "${cleanTitle}" criado para ${cleanBusiness} e publicado no Firestore.`);
      }

      onClose();
    } catch (err: any) {
      console.error('[AdminAdEditorModal] Erro ao salvar anúncio:', err);
      setModalError(
        err?.message || 'Erro ao salvar alterações do anúncio no Firestore. Tente novamente.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-ad-editor-title"
    >
      <div className="bg-white w-full max-w-3xl max-h-[90vh] rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h3
              id="admin-ad-editor-title"
              className="text-base sm:text-lg font-black text-slate-900 truncate"
            >
              {editingAd ? 'Editar Anúncio (Poder Admin)' : 'Criar Novo Anúncio para Empresa'}
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {editingAd
                ? `ID: ${editingAd.id} · Alterações sincronizam com o Firestore e a vitrine pública`
                : `Empresa vinculada: ${formBusinessName || 'Selecione ou informe a empresa'}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Fechar editor de anúncio"
            className="p-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {modalError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{modalError}</span>
            </div>
          )}

          {/* Core Text Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label
                htmlFor="admin-ad-title-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Título do anúncio *
              </label>
              <input
                id="admin-ad-title-input"
                type="text"
                required
                maxLength={160}
                value={formTitle}
                onChange={(e) => setFormTitle(e.target.value)}
                placeholder="Ex.: Rodízio Artesanal + Entrega Rápida"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15"
              />
            </div>

            <div>
              <label
                htmlFor="admin-ad-business-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Empresa vinculada *
              </label>
              <input
                id="admin-ad-business-input"
                type="text"
                required
                maxLength={140}
                list="admin-ad-editor-businesses"
                value={formBusinessName}
                onChange={(e) => setFormBusinessName(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15"
              />
              <datalist id="admin-ad-editor-businesses">
                {uniqueBusinessNames.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>

            <div>
              <label
                htmlFor="admin-ad-price-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Preço ou oferta
              </label>
              <input
                id="admin-ad-price-input"
                type="text"
                maxLength={80}
                value={formPrice}
                onChange={(e) => setFormPrice(e.target.value)}
                placeholder="Ex.: Sob Consulta ou R$ 89,90"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15"
              />
            </div>

            <div className="sm:col-span-2">
              <KeywordAutocompleteInput
                id="admin-ad-subcategory-select"
                label={`${PRINCIPAL_KEYWORD_LABEL} *`}
                helperText={PRINCIPAL_KEYWORD_HELPER_TEXT}
                value={formSubcategory}
                allowCustom={false}
                showCategoryBadge={false}
                required
                onChange={(kw, parentCat) => {
                  setFormSubcategory(kw);
                  setFormCategory(
                    parentCat || resolveParentCategoryForKeywordFromStore(kw, liveCategoriesCatalog)
                  );
                }}
              />
            </div>

            <div>
              <label
                htmlFor="admin-ad-city-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Cidade / UF *
              </label>
              <input
                id="admin-ad-city-input"
                type="text"
                required
                maxLength={120}
                value={formCity}
                onChange={(e) => setFormCity(e.target.value)}
                placeholder="Ex.: São Paulo - SP"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-ad-whatsapp-input"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                WhatsApp comercial
              </label>
              <input
                id="admin-ad-whatsapp-input"
                type="text"
                maxLength={32}
                value={formWhatsapp}
                onChange={(e) => setFormWhatsapp(e.target.value)}
                placeholder="Ex.: (11) 99999-9999"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:border-[#FE3A18]"
              />
            </div>

            <div>
              <label
                htmlFor="admin-ad-status-select"
                className="block text-xs font-bold text-slate-700 mb-1.5"
              >
                Status do anúncio
              </label>
              <select
                id="admin-ad-status-select"
                value={formStatus}
                onChange={(e) => setFormStatus(e.target.value as FirestoreAdStatus)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm font-semibold text-slate-900 focus:outline-none focus:border-[#FE3A18] cursor-pointer"
              >
                {AD_STATUS_OPTIONS.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex items-end pb-1">
              <label className="w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 cursor-pointer">
                <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-[#FE3A18] shrink-0" />
                  <span>Anúncio em destaque na vitrine</span>
                </span>
                <input
                  type="checkbox"
                  checked={formFeatured}
                  onChange={(e) => setFormFeatured(e.target.checked)}
                  className="w-4 h-4 accent-[#FE3A18] cursor-pointer"
                />
              </label>
            </div>
          </div>

          {/* Description */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="admin-ad-desc-textarea"
                className="text-xs font-bold text-slate-700"
              >
                Texto / descrição do anúncio *
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {formDescription.length}/2500
              </span>
            </div>
            <textarea
              id="admin-ad-desc-textarea"
              rows={4}
              maxLength={2500}
              value={formDescription}
              onChange={(e) => setFormDescription(e.target.value)}
              placeholder="Descrição comercial completa exibida na vitrine..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 leading-relaxed focus:outline-none focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/15 resize-y"
            />
          </div>

          {/* Photo & Gallery Moderation */}
          <div className="pt-4 border-t border-slate-200 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-[#FE3A18]" />
                  <span>Moderação de Foto Principal &amp; Galeria</span>
                </h4>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {RECOMMENDED_AD_PHOTO_DIMENSIONS_TEXT}
                </p>
              </div>
              <span className="text-[11px] text-slate-500 tabular-nums">
                Galeria: {formGallery.length}/6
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
                <div className="aspect-[4/3] rounded-xl border border-slate-200 bg-slate-50 overflow-hidden flex items-center justify-center">
                  {formImage.trim() ? (
                    <img
                      src={formImage.trim()}
                      alt={formTitle || 'Capa do anúncio'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-xs text-slate-400 font-medium px-3 text-center">
                      Sem foto principal
                    </span>
                  )}
                </div>
              </div>

              <div className="sm:col-span-8 space-y-2.5">
                <input
                  type="url"
                  value={formImage}
                  onChange={(e) => setFormImage(e.target.value)}
                  placeholder="URL da imagem principal (https://...)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-[#FE3A18]"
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
                    className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Enviar foto principal
                  </button>
                  {formImage && (
                    <button
                      type="button"
                      onClick={() => setFormImage('')}
                      className="px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Remover foto
                    </button>
                  )}
                </div>

                {/* Gallery controls */}
                <div className="pt-2 space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="url"
                      value={newGalleryUrl}
                      onChange={(e) => setNewGalleryUrl(e.target.value)}
                      placeholder="Adicionar URL na galeria..."
                      className="flex-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-[#FE3A18]"
                    />
                    <button
                      type="button"
                      onClick={handleAddGalleryUrl}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      URL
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
                      className="px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Images className="w-3.5 h-3.5" />
                      Upload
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
              </div>
            </div>
          </div>

          {/* Footer Actions */}
          <div className="pt-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSaving}
              className="px-4 py-2.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold cursor-pointer whitespace-nowrap shrink-0"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-sm font-bold inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-60"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Salvando...</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{editingAd ? 'Salvar Alterações' : 'Publicar Anúncio'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
