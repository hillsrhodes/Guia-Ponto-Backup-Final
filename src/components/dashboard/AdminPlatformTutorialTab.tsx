/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  GraduationCap,
  HelpCircle,
  Lock,
  MapPin,
  MessageSquareQuote,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Video,
  Wand2
} from 'lucide-react';
import { useFirebase } from '../../contexts/FirebaseContext';
import type { AdminTabId } from './MasterAdminPanelSPA';

const PROGRESS_STORAGE_KEY = 'guiaponto_admin_tutorial_checklist_v1';

interface TutorialModule {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  cadence: 'Diário' | 'Semanal' | 'Mensal' | 'Sob demanda';
  targetTab: AdminTabId;
  targetTabLabel: string;
  secondaryMerchantLabel?: string;
  icon: React.ComponentType<{ className?: string }>;
  steps: string[];
  bestPractice: string;
  warning: string;
  checklist: { id: string; label: string }[];
}

interface AdminFaqItem {
  id: string;
  question: string;
  answer: string;
}

interface CacildaPromptTemplate {
  id: string;
  niche: string;
  recommendedTone: string;
  briefing: string;
  confirmedCondition: string;
  whyItWorks: string;
}

const CACILDA_TONE_GUIDE = [
  {
    name: 'Divertida',
    hint: 'Leve, conversa de rua e humor sutil',
    bestFor: 'Lanchonetes, barbearias, pet shops, cafeterias e comércios de bairro descontraídos.'
  },
  {
    name: 'Fora do Comum',
    hint: 'Criativa, quebra-padrão e memorável',
    bestFor: 'Estúdios criativos, hamburguerias artesanais, lojas conceito e marcas que querem se diferenciar.'
  },
  {
    name: 'Tradicional',
    hint: 'Clara, respeitosa e direta ao ponto',
    bestFor: 'Clínicas médicas/odontológicas, escritórios, oficinas mecânicas e prestadores de confiança.'
  },
  {
    name: 'Impactante',
    hint: 'Oferta concreta, benefício claro e chamada forte',
    bestFor: 'Campanhas promocionais confirmadas, inaugurações, serviços sob demanda e alta conversão no WhatsApp.'
  }
] as const;

const CACILDA_PROMPT_TEMPLATES: CacildaPromptTemplate[] = [
  {
    id: 'tpl-gastronomia',
    niche: 'Restaurante / Gastronomia',
    recommendedTone: 'Divertida ou Impactante',
    briefing:
      'Pizzaria artesanal com forno a lenha no bairro Pinheiros em São Paulo. Massa de fermentação natural 48h, salão climatizado para família e retirada rápida no balcão sem taxa.',
    confirmedCondition: 'Combo família com borda recheada grátis às quartas-feiras',
    whyItWorks: 'Combina bairro + diferencial verificável + benefício imediato para quem decide onde jantar hoje.'
  },
  {
    id: 'tpl-saude',
    niche: 'Clínica / Saúde & Bem-Estar',
    recommendedTone: 'Tradicional',
    briefing:
      'Clínica odontológica no Centro de Campinas especializada em limpeza, clareamento e próteses. Atendimento com hora marcada, estacionamento próprio e avaliação explicada passo a passo.',
    confirmedCondition: 'Sob consulta (preço informado após avaliação presencial)',
    whyItWorks: 'Transmite segurança e clareza sem prometer resultados clínicos nem inventar valores.'
  },
  {
    id: 'tpl-servico',
    niche: 'Loja / Serviço Local',
    recommendedTone: 'Impactante',
    briefing:
      'Auto center no Jardim América em Ribeirão Preto com troca de óleo, alinhamento 3D e revisão de freios no mesmo dia. Orçamento transparente no WhatsApp antes de executar qualquer serviço.',
    confirmedCondition: 'Alinhamento + balanceamento a partir de R$ 119,90 (condição confirmada)',
    whyItWorks: 'Ataca a principal objeção do cliente (transparência e prazo) e incentiva o clique direto no WhatsApp.'
  }
];

const ADMIN_TUTORIAL_MODULES: TutorialModule[] = [
  {
    id: 'overview',
    number: '01',
    title: 'Visão Geral & Inteligência Regional',
    subtitle: 'Acompanhe receita recorrente (MRR), crescimento de empresas e mapa de demanda.',
    cadence: 'Diário',
    targetTab: 'overview',
    targetTabLabel: 'Abrir Visão Geral',
    icon: BarChart3,
    steps: [
      'Analise os 4 indicadores principais no topo (Empresas Ativas, MRR Total, Cliques no WhatsApp e Fila Pendente).',
      'Use o Mapa de Calor Regional para identificar bairros e cidades com alta busca e pouca oferta de negócios.',
      'Cruze dados de cliques e conversão para orientar campanhas de aquisição de novos anunciantes.'
    ],
    bestPractice:
      'Comece o dia olhando pendências de moderação e solicitações de Google Meu Negócio antes de tomar decisões comerciais.',
    warning:
      'Quedas bruscas de cliques em uma região normalmente indicam anúncios pausados, sem WhatsApp válido ou fora da categoria ideal.',
    checklist: [
      { id: 'ov-1', label: 'Revisei os 4 KPIs executivos da plataforma' },
      { id: 'ov-2', label: 'Consultei o mapa de calor para definir bairros prioritários' }
    ]
  },
  {
    id: 'businesses',
    number: '02',
    title: 'Gerenciador de Negócios & Vitrine Pública',
    subtitle: 'Cadastre, verifique, destaque ou suspenda empresas na Busca de Negócios.',
    cadence: 'Diário',
    targetTab: 'businesses',
    targetTabLabel: 'Abrir Gerenciador de Negócios',
    icon: Building2,
    steps: [
      'Use o botão "Nova Empresa" no topo do painel sempre que precisar cadastrar um parceiro diretamente.',
      'Filtre por verificação ("Pendente", "Verificado" ou "Suspenso") para manter a base sempre limpa.',
      'Ative o selo de Verificado e o destaque regional apenas para perfis completos (foto, endereço, categoria e WhatsApp funcional).',
      'Antes de aprovar, verifique se o nome da marca, descrição e cidade estão bem escritos para ranquear no Google.'
    ],
    bestPractice:
      'Empresas com descrição clara, horário atualizado e WhatsApp ativo geram até 3x mais contatos e reduzem pedidos de suporte.',
    warning:
      'Evite deixar empresas duplicadas ou com telefone inválido no ar — isso prejudica a confiança dos usuários e o SEO do diretório.',
    checklist: [
      { id: 'biz-1', label: 'Sei cadastrar uma empresa manualmente pelo botão Nova Empresa' },
      { id: 'biz-2', label: 'Sei aprovar, destacar ou suspender um anúncio existente' }
    ]
  },
  {
    id: 'subscriptions',
    number: '03',
    title: 'Faturamento, Assinaturas & Planos',
    subtitle: 'Controle planos Gratuito, Pro e Agência, cobranças e inadimplência.',
    cadence: 'Semanal',
    targetTab: 'subscriptions',
    targetTabLabel: 'Abrir Assinaturas',
    icon: CreditCard,
    steps: [
      'Acompanhe o status do gateway Mercado Pago e as faturas emitidas (PIX Instantâneo, Cartão 12x e Boleto B2B).',
      'Filtre faturas "Processando" ou "Atrasado" para acionar o lojista antes de rebaixar os benefícios do plano.',
      'Valide upgrades para Pro ou Agência garantindo que os recursos premium (destaque e cotas extras) fiquem ativos.'
    ],
    bestPractice:
      'Envie um lembrete amigável 2 dias antes do vencimento de boletos B2B para reduzir churn involuntário.',
    warning:
      'Para planos pagos com emissão fiscal, confira se os dados da empresa (incluindo CNPJ quando aplicável) estão corretos.',
    checklist: [
      { id: 'sub-1', label: 'Verifiquei o painel do gateway de pagamentos e faturas recentes' },
      { id: 'sub-2', label: 'Conheço o fluxo de acompanhamento de faturas atrasadas' }
    ]
  },
  {
    id: 'moderation',
    number: '04',
    title: 'Fila de Moderação & Auditoria IA',
    subtitle: 'Aprove novos cadastros, textos gerados por IA e avaliações de consumidores.',
    cadence: 'Diário',
    targetTab: 'moderation',
    targetTabLabel: 'Abrir Moderação',
    icon: ShieldAlert,
    steps: [
      'Revise cada item pendente distinguindo Avaliações de Clientes, Anúncios Criados com IA e Novos Cadastros.',
      'Aprove conteúdos legítimos e rejeite imediatamente spam, promessas enganosas, links suspeitos ou linguagem ofensiva.',
      'Mantenha a auditoria automática por IA ativa nas Configurações Globais para filtrar abusos antes da fila manual.'
    ],
    bestPractice:
      'Manter a fila de moderação zerada em até 24 horas aumenta a retenção de novos lojistas que acabaram de se cadastrar.',
    warning:
      'Nunca aprove avaliações com dados pessoais sensíveis de terceiros (CPF, telefone pessoal ou endereço residencial).',
    checklist: [
      { id: 'mod-1', label: 'Entendi a diferença entre moderação de avaliações, anúncios e cadastros' },
      { id: 'mod-2', label: 'Defini rotina diária para manter a fila de moderação limpa' }
    ]
  },
  {
    id: 'blog_editor',
    number: '05',
    title: 'Editor do Blog & Comunidade (Newsletter)',
    subtitle: 'Publique artigos de SEO local e capture leitores na comunidade Guiaponto.',
    cadence: 'Semanal',
    targetTab: 'blog_editor',
    targetTabLabel: 'Abrir Editor do Blog',
    icon: BookOpen,
    steps: [
      'Crie ou edite artigos no Editor do Blog definindo categoria ("SEO Local", "Marketing" ou "Crescimento Digital"), resumo e checklist prático.',
      'Preencha os campos de SEO (slug amigável, título otimizado e palavras-chave foco) para atrair tráfego orgânico do Google.',
      'Todos os artigos publicados exibem automaticamente Modo Leitura, botões de compartilhamento (WhatsApp, LinkedIn e Twitter) e o formulário de Newsletter salvo no Firestore (`blogNewsletterSignups`).'
    ],
    bestPractice:
      'Publique pelo menos 1 guia prático por semana focado em dores reais de negócios locais (ex.: mais clientes no WhatsApp, ficha no Google).',
    warning:
      'Os e-mails dos inscritos na newsletter são dados privados (PII): as regras do Firestore permitem leitura apenas ao administrador.',
    checklist: [
      { id: 'blog-1', label: 'Sei criar, editar e publicar artigos com metadados SEO' },
      { id: 'blog-2', label: 'Sei que os leads de newsletter dos artigos são salvos no Firestore com proteção PII' }
    ]
  },
  {
    id: 'video_spotlight',
    number: '06',
    title: 'Admin Video Spotlight (Comunicados Oficiais)',
    subtitle: 'Envie vídeos tutoriais e novidades direto para o painel de todos os lojistas.',
    cadence: 'Sob demanda',
    targetTab: 'video_spotlight',
    targetTabLabel: 'Abrir Video Spotlight',
    icon: Video,
    steps: [
      'Publique vídeos curtos (1 a 3 minutos) explicando novidades da plataforma, campanhas sazonais ou dicas de vendas.',
      'Use títulos objetivos e descrição clara para incentivar os lojistas a assistirem dentro do Escritório Virtual.',
      'Atualize o vídeo em destaque sempre que lançar uma funcionalidade importante ou campanha promocional.'
    ],
    bestPractice:
      'Vídeos objetivos ensinando a melhorar fotos e responder avaliações geram alto engajamento e reduzem chamados de suporte.',
    warning:
      'Verifique se o link do vídeo está público ou não listado corretamente antes de ativar a transmissão global.',
    checklist: [
      { id: 'vid-1', label: 'Sei publicar e atualizar o vídeo oficial no painel dos lojistas' }
    ]
  },
  {
    id: 'gmb_and_ai',
    number: '07',
    title: 'Google Meu Negócio & Governança Gemini IA',
    subtitle: 'Conduza pedidos de serviço assistido no Google e controle cotas de IA.',
    cadence: 'Diário',
    targetTab: 'gmb_requests',
    targetTabLabel: 'Abrir Fila Google Meu Negócio',
    icon: MapPin,
    steps: [
      'Na aba Google Meu Negócio, acompanhe o avanço de cada pedido: Solicitado → Em andamento → Aguardando verificação → Publicado.',
      'Registre notas administrativas e adicione o link oficial do Google Maps assim que o perfil for verificado.',
      'Na aba Motor Gemini IA & Cotas, monitore o consumo dos assistentes para manter custos previsíveis e boa performance.'
    ],
    bestPractice:
      'Atualizar o status do pedido de Google Meu Negócio em tempo real transmite profissionalismo ao lojista no painel dele.',
    warning:
      'Não marque um pedido como "Publicado" sem antes testar se o link do Google Maps abre corretamente.',
    checklist: [
      { id: 'gmb-1', label: 'Conheço o fluxo completo de status da fila Google Meu Negócio' },
      { id: 'gmb-2', label: 'Sei monitorar o consumo e governança na aba Motor Gemini IA' }
    ]
  },
  {
    id: 'settings_seo',
    number: '08',
    title: 'Configurações Globais, Sitemap XML & Firestore',
    subtitle: 'Ajuste limites do Plano Gratuito, sincronize categorias, gere sitemap e audite o banco.',
    cadence: 'Mensal',
    targetTab: 'settings',
    targetTabLabel: 'Abrir Configurações Globais',
    icon: Settings,
    steps: [
      'Calibre os limites do Plano Gratuito (quantidade de anúncios, cotas do Assistente de IA e Otimizador) para equilibrar aquisição e upgrade para o Pro.',
      'Sempre que adicionar novas categorias/segmentos, execute a sincronização do catálogo com o Firestore.',
      'Use o gerador de Sitemap XML dinâmico (`/sitemap.xml`) para conferir todas as empresas ativas indexadas e reenviar ao Google Search Console quando necessário.',
      'Execute o Diagnóstico de Conexão Firestore periodicamente para validar leitura, escrita autenticada e latência do banco.'
    ],
    bestPractice:
      'Após grandes ondas de novos cadastros ou artigos no blog, valide o `/sitemap.xml` para acelerar a indexação orgânica.',
    warning:
      'Alterações em permissões globais ou modo de manutenção afetam todos os lojistas imediatamente — confirme antes de salvar.',
    checklist: [
      { id: 'set-1', label: 'Sei calibrar limites do Plano Gratuito e permissões do painel' },
      { id: 'set-2', label: 'Sei gerar/baixar o sitemap.xml dinâmico e rodar o diagnóstico do Firestore' }
    ]
  },
  {
    id: 'cacilda_ai_copywriting',
    number: '09',
    title: 'Cacilda AI: Descrições Persuasivas de Anúncios',
    subtitle: 'Domine o fluxo em 2 etapas da Cacilda AI para criar anúncios locais claros, escaneáveis e de alta conversão.',
    cadence: 'Sob demanda',
    targetTab: 'ai_governance',
    targetTabLabel: 'Abrir Motor Gemini IA',
    secondaryMerchantLabel: 'Abrir Cacilda AI (Painel do Usuário)',
    icon: Wand2,
    steps: [
      'Acesse a Cacilda AI pelo Painel do Usuário na aba "Criador & Editor IA Studio" (ou clique em "Reescrever com IA" ao editar um anúncio existente).',
      'Etapa 1 — Preencha um briefing objetivo: informe o produto ou serviço presencial, a cidade/bairro atendido, o principal diferencial real e, somente se confirmado, o preço ou condição comercial.',
      'Escolha o Tom do Anúncio ideal para o segmento (Divertida, Fora do Comum, Tradicional ou Impactante) e envie a foto real do negócio antes de acionar a geração.',
      'Etapa 2 — Revise a prévia editável estruturada em H1, H2, H3 e chamada direta para WhatsApp (compatível com o plano do lojista), ajuste detalhes finais e marque a caixa de "Aprovação explícita".',
      'Publique ou salve o anúncio e clique em "Visualizar no diretório" para conferir a leitura final no cartão público e na página do negócio.'
    ],
    bestPractice:
      'Use a fórmula Oferta Concreta + Bairro/Cidade + Diferencial Verificável + Como Comprar/Agendar no WhatsApp. Quanto mais específico o briefing, menos genérica e mais persuasiva fica a copy da Cacilda.',
    warning:
      'Nunca oriente a IA a inventar preços, descontos, horários, certificações ou promessas de posição no Google. Se o valor variar, deixe o campo de preço em branco para a Cacilda apresentar "sob consulta".',
    checklist: [
      { id: 'cacilda-1', label: 'Sei montar um briefing completo (serviço, cidade/bairro, diferencial e preço real)' },
      { id: 'cacilda-2', label: 'Conheço os 4 tons da Cacilda AI e quando indicar cada um ao lojista' },
      { id: 'cacilda-3', label: 'Sei revisar a prévia H1/H2/H3, confirmar a aprovação explícita e validar em "Visualizar no diretório"' }
    ]
  }
];

const ADMIN_FAQS: AdminFaqItem[] = [
  {
    id: 'faq-1',
    question: 'Cadastrei ou aprovei uma empresa e ela ainda não aparece na Busca de Negócios. O que revisar?',
    answer:
      'Verifique na aba Gerenciador de Negócios se a empresa está Verificada (e não "Suspenso" ou "Pendente") e se a publicação do anúncio está "Ativo", se a cidade/categoria foram preenchidas corretamente e, caso use Firestore em tempo real, execute o Diagnóstico Firestore em Configurações Globais para confirmar que não há bloqueio de permissão.'
  },
  {
    id: 'faq-2',
    question: 'Como manter o Google Search Console atualizado com as novas empresas cadastradas?',
    answer:
      'A plataforma expõe automaticamente o endpoint dinâmico /sitemap.xml consultando as empresas ativas no Firestore. Em Configurações Globais você pode pré-visualizar, regenerar ou baixar o XML e conferir no Google Search Console se o endereço /sitemap.xml está enviado e sem erros.'
  },
  {
    id: 'faq-3',
    question: 'Onde ficam armazenados os e-mails cadastrados na newsletter no rodapé dos artigos do blog?',
    answer:
      'Cada inscrição feita nos artigos do blog é salva diretamente na coleção blogNewsletterSignups no Cloud Firestore com data, artigo de origem e categoria. Por segurança (LGPD/PII), visitantes comuns só podem enviar inscrições — a leitura e exportação são restritas exclusivamente à conta de administrador.'
  },
  {
    id: 'faq-4',
    question: 'Posso visualizar o Painel do Usuário (Lojista) sem deslogar da minha conta Admin?',
    answer:
      'Sim. No rodapé do menu lateral esquerdo do Painel Admin, clique em "Ir para Painel do Usuário" para testar a visão do lojista. Para voltar à administração, use o acesso administrativo ou saia da sessão pelo botão "Sair da Conta Admin" quando encerrar o uso em dispositivos compartilhados.'
  },
  {
    id: 'faq-5',
    question: 'A descrição gerada pela Cacilda AI ficou genérica demais. Como melhorar rapidamente?',
    answer:
      'Enriqueça o campo da Etapa 1 com três informações concretas: o bairro/cidade exato, o serviço carro-chefe e o motivo real pelo qual clientes escolhem o negócio (ex.: atendimento no mesmo dia, estacionamento próprio ou orçamento rápido no WhatsApp). Em seguida, teste alternar entre os tons "Tradicional" e "Impactante" e valide na prévia antes de aprovar.'
  }
];

interface AdminPlatformTutorialTabProps {
  onNavigateTab: (tab: AdminTabId) => void;
  onOpenMerchantDashboard?: () => void;
  onNotify?: (message: string) => void;
}

export function AdminPlatformTutorialTab({
  onNavigateTab,
  onOpenMerchantDashboard,
  onNotify
}: AdminPlatformTutorialTabProps) {
  const { user, isAdmin, isDevBypass } = useFirebase();
  const hasAdminClearance = isAdmin || isDevBypass;
  const [copiedTemplateId, setCopiedTemplateId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [cadenceFilter, setCadenceFilter] = useState<'Todos' | TutorialModule['cadence']>('Todos');
  const [expandedFaqId, setExpandedFaqId] = useState<string | null>('faq-1');
  const [completedSteps, setCompletedSteps] = useState<Record<string, boolean>>(() => {
    try {
      const saved = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
      return saved ? (JSON.parse(saved) as Record<string, boolean>) : {};
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(completedSteps));
    } catch {
      // Non-fatal in restricted storage environments
    }
  }, [completedSteps]);

  const allChecklistIds = useMemo(
    () => ADMIN_TUTORIAL_MODULES.flatMap((m) => m.checklist.map((item) => item.id)),
    []
  );

  const completedCount = useMemo(
    () => allChecklistIds.filter((id) => Boolean(completedSteps[id])).length,
    [allChecklistIds, completedSteps]
  );

  const progressPercent =
    allChecklistIds.length > 0
      ? Math.round((completedCount / allChecklistIds.length) * 100)
      : 0;

  const filteredModules = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return ADMIN_TUTORIAL_MODULES.filter((mod) => {
      if (cadenceFilter !== 'Todos' && mod.cadence !== cadenceFilter) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        mod.title,
        mod.subtitle,
        mod.bestPractice,
        mod.warning,
        ...mod.steps,
        ...mod.checklist.map((c) => c.label)
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [searchQuery, cadenceFilter]);

  const toggleChecklistItem = (id: string) => {
    setCompletedSteps((prev) => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const handleResetProgress = () => {
    setCompletedSteps({});
    onNotify?.('Checklist do tutorial administrativo reiniciado.');
  };

  const handleCopyPromptTemplate = async (template: CacildaPromptTemplate) => {
    try {
      await navigator.clipboard.writeText(template.briefing);
      setCopiedTemplateId(template.id);
      onNotify?.(`Modelo de briefing "${template.niche}" copiado para colar na Cacilda AI.`);
      window.setTimeout(() => {
        setCopiedTemplateId((current) => (current === template.id ? null : current));
      }, 2400);
    } catch {
      onNotify?.('Não foi possível copiar automaticamente. Selecione o texto do modelo manualmente.');
    }
  };

  // Explicit admin-only runtime safeguard
  if (!hasAdminClearance) {
    return (
      <div className="bg-white rounded-3xl border border-rose-200 p-8 sm:p-12 text-center max-w-2xl mx-auto space-y-4">
        <div className="w-14 h-14 rounded-2xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto">
          <Lock className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-black text-slate-900">
          Conteúdo Exclusivo do Administrador
        </h2>
        <p className="text-sm text-slate-600 leading-relaxed">
          Este tutorial de gestão da plataforma Guiaponto é restrito à conta de administrador verificada e não fica disponível para lojistas ou visitantes.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      {/* Executive Header Banner (Admin-Only) */}
      <section className="bg-slate-950 text-white rounded-3xl p-6 sm:p-8 border border-slate-800 shadow-xl space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FE3A18]/20 border border-[#FE3A18]/40 text-[#ff866f] text-[11px] font-black uppercase tracking-wider">
                <Lock className="w-3.5 h-3.5" />
                Somente Administrador
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                <ShieldCheck className="w-3.5 h-3.5" />
                Acesso Master Verificado{user?.email ? ` · ${user.email}` : ''}
              </span>
            </div>

            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-white">
              Tutorial de Gestão da Plataforma Guiaponto
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Manual operacional completo para administrar negócios, assinaturas, moderação, blog, Google Meu Negócio, IA e SEO técnico. Este conteúdo é invisível para usuários comuns e lojistas.
            </p>
          </div>

          {/* Interactive Mastery Progress Card */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-2xl p-4 sm:p-5 min-w-[250px] space-y-3 shrink-0">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-amber-400" />
                Domínio Operacional
              </span>
              <span className="text-sm font-black font-mono tabular-nums text-emerald-400">
                {progressPercent}%
              </span>
            </div>

            <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#FE3A18] to-emerald-400 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400">
              <span>
                {completedCount} de {allChecklistIds.length} etapas concluídas
              </span>
              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={handleResetProgress}
                  className="inline-flex items-center gap-1 text-slate-300 hover:text-white font-semibold cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  Reiniciar
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Search & Cadence Filter Bar */}
        <div className="pt-4 border-t border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar procedimento (ex.: Cacilda AI, sitemap, moderação, blog...)"
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-xs sm:text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-[#FE3A18] transition-colors"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['Todos', 'Diário', 'Semanal', 'Mensal', 'Sob demanda'] as const).map((cadence) => (
              <button
                key={cadence}
                type="button"
                onClick={() => setCadenceFilter(cadence)}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  cadenceFilter === cadence
                    ? 'bg-[#FE3A18] text-white'
                    : 'bg-slate-900 border border-slate-800 text-slate-300 hover:text-white hover:border-slate-700'
                }`}
              >
                {cadence}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* Recommended Admin Operating Cadence */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-5">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-[#FE3A18]">
              Rotina Diária (10 min)
            </span>
            <CalendarClock className="w-4 h-4 text-slate-400" />
          </div>
          <h3 className="text-sm font-black text-slate-900">Operação & Qualidade</h3>
          <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
            <li>• Zerar a fila de Moderação (cadastros e avaliações).</li>
            <li>• Atualizar pedidos novos na fila Google Meu Negócio.</li>
            <li>• Aprovar novas empresas com foto e WhatsApp válidos.</li>
          </ul>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-indigo-600">
              Rotina Semanal (30 min)
            </span>
            <Globe className="w-4 h-4 text-slate-400" />
          </div>
          <h3 className="text-sm font-black text-slate-900">Receita & Crescimento Orgânico</h3>
          <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
            <li>• Revisar faturas atrasadas e upgrades Pro/Agência.</li>
            <li>• Publicar ou otimizar 1 artigo SEO no Editor do Blog.</li>
            <li>• Conferir regiões em alta no Mapa de Calor.</li>
          </ul>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-black uppercase tracking-wider text-emerald-700">
              Rotina Mensal (45 min)
            </span>
            <Bot className="w-4 h-4 text-slate-400" />
          </div>
          <h3 className="text-sm font-black text-slate-900">Governança & Infraestrutura</h3>
          <ul className="space-y-1.5 text-xs text-slate-600 leading-relaxed">
            <li>• Auditar cotas Gemini IA e limites do Plano Gratuito.</li>
            <li>• Validar o /sitemap.xml no Google Search Console.</li>
            <li>• Rodar o Diagnóstico Firestore e atualizar o Video Spotlight.</li>
          </ul>
        </div>
      </section>

      {/* Step-by-Step Platform Management Modules */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-black text-slate-900">
              Guia Passo a Passo por Módulo do Painel
            </h3>
            <p className="text-xs text-slate-500">
              Cada bloco corresponde a uma aba real do Console Master com acesso direto para praticar.
            </p>
          </div>
          <span className="text-xs font-bold text-slate-500">
            {filteredModules.length} {filteredModules.length === 1 ? 'módulo' : 'módulos'}
          </span>
        </div>

        {filteredModules.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-2">
            <p className="text-sm font-bold text-slate-800">
              Nenhum procedimento encontrado para "{searchQuery}".
            </p>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setCadenceFilter('Todos');
              }}
              className="text-xs font-bold text-[#FE3A18] hover:underline cursor-pointer"
            >
              Limpar filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {filteredModules.map((mod) => {
              const Icon = mod.icon;
              const moduleDone = mod.checklist.every((c) => Boolean(completedSteps[c.id]));

              return (
                <article
                  key={mod.id}
                  className={`bg-white rounded-3xl border p-5 sm:p-6 flex flex-col justify-between gap-5 transition-colors ${
                    moduleDone ? 'border-emerald-300/90' : 'border-slate-200'
                  }`}
                >
                  <div className="space-y-4">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className="w-11 h-11 rounded-2xl bg-slate-950 text-white flex items-center justify-center shrink-0">
                          <Icon className="w-5 h-5 text-[#FE3A18]" />
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono font-black text-slate-400">
                              MÓDULO {mod.number}
                            </span>
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-slate-100 text-slate-700">
                              {mod.cadence}
                            </span>
                            {moduleDone && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3 h-3" />
                                Dominado
                              </span>
                            )}
                          </div>
                          <h4 className="text-base font-black text-slate-900 mt-0.5 leading-snug">
                            {mod.title}
                          </h4>
                          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                            {mod.subtitle}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Numbered Procedures */}
                    <ol className="space-y-2">
                      {mod.steps.map((step, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-xs sm:text-[13px] text-slate-700 leading-relaxed"
                        >
                          <span className="w-5 h-5 rounded-md bg-slate-100 text-slate-800 font-mono font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>

                    {/* Best Practice & Warning */}
                    <div className="grid grid-cols-1 gap-2.5 pt-1">
                      <div className="rounded-xl bg-emerald-50/80 border border-emerald-200/80 px-3.5 py-2.5 text-xs text-emerald-950 leading-relaxed flex items-start gap-2">
                        <Sparkles className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="font-extrabold">Boa prática: </strong>
                          {mod.bestPractice}
                        </div>
                      </div>

                      <div className="rounded-xl bg-amber-50/80 border border-amber-200/80 px-3.5 py-2.5 text-xs text-amber-950 leading-relaxed flex items-start gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <strong className="font-extrabold">Ponto de atenção: </strong>
                          {mod.warning}
                        </div>
                      </div>
                    </div>

                    {/* Interactive Checklist */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 block">
                        Checklist do Administrador
                      </span>
                      <div className="space-y-1.5">
                        {mod.checklist.map((item) => {
                          const checked = Boolean(completedSteps[item.id]);
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleChecklistItem(item.id)}
                              className={`w-full text-left px-3 py-2 rounded-xl border text-xs font-semibold flex items-center gap-2.5 transition-colors cursor-pointer ${
                                checked
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              <span
                                className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                  checked
                                    ? 'bg-emerald-600 border-emerald-600 text-white'
                                    : 'bg-white border-slate-300'
                                }`}
                              >
                                {checked && <Check className="w-3 h-3" />}
                              </span>
                              <span className={checked ? 'line-through text-emerald-800' : ''}>
                                {item.label}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* Direct Jump Button */}
                  <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-400 font-semibold">
                      Praticar no módulo
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      {mod.secondaryMerchantLabel && onOpenMerchantDashboard && (
                        <button
                          type="button"
                          onClick={onOpenMerchantDashboard}
                          className="px-3.5 py-2 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                        >
                          <span>{mod.secondaryMerchantLabel}</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onNavigateTab(mod.targetTab)}
                        className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-[#FE3A18] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <span>{mod.targetTabLabel}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Dedicated Chapter: Cacilda AI Persuasive Copywriting Playbook */}
      <section className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-sm">
        <div className="bg-slate-950 text-white p-6 sm:p-8 border-b border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#FE3A18]/20 border border-[#FE3A18]/40 text-[#ff866f] text-[11px] font-black uppercase tracking-wider">
                <Wand2 className="w-3.5 h-3.5" />
                Capítulo Especial · Módulo 09
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold">
                <Bot className="w-3.5 h-3.5 text-amber-400" />
                Cacilda AI · Criador &amp; Editor IA Studio
              </span>
            </div>
            <h3 className="text-xl sm:text-2xl font-black tracking-tight">
              Manual Prático: Descrições Persuasivas com a Cacilda AI
            </h3>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Use este roteiro para criar anúncios vitrine de alta conversão ou orientar lojistas a transformar briefings simples em descrições escaneáveis (<strong className="text-white">H1, H2 e H3</strong>) com foco em atendimento presencial e contato direto no WhatsApp.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onOpenMerchantDashboard && (
              <button
                type="button"
                onClick={onOpenMerchantDashboard}
                className="px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <span>Testar na Cacilda AI</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigateTab('ai_governance')}
              className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Ver Cotas Gemini IA</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-7">
          {/* 4-Part Persuasive Structure */}
          <div className="space-y-3">
            <div>
              <h4 className="text-sm sm:text-base font-black text-slate-900">
                1. Anatomia de uma Descrição que Converte (Fórmula Cacilda)
              </h4>
              <p className="text-xs text-slate-500">
                A Cacilda organiza o anúncio no método HardCopy + conversa de rua: oferta concreta, benefício fácil de entender e chamada direta.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[
                {
                  step: 'Bloco 01 · H1',
                  title: 'Gancho + Serviço + Cidade',
                  detail:
                    'Comece deixando claro o que o negócio resolve e onde atende (ex.: "Pizzaria artesanal com forno a lenha em Pinheiros, São Paulo").'
                },
                {
                  step: 'Bloco 02 · H2',
                  title: 'Diferencial Verificável',
                  detail:
                    'Substitua adjetivos vagos ("o melhor") por fatos concretos: prazo de entrega, estacionamento, atendimento sem demora ou garantia real.'
                },
                {
                  step: 'Bloco 03 · H3',
                  title: 'Como Comprar ou Agendar',
                  detail:
                    'Explique em 1 frase como o cliente fecha negócio presencialmente ou reserva horário, citando preço apenas se for confirmado.'
                },
                {
                  step: 'Bloco 04 · CTA',
                  title: 'Chamada Direta no WhatsApp',
                  detail:
                    'Encerre com ação clara alinhada ao plano: exibição do número no Grátis ou botão automático com rastreamento de cliques no Pro e Agência.'
                }
              ].map((block) => (
                <div
                  key={block.step}
                  className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4 space-y-1.5"
                >
                  <span className="text-[10px] font-mono font-black uppercase tracking-wider text-[#FE3A18]">
                    {block.step}
                  </span>
                  <h5 className="text-xs sm:text-sm font-black text-slate-900">
                    {block.title}
                  </h5>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {block.detail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* 4 Voice Tones Matrix */}
          <div className="space-y-3">
            <div>
              <h4 className="text-sm sm:text-base font-black text-slate-900">
                2. Como Escolher o Tom de Voz Certo na Cacilda AI
              </h4>
              <p className="text-xs text-slate-500">
                Você pode trocar o tom na Etapa 1 com um clique para comparar versões antes da aprovação explícita.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              {CACILDA_TONE_GUIDE.map((tone) => (
                <div
                  key={tone.name}
                  className="rounded-2xl border border-slate-200 bg-white p-4 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black text-slate-900">
                      {tone.name}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                      Tom nativo
                    </span>
                  </div>
                  <p className="text-[11px] font-bold text-[#FE3A18]">
                    {tone.hint}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed pt-0.5">
                    <strong className="text-slate-800">Ideal para: </strong>
                    {tone.bestFor}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Ready-to-copy Briefing Templates */}
          <div className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h4 className="text-sm sm:text-base font-black text-slate-900 flex items-center gap-2">
                  <MessageSquareQuote className="w-4 h-4 text-[#FE3A18]" />
                  <span>3. Modelos de Briefing Prontos para Colar na Etapa 1</span>
                </h4>
                <p className="text-xs text-slate-500">
                  Copie um modelo, adapte o bairro e o diferencial do anunciante e gere a prévia na Cacilda AI em segundos.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {CACILDA_PROMPT_TEMPLATES.map((tpl) => {
                const isCopied = copiedTemplateId === tpl.id;
                return (
                  <div
                    key={tpl.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-3.5"
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900">
                          {tpl.niche}
                        </span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-700">
                          Tom: {tpl.recommendedTone}
                        </span>
                      </div>

                      <blockquote className="text-xs text-slate-700 leading-relaxed bg-white border border-slate-200/90 rounded-xl p-3 font-medium">
                        "{tpl.briefing}"
                      </blockquote>

                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        <strong className="text-slate-800">Preço/Condição: </strong>
                        {tpl.confirmedCondition}
                      </p>
                      <p className="text-[11px] text-emerald-800 bg-emerald-50/80 border border-emerald-200/70 rounded-xl px-2.5 py-2 leading-relaxed">
                        <strong>Por que funciona: </strong>
                        {tpl.whyItWorks}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => void handleCopyPromptTemplate(tpl)}
                      className={`w-full py-2.5 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isCopied
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-900 hover:bg-[#FE3A18] text-white'
                      }`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Briefing copiado!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copiar modelo de briefing</span>
                        </>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Compliance & Quality Guardrails */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
            <div className="rounded-2xl bg-emerald-50/80 border border-emerald-200 p-4 space-y-1.5">
              <p className="text-xs font-black text-emerald-950 flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>O que sempre fazer antes de aprovar</span>
              </p>
              <ul className="space-y-1 text-xs text-emerald-900 leading-relaxed">
                <li>• Conferir se cidade, bairro e serviço principal aparecem naturalmente no texto.</li>
                <li>• Marcar a <strong>Aprovação explícita</strong> somente após revisar a prévia final.</li>
                <li>• Clicar em <strong>Visualizar no diretório</strong> para testar o cartão e a página pública.</li>
              </ul>
            </div>

            <div className="rounded-2xl bg-amber-50/80 border border-amber-200 p-4 space-y-1.5">
              <p className="text-xs font-black text-amber-950 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <span>O que evitar na Cacilda AI</span>
              </p>
              <ul className="space-y-1 text-xs text-amber-900 leading-relaxed">
                <li>• Não inserir preços ou descontos fictícios — use urgência só com oferta real confirmada.</li>
                <li>• Não anunciar e-commerce nacional sem atendimento presencial/local na cidade.</li>
                <li>• Não prometer posição no Google, prazo de indexação ou volume garantido de vendas.</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      {/* Troubleshooting & Governance FAQ */}
      <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-7 space-y-4">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
            <HelpCircle className="w-5 h-5 text-[#FE3A18]" />
          </div>
          <div>
            <h3 className="text-base sm:text-lg font-black text-slate-900">
              Dúvidas Frequentes & Solução Rápida (Admin)
            </h3>
            <p className="text-xs text-slate-500">
              Respostas diretas para situações comuns na administração do Guiaponto.
            </p>
          </div>
        </div>

        <div className="divide-y divide-slate-200 border border-slate-200 rounded-2xl overflow-hidden">
          {ADMIN_FAQS.map((faq) => {
            const isOpen = expandedFaqId === faq.id;
            return (
              <div key={faq.id} className="bg-white">
                <button
                  type="button"
                  onClick={() => setExpandedFaqId(isOpen ? null : faq.id)}
                  aria-expanded={isOpen}
                  className="w-full px-4 sm:px-5 py-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors cursor-pointer"
                >
                  <span className="text-xs sm:text-sm font-extrabold text-slate-900">
                    {faq.question}
                  </span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-slate-500 shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <div className="px-4 sm:px-5 pb-4 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3 bg-slate-50/60">
                    {faq.answer}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
