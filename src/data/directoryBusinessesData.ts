/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export interface BrazilStateInfo {
  uf: string;
  name: string;
  region: 'Norte' | 'Nordeste' | 'Centro-Oeste' | 'Sudeste' | 'Sul';
}

export const BRAZIL_UFS: BrazilStateInfo[] = [
  { uf: 'AC', name: 'Acre', region: 'Norte' },
  { uf: 'AL', name: 'Alagoas', region: 'Nordeste' },
  { uf: 'AP', name: 'Amapá', region: 'Norte' },
  { uf: 'AM', name: 'Amazonas', region: 'Norte' },
  { uf: 'BA', name: 'Bahia', region: 'Nordeste' },
  { uf: 'CE', name: 'Ceará', region: 'Nordeste' },
  { uf: 'DF', name: 'Distrito Federal', region: 'Centro-Oeste' },
  { uf: 'ES', name: 'Espírito Santo', region: 'Sudeste' },
  { uf: 'GO', name: 'Goiás', region: 'Centro-Oeste' },
  { uf: 'MA', name: 'Maranhão', region: 'Nordeste' },
  { uf: 'MT', name: 'Mato Grosso', region: 'Centro-Oeste' },
  { uf: 'MS', name: 'Mato Grosso do Sul', region: 'Centro-Oeste' },
  { uf: 'MG', name: 'Minas Gerais', region: 'Sudeste' },
  { uf: 'PA', name: 'Pará', region: 'Norte' },
  { uf: 'PB', name: 'Paraíba', region: 'Nordeste' },
  { uf: 'PR', name: 'Paraná', region: 'Sul' },
  { uf: 'PE', name: 'Pernambuco', region: 'Nordeste' },
  { uf: 'PI', name: 'Piauí', region: 'Nordeste' },
  { uf: 'RJ', name: 'Rio de Janeiro', region: 'Sudeste' },
  { uf: 'RN', name: 'Rio Grande do Norte', region: 'Nordeste' },
  { uf: 'RS', name: 'Rio Grande do Sul', region: 'Sul' },
  { uf: 'RO', name: 'Rondônia', region: 'Norte' },
  { uf: 'RR', name: 'Roraima', region: 'Norte' },
  { uf: 'SC', name: 'Santa Catarina', region: 'Sul' },
  { uf: 'SP', name: 'São Paulo', region: 'Sudeste' },
  { uf: 'SE', name: 'Sergipe', region: 'Nordeste' },
  { uf: 'TO', name: 'Tocantins', region: 'Norte' }
];

export interface DirectoryBusiness {
  id: string;
  name: string;
  category: string;
  subcategory: string;
  unitLabel?: string;
  publicPath?: string;
  rating: number;
  reviewsCount: number;
  location: string;
  city: string;
  state?: string;
  neighborhood: string;
  address: string;
  distanceKm: number;
  priceLevel: '$' | '$$' | '$$$' | '$$$$';
  openNow: boolean;
  closingTime: string;
  openingHours?: string;
  postalCode?: string;
  lat?: number;
  lng?: number;
  whatsapp: string;
  phone: string;
  email?: string;
  website?: string;
  instagram?: string;
  image: string;
  gallery: string[];
  description: string;
  featured: boolean;
  verified: boolean;
  tags: string[];
  amenities: string[];
  popularServices: Array<{ name: string; price: string }>;
}

/**
 * Production launch state: zero static mock businesses.
 * All public listings are fetched live from Cloud Firestore (`businesses` collection).
 */
export const DIRECTORY_MOCK_DATA: DirectoryBusiness[] = [];

export const BUSINESS_COORDINATES_MAP: Record<string, { lat: number; lng: number }> = {};

export function isBusinessVerifiedSorocaba(biz: DirectoryBusiness): boolean {
  return Boolean(biz.verified);
}
