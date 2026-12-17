/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Star,
  MapPin,
  MessageSquare,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Play,
  Pause,
  RotateCcw,
  Search,
  Globe,
  Bot,
  Building2,
  Phone,
  Check,
  ExternalLink
} from 'lucide-react';

interface MobileAdMockupSectionProps {
  onOpenRegisterModal: () => void;
  onContactWhatsApp: (businessName: string, whatsapp?: string, businessId?: string) => void;
}

interface VideoScene {
  id: number;
  label: string;
  shortLabel: string;
  durationMs: number;
  timecode: string;
}

const VIDEO_SCENES: VideoScene[] = [
  { id: 0, label: '1. Cadastro da Empresa', shortLabel: 'Cadastro', durationMs: 4200, timecode: '00:04' },
  { id: 1, label: '2. Otimização IA & SEO', shortLabel: 'IA & SEO', durationMs: 3800, timecode: '00:08' },
  { id: 2, label: '3. Indexação Googlebot', shortLabel: 'Indexação', durationMs: 3800, timecode: '00:12' },
  { id: 3, label: '4. Resultado no Google', shortLabel: 'No Google', durationMs: 5600, timecode: '00:17' }
];

export function MobileAdMockupSection({ onOpenRegisterModal, onContactWhatsApp }: MobileAdMockupSectionProps) {
  const [sceneIndex, setSceneIndex] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [sceneProgress, setSceneProgress] = useState<number>(0);

  useEffect(() => {
    if (!isPlaying) return;

    const currentDuration = VIDEO_SCENES[sceneIndex].durationMs;
    const tickMs = 50;
    const stepPct = (tickMs / currentDuration) * 100;

    const timer = window.setInterval(() => {
      setSceneProgress((prev) => {
        const next = prev + stepPct;
        if (next >= 100) {
          setSceneIndex((curr) => (curr + 1) % VIDEO_SCENES.length);
          return 0;
        }
        return next;
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, sceneIndex]);

  const handleSelectScene = (index: number) => {
    setSceneIndex(index);
    setSceneProgress(0);
  };

  const handleReplay = () => {
    setSceneIndex(0);
    setSceneProgress(0);
    setIsPlaying(true);
  };

  const totalVideoProgress = ((sceneIndex + sceneProgress / 100) / VIDEO_SCENES.length) * 100;
  const currentSeconds = Math.min(17, Math.round((totalVideoProgress / 100) * 17));
  const formattedClock = `00:${String(currentSeconds).padStart(2, '0')}`;

  return (
    <section className="py-24 bg-gradient-to-b from-slate-50 to-white relative overflow-hidden">
      {/* Background glow */}
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[40rem] h-[40rem] bg-[#FE3A18]/5 rounded-full blur-3xl pointer-events-none" />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
        
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          
          {/* Left Text Content */}
          <div className="lg:col-span-6 space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FE3A18]/10 text-[#FE3A18] text-xs font-semibold">
              <Sparkles className="w-4 h-4 text-[#FE3A18]" />
              <span>Experiência Mobile Otimizada</span>
            </div>

            <h2 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-tight">
              Seu negócio na palma da mão de quem procura.
            </h2>

            <p className="text-base sm:text-lg text-slate-600 leading-relaxed">
              Mais de 80% das buscas por serviços locais são feitas pelo celular. Com o Guiaponto, seu perfil comercial é exibido em um formato moderno, rápido e com botão de WhatsApp direto para fechar vendas na hora.
            </p>

            <div className="space-y-3 pt-2 text-left max-w-md mx-auto lg:mx-0">
              <div className="flex items-center gap-3 text-sm text-slate-700 font-medium">
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <span>Página comercial completa com fotos e avaliações</span>
              </div>
              <div className="flex items-center gap-3 text-sm text-slate-700 font-medium">
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <span>Integração instantânea com WhatsApp Business</span>
              </div>
              <div className="flex items-center gap-3 text-sm text-slate-700 font-medium">
                <div className="w-6 h-6 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center shrink-0">
                  <CheckCircle2 className="w-4 h-4" />
                </div>
                <span>Otimizado para indexação no Google e buscas locais</span>
              </div>
            </div>

            {/* Google Search Robot Mascot Spotlight */}
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45 }}
              className="mt-2 bg-white border border-slate-200/85 rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row items-center gap-4 sm:gap-5 text-center sm:text-left max-w-xl mx-auto lg:mx-0"
            >
              <motion.img
                animate={{ y: [0, -5, 0] }}
                transition={{ duration: 3.6, repeat: Infinity, ease: 'easeInOut' }}
                src="/assets/aistudio/img-2_484d2611.webp"
                alt="Robô Guiaponto analisando resultados de busca no Google"
                loading="lazy"
                decoding="async"
                width={176}
                height={176}
                referrerPolicy="no-referrer"
                className="w-36 sm:w-44 h-auto object-contain shrink-0"
              />
              <div className="space-y-1.5 min-w-0">
                <span className="text-xs font-bold text-[#FE3A18] tracking-wide">
                  Radar SEO &amp; Buscas no Google
                </span>
                <h3 className="text-base sm:text-lg font-extrabold text-slate-900 leading-snug">
                  Seu perfil lido e destacado pelo Google
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                  Nossa estrutura organiza endereço, categoria, serviços e avaliações em dados estruturados (Schema.org) para sua empresa ganhar espaço nas pesquisas locais.
                </p>
              </div>
            </motion.div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center lg:justify-start gap-4">
              <button
                onClick={onOpenRegisterModal}
                className="w-full sm:w-auto px-6 sm:px-8 py-4 rounded-2xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-base shadow-xl shadow-[#FE3A18]/30 hover:scale-105 transition-all flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Cadastrar meu negócio</span>
                <ArrowRight className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Right Smartphone Mockup */}
          <div className="lg:col-span-6 flex justify-center">
            <motion.div
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.6 }}
              className="relative"
            >
              {/* Floating Decorative Badges - positioned safely below the phone notch / top frame */}
              <motion.div
                animate={{ y: [0, -10, 0] }}
                transition={{ repeat: Infinity, duration: 4, ease: 'easeInOut' }}
                className="absolute top-40 -left-20 bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl rounded-2xl p-4 z-40 flex items-center gap-3 hidden sm:flex"
              >
                <div className="w-10 h-10 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-lg">
                  <MessageSquare className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-xs text-slate-400 font-bold uppercase">Contato Direto</span>
                  <span className="text-sm font-bold text-slate-900">WhatsApp Ativo</span>
                </div>
              </motion.div>

              <motion.div
                animate={{ y: [0, 10, 0] }}
                transition={{ repeat: Infinity, duration: 5, ease: 'easeInOut' }}
                className="absolute bottom-28 -right-20 bg-white/95 backdrop-blur-md border border-slate-200 shadow-2xl rounded-2xl p-4 z-40 flex items-center gap-3 hidden sm:flex"
              >
                <div className="w-10 h-10 rounded-xl bg-[#FE3A18] text-white flex items-center justify-center shadow-lg">
                  <Sparkles className="w-5 h-5" />
                </div>
                <div>
                  <span className="block text-xs text-slate-400 font-bold uppercase">Destaque Local</span>
                  <span className="text-sm font-bold text-slate-900">Plano Pro</span>
                </div>
              </motion.div>

              {/* Smartphone Frame */}
              <div className="w-full max-w-[300px] sm:max-w-[320px] h-[580px] sm:h-[640px] mx-auto rounded-[3rem] border-[8px] sm:border-[10px] border-slate-900 bg-slate-900 shadow-2xl overflow-hidden relative ring-4 sm:ring-8 ring-slate-900/10">
                
                {/* Phone Speaker Notch */}
                <div className="absolute top-0 left-1/2 -translate-x-1/2 w-32 h-6 bg-slate-900 rounded-b-2xl z-30 flex items-center justify-center">
                  <div className="w-12 h-1.5 bg-slate-800 rounded-full" />
                </div>

                {/* Screen Content: Animated Walkthrough Video (Cadastro -> Indexação -> Google Search) */}
                <div className="w-full h-full bg-slate-950 pt-7 pb-3 px-3 flex flex-col justify-between overflow-hidden select-none">
                  
                  {/* Top Video Player Bar */}
                  <div className="flex items-center justify-between px-2 py-1.5 rounded-xl bg-slate-900/90 border border-slate-800 mb-2 shrink-0">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${isPlaying ? 'bg-[#FE3A18] animate-pulse' : 'bg-amber-400'}`} />
                      <span className="text-[10px] font-bold text-white truncate">
                        {VIDEO_SCENES[sceneIndex].label}
                      </span>
                    </div>
                    <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0">
                      {formattedClock} / 00:17
                    </span>
                  </div>

                  {/* Animated Video Viewport */}
                  <div className="flex-1 bg-slate-50 rounded-2xl border border-slate-200 overflow-hidden relative flex flex-col">
                    <AnimatePresence mode="wait">
                      {/* SCENE 1: CADASTRO DA EMPRESA */}
                      {sceneIndex === 0 && (
                        <motion.div
                          key="scene-register"
                          initial={{ opacity: 0, x: 18 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -18 }}
                          transition={{ duration: 0.3 }}
                          className="p-3.5 flex-1 flex flex-col justify-between bg-white"
                        >
                          <div className="space-y-2.5">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <div className="flex items-center gap-1.5">
                                <div className="w-6 h-6 rounded-lg bg-[#FE3A18] text-white flex items-center justify-center font-black text-[10px]">
                                  GP
                                </div>
                                <span className="font-black text-xs text-slate-900">Cadastro Guiaponto</span>
                              </div>
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700">
                                Grátis
                              </span>
                            </div>

                            <div className="space-y-2">
                              <motion.div
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.15 }}
                                className="p-2 rounded-xl bg-slate-50 border border-slate-200"
                              >
                                <span className="block text-[9px] font-bold uppercase text-slate-400">
                                  Nome da Empresa
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <Building2 className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                                  <span className="text-[11px] font-extrabold text-slate-900">
                                    Nome da Sua Empresa
                                  </span>
                                </div>
                              </motion.div>

                              <motion.div
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.45 }}
                                className="p-2 rounded-xl bg-slate-50 border border-slate-200"
                              >
                                <span className="block text-[9px] font-bold uppercase text-slate-400">
                                  Localização & Bairro
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <MapPin className="w-3.5 h-3.5 text-[#FE3A18] shrink-0" />
                                  <span className="text-[11px] font-bold text-slate-800">
                                    Seu Bairro · Sua Cidade
                                  </span>
                                </div>
                              </motion.div>

                              <motion.div
                                initial={{ opacity: 0, y: 6 }}
                                animate={{ opacity: 1, y: 0 }}
                                transition={{ delay: 0.75 }}
                                className="p-2 rounded-xl bg-slate-50 border border-slate-200"
                              >
                                <span className="block text-[9px] font-bold uppercase text-slate-400">
                                  WhatsApp Comercial
                                </span>
                                <div className="flex items-center gap-1.5 mt-0.5">
                                  <Phone className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                  <span className="text-[11px] font-mono font-bold text-slate-800">
                                    Seu WhatsApp Comercial
                                  </span>
                                </div>
                              </motion.div>
                            </div>
                          </div>

                          <motion.div
                            initial={{ scale: 0.95, opacity: 0.7 }}
                            animate={{ scale: [0.97, 1.02, 1], opacity: 1 }}
                            transition={{ delay: 1.2, duration: 0.5 }}
                            className="space-y-2 pt-2"
                          >
                            <div className="w-full py-2.5 px-3 rounded-xl bg-emerald-600 text-white font-black text-[11px] flex items-center justify-center gap-1.5 shadow-md">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Empresa Cadastrada!</span>
                            </div>
                            <p className="text-[9px] text-center text-slate-500 font-medium">
                              Dados validados e enviados para publicação...
                            </p>
                          </motion.div>
                        </motion.div>
                      )}

                      {/* SCENE 2: OTIMIZAÇÃO COM IA & SEO LOCAL */}
                      {sceneIndex === 1 && (
                        <motion.div
                          key="scene-seo"
                          initial={{ opacity: 0, x: 18 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -18 }}
                          transition={{ duration: 0.3 }}
                          className="p-3.5 flex-1 flex flex-col justify-between bg-slate-900 text-white"
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                              <div className="flex items-center gap-1.5">
                                <Sparkles className="w-4 h-4 text-[#FE3A18]" />
                                <span className="font-black text-xs">Motor SEO & IA Guiaponto</span>
                              </div>
                              <span className="text-[9px] font-mono text-emerald-400">Schema.org</span>
                            </div>

                            <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 space-y-1.5">
                              <span className="text-[9px] font-bold uppercase text-amber-400">
                                URL Amigável Gerada
                              </span>
                              <p className="text-[10px] font-mono text-sky-300 break-all">
                                guiaponto.com.br/sua-cidade/seu-bairro/sua-empresa
                              </p>
                            </div>

                            <div className="space-y-1.5">
                              <span className="text-[9px] font-bold uppercase text-slate-400">
                                Palavras-Chave Hiperlocais
                              </span>
                              <div className="flex flex-wrap gap-1.5">
                                {[
                                  'restaurante perto de mim',
                                  'almoço executivo na região',
                                  'carnes na brasa'
                                ].map((kw, idx) => (
                                  <motion.span
                                    key={kw}
                                    initial={{ opacity: 0, scale: 0.85 }}
                                    animate={{ opacity: 1, scale: 1 }}
                                    transition={{ delay: 0.25 * (idx + 1) }}
                                    className="px-2 py-1 rounded-lg bg-[#FE3A18]/20 border border-[#FE3A18]/40 text-[10px] font-bold text-orange-200"
                                  >
                                    #{kw}
                                  </motion.span>
                                ))}
                              </div>
                            </div>

                            <motion.div
                              initial={{ opacity: 0, y: 8 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.9 }}
                              className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1"
                            >
                              <div className="flex items-center justify-between text-[10px] font-bold text-emerald-300">
                                <span>Rich Snippet JSON-LD</span>
                                <span>100% Válido</span>
                              </div>
                              <p className="text-[9px] font-mono text-emerald-200/80 leading-relaxed">
                                @type: LocalBusiness · 4.9★ · Brasil
                              </p>
                            </motion.div>
                          </div>

                          <div className="pt-2 flex items-center justify-between text-[10px] text-slate-400 border-t border-slate-800">
                            <span>Preparando sitemap XML...</span>
                            <span className="text-emerald-400 font-bold">Pronto ✓</span>
                          </div>
                        </motion.div>
                      )}

                      {/* SCENE 3: INDEXAÇÃO NO GOOGLE */}
                      {sceneIndex === 2 && (
                        <motion.div
                          key="scene-indexing"
                          initial={{ opacity: 0, x: 18 }}
                          animate={{ opacity: 1, x: 0 }}
                          exit={{ opacity: 0, x: -18 }}
                          transition={{ duration: 0.3 }}
                          className="p-3.5 flex-1 flex flex-col justify-between bg-white"
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                              <div className="flex items-center gap-1.5">
                                <Globe className="w-4 h-4 text-blue-600" />
                                <span className="font-black text-xs text-slate-900">Indexação no Google</span>
                              </div>
                              <span className="text-[9px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
                                Ao Vivo
                              </span>
                            </div>

                            <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5">
                              <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0 shadow-2xs">
                                <img
                                  src="/assets/aistudio/img-2_484d2611.webp"
                                  alt="Robô de indexação Googlebot"
                                  loading="lazy"
                                  decoding="async"
                                  width={38}
                                  height={38}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-contain"
                                />
                              </div>
                              <div className="min-w-0">
                                <span className="block text-[10px] font-black text-slate-900">
                                  Googlebot Smartphone
                                </span>
                                <span className="block text-[9px] text-slate-500 truncate">
                                  Rastreando página comercial...
                                </span>
                              </div>
                            </div>

                            <div className="space-y-2">
                              {[
                                { label: 'Sitemap enviado ao Google Search', delay: 0.2 },
                                { label: 'Dados NAP & Bairro verificados', delay: 0.65 },
                                { label: 'Estrelas & Horário lidos (Rich Snippet)', delay: 1.1 },
                                { label: 'Página indexada nos resultados locais', delay: 1.55 }
                              ].map((step) => (
                                <motion.div
                                  key={step.label}
                                  initial={{ opacity: 0, x: -8 }}
                                  animate={{ opacity: 1, x: 0 }}
                                  transition={{ delay: step.delay }}
                                  className="flex items-center gap-2 p-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80"
                                >
                                  <div className="w-4 h-4 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                                    <Check className="w-2.5 h-2.5" />
                                  </div>
                                  <span className="text-[10px] font-bold text-slate-800 leading-tight">
                                    {step.label}
                                  </span>
                                </motion.div>
                              ))}
                            </div>
                          </div>

                          <div className="p-2 rounded-xl bg-blue-50 border border-blue-200 text-center">
                            <span className="text-[10px] font-extrabold text-blue-900">
                              Exibindo prévia no Google Search →
                            </span>
                          </div>
                        </motion.div>
                      )}

                      {/* SCENE 4: COMO APARECERÁ NA PÁGINA DE BUSCAS DO GOOGLE */}
                      {sceneIndex === 3 && (
                        <motion.div
                          key="scene-google-serp"
                          initial={{ opacity: 0, scale: 0.97 }}
                          animate={{ opacity: 1, scale: 1 }}
                          exit={{ opacity: 0, x: -18 }}
                          transition={{ duration: 0.35 }}
                          className="flex-1 flex flex-col justify-between bg-white"
                        >
                          <div className="p-3 space-y-2.5">
                            {/* Mobile Google Search Header */}
                            <div className="text-center pt-0.5">
                              <span className="text-base font-black tracking-tight">
                                <span className="text-[#4285F4]">G</span>
                                <span className="text-[#EA4335]">o</span>
                                <span className="text-[#FBBC05]">o</span>
                                <span className="text-[#4285F4]">g</span>
                                <span className="text-[#34A853]">l</span>
                                <span className="text-[#EA4335]">e</span>
                              </span>
                            </div>

                            {/* Search Bar */}
                            <div className="flex items-center gap-2 px-3 py-2 rounded-full bg-slate-100 border border-slate-200 shadow-2xs">
                              <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                              <span className="text-[10px] font-semibold text-slate-800 truncate">
                                melhor restaurante perto de mim
                              </span>
                            </div>

                            {/* Google Search Tabs */}
                            <div className="flex items-center gap-3 text-[9px] font-bold text-slate-500 border-b border-slate-100 pb-1.5 px-1">
                              <span className="text-blue-600 border-b-2 border-blue-600 pb-1">
                                Todas
                              </span>
                              <span>Maps</span>
                              <span>Imagens</span>
                              <span>Avaliações</span>
                            </div>

                            {/* Featured Google SERP Result Card */}
                            <motion.div
                              initial={{ opacity: 0, y: 10 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={{ delay: 0.25 }}
                              className="p-2.5 rounded-2xl border-2 border-blue-500/35 bg-blue-50/20 space-y-1.5 shadow-sm"
                            >
                              {/* Site Identity Row */}
                              <div className="flex items-center gap-2">
                                <div className="w-5 h-5 rounded-full bg-[#FE3A18] text-white flex items-center justify-center font-black text-[8px] shrink-0">
                                  GP
                                </div>
                                <div className="min-w-0 leading-tight">
                                  <span className="block text-[10px] font-bold text-slate-900">
                                    Guiaponto Brasil
                                  </span>
                                  <span className="block text-[8px] text-slate-500 truncate">
                                    guiaponto.com.br › sua-cidade › seu-bairro
                                  </span>
                                </div>
                              </div>

                              {/* Blue SERP Title */}
                              <h4 className="text-[12px] font-bold text-[#1A0DAB] leading-snug">
                                Sua Empresa no Topo das Buscas Locais — Guiaponto
                              </h4>

                              {/* Google Rich Snippet Stars */}
                              <div className="flex items-center gap-1 text-[9px] font-bold text-slate-700">
                                <span className="text-amber-500 flex items-center">
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                  <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                </span>
                                <span>Avaliações verificadas</span>
                                <span className="text-slate-300">·</span>
                                <span className="text-emerald-700">Aberto agora</span>
                              </div>

                              {/* SERP Description */}
                              <p className="text-[9.5px] text-slate-600 leading-relaxed line-clamp-3">
                                Página otimizada para SEO local com endereço verificado, serviços em destaque e botão direto para o seu WhatsApp comercial.
                              </p>

                              {/* SERP Sitelink Chips */}
                              <div className="flex flex-wrap gap-1 pt-1">
                                <button
                                  type="button"
                                  onClick={onOpenRegisterModal}
                                  className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[9px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <MessageSquare className="w-2.5 h-2.5" />
                                  <span>Criar Minha Página</span>
                                </button>
                                <span className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-[#1A0DAB] text-[9px] font-semibold inline-flex items-center gap-1">
                                  <span>Ver Perfil</span>
                                  <ExternalLink className="w-2 h-2" />
                                </span>
                              </div>
                            </motion.div>

                            {/* Secondary Ghost Result */}
                            <div className="px-2 pt-1 opacity-45 space-y-1">
                              <div className="h-2 w-28 bg-slate-300 rounded" />
                              <div className="h-2.5 w-44 bg-blue-200 rounded" />
                              <div className="h-2 w-full bg-slate-200 rounded" />
                            </div>
                          </div>

                          <div className="px-3 pb-2.5">
                            <div className="p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-center">
                              <span className="text-[9.5px] font-black text-emerald-800">
                                ✓ Sua empresa no topo das buscas do Google!
                              </span>
                            </div>
                          </div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Interactive Video Player Controls */}
                  <div className="mt-2 pt-1.5 px-1 space-y-2 shrink-0">
                    {/* Chapter Pills */}
                    <div className="grid grid-cols-4 gap-1">
                      {VIDEO_SCENES.map((scene, idx) => {
                        const isCurrent = sceneIndex === idx;
                        const isCompleted = sceneIndex > idx;
                        return (
                          <button
                            key={scene.id}
                            type="button"
                            onClick={() => handleSelectScene(idx)}
                            className={`py-1 px-1 rounded-lg text-[8.5px] font-bold transition-all cursor-pointer truncate text-center ${
                              isCurrent
                                ? 'bg-[#FE3A18] text-white shadow-sm'
                                : isCompleted
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : 'bg-slate-800 text-slate-400 hover:text-white'
                            }`}
                          >
                            {scene.shortLabel}
                          </button>
                        );
                      })}
                    </div>

                    {/* Progress Bar + Play/Pause/Replay */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsPlaying((prev) => !prev)}
                        aria-label={isPlaying ? 'Pausar vídeo animado' : 'Reproduzir vídeo animado'}
                        className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>

                      <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#FE3A18] to-amber-400 transition-all duration-75"
                          style={{ width: `${Math.min(100, totalVideoProgress)}%` }}
                        />
                      </div>

                      <button
                        type="button"
                        onClick={handleReplay}
                        aria-label="Reiniciar vídeo animado"
                        title="Reiniciar"
                        className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                </div>

              </div>
            </motion.div>
          </div>

        </div>

      </div>
    </section>
  );
}
