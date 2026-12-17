/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  BUSINESS_COORDINATES_MAP,
  DirectoryBusiness
} from '../data/directoryBusinessesData';
import {
  getMainCategoryByNameOrSlug,
  getSubcategoryByNameOrSlug,
  resolveCategoryOrSubcategorySeo
} from '../data/categoriesCatalog';
import {
  buildLocalBusinessGraphJsonLd,
  extractStateUf,
  resolveSchemaOrgBusinessType,
  SchemaFaqInput,
  SchemaReviewInput,
  SchemaServiceInput
} from './localBusinessSchema';
import { buildFriendlyBusinessUrl } from '../utils/businessUrl';

const DYNAMIC_VIEW_JSONLD_SCRIPT_ID = 'guiaponto-dynamic-view-jsonld';
const SSR_VIEW_JSONLD_SCRIPT_ID = 'guiaponto-ssr-jsonld';

const DEFAULT_HOME_TITLE = 'Guiaponto Brasil — Busca de Negócios e Vitrine Digital';
const DEFAULT_HOME_DESCRIPTION =
  'Encontre negócios na sua cidade ou em todo o Brasil. Cadastre sua empresa grátis, apareça nas buscas do Google e receba clientes no WhatsApp de norte a sul.';
const DEFAULT_OG_IMAGE =
  'https://www.guiaponto.com.br/images/layout/LOGO%20GUIAPONTO%20COM%20SIMBOLO.png';

function upsertMeta(
  attrName: 'name' | 'property',
  attrValue: string,
  content: string
): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLMetaElement>(
    `meta[${attrName}="${attrValue}"]`
  );
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertCanonical(href: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function setDynamicViewJsonLd(payload: Record<string, unknown> | null): void {
  if (typeof document === 'undefined') return;
  const ssrScript = document.getElementById(SSR_VIEW_JSONLD_SCRIPT_ID);
  if (ssrScript) {
    ssrScript.remove();
  }

  const existing = document.getElementById(
    DYNAMIC_VIEW_JSONLD_SCRIPT_ID
  ) as HTMLScriptElement | null;

  if (!payload) {
    if (existing) existing.remove();
    return;
  }

  let scriptEl = existing;
  if (!scriptEl) {
    scriptEl = document.createElement('script');
    scriptEl.id = DYNAMIC_VIEW_JSONLD_SCRIPT_ID;
    scriptEl.type = 'application/ld+json';
    document.head.appendChild(scriptEl);
  }
  scriptEl.textContent = JSON.stringify(payload);
}

function getBaseUrl(): string {
  if (typeof window === 'undefined') return 'https://www.guiaponto.com.br/';
  return `${window.location.origin}/`;
}

export function applyHomeHeadSeo(): void {
  if (typeof document === 'undefined') return;
  const canonicalUrl = getBaseUrl();

  document.title = DEFAULT_HOME_TITLE;
  upsertMeta('name', 'description', DEFAULT_HOME_DESCRIPTION);
  upsertMeta(
    'name',
    'robots',
    'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'
  );
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:site_name', 'Guiaponto');
  upsertMeta('property', 'og:locale', 'pt_BR');
  upsertMeta('property', 'og:title', DEFAULT_HOME_TITLE);
  upsertMeta('property', 'og:description', DEFAULT_HOME_DESCRIPTION);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', DEFAULT_OG_IMAGE);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', DEFAULT_HOME_TITLE);
  upsertMeta('name', 'twitter:description', DEFAULT_HOME_DESCRIPTION);
  upsertMeta('name', 'twitter:image', DEFAULT_OG_IMAGE);

  setDynamicViewJsonLd(null);
}

export function applyDirectoryHeadSeo(options: {
  category?: string;
  subcategory?: string;
  search?: string;
  city?: string;
  businesses?: DirectoryBusiness[];
}): void {
  if (typeof document === 'undefined') return;
  const baseUrl = getBaseUrl();
  const cityName = options.city?.trim() || 'Brasil';
  const cat =
    options.category && options.category !== 'Todos'
      ? options.category
      : undefined;
  const sub =
    options.subcategory &&
    options.subcategory !== 'Todas' &&
    options.subcategory !== 'Todos'
      ? options.subcategory
      : undefined;
  const search = options.search?.trim() || undefined;

  const mainCatDef = getMainCategoryByNameOrSlug(cat);
  const subDef = getSubcategoryByNameOrSlug(sub, mainCatDef?.name || cat);

  let title = `Busca de Negócios em ${cityName} e Todo o Brasil | Guiaponto`;
  let description = `Encontre negócios perto de você em ${cityName} ou em todo o Brasil: restaurantes, academias, lojas, oficinas e muito mais com contato direto no WhatsApp.`;
  let keywords: string[] = [
    `guia comercial ${cityName}`,
    `empresas em ${cityName}`,
    `servicos ${cityName} whatsapp`,
  ];

  if (subDef) {
    const resolved = resolveCategoryOrSubcategorySeo(subDef, cityName);
    title = `${resolved.title} | Guiaponto`;
    description = resolved.description;
    keywords = resolved.keywords;
  } else if (mainCatDef) {
    const resolved = resolveCategoryOrSubcategorySeo(mainCatDef, cityName);
    title = resolved.title;
    description = resolved.description;
    keywords = resolved.keywords;
  } else if (search) {
    title = `${search} em ${cityName} e Região | Guiaponto`;
    description = `Encontre ${search} em ${cityName} e região. Compare avaliações verificadas e chame direto no WhatsApp pelo Guiaponto.`;
    keywords = [
      `${search} em ${cityName}`,
      `${search} ${cityName} whatsapp`,
      ...keywords,
    ];
  } else if (cat) {
    title = `${cat} em ${cityName} e Região | Vitrine Guiaponto`;
    description = `Encontre as melhores empresas de ${cat} em ${cityName} e região. Veja avaliações verificadas e fale direto pelo WhatsApp.`;
  }

  const effectiveCategoryName = mainCatDef?.name || cat;
  const canonicalUrl = subDef
    ? `${baseUrl}?categoria=${encodeURIComponent(subDef.parentCategoryName)}&subcategoria=${encodeURIComponent(subDef.name)}`
    : effectiveCategoryName
    ? `${baseUrl}?categoria=${encodeURIComponent(effectiveCategoryName)}`
    : `${baseUrl}?view=vitrine`;

  document.title = title.slice(0, 75);
  upsertMeta('name', 'description', description.slice(0, 160));
  upsertMeta('name', 'keywords', keywords.slice(0, 10).join(', '));
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:title', title.slice(0, 75));
  upsertMeta('property', 'og:description', description.slice(0, 160));
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', DEFAULT_OG_IMAGE);

  upsertMeta('name', 'twitter:title', title.slice(0, 75));
  upsertMeta('name', 'twitter:description', description.slice(0, 160));

  const itemListElements = (options.businesses || [])
    .slice(0, 10)
    .map((biz, idx) => {
      const bizUrl = buildFriendlyBusinessUrl(
        {
          city: biz.city,
          category: biz.category,
          subcategory: biz.subcategory,
          name: biz.name,
        },
        baseUrl.replace(/\/+$/, '')
      );
      const bizUf = extractStateUf(biz.state, biz.city, biz.address);
      return {
        '@type': 'ListItem',
        position: idx + 1,
        url: bizUrl,
        item: {
          '@type': resolveSchemaOrgBusinessType(biz.category, biz.subcategory),
          name: biz.name,
          url: bizUrl,
          ...(biz.image && /^https?:\/\//i.test(biz.image) ? { image: biz.image } : {}),
          address: {
            '@type': 'PostalAddress',
            addressLocality: biz.city,
            ...(bizUf ? { addressRegion: bizUf } : {}),
            addressCountry: 'BR'
          },
          ...(biz.reviewsCount > 0 && biz.rating >= 1 && biz.rating <= 5
            ? {
                aggregateRating: {
                  '@type': 'AggregateRating',
                  ratingValue: biz.rating.toFixed(1),
                  reviewCount: Math.round(biz.reviewsCount),
                  bestRating: '5',
                  worstRating: '1'
                }
              }
            : {})
        }
      };
    });

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Início',
      item: baseUrl
    }
  ];

  if (effectiveCategoryName) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: effectiveCategoryName,
      item: `${baseUrl}?categoria=${encodeURIComponent(effectiveCategoryName)}`
    });
  } else {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 2,
      name: 'Vitrine de Negócios',
      item: canonicalUrl
    });
  }

  if (subDef) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: subDef.name,
      item: canonicalUrl
    });
  }

  setDynamicViewJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: 'pt-BR',
        keywords: keywords.join(', '),
        isPartOf: {
          '@type': 'WebSite',
          name: 'Guiaponto',
          url: baseUrl
        }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbItems
      },
      ...(subDef
        ? [
            {
              '@type': 'Service',
              name: `${subDef.name} em ${cityName}`,
              serviceType: subDef.name,
              category: subDef.parentCategoryName,
              description: subDef.shortDescription,
              areaServed: {
                '@type': 'City',
                name: cityName
              }
            }
          ]
        : mainCatDef
        ? [
            {
              '@type': 'DefinedTermSet',
              name: mainCatDef.name,
              description: mainCatDef.shortDescription,
              url: canonicalUrl
            }
          ]
        : []),
      ...(itemListElements.length > 0
        ? [
            {
              '@type': 'ItemList',
              name: subDef
                ? `${subDef.name} em ${cityName}`
                : effectiveCategoryName
                ? `${effectiveCategoryName} em ${cityName} e Região`
                : `Negócios Locais em ${cityName} e Região`,
              numberOfItems: itemListElements.length,
              itemListElement: itemListElements
            }
          ]
        : [])
    ]
  });
}

export interface BusinessLandingSeoExtras {
  averageRating?: number;
  reviewsCount?: number;
  reviews?: SchemaReviewInput[];
  services?: SchemaServiceInput[];
  faqs?: SchemaFaqInput[];
}

export function applyBusinessLandingHeadSeo(
  business: DirectoryBusiness,
  extras?: BusinessLandingSeoExtras
): void {
  if (typeof document === 'undefined') return;
  const baseUrl = getBaseUrl();
  const canonicalUrl = buildFriendlyBusinessUrl(
    {
      city: business.city,
      category: business.category,
      subcategory: business.subcategory,
      name: business.name,
    },
    baseUrl.replace(/\/+$/, '')
  );
  const stateUf = extractStateUf(business.state, business.city, business.address);
  const effectiveReviewsCount =
    typeof extras?.reviewsCount === 'number' ? extras.reviewsCount : business.reviewsCount;
  const effectiveRating =
    typeof extras?.averageRating === 'number' ? extras.averageRating : business.rating;

  const locationLabel = stateUf ? `${business.city} - ${stateUf}` : business.city;
  const ratingSnippet =
    effectiveReviewsCount > 0 && effectiveRating >= 1 && effectiveRating <= 5
      ? ` Nota ${effectiveRating.toFixed(1)}★ (${effectiveReviewsCount} avaliações).`
      : '';

  const title = `${business.name} — ${business.neighborhood}, ${locationLabel} | Guiaponto`;
  const description = `${business.description.slice(0, 110)} Atendimento em ${business.neighborhood}, ${locationLabel}.${ratingSnippet}`.slice(
    0,
    160
  );

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:type', 'business.business');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', business.image || DEFAULT_OG_IMAGE);

  upsertMeta('name', 'twitter:card', 'summary_large_image');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);
  upsertMeta('name', 'twitter:image', business.image || DEFAULT_OG_IMAGE);

  const coords =
    typeof business.lat === 'number' && typeof business.lng === 'number'
      ? { lat: business.lat, lng: business.lng }
      : BUSINESS_COORDINATES_MAP[business.id];

  const graphPayload = buildLocalBusinessGraphJsonLd({
    business: {
      id: business.id,
      name: business.name,
      category: business.category,
      subcategory: business.subcategory,
      description: business.description,
      city: business.city,
      state: stateUf,
      neighborhood: business.neighborhood,
      address: business.address,
      postalCode: business.postalCode,
      lat: coords?.lat,
      lng: coords?.lng,
      phone: business.phone,
      whatsapp: business.whatsapp,
      email: business.email,
      website: business.website,
      instagram: business.instagram,
      priceLevel: business.priceLevel,
      openingHours: business.openingHours,
      closingTime: business.closingTime,
      image: business.image,
      gallery: business.gallery,
      tags: business.tags,
      rating: effectiveRating,
      reviewsCount: effectiveReviewsCount,
      services: extras?.services ?? business.popularServices,
      reviews: extras?.reviews,
      faqs: extras?.faqs,
    },
    baseUrl,
    canonicalUrl,
    defaultImage: DEFAULT_OG_IMAGE,
  });

  setDynamicViewJsonLd(graphPayload);
}

export function applyBlogIndexHeadSeo(category?: string): void {
  if (typeof document === 'undefined') return;
  const baseUrl = getBaseUrl();
  const catLabel =
    category && category !== 'Todos' ? ` · ${category}` : '';
  const title = `Blog Business Insights${catLabel} | Guiaponto`;
  const description =
    'Artigos práticos sobre SEO Local, Google Meu Negócio, Marketing Digital no Brasil e conversão de clientes no WhatsApp.';
  const canonicalUrl = `${baseUrl}?blog=${encodeURIComponent(
    category || 'Todos'
  )}`;

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertCanonical(canonicalUrl);

  upsertMeta('property', 'og:type', 'website');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:image', DEFAULT_OG_IMAGE);

  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);

  setDynamicViewJsonLd({
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Blog',
        name: title,
        description,
        url: canonicalUrl,
        inLanguage: 'pt-BR',
        publisher: {
          '@type': 'Organization',
          name: 'Guiaponto',
          url: baseUrl
        }
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Início',
            item: baseUrl
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Blog Business Insights',
            item: canonicalUrl
          }
        ]
      }
    ]
  });
}
