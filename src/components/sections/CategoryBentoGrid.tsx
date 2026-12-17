/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import {
  Search,
  Tag,
  ArrowRight,
  Plus,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';
import { useCategoriesCatalog } from '../../services/categoriesStore';

interface CategoryBentoGridProps {
  onSelectCategory: (
    categoryName: string,
    radiusKm?: number,
    subcategoryName?: string
  ) => void;
  onOpenRegisterModal?: () => void;
}

function normalizeSearchText(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CategoryBentoGrid({
  onSelectCategory,
  onOpenRegisterModal,
}: CategoryBentoGridProps) {
  const { flatKeywords, totalKeywordsCount } = useCategoriesCatalog();
  const [searchQuery, setSearchQuery] = useState('');

  const filteredAndSortedKeywords = useMemo(() => {
    const rawQuery = searchQuery.trim();
    const q = normalizeSearchText(rawQuery);

    if (!q) {
      return flatKeywords;
    }

    // Score & filter items based on relevance rules
    const scored = flatKeywords
      .map((kw) => {
        const nameNorm = normalizeSearchText(kw.name);
        const descNorm = normalizeSearchText(kw.shortDescription || '');
        const catNorm = normalizeSearchText(kw.parentCategoryName || '');

        let score = 0;
        let matched = false;

        if (nameNorm.includes(q) || descNorm.includes(q) || catNorm.includes(q)) {
          matched = true;
        }

        if (!matched) {
          return { kw, score: -1 };
        }

        // 1. Exact name match (ignoring case and accents)
        if (nameNorm === q) {
          score += 1000;
        }
        // 2. Name starts with exact query
        else if (nameNorm.startsWith(q)) {
          score += 700;
        }
        // 3. Any word in the name starts with query (e.g. "Clínica Veterinária" matches "vete" via "veterinária")
        else {
          const nameWords = nameNorm.split(/\s+/);
          const wordStarts = nameWords.some((w) => w.startsWith(q));
          if (wordStarts) {
            score += 500;
          } else if (nameNorm.includes(q)) {
            score += 300;
          } else if (descNorm.includes(q)) {
            score += 150;
          } else {
            score += 50;
          }
        }

        // Minor alphabetical tie-breaker
        return { kw, score };
      })
      .filter((item) => item.score >= 0);

    // Sort descending by score, then ascending alphabetically by name
    scored.sort((a, b) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.kw.name.localeCompare(b.kw.name, 'pt-BR');
    });

    return scored.map((item) => item.kw);
  }, [flatKeywords, searchQuery]);

  // Preview limited to 20 items for home view AFTER full relevance sorting
  const previewKeywords = useMemo(() => {
    return filteredAndSortedKeywords.slice(0, 20);
  }, [filteredAndSortedKeywords]);

  return (
    <section id="categorias" className="py-24 bg-slate-50 relative overflow-hidden">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10 space-y-10">
        {/* Section Header */}
        <div className="text-center max-w-3xl mx-auto space-y-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FE3A18]/10 text-[#FE3A18] text-xs font-black uppercase tracking-wider">
            <Sparkles className="w-3.5 h-3.5" />
            Catálogo Oficial de Palavras-Chave ({totalKeywordsCount} disponíveis)
          </span>
          <h2 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900">
            Pesquise a palavra-chave do seu negócio
          </h2>
          <p className="text-base sm:text-lg text-slate-600">
            Encontre o termo exato que seus clientes buscam na sua região ou em todo o Brasil.
          </p>
        </div>

        {/* Search & Counter Card */}
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200/90 shadow-lg space-y-6">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-6 border-b border-slate-100">
            <div className="flex items-center gap-4">
              <div className="w-14 h-14 rounded-2xl bg-slate-900 text-[#FE3A18] flex items-center justify-center font-black shadow-md shrink-0">
                <Tag className="w-7 h-7" />
              </div>
              <div>
                <h3 className="text-lg font-black text-slate-900">
                  Explorar Palavras-Chave do Catálogo
                </h3>
                <p className="text-xs sm:text-sm text-slate-500">
                  Digite para buscar e clique em qualquer termo para ver os negócios ativos no diretório.
                </p>
              </div>
            </div>

            <div className="bg-slate-50 border border-slate-200 px-5 py-3 rounded-2xl text-right shrink-0">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Total no Catálogo
              </span>
              <span className="text-2xl font-black text-slate-900 font-mono">
                {totalKeywordsCount}
              </span>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filtrar palavra-chave (Ex: Educação, Clínica, Advocacia, Pães...)"
              className="w-full pl-12 pr-4 py-3.5 bg-slate-50 border border-slate-200 rounded-2xl text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
            />
          </div>

          {/* Preview Grid (Limited to 20 items after relevance sorting) */}
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs font-bold text-slate-500 px-1">
              <span>
                Mostrando <strong className="text-slate-900">{previewKeywords.length}</strong> de{' '}
                {filteredAndSortedKeywords.length} resultados encontrados
              </span>
              <span className="text-[11px] text-slate-400">
                (Amostra de 20 palavras-chave)
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {previewKeywords.map((kw) => (
                <motion.button
                  key={`${kw.parentCategoryId}-${kw.id}`}
                  type="button"
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  onClick={() =>
                    onSelectCategory(
                      kw.parentCategoryName || 'Serviços Profissionais',
                      10,
                      kw.name
                    )
                  }
                  className="p-3.5 rounded-2xl bg-slate-50 hover:bg-orange-50/60 border border-slate-200 hover:border-[#FE3A18]/50 transition-all text-left cursor-pointer group flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs sm:text-sm font-extrabold text-slate-900 group-hover:text-[#FE3A18] transition-colors leading-tight">
                      {kw.name}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-slate-300 group-hover:text-[#FE3A18] shrink-0 mt-0.5" />
                  </div>
                  {kw.shortDescription ? (
                    <p className="text-[11px] text-slate-500 line-clamp-2 leading-relaxed">
                      {kw.shortDescription}
                    </p>
                  ) : (
                    <span className="text-[10px] font-medium text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md inline-block w-fit">
                      {kw.parentCategoryName || 'Geral'}
                    </span>
                  )}
                </motion.button>
              ))}
            </div>

            {previewKeywords.length === 0 && (
              <div className="text-center py-12 text-sm text-slate-500">
                Nenhuma palavra-chave encontrada para &ldquo;{searchQuery}&rdquo;.
              </div>
            )}
          </div>
        </div>

        {/* Below section CTA: Criar Anúncio Grátis */}
        <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-3xl p-8 sm:p-12 text-white shadow-xl relative overflow-hidden flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="absolute inset-0 bg-[radial-gradient(#FE3A18_1px,transparent_1px)] [background-size:16px_16px] opacity-10 pointer-events-none" />

          <div className="space-y-3 relative z-10 max-w-xl text-center md:text-left">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 text-emerald-400 text-xs font-black uppercase tracking-wider">
              <CheckCircle2 className="w-3.5 h-3.5" />
              100% Gratuito · Ficha com URL Exclusiva
            </span>
            <h3 className="text-2xl sm:text-4xl font-black tracking-tight">
              Sua empresa no Google e no Guiaponto em minutos
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Cadastre sua unidade com sua palavra-chave principal, WhatsApp direto e receba clientes sem complicações.
            </p>
          </div>

          <div className="relative z-10 shrink-0">
            <button
              type="button"
              onClick={() => onOpenRegisterModal?.()}
              className="px-8 py-5 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-black text-sm sm:text-base shadow-xl shadow-[#FE3A18]/30 transition-all hover:scale-105 active:scale-95 inline-flex items-center gap-3 cursor-pointer"
            >
              <Plus className="w-5 h-5" />
              <span>Criar Anúncio Grátis</span>
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
