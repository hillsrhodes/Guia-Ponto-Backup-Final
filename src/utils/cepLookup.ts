/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export const BRAZIL_UF_OPTIONS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;

export type BrazilianUf = (typeof BRAZIL_UF_OPTIONS)[number];

export interface PhysicalAddressFieldsValue {
  cep: string;
  logradouro: string;
  numero: string;
  complemento: string;
  bairro: string;
  cidade: string;
  uf: string;
}

export const EMPTY_PHYSICAL_ADDRESS: PhysicalAddressFieldsValue = {
  cep: '',
  logradouro: '',
  numero: '',
  complemento: '',
  bairro: '',
  cidade: '',
  uf: '',
};

export interface CepLookupResult {
  cep: string;
  logradouro: string;
  bairro: string;
  cidade: string;
  uf: string;
  incomplete: boolean;
  provider?: string;
}

export function sanitizeCepDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '').slice(0, 8);
}

export function formatCep(raw: string): string {
  const digits = sanitizeCepDigits(raw);
  if (digits.length <= 5) return digits;
  return `${digits.slice(0, 5)}-${digits.slice(5)}`;
}

export function formatCityUf(cidade: string, uf: string): string {
  const cleanCity = String(cidade || '').trim();
  const cleanUf = String(uf || '').trim().toUpperCase().slice(0, 2);
  if (cleanCity && cleanUf) return `${cleanCity} - ${cleanUf}`;
  return cleanCity || cleanUf || '';
}

export function parseCityAndUf(rawCity?: string | null): { cidade: string; uf: string } {
  const raw = String(rawCity || '').trim();
  if (!raw) return { cidade: '', uf: '' };
  const match = raw.match(/^(.+?)\s*[-/,]\s*([A-Za-z]{2})$/);
  if (match) {
    return {
      cidade: match[1].trim(),
      uf: match[2].trim().toUpperCase(),
    };
  }
  return { cidade: raw, uf: '' };
}

export function formatFullPhysicalAddress(val: PhysicalAddressFieldsValue): string {
  const streetPart = [
    val.logradouro.trim(),
    val.numero.trim() ? `nº ${val.numero.trim()}` : '',
    val.complemento.trim(),
  ]
    .filter(Boolean)
    .join(', ');

  const cityUf = formatCityUf(val.cidade, val.uf);
  const cepPart = sanitizeCepDigits(val.cep).length === 8 ? `CEP ${formatCep(val.cep)}` : '';

  return [streetPart, val.bairro.trim(), cityUf, cepPart]
    .filter(Boolean)
    .join(' · ');
}

export function validatePhysicalAddress(val: PhysicalAddressFieldsValue): string | null {
  if (!val.logradouro.trim()) {
    return 'Informe o logradouro (rua, avenida ou praça) do endereço físico.';
  }
  if (!val.numero.trim()) {
    return 'Informe o número do imóvel (ou "S/N" se não houver número).';
  }
  if (!val.bairro.trim()) {
    return 'Informe o bairro do estabelecimento físico.';
  }
  if (!val.cidade.trim() || val.cidade.trim().length < 2) {
    return 'Informe a cidade do negócio.';
  }
  if (!val.uf.trim() || val.uf.trim().length !== 2) {
    return 'Selecione o estado (UF) do negócio.';
  }
  return null;
}

const COMPLEMENTO_HINT_REGEX =
  /^(?:sala|sl|conj|conjunto|loja|lj|bloco|bl|andar|piso|apto|ap|apartamento|lote|quadra|qd|box|pavimento|sobreloja|fundos|casa|galp[aã]o)\b/i;

/**
 * Parses a legacy single-line physical address such as:
 *   "Rua Barão de Cotegipe, 430 - Vila Leão, Sorocaba - SP, 18040-420"
 *   "Rua Barão de Cotegipe, nº 430 · Vila Leão · Sorocaba - SP · CEP 18040-420"
 * Strictly never invents "Centro" and never copies city name into bairro.
 */
export function parseLegacyPhysicalAddress(
  rawAddress?: string | null,
  rawCity?: string | null,
  rawNeighborhood?: string | null
): PhysicalAddressFieldsValue {
  let working = String(rawAddress || '').trim();
  const parsedFallbackCity = parseCityAndUf(rawCity);

  let cep = '';
  const cepMatch = working.match(/(?:,|\·|-|\s)*(?:CEP\s*)?(\d{5})-?(\d{3})\b/i);
  if (cepMatch) {
    cep = formatCep(`${cepMatch[1]}${cepMatch[2]}`);
    working = working.replace(cepMatch[0], ' ').trim();
  }

  working = working.replace(/^[,.\s·-]+|[,.\s·-]+$/g, '').trim();

  let cidade = parsedFallbackCity.cidade;
  let uf = parsedFallbackCity.uf;

  // Match trailing or embedded "Cidade - UF" or "Cidade / UF"
  const ufMatch = working.match(
    new RegExp(
      `(?:,|·|-|\\s|^)([^,·\\n-]+?)\\s*[-/]\\s*(${BRAZIL_UF_OPTIONS.join('|')})(?=$|\\s|,|·|-)`,
      'i'
    )
  );
  if (ufMatch) {
    const matchedCity = ufMatch[1].trim();
    const matchedUf = ufMatch[2].toUpperCase();
    if (matchedCity) {
      cidade = matchedCity;
    }
    uf = matchedUf;
    working = (
      working.slice(0, ufMatch.index) +
      ' ' +
      working.slice((ufMatch.index ?? 0) + ufMatch[0].length)
    )
      .replace(/^[,.\s·-]+|[,.\s·-]+$/g, '')
      .trim();
  }

  let logradouro = '';
  let numero = '';
  let complemento = '';
  let bairro = '';

  const fallbackBairro = String(rawNeighborhood || '').trim();

  if (working) {
    // Normalize dot or dash neighborhood separator while preserving street & number
    // First split by `·` if structured with bullets
    if (working.includes('·')) {
      const segments = working.split('·').map((s) => s.trim()).filter(Boolean);
      const streetSeg = segments[0] || '';
      const streetParts = streetSeg.split(',').map((s) => s.trim()).filter(Boolean);
      logradouro = streetParts[0] || '';
      for (let i = 1; i < streetParts.length; i++) {
        const part = streetParts[i];
        const cleanNum = part.replace(/^n[º°.]?\s*/i, '').trim();
        if (!numero && (/^\d+[A-Za-z]?$/.test(cleanNum) || /^s\/?n$/i.test(cleanNum))) {
          numero = cleanNum.toUpperCase() === 'SN' ? 'S/N' : cleanNum;
        } else {
          complemento = complemento ? `${complemento}, ${part}` : part;
        }
      }
      if (segments.length >= 2) {
        const remainingBairro: string[] = [];
        for (let i = 1; i < segments.length; i++) {
          const seg = segments[i];
          if (COMPLEMENTO_HINT_REGEX.test(seg) && remainingBairro.length === 0) {
            complemento = complemento ? `${complemento}, ${seg}` : seg;
          } else {
            remainingBairro.push(seg);
          }
        }
        bairro = remainingBairro.join(', ').trim();
      }
    } else {
      // Comma/dash format e.g. "Rua Barão de Cotegipe, 430 - Vila Leão" or "Av..., 4200 - Bloco 01, Sala 305 - Bairro"
      const dashSplit = working.split(/\s+-\s+/).map((s) => s.trim()).filter(Boolean);
      const leftPart = dashSplit[0] || '';
      if (dashSplit.length >= 2) {
        const remainingBairro: string[] = [];
        for (let i = 1; i < dashSplit.length; i++) {
          const seg = dashSplit[i];
          const firstCommaSeg = seg.split(',')[0]?.trim() || seg;
          if (COMPLEMENTO_HINT_REGEX.test(firstCommaSeg) && remainingBairro.length === 0) {
            complemento = complemento ? `${complemento}, ${seg}` : seg;
          } else {
            remainingBairro.push(seg);
          }
        }
        bairro = remainingBairro.join(' - ').trim();
      }

      const commaParts = leftPart.split(',').map((s) => s.trim()).filter(Boolean);
      if (commaParts.length >= 1) {
        logradouro = commaParts[0];
      }
      for (let i = 1; i < commaParts.length; i++) {
        const part = commaParts[i];
        const cleanNum = part.replace(/^n[º°.]?\s*/i, '').trim();
        if (!numero && (/^\d+[A-Za-z]?$/.test(cleanNum) || /^s\/?n$/i.test(cleanNum))) {
          numero = cleanNum.toUpperCase() === 'SN' ? 'S/N' : cleanNum;
        } else if (!bairro && i === commaParts.length - 1 && !COMPLEMENTO_HINT_REGEX.test(part)) {
          bairro = part;
        } else {
          complemento = complemento ? `${complemento}, ${part}` : part;
        }
      }
    }
  }

  if (!bairro && fallbackBairro) {
    bairro = fallbackBairro;
  }

  // Never allow city name to leak as bairro
  if (
    bairro &&
    cidade &&
    bairro.localeCompare(cidade, 'pt-BR', { sensitivity: 'base' }) === 0
  ) {
    bairro = '';
  }

  return {
    cep,
    logradouro,
    numero,
    complemento,
    bairro,
    cidade,
    uf,
  };
}

/**
 * Looks up a Brazilian 8-digit CEP via the server proxy (/api/cep/:cep)
 * with direct ViaCEP browser fallback for resilience.
 */
export async function lookupBrazilianCep(rawCep: string): Promise<CepLookupResult> {
  const digits = sanitizeCepDigits(rawCep);
  if (digits.length !== 8) {
    throw new Error('Digite os 8 dígitos do CEP para buscar o endereço.');
  }

  try {
    const res = await fetch(`/api/cep/${digits}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const data = (await res.json()) as CepLookupResult;
      if (data && data.cidade && data.uf) {
        return data;
      }
    } else if (res.status === 404) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(
        errBody?.error ||
          'CEP não encontrado automaticamente. Preencha os campos de endereço manualmente.'
      );
    }
  } catch (err: any) {
    // If server explicitly returned 404 (not found), propagate directly
    if (err?.message && err.message.includes('CEP não encontrado')) {
      throw err;
    }
  }

  // Direct ViaCEP fallback if proxy unavailable
  const fallbackRes = await fetch(`https://viacep.com.br/ws/${digits}/json/`);
  if (!fallbackRes.ok) {
    throw new Error(
      'Não foi possível consultar o CEP agora. Você pode preencher o endereço manualmente.'
    );
  }
  const viaData = (await fallbackRes.json()) as {
    erro?: boolean | string;
    logradouro?: string;
    bairro?: string;
    localidade?: string;
    uf?: string;
  };
  if (!viaData || viaData.erro || !viaData.localidade || !viaData.uf) {
    throw new Error(
      'CEP não encontrado automaticamente. Preencha logradouro, bairro, cidade e UF manualmente.'
    );
  }

  const logradouro = String(viaData.logradouro || '').trim();
  const bairro = String(viaData.bairro || '').trim();
  return {
    cep: formatCep(digits),
    logradouro,
    bairro,
    cidade: String(viaData.localidade).trim(),
    uf: String(viaData.uf).trim().toUpperCase(),
    incomplete: !logradouro || !bairro,
    provider: 'viacep-direct',
  };
}

/**
 * Normalizes an address complement string (e.g. "Bloco 01, Sala 305" vs "Bloco 01 · Sala 305" vs "bloco 1 sala 305")
 * so identical units match regardless of punctuation, leading zeros, or formatting differences.
 */
export function normalizeAddressComplemento(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[,;.\-_/\\#|·•:()]/g, ' ')
    .replace(/\b0+(\d+)\b/g, '$1') // e.g. 01 -> 1
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes an address number string (e.g. "nº 4200", "N 4200", "4200", "s/n").
 */
export function normalizeAddressNumero(str?: string | null): string {
  if (!str) return '';
  const clean = String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^n[ºo°\.]*\s*/i, '')
    .replace(/[,;.\-_/\\#|·•:()]/g, '')
    .replace(/\s+/g, '')
    .trim();
  if (/^\d+$/.test(clean)) {
    return clean.replace(/^0+/, '') || '0';
  }
  return clean;
}

/**
 * Normalizes a street/logradouro string (e.g. "Avenida das Américas" vs "Av. das Américas").
 */
export function normalizeAddressLogradouro(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\b(avenida|av|rua|r|alameda|al|travessa|tv|praca|pc|rodovia|rod|estrada|est)\b\.?/gi, '')
    .replace(/[,;.\-_/\\#|·•:()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Builds a deterministic canonical key for a physical address to prevent duplicate units.
 * Rule: 1 physical unit = 1 address key (considering CEP, number and complement).
 * Filiais with different addresses or different complements produce different keys.
 */
export function buildPhysicalAddressKey(addr?: {
  cep?: string | null;
  logradouro?: string | null;
  numero?: string | null;
  complemento?: string | null;
  bairro?: string | null;
  cidade?: string | null;
  city?: string | null;
  uf?: string | null;
  address?: string | null;
}): string {
  if (!addr) return '';

  let parsedCep = addr.cep;
  let parsedLog = addr.logradouro;
  let parsedNum = addr.numero;
  let parsedComp = addr.complemento;
  let parsedCity = addr.cidade || addr.city;
  let parsedUf = addr.uf;

  if ((!parsedCep || !parsedLog || !parsedNum || !parsedComp) && addr.address) {
    const parsed = parseLegacyPhysicalAddress(addr.address, parsedCity, addr.bairro);
    parsedCep = parsedCep || parsed.cep;
    parsedLog = parsedLog || parsed.logradouro;
    parsedNum = parsedNum || parsed.numero;
    parsedComp = parsedComp || parsed.complemento;
    parsedCity = parsedCity || parsed.cidade;
    parsedUf = parsedUf || parsed.uf;
  }

  const cleanCep = sanitizeCepDigits(parsedCep || '');
  const normLog = normalizeAddressLogradouro(parsedLog);
  const normNum = normalizeAddressNumero(parsedNum);
  const normComp = normalizeAddressComplemento(parsedComp);
  const normCity = String(parsedCity || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const normUf = String(parsedUf || '').toUpperCase().trim();

  if (cleanCep.length === 8 && (normNum || normComp)) {
    return `cep:${cleanCep}#num:${normNum}#comp:${normComp}`;
  }
  return `uf:${normUf}#city:${normCity}#log:${normLog}#num:${normNum}#comp:${normComp}`;
}

/**
 * Determines whether two physical addresses represent the exact same unit.
 * Accounts for CEP, street, number, and complement.
 * Distinct complements (e.g. Sala 305 vs Sala 306) return FALSE, preserving distinct filiais.
 */
export function arePhysicalAddressesDuplicate(
  addrA?: {
    cep?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    city?: string | null;
    uf?: string | null;
    address?: string | null;
  },
  addrB?: {
    cep?: string | null;
    logradouro?: string | null;
    numero?: string | null;
    complemento?: string | null;
    bairro?: string | null;
    cidade?: string | null;
    city?: string | null;
    uf?: string | null;
    address?: string | null;
  }
): boolean {
  if (!addrA || !addrB) return false;
  const keyA = buildPhysicalAddressKey(addrA);
  const keyB = buildPhysicalAddressKey(addrB);
  if (!keyA || !keyB) return false;
  return keyA === keyB;
}
