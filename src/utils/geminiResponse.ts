export interface GeminiApiErrorInfo {
  status: number;
  code: string;
  message: string;
  billingUrl?: string;
}

const DEFAULT_BILLING_URL = 'https://ai.studio/projects';

export function formatGeminiStatusMessage(
  status: number,
  rawError?: string,
  code?: string
): GeminiApiErrorInfo {
  const cleanRaw = typeof rawError === 'string' ? rawError.trim() : '';

  if (
    status === 402 ||
    code === 'CREDITS_DEPLETED' ||
    /prepayment credits are depleted/i.test(cleanRaw)
  ) {
    return {
      status: 402,
      code: 'CREDITS_DEPLETED',
      billingUrl: DEFAULT_BILLING_URL,
      message:
        cleanRaw ||
        'Os créditos pré-pagos da API Gemini estão esgotados neste projeto (402). Acesse AI Studio (ai.studio/projects) ou Settings > Secrets para gerenciar o faturamento ou selecionar uma chave com saldo.',
    };
  }

  if (
    status === 429 ||
    code === 'RESOURCE_EXHAUSTED' ||
    /resource_exhausted|rate.?limit|quota/i.test(cleanRaw)
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      billingUrl: DEFAULT_BILLING_URL,
      message:
        cleanRaw ||
        'Limite de requisições da API Gemini atingido no momento (429). Aguarde instantes ou selecione uma chave com faturamento ativo em Settings > Secrets.',
    };
  }

  if (status === 403 || code === 'PERMISSION_DENIED') {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      message:
        cleanRaw ||
        'Permissão negada na API Gemini (403). Verifique a chave configurada em Settings > Secrets.',
    };
  }

  if (status === 400 || code === 'API_KEY_INVALID') {
    return {
      status: 400,
      code: code || 'API_KEY_INVALID',
      message:
        cleanRaw ||
        'Chave ou requisição inválida na API Gemini (400). Verifique a chave configurada em Settings > Secrets.',
    };
  }

  if (status === 503 || code === 'MISSING_API_KEY' || code === 'SERVICE_UNAVAILABLE') {
    return {
      status: 503,
      code: code || 'SERVICE_UNAVAILABLE',
      message:
        cleanRaw ||
        'Serviço da API Gemini temporariamente indisponível ou chave não configurada em Settings > Secrets.',
    };
  }

  return {
    status: status || 502,
    code: code || 'UPSTREAM_ERROR',
    message:
      cleanRaw ||
      'Não foi possível concluir a chamada na API Gemini agora. Tente novamente em instantes.',
  };
}

export async function parseGeminiHttpError(
  res: Response,
  preParsedBody?: unknown
): Promise<GeminiApiErrorInfo> {
  const body =
    preParsedBody !== undefined
      ? preParsedBody
      : await res.json().catch(() => null);

  const rawError =
    body && typeof body === 'object' && 'error' in body && typeof (body as any).error === 'string'
      ? (body as any).error
      : undefined;
  const code =
    body && typeof body === 'object' && 'code' in body && typeof (body as any).code === 'string'
      ? (body as any).code
      : undefined;
  const billingUrl =
    body && typeof body === 'object' && 'billingUrl' in body && typeof (body as any).billingUrl === 'string'
      ? (body as any).billingUrl
      : undefined;

  const info = formatGeminiStatusMessage(res.status, rawError, code);
  return {
    ...info,
    ...(billingUrl ? { billingUrl } : {}),
  };
}
