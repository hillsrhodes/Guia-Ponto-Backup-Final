import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { MercadoPagoConfig, Payment, Preference } from 'mercadopago';
import {
  MAIN_CATEGORIES,
  MAIN_CATEGORY_NAMES,
  ALL_SUBCATEGORIES,
  ALL_FLAT_KEYWORDS,
  getMainCategoryByNameOrSlug,
  getSubcategoryByNameOrSlug,
  resolveCategoryOrSubcategorySeo,
} from './src/data/categoriesCatalog.ts';
import { buildKeywordsExcelBuffer } from './src/utils/exportKeywordsExcel.ts';
import {
  buildLocalBusinessGraphJsonLd,
  cleanCityName,
  extractStateUf,
  type SchemaBusinessInput,
  type SchemaReviewInput,
  type SchemaServiceInput,
} from './src/services/localBusinessSchema.ts';
import {
  buildCandidateBusinessPaths,
  buildCategoryUrlSlug,
  buildFriendlyBusinessPath,
  extractCleanBusinessSlug,
  extractCleanCityName,
  normalizeCategoryName,
  normalizePublicPath,
  parsePublicBusinessRoute,
  slugifySegment,
} from './src/utils/businessUrl.ts';
import { arePhysicalAddressesDuplicate } from './src/utils/cepLookup.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getGenAIClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

interface NormalizedGeminiError {
  status: number;
  code: string;
  error: string;
  billingUrl?: string;
}

function parseGeminiUpstreamError(error: unknown): NormalizedGeminiError {
  const errObj = error as { status?: unknown; statusCode?: unknown; message?: unknown } | null;
  const rawStatus =
    typeof errObj?.status === 'number'
      ? errObj.status
      : typeof errObj?.statusCode === 'number'
      ? errObj.statusCode
      : 0;
  const rawMsg =
    typeof errObj?.message === 'string' ? errObj.message : String(error ?? '');

  if (rawStatus === 402 || /402|prepayment credits are depleted/i.test(rawMsg)) {
    return {
      status: 402,
      code: 'CREDITS_DEPLETED',
      billingUrl: 'https://ai.studio/projects',
      error:
        'Os créditos pré-pagos da API Gemini estão esgotados neste projeto (402). Acesse ai.studio/projects ou Settings > Secrets para gerenciar o faturamento ou selecionar uma chave com saldo.',
    };
  }

  if (
    rawStatus === 429 ||
    /429|RESOURCE_EXHAUSTED|quota|rate.?limit|too_many_requests/i.test(rawMsg)
  ) {
    return {
      status: 429,
      code: 'RESOURCE_EXHAUSTED',
      billingUrl: 'https://ai.studio/projects',
      error:
        'Cota ou limite de uso da API Gemini atingido no momento (429). Aguarde instantes ou selecione uma chave com faturamento ativo em Settings > Secrets.',
    };
  }

  if (rawStatus === 403 || /403|PERMISSION_DENIED/i.test(rawMsg)) {
    return {
      status: 403,
      code: 'PERMISSION_DENIED',
      error:
        'Permissão negada na API Gemini (403). Verifique a chave configurada em Settings > Secrets.',
    };
  }

  if (rawStatus === 400 || /API_KEY_INVALID|invalid api key/i.test(rawMsg)) {
    return {
      status: 400,
      code: 'API_KEY_INVALID',
      error:
        'Chave de API inválida ou requisição malformada na API Gemini (400). Verifique a chave em Settings > Secrets.',
    };
  }

  if (rawStatus === 503 || /503|UNAVAILABLE|overloaded/i.test(rawMsg)) {
    return {
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      error:
        'Serviço da API Gemini temporariamente indisponível (503). Tente novamente em instantes.',
    };
  }

  return {
    status: 502,
    code: 'UPSTREAM_ERROR',
    error: 'Falha ao processar requisição na API Gemini. Tente novamente em instantes.',
  };
}

async function withGeminiRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (error) {
      const normalized = parseGeminiUpstreamError(error);
      const isTransient = normalized.status === 429 || normalized.status === 503;
      if (!isTransient || attempt >= maxRetries) {
        throw error;
      }
      const delayMs = 600 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

function getMercadoPagoClient(): MercadoPagoConfig | null {
  const accessToken = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (
    !accessToken ||
    accessToken === 'APP_USR-your_mercadopago_access_token'
  ) {
    return null;
  }
  return new MercadoPagoConfig({
    accessToken,
    options: { timeout: 5000 },
  });
}

const SERVER_ADMIN_EMAILS = new Set(['surfads01@gmail.com', 'guiaponto@gmail.com', 'agenciaguiaponto@gmail.com']);

interface VerifiedFirebaseCaller {
  uid: string;
  email: string;
  emailVerified: boolean;
  isAdmin: boolean;
  idToken: string;
}

const verifiedTokenCache = new Map<
  string,
  { caller: Omit<VerifiedFirebaseCaller, 'idToken'> | null; expiresAt: number }
>();

function readServerFirebaseConfig(): {
  projectId: string;
  databaseId: string;
  apiKey: string;
} | null {
  const configPath = path.join(__dirname, 'firebase-applet-config.json');
  if (!fs.existsSync(configPath)) return null;
  try {
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      apiKey?: string;
    };
    if (!raw.projectId || !raw.apiKey) return null;
    return {
      projectId: raw.projectId,
      databaseId: raw.firestoreDatabaseId || '(default)',
      apiKey: raw.apiKey,
    };
  } catch {
    return null;
  }
}

async function verifyFirebaseIdToken(
  req: express.Request
): Promise<VerifiedFirebaseCaller | null> {
  const authHeader = String(req.headers.authorization || '').trim();
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  const idToken = match?.[1]?.trim();
  if (!idToken || idToken.length < 20 || idToken.length > 8192) return null;

  const tokenHash = crypto.createHash('sha256').update(idToken).digest('hex');
  const cached = verifiedTokenCache.get(tokenHash);
  if (cached && Date.now() < cached.expiresAt) {
    return cached.caller ? { ...cached.caller, idToken } : null;
  }

  const cfg = readServerFirebaseConfig();
  if (!cfg?.apiKey) return null;

  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!res.ok) {
      verifiedTokenCache.set(tokenHash, { caller: null, expiresAt: Date.now() + 15_000 });
      return null;
    }
    const data = (await res.json()) as {
      users?: Array<{ localId?: string; email?: string; emailVerified?: boolean; disabled?: boolean }>;
    };
    const u = data.users?.[0];
    if (!u?.localId || u.disabled) {
      verifiedTokenCache.set(tokenHash, { caller: null, expiresAt: Date.now() + 15_000 });
      return null;
    }
    const email = String(u.email || '').trim().toLowerCase();
    const callerBase: Omit<VerifiedFirebaseCaller, 'idToken'> = {
      uid: u.localId,
      email,
      emailVerified: Boolean(u.emailVerified),
      isAdmin: Boolean(u.emailVerified && SERVER_ADMIN_EMAILS.has(email)),
    };
    if (verifiedTokenCache.size > 500) verifiedTokenCache.clear();
    verifiedTokenCache.set(tokenHash, { caller: callerBase, expiresAt: Date.now() + 60_000 });
    return { ...callerBase, idToken };
  } catch {
    return null;
  }
}

function sanitizeHttpUrlServer(value: unknown): string | undefined {
  const s = String(value || '').trim();
  if (!s) return undefined;
  return /^https?:\/\/[^\s<>"']+$/i.test(s) ? s.slice(0, 500) : undefined;
}

function sanitizeImageUrlServer(value: unknown): string | undefined {
  const s = String(value || '').trim();
  if (!s) return undefined;
  return /^(https?:\/\/|data:image\/)/i.test(s) ? s : undefined;
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(express.json({ limit: '5mb' }));

  // =========================================================================
  // REAL GEMINI USAGE TELEMETRY (Zero hardcoded/illustrative numbers)
  // =========================================================================
  const geminiUsageCounters: {
    startedAt: string;
    totalCalls: number;
    modules: {
      adOptimizer: number;
      copyAssistant: number;
      localTrends: number;
      smartCategories: number;
      ttsNarration: number;
    };
    lastUsedAt: string | null;
  } = {
    startedAt: new Date().toISOString(),
    totalCalls: 0,
    modules: {
      adOptimizer: 0,
      copyAssistant: 0,
      localTrends: 0,
      smartCategories: 0,
      ttsNarration: 0,
    },
    lastUsedAt: null,
  };

  function recordRealGeminiUsage(
    moduleKey: keyof typeof geminiUsageCounters.modules
  ) {
    geminiUsageCounters.totalCalls += 1;
    geminiUsageCounters.modules[moduleKey] += 1;
    geminiUsageCounters.lastUsedAt = new Date().toISOString();
  }

  app.get('/api/gemini/usage-metrics', (_req, res) => {
    res.json({
      ...geminiUsageCounters,
      hasApiKeyConfigured: Boolean(process.env.GEMINI_API_KEY),
    });
  });

  // =========================================================================
  // BRAZILIAN CEP LOOKUP PROXY (ViaCEP primary + BrasilAPI fallback)
  // =========================================================================
  app.get('/api/cep/:cep', async (req, res) => {
    const digits = String(req.params.cep || '').replace(/\D/g, '');
    if (digits.length !== 8) {
      res.status(400).json({
        error: 'CEP inválido. Informe os 8 dígitos numéricos do CEP.',
      });
      return;
    }

    const formattedCep = `${digits.slice(0, 5)}-${digits.slice(5)}`;

    const fetchWithTimeout = async (url: string, timeoutMs = 4500) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, {
          signal: controller.signal,
          headers: { Accept: 'application/json' },
        });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const viaRes = await fetchWithTimeout(`https://viacep.com.br/ws/${digits}/json/`);
      if (viaRes.ok) {
        const data = (await viaRes.json()) as {
          erro?: boolean | string;
          logradouro?: string;
          bairro?: string;
          localidade?: string;
          uf?: string;
          cep?: string;
        };
        if (data && !data.erro && data.localidade && data.uf) {
          const logradouro = String(data.logradouro || '').trim();
          const bairro = String(data.bairro || '').trim();
          const cidade = String(data.localidade || '').trim();
          const uf = String(data.uf || '').trim().toUpperCase();
          res.json({
            cep: formattedCep,
            logradouro,
            bairro,
            cidade,
            uf,
            incomplete: !logradouro || !bairro,
            provider: 'viacep',
          });
          return;
        }
      }
    } catch {
      // Fall through to BrasilAPI fallback
    }

    try {
      const brRes = await fetchWithTimeout(`https://brasilapi.com.br/api/cep/v1/${digits}`);
      if (brRes.ok) {
        const data = (await brRes.json()) as {
          street?: string;
          neighborhood?: string;
          city?: string;
          state?: string;
        };
        if (data && data.city && data.state) {
          const logradouro = String(data.street || '').trim();
          const bairro = String(data.neighborhood || '').trim();
          const cidade = String(data.city || '').trim();
          const uf = String(data.state || '').trim().toUpperCase();
          res.json({
            cep: formattedCep,
            logradouro,
            bairro,
            cidade,
            uf,
            incomplete: !logradouro || !bairro,
            provider: 'brasilapi',
          });
          return;
        }
      }
    } catch {
      // Both providers failed
    }

    res.status(404).json({
      error:
        'CEP não encontrado automaticamente. Você pode preencher logradouro, bairro, cidade e UF manualmente.',
      cep: formattedCep,
    });
  });

  // Generic server-side Gemini generation endpoint for dashboard assistants
  app.post('/api/gemini/generate', async (req, res) => {
    try {
      const { prompt, systemInstruction, responseMimeType, attachment } = req.body || {};
      if (!prompt || typeof prompt !== 'string') {
        res.status(400).json({ error: 'Prompt é obrigatório.' });
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({
          code: 'MISSING_API_KEY',
          error: 'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
        });
        return;
      }

      let contents: unknown = prompt;
      if (
        attachment &&
        typeof attachment === 'object' &&
        typeof attachment.base64 === 'string' &&
        typeof attachment.mimeType === 'string' &&
        /^image\/(png|jpeg|jpg|webp|gif)$/i.test(attachment.mimeType) &&
        attachment.base64.length > 0 &&
        attachment.base64.length <= 1_800_000
      ) {
        contents = [
          {
            role: 'user',
            parts: [
              { text: prompt },
              {
                inlineData: {
                  mimeType: attachment.mimeType,
                  data: attachment.base64,
                },
              },
            ],
          },
        ];
      }

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: contents as any,
          config: {
            ...(systemInstruction ? { systemInstruction } : {}),
            ...(responseMimeType ? { responseMimeType } : {}),
          },
        })
      );

      const moduleHint =
        typeof req.body?.module === 'string' ? req.body.module : '';
      recordRealGeminiUsage(
        moduleHint === 'adOptimizer' ? 'adOptimizer' : 'copyAssistant'
      );
      res.json({ text: response.text ?? '' });
    } catch (error: any) {
      const mapped = parseGeminiUpstreamError(error);
      console.warn(`[Gemini API] /api/gemini/generate -> HTTP ${mapped.status} (${mapped.code})`);
      res.status(mapped.status).json({
        error: mapped.error,
        code: mapped.code,
        ...(mapped.billingUrl ? { billingUrl: mapped.billingUrl } : {}),
      });
    }
  });

  // In-memory cache for Cacilda's tutorial TTS WAV clips
  const ttsAudioCache = new Map<string, { base64Audio: string; mimeType: string }>();

  // Dedicated server-side Gemini TTS endpoint (Female voice: Kore with automatic fallback on 429 quota exhaustion)
  app.post('/api/gemini/tts', async (req, res) => {
    try {
      const { text, style, voiceName = 'Kore' } = req.body || {};
      const cleanText = typeof text === 'string' ? text.trim() : '';

      if (!cleanText) {
        res.status(400).json({ error: 'Texto para narração é obrigatório.' });
        return;
      }

      const safeVoice =
        typeof voiceName === 'string' && voiceName.trim() ? voiceName.trim() : 'Kore';
      const safeStyle =
        typeof style === 'string' && style.trim()
          ? style.trim()
          : 'Warm, cheerful, articulate female Brazilian Portuguese virtual assistant';

      const cacheKey = `${safeVoice}::${safeStyle}::${cleanText}`;
      const cached = ttsAudioCache.get(cacheKey);
      if (cached) {
        res.json({
          base64Audio: cached.base64Audio,
          mimeType: cached.mimeType,
          cached: true,
        });
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.json({
          fallbackWebSpeech: true,
          text: cleanText,
          message: 'GEMINI_API_KEY não configurada. Utilizando síntese nativa do navegador.',
        });
        return;
      }

      const aiBeta = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        apiVersion: 'v1beta',
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      // Try primary model (gemini-3.8-flash-lite-tts) or fallback model (gemini-3.8-flash-tts)
      let base64Audio: string | undefined;
      let mimeType = 'audio/wav';
      const attemptErrors: string[] = [];

      for (const modelCandidate of ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']) {
        // 1) Try standard generateContent TTS on v1beta (required for speechConfig)
        try {
          const response = await aiBeta.models.generateContent({
            model: modelCandidate,
            contents: [
              {
                role: 'user',
                parts: [
                  {
                    text: cleanText,
                  },
                ],
              },
            ],
            config: {
              responseModalities: ['AUDIO'],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: safeVoice },
                },
              },
            },
          });

          const inlineAudio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData;
          if (inlineAudio?.data) {
            base64Audio = inlineAudio.data;
            mimeType = inlineAudio.mimeType || 'audio/wav';
            break;
          }
          attemptErrors.push(`${modelCandidate} generateContent: empty inlineData`);
        } catch (candidateErr: any) {
          const msg = `${modelCandidate} generateContent: ${candidateErr?.status || ''} ${String(candidateErr?.message || candidateErr).slice(0, 180)}`;
          attemptErrors.push(msg);
          console.warn('[Gemini TTS]', msg);
        }

        // 2) Try v1beta interactions.create TTS
        try {
          const interaction: any = await aiBeta.interactions.create({
            model: modelCandidate,
            input: [
              {
                type: 'text',
                text: cleanText,
                annotations: [
                  {
                    type: 'speech_metadata',
                    style: safeStyle,
                  },
                ],
              },
            ],
            response_format: { type: 'audio' },
            generation_config: {
              speech_config: [
                {
                  language: 'pt-BR',
                  voice: safeVoice,
                },
              ],
            },
            store: false,
          } as any);

          if (interaction?.output_audio?.data) {
            base64Audio = interaction.output_audio.data;
            mimeType = interaction.output_audio.mime_type || 'audio/wav';
            break;
          }
          attemptErrors.push(`${modelCandidate} interactions: empty output_audio`);
        } catch (interErr: any) {
          const msg = `${modelCandidate} interactions: ${interErr?.status || ''} ${String(interErr?.message || interErr).slice(0, 180)}`;
          attemptErrors.push(msg);
          console.warn('[Gemini TTS]', msg);
        }
      }

      if (base64Audio) {
        if (ttsAudioCache.size >= 80) {
          const oldestKey = ttsAudioCache.keys().next().value;
          if (oldestKey) ttsAudioCache.delete(oldestKey);
        }
        ttsAudioCache.set(cacheKey, { base64Audio, mimeType });
        recordRealGeminiUsage('ttsNarration');
        res.json({ base64Audio, mimeType, cached: false });
        return;
      }

      const upstreamErrMsg = attemptErrors.join(' | ') || 'Erro desconhecido';
      const creditsDepleted = /402|prepayment credits are depleted/i.test(upstreamErrMsg);
      const isQuotaErr =
        creditsDepleted ||
        /429|rate limit|too_many_requests|resource_exhausted|quota/i.test(upstreamErrMsg);

      console.warn(
        '[Gemini TTS] Acionando fallback para sintetizador Web Speech:',
        upstreamErrMsg
      );

      res.json({
        fallbackWebSpeech: true,
        creditsDepleted,
        rateLimited: isQuotaErr,
        upstreamError: upstreamErrMsg.slice(0, 600),
        text: cleanText,
        voiceName: safeVoice,
        message: creditsDepleted
          ? 'Os créditos pré-pagos da API Gemini estão esgotados no projeto (402). Usando voz local do navegador até a recarga.'
          : isQuotaErr
          ? 'Cota/limite de uso da API Gemini atingido no momento. Usando voz local do navegador.'
          : 'Não foi possível gerar áudio neural no momento. Usando voz local do navegador.',
      });
    } catch (error: any) {
      console.warn('[Gemini TTS] Fallback seguro acionado:', error?.message || error);
      res.json({
        fallbackWebSpeech: true,
        upstreamError: String(error?.message || error).slice(0, 300),
        text: typeof req.body?.text === 'string' ? req.body.text : '',
        message: 'Sintetizador nativo acionado.',
      });
    }
  });

  // Dedicated AI Local Trends Dashboard endpoint for Brazil monthly search volume & Growth Opportunities
  app.post('/api/gemini/local-trends', async (req, res) => {
    try {
      const {
        businessName = 'Meu Negócio Local',
        category = 'Serviços & Comércio Local',
        neighborhood = 'Todo o Brasil',
      } = req.body || {};

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({
          code: 'MISSING_API_KEY',
          error: 'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets.',
        });
        return;
      }

      const targetLocation =
        typeof neighborhood === 'string' && neighborhood.trim()
          ? neighborhood.trim()
          : 'Todo o Brasil';

      const prompt = `Analise o volume mensal de buscas locais no Brasil e apresente um resumo estratégico de "Oportunidades de Crescimento" (Growth Opportunities) para o seguinte negócio:
- Nome da Empresa: ${businessName}
- Categoria / Segmento: ${category}
- Cidade / Região / Bairro de Atuação: ${targetLocation}

Gere dados analíticos realistas para o mercado brasileiro (considerando polos urbanos e capitais como São Paulo, Rio de Janeiro, Belo Horizonte, Curitiba, Porto Alegre, Brasília, Salvador, Recife, Goiânia e Florianópolis, ou a região específica informada em "${targetLocation}") contendo:
1. Volume total de buscas mensais pelo segmento no mercado brasileiro/região informada, crescimento percentual (YoY), taxa média de conversão para WhatsApp e janela de horário de maior demanda.
2. Série histórica dos últimos 6 meses (Jun, Jul, Ago, Set, Out, Nov) com volume de buscas mensais ("searchVolume") e buscas com intenção imediata de contato ("highIntentSearches").
3. 4 termos de busca locais específicos para o Brasil ou para "${targetLocation}" ("topKeywords") com volume mensal exato, crescimento percentual e nível de concorrência ("Baixa", "Média" ou "Alta").
4. Resumo executivo de "Growth Opportunities" ("executiveSummary") e 3 oportunidades práticas de crescimento ("growthOpportunities") detalhando título, diagnóstico de demanda reprimida na região/Brasil, ação recomendada, impacto estimado em leads mensais e prioridade.`;

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'Você é um estrategista sênior de inteligência de mercado local e SEO no Brasil. Retorne exclusivamente JSON estruturado seguindo o schema fornecido em português do Brasil.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                businessName: { type: Type.STRING },
                category: { type: Type.STRING },
                neighborhood: { type: Type.STRING },
                totalMonthlySearches: { type: Type.INTEGER },
                yoyGrowthPercent: { type: Type.NUMBER },
                whatsappConversionRate: { type: Type.NUMBER },
                peakDemandWindow: { type: Type.STRING },
                executiveSummary: { type: Type.STRING },
                monthlySeries: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      month: { type: Type.STRING },
                      searchVolume: { type: Type.INTEGER },
                      highIntentSearches: { type: Type.INTEGER },
                    },
                  },
                },
                topKeywords: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      keyword: { type: Type.STRING },
                      monthlyVolume: { type: Type.INTEGER },
                      growthPct: { type: Type.STRING },
                      competition: { type: Type.STRING },
                    },
                  },
                },
                growthOpportunities: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      id: { type: Type.STRING },
                      title: { type: Type.STRING },
                      summary: { type: Type.STRING },
                      recommendedAction: { type: Type.STRING },
                      estimatedMonthlyLeads: { type: Type.STRING },
                      targetZone: { type: Type.STRING },
                      priority: { type: Type.STRING },
                    },
                  },
                },
              },
            },
          },
        })
      );

      const jsonText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonText);
      recordRealGeminiUsage('localTrends');
      res.json(parsed);
    } catch (error: any) {
      const mapped = parseGeminiUpstreamError(error);
      console.warn(`[Gemini API] /api/gemini/local-trends -> HTTP ${mapped.status} (${mapped.code})`);
      res.status(mapped.status).json({
        error: mapped.error,
        code: mapped.code,
        ...(mapped.billingUrl ? { billingUrl: mapped.billingUrl } : {}),
      });
    }
  });

  // Dedicated AI Smart Category Suggestion endpoint for Business Registration Form
  const DEFAULT_BUSINESS_CATEGORIES = MAIN_CATEGORY_NAMES;

  app.post('/api/gemini/suggest-categories', async (req, res) => {
    try {
      const {
        businessName = '',
        description = '',
        categories = DEFAULT_BUSINESS_CATEGORIES,
      } = req.body || {};

      const cleanDescription = String(description || '').trim();
      const cleanName = String(businessName || '').trim();

      if (cleanDescription.length < 8) {
        res.status(400).json({
          error:
            'Escreva uma descrição com pelo menos 8 caracteres para a IA sugerir a categoria ideal.',
        });
        return;
      }

      const ai = getGenAIClient();
      if (!ai) {
        res.status(503).json({
          code: 'MISSING_API_KEY',
          error:
            'GEMINI_API_KEY não configurada no servidor. Verifique Settings > Secrets ou selecione a categoria manualmente.',
        });
        return;
      }

      const allowedCategories: string[] =
        Array.isArray(categories) && categories.length > 0
          ? categories.filter(
              (c): c is string => typeof c === 'string' && c.trim().length > 0
            )
          : DEFAULT_BUSINESS_CATEGORIES;

      const categoriesWithContext = allowedCategories
        .map((c, idx) => {
          const meta = MAIN_CATEGORIES.find((m) => m.name === c);
          return meta
            ? `${idx + 1}. ${c} (${meta.shortDescription})`
            : `${idx + 1}. ${c}`;
        })
        .join('\n');

      const prompt = `Você é um classificador especialista de diretórios de negócios locais (Guiaponto).
Analise os dados do negócio abaixo e escolha a categoria principal MAIS PRECISA exclusivamente dentre as categorias permitidas listadas.

Categorias permitidas:
${categoriesWithContext}

Dados do negócio:
- Nome Fantasia: ${cleanName || 'Não informado'}
- Descrição dos serviços e diferenciais: "${cleanDescription}"

Retorne JSON estruturado com:
- primaryCategory: exatamente o nome de uma das categorias permitidas acima;
- secondaryCategories: até 2 categorias alternativas da lista permitida (diferentes da primaryCategory) caso o negócio atenda segmentos próximos;
- confidenceLabel: "Alta" se a descrição deixa o segmento evidente, ou "Média" se houver mais de uma interpretação possível;
- reasoning: justificativa objetiva em 1 frase curta em português do Brasil explicando a escolha com base na descrição;
- suggestedTags: até 4 termos de busca locais curtos relevantes para esse negócio.`;

      const response = await withGeminiRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: prompt,
          config: {
            systemInstruction:
              'Você classifica negócios locais brasileiros nas categorias oficiais do Guiaponto. Sempre retorne nomes exatos das categorias permitidas em português do Brasil.',
            thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                primaryCategory: { type: Type.STRING },
                secondaryCategories: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
                confidenceLabel: { type: Type.STRING },
                reasoning: { type: Type.STRING },
                suggestedTags: {
                  type: Type.ARRAY,
                  items: { type: Type.STRING },
                },
              },
              required: [
                'primaryCategory',
                'secondaryCategories',
                'confidenceLabel',
                'reasoning',
                'suggestedTags',
              ],
            },
          },
        })
      );

      const rawText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawText);

      const normalizeMatch = (candidate: unknown): string | null => {
        if (typeof candidate !== 'string') return null;
        const trimmed = candidate.trim().toLowerCase();
        const exact = allowedCategories.find((c) => c.toLowerCase() === trimmed);
        if (exact) return exact;
        const partial = allowedCategories.find(
          (c) =>
            c.toLowerCase().includes(trimmed) ||
            trimmed.includes(c.toLowerCase())
        );
        return partial || null;
      };

      const primaryCategory =
        normalizeMatch(parsed.primaryCategory) || allowedCategories[0];

      const secondaryCategories = Array.isArray(parsed.secondaryCategories)
        ? parsed.secondaryCategories
            .map((c: unknown) => normalizeMatch(c))
            .filter(
              (c: string | null): c is string =>
                Boolean(c) && c !== primaryCategory
            )
            .slice(0, 2)
        : [];

      const confidenceLabel =
        parsed.confidenceLabel === 'Média' ? 'Média' : 'Alta';

      const reasoning =
        typeof parsed.reasoning === 'string' && parsed.reasoning.trim()
          ? parsed.reasoning.trim()
          : `Categoria identificada com base nos serviços descritos para ${cleanName || 'o negócio'}.`;

      const suggestedTags = Array.isArray(parsed.suggestedTags)
        ? parsed.suggestedTags
            .filter(
              (t: unknown): t is string =>
                typeof t === 'string' && t.trim().length > 0
            )
            .map((t: string) => t.trim())
            .slice(0, 4)
        : [];

      recordRealGeminiUsage('smartCategories');
      res.json({
        primaryCategory,
        secondaryCategories,
        confidenceLabel,
        reasoning,
        suggestedTags,
      });
    } catch (error: any) {
      const mapped = parseGeminiUpstreamError(error);
      console.warn(`[Gemini API] /api/gemini/suggest-categories -> HTTP ${mapped.status} (${mapped.code})`);
      res.status(mapped.status).json({
        error: mapped.error,
        code: mapped.code,
        ...(mapped.billingUrl ? { billingUrl: mapped.billingUrl } : {}),
      });
    }
  });

  // In-memory store for merchant lead email notifications
  interface DispatchedOwnerEmail {
    id: string;
    businessName: string;
    ownerEmail: string;
    ccEmail?: string;
    channel:
      | 'Botão de WhatsApp'
      | 'Formulário de WhatsApp'
      | 'Formulário da Landing Page';
    leadName: string;
    leadPhone: string;
    leadEmail?: string;
    serviceOrSubject: string;
    message: string;
    couponUsed?: string;
    neighborhood?: string;
    contactDateIso: string;
    contactDateFormatted: string;
    emailSubject: string;
    emailHtmlPreview: string;
    smtpStatus: 'Entregue (250 OK)' | 'Registrado no Painel';
    dispatchedAt: string;
  }

  const dispatchedOwnerEmails: DispatchedOwnerEmail[] = [];

  app.get('/api/notifications/lead-email', async (req, res) => {
    const caller = await verifyFirebaseIdToken(req);
    if (!caller || !caller.emailVerified) {
      res.status(401).json({ error: 'Autenticação obrigatória para consultar alertas de leads.' });
      return;
    }
    const visible = caller.isAdmin
      ? dispatchedOwnerEmails
      : dispatchedOwnerEmails.filter(
          (item) =>
            caller.email &&
            String(item.ownerEmail || '').trim().toLowerCase() === caller.email
        );
    res.json({ notifications: visible });
  });

  app.post('/api/notifications/lead-email', async (req, res) => {
    try {
      const now = new Date();
      const defaultDatePart = now.toLocaleDateString('pt-BR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
      const defaultTimePart = now.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const {
        businessName = 'Empresa Parceira Guiaponto',
        ownerEmail = '',
        ccEmail = '',
        channel = 'Formulário de WhatsApp',
        leadName = 'Visitante Guiaponto',
        leadPhone = '',
        leadEmail = 'Não informado',
        serviceOrSubject = 'Contato Comercial',
        message = 'Olá! Vi sua empresa no Guiaponto e gostaria de mais informações.',
        couponUsed = '',
        neighborhood = '',
        contactDateIso = now.toISOString(),
        contactDateFormatted = `${defaultDatePart} às ${defaultTimePart}`,
      } = req.body || {};

      const nowStr = now.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
      });

      const emailSubject = `🔔 [Novo Lead via ${channel}] ${leadName} entrou em contato com ${businessName} (${contactDateFormatted})`;
      const cleanDigits = String(leadPhone).replace(/\D/g, '');
      const whatsappDirectUrl = cleanDigits
        ? `https://wa.me/${cleanDigits.startsWith('55') ? cleanDigits : `55${cleanDigits}`}`
        : '';

      const emailHtmlPreview = `Novo contato recebido na plataforma Guiaponto Brasil!
• Data e Hora do Contato: ${contactDateFormatted}
• Empresa: ${businessName} (${neighborhood})
• E-mail do Proprietário: ${ownerEmail}
• Canal de Origem: ${channel}
• Nome do Cliente: ${leadName}
• WhatsApp do Cliente: ${leadPhone}
• E-mail do Cliente: ${leadEmail || 'Não informado'}
• Serviço / Interesse: ${serviceOrSubject}
${couponUsed ? `• Cupom Aplicado: ${couponUsed}\n` : ''}• Mensagem: "${message}"
• Link Direto p/ Responder no WhatsApp: ${whatsappDirectUrl}`;

      let smtpStatus: 'Entregue (250 OK)' | 'Registrado no Painel' = 'Registrado no Painel';
      const resendApiKey = String(process.env.RESEND_API_KEY || '').trim();
      const cleanOwnerEmail = String(ownerEmail || '').trim();
      if (
        resendApiKey &&
        !resendApiKey.startsWith('your_') &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanOwnerEmail)
      ) {
        try {
          const fromEmail =
            String(process.env.RESEND_FROM_EMAIL || '').trim() ||
            'Guiaponto Brasil <onboarding@resend.dev>';
          const resendRes = await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              from: fromEmail,
              to: [cleanOwnerEmail],
              ...(ccEmail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(ccEmail).trim())
                ? { cc: [String(ccEmail).trim()] }
                : {}),
              subject: emailSubject,
              text: emailHtmlPreview,
            }),
          });
          if (resendRes.ok) {
            smtpStatus = 'Entregue (250 OK)';
          }
        } catch {
          // Keep 'Registrado no Painel' when external mail delivery fails
        }
      }

      const record: DispatchedOwnerEmail = {
        id: `email-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        businessName,
        ownerEmail: cleanOwnerEmail,
        ccEmail: ccEmail || undefined,
        channel,
        leadName,
        leadPhone,
        leadEmail,
        serviceOrSubject,
        message,
        couponUsed: couponUsed || undefined,
        neighborhood,
        contactDateIso,
        contactDateFormatted,
        emailSubject,
        emailHtmlPreview,
        smtpStatus,
        dispatchedAt: `Hoje às ${nowStr}`,
      };

      dispatchedOwnerEmails.unshift(record);
      if (dispatchedOwnerEmails.length > 50) {
        dispatchedOwnerEmails.pop();
      }

      res.json({
        success: true,
        notification: record,
      });
    } catch (error: any) {
      res.status(500).json({
        error: error?.message || 'Erro ao registrar notificação de lead.',
      });
    }
  });

  // =========================================================================
  // MERCADO PAGO GATEWAY (Checkout Pro & PIX Transparente: PIX, Cartão, Saldo MP & Boleto)
  // =========================================================================
  const MERCADOPAGO_PLAN_CATALOG = {
    premium: {
      name: 'Plano Pro',
      monthlyAmountBrl: 49.9,
      annualAmountBrl: 297.0,
      annualMonthlyEquivalentBrl: 24.75,
      trialDays: 7,
    },
    enterprise: {
      name: 'Agência',
      monthlyAmountBrl: 199.0,
      annualAmountBrl: 1788.0,
      annualMonthlyEquivalentBrl: 149.0,
      trialDays: 7,
    },
  };
  interface MercadoPagoTransactionRecord {
    id: string;
    ownerUid?: string;
    preferenceId: string;
    mpPaymentId: string;
    initPointUrl?: string | null;
    businessName: string;
    customerName: string;
    customerEmail: string;
    cnpj?: string;
    planId: 'premium' | 'enterprise';
    planName: 'Plano Pro' | 'Agência';
    billingCycle: 'annual' | 'monthly';
    paymentMethod: 'pix' | 'card' | 'account_money' | 'boleto';
    amountBrl: number;
    monthlyEquivalentBrl: number;
    discountAppliedPct: number;
    couponCode?: string;
    status: 'approved' | 'in_process' | 'rejected' | 'cancelled';
    receiptNumber: string;
    createdAt: string;
  }

  interface MercadoPagoWebhookEventRecord {
    id: string;
    topic: 'payment.created' | 'payment.updated' | 'merchant_order' | 'subscription_preapproval';
    preferenceId: string;
    mpPaymentId: string;
    businessName: string;
    planName: string;
    amountBrl: number;
    paymentMethod: string;
    httpStatus: 200;
    receivedAt: string;
  }

  const mercadoPagoTransactions: MercadoPagoTransactionRecord[] = [];

  const mercadoPagoWebhookEvents: MercadoPagoWebhookEventRecord[] = [];

  app.get('/api/mercadopago/config', async (req, res) => {
    const mpClient = getMercadoPagoClient();
    const caller = await verifyFirebaseIdToken(req);
    const isAdminCaller = Boolean(caller?.isAdmin);
    res.json({
      gatewayActive: Boolean(mpClient),
      mode: mpClient ? 'live_api' : 'unconfigured',
      sdkVersion: 'mercadopago-nodejs v2 (Checkout Pro & PIX Transparente)',
      region: 'MLB — Brasil (Nacional)',
      currency: 'BRL',
      supportedMethods: ['pix', 'card', 'account_money', 'boleto'],
      webhookEndpoint: '/api/mercadopago/webhook',
      plans: MERCADOPAGO_PLAN_CATALOG,
      transactions: isAdminCaller ? mercadoPagoTransactions : [],
      webhookEvents: isAdminCaller ? mercadoPagoWebhookEvents : [],
    });
  });

  function isValidBrazilianCnpj(value: unknown): boolean {
    const digits = String(value || '').replace(/\D/g, '');
    if (digits.length !== 14 || /^(\d)\1{13}$/.test(digits)) return false;
    const calcDigit = (base: string, weights: number[]) => {
      let sum = 0;
      for (let i = 0; i < weights.length; i++) {
        sum += Number(base[i]) * weights[i];
      }
      const rem = sum % 11;
      return rem < 2 ? 0 : 11 - rem;
    };
    const d1 = calcDigit(digits.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    const d2 = calcDigit(digits.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
    return Number(digits[12]) === d1 && Number(digits[13]) === d2;
  }

  function formatBrazilianCnpj(value: unknown): string {
    const d = String(value || '').replace(/\D/g, '').slice(0, 14);
    if (d.length !== 14) return String(value || '').trim();
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12, 14)}`;
  }

  app.post('/api/mercadopago/create-preference', async (req, res) => {
    try {
      const caller = await verifyFirebaseIdToken(req);
      if (!caller || !caller.emailVerified) {
        res.status(401).json({
          error: 'Faça login com uma conta verificada antes de iniciar uma assinatura.',
          code: 'AUTH_REQUIRED',
        });
        return;
      }

      const mpClient = getMercadoPagoClient();
      if (!mpClient) {
        res.status(503).json({
          error:
            'Gateway de pagamento em configuração. Configure MERCADOPAGO_ACCESS_TOKEN no servidor para processar pagamentos reais.',
          code: 'GATEWAY_NOT_CONFIGURED',
        });
        return;
      }

      const {
        planId = 'premium',
        billingCycle = 'annual',
        paymentMethod = 'pix',
        customerName = 'Cliente Guiaponto',
        customerEmail = caller.email,
        businessName = 'Empresa Anunciante',
        cnpj: rawCnpj = '',
        couponCode = '',
      } = req.body || {};

      if (!isValidBrazilianCnpj(rawCnpj)) {
        res.status(400).json({
          error:
            'O CNPJ válido da empresa (14 dígitos) é obrigatório para concluir a adesão ao plano de assinatura.',
        });
        return;
      }

      const cnpj = formatBrazilianCnpj(rawCnpj);

      const selectedPlan =
        planId === 'enterprise'
          ? MERCADOPAGO_PLAN_CATALOG.enterprise
          : MERCADOPAGO_PLAN_CATALOG.premium;

      const baseAmount =
        billingCycle === 'annual'
          ? selectedPlan.annualAmountBrl
          : selectedPlan.monthlyAmountBrl;

      const normalizedCoupon = String(couponCode || '')
        .trim()
        .toUpperCase();
      let extraDiscountPct = 0;
      if (normalizedCoupon === 'BRASIL50' || normalizedCoupon === 'PRO50') {
        extraDiscountPct = 15;
      } else if (
        normalizedCoupon === 'GUIA20' ||
        normalizedCoupon === 'GUIAPONTO15'
      ) {
        extraDiscountPct = 10;
      }

      const finalAmountBrl = Number(
        (baseAmount * (1 - extraDiscountPct / 100)).toFixed(2)
      );
      const monthlyEquivalentBrl =
        billingCycle === 'annual'
          ? Number((finalAmountBrl / 12).toFixed(2))
          : finalAmountBrl;

      const now = new Date();
      const timeFormatted = now.toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const appUrl =
        process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
          ? process.env.APP_URL.replace(/\/+$/, '')
          : 'http://localhost:3000';

      const preferenceApi = new Preference(mpClient);
      const externalRef = `${caller.uid}|${String(businessName).slice(0, 60)}|${planId}|${billingCycle}`;
      const createdPref = await preferenceApi.create({
        body: {
          items: [
            {
              id: `gp-${planId}-${billingCycle}`,
              title: `${selectedPlan.name} - Guiaponto Brasil (${
                billingCycle === 'annual' ? 'Anual' : 'Mensal'
              })`,
              description: `Assinatura comercial para ${businessName} (${cnpj})`,
              quantity: 1,
              currency_id: 'BRL',
              unit_price: finalAmountBrl,
            },
          ],
          payer: {
            name: customerName,
            email: customerEmail || caller.email,
          },
          back_urls: {
            success: `${appUrl}/?mp_status=approved`,
            failure: `${appUrl}/?mp_status=failure`,
            pending: `${appUrl}/?mp_status=pending`,
          },
          notification_url: `${appUrl}/api/mercadopago/webhook`,
          external_reference: externalRef,
        },
      });

      const preferenceId = createdPref?.id;
      const initPointUrl = createdPref?.init_point || createdPref?.sandbox_init_point || null;
      if (!preferenceId || !initPointUrl) {
        res.status(502).json({
          error: 'O Mercado Pago não retornou uma preferência de pagamento válida. Tente novamente.',
        });
        return;
      }

      const txRefCode = `${Date.now()}`.slice(-8);
      const transaction: MercadoPagoTransactionRecord = {
        id: `mp-tx-${Date.now()}`,
        ownerUid: caller.uid,
        preferenceId,
        mpPaymentId: preferenceId,
        initPointUrl,
        businessName,
        customerName,
        customerEmail: customerEmail || caller.email,
        cnpj,
        planId: planId === 'enterprise' ? 'enterprise' : 'premium',
        planName: selectedPlan.name as 'Plano Pro' | 'Agência',
        billingCycle: billingCycle === 'monthly' ? 'monthly' : 'annual',
        paymentMethod:
          paymentMethod === 'pix' ||
          paymentMethod === 'account_money' ||
          paymentMethod === 'boleto'
            ? paymentMethod
            : 'card',
        amountBrl: finalAmountBrl,
        monthlyEquivalentBrl,
        discountAppliedPct:
          (billingCycle === 'annual' ? 50 : 0) + extraDiscountPct,
        couponCode: normalizedCoupon || undefined,
        status: 'in_process',
        receiptNumber: `MP-${txRefCode}`,
        createdAt: `Agora (${timeFormatted})`,
      };

      mercadoPagoTransactions.unshift(transaction);
      if (mercadoPagoTransactions.length > 40) mercadoPagoTransactions.pop();

      res.json({
        success: true,
        mode: 'live_api',
        preferenceId,
        mpPaymentId: preferenceId,
        initPointUrl,
        transaction,
      });
    } catch (error: any) {
      res.status(502).json({
        error:
          error?.message ||
          'Falha ao criar preferência de pagamento no Mercado Pago.',
      });
    }
  });

  app.get('/api/mercadopago/payment-status/:preferenceId', async (req, res) => {
    const caller = await verifyFirebaseIdToken(req);
    if (!caller || !caller.emailVerified) {
      res.status(401).json({ error: 'Autenticação obrigatória.' });
      return;
    }
    const prefId = String(req.params.preferenceId || '').trim();
    const tx = mercadoPagoTransactions.find((item) => item.preferenceId === prefId);
    if (!tx) {
      res.status(404).json({ error: 'Transação não encontrada.' });
      return;
    }
    if (!caller.isAdmin && tx.ownerUid !== caller.uid) {
      res.status(403).json({ error: 'Acesso negado a esta transação.' });
      return;
    }
    res.json({
      status: tx.status,
      transaction: tx,
    });
  });

  app.post('/api/mercadopago/simulate-webhook', async (req, res) => {
    if (process.env.NODE_ENV === 'production') {
      res.status(403).json({ error: 'Simulação de webhook desabilitada em produção.' });
      return;
    }
    const caller = await verifyFirebaseIdToken(req);
    if (!caller?.isAdmin) {
      res.status(403).json({ error: 'Acesso restrito ao Administrador Master.' });
      return;
    }

    const {
      topic = 'payment.updated',
      businessName = 'Empresa Anunciante',
      planName = 'Plano Pro (Anual)',
      amountBrl = 297.0,
      paymentMethod = 'PIX Mercado Pago',
    } = req.body || {};

    const nowStr = new Date().toLocaleTimeString('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    const mpPaymentId = `${Math.floor(89000000000 + Math.random() * 999999999)}`;

    const evt: MercadoPagoWebhookEventRecord = {
      id: `mp_evt_sim_${Date.now()}`,
      topic,
      preferenceId: `sim-${Math.random().toString(36).slice(2, 10)}`,
      mpPaymentId,
      businessName,
      planName,
      amountBrl: Number(amountBrl),
      paymentMethod,
      httpStatus: 200,
      receivedAt: `Hoje às ${nowStr}`,
    };

    mercadoPagoWebhookEvents.unshift(evt);
    res.json({ success: true, webhookEvent: evt });
  });

  app.post('/api/mercadopago/webhook', async (req, res) => {
    try {
      const mpClient = getMercadoPagoClient();
      const webhookSecret = String(process.env.MERCADOPAGO_WEBHOOK_SECRET || '').trim();
      const isPlaceholderSecret = !webhookSecret || webhookSecret === 'your_mercadopago_webhook_secret';

      if (process.env.NODE_ENV === 'production' && isPlaceholderSecret) {
        res.status(503).json({ error: 'MERCADOPAGO_WEBHOOK_SECRET não configurado.' });
        return;
      }

      const body = req.body || {};
      const dataId = String(body.data?.id || req.query['data.id'] || '').trim();

      if (!isPlaceholderSecret) {
        const sigHeader = String(req.headers['x-signature'] || '');
        const requestId = String(req.headers['x-request-id'] || '');
        const parts = Object.fromEntries(
          sigHeader.split(',').map((p) => {
            const [k, v] = p.trim().split('=');
            return [k, v];
          })
        );
        if (!parts.ts || !parts.v1 || !dataId) {
          res.status(401).json({ error: 'Assinatura de webhook ausente.' });
          return;
        }
        const manifest = `id:${dataId};request-id:${requestId};ts:${parts.ts};`;
        const expected = crypto
          .createHmac('sha256', webhookSecret)
          .update(manifest)
          .digest('hex');
        const sigBuf = Buffer.from(String(parts.v1), 'hex');
        const expBuf = Buffer.from(expected, 'hex');
        if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
          res.status(401).json({ error: 'Assinatura de webhook inválida.' });
          return;
        }
      }

      if (!mpClient || !dataId) {
        res.status(200).json({ received: true, verified: false });
        return;
      }

      const paymentApi = new Payment(mpClient);
      const mpPayment = await paymentApi.get({ id: dataId });
      const mpStatus = String(mpPayment?.status || '').toLowerCase();
      const mappedStatus: MercadoPagoTransactionRecord['status'] =
        mpStatus === 'approved'
          ? 'approved'
          : mpStatus === 'rejected'
          ? 'rejected'
          : mpStatus === 'cancelled'
          ? 'cancelled'
          : 'in_process';

      const extRef = String(mpPayment?.external_reference || '');
      const [refUid, refBizName] = extRef.split('|');

      const matchedTx = mercadoPagoTransactions.find(
        (t) =>
          t.mpPaymentId === String(mpPayment.id) ||
          (refUid && t.ownerUid === refUid && t.status === 'in_process')
      );
      if (matchedTx) {
        matchedTx.mpPaymentId = String(mpPayment.id || matchedTx.mpPaymentId);
        matchedTx.status = mappedStatus;
      }

      const nowStr = new Date().toLocaleTimeString('pt-BR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      const evt: MercadoPagoWebhookEventRecord = {
        id: `mp_wh_${Date.now()}`,
        topic: (body.type || body.topic || 'payment.updated') as MercadoPagoWebhookEventRecord['topic'],
        preferenceId: matchedTx?.preferenceId || String(mpPayment.order?.id || dataId),
        mpPaymentId: String(mpPayment.id || dataId),
        businessName: matchedTx?.businessName || refBizName || 'Assinante Guiaponto',
        planName: matchedTx?.planName || 'Assinatura Guiaponto',
        amountBrl: Number(mpPayment.transaction_amount || matchedTx?.amountBrl || 0),
        paymentMethod: String(mpPayment.payment_method_id || 'Mercado Pago'),
        httpStatus: 200,
        receivedAt: `Hoje às ${nowStr}`,
      };

      mercadoPagoWebhookEvents.unshift(evt);
      if (mercadoPagoWebhookEvents.length > 40) mercadoPagoWebhookEvents.pop();
      res.status(200).json({ received: true, verified: true, event: evt });
    } catch {
      res.status(502).json({ error: 'Falha ao validar notificação no Mercado Pago.' });
    }
  });

  // Growth Tips Weekly Newsletter subscription endpoint for Business Insights
  interface GrowthNewsletterSubscriber {
    id: string;
    email: string;
    businessName: string;
    topics: string[];
    subscribedAt: string;
  }

  const growthNewsletterSubscribers: GrowthNewsletterSubscriber[] = [];

  app.get('/api/newsletter/growth-tips', async (req, res) => {
    const caller = await verifyFirebaseIdToken(req);
    if (!caller?.isAdmin) {
      res.status(403).json({ error: 'Acesso restrito ao Administrador Master.' });
      return;
    }
    res.json({
      total: growthNewsletterSubscribers.length,
      subscribers: growthNewsletterSubscribers,
    });
  });

  app.post('/api/newsletter/growth-tips', (req, res) => {
    const {
      email = '',
      businessName = '',
      topics = ['SEO Local', 'Marketing Regional', 'Conversão WhatsApp'],
    } = req.body || {};

    const normalizedEmail = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    if (!normalizedEmail || !emailRegex.test(normalizedEmail)) {
      res.status(400).json({
        error: 'Informe um endereço de e-mail válido para concluir a assinatura.',
      });
      return;
    }

    const sanitizedTopics = Array.isArray(topics)
      ? topics.filter((t) => typeof t === 'string' && t.trim().length > 0)
      : ['SEO Local', 'Marketing Regional', 'Conversão WhatsApp'];

    const existing = growthNewsletterSubscribers.find(
      (item) => item.email === normalizedEmail
    );

    if (existing) {
      existing.businessName = String(businessName).trim() || existing.businessName;
      if (sanitizedTopics.length > 0) {
        existing.topics = sanitizedTopics;
      }
      res.json({
        success: true,
        alreadySubscribed: true,
        subscriber: existing,
      });
      return;
    }

    const subscriber: GrowthNewsletterSubscriber = {
      id: `nl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      email: normalizedEmail,
      businessName: String(businessName).trim() || 'Negócio Local',
      topics:
        sanitizedTopics.length > 0
          ? sanitizedTopics
          : ['SEO Local', 'Marketing Regional', 'Conversão WhatsApp'],
      subscribedAt: new Date().toISOString(),
    };

    growthNewsletterSubscribers.unshift(subscriber);
    res.status(201).json({
      success: true,
      alreadySubscribed: false,
      subscriber,
    });
  });

  // Canonical official public domain for SEO / Sitemap / Robots (never Cloud Run preview host)
  const OFFICIAL_PUBLIC_SITE_ORIGIN = (() => {
    const envUrl = process.env.CANONICAL_SITE_URL?.trim().replace(/\/+$/, '');
    if (
      envUrl &&
      /^https?:\/\//i.test(envUrl) &&
      !envUrl.includes('.run.app') &&
      !envUrl.includes('localhost') &&
      !envUrl.includes('guiapontonovo.com.br')
    ) {
      return envUrl;
    }
    return 'https://www.guiaponto.com.br';
  })();

  // SEO Crawlability Endpoints: robots.txt & dynamic XML sitemap
  app.get('/robots.txt', (_req, res) => {
    const baseUrl = OFFICIAL_PUBLIC_SITE_ORIGIN;
    res.type('text/plain; charset=utf-8').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /?admin=true',
        '',
        `Sitemap: ${baseUrl}/sitemap.xml`,
      ].join('\n')
    );
  });

  // Cached dynamic Firestore query helper for /sitemap.xml (respects firestore.rules status == 'active')
  let cachedSitemapPayload: { xml: string; expiresAt: number; baseUrl: string } | null = null;

  async function fetchActiveFirestoreRecordsForServerSitemap(): Promise<{
    businesses: Array<{
      id: string;
      name: string;
      city: string;
      category: string;
      subcategory?: string;
      publicPath?: string;
      lastmod: string;
      featured: boolean;
    }>;
    blogSlugs: Array<{ slug: string; lastmod: string }>;
  }> {
    const today = new Date().toISOString().slice(0, 10);
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) {
      return { businesses: [], blogSlugs: [] };
    }

    const rawConfig = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
      projectId?: string;
      firestoreDatabaseId?: string;
      apiKey?: string;
    };
    const projectId = rawConfig.projectId;
    const databaseId = rawConfig.firestoreDatabaseId || '(default)';
    const apiKey = rawConfig.apiKey;

    if (!projectId || !apiKey) {
      return { businesses: [], blogSlugs: [] };
    }

    const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/${encodeURIComponent(databaseId)}/documents:runQuery?key=${encodeURIComponent(
      apiKey
    )}`;

    const extractIso = (field?: { timestampValue?: string; stringValue?: string }): string => {
      const raw = field?.timestampValue || field?.stringValue;
      if (!raw) return today;
      const parsed = new Date(raw);
      return Number.isNaN(parsed.getTime()) ? today : parsed.toISOString().slice(0, 10);
    };

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4500);

    try {
      const [bizRes, blogRes] = await Promise.all([
        fetch(queryUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'businesses' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'status' },
                  op: 'EQUAL',
                  value: { stringValue: 'active' },
                },
              },
              limit: 1000,
            },
          }),
        }),
        fetch(queryUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'blogArticles' }],
              limit: 200,
            },
          }),
        }).catch(() => null),
      ]);

      const businesses: Array<{
        id: string;
        name: string;
        city: string;
        category: string;
        subcategory?: string;
        publicPath?: string;
        lastmod: string;
        featured: boolean;
      }> = [];
      if (bizRes.ok) {
        const rows = (await bizRes.json()) as Array<{
          document?: {
            name?: string;
            updateTime?: string;
            fields?: Record<string, { stringValue?: string; booleanValue?: boolean; timestampValue?: string }>;
          };
        }>;
        for (const row of rows) {
          const docName = row.document?.name;
          if (!docName) continue;
          const id = docName.split('/').pop();
          if (!id) continue;
          const fields = row.document?.fields || {};
          if (fields.verified?.booleanValue !== true) continue;
          const lastmod = extractIso(
            fields.updatedAt ||
              fields.createdAt ||
              (row.document?.updateTime ? { timestampValue: row.document.updateTime } : undefined)
          );
          businesses.push({
            id,
            name: fields.name?.stringValue?.trim() || '',
            city: fields.city?.stringValue?.trim() || 'Brasil',
            category: fields.category?.stringValue?.trim() || 'negocios',
            subcategory: fields.subcategory?.stringValue?.trim(),
            publicPath: fields.publicPath?.stringValue?.trim(),
            lastmod,
            featured: Boolean(fields.featured?.booleanValue),
          });
        }
      }

      const blogSlugs: Array<{ slug: string; lastmod: string }> = [];
      if (blogRes && blogRes.ok) {
        const rows = (await blogRes.json()) as Array<{
          document?: {
            name?: string;
            updateTime?: string;
            fields?: Record<string, { stringValue?: string; timestampValue?: string }>;
          };
        }>;
        for (const row of rows) {
          const docName = row.document?.name;
          if (!docName) continue;
          const docId = docName.split('/').pop();
          const fields = row.document?.fields || {};
          const slug = fields.slug?.stringValue?.trim() || docId;
          if (!slug) continue;
          blogSlugs.push({
            slug,
            lastmod: extractIso(
              fields.updatedAt ||
                fields.createdAt ||
                (row.document?.updateTime ? { timestampValue: row.document.updateTime } : undefined)
            ),
          });
        }
      }

      return { businesses, blogSlugs };
    } catch (err) {
      console.warn('Dynamic sitemap Firestore fetch warning (using baseline fallback):', err);
      return { businesses: [], blogSlugs: [] };
    } finally {
      clearTimeout(timeout);
    }
  }

  app.get('/sitemap.xml', async (req, res) => {
    // Always use official public Guiaponto domain (never Cloud Run .run.app preview URLs)
    const baseUrl = OFFICIAL_PUBLIC_SITE_ORIGIN;
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    if (
      !forceRefresh &&
      cachedSitemapPayload &&
      cachedSitemapPayload.baseUrl === baseUrl &&
      Date.now() < cachedSitemapPayload.expiresAt
    ) {
      res.setHeader('Cache-Control', 'public, max-age=60');
      res.type('application/xml; charset=utf-8').send(cachedSitemapPayload.xml);
      return;
    }

    const today = new Date().toISOString().slice(0, 10);
    const { businesses: activeFirestoreBusinesses, blogSlugs } =
      await fetchActiveFirestoreRecordsForServerSitemap();

    const staticRoutes = [
      { loc: `${baseUrl}/`, lastmod: today, changefreq: 'daily', priority: '1.0' },
      { loc: `${baseUrl}/?view=vitrine`, lastmod: today, changefreq: 'daily', priority: '0.9' },
      { loc: `${baseUrl}/?blog=Todos`, lastmod: today, changefreq: 'weekly', priority: '0.8' },
      { loc: `${baseUrl}/?blog=${encodeURIComponent('SEO Local')}`, lastmod: today, changefreq: 'weekly', priority: '0.7' },
      { loc: `${baseUrl}/?blog=${encodeURIComponent('Marketing')}`, lastmod: today, changefreq: 'weekly', priority: '0.7' },
      { loc: `${baseUrl}/?blog=${encodeURIComponent('Crescimento Digital')}`, lastmod: today, changefreq: 'weekly', priority: '0.7' },
    ];

    const seenBusinessIds = new Set<string>();
    const seenPaths = new Set<string>();
    const businessRoutes: Array<{ loc: string; lastmod: string; changefreq: string; priority: string }> = [];

    for (const biz of activeFirestoreBusinesses) {
      if (seenBusinessIds.has(biz.id)) continue;
      seenBusinessIds.add(biz.id);
      const friendlyPath = biz.name
        ? buildFriendlyBusinessPath({
            publicPath: biz.publicPath,
            city: biz.city,
            category: biz.category,
            subcategory: biz.subcategory,
            name: biz.name,
          })
        : `/?empresa=${encodeURIComponent(biz.id)}`;
      if (seenPaths.has(friendlyPath)) continue;
      seenPaths.add(friendlyPath);
      businessRoutes.push({
        loc: `${baseUrl}${friendlyPath}`,
        lastmod: biz.lastmod,
        changefreq: 'weekly',
        priority: biz.featured ? '0.9' : '0.85',
      });
    }

    const baselineBusinessIds = Array.from({ length: 16 }, (_, idx) => `b${idx + 1}`);
    for (const id of baselineBusinessIds) {
      if (seenBusinessIds.has(id)) continue;
      seenBusinessIds.add(id);
      businessRoutes.push({
        loc: `${baseUrl}/?empresa=${encodeURIComponent(id)}`,
        lastmod: today,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }

    const categoryRoutes = MAIN_CATEGORIES.map((cat) => ({
      loc: `${baseUrl}/?categoria=${encodeURIComponent(cat.name)}`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.85',
    }));

    const subcategoryRoutes = ALL_SUBCATEGORIES.map((sub) => ({
      loc: `${baseUrl}/?categoria=${encodeURIComponent(sub.parentCategoryName)}&subcategoria=${encodeURIComponent(sub.name)}`,
      lastmod: today,
      changefreq: 'weekly',
      priority: '0.75',
    }));

    const blogRoutes = blogSlugs.map((art) => ({
      loc: `${baseUrl}/?blog=1&artigo=${encodeURIComponent(art.slug)}`,
      lastmod: art.lastmod,
      changefreq: 'monthly',
      priority: '0.75',
    }));

    const allUrls = [
      ...staticRoutes,
      ...businessRoutes,
      ...categoryRoutes,
      ...subcategoryRoutes,
      ...blogRoutes,
    ];

    const escapeXmlAttr = (val: string) =>
      val
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');

    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${allUrls
      .map(
        (entry) =>
          `  <url>\n    <loc>${escapeXmlAttr(entry.loc)}</loc>\n    <lastmod>${escapeXmlAttr(entry.lastmod)}</lastmod>\n    <changefreq>${entry.changefreq}</changefreq>\n    <priority>${entry.priority}</priority>\n  </url>`
      )
      .join('\n')}\n</urlset>`;

    cachedSitemapPayload = {
      xml,
      baseUrl,
      expiresAt: Date.now() + 60_000,
    };

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.type('application/xml; charset=utf-8').send(xml);
  });

  // =========================================================================
  // Server-Side SEO Head & Schema.org JSON-LD Injection (/?empresa= & /?categoria=)
  // Ensures Googlebot and Rich Results Test receive complete structured data
  // in the initial HTML payload before client-side hydration.
  // =========================================================================
  const SSR_DEFAULT_OG_IMAGE =
    'https://www.guiaponto.com.br/assets/aistudio/LOGO_Guiaponto_74ed481f.png';

  const ssrBusinessCache = new Map<
    string,
    { data: SchemaBusinessInput | null; expiresAt: number }
  >();

  function readFirestoreRestConfig(): {
    projectId: string;
    databaseId: string;
    apiKey: string;
  } | null {
    const configPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    try {
      const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
        apiKey?: string;
      };
      if (!raw.projectId || !raw.apiKey) return null;
      return {
        projectId: raw.projectId,
        databaseId: raw.firestoreDatabaseId || '(default)',
        apiKey: raw.apiKey,
      };
    } catch {
      return null;
    }
  }

  function parseFirestoreRestValue(field: unknown): unknown {
    if (!field || typeof field !== 'object') return undefined;
    const obj = field as Record<string, unknown>;
    if ('stringValue' in obj) return String(obj.stringValue ?? '');
    if ('booleanValue' in obj) return Boolean(obj.booleanValue);
    if ('integerValue' in obj) {
      const n = Number(obj.integerValue);
      return Number.isFinite(n) ? n : undefined;
    }
    if ('doubleValue' in obj) {
      const n = Number(obj.doubleValue);
      return Number.isFinite(n) ? n : undefined;
    }
    if ('timestampValue' in obj) return String(obj.timestampValue ?? '');
    if ('nullValue' in obj) return null;
    if ('arrayValue' in obj && obj.arrayValue && typeof obj.arrayValue === 'object') {
      const values = (obj.arrayValue as { values?: unknown[] }).values;
      return Array.isArray(values) ? values.map((v) => parseFirestoreRestValue(v)) : [];
    }
    if ('mapValue' in obj && obj.mapValue && typeof obj.mapValue === 'object') {
      const fields = (obj.mapValue as { fields?: Record<string, unknown> }).fields || {};
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(fields)) {
        out[k] = parseFirestoreRestValue(v);
      }
      return out;
    }
    return undefined;
  }

  function parseFirestoreRestDoc(
    fields?: Record<string, unknown>
  ): Record<string, unknown> {
    if (!fields) return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = parseFirestoreRestValue(v);
    }
    return out;
  }

  // =========================================================================
  // PERSISTENT SERVER REGISTRY MIRROR (.guiaponto-cache/registry.json)
  // Bridges cross-device mobile links & Admin Master even when Spark free-tier
  // Firestore daily read quota is exhausted or before cloud sync finishes.
  // =========================================================================
  interface ServerMirroredBusiness {
    id: string;
    ownerId?: string;
    name: string;
    ownerName?: string;
    document?: string;
    email?: string;
    alertEmail?: string;
    category: string;
    subcategory?: string;
    unitLabel?: string;
    publicPath?: string;
    description: string;
    city: string;
    neighborhood?: string;
    address?: string;
    cep?: string;
    uf?: string;
    logradouro?: string;
    numero?: string;
    complemento?: string;
    bairro?: string;
    whatsapp?: string;
    phone?: string;
    website?: string;
    openingHours?: string;
    image?: string;
    gallery?: string[];
    whatsappGreetingTemplate?: string;
    plan?: 'free' | 'premium' | 'enterprise';
    status?: 'draft' | 'pending_review' | 'active' | 'paused' | 'suspended';
    featured?: boolean;
    verified?: boolean;
    rating?: number;
    reviewsCount?: number;
    createdAtIso?: string;
    updatedAtIso?: string;
  }

  interface ServerMirroredAd {
    id: string;
    ownerId?: string;
    businessId?: string;
    businessName: string;
    title: string;
    category: string;
    subcategory?: string;
    price?: string;
    description?: string;
    city?: string;
    whatsapp?: string;
    website?: string;
    image?: string;
    gallery?: string[];
    status?: 'Ativo' | 'Pausado' | 'Expirado' | 'Pendente';
    featured?: boolean;
    clicks?: number;
    impressions?: number;
    createdAtLabel?: string;
    createdAtIso?: string;
    updatedAtIso?: string;
    source?: 'firestore' | 'business' | 'local';
  }

  interface ServerMirroredLandingConfig {
    businessId: string;
    heroHeadline?: string;
    heroSubtitle?: string;
    primaryCtaLabel?: string;
    responseTimeBadge?: string;
    promoEnabled: boolean;
    promoTitle?: string;
    promoDiscount?: string;
    promoCode?: string;
    promoValidity?: string;
    paymentMethodsText?: string;
    services?: Array<{
      id: string;
      name: string;
      description: string;
      price: string;
      highlight?: boolean;
    }>;
    updatedAtIso?: string;
  }

  interface PersistentRegistryFile {
    businesses: Record<string, ServerMirroredBusiness>;
    ads: Record<string, ServerMirroredAd>;
    landingConfigs: Record<string, ServerMirroredLandingConfig>;
    pathReservations: Record<string, string>;
    deletedBusinessIds: string[];
    deletedAdIds: string[];
  }

  const REGISTRY_CACHE_DIR = path.join(__dirname, '.guiaponto-cache');
  const REGISTRY_FILE_PATH = path.join(REGISTRY_CACHE_DIR, 'registry.json');

  function loadPersistentRegistry(): PersistentRegistryFile {
    try {
      if (fs.existsSync(REGISTRY_FILE_PATH)) {
        const raw = JSON.parse(fs.readFileSync(REGISTRY_FILE_PATH, 'utf8')) as Partial<PersistentRegistryFile>;
        const businesses = raw.businesses && typeof raw.businesses === 'object' ? raw.businesses : {};
        const deletedBusinessIds = Array.isArray(raw.deletedBusinessIds) ? raw.deletedBusinessIds : [];
        const deletedSet = new Set(deletedBusinessIds);
        const pathReservations: Record<string, string> =
          raw.pathReservations && typeof raw.pathReservations === 'object'
            ? { ...raw.pathReservations }
            : {};

        // Clean deleted references and backfill missing reservations deterministically
        for (const [pKey, bId] of Object.entries(pathReservations)) {
          if (!bId || deletedSet.has(bId)) {
            delete pathReservations[pKey];
          }
        }
        for (const biz of Object.values(businesses)) {
          if (!biz || !biz.id || deletedSet.has(biz.id)) continue;
          const existingOwnedPath = Object.entries(pathReservations).find(([, id]) => id === biz.id)?.[0];
          if (existingOwnedPath) {
            if (!biz.publicPath) biz.publicPath = existingOwnedPath;
            continue;
          }
          const candidates = buildCandidateBusinessPaths({
            city: biz.city,
            category: biz.category,
            subcategory: biz.subcategory,
            name: biz.name,
            unitLabel: biz.unitLabel,
            neighborhood: biz.neighborhood,
            bairro: biz.bairro,
            logradouro: biz.logradouro,
            numero: biz.numero,
            businessId: biz.id,
            preferredPublicPath: biz.publicPath,
          });
          const chosen = candidates.find((c) => !pathReservations[c] || pathReservations[c] === biz.id);
          if (chosen) {
            pathReservations[chosen] = biz.id;
            biz.publicPath = chosen;
          }
        }

        return {
          businesses,
          ads: raw.ads && typeof raw.ads === 'object' ? raw.ads : {},
          landingConfigs:
            raw.landingConfigs && typeof raw.landingConfigs === 'object' ? raw.landingConfigs : {},
          pathReservations,
          deletedBusinessIds,
          deletedAdIds: Array.isArray(raw.deletedAdIds) ? raw.deletedAdIds : [],
        };
      }
    } catch (err) {
      console.warn('[RegistryMirror] Failed to load persistent cache:', err);
    }
    return {
      businesses: {},
      ads: {},
      landingConfigs: {},
      pathReservations: {},
      deletedBusinessIds: [],
      deletedAdIds: [],
    };
  }

  const persistentRegistry: PersistentRegistryFile = loadPersistentRegistry();

  // =========================================================================
  // PERSISTENT DAILY ANALYTICS STORE (.guiaponto-cache/analytics.json)
  // Tracks real Aparições na busca, Visitas à página, and Cliques no WhatsApp
  // per businessId and Sao Paulo calendar date (YYYY-MM-DD). Zero fake seeds.
  // =========================================================================
  interface AnalyticsMetricDay {
    searchImpressions: number;
    pageVisits: number;
    whatsappClicks: number;
  }

  interface PersistentAnalyticsFile {
    byBusinessDay: Record<string, Record<string, AnalyticsMetricDay>>;
  }

  const ANALYTICS_FILE_PATH = path.join(REGISTRY_CACHE_DIR, 'analytics.json');

  function loadPersistentAnalytics(): PersistentAnalyticsFile {
    try {
      if (fs.existsSync(ANALYTICS_FILE_PATH)) {
        const raw = JSON.parse(
          fs.readFileSync(ANALYTICS_FILE_PATH, 'utf8')
        ) as Partial<PersistentAnalyticsFile>;
        if (raw && raw.byBusinessDay && typeof raw.byBusinessDay === 'object') {
          return { byBusinessDay: raw.byBusinessDay };
        }
      }
    } catch (err) {
      console.warn('[AnalyticsStore] Failed to load persistent analytics cache:', err);
    }
    return { byBusinessDay: {} };
  }

  const persistentAnalytics: PersistentAnalyticsFile = loadPersistentAnalytics();
  const analyticsDedupCache = new Map<string, number>();

  function savePersistentAnalytics(): void {
    try {
      if (!fs.existsSync(REGISTRY_CACHE_DIR)) {
        fs.mkdirSync(REGISTRY_CACHE_DIR, { recursive: true });
      }
      fs.writeFileSync(ANALYTICS_FILE_PATH, JSON.stringify(persistentAnalytics), 'utf8');
    } catch (err) {
      console.warn('[AnalyticsStore] Non-fatal write warning:', err);
    }
  }

  function getSaoPauloDateKey(date = new Date()): string {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  }

  function resolveClientIp(req: express.Request): string {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0]?.trim();
    return forwarded || req.ip || req.socket.remoteAddress || 'unknown';
  }

  async function verifyBusinessOwnershipForAnalytics(
    businessId: string,
    caller: VerifiedFirebaseCaller
  ): Promise<'allowed' | 'forbidden' | 'unavailable'> {
    if (!businessId || persistentRegistry.deletedBusinessIds.includes(businessId)) {
      return 'forbidden';
    }
    if (caller.isAdmin) {
      return 'allowed';
    }

    const mirrored = persistentRegistry.businesses[businessId];
    if (mirrored) {
      if (mirrored.ownerId && mirrored.ownerId === caller.uid) return 'allowed';
      const mirroredEmail = String(mirrored.email || mirrored.alertEmail || '').trim().toLowerCase();
      if (caller.emailVerified && caller.email && mirroredEmail === caller.email) return 'allowed';
      if (mirrored.ownerId && mirrored.ownerId !== caller.uid) return 'forbidden';
    }

    const ownedAd = Object.values(persistentRegistry.ads).some(
      (a) => a && (a.businessId === businessId || a.id === businessId) && a.ownerId === caller.uid
    );
    if (ownedAd) {
      return 'allowed';
    }

    const cfg = readFirestoreRestConfig();
    if (!cfg) {
      return mirrored ? 'forbidden' : 'unavailable';
    }

    const docUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.databaseId)}/documents/businesses/${encodeURIComponent(
      businessId
    )}?key=${encodeURIComponent(cfg.apiKey)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);
    try {
      const res = await fetch(docUrl, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${caller.idToken}`,
        },
        signal: controller.signal,
      });

      if (res.status === 403) return 'forbidden';
      if (res.status === 404) {
        return mirrored ? 'forbidden' : 'allowed';
      }
      if (!res.ok) {
        return 'unavailable';
      }

      const json = (await res.json()) as {
        fields?: Record<string, unknown>;
      };
      const parsed = parseFirestoreRestDoc(json.fields);
      const docOwnerId = String(parsed.ownerId || '').trim();
      const docEmail = String(parsed.email || parsed.alertEmail || '').trim().toLowerCase();

      if (docOwnerId && docOwnerId === caller.uid) return 'allowed';
      if (caller.emailVerified && caller.email && docEmail === caller.email) return 'allowed';
      return 'forbidden';
    } catch {
      return 'unavailable';
    } finally {
      clearTimeout(timeout);
    }
  }

  // Async promise mutex serializing exclusive URL path reservation & deletion
  let pathReservationMutex: Promise<void> = Promise.resolve();
  function withPathReservationLock<T>(task: () => Promise<T> | T): Promise<T> {
    const run = pathReservationMutex.then(() => task());
    pathReservationMutex = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  function reserveExclusivePublicPath(params: {
    businessId: string;
    city?: string;
    category?: string;
    subcategory?: string;
    name: string;
    unitLabel?: string;
    neighborhood?: string;
    bairro?: string;
    logradouro?: string;
    numero?: string;
    preferredPublicPath?: string;
    extraOccupiedPaths?: string[];
  }): string {
    const cleanId = String(params.businessId || '').trim();
    const deletedSet = new Set(persistentRegistry.deletedBusinessIds);
    const reservations = persistentRegistry.pathReservations;

    // Release any stale reservations pointing to deleted businesses
    for (const [pKey, ownerBizId] of Object.entries(reservations)) {
      if (!ownerBizId || deletedSet.has(ownerBizId)) {
        delete reservations[pKey];
      }
    }

    const candidates = buildCandidateBusinessPaths({
      city: params.city,
      category: params.category,
      subcategory: params.subcategory,
      name: params.name,
      unitLabel: params.unitLabel,
      neighborhood: params.neighborhood,
      bairro: params.bairro,
      logradouro: params.logradouro,
      numero: params.numero,
      businessId: cleanId,
      preferredPublicPath: params.preferredPublicPath,
    });

    const extraOccupied = new Set(
      (params.extraOccupiedPaths || []).map((p) => normalizePublicPath(p)).filter(Boolean)
    );

    const currentlyOwnedPath = Object.entries(reservations).find(([, bId]) => bId === cleanId)?.[0];
    const preferredNorm = normalizePublicPath(params.preferredPublicPath);
    if (
      currentlyOwnedPath &&
      (!preferredNorm || preferredNorm === currentlyOwnedPath || candidates[0] === currentlyOwnedPath)
    ) {
      return currentlyOwnedPath;
    }

    const chosen =
      candidates.find((c) => {
        const currentHolder = reservations[c];
        if (currentHolder && currentHolder !== cleanId && !deletedSet.has(currentHolder)) {
          return false;
        }
        if (extraOccupied.has(c) && currentHolder !== cleanId) {
          return false;
        }
        return true;
      }) ||
      normalizePublicPath(
        `/${slugifySegment(extractCleanCityName(params.city), 'brasil')}/${buildCategoryUrlSlug(
          params.category,
          params.subcategory
        )}/${extractCleanBusinessSlug(params.name, 'negocio')}-${slugifySegment(cleanId).slice(-8) || 'unidade'}`
      );

    if (chosen) {
      for (const [pKey, bId] of Object.entries(reservations)) {
        if (bId === cleanId && pKey !== chosen) {
          delete reservations[pKey];
        }
      }
      reservations[chosen] = cleanId;
    }

    return chosen;
  }

  function savePersistentRegistry(): void {
    try {
      if (!fs.existsSync(REGISTRY_CACHE_DIR)) {
        fs.mkdirSync(REGISTRY_CACHE_DIR, { recursive: true });
      }
      fs.writeFileSync(REGISTRY_FILE_PATH, JSON.stringify(persistentRegistry), 'utf8');
    } catch (err) {
      console.warn('[RegistryMirror] Non-fatal write warning:', err);
    }
  }

  // Timed server-side Firestore directory query cache (5 minutes TTL) to prevent Spark read exhaustion
  interface ServerDirectoryCache {
    businesses: SchemaBusinessInput[];
    ads: SchemaBusinessInput[];
    rawAds: ServerMirroredAd[];
    expiresAt: number;
  }
  let serverFirestoreDirectoryCache: ServerDirectoryCache | null = null;
  let serverFirestoreDirectoryInFlight: Promise<ServerDirectoryCache | null> | null = null;
  let serverFirestoreQuotaBlockedUntil = 0;

  async function loadCachedFirestoreDirectory(): Promise<ServerDirectoryCache | null> {
    const now = Date.now();
    if (serverFirestoreDirectoryCache && now < serverFirestoreDirectoryCache.expiresAt) {
      return serverFirestoreDirectoryCache;
    }
    if (serverFirestoreDirectoryInFlight) {
      return serverFirestoreDirectoryInFlight;
    }
    if (now < serverFirestoreQuotaBlockedUntil) {
      return serverFirestoreDirectoryCache;
    }

    const cfg = readFirestoreRestConfig();
    if (!cfg) return null;

    serverFirestoreDirectoryInFlight = (async () => {
      const baseRest = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;
      const queryUrl = `${baseRest}:runQuery?key=${encodeURIComponent(cfg.apiKey)}`;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 4000);

      try {
        const [bizRes, adsRes] = await Promise.all([
          fetch(queryUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'businesses' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'active' },
                  },
                },
                limit: 150,
              },
            }),
          }).catch(() => null),
          fetch(queryUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'ads' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'status' },
                    op: 'EQUAL',
                    value: { stringValue: 'Ativo' },
                  },
                },
                limit: 150,
              },
            }),
          }).catch(() => null),
        ]);

        if ((bizRes && bizRes.status === 429) || (adsRes && adsRes.status === 429)) {
          serverFirestoreQuotaBlockedUntil = Date.now() + 5 * 60_000;
          return serverFirestoreDirectoryCache;
        }

        const businesses: SchemaBusinessInput[] = [];
        const ads: SchemaBusinessInput[] = [];
        const rawAds: ServerMirroredAd[] = [];

        if (bizRes && bizRes.ok) {
          const rows = (await bizRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, unknown> };
          }>;
          for (const row of rows) {
            if (!row.document?.fields || !row.document.name) continue;
            const docId = row.document.name.split('/').pop() || '';
            const d = parseFirestoreRestDoc(row.document.fields);
            if (d.verified !== true) continue;
            const name = String(d.name || '').trim();
            if (!name) continue;
            const city = String(d.city || 'Brasil').trim();
            const category = normalizeCategoryName(
              String(d.category || ''),
              'Serviços Profissionais & B2B'
            );
            const subcategory = d.subcategory ? String(d.subcategory).trim() : undefined;
            businesses.push({
              id: docId,
              name,
              category,
              subcategory,
              unitLabel: typeof d.unitLabel === 'string' ? d.unitLabel.trim() || undefined : undefined,
              publicPath: typeof d.publicPath === 'string' ? d.publicPath.trim() || undefined : undefined,
              description: String(d.description || `${name} em ${cleanCityName(city)}.`).trim(),
              city,
              state: extractStateUf(
                typeof d.uf === 'string' && d.uf ? d.uf : typeof d.state === 'string' ? d.state : undefined,
                city,
                String(d.address || '')
              ),
              neighborhood: d.neighborhood ? String(d.neighborhood).trim() : d.bairro ? String(d.bairro).trim() : undefined,
              address: d.address ? String(d.address).trim() : undefined,
              postalCode: typeof d.cep === 'string' ? d.cep.trim() || undefined : typeof d.postalCode === 'string' ? d.postalCode.trim() || undefined : undefined,
              whatsapp: d.whatsapp ? String(d.whatsapp).trim() : undefined,
              phone: d.phone ? String(d.phone).trim() : undefined,
              website: typeof d.website === 'string' ? d.website.trim() || undefined : undefined,
              openingHours: d.openingHours ? String(d.openingHours).trim() : undefined,
              image:
                typeof d.image === 'string' && /^(https?:\/\/|data:image\/)/i.test(d.image)
                  ? d.image
                  : undefined,
              rating: Number(d.rating) || 0,
              reviewsCount: Number(d.reviewsCount) || 0,
            });
          }
        }

        if (adsRes && adsRes.ok) {
          const rows = (await adsRes.json()) as Array<{
            document?: { name?: string; fields?: Record<string, unknown> };
          }>;
          for (const row of rows) {
            if (!row.document?.fields || !row.document.name) continue;
            const docId = row.document.name.split('/').pop() || '';
            const d = parseFirestoreRestDoc(row.document.fields);
            const name = String(d.businessName || d.title || '').trim();
            const title = String(d.title || name).trim();
            if (!name) continue;
            const city = String(d.city || 'Brasil').trim();
            const category = normalizeCategoryName(
              String(d.category || ''),
              'Serviços Profissionais & B2B'
            );
            const subcategory = d.subcategory ? String(d.subcategory).trim() : undefined;
            const bizId =
              typeof d.businessId === 'string' && d.businessId.trim() ? d.businessId.trim() : docId;
            ads.push({
              id: bizId,
              name,
              category,
              subcategory,
              description: String(d.description || `${name} em ${cleanCityName(city)}.`).trim(),
              city,
              state: extractStateUf(undefined, city, ''),
              whatsapp: d.whatsapp ? String(d.whatsapp).trim() : undefined,
              website: typeof d.website === 'string' ? d.website.trim() || undefined : undefined,
              image:
                typeof d.image === 'string' && /^(https?:\/\/|data:image\/)/i.test(d.image)
                  ? d.image
                  : undefined,
              rating: 0,
              reviewsCount: 0,
            });
            rawAds.push({
              id: docId,
              ownerId: typeof d.ownerId === 'string' ? d.ownerId : undefined,
              businessId: typeof d.businessId === 'string' ? d.businessId : undefined,
              businessName: name,
              title,
              category,
              subcategory,
              price: typeof d.price === 'string' ? d.price : 'Sob Consulta',
              description: String(d.description || ''),
              city,
              whatsapp: typeof d.whatsapp === 'string' ? d.whatsapp : '',
              website: typeof d.website === 'string' ? d.website.trim() || undefined : undefined,
              image: typeof d.image === 'string' ? d.image : '',
              status: 'Ativo',
              featured: Boolean(d.featured),
              clicks: Number(d.clicks) || 0,
              impressions: Number(d.impressions) || 0,
              createdAtIso: typeof d.createdAt === 'string' ? d.createdAt : undefined,
              source: 'firestore',
            });
          }
        }

        const nextCache: ServerDirectoryCache = {
          businesses,
          ads,
          rawAds,
          expiresAt: Date.now() + 5 * 60_000,
        };
        serverFirestoreDirectoryCache = nextCache;
        return nextCache;
      } catch {
        return serverFirestoreDirectoryCache;
      } finally {
        clearTimeout(timeout);
      }
    })();

    try {
      return await serverFirestoreDirectoryInFlight;
    } finally {
      serverFirestoreDirectoryInFlight = null;
    }
  }

  function mirroredBusinessToSchemaInput(b: ServerMirroredBusiness): SchemaBusinessInput {
    const city = String(b.city || 'Brasil').trim();
    const safeImage = sanitizeImageUrlServer(b.image);
    const safeGallery = Array.isArray(b.gallery)
      ? b.gallery.map((g) => sanitizeImageUrlServer(g)).filter((g): g is string => Boolean(g))
      : undefined;
    return {
      id: b.id,
      name: b.name,
      category: normalizeCategoryName(b.category || '', 'Serviços Profissionais & B2B'),
      subcategory: b.subcategory,
      unitLabel: b.unitLabel,
      publicPath: b.publicPath,
      description: String(b.description || `${b.name} em ${cleanCityName(city)}.`).trim(),
      city,
      state: extractStateUf(b.uf, city, String(b.address || '')),
      neighborhood: b.neighborhood || b.bairro || undefined,
      address: b.address,
      postalCode: b.cep || undefined,
      whatsapp: b.whatsapp,
      phone: b.phone,
      website: sanitizeHttpUrlServer(b.website),
      openingHours: b.openingHours,
      image: safeImage,
      gallery: safeGallery,
      rating: typeof b.rating === 'number' ? b.rating : 0,
      reviewsCount: typeof b.reviewsCount === 'number' ? b.reviewsCount : 0,
    };
  }

  function getMirroredLandingConfig(businessId?: string | null): ServerMirroredLandingConfig | null {
    if (!businessId) return null;
    return persistentRegistry.landingConfigs[businessId] || null;
  }

  app.get('/api/public/registry', async (_req, res) => {
    try {
      const deletedBizSet = new Set(persistentRegistry.deletedBusinessIds);
      const deletedAdSet = new Set(persistentRegistry.deletedAdIds);
      const businesses = Object.values(persistentRegistry.businesses).filter(
        (b) => b && b.id && !deletedBizSet.has(b.id)
      );
      const ads = Object.values(persistentRegistry.ads).filter(
        (a) =>
          a &&
          a.id &&
          !deletedAdSet.has(a.id) &&
          (!a.businessId || !deletedBizSet.has(a.businessId))
      );
      res.setHeader('Cache-Control', 'no-cache');
      res.json({
        businesses,
        ads,
        landingConfigs: persistentRegistry.landingConfigs,
        deletedBusinessIds: persistentRegistry.deletedBusinessIds,
        deletedAdIds: persistentRegistry.deletedAdIds,
      });
    } catch {
      res.json({
        businesses: [],
        ads: [],
        landingConfigs: {},
        deletedBusinessIds: [],
        deletedAdIds: [],
      });
    }
  });

  app.get('/api/public/landing-config/:businessId', (req, res) => {
    const bizId = String(req.params.businessId || '').trim();
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ landingConfig: getMirroredLandingConfig(bizId) });
  });

  app.get('/api/public/keywords.xlsx', (_req, res) => {
    try {
      const buffer = buildKeywordsExcelBuffer({
        keywords: ALL_FLAT_KEYWORDS,
        categories: MAIN_CATEGORIES,
      });
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="palavras-chave-guiaponto.xlsx"'
      );
      res.setHeader('Cache-Control', 'no-cache');
      res.send(buffer);
    } catch (err) {
      console.error('[keywords.xlsx] Erro ao gerar Excel:', err);
      res.status(500).json({ error: 'Falha ao gerar planilha Excel de palavras-chave.' });
    }
  });

  app.post('/api/public/analytics/track', (req, res) => {
    try {
      const body = (req.body || {}) as {
        events?: Array<{
          businessId?: unknown;
          type?: unknown;
          contextKey?: unknown;
        }>;
      };
      const rawEvents = Array.isArray(body.events) ? body.events.slice(0, 40) : [];
      if (rawEvents.length === 0) {
        res.status(400).json({ ok: false, error: 'Nenhum evento informado.' });
        return;
      }

      const clientIp = resolveClientIp(req);
      const todayKey = getSaoPauloDateKey(new Date());
      const now = Date.now();
      if (analyticsDedupCache.size > 5000) {
        analyticsDedupCache.clear();
      }

      const deletedBizSet = new Set(persistentRegistry.deletedBusinessIds);
      let recordedCount = 0;

      for (const evt of rawEvents) {
        const cleanId = String(evt?.businessId || '').trim();
        const type = String(evt?.type || '').trim();
        const contextKey = String(evt?.contextKey || '').trim().slice(0, 120);

        if (
          !cleanId ||
          !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId) ||
          deletedBizSet.has(cleanId) ||
          cleanId.startsWith('biz-local') ||
          cleanId.startsWith('local-') ||
          cleanId.startsWith('temp-')
        ) {
          continue;
        }

        if (
          type !== 'search_impression' &&
          type !== 'page_visit' &&
          type !== 'whatsapp_click'
        ) {
          continue;
        }

        const cooldownMs =
          type === 'page_visit' ? 60_000 : type === 'search_impression' ? 20_000 : 1_500;
        const dedupKey = `${clientIp}:${type}:${cleanId}:${contextKey || 'default'}`;
        const prevTs = analyticsDedupCache.get(dedupKey);
        if (prevTs && now - prevTs < cooldownMs) {
          continue;
        }
        analyticsDedupCache.set(dedupKey, now);

        if (!persistentAnalytics.byBusinessDay[cleanId]) {
          persistentAnalytics.byBusinessDay[cleanId] = {};
        }
        if (!persistentAnalytics.byBusinessDay[cleanId][todayKey]) {
          persistentAnalytics.byBusinessDay[cleanId][todayKey] = {
            searchImpressions: 0,
            pageVisits: 0,
            whatsappClicks: 0,
          };
        }

        const dayBucket = persistentAnalytics.byBusinessDay[cleanId][todayKey];
        if (type === 'search_impression') {
          dayBucket.searchImpressions += 1;
        } else if (type === 'page_visit') {
          dayBucket.pageVisits += 1;
        } else {
          dayBucket.whatsappClicks += 1;
        }
        recordedCount += 1;
      }

      if (recordedCount > 0) {
        savePersistentAnalytics();
      }

      res.json({ ok: true, recorded: recordedCount });
    } catch {
      res.status(500).json({ ok: false, error: 'Falha ao registrar métrica.' });
    }
  });

  app.get('/api/analytics/business', async (req, res) => {
    try {
      const caller = await verifyFirebaseIdToken(req);
      if (!caller) {
        res.status(401).json({ ok: false, error: 'Autenticação obrigatória.' });
        return;
      }

      const rawIdsParam = String(req.query.businessIds || '').trim();
      const requestedIds = Array.from(
        new Set(
          rawIdsParam
            .split(',')
            .map((s) => s.trim())
            .filter((s) => /^[a-zA-Z0-9_-]{1,128}$/.test(s))
        )
      ).slice(0, 30);

      const rawPeriod = String(req.query.period || '30d').trim();
      const period: '7d' | '30d' | '6m' =
        rawPeriod === '7d' || rawPeriod === '6m' ? rawPeriod : '30d';
      const periodLabel =
        period === '7d'
          ? 'Últimos 7 dias'
          : period === '6m'
          ? 'Últimos 6 meses'
          : 'Últimos 30 dias';

      for (const bizId of requestedIds) {
        const verdict = await verifyBusinessOwnershipForAnalytics(bizId, caller);
        if (verdict === 'forbidden') {
          res.status(403).json({ ok: false, error: 'Sem permissão para consultar este negócio.' });
          return;
        }
        if (verdict === 'unavailable') {
          res.status(503).json({ ok: false, error: 'Dados indisponíveis no momento.' });
          return;
        }
      }

      const todayIso = getSaoPauloDateKey(new Date());
      const [y, m, d] = todayIso.split('-').map(Number);
      const anchor = new Date(Date.UTC(y, m - 1, d));

      const series: Array<{
        key: string;
        label: string;
        searchImpressions: number;
        pageVisits: number;
        whatsappClicks: number;
      }> = [];
      const bucketMap = new Map<
        string,
        {
          key: string;
          label: string;
          searchImpressions: number;
          pageVisits: number;
          whatsappClicks: number;
        }
      >();

      let startDate = todayIso;
      if (period === '6m') {
        const monthNames = [
          'jan',
          'fev',
          'mar',
          'abr',
          'mai',
          'jun',
          'jul',
          'ago',
          'set',
          'out',
          'nov',
          'dez',
        ];
        for (let i = 5; i >= 0; i -= 1) {
          const dt = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - i, 1));
          const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
          const label = `${monthNames[dt.getUTCMonth()]}/${String(dt.getUTCFullYear()).slice(-2)}`;
          const point = {
            key,
            label,
            searchImpressions: 0,
            pageVisits: 0,
            whatsappClicks: 0,
          };
          series.push(point);
          bucketMap.set(key, point);
        }
        startDate = `${series[0]?.key || todayIso.slice(0, 7)}-01`;
      } else {
        const days = period === '7d' ? 7 : 30;
        for (let i = days - 1; i >= 0; i -= 1) {
          const dt = new Date(anchor.getTime() - i * 86_400_000);
          const key = dt.toISOString().slice(0, 10);
          const label = `${key.slice(8, 10)}/${key.slice(5, 7)}`;
          const point = {
            key,
            label,
            searchImpressions: 0,
            pageVisits: 0,
            whatsappClicks: 0,
          };
          series.push(point);
          bucketMap.set(key, point);
        }
        startDate = series[0]?.key || todayIso;
      }

      const totals = {
        searchImpressions: 0,
        pageVisits: 0,
        whatsappClicks: 0,
      };
      const byBusiness: Record<
        string,
        {
          searchImpressions: number;
          pageVisits: number;
          whatsappClicks: number;
        }
      > = {};

      for (const bizId of requestedIds) {
        const bizTotals = {
          searchImpressions: 0,
          pageVisits: 0,
          whatsappClicks: 0,
        };
        const bizDays = persistentAnalytics.byBusinessDay[bizId] || {};
        for (const [dayKey, dayCounts] of Object.entries(bizDays)) {
          if (dayKey < startDate || dayKey > todayIso) continue;
          const bucketKey = period === '6m' ? dayKey.slice(0, 7) : dayKey;
          const targetBucket = bucketMap.get(bucketKey);
          if (!targetBucket) continue;

          const imp = Math.max(0, Number(dayCounts?.searchImpressions) || 0);
          const vis = Math.max(0, Number(dayCounts?.pageVisits) || 0);
          const wa = Math.max(0, Number(dayCounts?.whatsappClicks) || 0);

          targetBucket.searchImpressions += imp;
          targetBucket.pageVisits += vis;
          targetBucket.whatsappClicks += wa;

          bizTotals.searchImpressions += imp;
          bizTotals.pageVisits += vis;
          bizTotals.whatsappClicks += wa;

          totals.searchImpressions += imp;
          totals.pageVisits += vis;
          totals.whatsappClicks += wa;
        }
        byBusiness[bizId] = bizTotals;
      }

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        data: {
          period,
          periodLabel,
          startDate,
          endDate: todayIso,
          totals,
          byBusiness,
          series,
        },
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Dados indisponíveis no momento.' });
    }
  });

  app.post('/api/public/reserve-business-url', async (req, res) => {
    try {
      const caller = await verifyFirebaseIdToken(req);
      if (!caller || !caller.emailVerified) {
        res.status(401).json({ ok: false, error: 'Autenticação obrigatória para reservar URL.' });
        return;
      }

      const body = (req.body || {}) as {
        businessId?: string;
        name?: string;
        city?: string;
        category?: string;
        subcategory?: string;
        unitLabel?: string;
        neighborhood?: string;
        bairro?: string;
        logradouro?: string;
        numero?: string;
        preferredPublicPath?: string;
      };
      const cleanId = String(body.businessId || '').trim().slice(0, 128);
      if (!cleanId || !body.name) {
        res.status(400).json({ ok: false, error: 'businessId e name são obrigatórios.' });
        return;
      }

      const result = await withPathReservationLock(() => {
        const existing = persistentRegistry.businesses[cleanId];
        if (!caller.isAdmin && existing?.ownerId && existing.ownerId !== caller.uid) {
          return { status: 403 as const, error: 'Sem permissão para reservar URL desta unidade.' };
        }
        const publicPath = reserveExclusivePublicPath({
          businessId: cleanId,
          city: body.city || existing?.city,
          category: body.category || existing?.category,
          subcategory: body.subcategory || existing?.subcategory,
          name: body.name || existing?.name || 'negocio',
          unitLabel: body.unitLabel ?? existing?.unitLabel,
          neighborhood: body.neighborhood ?? existing?.neighborhood,
          bairro: body.bairro ?? existing?.bairro,
          logradouro: body.logradouro ?? existing?.logradouro,
          numero: body.numero ?? existing?.numero,
          preferredPublicPath: body.preferredPublicPath || existing?.publicPath,
        });
        if (existing) {
          existing.publicPath = publicPath;
        }
        savePersistentRegistry();
        return { status: 200 as const, publicPath };
      });

      if (result.status !== 200) {
        res.status(result.status).json({ ok: false, error: result.error });
        return;
      }
      res.json({ ok: true, publicPath: result.publicPath });
    } catch {
      res.status(500).json({ ok: false, error: 'Falha ao reservar URL exclusiva.' });
    }
  });

  app.post('/api/public/registry-sync', async (req, res) => {
    try {
      const caller = await verifyFirebaseIdToken(req);
      if (!caller || !caller.emailVerified) {
        res.status(401).json({ ok: false, error: 'Autenticação obrigatória para sincronizar registros.' });
        return;
      }

      const body = (req.body || {}) as {
        action?: string;
        business?: ServerMirroredBusiness;
        ad?: ServerMirroredAd;
        landingConfig?: ServerMirroredLandingConfig;
        businessId?: string;
        businessName?: string;
        adId?: string;
        allowUpdateExistingUnit?: boolean;
      };
      const action = String(body.action || '').trim();

      if (action === 'upsertBusiness' && body.business && body.business.id && body.business.name) {
        const cleanId = String(body.business.id).trim().slice(0, 128);
        const upsertResult = await withPathReservationLock(() => {
          const existing = persistentRegistry.businesses[cleanId];
          if (!caller.isAdmin && existing?.ownerId && existing.ownerId !== caller.uid) {
            return { status: 403 as const, error: 'Sem permissão para alterar esta empresa.' };
          }

          // Server-side "uma unidade = um cadastro" guard against duplicate unit creation
          if (!existing && !caller.isAdmin && !body.allowUpdateExistingUnit) {
            const deletedBizSet = new Set(persistentRegistry.deletedBusinessIds);
            const incomingNameNorm = String(body.business!.name || '')
              .normalize('NFD')
              .replace(/[\u0300-\u036f]/g, '')
              .toLowerCase()
              .trim();
            const incomingEmail = String(
              body.business!.alertEmail || body.business!.email || caller.email || ''
            )
              .toLowerCase()
              .trim();
            const incomingPhone = String(body.business!.whatsapp || '').replace(/\D/g, '');

            const duplicateBiz = Object.values(persistentRegistry.businesses).find((b) => {
              if (!b || !b.id || b.id === cleanId || deletedBizSet.has(b.id)) return false;
              const bNameNorm = String(b.name || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .trim();
              if (!incomingNameNorm || bNameNorm !== incomingNameNorm) return false;
              const bEmail = String(b.alertEmail || b.email || '').toLowerCase().trim();
              const bPhone = String(b.whatsapp || '').replace(/\D/g, '');
              const sameAccount =
                (b.ownerId && b.ownerId === caller.uid) ||
                (incomingEmail && bEmail && incomingEmail === bEmail) ||
                (incomingPhone.length >= 8 && bPhone === incomingPhone);
              if (!sameAccount) return false;
              return arePhysicalAddressesDuplicate(b, body.business!);
            });

            if (duplicateBiz) {
              return {
                status: 409 as const,
                code: 'DUPLICATE_UNIT_DETECTED',
                existingBusinessId: duplicateBiz.id,
                existingBusinessName: duplicateBiz.name,
                existingSubcategory: duplicateBiz.subcategory || duplicateBiz.category,
                existingAddress: duplicateBiz.address,
                error: 'Você já cadastrou este negócio neste endereço.',
              };
            }
          }

          const safeWebsite = sanitizeHttpUrlServer(body.business!.website);
          const safeImage = sanitizeImageUrlServer(body.business!.image);
          const safeGallery = Array.isArray(body.business!.gallery)
            ? body.business!.gallery.map((g) => sanitizeImageUrlServer(g)).filter((g): g is string => Boolean(g))
            : existing?.gallery;

          persistentRegistry.deletedBusinessIds = persistentRegistry.deletedBusinessIds.filter(
            (id) => id !== cleanId
          );

          const reservedPath = reserveExclusivePublicPath({
            businessId: cleanId,
            city: body.business!.city || existing?.city,
            category: body.business!.category || existing?.category,
            subcategory: body.business!.subcategory ?? existing?.subcategory,
            name: body.business!.name || existing?.name || 'negocio',
            unitLabel: body.business!.unitLabel ?? existing?.unitLabel,
            neighborhood: body.business!.neighborhood ?? existing?.neighborhood,
            bairro: body.business!.bairro ?? existing?.bairro,
            logradouro: body.business!.logradouro ?? existing?.logradouro,
            numero: body.business!.numero ?? existing?.numero,
            preferredPublicPath: body.business!.publicPath || existing?.publicPath,
          });

          persistentRegistry.businesses[cleanId] = {
            ...(existing || {}),
            ...body.business!,
            id: cleanId,
            ownerId: caller.isAdmin
              ? body.business!.ownerId || existing?.ownerId || caller.uid
              : caller.uid,
            publicPath: reservedPath,
            website: safeWebsite,
            image: safeImage ?? existing?.image,
            gallery: safeGallery,
            createdAtIso:
              existing?.createdAtIso ||
              body.business!.createdAtIso ||
              new Date().toISOString(),
            updatedAtIso: new Date().toISOString(),
          };
          ssrBusinessCache.clear();
          serverFirestoreDirectoryCache = null;
          savePersistentRegistry();
          return { status: 200 as const, publicPath: reservedPath };
        });

        if (upsertResult.status !== 200) {
          res.status(upsertResult.status).json({
            ok: false,
            ...(upsertResult.status === 409
              ? {
                  code: upsertResult.code,
                  existingBusinessId: upsertResult.existingBusinessId,
                  existingBusinessName: upsertResult.existingBusinessName,
                  existingSubcategory: upsertResult.existingSubcategory,
                  existingAddress: upsertResult.existingAddress,
                }
              : {}),
            error: upsertResult.error,
          });
          return;
        }
        res.json({ ok: true, id: cleanId, publicPath: upsertResult.publicPath });
        return;
      }

      if (action === 'upsertAd' && body.ad && body.ad.id && (body.ad.businessName || body.ad.title)) {
        const cleanId = String(body.ad.id).trim().slice(0, 128);
        const existing = persistentRegistry.ads[cleanId];
        if (!caller.isAdmin && existing?.ownerId && existing.ownerId !== caller.uid) {
          res.status(403).json({ ok: false, error: 'Sem permissão para alterar este anúncio.' });
          return;
        }
        const safeWebsite = sanitizeHttpUrlServer(body.ad.website);
        const safeImage = sanitizeImageUrlServer(body.ad.image);

        persistentRegistry.deletedAdIds = persistentRegistry.deletedAdIds.filter(
          (id) => id !== cleanId
        );
        persistentRegistry.ads[cleanId] = {
          ...(existing || {}),
          ...body.ad,
          id: cleanId,
          ownerId: caller.isAdmin
            ? body.ad.ownerId || existing?.ownerId || caller.uid
            : caller.uid,
          website: safeWebsite,
          image: safeImage ?? existing?.image,
          createdAtIso:
            existing?.createdAtIso ||
            body.ad.createdAtIso ||
            new Date().toISOString(),
          createdAtLabel:
            existing?.createdAtLabel ||
            body.ad.createdAtLabel ||
            'Hoje',
          updatedAtIso: new Date().toISOString(),
        };
        ssrBusinessCache.clear();
        savePersistentRegistry();
        res.json({ ok: true, id: cleanId });
        return;
      }

      if (action === 'upsertLandingConfig' && body.landingConfig && body.landingConfig.businessId) {
        const cleanBizId = String(body.landingConfig.businessId).trim().slice(0, 128);
        const ownerBiz = persistentRegistry.businesses[cleanBizId];
        if (!caller.isAdmin && ownerBiz?.ownerId && ownerBiz.ownerId !== caller.uid) {
          res.status(403).json({ ok: false, error: 'Sem permissão para alterar esta página.' });
          return;
        }
        persistentRegistry.landingConfigs[cleanBizId] = {
          ...body.landingConfig,
          businessId: cleanBizId,
          promoEnabled: Boolean(body.landingConfig.promoEnabled),
          services: Array.isArray(body.landingConfig.services)
            ? body.landingConfig.services.slice(0, 1)
            : [],
          updatedAtIso: new Date().toISOString(),
        };
        ssrBusinessCache.clear();
        savePersistentRegistry();
        res.json({ ok: true, id: cleanBizId });
        return;
      }

      if (action === 'deleteBusiness' && body.businessId) {
        const cleanId = String(body.businessId).trim().slice(0, 128);
        const delResult = await withPathReservationLock(() => {
          const existing = persistentRegistry.businesses[cleanId];
          if (!caller.isAdmin && existing?.ownerId && existing.ownerId !== caller.uid) {
            return { status: 403 as const, error: 'Sem permissão para excluir esta empresa.' };
          }
          delete persistentRegistry.businesses[cleanId];
          delete persistentRegistry.landingConfigs[cleanId];
          for (const [pKey, ownerBizId] of Object.entries(persistentRegistry.pathReservations)) {
            if (ownerBizId === cleanId) {
              delete persistentRegistry.pathReservations[pKey];
            }
          }
          if (!persistentRegistry.deletedBusinessIds.includes(cleanId)) {
            persistentRegistry.deletedBusinessIds = [
              cleanId,
              ...persistentRegistry.deletedBusinessIds,
            ].slice(0, 200);
          }
          const bizNameTarget = String(body.businessName || existing?.name || '').trim().toLowerCase();
          for (const [adKey, adVal] of Object.entries(persistentRegistry.ads)) {
            const adBizId = adVal.businessId;
            const adBizName = (adVal.businessName || '').trim().toLowerCase();
            const isLinked =
              adBizId === cleanId ||
              adKey === `ad-biz-${cleanId}` ||
              adKey === cleanId ||
              (!adBizId && bizNameTarget && adBizName === bizNameTarget);
            if (isLinked) {
              delete persistentRegistry.ads[adKey];
              if (!persistentRegistry.deletedAdIds.includes(adKey)) {
                persistentRegistry.deletedAdIds = [adKey, ...persistentRegistry.deletedAdIds].slice(
                  0,
                  300
                );
              }
            }
          }
          ssrBusinessCache.clear();
          serverFirestoreDirectoryCache = { businesses: [], ads: [], rawAds: [], expiresAt: 0 };
          savePersistentRegistry();
          return { status: 200 as const };
        });

        if (delResult.status !== 200) {
          res.status(delResult.status).json({ ok: false, error: delResult.error });
          return;
        }
        res.json({ ok: true });
        return;
      }

      if (action === 'deleteAd' && body.adId) {
        const cleanId = String(body.adId).trim().slice(0, 128);
        const existing = persistentRegistry.ads[cleanId];
        if (!caller.isAdmin && existing?.ownerId && existing.ownerId !== caller.uid) {
          res.status(403).json({ ok: false, error: 'Sem permissão para excluir este anúncio.' });
          return;
        }
        delete persistentRegistry.ads[cleanId];
        if (!persistentRegistry.deletedAdIds.includes(cleanId)) {
          persistentRegistry.deletedAdIds = [cleanId, ...persistentRegistry.deletedAdIds].slice(
            0,
            300
          );
        }
        if (body.businessId) {
          const cleanBizId = String(body.businessId).trim().slice(0, 128);
          const synKey = `ad-biz-${cleanBizId}`;
          if (persistentRegistry.ads[synKey]) {
            delete persistentRegistry.ads[synKey];
          }
          if (!persistentRegistry.deletedAdIds.includes(synKey)) {
            persistentRegistry.deletedAdIds = [synKey, ...persistentRegistry.deletedAdIds].slice(
              0,
              300
            );
          }
        }
        ssrBusinessCache.clear();
        serverFirestoreDirectoryCache = { businesses: [], ads: [], rawAds: [], expiresAt: 0 };
        savePersistentRegistry();
        res.json({ ok: true });
        return;
      }

      res.status(400).json({ ok: false, error: 'Invalid registry sync payload' });
    } catch {
      res.status(500).json({ ok: false });
    }
  });

  async function fetchFirestoreBusinessForServerSeo(
    businessId: string
  ): Promise<SchemaBusinessInput | null> {
    const cleanId = businessId.trim();
    if (!cleanId || !/^[a-zA-Z0-9_-]{1,128}$/.test(cleanId)) {
      return null;
    }

    if (persistentRegistry.deletedBusinessIds.includes(cleanId)) {
      return null;
    }

    const mirrored = persistentRegistry.businesses[cleanId];
    if (mirrored) {
      if (mirrored.status !== 'active' || mirrored.verified !== true) {
        return null;
      }
      return mirroredBusinessToSchemaInput(mirrored);
    }

    const cachedDir = serverFirestoreDirectoryCache;
    if (cachedDir) {
      const hit = cachedDir.businesses.find((b) => b.id === cleanId);
      if (hit) return hit;
    }

    const cached = ssrBusinessCache.get(cleanId);
    if (cached && Date.now() < cached.expiresAt) {
      return cached.data;
    }

    if (Date.now() < serverFirestoreQuotaBlockedUntil) {
      return null;
    }

    const cfg = readFirestoreRestConfig();
    if (!cfg) return null;

    const baseRest = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      cfg.projectId
    )}/databases/${encodeURIComponent(cfg.databaseId)}/documents`;

    const docUrl = `${baseRest}/businesses/${encodeURIComponent(
      cleanId
    )}?key=${encodeURIComponent(cfg.apiKey)}`;

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3500);

    try {
      const docRes = await fetch(docUrl, { signal: controller.signal });

      if (docRes.status === 429) {
        serverFirestoreQuotaBlockedUntil = Date.now() + 5 * 60_000;
        return null;
      }

      if (!docRes.ok) {
        ssrBusinessCache.set(cleanId, { data: null, expiresAt: Date.now() + 60_000 });
        return null;
      }

      const docJson = (await docRes.json()) as { fields?: Record<string, unknown> };
      const data = parseFirestoreRestDoc(docJson.fields);

      const status = typeof data.status === 'string' ? data.status.toLowerCase() : 'pending_review';
      if (status !== 'active' || data.verified !== true) {
        ssrBusinessCache.set(cleanId, { data: null, expiresAt: Date.now() + 60_000 });
        return null;
      }

      const name = String(
        data.name || data.businessName || data.companyName || ''
      ).trim();
      if (!name) {
        return null;
      }

      const rawServices = Array.isArray(data.popularServices)
        ? data.popularServices
        : Array.isArray(data.services)
        ? data.services
        : [];
      const services: SchemaServiceInput[] = [];
      for (const item of rawServices) {
        if (typeof item === 'string' && item.trim()) {
          services.push({ name: item.trim() });
        } else if (item && typeof item === 'object') {
          const obj = item as Record<string, unknown>;
          const srvName = String(obj.name || obj.title || '').trim();
          if (srvName) {
            services.push({
              name: srvName,
              description: obj.description ? String(obj.description).trim() : undefined,
              price: obj.price ? String(obj.price).trim() : undefined,
            });
          }
        }
      }

      const rawGallery = Array.isArray(data.gallery)
        ? data.gallery
        : Array.isArray(data.photos)
        ? data.photos
        : [];
      const gallery = rawGallery
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter((v) => /^(https?:\/\/|data:image\/)/i.test(v));

      const rawTags = Array.isArray(data.tags)
        ? data.tags
        : Array.isArray(data.keywords)
        ? data.keywords
        : [];
      const tags = rawTags
        .map((v) => (typeof v === 'string' ? v.trim() : ''))
        .filter(Boolean);

      const city = String(data.city || 'Brasil').trim();
      const address = String(data.address || '').trim();
      const stateUf = extractStateUf(
        typeof data.uf === 'string' && data.uf ? data.uf : typeof data.state === 'string' ? data.state : undefined,
        city,
        address
      );

      const rating = Number(data.rating);
      const reviewsCount = Number(data.reviewsCount);

      const latRaw = Number(data.lat ?? data.latitude);
      const lngRaw = Number(data.lng ?? data.longitude);

      const businessInput: SchemaBusinessInput = {
        id: cleanId,
        name,
        category: String(data.category || 'Serviços Profissionais').trim(),
        subcategory: data.subcategory ? String(data.subcategory).trim() : undefined,
        unitLabel: typeof data.unitLabel === 'string' ? data.unitLabel.trim() || undefined : undefined,
        publicPath: typeof data.publicPath === 'string' ? data.publicPath.trim() || undefined : undefined,
        description: String(
          data.description ||
            `${name} em ${cleanCityName(city)}. Confira horários, avaliações e atendimento direto pelo WhatsApp no Guiaponto.`
        ).trim(),
        city,
        state: stateUf,
        neighborhood: data.neighborhood ? String(data.neighborhood).trim() : data.bairro ? String(data.bairro).trim() : undefined,
        address: address || undefined,
        postalCode:
          typeof data.postalCode === 'string'
            ? data.postalCode.trim()
            : typeof data.cep === 'string'
            ? data.cep.trim()
            : undefined,
        lat: Number.isFinite(latRaw) && latRaw !== 0 ? latRaw : undefined,
        lng: Number.isFinite(lngRaw) && lngRaw !== 0 ? lngRaw : undefined,
        phone: data.phone ? String(data.phone).trim() : undefined,
        whatsapp: data.whatsapp ? String(data.whatsapp).trim() : undefined,
        email: data.alertEmail ? String(data.alertEmail).trim() : data.email ? String(data.email).trim() : undefined,
        website: data.website ? String(data.website).trim() : undefined,
        instagram: data.instagram ? String(data.instagram).trim() : undefined,
        priceLevel: data.priceLevel ? String(data.priceLevel).trim() : undefined,
        openingHours:
          typeof data.openingHours === 'string'
            ? data.openingHours.trim()
            : typeof data.hours === 'string'
            ? data.hours.trim()
            : undefined,
        closingTime: data.closingTime ? String(data.closingTime).trim() : undefined,
        image:
          typeof data.image === 'string' && /^(https?:\/\/|data:image\/)/i.test(data.image)
            ? data.image
            : typeof data.logoUrl === 'string' && /^https?:\/\//i.test(data.logoUrl)
            ? data.logoUrl
            : gallery[0],
        gallery,
        tags,
        rating: Number.isFinite(rating) ? rating : 0,
        reviewsCount: Number.isFinite(reviewsCount) ? reviewsCount : 0,
        services,
        reviews: [],
      };

      if (ssrBusinessCache.size > 500) {
        ssrBusinessCache.clear();
      }
      ssrBusinessCache.set(cleanId, {
        data: businessInput,
        expiresAt: Date.now() + 180_000,
      });
      return businessInput;
    } catch {
      return null;
    } finally {
      clearTimeout(timeout);
    }
  }

  app.get('/api/public/business-route', async (req, res) => {
    try {
      const empresaParam =
        typeof req.query.empresa === 'string' ? req.query.empresa.trim() : '';
      const citySlug =
        typeof req.query.citySlug === 'string' ? req.query.citySlug.trim() : '';
      const categorySlug =
        typeof req.query.categorySlug === 'string' ? req.query.categorySlug.trim() : '';
      const businessSlug =
        typeof req.query.businessSlug === 'string' ? req.query.businessSlug.trim() : '';

      let business: SchemaBusinessInput | null = null;
      if (empresaParam) {
        business = await fetchFirestoreBusinessForServerSeo(empresaParam);
      }
      if (!business && businessSlug) {
        business = await fetchFirestoreBusinessBySlugOrPath({
          citySlug: citySlug || undefined,
          categorySlug: categorySlug || undefined,
          businessSlug,
        });
      }
      const landingConfig = business ? getMirroredLandingConfig(business.id) : null;
      res.setHeader('Cache-Control', 'no-cache');
      res.json({ business, landingConfig });
    } catch {
      res.json({ business: null, landingConfig: null });
    }
  });

  // Server-side Free-plan 1-ad limit enforcement (authenticated & Firestore-authoritative)
  app.post('/api/ads/check-plan-limit', async (req, res) => {
    try {
      const caller = await verifyFirebaseIdToken(req);
      if (!caller || !caller.emailVerified) {
        res.status(401).json({
          allowed: false,
          error: 'Autenticação obrigatória para validar o limite de anúncios.',
        });
        return;
      }

      const { editingAdId = '' } = req.body || {};
      const cleanOwnerId = caller.uid;
      const cleanEditingId = String(editingAdId || '').trim();

      const cfg = readFirestoreRestConfig();
      if (!cfg) {
        res.json({ allowed: true, plan: 'gratuito', existingCount: 0, limit: 1 });
        return;
      }

      const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
        cfg.projectId
      )}/databases/${encodeURIComponent(cfg.databaseId)}/documents:runQuery?key=${encodeURIComponent(
        cfg.apiKey
      )}`;

      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3500);
      try {
        const authHeaders = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${caller.idToken}`,
        };

        const [bizRes, adsRes] = await Promise.all([
          fetch(queryUrl, {
            method: 'POST',
            headers: authHeaders,
            signal: controller.signal,
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'businesses' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'ownerId' },
                    op: 'EQUAL',
                    value: { stringValue: cleanOwnerId },
                  },
                },
                limit: 20,
              },
            }),
          }),
          fetch(queryUrl, {
            method: 'POST',
            headers: authHeaders,
            signal: controller.signal,
            body: JSON.stringify({
              structuredQuery: {
                from: [{ collectionId: 'ads' }],
                where: {
                  fieldFilter: {
                    field: { fieldPath: 'ownerId' },
                    op: 'EQUAL',
                    value: { stringValue: cleanOwnerId },
                  },
                },
                limit: 20,
              },
            }),
          }),
        ]);

        let authoritativePlan: 'gratuito' | 'premium' | 'enterprise' = 'gratuito';
        if (bizRes.ok) {
          const bizRows = (await bizRes.json()) as Array<{
            document?: { fields?: Record<string, unknown> };
          }>;
          for (const r of bizRows) {
            if (!r.document?.fields) continue;
            const parsed = parseFirestoreRestDoc(r.document.fields);
            const p = String(parsed.plan || '').toLowerCase();
            if (p === 'enterprise') {
              authoritativePlan = 'enterprise';
              break;
            }
            if ((p === 'premium' || p === 'pro') && authoritativePlan === 'gratuito') {
              authoritativePlan = 'premium';
            }
          }
        }

        if (authoritativePlan === 'premium' || authoritativePlan === 'enterprise') {
          res.json({ allowed: true, plan: authoritativePlan, existingCount: 0, limit: null });
          return;
        }

        let existingIds: string[] = [];
        if (adsRes.ok) {
          const rows = (await adsRes.json()) as Array<{ document?: { name?: string } }>;
          existingIds = rows
            .map((r) => r.document?.name?.split('/').pop() || '')
            .filter((id) => Boolean(id) && !persistentRegistry.deletedAdIds.includes(id));
        }

        const isEditingExisting = Boolean(cleanEditingId && existingIds.includes(cleanEditingId));
        if (!isEditingExisting && existingIds.length >= 1) {
          res.status(403).json({
            allowed: false,
            code: 'FREE_PLAN_AD_LIMIT',
            plan: 'gratuito',
            existingCount: existingIds.length,
            limit: 1,
            message:
              'O plano Grátis permite apenas 1 anúncio ativo por conta. Edite seu anúncio atual ou faça upgrade para o Plano Pro.',
          });
          return;
        }

        res.json({
          allowed: true,
          plan: 'gratuito',
          existingCount: existingIds.length,
          limit: 1,
        });
      } finally {
        clearTimeout(timeout);
      }
    } catch {
      res.json({ allowed: true, plan: 'gratuito', existingCount: 0, limit: 1 });
    }
  });

  // Resolve a public business or ad by friendly path /{cidade}/{categoria}/{slug} or legacy /anuncio/{slug}
  async function fetchFirestoreBusinessBySlugOrPath(params: {
    citySlug?: string;
    categorySlug?: string;
    businessSlug: string;
  }): Promise<SchemaBusinessInput | null> {
    const targetBizSlug = slugifySegment(params.businessSlug);
    const targetCitySlug = params.citySlug ? slugifySegment(params.citySlug) : '';
    const targetCatSlug = params.categorySlug ? slugifySegment(params.categorySlug) : '';
    if (!targetBizSlug) return null;

    const exactRequestedPath =
      targetCitySlug && targetCatSlug && targetBizSlug
        ? `/${targetCitySlug}/${targetCatSlug}/${targetBizSlug}`
        : '';

    const scoreCandidateItem = (
      docId: string,
      name: string,
      city: string,
      category: string,
      subcategory?: string,
      title?: string
    ) => {
      const nameSlug = extractCleanBusinessSlug(name);
      const fullNameSlug = slugifySegment(name);
      const titleSlug = extractCleanBusinessSlug(title);
      const idSlug = slugifySegment(docId);
      let score = 0;
      if (
        nameSlug === targetBizSlug ||
        fullNameSlug === targetBizSlug ||
        titleSlug === targetBizSlug ||
        idSlug === targetBizSlug
      ) {
        score += 100;
      } else if (
        !exactRequestedPath &&
        ((nameSlug && (nameSlug.includes(targetBizSlug) || targetBizSlug.includes(nameSlug))) ||
          (titleSlug && (titleSlug.includes(targetBizSlug) || targetBizSlug.includes(titleSlug))))
      ) {
        score += 45;
      } else {
        return 0;
      }
      if (targetCitySlug) {
        if (slugifySegment(extractCleanCityName(city)) === targetCitySlug) {
          score += 25;
        } else if (exactRequestedPath) {
          return 0;
        }
      }
      if (targetCatSlug && buildCategoryUrlSlug(category, subcategory) === targetCatSlug) {
        score += 15;
      }
      return score;
    };

    const deletedBizSet = new Set(persistentRegistry.deletedBusinessIds);
    const deletedAdSet = new Set(persistentRegistry.deletedAdIds);

    // 0. Exact exclusive publicPath match takes strict precedence
    if (exactRequestedPath) {
      const reservedId = persistentRegistry.pathReservations[exactRequestedPath];
      if (reservedId && !deletedBizSet.has(reservedId)) {
        const reservedBiz = persistentRegistry.businesses[reservedId];
        if (reservedBiz) {
          return reservedBiz.status === 'active' && reservedBiz.verified === true
            ? mirroredBusinessToSchemaInput(reservedBiz)
            : null;
        }
      }
      // Also check cached Firestore directory for exact publicPath
      const dirPreCheck = await loadCachedFirestoreDirectory();
      if (dirPreCheck) {
        const exactDirHit = dirPreCheck.businesses.find(
          (b) => !deletedBizSet.has(b.id) && normalizePublicPath(b.publicPath) === exactRequestedPath
        );
        if (exactDirHit) return exactDirHit;
      }
    }

    let bestMatch: SchemaBusinessInput | null = null;
    let bestScore = 0;

    // 1. Check persisted server mirror FIRST (zero Firestore read cost, works even when quota is exhausted)
    for (const biz of Object.values(persistentRegistry.businesses)) {
      if (!biz || !biz.id || !biz.name || deletedBizSet.has(biz.id)) continue;
      if (biz.status !== 'active' || biz.verified !== true) continue;
      const normalizedBizPath = normalizePublicPath(biz.publicPath);
      if (exactRequestedPath && normalizedBizPath) {
        if (normalizedBizPath === exactRequestedPath) {
          return mirroredBusinessToSchemaInput(biz);
        }
        continue;
      }
      const sc = scoreCandidateItem(biz.id, biz.name, biz.city, biz.category, biz.subcategory);
      if (sc > bestScore) {
        bestScore = sc;
        bestMatch = mirroredBusinessToSchemaInput(biz);
      }
    }

    for (const ad of Object.values(persistentRegistry.ads)) {
      if (
        !ad ||
        !ad.id ||
        deletedAdSet.has(ad.id) ||
        (ad.businessId && deletedBizSet.has(ad.businessId))
      ) {
        continue;
      }
      if (ad.status && ad.status !== 'Ativo') continue;
      if (ad.businessId && persistentRegistry.businesses[ad.businessId]) {
        const parentBiz = persistentRegistry.businesses[ad.businessId];
        if (parentBiz.status !== 'active' || parentBiz.verified !== true) continue;
        const parentPath = normalizePublicPath(parentBiz.publicPath);
        if (exactRequestedPath && parentPath && parentPath !== exactRequestedPath) continue;
      }
      const name = String(ad.businessName || ad.title || '').trim();
      if (!name) continue;
      const sc = scoreCandidateItem(
        ad.businessId || ad.id,
        name,
        ad.city || 'Brasil',
        ad.category,
        ad.subcategory,
        ad.title
      );
      if (sc > bestScore) {
        bestScore = sc;
        bestMatch = {
          id: ad.businessId || ad.id,
          name,
          category: normalizeCategoryName(ad.category, 'Serviços Profissionais & B2B'),
          subcategory: ad.subcategory,
          description: String(ad.description || `${name} no Guiaponto.`).trim(),
          city: ad.city || 'Brasil',
          state: extractStateUf(undefined, ad.city || 'Brasil', ''),
          whatsapp: ad.whatsapp,
          website: ad.website,
          image: ad.image,
          gallery: Array.isArray(ad.gallery) ? ad.gallery : undefined,
          rating: 0,
          reviewsCount: 0,
        };
      }
    }

    if (bestScore >= 100 && bestMatch) {
      return bestMatch;
    }

    // 2. Check cached Firestore directory (refreshes at most once every 5 minutes)
    const dirCache = await loadCachedFirestoreDirectory();
    if (dirCache) {
      for (const b of dirCache.businesses) {
        if (deletedBizSet.has(b.id)) continue;
        const normalizedDirPath = normalizePublicPath(b.publicPath);
        if (exactRequestedPath && normalizedDirPath) {
          if (normalizedDirPath === exactRequestedPath) return b;
          continue;
        }
        const sc = scoreCandidateItem(b.id, b.name, b.city, b.category, b.subcategory);
        if (sc > bestScore) {
          bestScore = sc;
          bestMatch = b;
        }
      }
      for (const adBiz of dirCache.ads) {
        if (deletedAdSet.has(adBiz.id)) continue;
        const sc = scoreCandidateItem(
          adBiz.id,
          adBiz.name,
          adBiz.city,
          adBiz.category,
          adBiz.subcategory
        );
        if (sc > bestScore) {
          bestScore = sc;
          bestMatch = adBiz;
        }
      }
    }

    return bestScore >= (exactRequestedPath ? 100 : 45) ? bestMatch : null;
  }

  function escapeHtmlContent(value: string): string {
    return value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function serializeJsonLdForHtml(payload: Record<string, unknown>): string {
    return JSON.stringify(payload)
      .replace(/<\//g, '<\\/')
      .replace(/<!--/g, '<\\!--')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function injectSsrSeoIntoHtml(
    templateHtml: string,
    seo: {
      title: string;
      description: string;
      canonicalUrl: string;
      ogType: string;
      ogImage: string;
      ogImageAlt: string;
      geoRegion?: string;
      geoPlacename?: string;
      jsonLd: Record<string, unknown>;
      ssrFallbackBodyHtml?: string;
      ssrBusinessData?: SchemaBusinessInput;
      ssrLandingConfigData?: ServerMirroredLandingConfig | null;
    }
  ): string {
    const safeTitle = escapeHtmlContent(seo.title.slice(0, 75));
    const safeDesc = escapeHtmlContent(seo.description.slice(0, 160));
    const safeCanonical = escapeHtmlContent(seo.canonicalUrl);
    const safeOgType = escapeHtmlContent(seo.ogType);
    const safeOgImage = escapeHtmlContent(seo.ogImage);
    const safeOgImageAlt = escapeHtmlContent(seo.ogImageAlt.slice(0, 120));

    let html = templateHtml;
    html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
    html = html.replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
      `<link rel="canonical" href="${safeCanonical}" />`
    );
    html = html.replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${safeOgType}" />`
    );
    html = html.replace(
      /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    );
    html = html.replace(
      /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:url" content="${safeCanonical}" />`
    );
    html = html.replace(
      /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image" content="${safeOgImage}" />`
    );
    html = html.replace(
      /<meta\s+property="og:image:alt"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:image:alt" content="${safeOgImageAlt}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    );
    html = html.replace(
      /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
      `<meta name="twitter:image" content="${safeOgImage}" />`
    );

    if (seo.geoRegion) {
      html = html.replace(
        /<meta\s+name="geo\.region"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="geo.region" content="${escapeHtmlContent(seo.geoRegion)}" />`
      );
    }
    if (seo.geoPlacename) {
      html = html.replace(
        /<meta\s+name="geo\.placename"\s+content="[^"]*"\s*\/?>/i,
        `<meta name="geo.placename" content="${escapeHtmlContent(seo.geoPlacename)}" />`
      );
    }

    const ssrBizScript = seo.ssrBusinessData
      ? `    <script id="guiaponto-ssr-business" type="application/json">${serializeJsonLdForHtml(
          seo.ssrBusinessData as unknown as Record<string, unknown>
        )}</script>\n`
      : '';
    const ssrLandingScript = seo.ssrLandingConfigData
      ? `    <script id="guiaponto-ssr-landing-config" type="application/json">${serializeJsonLdForHtml(
          seo.ssrLandingConfigData as unknown as Record<string, unknown>
        )}</script>\n`
      : '';
    const ssrScript = `    <script id="guiaponto-ssr-jsonld" type="application/ld+json">${serializeJsonLdForHtml(
      seo.jsonLd
    )}</script>\n${ssrBizScript}${ssrLandingScript}  </head>`;
    html = html.replace(/<\/head>/i, ssrScript);

    if (seo.ssrFallbackBodyHtml) {
      html = html.replace(
        /<div id="root"><\/div>/i,
        `<div id="root"></div>\n    <noscript>${seo.ssrFallbackBodyHtml}</noscript>`
      );
    }

    return html;
  }

  function renderBusinessSsrHtml(
    templateHtml: string,
    business: SchemaBusinessInput,
    baseUrl: string
  ): string {
    const normalizedBase = `${baseUrl.replace(/\/+$/, '')}/`;
    const city = cleanCityName(business.city);
    const stateUf = extractStateUf(business.state, business.city, business.address);
    const cityDisplay = stateUf ? `${city} - ${stateUf}` : city;
    const friendlyPath = buildFriendlyBusinessPath({
      publicPath: business.publicPath,
      city: business.city,
      category: business.category,
      subcategory: business.subcategory,
      name: business.name,
      unitLabel: business.unitLabel,
    });
    const canonicalUrl = `${baseUrl.replace(/\/+$/, '')}${friendlyPath}`;
    const title = `${business.name} — ${business.subcategory || business.category} em ${cityDisplay} | Guiaponto`;
    const ratingSnippet =
      business.reviewsCount &&
      business.reviewsCount > 0 &&
      business.rating &&
      business.rating >= 1 &&
      business.rating <= 5
        ? `Nota ${business.rating.toFixed(1)} (${Math.round(business.reviewsCount)} avaliações). `
        : '';
    const description = `${business.name} (${business.subcategory || business.category}) em ${
      business.neighborhood ? `${business.neighborhood}, ` : ''
    }${cityDisplay}. ${ratingSnippet}${business.description}`;

    const jsonLd = buildLocalBusinessGraphJsonLd({
      business,
      baseUrl: normalizedBase,
      canonicalUrl,
      defaultImage: SSR_DEFAULT_OG_IMAGE,
    });

    const ogImage =
      business.image && /^https?:\/\//i.test(business.image)
        ? business.image
        : SSR_DEFAULT_OG_IMAGE;

    const ssrFallbackBodyHtml = `<main><h1>${escapeHtmlContent(
      business.name
    )}</h1><p>${escapeHtmlContent(
      business.category
    )} — ${escapeHtmlContent(cityDisplay)}</p><p>${escapeHtmlContent(
      business.description
    )}</p>${
      business.whatsapp
        ? `<p>WhatsApp: ${escapeHtmlContent(business.whatsapp)}</p>`
        : ''
    }</main>`;

    return injectSsrSeoIntoHtml(templateHtml, {
      title,
      description,
      canonicalUrl,
      ogType: 'business.business',
      ogImage,
      ogImageAlt: `${business.name} — ${business.subcategory || business.category} em ${cityDisplay}`,
      geoRegion: stateUf ? `BR-${stateUf}` : 'BR',
      geoPlacename: cityDisplay,
      jsonLd,
      ssrFallbackBodyHtml,
      ssrBusinessData: business,
      ssrLandingConfigData: getMirroredLandingConfig(business.id),
    });
  }

  async function buildSsrSeoHeadHtml(
    templateHtml: string,
    req: express.Request
  ): Promise<string | null> {
    const empresaParam =
      typeof req.query.empresa === 'string' ? req.query.empresa.trim() : '';
    const categoriaParam =
      typeof req.query.categoria === 'string' ? req.query.categoria.trim() : '';
    const subcategoriaParam =
      typeof req.query.subcategoria === 'string' ? req.query.subcategoria.trim() : '';
    const cidadeParam =
      typeof req.query.cidade === 'string' ? req.query.cidade.trim() : '';
    const parsedRoute = parsePublicBusinessRoute(req.path);

    if (!empresaParam && !categoriaParam && !parsedRoute) {
      return null;
    }

    const baseUrl =
      process.env.APP_URL?.replace(/\/+$/, '') ||
      `${req.protocol}://${req.get('host') || 'www.guiaponto.com.br'}`;
    const normalizedBase = `${baseUrl}/`;

    if (parsedRoute) {
      let business: SchemaBusinessInput | null = null;
      if (empresaParam) {
        business = await fetchFirestoreBusinessForServerSeo(empresaParam);
      }
      if (!business) {
        business = await fetchFirestoreBusinessBySlugOrPath({
          citySlug: parsedRoute.citySlug,
          categorySlug: parsedRoute.categorySlug,
          businessSlug: parsedRoute.businessSlug,
        });
      }
      if (!business) {
        return null;
      }
      return renderBusinessSsrHtml(templateHtml, business, baseUrl);
    }

    if (empresaParam) {
      const business = await fetchFirestoreBusinessForServerSeo(empresaParam);
      if (!business) {
        return null;
      }
      return renderBusinessSsrHtml(templateHtml, business, baseUrl);
    }

    if (categoriaParam && categoriaParam.toLowerCase() !== 'todos') {
      const cityName = cidadeParam || 'Brasil';
      const mainCatDef = getMainCategoryByNameOrSlug(categoriaParam);
      const subDef = getSubcategoryByNameOrSlug(
        subcategoriaParam && subcategoriaParam.toLowerCase() !== 'todas'
          ? subcategoriaParam
          : undefined,
        mainCatDef?.name || categoriaParam
      );

      const effectiveCat = mainCatDef?.name || categoriaParam;
      let title = `${effectiveCat} em ${cityName} | Guiaponto`;
      let description = `Encontre empresas de ${effectiveCat} em ${cityName}. Compare serviços, horários e atendimento direto no WhatsApp pelo Guiaponto.`;

      if (subDef) {
        const resolved = resolveCategoryOrSubcategorySeo(subDef, cityName);
        title = `${resolved.title} | Guiaponto`;
        description = resolved.description;
      } else if (mainCatDef) {
        const resolved = resolveCategoryOrSubcategorySeo(mainCatDef, cityName);
        title = resolved.title;
        description = resolved.description;
      }

      const canonicalUrl = subDef
        ? `${normalizedBase}?categoria=${encodeURIComponent(
            subDef.parentCategoryName
          )}&subcategoria=${encodeURIComponent(subDef.name)}`
        : `${normalizedBase}?categoria=${encodeURIComponent(effectiveCat)}`;

      const breadcrumbItems: Array<Record<string, unknown>> = [
        { '@type': 'ListItem', position: 1, name: 'Guiaponto Brasil', item: normalizedBase },
        {
          '@type': 'ListItem',
          position: 2,
          name: subDef ? subDef.parentCategoryName : effectiveCat,
          item: `${normalizedBase}?categoria=${encodeURIComponent(
            subDef ? subDef.parentCategoryName : effectiveCat
          )}`,
        },
      ];
      if (subDef) {
        breadcrumbItems.push({
          '@type': 'ListItem',
          position: 3,
          name: subDef.name,
          item: canonicalUrl,
        });
      }

      const jsonLd: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: title.slice(0, 75),
            description: description.slice(0, 160),
            url: canonicalUrl,
            inLanguage: 'pt-BR',
          },
          {
            '@type': 'BreadcrumbList',
            itemListElement: breadcrumbItems,
          },
        ],
      };

      return injectSsrSeoIntoHtml(templateHtml, {
        title,
        description,
        canonicalUrl,
        ogType: 'website',
        ogImage: SSR_DEFAULT_OG_IMAGE,
        ogImageAlt: `${subDef ? subDef.name : effectiveCat} — Guiaponto Brasil`,
        jsonLd,
      });
    }

    return null;
  }

  // Legacy /anuncio/:slug redirect to friendly /{cidade}/{categoria}/{nome-do-negocio} (Item 11)
  app.get('/anuncio/:slug', async (req, res, next) => {
    try {
      const slug = String(req.params.slug || '').trim();
      if (slug) {
        const business = await fetchFirestoreBusinessBySlugOrPath({ businessSlug: slug });
        if (business) {
          const targetPath = buildFriendlyBusinessPath({
            publicPath: business.publicPath,
            city: business.city,
            category: business.category,
            subcategory: business.subcategory,
            name: business.name,
            unitLabel: business.unitLabel,
          });
          res.redirect(302, targetPath);
          return;
        }
      }
    } catch (err) {
      console.warn('Legacy /anuncio/:slug redirect fallback:', err);
    }
    next();
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });

    app.get(['/', '/:city/:category/:slug'], async (req, res, next) => {
      const parsedRoute = parsePublicBusinessRoute(req.path);
      if (req.path === '/' && !req.query.empresa && !req.query.categoria) {
        return next();
      }
      if (req.path !== '/' && !parsedRoute) {
        return next();
      }
      try {
        const rawHtml = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
        const injected = await buildSsrSeoHeadHtml(rawHtml, req);
        if (!injected) {
          return next();
        }
        const transformed = await vite.transformIndexHtml(req.originalUrl, injected);
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(transformed);
      } catch (err) {
        console.warn('SSR SEO dev fallback:', err);
        next();
      }
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(
      '/assets',
      express.static(path.join(distPath, 'assets'), {
        maxAge: '1y',
        immutable: true,
      })
    );

    app.get(['/', '/:city/:category/:slug'], async (req, res, next) => {
      const parsedRoute = parsePublicBusinessRoute(req.path);
      if (req.path === '/' && !req.query.empresa && !req.query.categoria) {
        return next();
      }
      if (req.path !== '/' && !parsedRoute) {
        return next();
      }
      try {
        const indexPath = path.join(distPath, 'index.html');
        if (!fs.existsSync(indexPath)) {
          return next();
        }
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const injected = await buildSsrSeoHeadHtml(rawHtml, req);
        if (!injected) {
          return next();
        }
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(injected);
      } catch (err) {
        console.warn('SSR SEO prod fallback:', err);
        next();
      }
    });

    app.use(
      express.static(distPath, {
        maxAge: '1h',
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.html')) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
