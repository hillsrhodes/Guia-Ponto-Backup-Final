/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type {
  CategoryIconName,
  MainCategoryDefinition,
  SubcategoryDefinition,
  SubcategorySeedTuple,
} from './categoriesTypes.ts';
import {
  normalizeCategoryText,
  slugifyCategory,
  resolveSeoCityToken,
  resolveCategoryOrSubcategorySeo,
} from './categoriesTypes.ts';
import { SUBCATEGORIES_PART_1 } from './subcategoriesPart1.ts';
import { SUBCATEGORIES_PART_2 } from './subcategoriesPart2.ts';

export type {
  CategoryIconName,
  MainCategoryDefinition,
  SubcategoryDefinition,
  SubcategorySeedTuple,
};
export { normalizeCategoryText, slugifyCategory };

type MainCategoryMeta = Omit<MainCategoryDefinition, 'subcategories'>;

const MAIN_CATEGORY_DEFINITIONS: MainCategoryMeta[] = [
  {
    id: 'restaurantes-gastronomia',
    slug: 'restaurantes-gastronomia',
    name: 'Restaurantes & Gastronomia',
    aliases: ['Gastronomia', 'Alimentação', 'Bares & Restaurantes'],
    shortDescription:
      'Restaurantes de todas as cozinhas, churrascarias, bares, cafés, padarias, docerias, adegas e delivery local pelo WhatsApp.',
    description:
      'Guia gastronômico completo com restaurantes brasileiros e internacionais, pizzarias, hamburguerias, cafés, padarias artesanais, marmitarias, açougues e distribuidoras de bebidas com contato direto no WhatsApp.',
    badge: 'Mais Buscado',
    color: 'from-[#FE3A18] to-rose-600',
    iconName: 'Utensils',
    localCount: 412,
    regionalCount: 185,
    topNeighborhoods: ['São Paulo', 'Rio de Janeiro', 'Belo Horizonte'],
    verifiedPercentage: '98%',
    seoTitle: 'Restaurantes & Gastronomia em [cidade] | Vitrine Guiaponto',
    seoDescription:
      'Encontre restaurantes, bares, pizzarias, padarias, cafeterias e delivery em [cidade]. Peça cardápio e faça reservas direto no WhatsApp!',
    seoKeywords: [
      'restaurantes em [cidade]',
      'gastronomia [cidade]',
      'bares e lanchonetes em [cidade]',
      'delivery comida [cidade]',
      'pizzaria em [cidade]',
    ],
  },
  {
    id: 'saude-clinicas-medicas',
    slug: 'saude-clinicas-medicas',
    name: 'Saúde & Clínicas Médicas',
    aliases: ['Clínicas & Saúde', 'Saúde', 'Saúde & Estética'],
    shortDescription:
      'Clínicas médicas por especialidade, dentistas, laboratórios de exames, farmácias, fisioterapia, nutrição e psicologia.',
    description:
      'Rede completa de clínicas especializadas, consultórios odontológicos, laboratórios de análises e imagem, farmácias de manipulação, fisioterapeutas e profissionais de saúde com agendamento rápido via WhatsApp.',
    badge: 'Alta Procura',
    color: 'from-sky-500 to-indigo-600',
    iconName: 'Stethoscope',
    localCount: 380,
    regionalCount: 140,
    topNeighborhoods: ['São Paulo', 'Curitiba', 'Porto Alegre'],
    verifiedPercentage: '99%',
    seoTitle: 'Clínicas Médicas, Dentistas e Saúde em [cidade] | Guiaponto',
    seoDescription:
      'Agende consultas com clínicas médicas, dentistas, laboratórios, psicólogos e farmácias em [cidade] direto pelo WhatsApp.',
    seoKeywords: [
      'clinicas medicas em [cidade]',
      'dentista em [cidade]',
      'laboratorio de analises [cidade]',
      'farmacia em [cidade]',
      'saude em [cidade]',
    ],
  },
  {
    id: 'beleza-barbearias-estetica',
    slug: 'beleza-barbearias-estetica',
    name: 'Beleza, Barbearias & Estética',
    aliases: [
      'Salões de Beleza & Barbearias',
      'Beleza & Estética',
      'Salões & Barbearias',
    ],
    shortDescription:
      'Salões de beleza, barbearias, esmalterias, clínicas de estética facial e corporal, depilação, spa, tatuagem e visagismo.',
    description:
      'Especialistas em cuidados pessoais, corte e barbearia, design de sobrancelhas, manicure, depilação a laser, estética avançada, spas urbanos e estúdios de tatuagem na sua cidade.',
    badge: 'Estilo & Cuidado',
    color: 'from-pink-500 to-rose-600',
    iconName: 'Sparkles',
    localCount: 295,
    regionalCount: 112,
    topNeighborhoods: ['Pinheiros', 'Savassi', 'Batel'],
    verifiedPercentage: '97%',
    seoTitle: 'Salões de Beleza, Barbearias e Estética em [cidade] | Guiaponto',
    seoDescription:
      'Encontre salões de beleza, barbearias, esmalterias, depilação a laser e clínicas de estética em [cidade]. Agende horário pelo WhatsApp!',
    seoKeywords: [
      'salao de beleza em [cidade]',
      'barbearia em [cidade]',
      'clinica estetica [cidade]',
      'manicure e esmalteria [cidade]',
      'depilacao a laser [cidade]',
    ],
  },
  {
    id: 'casa-de-repouso-cuidado',
    slug: 'casa-de-repouso-cuidado',
    name: 'Casa de Repouso & Cuidado',
    aliases: ['Cuidados & Idosos', 'Residencial Sênior'],
    shortDescription:
      'Residenciais geriátricos, casas de repouso com enfermagem 24h, assessoria doméstica e acolhimento humanizado.',
    description:
      'Serviços dedicados ao bem-estar familiar e da terceira idade, reunindo casas de repouso, cuidados geriátricos integrados, suporte residencial e serviços memoriais com respeito e confiança.',
    badge: 'Especializado',
    color: 'from-rose-500 to-pink-600',
    iconName: 'HeartPulse',
    localCount: 94,
    regionalCount: 48,
    topNeighborhoods: ['São Paulo', 'Curitiba', 'Florianópolis'],
    verifiedPercentage: '100%',
    seoTitle: 'Casas de Repouso e Cuidado Sênior em [cidade] | Guiaponto',
    seoDescription:
      'Conheça casas de repouso, residenciais geriátricos e assessoria familiar em [cidade] com atendimento acolhedor no WhatsApp.',
    seoKeywords: [
      'casa de repouso em [cidade]',
      'lar de idosos [cidade]',
      'hotel geriatrico em [cidade]',
      'assessoria domestica [cidade]',
    ],
  },
  {
    id: 'imobiliarias-arquitetura',
    slug: 'imobiliarias-arquitetura',
    name: 'Imobiliárias & Arquitetura',
    aliases: ['Imobiliárias & Construção', 'Imóveis & Arquitetura'],
    shortDescription:
      'Imobiliárias, administração de condomínios e bens, arquitetos, design de interiores, construtoras e paisagismo.',
    description:
      'Soluções completas para comprar, alugar, administrar ou projetar imóveis: corretoras locais, escritórios de arquitetura, design de interiores, armários planejados, topografia e paisagismo.',
    badge: 'Alto Padrão',
    color: 'from-orange-500 to-[#FE3A18]',
    iconName: 'Home',
    localCount: 275,
    regionalCount: 110,
    topNeighborhoods: ['Itaim Bibi', 'Barra da Tijuca', 'Moinhos de Vento'],
    verifiedPercentage: '96%',
    seoTitle: 'Imobiliárias, Arquitetura e Condomínios em [cidade] | Guiaponto',
    seoDescription:
      'Encontre imobiliárias, arquitetos, design de interiores, construtoras e administradoras de condomínio em [cidade] no WhatsApp.',
    seoKeywords: [
      'imobiliaria em [cidade]',
      'arquiteto em [cidade]',
      'design de interiores [cidade]',
      'administracao de condominios [cidade]',
      'construtora em [cidade]',
    ],
  },
  {
    id: 'oficinas-automotivo',
    slug: 'oficinas-automotivo',
    name: 'Oficinas & Automotivo',
    aliases: ['Oficinas & Centros Automotivos', 'Automotivo'],
    shortDescription:
      'Oficinas mecânicas, auto elétricas, autopeças, funilaria, martelinho de ouro, pneus, lava-rápido, guincho e vistoria.',
    description:
      'Tudo para carros e motos: centros automotivos, mecânica de precisão, troca de baterias, ar-condicionado automotivo, estética automotiva, blindagem, reboque 24h e lojas de veículos.',
    badge: 'Essencial',
    color: 'from-emerald-500 to-teal-600',
    iconName: 'Car',
    localCount: 310,
    regionalCount: 125,
    topNeighborhoods: ['São Paulo', 'Belo Horizonte', 'Goiânia'],
    verifiedPercentage: '97%',
    seoTitle: 'Oficinas Mecânicas, Autopeças e Automotivo em [cidade] | Guiaponto',
    seoDescription:
      'Precisa de oficina mecânica, auto elétrica, funilaria, pneus, guincho ou estética automotiva em [cidade]? Chame no WhatsApp!',
    seoKeywords: [
      'oficina mecanica em [cidade]',
      'centro automotivo [cidade]',
      'auto eletrica em [cidade]',
      'autopecas em [cidade]',
      'guincho em [cidade]',
    ],
  },
  {
    id: 'servicos-profissionais',
    slug: 'servicos-profissionais',
    name: 'Serviços Profissionais',
    aliases: ['Serviços Profissionais & B2B', 'Serviços Corporativos & B2B'],
    shortDescription:
      'Advocacia, contabilidade, consultorias empresariais, marketing digital, TI, gráficas, coworkings, cartórios e seguros.',
    description:
      'Ecossistema B2B completo com escritórios de advocacia, contadores, consultorias financeiras e tributárias, agências de marketing, desenvolvimento web e apps, fotografia e comunicação visual.',
    badge: 'Corporativo',
    color: 'from-[#FE3A18] to-amber-600',
    iconName: 'Briefcase',
    localCount: 340,
    regionalCount: 95,
    topNeighborhoods: ['Av. Paulista', 'Faria Lima', 'Asa Sul'],
    verifiedPercentage: '98%',
    seoTitle: 'Advocacia, Contabilidade e Serviços B2B em [cidade] | Guiaponto',
    seoDescription:
      'Conecte-se com advogados, contadores, agências de marketing, consultorias e serviços corporativos em [cidade] direto no WhatsApp.',
    seoKeywords: [
      'advocacia em [cidade]',
      'contabilidade em [cidade]',
      'agencia de marketing digital [cidade]',
      'consultoria empresarial [cidade]',
      'grafica em [cidade]',
    ],
  },
  {
    id: 'lojas-comercio-local',
    slug: 'lojas-comercio-local',
    name: 'Lojas & Comércio Local',
    aliases: ['Moda, Calçados & Varejo', 'Comércio & Varejo'],
    shortDescription:
      'Moda feminina, masculina e plus size, calçados, óticas, papelarias, floriculturas, eletrônicos, móveis, joias e disk gás.',
    description:
      'O melhor do varejo local reunido por segmento: lojas de roupas, aluguel de trajes e alfaiataria, livrarias, lojas de presentes, colchões, informática, armarinhos, conveniências e serviços 24h.',
    badge: 'Comércio Forte',
    color: 'from-rose-600 to-purple-600',
    iconName: 'ShoppingBag',
    localCount: 520,
    regionalCount: 210,
    topNeighborhoods: ['Jardins', 'Pinheiros', 'Setor Bueno'],
    verifiedPercentage: '95%',
    seoTitle: 'Lojas, Moda e Comércio Local em [cidade] | Guiaponto',
    seoDescription:
      'Descubra lojas de roupas, calçados, óticas, papelarias, floriculturas, móveis e eletrônicos em [cidade]. Fale direto no WhatsApp!',
    seoKeywords: [
      'loja de roupas em [cidade]',
      'comercio local em [cidade]',
      'otica em [cidade]',
      'floricultura em [cidade]',
      'papelaria em [cidade]',
    ],
  },
  {
    id: 'assistencia-manutencao',
    slug: 'assistencia-manutencao',
    name: 'Assistência & Manutenção',
    aliases: ['Manutenção & Reparos', 'Assistência Técnica'],
    shortDescription:
      'Ar-condicionado, chaveiro, desentupidora, dedetização, conserto de celulares e eletrodomésticos, limpeza e segurança.',
    description:
      'Técnicos especializados e atendimento rápido para casa ou empresa: climatização, aquecedores solares, informática, lavagem de sofás e tapetes, montagem de móveis, alarmes e CFTV.',
    badge: 'Atendimento Rápido',
    color: 'from-amber-500 to-[#FE3A18]',
    iconName: 'Wrench',
    localCount: 245,
    regionalCount: 88,
    topNeighborhoods: ['São Paulo', 'Recife', 'Salvador'],
    verifiedPercentage: '96%',
    seoTitle: 'Assistência Técnica, Manutenção e Limpeza em [cidade] | Guiaponto',
    seoDescription:
      'Chame técnicos de ar-condicionado, conserto de celular, geladeira, chaveiro, desentupidora, dedetização e limpeza em [cidade] no WhatsApp.',
    seoKeywords: [
      'assistencia tecnica em [cidade]',
      'ar condicionado em [cidade]',
      'conserto de celulares em [cidade]',
      'desentupidora em [cidade]',
      'chaveiro em [cidade]',
    ],
  },
  {
    id: 'educacao-cursos-treinamentos',
    slug: 'educacao-cursos-treinamentos',
    name: 'Educação, Cursos & Treinamentos',
    aliases: ['Educação & Cursos', 'Escolas & Faculdades'],
    shortDescription:
      'Escolas infantis, colégios particulares, autoescolas, idiomas, cursos profissionalizantes, programação, gastronomia e faculdades.',
    description:
      'Instituições de ensino e capacitação para todas as fases: escolas de idiomas, música e artes, preparatórios pré-vestibular, cursos de barista, marketing digital, design e ensino superior.',
    badge: 'Ensino & Carreira',
    color: 'from-blue-600 to-cyan-600',
    iconName: 'GraduationCap',
    localCount: 168,
    regionalCount: 74,
    topNeighborhoods: ['São Paulo', 'Brasília', 'Curitiba'],
    verifiedPercentage: '98%',
    seoTitle: 'Escolas, Autoescolas e Cursos em [cidade] | Guiaponto',
    seoDescription:
      'Encontre escolas infantis, colégios particulares, autoescolas, cursos de inglês, programação e faculdades em [cidade] pelo WhatsApp.',
    seoKeywords: [
      'curso de ingles em [cidade]',
      'auto escola em [cidade]',
      'colegio particular em [cidade]',
      'cursos profissionalizantes [cidade]',
      'faculdade em [cidade]',
    ],
  },
  {
    id: 'eventos-festas-entretenimento',
    slug: 'eventos-festas-entretenimento',
    name: 'Eventos, Festas & Entretenimento',
    aliases: ['Festas & Eventos', 'Lazer & Cultura'],
    shortDescription:
      'Buffets, salões de festas, cerimonialistas, DJs, bandas, decoração, aluguel de brinquedos, som, cinemas, teatros e baladas.',
    description:
      'Fornecedores completos para casamentos, formaturas, festas infantis e eventos corporativos, além das melhores opções culturais e noturnas como cinemas, teatros, boliches e casas de shows.',
    badge: 'Celebrações',
    color: 'from-purple-600 to-pink-600',
    iconName: 'PartyPopper',
    localCount: 215,
    regionalCount: 92,
    topNeighborhoods: ['Rio de Janeiro', 'São Paulo', 'Florianópolis'],
    verifiedPercentage: '96%',
    seoTitle: 'Buffets, Salões de Festas e Eventos em [cidade] | Guiaponto',
    seoDescription:
      'Organize seu evento em [cidade] com buffets, salões de festas, decoração, DJs, cerimonialistas e locação de estruturas direto no WhatsApp.',
    seoKeywords: [
      'buffet em [cidade]',
      'salao de festas em [cidade]',
      'decoracao de festas [cidade]',
      'cerimonialista em [cidade]',
      'dj para eventos [cidade]',
    ],
  },
  {
    id: 'esportes-academias-bem-estar',
    slug: 'esportes-academias-bem-estar',
    name: 'Esportes, Academias & Bem-Estar',
    aliases: ['Academias & Esportes', 'Esportes & Bem-Estar'],
    shortDescription:
      'Academias, crossfit, pilates, yoga, lutas, natação, quadras society e tênis, personal trainers, acupuntura e quiropraxia.',
    description:
      'Movimento, saúde física e equilíbrio integral: academias de musculação, estúdios de pilates e yoga, artes marciais, clubes esportivos, kartódromo e terapias holísticas ou quiropraxia.',
    badge: 'Saúde Ativa',
    color: 'from-emerald-600 to-lime-600',
    iconName: 'Dumbbell',
    localCount: 190,
    regionalCount: 68,
    topNeighborhoods: ['Copacabana', 'Vila Mariana', 'Boa Viagem'],
    verifiedPercentage: '97%',
    seoTitle: 'Academias, Crossfit, Pilates e Esportes em [cidade] | Guiaponto',
    seoDescription:
      'Encontre academias, estúdios de pilates, yoga, crossfit, artes marciais, quadras e massoterapia em [cidade] direto no WhatsApp.',
    seoKeywords: [
      'academia em [cidade]',
      'pilates em [cidade]',
      'crossfit em [cidade]',
      'yoga em [cidade]',
      'futebol society em [cidade]',
    ],
  },
  {
    id: 'pets-veterinaria',
    slug: 'pets-veterinaria',
    name: 'Pets & Veterinária',
    aliases: ['Pet Shops & Veterinárias', 'Mundo Pet'],
    shortDescription:
      'Clínicas veterinárias, pet shops, banho e tosa, hotel para pets, adestramento de cães, taxi dog, canis e aquários.',
    description:
      'Cuidado completo para cães, gatos e animais de estimação: médicos veterinários 24h, vacinas, rações, estética pet com banho e tosa, hospedagem acolhedora e transporte especializado.',
    badge: 'Pet Friendly',
    color: 'from-teal-500 to-emerald-600',
    iconName: 'PawPrint',
    localCount: 155,
    regionalCount: 62,
    topNeighborhoods: ['Moema', 'Batel', 'Savassi'],
    verifiedPercentage: '99%',
    seoTitle: 'Pet Shops, Banho e Tosa e Veterinários em [cidade] | Guiaponto',
    seoDescription:
      'Cuide do seu pet em [cidade] com clínicas veterinárias, pet shops, banho e tosa, hotel pet e adestramento direto pelo WhatsApp!',
    seoKeywords: [
      'pet shop em [cidade]',
      'clinica veterinaria em [cidade]',
      'banho e tosa em [cidade]',
      'veterinario em [cidade]',
      'hotel para pets [cidade]',
    ],
  },
  {
    id: 'construcao-industria-logistica',
    slug: 'construcao-industria-logistica',
    name: 'Construção, Indústria & Logística',
    aliases: ['Construção & Reformas', 'Indústria & Logística'],
    shortDescription:
      'Materiais de construção, marcenaria, serralheria, vidraçaria, energia solar, locação de máquinas/caçambas, transportadoras e motoboy.',
    description:
      'Fornecedores pesados e técnicos para obras, indústrias e entregas: aço, drywall, esquadrias, hidráulica, reformas, empresas de mudança, armazenagem e transporte rodoviário ou aéreo.',
    badge: 'Obras & B2B',
    color: 'from-slate-700 to-slate-900',
    iconName: 'HardHat',
    localCount: 330,
    regionalCount: 145,
    topNeighborhoods: ['Grande SP', 'Curitiba', 'Goiânia'],
    verifiedPercentage: '96%',
    seoTitle: 'Construção, Reformas, Indústria e Transportadoras em [cidade] | Guiaponto',
    seoDescription:
      'Orce materiais de construção, marcenaria, vidraçaria, energia solar, andaimes, caçambas e transportadoras em [cidade] via WhatsApp.',
    seoKeywords: [
      'loja de material de construcao em [cidade]',
      'marcenaria em [cidade]',
      'vidracaria em [cidade]',
      'energia solar fotovoltaica [cidade]',
      'transportadora em [cidade]',
    ],
  },
  {
    id: 'turismo-hotelaria-mobilidade',
    slug: 'turismo-hotelaria-mobilidade',
    name: 'Turismo, Hotelaria & Mobilidade',
    aliases: ['Turismo & Hotelaria', 'Viagens & Transporte'],
    shortDescription:
      'Hotéis, pousadas, chalés, campings, agências de turismo e intercâmbio, aluguel de carros/vans, táxi e transporte executivo.',
    description:
      'Hospedagem e deslocamento com conforto para viajantes, estudantes e executivos: redes hoteleiras, refúgios rurais, locadoras de veículos, vans fretadas e transporte escolar credenciado.',
    badge: 'Viagens & Traslado',
    color: 'from-cyan-600 to-blue-700',
    iconName: 'Plane',
    localCount: 118,
    regionalCount: 84,
    topNeighborhoods: ['Rio de Janeiro', 'Florianópolis', 'Salvador'],
    verifiedPercentage: '97%',
    seoTitle: 'Hotéis, Pousadas, Turismo e Locadoras em [cidade] | Guiaponto',
    seoDescription:
      'Reserve hotéis, pousadas, chalés, agências de turismo, aluguel de carros, vans e transporte executivo em [cidade] pelo WhatsApp.',
    seoKeywords: [
      'hotel em [cidade]',
      'pousada em [cidade]',
      'agencia de turismo em [cidade]',
      'aluguel de carros em [cidade]',
      'transporte executivo [cidade]',
    ],
  },
];

const ALL_SEED_ROWS: SubcategorySeedTuple[] = [
  ...SUBCATEGORIES_PART_1,
  ...SUBCATEGORIES_PART_2,
];

const CATEGORY_NAME_BY_ID = new Map<string, string>(
  MAIN_CATEGORY_DEFINITIONS.map((cat) => [cat.id, cat.name])
);

const SUBCATEGORIES_BY_PARENT = new Map<string, SubcategoryDefinition[]>();

for (const seed of ALL_SEED_ROWS) {
  const slug = slugifyCategory(seed.name);
  const parentName =
    CATEGORY_NAME_BY_ID.get(seed.parentCategoryId) || 'Serviços Profissionais';
  const def: SubcategoryDefinition = {
    id: `${seed.parentCategoryId}__${slug}`,
    slug,
    parentCategoryId: seed.parentCategoryId,
    parentCategoryName: parentName,
    name: seed.name,
    shortDescription:
      seed.shortDescription?.trim() ||
      `Especialistas e estabelecimentos de ${seed.name} com atendimento direto pelo WhatsApp.`,
    seoTitle: seed.seoTitle,
    seoDescription: seed.seoDescription,
    seoKeywords: seed.seoKeywords,
  };
  const bucket = SUBCATEGORIES_BY_PARENT.get(seed.parentCategoryId) || [];
  bucket.push(def);
  SUBCATEGORIES_BY_PARENT.set(seed.parentCategoryId, bucket);
}

export const MAIN_CATEGORIES: MainCategoryDefinition[] =
  MAIN_CATEGORY_DEFINITIONS.map((meta) => {
    const subs = (SUBCATEGORIES_BY_PARENT.get(meta.id) || []).sort((a, b) =>
      a.name.localeCompare(b.name, 'pt-BR')
    );
    return {
      ...meta,
      subcategories: subs,
    };
  });

export const ALL_SUBCATEGORIES: SubcategoryDefinition[] = MAIN_CATEGORIES.flatMap(
  (c) => c.subcategories
);

export const ALL_FLAT_KEYWORDS: SubcategoryDefinition[] = (() => {
  const deduped = new Map<string, SubcategoryDefinition>();
  for (const sub of ALL_SUBCATEGORIES) {
    const key = normalizeCategoryText(sub.name);
    if (key && !deduped.has(key)) {
      deduped.set(key, sub);
    }
  }
  return Array.from(deduped.values()).sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' })
  );
})();

export const MAIN_CATEGORY_NAMES: string[] = MAIN_CATEGORIES.map((c) => c.name);

export function getFlatKeywordByNameOrSlug(
  query?: string | null
): SubcategoryDefinition | undefined {
  if (!query) return undefined;
  const norm = normalizeCategoryText(query);
  if (!norm || norm === 'todos' || norm === 'todas') return undefined;
  return ALL_FLAT_KEYWORDS.find(
    (kw) =>
      normalizeCategoryText(kw.name) === norm ||
      kw.slug === norm ||
      kw.id === norm
  );
}

export function resolveParentCategoryNameForKeyword(
  keyword?: string | null,
  fallbackCategory = 'Serviços Profissionais'
): string {
  const cleanKw = String(keyword || '').trim();
  if (!cleanKw) return fallbackCategory;
  const kwMatch = getFlatKeywordByNameOrSlug(cleanKw);
  if (kwMatch?.parentCategoryName) {
    return kwMatch.parentCategoryName;
  }
  const directCat = getMainCategoryByNameOrSlug(cleanKw);
  if (directCat) {
    return directCat.name;
  }
  return fallbackCategory;
}

export function searchFlatKeywords(
  rawQuery: string,
  limit = 60
): SubcategoryDefinition[] {
  const norm = normalizeCategoryText(rawQuery);
  if (!norm) {
    return ALL_FLAT_KEYWORDS.slice(0, limit);
  }
  return ALL_FLAT_KEYWORDS.filter((kw) => {
    const inName = normalizeCategoryText(kw.name).includes(norm);
    const inShort = normalizeCategoryText(kw.shortDescription).includes(norm);
    const inKeywords = kw.seoKeywords.some((k) =>
      normalizeCategoryText(resolveSeoCityToken(k, '')).includes(norm)
    );
    return inName || inShort || inKeywords;
  })
    .sort((a, b) => {
      const aNorm = normalizeCategoryText(a.name);
      const bNorm = normalizeCategoryText(b.name);
      const aScore = aNorm === norm ? 0 : aNorm.startsWith(norm) ? 1 : 2;
      const bScore = bNorm === norm ? 0 : bNorm.startsWith(norm) ? 1 : 2;
      if (aScore !== bScore) return aScore - bScore;
      return a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' });
    })
    .slice(0, limit);
}

export function getMainCategoryByNameOrSlug(
  query?: string | null
): MainCategoryDefinition | undefined {
  if (!query) return undefined;
  const norm = normalizeCategoryText(query);
  if (!norm || norm === 'todos') return undefined;

  return MAIN_CATEGORIES.find(
    (cat) =>
      normalizeCategoryText(cat.name) === norm ||
      cat.id === norm ||
      cat.slug === norm ||
      (cat.aliases || []).some((a) => normalizeCategoryText(a) === norm)
  );
}

export function getSubcategoryByNameOrSlug(
  query?: string | null,
  parentCategoryQuery?: string | null
): SubcategoryDefinition | undefined {
  if (!query) return undefined;
  const norm = normalizeCategoryText(query);
  if (!norm || norm === 'todas' || norm === 'todos') return undefined;

  const parentCat = getMainCategoryByNameOrSlug(parentCategoryQuery);
  const pool = parentCat ? parentCat.subcategories : ALL_SUBCATEGORIES;

  return (
    pool.find(
      (sub) =>
        normalizeCategoryText(sub.name) === norm ||
        sub.slug === norm ||
        sub.id === norm
    ) ||
    ALL_SUBCATEGORIES.find(
      (sub) =>
        normalizeCategoryText(sub.name) === norm ||
        sub.slug === norm ||
        sub.id === norm
    )
  );
}

export function getSubcategoriesForCategory(
  categoryNameOrId?: string | null
): SubcategoryDefinition[] {
  const cat = getMainCategoryByNameOrSlug(categoryNameOrId);
  return cat ? cat.subcategories : [];
}

/**
 * Infers which Main Category ID a legacy business record belongs to
 * (preserving seamless filtering when existing mock data uses legacy names like "Saúde & Estética").
 */
export function inferBusinessMainCategoryId(biz: {
  category: string;
  subcategory?: string;
  tags?: string[];
}): string {
  const direct = getMainCategoryByNameOrSlug(biz.category);
  const combinedSub = normalizeCategoryText(
    `${biz.subcategory || ''} ${(biz.tags || []).join(' ')}`
  );

  // Special disambiguation for legacy umbrella "Saúde & Estética"
  if (normalizeCategoryText(biz.category) === 'saude & estetica') {
    if (/veterinar|pet|banho e tosa/.test(combinedSub)) {
      return 'pets-veterinaria';
    }
    if (/salao|barbearia|cabelo|manicure|sobrancelha|visagismo|estetica facial/.test(combinedSub)) {
      return 'beleza-barbearias-estetica';
    }
    if (/crossfit|academia|pilates|yoga|boxe|muay|esport/.test(combinedSub)) {
      return 'esportes-academias-bem-estar';
    }
    return 'saude-clinicas-medicas';
  }

  if (direct) return direct.id;

  // Try matching via subcategory name against the catalog
  if (biz.subcategory) {
    const matchedSub = ALL_SUBCATEGORIES.find((s) =>
      combinedSub.includes(normalizeCategoryText(s.name))
    );
    if (matchedSub) return matchedSub.parentCategoryId;
  }

  return 'servicos-profissionais';
}

export function businessMatchesCategoryFilter(
  biz: {
    category: string;
    subcategory?: string;
    description?: string;
    tags?: string[];
  },
  selectedMainCategory: string,
  selectedSubcategory?: string
): boolean {
  const targetCat = getMainCategoryByNameOrSlug(selectedMainCategory);

  if (selectedMainCategory && selectedMainCategory !== 'Todos') {
    if (targetCat) {
      const bizCatNorm = normalizeCategoryText(biz.category);
      const inferredId = inferBusinessMainCategoryId(biz);
      const directMatch =
        bizCatNorm === normalizeCategoryText(targetCat.name) ||
        inferredId === targetCat.id;

      // Also allow exact alias match if the user clicked a legacy query param
      const aliasOnly =
        bizCatNorm !== 'saude & estetica' &&
        (targetCat.aliases || []).some(
          (a) => normalizeCategoryText(a) === bizCatNorm
        );

      if (!directMatch && !aliasOnly) {
        return false;
      }
    } else if (
      normalizeCategoryText(biz.category) !==
      normalizeCategoryText(selectedMainCategory)
    ) {
      return false;
    }
  }

  if (selectedSubcategory && selectedSubcategory !== 'Todas') {
    const subDef = getSubcategoryByNameOrSlug(selectedSubcategory, selectedMainCategory);
    const subNorm = normalizeCategoryText(subDef?.name || selectedSubcategory);
    const haystack = normalizeCategoryText(
      `${biz.subcategory || ''} ${biz.description || ''} ${(biz.tags || []).join(' ')}`
    );
    if (!haystack.includes(subNorm)) {
      // Allow partial stem matching for composite subcategory names
      const significantWords = subNorm
        .split(/\s+/)
        .filter((w) => w.length >= 4);
      const allSignificantPresent =
        significantWords.length > 0 &&
        significantWords.every((w) => haystack.includes(w));
      if (!allSignificantPresent) return false;
    }
  }

  return true;
}

export function searchCategoriesAndSubcategories(
  rawQuery: string,
  limitCategories = 5,
  limitSubcategories = 8
): {
  categories: MainCategoryDefinition[];
  subcategories: SubcategoryDefinition[];
} {
  const norm = normalizeCategoryText(rawQuery);
  if (!norm) {
    return {
      categories: MAIN_CATEGORIES.slice(0, limitCategories),
      subcategories: ALL_SUBCATEGORIES.slice(0, limitSubcategories),
    };
  }

  const matchedCategories = MAIN_CATEGORIES.filter((cat) => {
    const inName = normalizeCategoryText(cat.name).includes(norm);
    const inShort = normalizeCategoryText(cat.shortDescription).includes(norm);
    const inAliases = (cat.aliases || []).some((a) =>
      normalizeCategoryText(a).includes(norm)
    );
    const inKeywords = cat.seoKeywords.some((k) =>
      normalizeCategoryText(resolveSeoCityToken(k, '')).includes(norm)
    );
    return inName || inShort || inAliases || inKeywords;
  })
    .sort((a, b) => {
      const aStarts = normalizeCategoryText(a.name).startsWith(norm) ? 0 : 1;
      const bStarts = normalizeCategoryText(b.name).startsWith(norm) ? 0 : 1;
      return aStarts - bStarts;
    })
    .slice(0, limitCategories);

  const matchedSubcategories = ALL_SUBCATEGORIES.filter((sub) => {
    const inName = normalizeCategoryText(sub.name).includes(norm);
    const inShort = normalizeCategoryText(sub.shortDescription).includes(norm);
    const inKeywords = sub.seoKeywords.some((k) =>
      normalizeCategoryText(resolveSeoCityToken(k, '')).includes(norm)
    );
    return inName || inShort || inKeywords;
  })
    .sort((a, b) => {
      const aNorm = normalizeCategoryText(a.name);
      const bNorm = normalizeCategoryText(b.name);
      const aExact = aNorm === norm ? 0 : aNorm.startsWith(norm) ? 1 : 2;
      const bExact = bNorm === norm ? 0 : bNorm.startsWith(norm) ? 1 : 2;
      if (aExact !== bExact) return aExact - bExact;
      return a.name.localeCompare(b.name, 'pt-BR');
    })
    .slice(0, limitSubcategories);

  return {
    categories: matchedCategories,
    subcategories: matchedSubcategories,
  };
}

export { resolveSeoCityToken, resolveCategoryOrSubcategorySeo };
