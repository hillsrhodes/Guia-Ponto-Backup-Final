/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as XLSX from 'xlsx';
import type {
  MainCategoryDefinition,
  SubcategoryDefinition,
} from '../data/categoriesTypes.ts';

export interface BuildKeywordsWorkbookInput {
  keywords: SubcategoryDefinition[];
  categories?: MainCategoryDefinition[];
}

export function buildKeywordsWorkbook({
  keywords,
  categories = [],
}: BuildKeywordsWorkbookInput): XLSX.WorkBook {
  const sortedKeywords = [...keywords].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
  );

  const keywordRows = sortedKeywords.map((kw, index) => ({
    '#': index + 1,
    'Palavra-chave': kw.name,
    'Slug (URL)': kw.slug,
    'Categoria Principal': kw.parentCategoryName || '',
    'Descrição Curta': kw.shortDescription || '',
    'Título SEO': kw.seoTitle || '',
    'Descrição SEO': kw.seoDescription || '',
    'Termos SEO Relacionados': Array.isArray(kw.seoKeywords)
      ? kw.seoKeywords.join(', ')
      : '',
  }));

  const keywordsSheet = XLSX.utils.json_to_sheet(keywordRows);
  keywordsSheet['!cols'] = [
    { wch: 6 },  // #
    { wch: 36 }, // Palavra-chave
    { wch: 36 }, // Slug (URL)
    { wch: 30 }, // Categoria Principal
    { wch: 52 }, // Descrição Curta
    { wch: 46 }, // Título SEO
    { wch: 60 }, // Descrição SEO
    { wch: 48 }, // Termos SEO Relacionados
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, keywordsSheet, 'Palavras-chave');

  if (categories.length > 0) {
    const countByCat = new Map<string, number>();
    for (const kw of sortedKeywords) {
      const catKey = kw.parentCategoryName || kw.parentCategoryId || 'Outros';
      countByCat.set(catKey, (countByCat.get(catKey) || 0) + 1);
    }

    const categoryRows = categories.map((cat, index) => ({
      '#': index + 1,
      Categoria: cat.name,
      Slug: cat.slug,
      'Qtd. Palavras-chave':
        countByCat.get(cat.name) ?? (cat.subcategories?.length || 0),
      'Descrição Curta': cat.shortDescription || '',
      'Termos SEO': Array.isArray(cat.seoKeywords)
        ? cat.seoKeywords.join(', ')
        : '',
    }));

    const categoriesSheet = XLSX.utils.json_to_sheet(categoryRows);
    categoriesSheet['!cols'] = [
      { wch: 6 },  // #
      { wch: 32 }, // Categoria
      { wch: 30 }, // Slug
      { wch: 20 }, // Qtd. Palavras-chave
      { wch: 58 }, // Descrição Curta
      { wch: 48 }, // Termos SEO
    ];
    XLSX.utils.book_append_sheet(workbook, categoriesSheet, 'Categorias');
  }

  return workbook;
}

export function downloadKeywordsExcel(
  input: BuildKeywordsWorkbookInput,
  filename = `palavras-chave-guiaponto-${new Date().toISOString().slice(0, 10)}.xlsx`
): void {
  const workbook = buildKeywordsWorkbook(input);
  XLSX.writeFile(workbook, filename);
}

export function buildKeywordsExcelBuffer(
  input: BuildKeywordsWorkbookInput
): Buffer {
  const workbook = buildKeywordsWorkbook(input);
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
