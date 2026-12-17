/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  collection,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  auth,
  db,
  OperationType,
  handleFirestoreError,
} from '../firebase';
import { isAdminEmail } from '../contexts/FirebaseContext';
import {
  isFirestoreQuotaCooldownActive,
  isFirestoreQuotaError,
  markFirestoreQuotaExceeded,
} from './firestoreSyncService';

const GMB_READ_TTL_MS = 3 * 60 * 1000;
let gmbAdminLastFetchedAt = 0;
let gmbUserLastFetchedAt = new Map<string, number>();

export type GmbServiceStatus =
  | 'requested'
  | 'in_progress'
  | 'awaiting_verification'
  | 'published'
  | 'cancelled';

export type GmbServiceTier =
  | 'kit_gratuito'
  | 'criacao_assistida'
  | 'gestao_seo_pro';

export interface GmbChecklistStepDef {
  id: string;
  title: string;
  description: string;
  tip: string;
  required: boolean;
}

export interface GmbServiceTierOption {
  id: GmbServiceTier;
  name: string;
  shortLabel: string;
  priceLabel: string;
  billingNote: string;
  turnaround: string;
  summary: string;
  features: string[];
  recommended?: boolean;
}

export interface GmbPrebuiltSeoKit {
  officialName: string;
  primaryCategory: string;
  secondaryCategories: string[];
  seoTitle: string;
  googleDescription: string;
  seoKeywords: string[];
  whatsappCta: string;
  openingHours: string;
  cityRegion: string;
  address: string;
}

export interface GmbServiceRequestRecord {
  id: string;
  ownerId: string;
  businessName: string;
  ownerName: string;
  contactEmail: string;
  whatsapp: string;
  googleEmail: string;
  cityRegion: string;
  address: string;
  category: string;
  openingHours: string;
  serviceMode: GmbServiceTier;
  hasExistingProfile: 'no' | 'yes';
  existingProfileUrl?: string;
  googleMapsUrl?: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  checklistDone: string[];
  notes?: string;
  adminNotes?: string;
  status: GmbServiceStatus;
  createdAtIso: string;
  updatedAtIso: string;
  source?: 'firestore' | 'local';
}

export const GMB_STORAGE_KEY = 'guiaponto_gmb_service_requests';
export const GMB_CHECKLIST_STORAGE_KEY = 'guiaponto_gmb_checklist_progress';
export const GMB_UPDATED_EVENT = 'guiaponto:gmb-requests-updated';

export const GMB_CHECKLIST_STEPS: GmbChecklistStepDef[] = [
  {
    id: 'name_standard',
    title: '1. Nome Oficial sem Palavras-Chave Artificiais',
    description:
      'Use exatamente o nome da fachada ou razão social conhecida pelos clientes na sua cidade (evite colocar bairro ou telefone no nome para não sofrer suspensão no Google).',
    tip: 'Ex: "Clínica Vida Plena" em vez de "Clínica Vida Plena Melhor Dentista 24h".',
    required: true,
  },
  {
    id: 'category_match',
    title: '2. Categoria Principal Exata + 2 Secundárias',
    description:
      'Defina a categoria que melhor representa o serviço principal da empresa e complemente com até 2 categorias secundárias do nosso Kit SEO.',
    tip: 'A categoria principal é o fator nº 1 de ranqueamento no Google Maps Pack.',
    required: true,
  },
  {
    id: 'address_hours',
    title: '3. Endereço Comercial & Horário de Atendimento',
    description:
      'Confirme CEP, número, bairro e horários reais de funcionamento (ou configure como área de cobertura para atendimento em domicílio).',
    tip: 'Mantenha o mesmo telefone e endereço do seu perfil no Guiaponto (consistência NAP).',
    required: true,
  },
  {
    id: 'description_seo',
    title: '4. Descrição Otimizada com SEO Local (até 750 caracteres)',
    description:
      'Cole a descrição pré-gerada pela Guiaponto com diferenciais, bairro de atuação e chamada clara para contato via WhatsApp.',
    tip: 'Não inclua links ou HTML dentro da descrição oficial do Google Meu Negócio.',
    required: true,
  },
  {
    id: 'photos_real',
    title: '5. Mínimo de 3 Fotos Reais (Fachada, Interior e Serviço)',
    description:
      'Envie fotos nítidas e sem marca d’água pesada. Você pode reutilizar as imagens que já subiu no Editor de Anúncios IA.',
    tip: 'Perfis com fotos reais recebem até 42% mais solicitações de rota no Maps.',
    required: true,
  },
  {
    id: 'google_verification',
    title: '6. Verificação de Propriedade no Google (Vídeo / SMS / Código)',
    description:
      'Finalize a confirmação exigida pelo Google (vídeo contínuo mostrando fachada/ambiente ou código via SMS/e-mail corporativo).',
    tip: 'No Serviço Assistido, nossa equipe orienta exatamente o que filmar em 30 segundos para aprovar de primeira.',
    required: true,
  },
];

export const GMB_SERVICE_TIERS: GmbServiceTierOption[] = [
  {
    id: 'kit_gratuito',
    name: 'Kit SEO + Guia Autoaplicável',
    shortLabel: 'Autoimplantação',
    priceLabel: 'Incluso (R$ 0)',
    billingNote: 'Sem custo adicional',
    turnaround: 'Imediato',
    summary:
      'Você mesmo cria a ficha no site oficial do Google usando o Kit SEO pré-gerado e nosso checklist guiado, com registro de acompanhamento no painel.',
    features: [
      'Kit SEO pré-gerado com título, descrição ≤ 750 chars e palavras-chave',
      'Checklist interativo de verificação anti-suspensão',
      'Link direto para criação no portal oficial do Google',
    ],
  },
  {
    id: 'criacao_assistida',
    name: 'Criação & Verificação Assistida',
    shortLabel: 'Serviço Opcional',
    priceLabel: 'R$ 149,00',
    billingNote: 'Taxa única opcional',
    turnaround: '2 a 4 dias úteis',
    recommended: true,
    summary:
      'Nossa equipe especializada estrutura sua ficha no Google Meu Negócio, aplica o SEO local completo e acompanha a verificação até ficar visível no Google Maps.',
    features: [
      'Abertura e configuração completa na conta Google do lojista',
      'Aplicação de categorias exatas, horários e botão de WhatsApp',
      'Orientação guiada na etapa de verificação do Google',
      'Link oficial do Google Maps entregue direto neste painel',
    ],
  },
  {
    id: 'gestao_seo_pro',
    name: 'Implantação + SEO Local Pro',
    shortLabel: 'Pacote Completo',
    priceLabel: 'R$ 249,00',
    billingNote: 'Setup + 30 dias de otimização',
    turnaround: 'Até 48h úteis',
    summary:
      'Criação assistida completa somada a otimização avançada de palavras-chave por bairro, estruturação de catálogo de serviços e guia de captação de avaliações 5 estrelas.',
    features: [
      'Tudo da Criação & Verificação Assistida incluído',
      'Cadastro completo de catálogo de serviços/produtos com SEO',
      'Consistência NAP sincronizada entre Guiaponto e Google Maps',
      'Revisão estratégica após os primeiros 30 dias de publicação',
    ],
  },
];

export const GMB_STATUS_META: Record<
  GmbServiceStatus,
  { label: string; stepIndex: number; badgeClass: string; description: string }
> = {
  requested: {
    label: 'Solicitado',
    stepIndex: 0,
    badgeClass: 'bg-amber-500/15 text-amber-700 border-amber-300',
    description: 'Recebido na fila do Painel Admin. Aguardando início da equipe.',
  },
  in_progress: {
    label: 'Em Criação',
    stepIndex: 1,
    badgeClass: 'bg-sky-500/15 text-sky-700 border-sky-300',
    description: 'Especialista configurando ficha, categorias e dados SEO no Google.',
  },
  awaiting_verification: {
    label: 'Aguardando Verificação Google',
    stepIndex: 2,
    badgeClass: 'bg-indigo-500/15 text-indigo-700 border-indigo-300',
    description: 'Perfil estruturado! Aguardando confirmação por vídeo/SMS do Google.',
  },
  published: {
    label: 'Publicado no Maps',
    stepIndex: 3,
    badgeClass: 'bg-emerald-500/15 text-emerald-700 border-emerald-300',
    description: 'Perfil ativo e indexado no Google Busca e Google Maps!',
  },
  cancelled: {
    label: 'Cancelado',
    stepIndex: -1,
    badgeClass: 'bg-rose-500/15 text-rose-700 border-rose-300',
    description: 'Solicitação encerrada. Você pode abrir uma nova a qualquer momento.',
  },
};

function sanitizeId(raw: string): string {
  const cleaned = String(raw || '')
    .replace(/[^a-zA-Z0-9_\-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || `gmb-${Date.now()}`).slice(0, 128);
}

function sanitizeText(raw: string | undefined, maxLen: number, fallback = ''): string {
  const str = String(raw ?? fallback).trim();
  return str.slice(0, maxLen);
}

function getVerifiedCurrentUser() {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;
  return user;
}

function deriveSecondaryCategories(category: string): string[] {
  const normalized = category.toLowerCase();
  if (normalized.includes('restaur') || normalized.includes('gastronom')) {
    return ['Delivery de refeições', 'Almoço executivo', 'Espaço para eventos'];
  }
  if (normalized.includes('saúd') || normalized.includes('clínica') || normalized.includes('estét')) {
    return ['Atendimento com hora marcada', 'Estética e bem-estar', 'Consultório especializado'];
  }
  if (normalized.includes('auto') || normalized.includes('oficina')) {
    return ['Manutenção preventiva', 'Injeção eletrônica', 'Troca de óleo e freios'];
  }
  if (normalized.includes('casa de repouso') || normalized.includes('sênior')) {
    return ['Cuidados para idosos', 'Hospedagem assistida', 'Equipe multidisciplinar'];
  }
  if (normalized.includes('imób') || normalized.includes('constru')) {
    return ['Orçamento técnico local', 'Projetos residenciais e comerciais', 'Consultoria especializada'];
  }
  return ['Atendimento local especializado', 'Orçamento via WhatsApp', 'Serviços especializados'];
}

export function generatePrebuiltGmbSeoKit(input: {
  businessName?: string;
  category?: string;
  address?: string;
  cityRegion?: string;
  whatsapp?: string;
  openingHours?: string;
  bioOrDescription?: string;
  topAdTitle?: string;
  seoKeywords?: string[];
}): GmbPrebuiltSeoKit {
  const businessName = sanitizeText(input.businessName, 140, 'Minha Empresa Local');
  const category = sanitizeText(input.category, 100, 'Serviços Profissionais & B2B');
  const cityRegion = sanitizeText(input.cityRegion, 120, 'Brasil');
  const address = sanitizeText(input.address, 240, cityRegion);
  const whatsapp = sanitizeText(input.whatsapp, 32, '');
  const openingHours = sanitizeText(input.openingHours, 140, 'Seg a Sex 08:30–18:30 · Sáb 09:00–13:00');
  const secondaryCategories = deriveSecondaryCategories(category);

  const cityShort = cityRegion.split(',')[0].split('-')[0].trim() || 'Brasil';
  const baseKeywords =
    Array.isArray(input.seoKeywords) && input.seoKeywords.length > 0
      ? input.seoKeywords.slice(0, 8)
      : [
          `${category.split('&')[0].trim().toLowerCase()} em ${cityShort.toLowerCase()}`,
          `${businessName.toLowerCase()} ${cityShort.toLowerCase()}`,
          `${secondaryCategories[0]?.toLowerCase() || 'atendimento'} ${cityShort.toLowerCase()}`,
          `melhor ${category.split('&')[0].trim().toLowerCase()} ${cityShort.toLowerCase()}`,
          `whatsapp ${businessName.toLowerCase()}`,
        ];

  const highlightLine = input.topAdTitle
    ? ` Destaque para ${input.topAdTitle.trim()}.`
    : '';
  const bioLine = input.bioOrDescription
    ? `${input.bioOrDescription.trim()} `
    : '';
  const whatsappSegment = whatsapp ? ` pelo WhatsApp ${whatsapp}` : ' diretamente pelo WhatsApp';

  const rawDesc = `${businessName} é referência em ${category} na região de ${cityRegion}.${highlightLine} ${bioLine}Localizada em ${address}, oferece atendimento ágil, transparência e orçamento direto${whatsappSegment}. Horário: ${openingHours}. Atendemos moradores e empresas de ${cityShort} e região com qualidade verificada na rede Guiaponto.`;

  const googleDescription = sanitizeText(rawDesc, 750);
  const seoTitle = sanitizeText(
    `${businessName} | ${category} em ${cityRegion}`,
    160
  );

  return {
    officialName: businessName,
    primaryCategory: category,
    secondaryCategories,
    seoTitle,
    googleDescription,
    seoKeywords: baseKeywords.map((k) => sanitizeText(k, 60)).filter(Boolean).slice(0, 10),
    whatsappCta: whatsapp,
    openingHours,
    cityRegion,
    address,
  };
}

const INITIAL_SEED_GMB_REQUESTS: GmbServiceRequestRecord[] = [];

export function readCachedGmbRequests(): GmbServiceRequestRecord[] {
  try {
    const raw = localStorage.getItem(GMB_STORAGE_KEY);
    if (!raw) {
      return [];
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item: any) => !String(item?.id || '').startsWith('gmb-seed-')
    );
  } catch {
    return INITIAL_SEED_GMB_REQUESTS;
  }
}

export function writeCachedGmbRequests(records: GmbServiceRequestRecord[]): void {
  try {
    localStorage.setItem(GMB_STORAGE_KEY, JSON.stringify(records.slice(0, 60)));
    window.dispatchEvent(new CustomEvent(GMB_UPDATED_EVENT));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

function mergeRequests(
  remote: GmbServiceRequestRecord[],
  cached: GmbServiceRequestRecord[]
): GmbServiceRequestRecord[] {
  const byId = new Map<string, GmbServiceRequestRecord>();
  for (const item of cached) {
    byId.set(item.id, item);
  }
  for (const item of remote) {
    byId.set(item.id, item);
  }
  return Array.from(byId.values()).sort(
    (a, b) => new Date(b.updatedAtIso).getTime() - new Date(a.updatedAtIso).getTime()
  );
}

function mapDocToRecord(id: string, data: Record<string, unknown>): GmbServiceRequestRecord {
  const createdAt =
    data.createdAt instanceof Timestamp
      ? data.createdAt.toDate().toISOString()
      : new Date().toISOString();
  const updatedAt =
    data.updatedAt instanceof Timestamp
      ? data.updatedAt.toDate().toISOString()
      : createdAt;

  return {
    id,
    ownerId: String(data.ownerId || ''),
    businessName: String(data.businessName || ''),
    ownerName: String(data.ownerName || ''),
    contactEmail: String(data.contactEmail || ''),
    whatsapp: String(data.whatsapp || ''),
    googleEmail: String(data.googleEmail || ''),
    cityRegion: String(data.cityRegion || ''),
    address: String(data.address || ''),
    category: String(data.category || ''),
    openingHours: String(data.openingHours || ''),
    serviceMode: (data.serviceMode as GmbServiceTier) || 'criacao_assistida',
    hasExistingProfile: data.hasExistingProfile === 'yes' ? 'yes' : 'no',
    existingProfileUrl:
      typeof data.existingProfileUrl === 'string' ? data.existingProfileUrl : undefined,
    googleMapsUrl: typeof data.googleMapsUrl === 'string' ? data.googleMapsUrl : undefined,
    seoTitle: String(data.seoTitle || ''),
    seoDescription: String(data.seoDescription || ''),
    seoKeywords: Array.isArray(data.seoKeywords) ? data.seoKeywords.map(String) : [],
    checklistDone: Array.isArray(data.checklistDone) ? data.checklistDone.map(String) : [],
    notes: typeof data.notes === 'string' ? data.notes : undefined,
    adminNotes: typeof data.adminNotes === 'string' ? data.adminNotes : undefined,
    status: (data.status as GmbServiceStatus) || 'requested',
    createdAtIso: createdAt,
    updatedAtIso: updatedAt,
    source: 'firestore',
  };
}

export async function createGmbServiceRequest(input: {
  businessName: string;
  ownerName: string;
  contactEmail: string;
  whatsapp: string;
  googleEmail: string;
  cityRegion: string;
  address: string;
  category: string;
  openingHours: string;
  serviceMode: GmbServiceTier;
  hasExistingProfile: 'no' | 'yes';
  existingProfileUrl?: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string[];
  checklistDone: string[];
  notes?: string;
}): Promise<{ record: GmbServiceRequestRecord; syncedToFirestore: boolean }> {
  const user = getVerifiedCurrentUser();
  const ownerId = user ? sanitizeId(user.uid) : 'local-merchant-demo';
  const requestId = sanitizeId(`gmb-${ownerId.slice(0, 8)}-${Date.now()}`);
  const nowIso = new Date().toISOString();

  const normalizedExistingUrl = sanitizeText(input.existingProfileUrl, 500);
  const normalizedNotes = sanitizeText(input.notes, 1000);
  const normalizedKeywords = input.seoKeywords
    .map((k) => sanitizeText(k, 60))
    .filter(Boolean)
    .slice(0, 12);
  const normalizedChecklist = input.checklistDone
    .map((c) => sanitizeText(c, 60))
    .filter(Boolean)
    .slice(0, 10);

  const localRecord: GmbServiceRequestRecord = {
    id: requestId,
    ownerId,
    businessName: sanitizeText(input.businessName, 140, 'Negócio Local'),
    ownerName: sanitizeText(input.ownerName, 120, 'Empreendedor'),
    contactEmail: sanitizeText(input.contactEmail, 180, ''),
    whatsapp: sanitizeText(input.whatsapp, 32, ''),
    googleEmail: sanitizeText(input.googleEmail, 180, ''),
    cityRegion: sanitizeText(input.cityRegion, 120, 'Brasil'),
    address: sanitizeText(input.address, 240, 'Brasil'),
    category: sanitizeText(input.category, 100, 'Serviços Profissionais & B2B'),
    openingHours: sanitizeText(input.openingHours, 140, 'Seg a Sex 08:30–18:30'),
    serviceMode: input.serviceMode,
    hasExistingProfile: input.hasExistingProfile,
    ...(normalizedExistingUrl ? { existingProfileUrl: normalizedExistingUrl } : {}),
    seoTitle: sanitizeText(input.seoTitle, 160, 'Empresa Local no Brasil'),
    seoDescription: sanitizeText(
      input.seoDescription,
      750,
      'Empresa cadastrada na plataforma Guiaponto Brasil.'
    ),
    seoKeywords: normalizedKeywords,
    checklistDone: normalizedChecklist,
    ...(normalizedNotes ? { notes: normalizedNotes } : {}),
    status: 'requested',
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
    source: user ? 'firestore' : 'local',
  };

  let syncedToFirestore = false;

  if (user) {
    const path = `gmbServiceRequests/${requestId}`;
    const firestorePayload: Record<string, unknown> = {
      id: requestId,
      ownerId,
      businessName: localRecord.businessName,
      ownerName: localRecord.ownerName,
      contactEmail: localRecord.contactEmail,
      whatsapp: localRecord.whatsapp,
      googleEmail: localRecord.googleEmail,
      cityRegion: localRecord.cityRegion,
      address: localRecord.address,
      category: localRecord.category,
      openingHours: localRecord.openingHours,
      serviceMode: localRecord.serviceMode,
      hasExistingProfile: localRecord.hasExistingProfile,
      seoTitle: localRecord.seoTitle,
      seoDescription: localRecord.seoDescription,
      seoKeywords: localRecord.seoKeywords,
      checklistDone: localRecord.checklistDone,
      status: 'requested',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (localRecord.existingProfileUrl) {
      firestorePayload.existingProfileUrl = localRecord.existingProfileUrl;
    }
    if (localRecord.notes) {
      firestorePayload.notes = localRecord.notes;
    }

    try {
      await setDoc(doc(db, 'gmbServiceRequests', requestId), firestorePayload);
      syncedToFirestore = true;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const cached = readCachedGmbRequests();
  writeCachedGmbRequests([localRecord, ...cached.filter((r) => r.id !== localRecord.id)]);

  return { record: localRecord, syncedToFirestore };
}

export async function listMyGmbServiceRequests(
  businessNameFallback?: string
): Promise<GmbServiceRequestRecord[]> {
  const user = getVerifiedCurrentUser();
  const cached = readCachedGmbRequests();
  const mineLocal = cached.filter((item) => {
    if (user && item.ownerId === sanitizeId(user.uid)) return true;
    if (item.ownerId === 'local-merchant-demo') return true;
    if (
      businessNameFallback &&
      item.businessName.toLowerCase() === businessNameFallback.trim().toLowerCase()
    ) {
      return true;
    }
    return false;
  });

  if (!user) return mineLocal;

  const safeUid = sanitizeId(user.uid);
  const lastFetched = gmbUserLastFetchedAt.get(safeUid) || 0;
  if (
    isFirestoreQuotaCooldownActive() ||
    (lastFetched > 0 && Date.now() - lastFetched < GMB_READ_TTL_MS)
  ) {
    return mineLocal;
  }

  try {
    const q = query(
      collection(db, 'gmbServiceRequests'),
      where('ownerId', '==', safeUid),
      limit(25)
    );
    const snap = await getDocs(q);
    gmbUserLastFetchedAt.set(safeUid, Date.now());
    const remote = snap.docs.map((d) =>
      mapDocToRecord(d.id, d.data() as Record<string, unknown>)
    );
    const mergedAll = mergeRequests(remote, cached);
    writeCachedGmbRequests(mergedAll);
    return mergeRequests(remote, mineLocal);
  } catch (error) {
    if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
    console.warn('Fallback to local GMB requests cache:', error);
    return mineLocal;
  }
}

export async function listAllGmbServiceRequestsForAdmin(
  isAdminOverride = false,
  forceRefresh = false
): Promise<GmbServiceRequestRecord[]> {
  const cached = readCachedGmbRequests();
  const user = getVerifiedCurrentUser();
  const isAdminSession = Boolean(
    user && isAdminEmail(user.email) && (isAdminOverride || isAdminEmail(user.email))
  );

  if (!isAdminSession) {
    return cached;
  }

  if (
    !forceRefresh &&
    (isFirestoreQuotaCooldownActive() ||
      (gmbAdminLastFetchedAt > 0 && Date.now() - gmbAdminLastFetchedAt < GMB_READ_TTL_MS))
  ) {
    return cached;
  }

  try {
    const q = query(collection(db, 'gmbServiceRequests'), limit(50));
    const snap = await getDocs(q);
    gmbAdminLastFetchedAt = Date.now();
    const remote = snap.docs.map((d) =>
      mapDocToRecord(d.id, d.data() as Record<string, unknown>)
    );
    const merged = mergeRequests(remote, cached);
    writeCachedGmbRequests(merged);
    return merged;
  } catch (error) {
    if (isFirestoreQuotaError(error)) markFirestoreQuotaExceeded();
    console.warn('Admin GMB Firestore read fallback to local cache:', error);
    return cached;
  }
}

export async function updateGmbServiceRequestByAdmin(
  requestId: string,
  patch: {
    status: GmbServiceStatus;
    googleMapsUrl?: string;
    adminNotes?: string;
  },
  isAdminOverride = false
): Promise<GmbServiceRequestRecord | null> {
  const nowIso = new Date().toISOString();
  const cleanUrl = sanitizeText(patch.googleMapsUrl, 500);
  const cleanAdminNotes = sanitizeText(patch.adminNotes, 1000);

  const cached = readCachedGmbRequests();
  const nextCache: GmbServiceRequestRecord[] = cached.map((item) => {
    if (item.id !== requestId) return item;
    return {
      ...item,
      status: patch.status,
      ...(cleanUrl ? { googleMapsUrl: cleanUrl } : {}),
      ...(cleanAdminNotes ? { adminNotes: cleanAdminNotes } : {}),
      updatedAtIso: nowIso,
    };
  });
  const updatedRecord = nextCache.find((item) => item.id === requestId) ?? null;

  writeCachedGmbRequests(nextCache);

  const user = getVerifiedCurrentUser();
  const isAdminSession = Boolean(
    user && isAdminEmail(user.email) && (isAdminOverride || isAdminEmail(user.email))
  );

  if (isAdminSession && updatedRecord?.source === 'firestore') {
    const path = `gmbServiceRequests/${requestId}`;
    const updatePayload: Record<string, unknown> = {
      status: patch.status,
      updatedAt: serverTimestamp(),
    };
    if (cleanUrl) updatePayload.googleMapsUrl = cleanUrl;
    if (cleanAdminNotes) updatePayload.adminNotes = cleanAdminNotes;

    try {
      await updateDoc(doc(db, 'gmbServiceRequests', requestId), updatePayload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }

  return updatedRecord;
}

export async function updateMerchantGmbChecklistAndKit(
  requestId: string,
  patch: {
    checklistDone: string[];
    seoTitle: string;
    seoDescription: string;
    seoKeywords: string[];
    notes?: string;
  }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const cleanChecklist = patch.checklistDone.slice(0, 10);
  const cleanTitle = sanitizeText(patch.seoTitle, 160);
  const cleanDesc = sanitizeText(patch.seoDescription, 750);
  const cleanKeywords = patch.seoKeywords.slice(0, 12);
  const cleanNotes = sanitizeText(patch.notes, 1000);

  const cached = readCachedGmbRequests();
  const nextCache: GmbServiceRequestRecord[] = cached.map((item) => {
    if (item.id !== requestId) return item;
    return {
      ...item,
      checklistDone: cleanChecklist,
      seoTitle: cleanTitle || item.seoTitle,
      seoDescription: cleanDesc || item.seoDescription,
      seoKeywords: cleanKeywords,
      ...(cleanNotes ? { notes: cleanNotes } : {}),
      updatedAtIso: nowIso,
    };
  });
  const targetRecord = nextCache.find((item) => item.id === requestId);

  writeCachedGmbRequests(nextCache);

  const user = getVerifiedCurrentUser();
  if (
    user &&
    targetRecord?.source === 'firestore' &&
    targetRecord.ownerId === sanitizeId(user.uid) &&
    targetRecord.status !== 'published' &&
    targetRecord.status !== 'cancelled'
  ) {
    try {
      await updateDoc(doc(db, 'gmbServiceRequests', requestId), {
        checklistDone: cleanChecklist,
        seoTitle: targetRecord.seoTitle,
        seoDescription: targetRecord.seoDescription,
        seoKeywords: cleanKeywords,
        ...(cleanNotes ? { notes: cleanNotes } : {}),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      console.warn('Checklist/Kit Firestore update skipped:', error);
    }
  }
}
