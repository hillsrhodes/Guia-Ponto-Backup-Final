/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  ArrowRight,
  Award,
  BarChart3,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  Loader2,
  Megaphone,
  MessageSquare,
  MousePointerClick,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Star,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';

export type OfficeTabId =
  | 'overview'
  | 'analytics'
  | 'ads'
  | 'aiStudio'
  | 'leads'
  | 'reviews'
  | 'reports'
  | 'billing'
  | 'gamification'
  | 'settings'
  | 'accountSettings'
  | 'aiSuggestions'
  | 'partners'
  | 'seoOptimizer';

interface TutorialScene {
  id: number;
  shortTitle: string;
  title: string;
  scriptTimestamp: string;
  durationMs: number;
  narration: string;
  takeaways: string[];
  targetTab: OfficeTabId;
  actionLabel: string;
}

import type { BusinessAnalyticsSeriesPoint } from '../../services/businessAnalyticsService';

const TUTORIAL_SCENES: TutorialScene[] = [
  {
    id: 0,
    shortTitle: '1. Olá, Cacilda!',
    title: 'Apresentação da Cacilda & Visão Geral',
    scriptTimestamp: '00:00',
    durationMs: 7500,
    narration:
      'Olá, sou Cacilda, sua assistente virtual aqui no Guiaponto! Seja muito bem-vindo ao Escritório Virtual. Comece pela Visão Geral: acompanhe em um só lugar seus negócios publicados, aparições na busca, visitas à página e cliques no WhatsApp.',
    takeaways: [
      'Apresentação guiada por Cacilda, sua assistente virtual no Guiaponto.',
      'Confira os números reais de aparições na busca, visitas à página e cliques no WhatsApp.',
    ],
    targetTab: 'overview',
    actionLabel: 'Explorar Visão Geral',
  },
  {
    id: 1,
    shortTitle: '2. Tendências IA',
    title: 'Tendências do Setor com Gemini IA',
    scriptTimestamp: '00:30',
    durationMs: 6500,
    narration:
      'Clique em Atualizar com Gemini para descobrir recomendações para a sua categoria e região e aplique sugestões com 1 clique.',
    takeaways: [
      'Explore termos locais relevantes para a categoria do seu negócio.',
      'Aplique títulos e descrições recomendadas diretamente na sua ficha.',
    ],
    targetTab: 'aiSuggestions',
    actionLabel: 'Abrir IA Sugestões',
  },
  {
    id: 2,
    shortTitle: '3. IA Studio',
    title: 'Criador & Editor IA Studio + Meu Negócio',
    scriptTimestamp: '01:15',
    durationMs: 6500,
    narration:
      'Não sabe o que escrever? No IA Studio você informa seu serviço e eu crio títulos, descrições e CTAs alinhados ao seu atendimento.',
    takeaways: [
      'Crie textos claros para sua ficha sem precisar dominar copywriting.',
      'Pause, publique ou edite sua unidade na aba Meu Negócio.',
    ],
    targetTab: 'aiStudio',
    actionLabel: 'Criar Anúncio no IA Studio',
  },
  {
    id: 3,
    shortTitle: '4. SEO Google',
    title: 'Otimizador de SEO & Google Search',
    scriptTimestamp: '02:05',
    durationMs: 6500,
    narration:
      'No Otimizador de SEO você visualiza como sua empresa aparece nos buscadores e organiza palavras-chave do seu bairro e cidade.',
    takeaways: [
      'Prévia estruturada do resultado com URL amigável e cidade de atuação.',
      'Atraia clientes locais que estão pesquisando pelo seu serviço.',
    ],
    targetTab: 'seoOptimizer',
    actionLabel: 'Abrir Otimizador de SEO',
  },
  {
    id: 4,
    shortTitle: '5. Leads & Analytics',
    title: 'CRM Leads WhatsApp & Analytics',
    scriptTimestamp: '02:45',
    durationMs: 6500,
    narration:
      'Cada cliente que entra em contato pelo WhatsApp pode ser acompanhado em Leads WhatsApp, junto com o histórico por período no Dashboard de Analytics.',
    takeaways: [
      'Acompanhe seus contatos pelo WhatsApp em um só painel.',
      'Compare aparições na busca, visitas à página e cliques por período.',
    ],
    targetTab: 'leads',
    actionLabel: 'Ver CRM Leads WhatsApp',
  },
  {
    id: 5,
    shortTitle: '6. Avaliações & XP',
    title: 'Gestão de Avaliações IA & Conquistas',
    scriptTimestamp: '03:25',
    durationMs: 6500,
    narration:
      'Monitore avaliações reais de clientes em Gestão de Avaliações, gere respostas com IA e desbloqueie selos para sua página.',
    takeaways: [
      'Responda avaliações com agilidade via Gemini IA.',
      'Mantenha a ficha completa e atualizada para transmitir confiança.',
    ],
    targetTab: 'reviews',
    actionLabel: 'Ir para Avaliações IA',
  },
  {
    id: 6,
    shortTitle: '7. Checklist',
    title: 'Checklist do Primeiro Dia & Indicações',
    scriptTimestamp: '04:05',
    durationMs: 7000,
    narration:
      'Finalize conferindo seu Perfil e Foto, alertas por e-mail em Configurações e convide parceiros em Indique e Parceiros!',
    takeaways: [
      'Ative notificações por e-mail para acompanhar contatos recebidos.',
      'Confira seu plano e indique empresas parceiras.',
    ],
    targetTab: 'partners',
    actionLabel: 'Abrir Indique & Parceiros',
  },
];

interface OfficeTutorialVideoBannerProps {
  businessName: string;
  categoryName?: string;
  cityName?: string;
  publishedUnitsCount?: number;
  totalUnitsCount?: number;
  searchImpressions?: number;
  pageVisits?: number;
  whatsappClicks?: number;
  periodLabel?: string;
  businessesUnavailable?: boolean;
  analyticsUnavailable?: boolean;
  series?: BusinessAnalyticsSeriesPoint[];
  reviewsCount?: number;
  ratingValue?: number;
  latestLeadName?: string;
  latestLeadWhatsapp?: string;
  isDarkMode?: boolean;
  onNavigateTab: (tab: OfficeTabId) => void;
  onAwardXp?: (amount: number, reason: string) => void;
}

const CACILDA_VOICE_STYLE =
  'Warm, welcoming, clear female Brazilian Portuguese virtual assistant named Cacilda speaking naturally in pt-BR';

export function OfficeTutorialVideoBanner({
  businessName,
  categoryName = 'Negócio Local',
  cityName = 'Brasil',
  publishedUnitsCount = 0,
  totalUnitsCount = 0,
  searchImpressions = 0,
  pageVisits = 0,
  whatsappClicks = 0,
  periodLabel = 'Últimos 30 dias',
  businessesUnavailable = false,
  analyticsUnavailable = false,
  series = [],
  reviewsCount = 0,
  ratingValue = 0,
  latestLeadName,
  latestLeadWhatsapp,
  isDarkMode = false,
  onNavigateTab,
  onAwardXp,
}: OfficeTutorialVideoBannerProps) {
  const [isCollapsed, setIsCollapsed] = useState<boolean>(false);
  const [sceneIndex, setSceneIndex] = useState<number>(0);
  const [sceneProgress, setSceneProgress] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.25 | 1.5>(1);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [isVoiceLoading, setIsVoiceLoading] = useState<boolean>(false);
  const [isAudioSpeaking, setIsAudioSpeaking] = useState<boolean>(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [tutorialCompleted, setTutorialCompleted] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCacheRef = useRef<Map<number, string>>(new Map());
  const pendingFetchesRef = useRef<Map<number, Promise<string | null>>>(new Map());

  const activeScene = TUTORIAL_SCENES[sceneIndex];

  const stopAllAudio = () => {
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setIsAudioSpeaking(false);
    setIsVoiceLoading(false);
  };

  const speakWithWebSpeech = (text: string, onEnded?: () => void) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setIsVoiceLoading(false);
      setIsAudioSpeaking(false);
      onEnded?.();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'pt-BR';
      utterance.rate = Math.max(0.85, Math.min(1.4, playbackSpeed));
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices();
      const ptVoices = voices.filter(
        (v) => v.lang.toLowerCase() === 'pt-br' || v.lang.toLowerCase().startsWith('pt')
      );
      const femalePtVoice =
        ptVoices.find((v) =>
          /(francisca|thalita|raquel|vitória|vitoria|camila|leticia|letícia|luciana|maria|fernanda|helena).*(natural|neural|online)/i.test(
            v.name
          )
        ) ||
        ptVoices.find((v) => /google português do brasil/i.test(v.name)) ||
        ptVoices.find((v) => /(natural|neural)/i.test(v.name)) ||
        ptVoices.find((v) =>
          /luciana|francisca|leticia|letícia|maria|raquel|thalita|vitória|vitoria|camila|fernanda|helena|female|feminina|google português/i.test(
            v.name
          )
        ) ||
        ptVoices[0];

      if (femalePtVoice) {
        utterance.voice = femalePtVoice;
      }

      utterance.onstart = () => {
        setIsVoiceLoading(false);
        setIsAudioSpeaking(true);
      };

      utterance.onend = () => {
        setIsAudioSpeaking(false);
        onEnded?.();
      };

      utterance.onerror = () => {
        setIsAudioSpeaking(false);
        setIsVoiceLoading(false);
        onEnded?.();
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      setIsVoiceLoading(false);
      setIsAudioSpeaking(false);
      onEnded?.();
    }
  };

  const fetchSceneAudioUrl = async (scene: TutorialScene): Promise<string | null> => {
    const cached = audioCacheRef.current.get(scene.id);
    if (cached) return cached;

    const inflight = pendingFetchesRef.current.get(scene.id);
    if (inflight) return inflight;

    const promise = (async () => {
      try {
        const res = await fetch('/api/gemini/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: scene.narration,
            style: CACILDA_VOICE_STYLE,
            voiceName: 'Kore',
          }),
        });

        const data = await res.json().catch(() => ({}));
        if (!res.ok || data?.fallbackWebSpeech || !data?.base64Audio) {
          // Native browser speech fallback will take over smoothly
          return null;
        }

        const mimeType = data.mimeType || 'audio/wav';
        const dataUrl = `data:${mimeType};base64,${data.base64Audio}`;
        audioCacheRef.current.set(scene.id, dataUrl);
        return dataUrl;
      } catch {
        return null;
      } finally {
        pendingFetchesRef.current.delete(scene.id);
      }
    })();

    pendingFetchesRef.current.set(scene.id, promise);
    return promise;
  };

  // Visual timeline progression (holds at 96% when Cacilda voice is still speaking)
  useEffect(() => {
    if (!isPlaying || isCollapsed) return;

    const tickMs = 60;
    const effectiveDuration = activeScene.durationMs / playbackSpeed;
    const stepPct = (tickMs / effectiveDuration) * 100;

    const timer = window.setInterval(() => {
      setSceneProgress((prev) => {
        const next = prev + stepPct;
        if (voiceEnabled && (isVoiceLoading || isAudioSpeaking)) {
          return Math.min(96, next);
        }
        if (next >= 100) {
          setSceneIndex((curr) => (curr + 1) % TUTORIAL_SCENES.length);
          return 0;
        }
        return next;
      });
    }, tickMs);

    return () => window.clearInterval(timer);
  }, [
    isPlaying,
    isCollapsed,
    sceneIndex,
    activeScene.durationMs,
    playbackSpeed,
    voiceEnabled,
    isVoiceLoading,
    isAudioSpeaking,
  ]);

  // Female TTS Narration Engine (Gemini Female Voice 'Kore' via /api/gemini/tts with Native Web Speech Fallback)
  useEffect(() => {
    if (!voiceEnabled || isCollapsed) {
      stopAllAudio();
      return;
    }

    window.dispatchEvent(new CustomEvent('guiaponto-banner-audio-start'));

    if (!isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        setIsAudioSpeaking(false);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.pause();
        setIsAudioSpeaking(false);
      }
      return;
    }

    // Resume existing audio for the same scene if it was only paused
    if (audioRef.current && audioRef.current.dataset.sceneId === String(activeScene.id)) {
      audioRef.current.playbackRate = playbackSpeed;
      audioRef.current
        .play()
        .then(() => setIsAudioSpeaking(true))
        .catch(() => {});
      return;
    }

    let cancelled = false;
    stopAllAudio();
    setVoiceError(null);
    setIsVoiceLoading(true);

    const startNarration = async () => {
      try {
        const audioUrl = await fetchSceneAudioUrl(activeScene);
        if (cancelled) return;

        // If Gemini TTS audio is not available, use Brazilian Portuguese Web Speech API
        if (!audioUrl) {
          speakWithWebSpeech(activeScene.narration, () => {
            if (cancelled) return;
            setSceneIndex((curr) => (curr + 1) % TUTORIAL_SCENES.length);
            setSceneProgress(0);
          });
          return;
        }

        // Pre-fetch next scene smoothly in background if Gemini TTS is active
        const nextScene = TUTORIAL_SCENES[(sceneIndex + 1) % TUTORIAL_SCENES.length];
        if (nextScene && !audioCacheRef.current.has(nextScene.id)) {
          fetchSceneAudioUrl(nextScene).catch(() => {});
        }

        const audio = new Audio(audioUrl);
        audio.dataset.sceneId = String(activeScene.id);
        audio.playbackRate = playbackSpeed;
        audioRef.current = audio;

        audio.onended = () => {
          if (cancelled) return;
          setIsAudioSpeaking(false);
          setSceneIndex((curr) => (curr + 1) % TUTORIAL_SCENES.length);
          setSceneProgress(0);
        };

        audio.onerror = () => {
          if (cancelled) return;
          // Fallback immediately to Web Speech on audio playback error
          speakWithWebSpeech(activeScene.narration, () => {
            if (cancelled) return;
            setSceneIndex((curr) => (curr + 1) % TUTORIAL_SCENES.length);
            setSceneProgress(0);
          });
        };

        await audio.play();
        if (!cancelled) {
          setIsVoiceLoading(false);
          setIsAudioSpeaking(true);
        }
      } catch {
        if (cancelled) return;
        // Ultimate fallback to Web Speech
        speakWithWebSpeech(activeScene.narration, () => {
          if (cancelled) return;
          setSceneIndex((curr) => (curr + 1) % TUTORIAL_SCENES.length);
          setSceneProgress(0);
        });
      }
    };

    startNarration();

    return () => {
      cancelled = true;
    };
  }, [voiceEnabled, isPlaying, isCollapsed, sceneIndex]);

  // Keep playback speed synchronized while audio plays
  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.playbackRate = playbackSpeed;
    }
  }, [playbackSpeed]);

  // Cleanup audio on unmount & stop if per-tab audio tutorial starts
  useEffect(() => {
    const onTabAudioStart = () => {
      stopAllAudio();
      setVoiceEnabled(false);
    };
    window.addEventListener('guiaponto-tab-audio-start', onTabAudioStart);
    return () => {
      window.removeEventListener('guiaponto-tab-audio-start', onTabAudioStart);
      stopAllAudio();
    };
  }, []);

  const handleSelectScene = (idx: number) => {
    stopAllAudio();
    setSceneIndex(idx);
    setSceneProgress(0);
    setIsPlaying(true);
  };

  const handleReplay = () => {
    stopAllAudio();
    setSceneIndex(0);
    setSceneProgress(0);
    setIsPlaying(true);
  };

  const handleListenCacildaFromStart = () => {
    stopAllAudio();
    setVoiceError(null);
    setIsCollapsed(false);
    setSceneIndex(0);
    setSceneProgress(0);
    setIsPlaying(true);
    setVoiceEnabled(true);
  };

  const handleToggleVoice = () => {
    if (voiceEnabled) {
      stopAllAudio();
      setVoiceError(null);
      setVoiceEnabled(false);
    } else {
      setVoiceError(null);
      setIsPlaying(true);
      setVoiceEnabled(true);
    }
  };

  const handleCompleteTutorial = () => {
    if (tutorialCompleted) return;
    setTutorialCompleted(true);
    onAwardXp?.(50, 'Concluiu o Vídeo Tutorial de Boas-Vindas com a Cacilda');
  };

  const totalProgressPct =
    ((sceneIndex + sceneProgress / 100) / TUTORIAL_SCENES.length) * 100;
  const totalSeconds = 47;
  const elapsedSeconds = Math.min(
    totalSeconds,
    Math.round((totalProgressPct / 100) * totalSeconds)
  );
  const formattedClock = `00:${String(elapsedSeconds).padStart(2, '0')}`;

  return (
    <section
      aria-label="Vídeo Tutorial com Cacilda Assistente Virtual do Escritório Virtual"
      className={`rounded-3xl border overflow-hidden shadow-xl transition-colors ${
        isDarkMode
          ? 'bg-slate-900 border-slate-800 text-white'
          : 'bg-white border-slate-200/90 text-slate-900'
      }`}
    >
      {/* Top Bar (Always Visible) */}
      <div
        className={`px-4 sm:px-7 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b ${
          isDarkMode
            ? 'bg-slate-950/70 border-slate-800'
            : 'bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 text-white border-slate-800'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3.5">
          <div className="w-11 h-11 rounded-2xl bg-[#FE3A18] text-white flex items-center justify-center shadow-lg shadow-[#FE3A18]/30 shrink-0 relative">
            <Video className="w-5 h-5" />
            {voiceEnabled && isAudioSpeaking && (
              <span className="absolute -top-1 -right-1 w-3 h-3 rounded-full bg-emerald-400 border-2 border-slate-950 animate-ping" />
            )}
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FE3A18]/20 text-[#FE3A18] border border-[#FE3A18]/30 text-[10px] font-black uppercase tracking-wider">
                <span className="w-1.5 h-1.5 rounded-full bg-[#FE3A18] animate-pulse" />
                Tutorial Oficial · Narrado por Cacilda
              </span>
              <span className="text-[11px] text-slate-400 font-medium">
                Voz Feminina IA · {businessName}
              </span>
            </div>
            <h3 className="text-base sm:text-lg font-black text-white leading-snug">
              Como Aproveitar Todo o Potencial do Seu Escritório Virtual
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {!voiceEnabled && (
            <button
              type="button"
              onClick={handleListenCacildaFromStart}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shadow-md shadow-emerald-600/25"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>Ouvir Cacilda Apresentar</span>
            </button>
          )}

          {tutorialCompleted ? (
            <span className="px-3.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              <span>Tutorial Concluído (+50 XP)</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={handleCompleteTutorial}
              className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-300 text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span>Marcar como Visto (+50 XP)</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {isCollapsed ? (
              <>
                <Play className="w-3.5 h-3.5 text-[#FE3A18]" />
                <span>Abrir Vídeo Tutorial</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </>
            ) : (
              <>
                <span>Minimizar</span>
                <ChevronUp className="w-3.5 h-3.5" />
              </>
            )}
          </button>
        </div>
      </div>

      {/* Expandable Interactive Video Player + Companion Script Panel */}
      <AnimatePresence initial={false}>
        {!isCollapsed && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="grid grid-cols-1 xl:grid-cols-12 bg-slate-950 text-white">
              {/* LEFT 8 COLS: ANIMATED TUTORIAL VIDEO STAGE + PLAYER CONTROLS */}
              <div className="xl:col-span-8 p-4 sm:p-6 flex flex-col justify-between border-b xl:border-b-0 xl:border-r border-slate-800 space-y-4">
                {/* 16:9 Animated Screen Stage */}
                <div className="relative rounded-2xl border border-slate-800 bg-gradient-to-br from-slate-900 via-slate-950 to-slate-900 overflow-hidden min-h-[260px] sm:min-h-[350px] flex flex-col justify-between p-4 sm:p-6">
                  {/* Top Overlay Telemetry Row */}
                  <div className="flex items-center justify-between gap-3 z-10">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2.5 py-1 rounded-lg bg-[#FE3A18] text-white text-[10px] font-black uppercase tracking-wider shrink-0">
                        Cena {sceneIndex + 1} de {TUTORIAL_SCENES.length}
                      </span>
                      <span className="text-xs font-bold text-slate-200 truncate">
                        {activeScene.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {voiceEnabled && (
                        <span className="px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold inline-flex items-center gap-1.5">
                          {isVoiceLoading ? (
                            <>
                              <Loader2 className="w-3 h-3 animate-spin" />
                              <span>Carregando voz...</span>
                            </>
                          ) : isAudioSpeaking ? (
                            <>
                              <Volume2 className="w-3 h-3 text-emerald-400 animate-pulse" />
                              <span>Cacilda falando</span>
                            </>
                          ) : (
                            <>
                              <Volume2 className="w-3 h-3" />
                              <span>Voz pronta</span>
                            </>
                          )}
                        </span>
                      )}
                      <span className="text-[11px] font-mono text-slate-400">
                        {activeScene.scriptTimestamp}
                      </span>
                    </div>
                  </div>

                  {/* Animated Scene Visuals */}
                  <div className="my-4 flex-1 flex items-center justify-center">
                    <AnimatePresence mode="wait">
                      {/* SCENE 0: APRESENTAÇÃO DA CACILDA + VISÃO GERAL */}
                      {sceneIndex === 0 && (
                        <motion.div
                          key="tut-scene-0"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-2xl space-y-3.5"
                        >
                          {/* Cacilda Presenter Intro Card */}
                          <div className="p-3.5 rounded-2xl bg-gradient-to-r from-[#FE3A18]/20 via-rose-500/15 to-amber-500/15 border border-[#FE3A18]/35 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-full bg-gradient-to-br from-[#FE3A18] to-rose-500 text-white font-black text-base flex items-center justify-center shadow-lg shrink-0 ring-2 ring-white/20">
                                C
                              </div>
                              <div>
                                <div className="flex items-center gap-2">
                                  <span className="text-xs sm:text-sm font-black text-white">
                                    Cacilda • Assistente Virtual Guiaponto
                                  </span>
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                    Voz Feminina
                                  </span>
                                </div>
                                <p className="text-[11px] sm:text-xs text-slate-200 mt-0.5">
                                  &ldquo;Olá, sou Cacilda, sua assistente virtual! Vamos explorar seu Escritório.&rdquo;
                                </p>
                              </div>
                            </div>
                            {!voiceEnabled && (
                              <button
                                type="button"
                                onClick={handleToggleVoice}
                                className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                              >
                                <Volume2 className="w-3.5 h-3.5" />
                                <span>Ativar Voz</span>
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                            {[
                              {
                                label: 'Negócios Ativos',
                                value: businessesUnavailable
                                  ? 'Dados indisponíveis'
                                  : `${publishedUnitsCount} ${publishedUnitsCount === 1 ? 'ativo' : 'ativos'}`,
                                sub: businessesUnavailable
                                  ? 'Falha ao carregar cadastro'
                                  : `De ${totalUnitsCount} cadastrado(s)`,
                                icon: Megaphone,
                                color: 'text-emerald-400 bg-emerald-500/15 border-emerald-500/30',
                              },
                              {
                                label: 'Aparições na busca',
                                value: analyticsUnavailable
                                  ? 'Dados indisponíveis'
                                  : searchImpressions.toLocaleString('pt-BR'),
                                sub: analyticsUnavailable ? periodLabel : `${periodLabel} · Buscas`,
                                icon: Search,
                                color: 'text-sky-400 bg-sky-500/15 border-sky-500/30',
                              },
                              {
                                label: 'Visitas à página',
                                value: analyticsUnavailable
                                  ? 'Dados indisponíveis'
                                  : pageVisits.toLocaleString('pt-BR'),
                                sub: analyticsUnavailable ? periodLabel : `${periodLabel} · Página`,
                                icon: Award,
                                color: 'text-indigo-400 bg-indigo-500/15 border-indigo-500/30',
                              },
                              {
                                label: 'Cliques no WhatsApp',
                                value: analyticsUnavailable
                                  ? 'Dados indisponíveis'
                                  : whatsappClicks.toLocaleString('pt-BR'),
                                sub: analyticsUnavailable ? periodLabel : `${periodLabel} · WhatsApp`,
                                icon: MousePointerClick,
                                color: 'text-[#FE3A18] bg-[#FE3A18]/15 border-[#FE3A18]/30',
                              },
                            ].map((kpi, idx) => {
                              const Icon = kpi.icon;
                              return (
                                <motion.div
                                  key={kpi.label}
                                  initial={{ opacity: 0, scale: 0.92 }}
                                  animate={{ opacity: 1, scale: 1 }}
                                  transition={{ delay: 0.12 * idx }}
                                  className="p-3.5 rounded-2xl bg-slate-900/90 border border-slate-700/80 space-y-1.5"
                                >
                                  <div className={`w-8 h-8 rounded-xl border flex items-center justify-center ${kpi.color}`}>
                                    <Icon className="w-4 h-4" />
                                  </div>
                                  <div className="text-[10px] font-bold text-slate-400 uppercase">
                                    {kpi.label}
                                  </div>
                                  <div className="text-base sm:text-lg font-black font-mono tabular-nums text-white break-words">
                                    {kpi.value}
                                  </div>
                                  <div className="text-[11px] font-semibold text-emerald-400">
                                    {kpi.sub}
                                  </div>
                                </motion.div>
                              );
                            })}
                          </div>
                        </motion.div>
                      )}

                      {/* SCENE 1: TENDÊNCIAS COM GEMINI IA */}
                      {sceneIndex === 1 && (
                        <motion.div
                          key="tut-scene-1"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-2xl bg-gradient-to-br from-indigo-950/80 to-slate-900 border border-indigo-500/35 rounded-2xl p-5 space-y-4"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <Bot className="w-5 h-5 text-indigo-400" />
                              <span className="text-sm font-black text-white">
                                Tendências do Setor · Gemini IA
                              </span>
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-indigo-500/20 text-indigo-200 text-xs font-bold inline-flex items-center gap-1">
                              <Flame className="w-3.5 h-3.5" />
                              {categoryName} · {cityName}
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-2">
                            {[
                              categoryName,
                              cityName,
                              'Atendimento pelo WhatsApp',
                            ].map((tag, i) => (
                              <motion.span
                                key={tag}
                                initial={{ opacity: 0, x: -8 }}
                                animate={{ opacity: 1, x: 0 }}
                                transition={{ delay: 0.2 * (i + 1) }}
                                className="px-3 py-1.5 rounded-xl bg-indigo-500/20 border border-indigo-400/30 text-xs font-bold text-indigo-200"
                              >
                                {tag}
                              </motion.span>
                            ))}
                          </div>

                          <motion.div
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            transition={{ delay: 0.7 }}
                            className="p-3 rounded-xl bg-slate-950/80 border border-emerald-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3"
                          >
                            <span className="text-xs text-slate-200 min-w-0 break-words sm:truncate">
                              Sugestão para {businessName}: destaque horário, endereço e contato no WhatsApp.
                            </span>
                            <span className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-bold shrink-0 self-start sm:self-center">
                              Abrir Sugestões IA
                            </span>
                          </motion.div>
                        </motion.div>
                      )}

                      {/* SCENE 2: IA STUDIO + MEUS ANÚNCIOS */}
                      {sceneIndex === 2 && (
                        <motion.div
                          key="tut-scene-2"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-2 gap-4"
                        >
                          <div className="p-4 rounded-2xl bg-slate-900 border border-slate-700 space-y-2.5">
                            <div className="flex items-center gap-2 text-xs font-bold text-[#FE3A18]">
                              <Sparkles className="w-4 h-4" />
                              <span>Dados da Unidade</span>
                            </div>
                            <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                              Empresa: <strong className="text-white">{businessName}</strong>
                            </div>
                            <div className="p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300">
                              Segmento: <strong className="text-emerald-400">{categoryName}</strong>
                            </div>
                          </div>

                          <motion.div
                            initial={{ opacity: 0, scale: 0.95 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: 0.45 }}
                            className="p-4 rounded-2xl bg-emerald-950/35 border border-emerald-500/40 space-y-2.5"
                          >
                            <div className="flex items-center justify-between text-xs font-bold text-emerald-400">
                              <span>Copy Estruturada na Ficha</span>
                              <span>IA Studio</span>
                            </div>
                            <div className="text-xs font-black text-white">
                              {businessName} em {cityName}
                            </div>
                            <p className="text-[11px] text-slate-300 leading-relaxed">
                              Apresente seus diferenciais e direcione clientes para o botão do WhatsApp na sua ficha pública.
                            </p>
                          </motion.div>
                        </motion.div>
                      )}

                      {/* SCENE 3: OTIMIZADOR DE SEO & GOOGLE SEARCH */}
                      {sceneIndex === 3 && (
                        <motion.div
                          key="tut-scene-3"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-xl bg-white text-slate-900 rounded-2xl p-4 sm:p-5 space-y-2.5 shadow-xl"
                        >
                          <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-200 text-xs text-slate-700">
                            <Search className="w-3.5 h-3.5 text-blue-600" />
                            <span>{businessName.toLowerCase()} {cityName.toLowerCase()}</span>
                          </div>
                          <div className="pt-1 space-y-1 min-w-0">
                            <div className="text-[10px] text-slate-500 font-mono truncate">
                              guiaponto.com.br › {cityName.toLowerCase().replace(/\s+/g, '-')} › {businessName.toLowerCase().replace(/\s+/g, '-')}
                            </div>
                            <div className="text-sm font-bold text-[#1A0DAB] flex items-center gap-1.5">
                              <span>{businessName} — {categoryName} em {cityName}</span>
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            </div>
                            <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                              {reviewsCount > 0 ? (
                                <>
                                  <span className="flex items-center text-amber-500">
                                    {[1, 2, 3, 4, 5].map((s) => (
                                      <Star key={s} className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                    ))}
                                  </span>
                                  <span>
                                    {ratingValue.toFixed(1).replace('.', ',')} ({reviewsCount}{' '}
                                    {reviewsCount === 1 ? 'avaliação verificada' : 'avaliações verificadas'})
                                  </span>
                                </>
                              ) : (
                                <span className="text-slate-600">Sem avaliações registradas ainda</span>
                              )}
                            </div>
                          </div>
                        </motion.div>
                      )}

                      {/* SCENE 4: LEADS WHATSAPP + ANALYTICS */}
                      {sceneIndex === 4 && (
                        <motion.div
                          key="tut-scene-4"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-12 gap-4 items-stretch"
                        >
                          <div className="sm:col-span-7 p-4 rounded-2xl bg-slate-900 border border-emerald-500/35 space-y-3">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-bold text-emerald-400 flex items-center gap-1.5">
                                <MessageSquare className="w-4 h-4" />
                                Contatos & Cliques ({periodLabel})
                              </span>
                              <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                                {analyticsUnavailable ? 'Indisponível' : `${whatsappClicks} clique(s)`}
                              </span>
                            </div>
                            {latestLeadName ? (
                              <div className="text-xs text-slate-200 space-y-1">
                                <div>
                                  <strong>Último lead:</strong> {latestLeadName}
                                  {latestLeadWhatsapp ? ` · ${latestLeadWhatsapp}` : ''}
                                </div>
                                <div className="text-slate-400">Registrado para {businessName}</div>
                              </div>
                            ) : (
                              <div className="text-xs text-slate-300 space-y-1">
                                <div>
                                  {analyticsUnavailable
                                    ? 'Dados indisponíveis no momento.'
                                    : whatsappClicks > 0
                                    ? `${whatsappClicks} clique(s) no WhatsApp registrados em ${periodLabel}.`
                                    : `Nenhum clique no WhatsApp registrado em ${periodLabel}.`}
                                </div>
                                <div className="text-slate-400">
                                  Os leads recebidos aparecem na aba Leads WhatsApp.
                                </div>
                              </div>
                            )}
                            <div className="px-3 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5">
                              <Check className="w-3.5 h-3.5" />
                              <span>Abrir Leads WhatsApp</span>
                            </div>
                          </div>

                          <div className="sm:col-span-5 p-4 rounded-2xl bg-slate-900 border border-slate-700 flex flex-col justify-between">
                            <div className="text-xs font-bold text-slate-300 flex items-center gap-1.5">
                              <BarChart3 className="w-4 h-4 text-[#FE3A18]" />
                              <span>Atividade ({periodLabel})</span>
                            </div>
                            {analyticsUnavailable ? (
                              <div className="py-6 text-xs font-bold text-rose-300 text-center">
                                Dados indisponíveis
                              </div>
                            ) : (
                              <>
                                {(() => {
                                  const recentBuckets = series.slice(-6);
                                  const maxVal = Math.max(
                                    1,
                                    ...recentBuckets.map(
                                      (pt) => pt.searchImpressions + pt.pageVisits + pt.whatsappClicks
                                    )
                                  );
                                  const heights =
                                    recentBuckets.length > 0
                                      ? recentBuckets.map((pt) => {
                                          const total =
                                            pt.searchImpressions + pt.pageVisits + pt.whatsappClicks;
                                          return total > 0 ? Math.max(12, Math.round((total / maxVal) * 100)) : 4;
                                        })
                                      : [4, 4, 4, 4, 4, 4];
                                  return (
                                    <div className="flex items-end gap-2 h-20 pt-2">
                                      {heights.map((h, idx) => (
                                        <motion.div
                                          key={idx}
                                          initial={{ height: 0 }}
                                          animate={{ height: `${h}%` }}
                                          transition={{ delay: 0.08 * idx, duration: 0.4 }}
                                          className="flex-1 rounded-t-md bg-gradient-to-t from-[#FE3A18] to-amber-400"
                                        />
                                      ))}
                                    </div>
                                  );
                                })()}
                                <div className="text-[11px] font-mono text-emerald-400 font-bold">
                                  Visitas → Cliques:{' '}
                                  {pageVisits > 0
                                    ? `${((whatsappClicks / pageVisits) * 100).toFixed(1)}%`
                                    : '0%'}
                                </div>
                              </>
                            )}
                          </div>
                        </motion.div>
                      )}

                      {/* SCENE 5: GESTÃO DE AVALIAÇÕES IA + CONQUISTAS */}
                      {sceneIndex === 5 && (
                        <motion.div
                          key="tut-scene-5"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-2xl p-5 rounded-2xl bg-slate-900 border border-amber-500/35 space-y-3"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <div className="flex items-center text-amber-400">
                                {[1, 2, 3, 4, 5].map((s) => (
                                  <Star key={s} className="w-4 h-4 fill-amber-400" />
                                ))}
                              </div>
                              <span className="text-xs font-bold text-white">
                                Mariana C. · Consumidor Verificado
                              </span>
                            </div>
                            <span className="px-2.5 py-1 rounded-lg bg-amber-500/20 text-amber-300 text-[10px] font-black shrink-0">
                              +90 XP Resposta IA
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 italic">
                            &ldquo;Atendimento rápido pelo WhatsApp e serviço impecável!&rdquo;
                          </p>
                          <motion.div
                            initial={{ opacity: 0, y: 6 }}
                            animate={{ opacity: 1, y: 0 }}
                            transition={{ delay: 0.5 }}
                            className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200"
                          >
                            <strong className="text-emerald-400">Resposta sugerida pela Cacilda IA:</strong> &ldquo;Muito obrigado, Mariana! Ficamos felizes com sua avaliação 5★. Conte sempre com a equipe {businessName}!&rdquo;
                          </motion.div>
                        </motion.div>
                      )}

                      {/* SCENE 6: CHECKLIST DO PRIMEIRO DIA */}
                      {sceneIndex === 6 && (
                        <motion.div
                          key="tut-scene-6"
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -12 }}
                          transition={{ duration: 0.3 }}
                          className="w-full max-w-xl grid grid-cols-1 sm:grid-cols-2 gap-2.5"
                        >
                          {[
                            '1. Perfil, Foto e Alertas por E-mail',
                            '2. Primeiro Anúncio criado no IA Studio',
                            '3. Palavras-chave locais no Otimizador SEO',
                            '4. Indique & Parceiros ativado (+500 XP)',
                          ].map((item, idx) => (
                            <motion.div
                              key={item}
                              initial={{ opacity: 0, x: -10 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{ delay: 0.2 * idx }}
                              className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-500/35 flex items-center gap-2.5 text-xs font-bold text-white"
                            >
                              <div className="w-5 h-5 rounded-full bg-emerald-500 text-slate-950 flex items-center justify-center shrink-0">
                                <Check className="w-3.5 h-3.5" />
                              </div>
                              <span>{item}</span>
                            </motion.div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>

                  {/* Synchronized Narration Subtitle Bar with Cacilda Avatar */}
                  <div className="z-10 p-3 rounded-xl bg-black/75 border border-white/10 backdrop-blur-sm flex items-start sm:items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#FE3A18] to-rose-500 text-white font-black text-xs flex items-center justify-center shrink-0 shadow">
                      C
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 mb-0.5">
                        <span className="text-[10px] font-black uppercase tracking-wider text-rose-400">
                          Cacilda • Assistente Virtual
                        </span>
                      </div>
                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed font-medium">
                        &ldquo;{activeScene.narration}&rdquo;
                      </p>
                    </div>
                  </div>
                </div>

                {voiceError && (
                  <div className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>{voiceError}</span>
                  </div>
                )}

                {/* Video Timeline & Player Controls */}
                <div className="space-y-3">
                  {/* Chapter Pills */}
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                    {TUTORIAL_SCENES.map((scene, idx) => {
                      const isCurrent = sceneIndex === idx;
                      const isDone = sceneIndex > idx;
                      return (
                        <button
                          key={scene.id}
                          type="button"
                          onClick={() => handleSelectScene(idx)}
                          className={`px-3 py-1.5 rounded-xl text-[11px] font-bold whitespace-nowrap transition-all cursor-pointer ${
                            isCurrent
                              ? 'bg-[#FE3A18] text-white shadow-sm'
                              : isDone
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25'
                              : 'bg-slate-900 text-slate-400 hover:text-white border border-slate-800'
                          }`}
                        >
                          {scene.shortTitle}
                        </button>
                      );
                    })}
                  </div>

                  {/* Scrub Bar & Control Buttons */}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setIsPlaying((prev) => !prev)}
                      aria-label={isPlaying ? 'Pausar tutorial' : 'Reproduzir tutorial'}
                      className="w-9 h-9 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
                    </button>

                    <button
                      type="button"
                      onClick={handleReplay}
                      aria-label="Reiniciar tutorial"
                      title="Reiniciar do início"
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center transition-colors cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>

                    <div className="flex-1 min-w-[120px] h-2 bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-[#FE3A18] to-amber-400 transition-all duration-75"
                        style={{ width: `${Math.min(100, totalProgressPct)}%` }}
                      />
                    </div>

                    <span className="text-xs font-mono tabular-nums text-slate-400 shrink-0">
                      {formattedClock} / 00:47
                    </span>

                    <button
                      type="button"
                      onClick={() =>
                        setPlaybackSpeed((prev) =>
                          prev === 1 ? 1.25 : prev === 1.25 ? 1.5 : 1
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-mono font-bold text-slate-200 cursor-pointer shrink-0"
                    >
                      {playbackSpeed}x
                    </button>

                    <button
                      type="button"
                      onClick={handleToggleVoice}
                      aria-label={
                        voiceEnabled
                          ? 'Desativar voz feminina da Cacilda'
                          : 'Ativar voz feminina da Cacilda'
                      }
                      className={`px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 ${
                        voiceEnabled
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                      }`}
                    >
                      {isVoiceLoading ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : voiceEnabled ? (
                        <Volume2 className="w-3.5 h-3.5" />
                      ) : (
                        <VolumeX className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {voiceEnabled ? 'Cacilda (Voz Ativa)' : 'Ouvir Cacilda (Voz Feminina)'}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* RIGHT 4 COLS: CHAPTER GUIDE & DIRECT TOOL LAUNCHER */}
              <div className="xl:col-span-4 p-5 sm:p-6 bg-slate-900/60 flex flex-col justify-between space-y-5">
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-black uppercase tracking-wider text-amber-400">
                      Passo {sceneIndex + 1} do Guia Iniciante
                    </span>
                    <span className="font-mono text-slate-400">{activeScene.scriptTimestamp}</span>
                  </div>

                  <h4 className="text-lg font-black text-white leading-snug">
                    {activeScene.title}
                  </h4>

                  <div className="space-y-2.5">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block">
                      O que a Cacilda mostra aqui:
                    </span>
                    <ul className="space-y-2.5">
                      {activeScene.takeaways.map((tip) => (
                        <li
                          key={tip}
                          className="flex items-start gap-2.5 text-xs text-slate-200 leading-relaxed"
                        >
                          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="space-y-2.5 pt-4 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => onNavigateTab(activeScene.targetTab)}
                    className="w-full py-3 px-4 rounded-xl bg-[#FE3A18] hover:bg-[#e33315] text-white font-bold text-xs sm:text-sm transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#FE3A18]/25"
                  >
                    <span>{activeScene.actionLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <p className="text-[11px] text-center text-slate-400">
                    Clique acima para abrir esta ferramenta diretamente no seu Escritório Virtual.
                  </p>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
