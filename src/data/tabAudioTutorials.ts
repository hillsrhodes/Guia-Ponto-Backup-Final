export type DashboardTabAudioKey =
  | 'overview'
  | 'analytics'
  | 'ads'
  | 'aiStudio'
  | 'gamification'
  | 'leads'
  | 'whatsappTemplates'
  | 'reviews'
  | 'reports'
  | 'billing'
  | 'settings'
  | 'accountSettings'
  | 'aiSuggestions'
  | 'partners'
  | 'seoOptimizer'
  | 'googleBusiness';

export type QuickDashboardTabAudioKey =
  | 'quick_overview'
  | 'quick_analytics'
  | 'quick_cacilda'
  | 'quick_versions';

export interface TabAudioTutorialScript {
  id: DashboardTabAudioKey | QuickDashboardTabAudioKey;
  tabTitle: string;
  subtitle: string;
  estimatedSeconds: number;
  narration: string;
  keyTakeaway: string;
}

export const USER_PANEL_TAB_TUTORIALS: Record<
  DashboardTabAudioKey,
  TabAudioTutorialScript
> = {
  overview: {
    id: 'overview',
    tabTitle: 'Visão Geral & Gráficos',
    subtitle: 'Resumo completo dos seus anúncios, cliques e oportunidades em tempo real.',
    estimatedSeconds: 28,
    keyTakeaway: 'Acompanhe anúncios ativos, mapa de buscas e dicas de sucesso logo ao entrar.',
    narration:
      'Oi! Aqui é a Cacilda, sua assistente no Guiaponto. Nesta aba Visão Geral, você acompanha tudo o que importa de forma rápida: seus anúncios ativos, o total de cliques no WhatsApp, seu score de reputação e as buscas da sua região. Role a página para conferir as dicas práticas de otimização e o mapa de calor dos bairros com mais procura pelo seu serviço.',
  },
  analytics: {
    id: 'analytics',
    tabTitle: 'Dashboard de Analytics',
    subtitle: 'Funil de visualizações, cliques no WhatsApp e desempenho por período.',
    estimatedSeconds: 26,
    keyTakeaway: 'Compare impressões vs. cliques e descubra os dias com mais conversão.',
    narration:
      'Nesta aba Dashboard de Analytics, você enxerga com clareza como os clientes chegam até você. Os gráficos mostram a evolução de visualizações do seu perfil, os cliques no botão de WhatsApp e a taxa de conversão por período. Use esses números para identificar os dias mais fortes e ajustar suas ofertas na hora certa.',
  },
  ads: {
    id: 'ads',
    tabTitle: 'Meus Anúncios',
    subtitle: 'Gerencie status, edite ofertas, pause campanhas e acompanhe cada anúncio.',
    estimatedSeconds: 26,
    keyTakeaway: 'Ative, pause ou edite qualquer anúncio com 1 clique e acompanhe os cliques individuais.',
    narration:
      'Aqui em Meus Anúncios ficam todas as suas ofertas cadastradas no Guiaponto. Você pode criar um novo anúncio, editar títulos e descrições, pausar campanhas temporárias ou reativar promoções com um clique. Acompanhe também as impressões e os cliques individuais de cada anúncio para saber qual proposta atrai mais clientes.',
  },
  aiStudio: {
    id: 'aiStudio',
    tabTitle: 'Criador & Editor IA Studio',
    subtitle: 'Gere títulos, descrições e chamadas para ação com prévia editável em segundos.',
    estimatedSeconds: 29,
    keyTakeaway: 'Escolha o tom ideal do anúncio, revise a prévia e publique após sua aprovação.',
    narration:
      'Bem-vindo ao Criador e Editor IA Studio! Aqui eu ajudo você a montar anúncios que vendem de verdade para clientes da sua cidade. Informe o produto ou serviço e escolha o tom que combina com o seu negócio: Divertida, Fora do Comum, Tradicional ou Impactante. Eu gero a prévia editável com título, descrição e chamada para ação para você revisar antes de publicar.',
  },
  gamification: {
    id: 'gamification',
    tabTitle: 'Reputação & Conquistas',
    subtitle: 'Acumule pontos XP, suba no ranking local e desbloqueie selos 3D.',
    estimatedSeconds: 25,
    keyTakeaway: 'Complete missões do painel para ganhar XP e fixar selos de confiança na sua vitrine.',
    narration:
      'Na aba Reputação e Conquistas, cada melhoria que você faz no seu perfil vira pontos de experiência e selos 3D. Quanto mais completo e ativo estiver o seu negócio, maior é a sua pontuação no ranking da comunidade. Desbloqueie medalhas de atendimento rápido e fixe os selos na sua página pública para transmitir ainda mais confiança.',
  },
  leads: {
    id: 'leads',
    tabTitle: 'Leads WhatsApp',
    subtitle: 'Organize contatos recebidos e envie respostas rápidas geradas com apoio da IA.',
    estimatedSeconds: 27,
    keyTakeaway: 'Acompanhe contatos recebidos pelo diretório e responda mais rápido para fechar vendas.',
    narration:
      'Aqui em Leads WhatsApp ficam registrados os clientes que demonstraram interesse pela sua empresa no Guiaponto. Você visualiza o nome, o assunto da solicitação, o canal de origem e o status do atendimento. Clique em qualquer contato para gerar uma resposta personalizada com apoio da inteligência artificial e atender muito mais rápido.',
  },
  whatsappTemplates: {
    id: 'whatsappTemplates',
    tabTitle: 'Mensagens WhatsApp',
    subtitle: 'Crie e salve modelos automáticos de saudação para aumentar a conversão dos seus leads.',
    estimatedSeconds: 25,
    keyTakeaway: 'Defina uma mensagem padrão persuasiva para cada clique no botão de WhatsApp.',
    narration:
      'Nesta aba Mensagens WhatsApp, você configura a mensagem automática que já aparece pronta quando um cliente clica para falar com a sua empresa. Escolha o objetivo do atendimento, o tom ideal, visualize a prévia em tempo real e salve como modelo padrão vinculado ao cadastro oficial do seu negócio.',
  },
  reviews: {
    id: 'reviews',
    tabTitle: 'Gestão de Avaliações',
    subtitle: 'Monitore notas em estrelas, filtre comentários e responda clientes com agilidade.',
    estimatedSeconds: 25,
    keyTakeaway: 'Responda elogios e críticas rapidamente para fortalecer a nota média da empresa.',
    narration:
      'Nesta aba Gestão de Avaliações, você acompanha todas as notas e comentários deixados pelos seus clientes. Dá para filtrar por estrelas ou status e usar respostas sugeridas para agradecer elogios ou resolver críticas com educação e agilidade. Empresas que respondem às avaliações passam muito mais credibilidade para novos compradores.',
  },
  reports: {
    id: 'reports',
    tabTitle: 'Relatórios e Performance',
    subtitle: 'Simule retorno estimado, compare campanhas e exporte relatórios executivos.',
    estimatedSeconds: 26,
    keyTakeaway: 'Compare o desempenho entre campanhas e gere seu demonstrativo de resultados.',
    narration:
      'Em Relatórios e Performance, você consolida os resultados do seu negócio em números práticos. Veja o comparativo de conversão entre campanhas, utilize a calculadora estimativa de retorno sobre investimento conforme o ticket médio do seu serviço e gere relatórios organizados para acompanhar sua evolução mês a mês.',
  },
  billing: {
    id: 'billing',
    tabTitle: 'Planos & Monetização',
    subtitle: 'Compare o Guiaponto Grátis com o Guiaponto Pró anual e gerencie sua assinatura.',
    estimatedSeconds: 28,
    keyTakeaway: 'Conheça a diferença entre 1 foto no Grátis e prioridade + álbum de 8 fotos no Pró anual.',
    narration:
      'Nesta aba Planos e Monetização, você compara com transparência os recursos da plataforma. No Guiaponto Grátis você publica com uma foto e opção de exibir seu WhatsApp. Já no Guiaponto Pró, disponível na assinatura anual, seu negócio ganha prioridade sobre anúncios grátis na mesma busca, álbum de até oito fotos e botão automático de WhatsApp com acompanhamento de cliques.',
  },
  settings: {
    id: 'settings',
    tabTitle: 'Perfil e Foto da Conta',
    subtitle: 'Visualize a foto da sua conta de usuário e saiba onde alterar a foto pública da empresa.',
    estimatedSeconds: 24,
    keyTakeaway: 'A foto desta tela é da sua conta de login; a foto pública da empresa fica em Meus Anúncios → Editar.',
    narration:
      'Aqui em Perfil e Foto você visualiza a foto da sua conta de usuário no Guiaponto. Se você entrou com o login do Google, essa imagem vem diretamente da sua conta Google. Para alterar a foto pública da sua empresa exibida nas buscas e na página do negócio, acesse a aba Meus Anúncios e clique em Editar.',
  },
  accountSettings: {
    id: 'accountSettings',
    tabTitle: 'Configurações de Conta',
    subtitle: 'Dados cadastrais, alertas de leads por e-mail e backup criptografado.',
    estimatedSeconds: 26,
    keyTakeaway: 'Confirme endereço, WhatsApp, notificações de novos leads e backup dos seus dados.',
    narration:
      'Em Configurações de Conta você ajusta os dados operacionais do seu cadastro, como telefone de WhatsApp, endereço presencial e categoria de atuação. Também pode ativar alertas automáticos por e-mail para nunca perder um novo lead e gerenciar o backup criptografado com segurança para proteger o histórico da sua empresa.',
  },
  aiSuggestions: {
    id: 'aiSuggestions',
    tabTitle: 'IA Sugestões de Otimização',
    subtitle: 'Tendências de busca locais, termos em alta e calendário de horários de pico.',
    estimatedSeconds: 27,
    keyTakeaway: 'Descubra termos buscados na região e agende campanhas nos melhores horários.',
    narration:
      'Nesta aba IA Sugestões de Otimização, eu analiso o seu segmento e trago ideias práticas para melhorar seus resultados. Você confere os termos mais procurados pelos consumidores da região, oportunidades de palavras-chave e um calendário inteligente para programar seus anúncios nos horários de maior movimento do seu público.',
  },
  partners: {
    id: 'partners',
    tabTitle: 'Indique & Parceiros',
    subtitle: 'Conecte empresas vizinhas com seu link exclusivo e ganhe recompensas em XP.',
    estimatedSeconds: 25,
    keyTakeaway: 'Compartilhe seu link de indicação com parceiros locais e acumule +500 XP.',
    narration:
      'Aqui em Indique e Parceiros você fortalece sua rede de negócios locais. Gere seu link exclusivo de indicação para convidar fornecedores e comércios parceiros da cidade. Cada empresa indicada que conclui o cadastro garante pontos extras de XP para ambos e libera o selo de conector local no painel.',
  },
  seoOptimizer: {
    id: 'seoOptimizer',
    tabTitle: 'Otimizador de SEO',
    subtitle: 'Visualize a prévia no Google Search e ajuste meta títulos, descrições e termos.',
    estimatedSeconds: 28,
    keyTakeaway: 'Revise meta título, meta descrição e palavras-chave da sua cidade usando dados reais.',
    narration:
      'Na aba Otimizador de SEO você configura como sua empresa aparece nos resultados de busca. Veja a prévia em tempo real do título, link amigável e meta descrição, aplique sugestões de termos ligados ao seu serviço e à sua cidade e organize as palavras-chave estratégicas sempre usando informações reais do seu negócio.',
  },
  googleBusiness: {
    id: 'googleBusiness',
    tabTitle: 'Google Meu Negócio',
    subtitle: 'Checklist guiado, SEO pré-gerado e solicitação assistida para o Google Maps.',
    estimatedSeconds: 28,
    keyTakeaway: 'Use o checklist passo a passo e solicite a criação ou integração do seu perfil no Maps.',
    narration:
      'Bem-vindo à aba Google Meu Negócio! Aqui você encontra um serviço opcional com checklist guiado e dados de SEO já estruturados para colocar ou integrar sua empresa no Google Maps. Siga os passos de verificação da fachada, confirme seus horários e endereço presencial e acompanhe o andamento da sua solicitação direto pelo painel.',
  },
};

export const QUICK_DASHBOARD_TAB_TUTORIALS: Record<
  QuickDashboardTabAudioKey,
  TabAudioTutorialScript
> = {
  quick_overview: {
    id: 'quick_overview',
    tabTitle: 'Visão Geral & Métricas',
    subtitle: 'Resumo do anúncio publicado, cliques no WhatsApp, link público e QR Code.',
    estimatedSeconds: 24,
    keyTakeaway: 'Copie seu link público ou baixe o QR Code para divulgar no balcão e redes sociais.',
    narration:
      'Oi! Aqui é a Cacilda. Nesta Visão Geral do seu anúncio recém-publicado, você acompanha os primeiros cliques no WhatsApp, copia o link direto da sua vitrine digital para colocar na bio das redes sociais e acessa o QR Code oficial para imprimir e usar no seu estabelecimento.',
  },
  quick_analytics: {
    id: 'quick_analytics',
    tabTitle: 'Performance Analytics',
    subtitle: 'Gráficos detalhados de visualizações, cliques e taxa de conversão.',
    estimatedSeconds: 22,
    keyTakeaway: 'Acompanhe o crescimento de impressões e cliques ao longo dos meses.',
    narration:
      'Na aba Performance Analytics você visualiza os gráficos de visualizações do seu anúncio, cliques recebidos e evolução da taxa de conversão. Use esses indicadores para acompanhar o interesse dos clientes locais pelo seu serviço.',
  },
  quick_cacilda: {
    id: 'quick_cacilda',
    tabTitle: 'Conversar com Cacilda (IA)',
    subtitle: 'Peça ajustes no texto do anúncio, campanhas sazonais ou melhorias de oferta.',
    estimatedSeconds: 23,
    keyTakeaway: 'Envie o que deseja destacar e receba sugestões alinhadas ao seu negócio local.',
    narration:
      'Aqui você conversa diretamente comigo, a Cacilda! Me conte o que deseja ajustar no seu anúncio, como destacar uma oferta presencial, atualizar um serviço confirmado ou preparar uma campanha especial para datas comemorativas da sua cidade.',
  },
  quick_versions: {
    id: 'quick_versions',
    tabTitle: 'Versões do Anúncio (Campanhas)',
    subtitle: 'Organize variações sazonais mantendo sempre a mesma URL principal.',
    estimatedSeconds: 22,
    keyTakeaway: 'Crie rascunhos para datas especiais sem perder o link já divulgado.',
    narration:
      'Em Versões do Anúncio você cria e gerencia diferentes campanhas para o mesmo link oficial da sua empresa. Assim você prepara ofertas sazonais, testa novas chamadas e alterna versões ativas sem precisar trocar o endereço divulgado aos clientes.',
  },
};
