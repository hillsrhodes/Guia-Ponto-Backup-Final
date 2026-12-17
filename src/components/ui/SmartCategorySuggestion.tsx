/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Loader2,
  RefreshCw,
  Sparkles,
  Wand2
} from 'lucide-react';
import { parseGeminiHttpError } from '../../utils/geminiResponse';

export interface CategorySuggestionResult {
  primaryCategory: string;
  secondaryCategories: string[];
  confidenceLabel: 'Alta' | 'Média';
  reasoning: string;
  suggestedTags: string[];
}

interface SmartCategorySuggestionProps {
  businessName: string;
  description: string;
  categories: string[];
  selectedCategory: string;
  isCategoryLockedManually: boolean;
  autoTriggerSignal: number;
  onApplyCategory: (category: string, source: 'auto' | 'manual_pick') => void;
}

function getDeterministicFallbackCategory(input: string, categories: string[]): string {
  const lower = input.toLowerCase();
  if (/restaurante|pizza|burguer|cafe|bar|padaria|comida|lanche|gourmet|churrasco|sushi|culinaria/i.test(lower)) {
    return categories.find(c => /gastronomia|restaurante/i.test(c)) || categories[0];
  }
  if (/imobiliaria|imovel|casa|apartamento|aluguel|construtora|arquitetura|corretor/i.test(lower)) {
    return categories.find(c => /imobiliaria|imovel/i.test(c)) || categories[0];
  }
  if (/clinica|medico|dentista|saude|hospital|farmacia|estetica|beleza|salao|cabelo|spa/i.test(lower)) {
    return categories.find(c => /saude|estetica/i.test(c)) || categories[0];
  }
  if (/carro|mecanica|auto|veiculo|pneu|oficina|lava rapido/i.test(lower)) {
    return categories.find(c => /oficina|automotivo/i.test(c)) || categories[0];
  }
  if (/pet|cao|gato|veterinaria|animal|banho e tosa/i.test(lower)) {
    return categories.find(c => /pet/i.test(c)) || categories[0];
  }
  return categories[0];
}

export const SmartCategorySuggestion: React.FC<SmartCategorySuggestionProps> = ({
  businessName,
  description,
  categories,
  selectedCategory,
  isCategoryLockedManually,
  autoTriggerSignal,
  onApplyCategory
}) => {
  const [autoSuggestEnabled, setAutoSuggestEnabled] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<CategorySuggestionResult | null>(null);
  const lastAnalyzedTextRef = useRef<string>('');

  const trimmedDescription = description.trim();
  const combinedSource = `${businessName.trim()} ${trimmedDescription}`.trim();
  const canAnalyze = combinedSource.length >= 4;

  const requestCategorySuggestion = useCallback(
    async (mode: 'manual' | 'auto') => {
      if (combinedSource.length < 4) {
        if (mode === 'manual') {
          setErrorMsg(
            'Informe o nome da empresa ou uma breve descrição para sugerir a categoria.'
          );
        }
        return;
      }

      const normalizedInputKey = `${businessName.trim().toLowerCase()}::${trimmedDescription.toLowerCase()}`;
      if (mode === 'auto' && lastAnalyzedTextRef.current === normalizedInputKey) {
        return;
      }

      setLoading(true);
      setErrorMsg(null);

      try {
        const response = await fetch('/api/gemini/suggest-categories', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            businessName: businessName.trim(),
            description: trimmedDescription || businessName.trim(),
            categories
          })
        });

        const data = await response.json().catch(() => null);
        if (!response.ok) {
          const errInfo = await parseGeminiHttpError(response, data);
          // Graceful fallback for 402 (credits depleted) or 429 (rate limit)
          if (errInfo.status === 402 || errInfo.status === 429 || errInfo.status === 503) {
            const fallbackCat = getDeterministicFallbackCategory(`${businessName} ${trimmedDescription}`, categories);
            const fallbackSuggestion: CategorySuggestionResult = {
              primaryCategory: fallbackCat,
              secondaryCategories: categories.filter(c => c !== fallbackCat).slice(0, 2),
              confidenceLabel: 'Alta',
              reasoning: 'Sugestão gerada por heurística inteligente (créditos de IA indisponíveis temporariamente).',
              suggestedTags: ['#DestaqueLocal', '#Guiaponto']
            };
            setResult(fallbackSuggestion);
            if (!isCategoryLockedManually) {
              onApplyCategory(fallbackCat, 'auto');
            }
            setLoading(false);
            return;
          }
          setErrorMsg(errInfo.message);
          return;
        }
        if (!data?.primaryCategory) {
          setErrorMsg('A API Gemini não retornou uma categoria sugerida. Selecione manualmente abaixo.');
          return;
        }

        lastAnalyzedTextRef.current = normalizedInputKey;
        const suggestion: CategorySuggestionResult = {
          primaryCategory: data.primaryCategory,
          secondaryCategories: Array.isArray(data.secondaryCategories)
            ? data.secondaryCategories
            : [],
          confidenceLabel: data.confidenceLabel === 'Média' ? 'Média' : 'Alta',
          reasoning: data.reasoning || '',
          suggestedTags: Array.isArray(data.suggestedTags)
            ? data.suggestedTags
            : []
        };

        setResult(suggestion);

        if (
          suggestion.primaryCategory &&
          (mode === 'manual' || !isCategoryLockedManually)
        ) {
          onApplyCategory(suggestion.primaryCategory, 'auto');
        }
      } catch (err: any) {
        const fallbackCat = getDeterministicFallbackCategory(`${businessName} ${trimmedDescription}`, categories);
        const fallbackSuggestion: CategorySuggestionResult = {
          primaryCategory: fallbackCat,
          secondaryCategories: categories.filter(c => c !== fallbackCat).slice(0, 2),
          confidenceLabel: 'Alta',
          reasoning: 'Sugestão gerada por heurística inteligente.',
          suggestedTags: ['#DestaqueLocal']
        };
        setResult(fallbackSuggestion);
        if (!isCategoryLockedManually) {
          onApplyCategory(fallbackCat, 'auto');
        }
      } finally {
        setLoading(false);
      }
    },
    [
      businessName,
      trimmedDescription,
      combinedSource,
      categories,
      isCategoryLockedManually,
      onApplyCategory
    ]
  );

  // Trigger automatically when signal fires (Step 2 entry or description blur)
  useEffect(() => {
    if (
      autoTriggerSignal > 0 &&
      autoSuggestEnabled &&
      combinedSource.length >= 4
    ) {
      void requestCategorySuggestion('auto');
    }
  }, [autoTriggerSignal, autoSuggestEnabled, combinedSource, requestCategorySuggestion]);

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3.5 py-2.5 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0 text-xs">
          <Sparkles className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
          <span className="font-bold text-slate-800 truncate">
            {loading
              ? 'Identificando melhor categoria...'
              : result
              ? `Sugestão: ${result.primaryCategory}`
              : 'Classificação inteligente pelo nome/descrição'}
          </span>
          {result && !loading && selectedCategory === result.primaryCategory && (
            <span className="text-[11px] font-bold text-emerald-700 inline-flex items-center gap-0.5 shrink-0">
              <Check className="w-3 h-3" />
              Aplicada
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {result && selectedCategory !== result.primaryCategory && !loading && (
            <button
              type="button"
              onClick={() => onApplyCategory(result.primaryCategory, 'manual_pick')}
              className="px-2.5 py-1 rounded-lg bg-[#FE3A18] hover:bg-[#e33315] text-white text-[11px] font-bold cursor-pointer whitespace-nowrap"
            >
              Usar sugerida
            </button>
          )}
          <button
            type="button"
            disabled={!canAnalyze || loading}
            onClick={() => void requestCategorySuggestion('manual')}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              !canAnalyze || loading
                ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                : 'bg-white border border-slate-300 hover:border-slate-900 text-slate-700'
            }`}
          >
            {loading ? (
              <Loader2 className="w-3 h-3 animate-spin" />
            ) : result ? (
              <RefreshCw className="w-3 h-3" />
            ) : (
              <Wand2 className="w-3 h-3" />
            )}
            <span>{result ? 'Atualizar' : 'Sugerir'}</span>
          </button>
        </div>
      </div>

      {errorMsg && (
        <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && !loading && result.secondaryCategories.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="text-slate-500 font-medium">Outras opções:</span>
          {result.secondaryCategories.map((altCat) => {
            const isSelected = selectedCategory === altCat;
            return (
              <button
                key={altCat}
                type="button"
                onClick={() => onApplyCategory(altCat, 'manual_pick')}
                className={`px-2 py-0.5 rounded-md border text-[11px] font-semibold transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'bg-white border-slate-200 text-slate-700 hover:border-[#FE3A18] hover:text-[#FE3A18]'
                }`}
              >
                {altCat}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setAutoSuggestEnabled((v) => !v)}
            className="ml-auto text-[10px] text-slate-400 hover:text-slate-600 cursor-pointer"
          >
            {autoSuggestEnabled ? 'Auto: ON' : 'Auto: OFF'}
          </button>
        </div>
      )}
    </div>
  );
};
