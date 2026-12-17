/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CategoryIconName =
  | 'Utensils'
  | 'Stethoscope'
  | 'Sparkles'
  | 'HeartPulse'
  | 'Home'
  | 'Car'
  | 'Briefcase'
  | 'ShoppingBag'
  | 'Wrench'
  | 'GraduationCap'
  | 'PartyPopper'
  | 'Dumbbell'
  | 'PawPrint'
  | 'HardHat'
  | 'Plane';

export interface SubcategorySeedTuple {
  parentCategoryId: string;
  name: string;
  shortDescription?: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
}

export interface SubcategoryDefinition {
  id: string;
  slug: string;
  parentCategoryId: string;
  parentCategoryName: string;
  name: string;
  shortDescription: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
}

export interface MainCategoryDefinition {
  id: string;
  slug: string;
  name: string;
  aliases?: string[];
  shortDescription: string;
  description: string;
  badge: string;
  color: string;
  iconName: CategoryIconName;
  localCount: number;
  regionalCount: number;
  topNeighborhoods: string[];
  verifiedPercentage: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  subcategories: SubcategoryDefinition[];
}

export interface ResolvedSeoMetadata {
  title: string;
  description: string;
  keywords: string[];
  cityApplied: string;
}

export function slugifyCategory(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function normalizeCategoryText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function resolveSeoCityToken(
  template: string,
  cityName = 'Todo o Brasil'
): string {
  const cleanCity = cityName.trim() || 'Todo o Brasil';
  return template.replace(/\[cidade\]/gi, cleanCity);
}

export function resolveCategoryOrSubcategorySeo(
  item: Pick<
    MainCategoryDefinition | SubcategoryDefinition,
    'seoTitle' | 'seoDescription' | 'seoKeywords'
  >,
  cityName = 'Brasil'
): ResolvedSeoMetadata {
  const cleanCity = cityName.trim() || 'Brasil';
  const title = resolveSeoCityToken(item.seoTitle, cleanCity);
  const description = resolveSeoCityToken(item.seoDescription, cleanCity);
  const keywords = item.seoKeywords.map((kw) =>
    resolveSeoCityToken(kw, cleanCity)
  );
  return {
    title,
    description,
    keywords,
    cityApplied: cleanCity,
  };
}
