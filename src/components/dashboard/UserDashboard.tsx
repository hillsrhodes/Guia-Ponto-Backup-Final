/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { motion } from 'motion/react';
import { Sparkles, MessageSquare, QrCode, Copy, CheckCircle2, ArrowUpRight, RefreshCw, Layers, ShieldCheck, Share2, LogOut, BarChart2, X, Lock, Crown } from 'lucide-react';
import { WhatsAppConversionChartsPanel } from './WhatsAppConversionChartsPanel';
import { BusinessAnalyticsDashboard } from './BusinessAnalyticsDashboard';
import { TabAudioTutorialBar } from './TabAudioTutorialBar';
import { QUICK_DASHBOARD_TAB_TUTORIALS } from '../../data/tabAudioTutorials';
import { useFirebase } from '../../contexts/FirebaseContext';

interface UserDashboardProps {
  isOpen: boolean;
  onClose: () => void;
  publishedAd: any;
  isPaidPlan?: boolean;
  onUpgradePlan?: () => void;
}

export function UserDashboard({
  isOpen,
  onClose,
  publishedAd,
  isPaidPlan = false,
  onUpgradePlan,
}: UserDashboardProps) {
  const { user, profile, isAuthenticated, isRegisteredUser, signOut } = useFirebase();
  const [copied, setCopied] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'analytics' | 'cacilda' | 'versions'>('overview');
  const [cacildaMessage, setCacildaMessage] = useState('');
  const [chatLog, setChatLog] = useState<Array<{ sender: 'user' | 'cacilda'; text: string }>>([
    { sender: 'cacilda', text: 'Olá! Sou a Cacilda, sua agente de inteligência contínua. Como posso ajudar com seu anúncio hoje?' }
  ]);
  const resolvedBusinessName = publishedAd?.title || profile?.displayName || 'Minha Empresa';
  const publicAdUrl =
    typeof window !== 'undefined' && publishedAd?.id
      ? `${window.location.origin}/?empresa=${encodeURIComponent(String(publishedAd.id))}`
      : typeof window !== 'undefined'
      ? window.location.origin
      : 'https://guiaponto.com.br';

  const [versions, setVersions] = useState(() =>
    publishedAd
      ? [{ id: 1, name: `Versão Atual — ${publishedAd.title || 'Anúncio Publicado'}`, status: 'Ativo', date: 'Atual' }]
      : []
  );

  if (!isOpen || !isAuthenticated || !user || !isRegisteredUser) return null;

  const handleCopyLink = () => {
    navigator.clipboard?.writeText(publicAdUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleCacildaChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isPaidPlan) return;
    if (!cacildaMessage.trim()) return;

    const newLog = [...chatLog, { sender: 'user' as const, text: cacildaMessage }];
    setChatLog(newLog);
    setCacildaMessage('');

    setTimeout(() => {
      setChatLog([
        ...newLog,
        { sender: 'cacilda', text: 'Com certeza! Já criei uma nova versão com essa alteração. Você pode revisá-la na aba "Versões do Anúncio".' }
      ]);
    }, 1500);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-md animate-in fade-in overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, scale: 0.95, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.95, y: 20 }}
        className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-5xl overflow-hidden relative flex flex-col max-h-[92dvh] my-auto"
      >
        {/* Header */}
        <div className="bg-slate-900 p-4 sm:p-8 text-white relative shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 sm:gap-4 min-w-0 flex-1">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-[#FE3A18] text-white flex items-center justify-center shadow-lg font-black text-xl shrink-0">
              GP
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] sm:text-xs uppercase tracking-wider font-bold bg-[#FE3A18]/20 text-[#FE3A18] px-2.5 py-0.5 rounded-full">
                  Painel Meu Negócio
                </span>
                <span className="text-xs text-slate-400">Guiaponto IA</span>
              </div>
              <h3 className="text-lg sm:text-2xl font-black mt-1 truncate">
                {resolvedBusinessName}
              </h3>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {user && (
              <div className="hidden md:flex items-center gap-2 px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs">
                <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
                <span className="font-semibold text-slate-200 max-w-[160px] truncate">
                  {profile?.displayName || user.email}
                </span>
              </div>
            )}
            <button
              type="button"
              onClick={async () => {
                await signOut();
                onClose();
              }}
              className="px-3 sm:px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/30 text-rose-200 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 min-h-[40px]"
              title="Encerrar sessão Google"
            >
              <LogOut className="w-4 h-4" />
              <span>Sair</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="px-3 sm:px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5 min-h-[40px]"
            >
              <X className="w-4 h-4" />
              <span>Fechar</span>
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="bg-slate-100 px-4 sm:px-8 py-2.5 border-b border-slate-200 flex items-center gap-2 sm:gap-3 shrink-0 overflow-x-auto">
          <button
            onClick={() => setActiveTab('overview')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'overview' ? 'bg-white text-[#FE3A18] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Visão Geral & Métricas
          </button>
          <button
            onClick={() => setActiveTab('analytics')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'analytics' ? 'bg-white text-[#FE3A18] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BarChart2 className="w-3.5 h-3.5 text-[#FE3A18]" />
            Performance Analytics
          </button>
          <button
            onClick={() => setActiveTab('cacilda')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'cacilda' ? 'bg-white text-[#FE3A18] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {isPaidPlan ? (
              <Sparkles className="w-3.5 h-3.5 text-[#FE3A18]" />
            ) : (
              <Lock className="w-3.5 h-3.5 text-amber-500" />
            )}
            Conversar com Cacilda (IA)
          </button>
          <button
            onClick={() => setActiveTab('versions')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'versions' ? 'bg-white text-[#FE3A18] shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Versões do Anúncio (Campanhas)
          </button>
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-8 overflow-y-auto flex-1 bg-slate-50 space-y-6">
          <TabAudioTutorialBar
            compact
            script={
              QUICK_DASHBOARD_TAB_TUTORIALS[
                activeTab === 'overview'
                  ? 'quick_overview'
                  : activeTab === 'analytics'
                  ? 'quick_analytics'
                  : activeTab === 'cacilda'
                  ? 'quick_cacilda'
                  : 'quick_versions'
              ]
            }
          />

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Recharts Visual Analytics Panel */}
              <WhatsAppConversionChartsPanel
                businessName={resolvedBusinessName}
                compact
              />

              {/* Share & QR Code section */}
              <div className="bg-white rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-8 min-w-0 space-y-4">
                  <h4 className="text-lg font-bold text-slate-900">Compartilhe sua Vitrine Digital</h4>
                  <p className="text-sm text-slate-600">
                    Copie o link público do seu anúncio para colocar na bio das suas redes sociais ou utilize o QR Code para materiais impressos e cartões de visita.
                  </p>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 sm:gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                    <span className="text-sm font-medium text-slate-700 min-w-0 truncate flex-1 px-2 sm:pl-2">
                      {publicAdUrl}
                    </span>
                    <button
                      onClick={handleCopyLink}
                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs shadow-md transition-all flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                    >
                      {copied ? <CheckCircle2 className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                      <span>{copied ? 'Copiado!' : 'Copiar Link'}</span>
                    </button>
                  </div>
                </div>

                <div className="md:col-span-4 flex flex-col items-center justify-center bg-slate-50 border border-slate-200 rounded-2xl p-6 text-center">
                  <div className="w-28 h-28 bg-white border border-slate-300 rounded-xl p-2 shadow-inner flex items-center justify-center mb-3">
                    <QrCode className="w-24 h-24 text-slate-900" />
                  </div>
                  <span className="text-xs font-bold text-slate-700">QR Code Oficial</span>
                  <span className="text-[10px] text-slate-400">Baixar para impressão</span>
                </div>
              </div>

            </div>
          )}

          {/* TAB 2: PERFORMANCE ANALYTICS (RECHARTS) */}
          {activeTab === 'analytics' && (
            <div className="space-y-6">
              <BusinessAnalyticsDashboard
                businessName={resolvedBusinessName}
              />
            </div>
          )}

          {/* TAB 3: CACILDA CHAT */}
          {activeTab === 'cacilda' && (
            !isPaidPlan ? (
              <div className="bg-slate-950 text-white rounded-3xl p-6 sm:p-10 border border-slate-800 shadow-sm text-center space-y-5">
                <div className="w-14 h-14 rounded-2xl bg-[#FE3A18]/20 border border-[#FE3A18]/40 text-[#FE3A18] flex items-center justify-center mx-auto">
                  <Lock className="w-7 h-7" />
                </div>
                <div className="max-w-lg mx-auto space-y-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-400 block">
                    Exclusivo Planos Pagos (Pro & Agência)
                  </span>
                  <h4 className="text-xl font-black text-white">
                    Assistente Cacilda IA disponível apenas nos planos pagos
                  </h4>
                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    No Plano Gratuito você cria e edita seus anúncios manualmente. Faça upgrade para o{' '}
                    <strong className="text-white">Plano Pro</strong> ou{' '}
                    <strong className="text-white">Plano Agência</strong> para contar com a Cacilda na criação, otimização e campanhas sazonais dos seus anúncios.
                  </p>
                </div>
                {onUpgradePlan && (
                  <button
                    type="button"
                    onClick={onUpgradePlan}
                    className="px-6 py-3.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-extrabold text-sm shadow-lg shadow-[#FE3A18]/25 inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
                  >
                    <Crown className="w-4 h-4 shrink-0" />
                    <span>Assinar Plano Pro e Desbloquear Cacilda</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="bg-white rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm flex flex-col h-[420px] sm:h-[450px]">
                <div className="flex items-center gap-3 pb-4 border-b border-slate-100 mb-4">
                  <div className="w-10 h-10 rounded-xl bg-[#FE3A18] text-white flex items-center justify-center font-bold shrink-0">
                    C
                  </div>
                  <div className="min-w-0">
                    <h4 className="text-base font-bold text-slate-900">Cacilda — Agente Contínuo de IA</h4>
                    <p className="text-xs text-slate-500">Converse para atualizar preços, criar ofertas de Natal/Black Friday ou otimizar SEO.</p>
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto space-y-4 pr-2 mb-4">
                  {chatLog.map((msg, i) => (
                    <div key={i} className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[85%] sm:max-w-[80%] rounded-2xl p-3.5 sm:p-4 text-sm ${msg.sender === 'user' ? 'bg-[#FE3A18] text-white rounded-br-none' : 'bg-slate-100 text-slate-800 rounded-bl-none'}`}>
                        {msg.text}
                      </div>
                    </div>
                  ))}
                </div>

                <form onSubmit={handleCacildaChat} className="flex gap-2 sm:gap-3 pt-2 border-t border-slate-100">
                  <input
                    type="text"
                    placeholder="Ex: Cacilda, quero preparar meu anúncio para o Natal..."
                    value={cacildaMessage}
                    onChange={(e) => setCacildaMessage(e.target.value)}
                    className="flex-1 min-w-0 px-3.5 sm:px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:bg-white focus:ring-2 focus:ring-[#FE3A18] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="px-4 sm:px-6 py-3 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-sm shadow-md transition-all cursor-pointer shrink-0"
                  >
                    Enviar
                  </button>
                </form>
              </div>
            )
          )}

          {/* TAB 4: VERSIONS */}
          {activeTab === 'versions' && (
            <div className="bg-white rounded-3xl p-4 sm:p-8 border border-slate-200/80 shadow-sm space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h4 className="text-lg font-bold text-slate-900">Versionamento de Campanhas</h4>
                  <p className="text-xs text-slate-500">Mantenha a URL principal e altere ofertas sazonais facilmente.</p>
                </div>
                {isPaidPlan ? (
                  <button
                    onClick={() => setVersions([...versions, { id: versions.length + 1, name: `Versão ${versions.length + 1} — Sazonal`, status: 'Rascunho', date: 'Agora' }])}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs shadow-md transition-all cursor-pointer text-center"
                  >
                    + Criar Nova Versão c/ Cacilda
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onUpgradePlan}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-amber-300 font-bold text-xs shadow-md transition-all cursor-pointer inline-flex items-center justify-center gap-1.5"
                  >
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                    <span>Versões c/ Cacilda (Planos Pagos)</span>
                  </button>
                )}
              </div>

              <div className="space-y-3">
                {versions.map((ver) => (
                  <div key={ver.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl border border-slate-200 bg-slate-50">
                    <div>
                      <h5 className="text-sm font-bold text-slate-900">{ver.name}</h5>
                      <span className="text-xs text-slate-500">Criado em: {ver.date}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-3">
                      <span className={`text-xs font-bold px-3 py-1 rounded-full ${ver.status === 'Ativo' ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-200 text-slate-700'}`}>
                        {ver.status}
                      </span>
                      <button className="text-xs font-bold text-[#FE3A18] hover:underline cursor-pointer">Restaurar / Editar</button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

        </div>
      </motion.div>
    </div>
  );
}
