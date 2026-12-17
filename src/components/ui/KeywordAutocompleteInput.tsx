/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { useCategoriesCatalog } from '../../services/categoriesStore';

export interface KeywordCatalogOption {
  id: string;
  name: string;
  normalizedName: string;
  parentCategoryName: string;
  normalizedCategory: string;
  searchBlob: string;
}

export interface KeywordAutocompleteInputProps {
  value: string;
  onChange: (keyword: string, matchedParentCategory?: string) => void;
  selectedCategory?: string;
  placeholder?: string;
  id?: string;
  label?: string;
  helperText?: string;
  isDarkMode?: boolean;
  className?: string;
  disabled?: boolean;
  emptyClearLabel?: string;
  allowCustom?: boolean;
  showCategoryBadge?: boolean;
  required?: boolean;
}

function normalizeKeywordText(raw?: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export const KeywordAutocompleteInput: React.FC<KeywordAutocompleteInputProps> = ({
  value,
  onChange,
  selectedCategory,
  placeholder = 'Digite para buscar entre 562+ palavras-chave...',
  id,
  label,
  helperText,
  isDarkMode = false,
  className = '',
  disabled = false,
  allowCustom = false,
  showCategoryBadge = false,
}) => {
  const generatedId = useId();
  const inputId = id || `keyword-autocomplete-${generatedId}`;
  const listboxId = `${inputId}-listbox`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  const { categories } = useCategoriesCatalog();

  const [isOpen, setIsOpen] = useState(false);
  const [queryText, setQueryText] = useState(value || '');
  const [hasTypedSinceOpen, setHasTypedSinceOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState<number>(-1);
  const [unconfirmedWarning, setUnconfirmedWarning] = useState(false);
  const lastEmittedValueRef = useRef<string>(value || '');

  // Sync displayed input value ONLY when controlled value changes from outside
  useEffect(() => {
    const incoming = value || '';
    if (incoming !== lastEmittedValueRef.current) {
      lastEmittedValueRef.current = incoming;
      setQueryText(incoming);
      setHasTypedSinceOpen(false);
    }
  }, [value]);

  // Flatten all ~560+ keywords across every category, deduplicate, and sort strictly A–Z
  const allKeywordsAlphabetical = useMemo<KeywordCatalogOption[]>(() => {
    const deduped = new Map<string, KeywordCatalogOption>();

    for (const cat of categories) {
      const parentName = (cat.name || '').trim();
      const normParent = normalizeKeywordText(parentName);
      for (const sub of cat.subcategories || []) {
        const subName = (sub.name || '').trim();
        if (!subName) continue;
        const normName = normalizeKeywordText(subName);
        if (!normName || deduped.has(normName)) continue;

        const seoText = Array.isArray(sub.seoKeywords) ? sub.seoKeywords.join(' ') : '';
        deduped.set(normName, {
          id: sub.id || normName,
          name: subName,
          normalizedName: normName,
          parentCategoryName: parentName || sub.parentCategoryName || '',
          normalizedCategory: normParent,
          searchBlob: normalizeKeywordText(
            `${subName} ${parentName} ${sub.shortDescription || ''} ${seoText}`
          ),
        });
      }
    }

    return Array.from(deduped.values()).sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
    );
  }, [categories]);

  const effectiveSearch = hasTypedSinceOpen ? normalizeKeywordText(queryText) : '';

  const filteredOptions = useMemo<KeywordCatalogOption[]>(() => {
    if (!effectiveSearch) {
      return allKeywordsAlphabetical;
    }

    const prefixMatches: KeywordCatalogOption[] = [];
    const containsMatches: KeywordCatalogOption[] = [];

    for (const opt of allKeywordsAlphabetical) {
      if (opt.normalizedName.startsWith(effectiveSearch)) {
        prefixMatches.push(opt);
      } else if (
        opt.normalizedName.includes(effectiveSearch) ||
        opt.searchBlob.includes(effectiveSearch)
      ) {
        containsMatches.push(opt);
      }
    }

    return [...prefixMatches, ...containsMatches];
  }, [allKeywordsAlphabetical, effectiveSearch]);

  const trimmedQuery = queryText.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const normQ = normalizeKeywordText(trimmedQuery);
    return allKeywordsAlphabetical.some((opt) => opt.normalizedName === normQ);
  }, [allKeywordsAlphabetical, trimmedQuery]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
        setHasTypedSinceOpen(false);
        setHighlightedIndex(-1);
        const trimmed = queryText.trim();
        if (!trimmed) {
          setUnconfirmedWarning(false);
          if (lastEmittedValueRef.current !== '') {
            lastEmittedValueRef.current = '';
            onChange('');
          }
          return;
        }
        const exact = allKeywordsAlphabetical.find(
          (opt) => opt.normalizedName === normalizeKeywordText(trimmed)
        );
        if (exact) {
          setQueryText(exact.name);
          setUnconfirmedWarning(false);
          if (lastEmittedValueRef.current !== exact.name) {
            lastEmittedValueRef.current = exact.name;
            onChange(exact.name, exact.parentCategoryName);
          }
        } else if (allowCustom) {
          setUnconfirmedWarning(false);
          lastEmittedValueRef.current = trimmed;
          onChange(trimmed);
        } else {
          // Strict guard: never emit partial typed filter text (e.g. "coleg") as a valid saved keyword
          setUnconfirmedWarning(true);
          if (lastEmittedValueRef.current !== '') {
            lastEmittedValueRef.current = '';
            onChange('');
          }
        }
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [isOpen, queryText, allowCustom, allKeywordsAlphabetical, onChange]);

  // Keep active keyboard row scrolled into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-option-index="${highlightedIndex}"]`
    );
    if (activeEl) {
      activeEl.scrollIntoView({ block: 'nearest' });
    }
  }, [isOpen, highlightedIndex]);

  const selectOption = (opt: KeywordCatalogOption) => {
    lastEmittedValueRef.current = opt.name;
    setQueryText(opt.name);
    setHasTypedSinceOpen(false);
    setUnconfirmedWarning(false);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onChange(opt.name, opt.parentCategoryName);
  };

  const selectCustomValue = (raw: string) => {
    if (!allowCustom) return;
    const clean = raw.trim();
    lastEmittedValueRef.current = clean;
    setQueryText(clean);
    setHasTypedSinceOpen(false);
    setUnconfirmedWarning(false);
    setIsOpen(false);
    setHighlightedIndex(-1);
    onChange(clean);
  };

  const handleClear = (e: React.MouseEvent) => {
    e.stopPropagation();
    lastEmittedValueRef.current = '';
    setQueryText('');
    setHasTypedSinceOpen(true);
    setUnconfirmedWarning(false);
    setHighlightedIndex(-1);
    onChange('');
    setIsOpen(true);
    inputRef.current?.focus();
  };

  const showCustomRow = Boolean(allowCustom && trimmedQuery && hasTypedSinceOpen && !hasExactMatch);
  const totalNavigableCount = filteredOptions.length + (showCustomRow ? 1 : 0);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(0);
        return;
      }
      if (totalNavigableCount > 0) {
        setHighlightedIndex((prev) => (prev + 1) % totalNavigableCount);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setHighlightedIndex(Math.max(0, totalNavigableCount - 1));
        return;
      }
      if (totalNavigableCount > 0) {
        setHighlightedIndex((prev) =>
          prev <= 0 ? totalNavigableCount - 1 : prev - 1
        );
      }
    } else if (e.key === 'Enter') {
      if (!isOpen) return;
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        selectOption(filteredOptions[highlightedIndex]);
      } else if (showCustomRow && highlightedIndex === filteredOptions.length) {
        selectCustomValue(trimmedQuery);
      } else if (filteredOptions.length > 0 && hasTypedSinceOpen) {
        const exact = filteredOptions.find(
          (opt) => opt.normalizedName === normalizeKeywordText(trimmedQuery)
        );
        if (exact) {
          selectOption(exact);
        } else if (allowCustom && trimmedQuery) {
          selectCustomValue(trimmedQuery);
        } else if (filteredOptions.length === 1) {
          selectOption(filteredOptions[0]);
        } else {
          setUnconfirmedWarning(true);
        }
      } else {
        setIsOpen(false);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setHasTypedSinceOpen(false);
      setHighlightedIndex(-1);
    }
  };

  const normalizedSelectedValue = normalizeKeywordText(value);
  const normalizedSelectedCat = normalizeKeywordText(selectedCategory);

  const inputTheme = isDarkMode
    ? 'bg-slate-950 border-slate-800 text-white placeholder:text-slate-400 focus:border-[#FE3A18]'
    : 'bg-white border-slate-300 text-slate-900 placeholder:text-slate-400 focus:border-[#FE3A18] focus:ring-2 focus:ring-[#FE3A18]/20';

  const dropdownTheme = isDarkMode
    ? 'bg-slate-900 border-slate-700 text-slate-100 shadow-2xl'
    : 'bg-white border-slate-200 text-slate-900 shadow-xl';

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      {label && (
        <label
          htmlFor={inputId}
          className={`block text-xs font-bold mb-1.5 ${
            isDarkMode ? 'text-slate-300' : 'text-slate-700'
          }`}
        >
          {label}
        </label>
      )}

      <div className="relative">
        <Search
          className={`w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none ${
            isDarkMode ? 'text-slate-500' : 'text-slate-400'
          }`}
        />
        <input
          ref={inputRef}
          id={inputId}
          type="text"
          role="combobox"
          aria-expanded={isOpen}
          aria-controls={listboxId}
          aria-autocomplete="list"
          autoComplete="off"
          disabled={disabled}
          value={queryText}
          placeholder={placeholder}
          onFocus={() => {
            if (disabled) return;
            setIsOpen(true);
            setHasTypedSinceOpen(false);
            setHighlightedIndex(-1);
          }}
          onClick={() => {
            if (disabled) return;
            setIsOpen(true);
          }}
          onChange={(e) => {
            const nextVal = e.target.value;
            setQueryText(nextVal);
            setHasTypedSinceOpen(true);
            setIsOpen(true);
            setHighlightedIndex(0);
            const exact = allKeywordsAlphabetical.find(
              (opt) => opt.normalizedName === normalizeKeywordText(nextVal)
            );
            if (exact) {
              setUnconfirmedWarning(false);
              lastEmittedValueRef.current = exact.name;
              onChange(exact.name, exact.parentCategoryName);
            } else if (!nextVal.trim()) {
              setUnconfirmedWarning(false);
              lastEmittedValueRef.current = '';
              onChange('');
            } else if (allowCustom) {
              setUnconfirmedWarning(false);
              lastEmittedValueRef.current = nextVal;
              onChange(nextVal);
            } else {
              // Keep invalidating partial unconfirmed text until user picks from the dropdown
              if (lastEmittedValueRef.current !== '') {
                lastEmittedValueRef.current = '';
                onChange('');
              }
            }
          }}
          onKeyDown={handleKeyDown}
          className={`w-full pl-9 pr-14 py-2.5 rounded-xl border text-sm font-medium outline-none transition-colors disabled:opacity-60 ${inputTheme}`}
        />

        <div className="absolute right-2.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
          {queryText.trim().length > 0 && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Limpar palavra-chave"
              className={`p-1 rounded-lg transition-colors cursor-pointer ${
                isDarkMode
                  ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                  : 'text-slate-400 hover:text-slate-700 hover:bg-slate-100'
              }`}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (isOpen) {
                setIsOpen(false);
                setHasTypedSinceOpen(false);
              } else {
                setIsOpen(true);
                setHasTypedSinceOpen(false);
                inputRef.current?.focus();
              }
            }}
            aria-label="Abrir lista de palavras-chave"
            className={`p-1 rounded-lg transition-colors cursor-pointer ${
              isDarkMode
                ? 'text-slate-400 hover:text-white'
                : 'text-slate-400 hover:text-slate-700'
            }`}
          >
            <ChevronDown
              className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`}
            />
          </button>
        </div>
      </div>

      {helperText && (
        <p
          className={`text-[11px] mt-1 leading-snug ${
            isDarkMode ? 'text-slate-400' : 'text-slate-500'
          }`}
        >
          {helperText}
        </p>
      )}

      {!allowCustom && unconfirmedWarning && trimmedQuery.length > 0 && !hasExactMatch && (
        <p className="text-[11px] mt-1 font-bold text-amber-500 leading-snug">
          Selecione uma palavra-chave válida da lista para confirmar (digitações parciais não são aceitas).
        </p>
      )}

      {isOpen && (
        <div
          id={listboxId}
          role="listbox"
          className={`absolute left-0 min-w-full sm:min-w-[380px] max-w-[92vw] z-[130] mt-1.5 rounded-xl border overflow-hidden ${dropdownTheme}`}
        >
          <div
            className={`px-3 py-1.5 border-b text-[11px] font-semibold flex items-center justify-between gap-2 ${
              isDarkMode
                ? 'bg-slate-950/70 border-slate-800 text-slate-400'
                : 'bg-slate-50 border-slate-100 text-slate-500'
            }`}
          >
            <span>
              {effectiveSearch
                ? `${filteredOptions.length} resultado${
                    filteredOptions.length === 1 ? '' : 's'
                  } para "${queryText.trim()}"`
                : `Todas as palavras-chave em ordem alfabética (${allKeywordsAlphabetical.length})`}
            </span>
            <span className="text-[10px] opacity-80">A–Z</span>
          </div>

          <div
            ref={listRef}
            className="max-h-64 overflow-y-auto overscroll-contain divide-y divide-slate-100/70 dark:divide-slate-800/70"
          >
            {filteredOptions.length === 0 && !showCustomRow ? (
              <div
                className={`px-4 py-4 text-xs text-center ${
                  isDarkMode ? 'text-slate-400' : 'text-slate-500'
                }`}
              >
                Nenhuma palavra-chave encontrada no catálogo.
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = normalizedSelectedValue === opt.normalizedName;
                const isHighlighted = highlightedIndex === idx;
                const matchesSelectedCategory =
                  normalizedSelectedCat && opt.normalizedCategory === normalizedSelectedCat;

                return (
                  <button
                    key={`${opt.id}-${opt.normalizedName}`}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    data-option-index={idx}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      selectOption(opt);
                    }}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                      isHighlighted
                        ? isDarkMode
                          ? 'bg-slate-800 text-white'
                          : 'bg-rose-50 text-slate-900'
                        : isSelected
                        ? isDarkMode
                          ? 'bg-slate-800/60 text-white'
                          : 'bg-slate-50 text-slate-900'
                        : isDarkMode
                        ? 'text-slate-200 hover:bg-slate-800/80'
                        : 'text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                      )}
                      <span className="text-xs sm:text-sm font-semibold truncate">
                        {opt.name}
                      </span>
                    </div>
                    {showCategoryBadge && (
                      <span
                        className={`text-[11px] leading-tight text-right shrink-0 whitespace-nowrap ${
                          matchesSelectedCategory
                            ? 'text-[#FE3A18] font-semibold'
                            : isDarkMode
                            ? 'text-slate-400'
                            : 'text-slate-500'
                        }`}
                      >
                        {opt.parentCategoryName}
                      </span>
                    )}
                  </button>
                );
              })
            )}

            {showCustomRow && (
              <button
                type="button"
                role="option"
                aria-selected={false}
                data-option-index={filteredOptions.length}
                onMouseDown={(e) => {
                  e.preventDefault();
                  selectCustomValue(trimmedQuery);
                }}
                onMouseEnter={() => setHighlightedIndex(filteredOptions.length)}
                className={`w-full px-3.5 py-2.5 text-left text-xs font-bold flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  highlightedIndex === filteredOptions.length
                    ? isDarkMode
                      ? 'bg-slate-800 text-[#FE3A18]'
                      : 'bg-rose-50 text-[#FE3A18]'
                    : 'text-[#FE3A18] hover:bg-rose-50/70'
                }`}
              >
                <span className="truncate">
                  Usar palavra-chave personalizada: &ldquo;{trimmedQuery}&rdquo;
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
