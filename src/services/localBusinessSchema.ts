/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Shared, isomorphic Schema.org JSON-LD generator for Guiaponto local businesses
 * and directory pages. Safe to run in both browser (siteSeoManager.ts) and Node
 * server SSR head injection (server.ts).
 */

export interface SchemaReviewInput {
  authorName: string;
  rating: number;
  comment: string;
  datePublishedIso?: string;
}

export interface SchemaServiceInput {
  name: string;
  description?: string;
  price?: string;
}

export interface SchemaFaqInput {
  question: string;
  answer: string;
}

export interface SchemaBusinessInput {
  id: string;
  name: string;
  category: string;
  subcategory?: string;
  unitLabel?: string;
  publicPath?: string;
  description: string;
  city: string;
  state?: string;
  neighborhood?: string;
  address?: string;
  postalCode?: string;
  lat?: number;
  lng?: number;
  phone?: string;
  whatsapp?: string;
  email?: string;
  website?: string;
  instagram?: string;
  priceLevel?: string;
  openingHours?: string;
  closingTime?: string;
  image?: string;
  gallery?: string[];
  tags?: string[];
  rating?: number;
  reviewsCount?: number;
  services?: SchemaServiceInput[];
  reviews?: SchemaReviewInput[];
  faqs?: SchemaFaqInput[];
}

const VALID_BRAZIL_UFS = new Set([
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
]);

export function extractStateUf(
  explicitState?: string,
  city?: string,
  address?: string
): string | undefined {
  const candidates = [explicitState, city, address];
  for (const raw of candidates) {
    if (!raw) continue;
    const trimmed = raw.trim().toUpperCase();
    if (trimmed.length === 2 && VALID_BRAZIL_UFS.has(trimmed)) {
      return trimmed;
    }
    const dashMatch = trimmed.match(/[-/,]\s*([A-Z]{2})\b/);
    if (dashMatch && VALID_BRAZIL_UFS.has(dashMatch[1])) {
      return dashMatch[1];
    }
    const endMatch = trimmed.match(/\b([A-Z]{2})\s*$/);
    if (endMatch && VALID_BRAZIL_UFS.has(endMatch[1])) {
      return endMatch[1];
    }
  }
  return undefined;
}

export function cleanCityName(city?: string): string {
  const raw = String(city || '').trim();
  if (!raw) return 'Brasil';
  return raw.replace(/\s*[-/,]\s*[A-Z]{2}\s*$/i, '').trim() || raw;
}

export function extractPostalCodeFromAddress(
  address?: string,
  explicitPostalCode?: string
): string | undefined {
  const raw = `${explicitPostalCode || ''} ${address || ''}`;
  const match = raw.match(/\b(\d{5})-?(\d{3})\b/);
  if (!match) return undefined;
  return `${match[1]}-${match[2]}`;
}

export function formatBrazilianTelephoneE164(raw?: string): string | undefined {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return undefined;
  if (digits.startsWith('55') && digits.length >= 12) {
    return `+${digits}`;
  }
  if (digits.length === 10 || digits.length === 11) {
    return `+55${digits}`;
  }
  return `+${digits}`;
}

export function buildWhatsAppDirectUrl(raw?: string): string | undefined {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length < 10) return undefined;
  const full = digits.startsWith('55') && digits.length >= 12 ? digits : `55${digits}`;
  return `https://wa.me/${full}`;
}

export function parseConfirmedBrlPrice(raw?: string): string | undefined {
  if (!raw) return undefined;
  const text = raw.trim();
  if (!text || /sob\s+consulta|combinar|gr[aá]tis|or[cç]amento/i.test(text)) {
    return undefined;
  }
  const match = text.match(/(\d{1,3}(?:\.\d{3})*(?:,\d{2})|\d+(?:[.,]\d{1,2})?)/);
  if (!match) return undefined;
  const normalized = match[1].includes(',')
    ? match[1].replace(/\./g, '').replace(',', '.')
    : match[1];
  const numeric = Number(normalized);
  if (!Number.isFinite(numeric) || numeric <= 0) return undefined;
  return numeric.toFixed(2);
}

/**
 * Maps Guiaponto categories and subcategories to official Schema.org LocalBusiness subtypes
 * so Google can qualify the listing for vertical-specific rich results.
 */
export function resolveSchemaOrgBusinessType(
  category?: string,
  subcategory?: string
): string | string[] {
  const subNorm = String(subcategory || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const catNorm = String(category || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
  const combined = `${subNorm} ${catNorm}`;

  // 1. Most-specific subcategory matches first
  if (/dentist|odonto|ortodont|implantodont/.test(subNorm)) return 'Dentist';
  if (/farmacia|drogaria|manipulacao/.test(subNorm)) return 'Pharmacy';
  if (/hospital|pronto.?socorro/.test(subNorm)) return 'Hospital';
  if (/padaria|panificadora|confeitaria|doceria|bolo/.test(subNorm)) return 'Bakery';
  if (/cafeteria|cafe\b/.test(subNorm)) return 'CafeOrCoffeeShop';
  if (/\bbar\b|bares|pub|choperia|adega|cervejaria/.test(subNorm)) return 'BarOrPub';
  if (/pizzaria|restaurante|churrascaria|hamburgueria|lanchonete|marmita|sushi|japones|sorveteria|acai/.test(subNorm)) {
    return 'Restaurant';
  }
  if (/barbearia|barber/.test(subNorm)) return 'BarberShop';
  if (/salao|cabeleireir|estetica|manicure|esmalteria|depilacao|spa|sobrancelha|tatuagem/.test(subNorm)) {
    return 'BeautySalon';
  }
  if (/advogad|advocacia|juridic|direito/.test(subNorm)) return 'LegalService';
  if (/contabil|contador|escritorio contabil/.test(subNorm)) return 'AccountingService';
  if (/imobiliaria|corretor de imoveis/.test(subNorm)) return 'RealEstateAgent';
  if (/oficina|mecanic|funilaria|borracharia|auto.?eletric|alinhamento|estetica automotiva/.test(subNorm)) {
    return 'AutoRepair';
  }
  if (/concessionaria|revenda|veiculos|multimarcas/.test(subNorm)) return 'AutoDealer';
  if (/academia|crossfit|pilates|musculacao|personal|natacao|artes marciais/.test(subNorm)) {
    return 'HealthClub';
  }
  if (/veterinari|clinica vet/.test(subNorm)) return 'VeterinaryCare';
  if (/pet.?shop|banho e tosa|racao/.test(subNorm)) return 'PetStore';
  if (/hotel|pousada|resort|hostel/.test(subNorm)) return 'Hotel';
  if (/eletricista/.test(subNorm)) return 'Electrician';
  if (/encanador|hidraulic/.test(subNorm)) return 'Plumber';
  if (/chaveiro/.test(subNorm)) return 'Locksmith';
  if (/supermercado|mercado|hortifruti|acougue|mercearia/.test(subNorm)) return 'GroceryStore';
  if (/escola|colegio|faculdade|curso|idiomas|autoescola|treinamento/.test(subNorm)) {
    return ['LocalBusiness', 'EducationalOrganization'];
  }
  if (/clinica|medic|fisioterap|psicolog|nutricion|laboratorio|exame/.test(subNorm)) {
    return 'MedicalClinic';
  }

  // 2. Main category fallbacks
  if (/restaurante|gastronomia|alimentacao/.test(combined)) return 'Restaurant';
  if (/saude|clinica/.test(combined)) return 'MedicalClinic';
  if (/beleza|barbearia|estetica/.test(combined)) return 'BeautySalon';
  if (/casa de repouso|geriatric|idoso/.test(combined)) return 'MedicalBusiness';
  if (/imobiliaria|arquitetura/.test(combined)) return 'RealEstateAgent';
  if (/oficina|automotivo/.test(combined)) return 'AutoRepair';
  if (/servicos profissionais|b2b/.test(combined)) return 'ProfessionalService';
  if (/lojas|comercio/.test(combined)) return 'Store';
  if (/assistencia|manutencao|construcao|industria|logistica/.test(combined)) {
    return 'HomeAndConstructionBusiness';
  }
  if (/educacao|curso|treinamento/.test(combined)) {
    return ['LocalBusiness', 'EducationalOrganization'];
  }
  if (/eventos|festas|entretenimento/.test(combined)) return 'EntertainmentBusiness';
  if (/esportes|academia|bem-estar/.test(combined)) return 'HealthClub';
  if (/pets|veterinaria/.test(combined)) return 'VeterinaryCare';
  if (/turismo|hotelaria|mobilidade/.test(combined)) return 'TravelAgency';

  return 'LocalBusiness';
}

const ALL_DAYS = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

function normalizeHourString(hourRaw: string): string {
  const cleaned = hourRaw.trim().replace('h', ':');
  const parts = cleaned.split(':');
  const hh = String(Number(parts[0] || 0)).padStart(2, '0');
  const mm = String(Number(parts[1] || 0)).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Parses common Brazilian opening hours text into Schema.org OpeningHoursSpecification[]
 * without inventing hours when input is ambiguous.
 */
export function parseBrazilianOpeningHoursSpecification(
  rawHours?: string
): Array<Record<string, unknown>> {
  const raw = String(rawHours || '').trim();
  if (!raw) return [];

  const norm = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

  if (/24\s*h|24\s*horas/.test(norm)) {
    return [
      {
        '@type': 'OpeningHoursSpecification',
        dayOfWeek: ALL_DAYS,
        opens: '00:00',
        closes: '23:59',
      },
    ];
  }

  const timeRangeMatch = norm.match(
    /(\d{1,2}(?:[:h]\d{2})?)\s*(?:as|a|-|ate)\s*(\d{1,2}(?:[:h]\d{2})?)/
  );
  if (!timeRangeMatch) return [];

  const opens = normalizeHourString(timeRangeMatch[1]);
  const closes = normalizeHourString(timeRangeMatch[2]);

  let days: string[] = WEEKDAYS;
  if (/todos os dias|seg\s*(?:a|-)\s*dom|diariamente/.test(norm)) {
    days = ALL_DAYS;
  } else if (/seg\s*(?:a|-)\s*sab/.test(norm)) {
    days = [...WEEKDAYS, 'Saturday'];
  } else if (/ter\s*(?:a|-)\s*dom/.test(norm)) {
    days = ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  } else if (/ter\s*(?:a|-)\s*sab/.test(norm)) {
    days = ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  } else if (/seg\s*(?:a|-)\s*sex/.test(norm)) {
    days = WEEKDAYS;
  }

  return [
    {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: days,
      opens,
      closes,
    },
  ];
}

function isValidHttpUrl(url?: string): url is string {
  if (!url) return false;
  const trimmed = url.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed);
}

function normalizeSocialUrl(raw?: string, platform?: 'instagram'): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\/[^\s]+$/i.test(trimmed)) return trimmed;
  if (platform === 'instagram') {
    const handle = trimmed.replace(/^@/, '').replace(/[^a-zA-Z0-9._]/g, '');
    return handle ? `https://www.instagram.com/${handle}` : undefined;
  }
  if (/^[a-z0-9.-]+\.[a-z]{2,}/i.test(trimmed)) {
    return `https://${trimmed}`;
  }
  return undefined;
}

export function buildLocalBusinessGraphJsonLd(params: {
  business: SchemaBusinessInput;
  baseUrl: string;
  canonicalUrl: string;
  defaultImage: string;
}): Record<string, unknown> {
  const { business, baseUrl, canonicalUrl, defaultImage } = params;
  const normalizedBase = baseUrl.replace(/\/+$/, '') + '/';
  const city = cleanCityName(business.city);
  const stateUf = extractStateUf(business.state, business.city, business.address);
  const postalCode = extractPostalCodeFromAddress(business.address, business.postalCode);
  const schemaType = resolveSchemaOrgBusinessType(business.category, business.subcategory);
  const telephone = formatBrazilianTelephoneE164(business.phone || business.whatsapp);
  const whatsappUrl = buildWhatsAppDirectUrl(business.whatsapp || business.phone);

  const images = [business.image, ...(business.gallery || [])]
    .filter(isValidHttpUrl)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .slice(0, 12);
  if (images.length === 0 && isValidHttpUrl(defaultImage)) {
    images.push(defaultImage);
  }

  const openingHoursSpecification = parseBrazilianOpeningHoursSpecification(
    business.openingHours || business.closingTime
  );

  const sameAs = [
    normalizeSocialUrl(business.website),
    normalizeSocialUrl(business.instagram, 'instagram'),
  ].filter((v): v is string => Boolean(v));

  const mapQuery = [business.name, business.address, business.neighborhood, city, stateUf, 'Brasil']
    .filter(Boolean)
    .join(', ');
  const hasMapUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mapQuery)}`;

  const knowsAbout = [
    business.category,
    business.subcategory,
    ...(business.tags || []),
  ]
    .map((v) => String(v || '').trim())
    .filter(Boolean)
    .filter((v, idx, arr) => arr.indexOf(v) === idx)
    .slice(0, 10);

  const offerItems = (business.services || [])
    .filter((srv) => srv && srv.name && srv.name.trim().length >= 2)
    .slice(0, 12)
    .map((srv) => {
      const numericPrice = parseConfirmedBrlPrice(srv.price);
      return {
        '@type': 'Offer',
        ...(numericPrice
          ? {
              price: numericPrice,
              priceCurrency: 'BRL',
              availability: 'https://schema.org/InStock',
            }
          : {}),
        itemOffered: {
          '@type': 'Service',
          name: srv.name.trim(),
          ...(srv.description?.trim() ? { description: srv.description.trim() } : {}),
        },
      };
    });

  // Strict Rich Results eligibility: only emit AggregateRating when reviewCount > 0
  const validRating =
    typeof business.rating === 'number' &&
    business.rating >= 1 &&
    business.rating <= 5 &&
    typeof business.reviewsCount === 'number' &&
    business.reviewsCount > 0;

  const validReviews = (business.reviews || [])
    .filter(
      (r) =>
        r &&
        r.authorName?.trim() &&
        r.comment?.trim() &&
        typeof r.rating === 'number' &&
        r.rating >= 1 &&
        r.rating <= 5
    )
    .slice(0, 8)
    .map((r) => ({
      '@type': 'Review',
      author: {
        '@type': 'Person',
        name: r.authorName.trim(),
      },
      ...(r.datePublishedIso ? { datePublished: r.datePublishedIso } : {}),
      reviewBody: r.comment.trim().slice(0, 600),
      reviewRating: {
        '@type': 'Rating',
        ratingValue: Number(r.rating).toFixed(1),
        bestRating: '5',
        worstRating: '1',
      },
    }));

  const localBusinessNode: Record<string, unknown> = {
    '@type': schemaType,
    '@id': `${canonicalUrl}#business`,
    name: business.name,
    description: business.description,
    url: canonicalUrl,
    image: images,
    ...(images[0] ? { logo: images[0] } : {}),
    ...(telephone ? { telephone } : {}),
    ...(business.email?.trim() ? { email: business.email.trim() } : {}),
    ...(business.priceLevel ? { priceRange: business.priceLevel } : {}),
    address: {
      '@type': 'PostalAddress',
      streetAddress:
        business.address?.trim() ||
        [business.neighborhood, city].filter(Boolean).join(', '),
      addressLocality: city,
      ...(stateUf ? { addressRegion: stateUf } : {}),
      ...(postalCode ? { postalCode } : {}),
      addressCountry: 'BR',
    },
    ...(typeof business.lat === 'number' &&
    typeof business.lng === 'number' &&
    Number.isFinite(business.lat) &&
    Number.isFinite(business.lng)
      ? {
          geo: {
            '@type': 'GeoCoordinates',
            latitude: business.lat,
            longitude: business.lng,
          },
        }
      : {}),
    hasMap: hasMapUrl,
    areaServed: {
      '@type': 'City',
      name: stateUf ? `${city}, ${stateUf}` : city,
    },
    ...(openingHoursSpecification.length > 0 ? { openingHoursSpecification } : {}),
    ...(telephone || whatsappUrl
      ? {
          contactPoint: [
            {
              '@type': 'ContactPoint',
              ...(telephone ? { telephone } : {}),
              contactType: 'customer service',
              areaServed: 'BR',
              availableLanguage: ['Portuguese'],
              ...(whatsappUrl ? { url: whatsappUrl } : {}),
            },
          ],
        }
      : {}),
    ...(sameAs.length > 0 ? { sameAs } : {}),
    ...(knowsAbout.length > 0 ? { knowsAbout } : {}),
    ...(offerItems.length > 0
      ? {
          hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: `Serviços e Ofertas — ${business.name}`,
            itemListElement: offerItems,
          },
        }
      : {}),
    ...(validRating
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(business.rating).toFixed(1),
            reviewCount: Math.round(business.reviewsCount as number),
            bestRating: '5',
            worstRating: '1',
          },
        }
      : {}),
    ...(validReviews.length > 0 ? { review: validReviews } : {}),
  };

  const breadcrumbItems: Array<Record<string, unknown>> = [
    {
      '@type': 'ListItem',
      position: 1,
      name: 'Guiaponto Brasil',
      item: normalizedBase,
    },
    {
      '@type': 'ListItem',
      position: 2,
      name: business.category,
      item: `${normalizedBase}?categoria=${encodeURIComponent(business.category)}`,
    },
  ];

  if (
    business.subcategory &&
    business.subcategory.trim() &&
    business.subcategory.trim().toLowerCase() !== business.category.trim().toLowerCase()
  ) {
    breadcrumbItems.push({
      '@type': 'ListItem',
      position: 3,
      name: business.subcategory.trim(),
      item: `${normalizedBase}?categoria=${encodeURIComponent(business.category)}&subcategoria=${encodeURIComponent(
        business.subcategory.trim()
      )}`,
    });
  }

  breadcrumbItems.push({
    '@type': 'ListItem',
    position: breadcrumbItems.length + 1,
    name: business.name,
    item: canonicalUrl,
  });

  const faqEntries = (business.faqs || [])
    .filter((f) => f && f.question?.trim() && f.answer?.trim())
    .slice(0, 8)
    .map((f) => ({
      '@type': 'Question',
      name: f.question.trim(),
      acceptedAnswer: {
        '@type': 'Answer',
        text: f.answer.trim(),
      },
    }));

  const graph: Array<Record<string, unknown>> = [
    localBusinessNode,
    {
      '@type': 'BreadcrumbList',
      itemListElement: breadcrumbItems,
    },
  ];

  if (faqEntries.length > 0) {
    graph.push({
      '@type': 'FAQPage',
      mainEntity: faqEntries,
    });
  }

  return {
    '@context': 'https://schema.org',
    '@graph': graph,
  };
}
