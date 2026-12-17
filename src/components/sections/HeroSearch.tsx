/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  MapPin,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  Mic,
  LocateFixed,
  Loader2,
  Building2,
  Tag,
  Star,
  X,
  ExternalLink,
  Compass
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useSorocabaGeolocationCenter } from '../../hooks/useSorocabaGeolocationCenter';
import {
  DirectoryBusiness,
  BRAZIL_UFS
} from '../../data/directoryBusinessesData';
import {
  GUIAPONTO_DATA_SYNC_EVENT,
  queryActiveBusinessesPaginated,
  readLocalAdsRegistry,
  readLocalBusinessesRegistry,
} from '../../services/firestoreSyncService';
import { ContributorSummaryStrip } from '../contributor/ContributorSummaryStrip';
import {
  MAIN_CATEGORIES,
  MainCategoryDefinition,
  SubcategoryDefinition,
  searchCategoriesAndSubcategories,
  businessMatchesCategoryFilter,
} from '../../data/categoriesCatalog';

interface HeroSearchProps {
  onOpenRegisterModal: (prefill?: { businessName?: string; whatsapp?: string }) => void;
  onOpenDirectory?: (searchTerm?: string, cityTerm?: string, selectedUf?: string) => void;
  onSelectCategory?: (
    categoryName: string,
    selectedUf?: string,
    subcategoryName?: string
  ) => void;
  onSelectBusiness?: (business: DirectoryBusiness) => void;
  onOpenContributorProfile?: () => void;
  activeTab: 'business' | 'consumer';
  initialUf?: string;
}

interface AutocompleteCategoryItem {
  name: string;
  shortLabel: string;
  subcategoryCount: number;
  count: number;
}

interface AutocompleteSubcategoryItem {
  subcategory: SubcategoryDefinition;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function HighlightMatchedText({ text, query }: { text: string; query: string }) {
  const cleanQuery = normalizeSearchText(query);
  if (!cleanQuery) return <>{text}</>;

  const normalizedText = text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  const matchIndex = normalizedText.indexOf(cleanQuery);
  if (matchIndex === -1) return <>{text}</>;

  const before = text.slice(0, matchIndex);
  const match = text.slice(matchIndex, matchIndex + cleanQuery.length);
  const after = text.slice(matchIndex + cleanQuery.length);

  return (
    <>
      {before}
      <mark className="bg-[#FE3A18]/15 text-[#FE3A18] font-extrabold rounded px-0.5 not-italic">
        {match}
      </mark>
      {after}
    </>
  );
}

type FlattenedSuggestion =
  | { type: 'category'; category: AutocompleteCategoryItem }
  | { type: 'subcategory'; item: AutocompleteSubcategoryItem }
  | { type: 'business'; business: DirectoryBusiness };

export function HeroSearch({
  onOpenRegisterModal,
  onOpenDirectory,
  onSelectCategory,
  onSelectBusiness,
  onOpenContributorProfile,
  activeTab,
  initialUf = 'TODOS'
}: HeroSearchProps) {
  const { activeHub, isLocating, refreshGpsWithSorocabaLock } =
    useSorocabaGeolocationCenter({
      autoDetectOnMount: true,
      defaultHubId: 'sao-paulo',
      enforceRegionLock: false
    });

  const [searchTerm, setSearchTerm] = useState('');
  const [cityTerm, setCityTerm] = useState(
    () => `${activeHub.name}, ${activeHub.city}`
  );
  const [selectedUf, setSelectedUf] = useState<string>(initialUf || 'TODOS');
  const [cepInput, setCepInput] = useState<string>('');
  const [isCepLoading, setIsCepLoading] = useState<boolean>(false);
  const [cepError, setCepError] = useState<string | null>(null);
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [isListening, setIsListening] = useState(false);
  const [geoNotice, setGeoNotice] = useState<string | null>(null);
  const [fastBusinessName, setFastBusinessName] = useState('');
  const [fastWhatsapp, setFastWhatsapp] = useState('');
  const [liveBusinesses, setLiveBusinesses] = useState<DirectoryBusiness[]>([]);

  useEffect(() => {
    let cancelled = false;

    const loadActive = () => {
      void queryActiveBusinessesPaginated({ pageSize: 24, sortBy: 'relevance' })
        .then((res) => {
          if (cancelled) return;
          const localBiz = readLocalBusinessesRegistry();
          const localAds = readLocalAdsRegistry();
          const pausedIds = new Set<string>();
          for (const b of localBiz) {
            if (b.status === 'paused' || b.status === 'suspended') {
              pausedIds.add(b.id);
            }
          }
          for (const ad of localAds) {
            if (ad.status !== 'Ativo' && ad.businessId) {
              pausedIds.add(ad.businessId);
            }
          }
          setLiveBusinesses(
            res.items.filter((item) => item.verified === true && !pausedIds.has(item.id))
          );
        })
        .catch(() => {
          if (!cancelled) setLiveBusinesses([]);
        });
    };

    loadActive();
    window.addEventListener(GUIAPONTO_DATA_SYNC_EVENT, loadActive);
    return () => {
      cancelled = true;
      window.removeEventListener(GUIAPONTO_DATA_SYNC_EVENT, loadActive);
    };
  }, []);

  const searchContainerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (initialUf) {
      setSelectedUf(initialUf);
    }
  }, [initialUf]);

  const handleCepInputChange = async (value: string) => {
    const rawDigits = value.replace(/\D/g, '').slice(0, 8);
    let formatted = rawDigits;
    if (rawDigits.length > 5) {
      formatted = `${rawDigits.slice(0, 5)}-${rawDigits.slice(5)}`;
    }
    setCepInput(formatted);
    setCepError(null);

    if (rawDigits.length === 8) {
      setIsCepLoading(true);
      try {
        const response = await fetch(`https://viacep.com.br/ws/${rawDigits}/json/`);
        if (!response.ok) throw new Error('Falha ao consultar CEP');
        const data = await response.json();
        if (data.erro) {
          setCepError('CEP não encontrado.');
        } else {
          const cityName = data.localidade || '';
          const stateUf = data.uf ? data.uf.toUpperCase() : '';
          const neighborhood = data.bairro ? `${data.bairro}, ` : '';
          setCityTerm(`${neighborhood}${cityName}`);
          if (stateUf) {
            setSelectedUf(stateUf);
          }
          setGeoNotice(
            `Localizado via CEP: ${cityName}/${stateUf}${data.bairro ? ` (${data.bairro})` : ''}`
          );
        }
      } catch {
        setCepError('Erro de conexão ao buscar CEP.');
      } finally {
        setIsCepLoading(false);
      }
    }
  };

  useEffect(() => {
    setCityTerm(`${activeHub.name}, ${activeHub.city}`);
  }, [activeHub.id, activeHub.name, activeHub.city]);

  // Close autocomplete dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setIsDropdownOpen(false);
        setHighlightedIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Enrich all 15 Main Categories with live business counts from Firestore
  const categoryCountMap = useMemo(() => {
    const map = new Map<string, number>();
    MAIN_CATEGORIES.forEach((cat: MainCategoryDefinition) => {
      const count = liveBusinesses.filter((b) =>
        businessMatchesCategoryFilter(b, cat.name)
      ).length;
      map.set(cat.id, count);
    });
    return map;
  }, [liveBusinesses]);

  // Compute filtered categories, subcategories, and businesses as the user types
  const { matchedCategories, matchedSubcategories, matchedBusinesses } = useMemo(() => {
    const normalizedQuery = normalizeSearchText(searchTerm);

    const { categories, subcategories } = searchCategoriesAndSubcategories(
      searchTerm,
      normalizedQuery ? 4 : 4,
      normalizedQuery ? 6 : 0
    );

    const mappedCats: AutocompleteCategoryItem[] = categories.map((cat) => ({
      name: cat.name,
      shortLabel: cat.shortDescription,
      subcategoryCount: cat.subcategories.length,
      count: categoryCountMap.get(cat.id) ?? 0,
    }));

    const mappedSubs: AutocompleteSubcategoryItem[] = subcategories.map((sub) => ({
      subcategory: sub,
    }));

    if (!normalizedQuery) {
      return {
        matchedCategories: mappedCats,
        matchedSubcategories: [],
        matchedBusinesses: liveBusinesses.slice(0, 5),
      };
    }

    const businesses = liveBusinesses.filter((biz) => {
      const inName = normalizeSearchText(biz.name).includes(normalizedQuery);
      const inCategory = normalizeSearchText(biz.category).includes(
        normalizedQuery
      );
      const inSubcategory = normalizeSearchText(biz.subcategory).includes(
        normalizedQuery
      );
      const inNeighborhood = normalizeSearchText(biz.neighborhood).includes(
        normalizedQuery
      );
      const inTags = biz.tags.some((t) =>
        normalizeSearchText(t).includes(normalizedQuery)
      );
      return (
        inName || inCategory || inSubcategory || inNeighborhood || inTags
      );
    })
      .sort((a, b) => {
        const aNameMatch = normalizeSearchText(a.name).includes(normalizedQuery);
        const bNameMatch = normalizeSearchText(b.name).includes(normalizedQuery);
        if (aNameMatch && !bNameMatch) return -1;
        if (!aNameMatch && bNameMatch) return 1;
        return b.rating - a.rating;
      })
      .slice(0, 5);

    return {
      matchedCategories: mappedCats,
      matchedSubcategories: mappedSubs,
      matchedBusinesses: businesses,
    };
  }, [searchTerm, categoryCountMap, liveBusinesses]);

  // Flat list for keyboard navigation (ArrowUp / ArrowDown / Enter)
  const flattenedSuggestions = useMemo<FlattenedSuggestion[]>(() => {
    const list: FlattenedSuggestion[] = [];
    matchedCategories.forEach((category) =>
      list.push({ type: 'category', category })
    );
    matchedSubcategories.forEach((item) =>
      list.push({ type: 'subcategory', item })
    );
    matchedBusinesses.forEach((business) =>
      list.push({ type: 'business', business })
    );
    return list;
  }, [matchedCategories, matchedSubcategories, matchedBusinesses]);

  const handleSelectCategoryItem = (
    categoryName: string,
    subcategoryName?: string
  ) => {
    setSearchTerm(subcategoryName || categoryName);
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);
    if (onSelectCategory) {
      onSelectCategory(categoryName, selectedUf, subcategoryName);
    } else if (onOpenDirectory) {
      onOpenDirectory(subcategoryName || categoryName, cityTerm, selectedUf);
    }
  };

  const handleSelectBusinessItem = (
    business: DirectoryBusiness,
    openLandingDirectly = false
  ) => {
    setSearchTerm(business.name);
    setIsDropdownOpen(false);
    setHighlightedIndex(-1);
    if (openLandingDirectly && onSelectBusiness) {
      onSelectBusiness(business);
      return;
    }
    if (onOpenDirectory) {
      onOpenDirectory(business.name, cityTerm, selectedUf);
    } else if (onSelectBusiness) {
      onSelectBusiness(business);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setIsDropdownOpen(true);
      return;
    }

    if (!isDropdownOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev < flattenedSuggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) =>
        prev > 0 ? prev - 1 : flattenedSuggestions.length - 1
      );
    } else if (e.key === 'Enter' && highlightedIndex >= 0) {
      const selected = flattenedSuggestions[highlightedIndex];
      if (selected) {
        e.preventDefault();
        if (selected.type === 'category') {
          handleSelectCategoryItem(selected.category.name);
        } else if (selected.type === 'subcategory') {
          handleSelectCategoryItem(
            selected.item.subcategory.parentCategoryName,
            selected.item.subcategory.name
          );
        } else {
          handleSelectBusinessItem(selected.business);
        }
      }
    } else if (e.key === 'Escape') {
      setIsDropdownOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const handleSearch = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsDropdownOpen(false);
    if ((activeTab === 'consumer' || searchTerm.trim().length > 0 || selectedUf !== 'TODOS') && onOpenDirectory) {
      onOpenDirectory(searchTerm.trim(), cityTerm, selectedUf);
      return;
    }
    if (onOpenDirectory) {
      onOpenDirectory(searchTerm.trim(), cityTerm, selectedUf);
      return;
    }
    const element = document.getElementById('destaques');
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const toggleListening = () => {
    const SpeechRecognition =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setGeoNotice('Reconhecimento de voz indisponível neste navegador.');
      return;
    }

    if (isListening) {
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognition();
    recognition.lang = 'pt-BR';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = (event: any) => {
      const speechToText = event.results[0][0].transcript;
      setSearchTerm(speechToText);
      setIsDropdownOpen(true);
      setIsListening(false);
    };

    recognition.onerror = () => {
      setIsListening(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    try {
      recognition.start();
    } catch {
      setIsListening(false);
    }
  };

  const handleGetCurrentLocation = async () => {
    const result = await refreshGpsWithSorocabaLock();
    setCityTerm(`${result.nearestHub.name}, ${result.nearestHub.city}`);
    setGeoNotice(result.statusMessage);
  };

  return (
    <section className="relative pt-12 pb-24 lg:pt-20 lg:pb-32 overflow-x-clip">
      {/* Decorative ambient gradients: div:nth-of-type(1) & div:nth-of-type(2) */}
      <div className="absolute top-0 left-1/4 w-96 h-96 bg-[#FE3A18]/5 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute top-1/3 right-1/4 w-80 h-80 bg-orange-500/5 rounded-full blur-3xl pointer-events-none" />

      {/* Main Section Content Container: div:nth-of-type(3) */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-20">
        {/* Child 1: Clean Editorial Kicker, Headline & Concise Value Proposition */}
        <div className="text-center max-w-4xl mx-auto space-y-6">
          <p className="text-xs sm:text-sm font-semibold text-slate-500 tracking-wide">
            {activeTab === 'business'
              ? 'Todo o Brasil · 26 Estados e DF · Cadastro Gratuito em 1 Minuto'
              : 'Todo o Brasil · Empresas Verificadas · Contato Direto no WhatsApp'}
          </p>

          {/* Headline */}
          <motion.h1
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4 }}
            className="text-4xl sm:text-6xl lg:text-7xl font-black tracking-tight text-slate-900 leading-[1.08] text-balance"
          >
            Seu Negócio <br className="hidden sm:inline" />
            <span className="bg-gradient-to-r from-[#FE3A18] via-rose-500 to-orange-500 bg-clip-text text-transparent">
              merece ser encontrado
            </span>
          </motion.h1>

          {/* Concise Value Proposition */}
          <motion.p
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 0.05 }}
            className="text-base sm:text-xl text-slate-600 font-normal leading-relaxed max-w-2xl mx-auto"
          >
            {activeTab === 'business'
              ? 'Publique sua empresa gratuitamente, gere seu primeiro anúncio em segundos e receba clientes de todo o Brasil direto no WhatsApp.'
              : 'Encontre restaurantes, academias, lojas, oficinas e muito mais em todo o Brasil com contato direto no WhatsApp.'}
          </motion.p>
        </div>

        {/* Child 2: Focused Amazon-style Action Bar (Fast-Start for Business / Search for Consumer) */}
        {activeTab === 'business' ? (
          <div className="mt-8 max-w-4xl mx-auto space-y-2">
            <div className="flex items-center justify-between px-1">
              <span className="text-xs font-black uppercase tracking-wider text-[#FE3A18] flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5" />
                Cadastre sua empresa em 1 minuto
              </span>
              <span className="text-xs text-slate-500 font-medium">Anúncio com IA</span>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                onOpenRegisterModal({
                  businessName: fastBusinessName.trim() || undefined,
                  whatsapp: fastWhatsapp.trim() || undefined,
                });
              }}
              className="relative z-30 bg-white border border-slate-200/90 shadow-2xl shadow-slate-900/10 rounded-2xl p-3 sm:p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center"
            >
            <div className="md:col-span-5 flex items-center gap-2.5 px-3.5 py-3 bg-slate-50 rounded-xl border border-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#FE3A18] transition-all min-w-0">
              <Building2 className="w-4 h-4 text-[#FE3A18] shrink-0" />
              <input
                type="text"
                aria-label="Nome da sua empresa"
                placeholder="Nome da sua empresa (Ex: Padaria Real)"
                value={fastBusinessName}
                onChange={(e) => setFastBusinessName(e.target.value)}
                className="w-full min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none font-medium"
              />
            </div>

            <div className="md:col-span-4 flex items-center gap-2.5 px-3.5 py-3 bg-slate-50 rounded-xl border border-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#FE3A18] transition-all min-w-0">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
              <input
                type="tel"
                aria-label="WhatsApp comercial"
                placeholder="WhatsApp (Ex: 11 99999-9999)"
                value={fastWhatsapp}
                onChange={(e) => setFastWhatsapp(e.target.value)}
                className="w-full min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none font-medium"
              />
            </div>

            <div className="md:col-span-3">
              <button
                type="submit"
                className="w-full py-3.5 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-sm shadow-lg shadow-[#FE3A18]/25 transition-all flex items-center justify-center gap-2 group cursor-pointer whitespace-nowrap"
              >
                <span>Cadastrar meu negócio</span>
                <ArrowRight className="w-4 h-4 group-hover:translate-x-1 transition-transform shrink-0" />
              </button>
            </div>
          </form>
          <div className="text-center mt-2">
            <span className="text-xs text-slate-500 font-medium">Cadastro gratuito, sem cartão de crédito.</span>
          </div>
          </div>
        ) : (
          <div className="mt-8 relative z-30 max-w-5xl mx-auto backdrop-blur-md bg-white/95 border border-white/40 shadow-2xl rounded-2xl p-3 sm:p-4 grid grid-cols-1 md:grid-cols-12 gap-3 items-center ring-1 ring-slate-900/5">
          {/* Sub-Child 1: Keyword Autocomplete Input: div:nth-of-type(1) */}
          <div
            ref={searchContainerRef}
            className="md:col-span-4 relative min-w-0"
          >
            <div className="flex items-center gap-2.5 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#FE3A18] transition-all relative">
              <Search className="w-5 h-5 text-slate-400 shrink-0" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded={isDropdownOpen}
                aria-autocomplete="list"
                aria-controls="hero-search-autocomplete-listbox"
                placeholder={
                  isListening
                    ? 'Ouvindo... Fale agora'
                    : 'Buscar · Ex.: academia, pizzaria, loja de roupas'
                }
                value={searchTerm}
                onFocus={() => setIsDropdownOpen(true)}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setIsDropdownOpen(true);
                  setHighlightedIndex(-1);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleSearch(e);
                  } else {
                    handleKeyDown(e);
                  }
                }}
                className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none pr-16"
              />

              {/* Clear Input Button */}
              {searchTerm.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setHighlightedIndex(-1);
                    inputRef.current?.focus();
                  }}
                  title="Limpar busca"
                  aria-label="Limpar busca"
                  className="absolute right-10 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 transition-all cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}

              {/* Microphone Button */}
              <button
                type="button"
                onClick={toggleListening}
                title="Busca por voz"
                aria-label="Busca por voz"
                className={`absolute right-1.5 p-2 rounded-lg transition-all cursor-pointer ${
                  isListening
                    ? 'bg-[#FE3A18] text-white animate-pulse shadow-md shadow-[#FE3A18]/40'
                    : 'text-slate-400 hover:text-[#FE3A18] hover:bg-slate-100'
                }`}
              >
                <Mic className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Real-Time Autocomplete Dropdown */}
            <AnimatePresence>
              {isDropdownOpen && (
                <motion.div
                  id="hero-search-autocomplete-listbox"
                  role="listbox"
                  initial={{ opacity: 0, y: 8, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6, scale: 0.98 }}
                  transition={{ duration: 0.16 }}
                  className="absolute left-0 right-0 max-w-[calc(100vw-2rem)] md:max-w-none md:w-[480px] lg:w-[540px] top-full mt-2 bg-white rounded-2xl border border-slate-200/90 shadow-2xl shadow-slate-900/15 overflow-hidden z-50 text-left"
                >
                  {/* Top Status Header */}
                  <div className="px-4 py-2.5 bg-slate-900 text-white flex items-center justify-between text-[11px] gap-2">
                    <div className="flex items-center gap-1.5 font-bold min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                      <span className="truncate">
                        {searchTerm.trim()
                          ? `Sugestões instantâneas para "${searchTerm.trim()}"`
                          : 'Sugestões em Destaque · Todo o Brasil'}
                      </span>
                    </div>
                    <span className="text-slate-400 font-mono hidden sm:inline shrink-0">
                      ↑↓ navegar · Enter selecionar
                    </span>
                  </div>

                  <div className="max-h-[55dvh] sm:max-h-[360px] overflow-y-auto divide-y divide-slate-100">
                    {/* SECTION 1: SUGGESTED CATEGORIES */}
                    {matchedCategories.length > 0 && (
                      <div className="p-2.5">
                        <div className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Tag className="w-3 h-3 text-[#FE3A18]" />
                            Segmentos Sugeridos
                          </span>
                          <span>{matchedCategories.length} encontradas</span>
                        </div>

                        <div className="mt-1 space-y-1">
                          {matchedCategories.map((cat, idx) => {
                            const isHighlighted = highlightedIndex === idx;
                            return (
                              <button
                                key={cat.name}
                                type="button"
                                role="option"
                                aria-selected={isHighlighted}
                                onMouseEnter={() => setHighlightedIndex(idx)}
                                onClick={() => handleSelectCategoryItem(cat.name)}
                                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                                  isHighlighted
                                    ? 'bg-orange-50/90 ring-1 ring-[#FE3A18]/30'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <div
                                    className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                      isHighlighted
                                        ? 'bg-[#FE3A18] text-white'
                                        : 'bg-[#FE3A18]/10 text-[#FE3A18]'
                                    }`}
                                  >
                                    <Compass className="w-3.5 h-3.5" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                      <HighlightMatchedText
                                        text={cat.name}
                                        query={searchTerm}
                                      />
                                    </div>
                                    <div className="text-[11px] text-slate-500 truncate">
                                      {cat.shortLabel}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                                    {cat.count}{' '}
                                    {cat.count === 1 ? 'negócio' : 'negócios'}
                                  </span>
                                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* SECTION 1.5: SUGGESTED KEYWORDS (562 CATALOG) */}
                    {matchedSubcategories.length > 0 && (
                      <div className="p-2.5">
                        <div className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-3 h-3 text-indigo-600" />
                            Palavras-chave Sugeridas
                          </span>
                          <span>{matchedSubcategories.length} correspondências</span>
                        </div>

                        <div className="mt-1 space-y-1">
                          {matchedSubcategories.map((entry, sIdx) => {
                            const flatIndex = matchedCategories.length + sIdx;
                            const isHighlighted = highlightedIndex === flatIndex;
                            const sub = entry.subcategory;
                            return (
                              <button
                                key={sub.id}
                                type="button"
                                role="option"
                                aria-selected={isHighlighted}
                                onMouseEnter={() => setHighlightedIndex(flatIndex)}
                                onClick={() =>
                                  handleSelectCategoryItem(
                                    sub.parentCategoryName,
                                    sub.name
                                  )
                                }
                                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-xl text-left transition-all cursor-pointer ${
                                  isHighlighted
                                    ? 'bg-indigo-50 ring-1 ring-indigo-300'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="text-xs sm:text-sm font-bold text-slate-900 truncate">
                                    <HighlightMatchedText
                                      text={sub.name}
                                      query={searchTerm}
                                    />
                                  </div>
                                  <div className="text-[11px] text-slate-500 truncate">
                                    em <strong>{sub.parentCategoryName}</strong> · {sub.shortDescription}
                                  </div>
                                </div>
                                <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* SECTION 2: SUGGESTED BUSINESSES */}
                    {matchedBusinesses.length > 0 && (
                      <div className="p-2.5">
                        <div className="px-2.5 py-1 text-[10px] font-black uppercase tracking-wider text-slate-400 flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <Building2 className="w-3 h-3 text-emerald-600" />
                            Empresas Cadastradas no Brasil
                          </span>
                          <span>{matchedBusinesses.length} sugestões</span>
                        </div>

                        <div className="mt-1 space-y-1">
                          {matchedBusinesses.map((biz, bIdx) => {
                            const flatIndex =
                              matchedCategories.length +
                              matchedSubcategories.length +
                              bIdx;
                            const isHighlighted =
                              highlightedIndex === flatIndex;

                            return (
                              <div
                                key={biz.id}
                                role="option"
                                aria-selected={isHighlighted}
                                onMouseEnter={() =>
                                  setHighlightedIndex(flatIndex)
                                }
                                className={`w-full flex items-center justify-between gap-2.5 px-2.5 py-2 rounded-xl transition-all ${
                                  isHighlighted
                                    ? 'bg-orange-50/90 ring-1 ring-[#FE3A18]/30'
                                    : 'hover:bg-slate-50'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleSelectBusinessItem(biz, false)}
                                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                                >
                                  {biz.image?.trim() ? (
                                    <img
                                      src={biz.image.trim()}
                                      alt={biz.name}
                                      loading="lazy"
                                      decoding="async"
                                      width={36}
                                      height={36}
                                      referrerPolicy="no-referrer"
                                      className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg bg-slate-100 border border-slate-200 text-slate-600 font-black text-xs flex items-center justify-center shrink-0">
                                      {(biz.name || 'G').charAt(0).toUpperCase()}
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <span className="text-xs font-bold text-slate-900 truncate">
                                        <HighlightMatchedText
                                          text={biz.name}
                                          query={searchTerm}
                                        />
                                      </span>
                                      {biz.verified && (
                                        <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                                      )}
                                    </div>
                                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-slate-500">
                                      <span className="font-medium text-slate-700 truncate">
                                        {biz.category}
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="truncate">
                                        {biz.neighborhood}, {biz.city} ({biz.state || 'BR'})
                                      </span>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-0.5 font-mono font-bold text-amber-600">
                                        <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                                        {biz.rating.toFixed(1)}
                                      </span>
                                    </div>
                                  </div>
                                </button>

                                {onSelectBusiness && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleSelectBusinessItem(biz, true);
                                    }}
                                    title={`Abrir página exclusiva de ${biz.name}`}
                                    className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-[#FE3A18] text-slate-700 hover:text-white text-[10px] font-bold transition-colors flex items-center gap-1 shrink-0 cursor-pointer"
                                  >
                                    <span>Vitrine</span>
                                    <ExternalLink className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* EMPTY STATE */}
                    {matchedCategories.length === 0 &&
                      matchedSubcategories.length === 0 &&
                      matchedBusinesses.length === 0 && (
                        <div className="p-6 text-center space-y-2">
                          <p className="text-xs sm:text-sm font-bold text-slate-800">
                            Nenhum negócio exato para &ldquo;
                            {searchTerm}&rdquo;
                          </p>
                          <p className="text-xs text-slate-500">
                            Pressione <strong>Enter</strong> ou clique abaixo para pesquisar na Busca de Negócios.
                          </p>
                        </div>
                      )}
                  </div>

                  {/* Bottom Quick Footer CTA */}
                  {onOpenDirectory && (
                    <div className="px-3.5 py-2.5 bg-slate-50 border-t border-slate-200/80 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsDropdownOpen(false);
                          onOpenDirectory(searchTerm.trim(), cityTerm, selectedUf);
                        }}
                        className="w-full py-2 px-3 rounded-xl bg-[#FE3A18]/10 hover:bg-[#FE3A18]/15 text-[#FE3A18] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer text-center min-w-0"
                      >
                        <Search className="w-3.5 h-3.5 shrink-0" />
                        <span className="min-w-0 break-words">
                          {searchTerm.trim()
                            ? `Ver todos os resultados para "${searchTerm.trim()}" na Busca de Negócios`
                            : 'Explorar negócios em todo o Brasil'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                      </button>
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Sub-Child 2: City & CEP (ViaCEP Integrated): div:nth-of-type(2) */}
          <div className="md:col-span-3 flex flex-col gap-1.5 relative min-w-0">
            <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#FE3A18] transition-all relative">
              <MapPin className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                placeholder="Cidade ou Bairro..."
                value={cityTerm}
                onChange={(e) => setCityTerm(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSearch(e)}
                className="w-full min-w-0 bg-transparent text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none pr-10"
              />

              {/* Map Geolocation Button */}
              <button
                type="button"
                onClick={handleGetCurrentLocation}
                title="Detectar localização GPS Brasil"
                aria-label="Detectar localização GPS"
                className="absolute right-1.5 p-2 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-all cursor-pointer"
              >
                {isLocating ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-600" />
                ) : (
                  <LocateFixed className="w-3.5 h-3.5" />
                )}
              </button>
            </div>

            {/* CEP Input with ViaCEP automatic lookup */}
            <div className="flex items-center gap-1.5 px-2.5 py-1 bg-slate-100/90 rounded-lg border border-slate-200 text-xs">
              <span className="text-[10px] font-black uppercase text-slate-500 tracking-wider">CEP:</span>
              <input
                type="text"
                maxLength={9}
                placeholder="00000-000"
                value={cepInput}
                onChange={(e) => handleCepInputChange(e.target.value)}
                className="w-24 bg-transparent font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none font-bold"
              />
              {isCepLoading && <Loader2 className="w-3 h-3 animate-spin text-[#FE3A18] shrink-0" />}
              <span className="text-[10px] text-slate-400 ml-auto hidden sm:inline">ViaCEP auto</span>
            </div>
            {cepError && (
              <span className="text-[10px] font-bold text-rose-500 pl-1">{cepError}</span>
            )}
          </div>

          {/* Sub-Child 3: Brazilian States (UF) Selector: div:nth-of-type(3) */}
          <div className="md:col-span-3 flex items-center gap-2 px-3 py-2.5 bg-slate-50 rounded-xl border border-slate-200/80 focus-within:bg-white focus-within:ring-2 focus-within:ring-[#FE3A18] transition-all relative">
            <label htmlFor="hero-uf-select" className="sr-only">
              Estado brasileiro (UF)
            </label>
            <select
              id="hero-uf-select"
              value={selectedUf}
              onChange={(e) => setSelectedUf(e.target.value)}
              className="w-full bg-transparent text-xs sm:text-sm font-bold text-slate-800 focus:outline-none cursor-pointer"
            >
              <option value="TODOS">Todos os Estados (Brasil Inteiro)</option>
              {BRAZIL_UFS.map((st) => (
                <option key={st.uf} value={st.uf}>
                  {st.uf} — {st.name} ({st.region})
                </option>
              ))}
            </select>
          </div>

          {/* Sub-Child 4: Search Button: div:nth-of-type(4) */}
          <div className="md:col-span-2">
            <button
              type="button"
              onClick={() => handleSearch()}
              className="w-full py-3.5 px-4 rounded-xl bg-gradient-to-r from-[#FE3A18] to-rose-600 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-[#FE3A18]/25 hover:shadow-[#FE3A18]/40 hover:scale-[1.02] active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 group cursor-pointer"
            >
              <span>Buscar</span>
              <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
            </button>
          </div>
        </div>
        )}

        {/* Child 3: Quiet Reassurance & Secondary Action */}
        <div className="mt-5 flex flex-col items-center gap-3">
          {geoNotice && (
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
              <LocateFixed className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{geoNotice}</span>
            </div>
          )}

          {activeTab === 'business' ? (
            <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-500">
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> Sem cartão de crédito
              </span>
              <span aria-hidden="true" className="hidden sm:inline text-slate-300">·</span>
              <span className="flex items-center gap-1.5 font-medium">
                <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> 1º anúncio pronto em menos de 1 minuto
              </span>
              {onOpenDirectory && (
                <>
                  <span aria-hidden="true" className="hidden sm:inline text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => onOpenDirectory('', cityTerm, selectedUf)}
                    className="font-semibold text-slate-700 hover:text-[#FE3A18] underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    Ver vitrine de empresas
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="space-y-4 w-full max-w-4xl mx-auto">
              <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs sm:text-sm text-slate-500">
                <span className="flex items-center gap-1.5 font-medium">
                  <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" /> Cobertura em todos os 26 estados + DF
                </span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-300">·</span>
                <span className="flex items-center gap-1.5 font-medium">
                  <ShieldCheck className="w-4 h-4 text-[#FE3A18] shrink-0" /> Contato direto via WhatsApp
                </span>
              </div>

              {onOpenContributorProfile && (
                <ContributorSummaryStrip
                  onOpenProfileModal={onOpenContributorProfile}
                  onExploreBusinesses={() => onOpenDirectory?.('', cityTerm, selectedUf)}
                />
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
