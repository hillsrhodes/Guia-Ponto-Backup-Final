import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  FileText,
  Headphones,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { TabAudioTutorialScript } from '../../data/tabAudioTutorials';

const AUTO_NARRATE_STORAGE_KEY = 'guiaponto_tab_audio_auto_v1';
const CACILDA_FEMALE_VOICE_STYLE =
  'Warm, articulate, friendly Brazilian Portuguese female voice named Cacilda explaining clearly how this user dashboard tab works';

// Module-level audio cache across tab switches so revisited tabs play instantaneously
const tabAudioUrlCache = new Map<string, string>();
const tabAudioPendingCache = new Map<string, Promise<string | null>>();

function formatTimeSeconds(totalSecs: number): string {
  const safe = Math.max(0, Math.round(totalSecs));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function readStoredAutoNarrate(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTO_NARRATE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

interface TabAudioTutorialBarProps {
  script: TabAudioTutorialScript;
  isDarkMode?: boolean;
  compact?: boolean;
}

export function TabAudioTutorialBar({
  script,
  isDarkMode = false,
  compact = false,
}: TabAudioTutorialBarProps) {
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(script.estimatedSeconds);
  const [playbackSpeed, setPlaybackSpeed] = useState<1 | 1.25 | 1.5>(1);
  const [showTranscript, setShowTranscript] = useState(false);
  const [autoNarrateOnSwitch, setAutoNarrateOnSwitch] = useState<boolean>(readStoredAutoNarrate);
  const [voiceModeLabel, setVoiceModeLabel] = useState<'IA Feminina (Neural)' | 'Voz Local (Navegador)'>(
    'IA Feminina (Neural)'
  );
  const [fallbackNotice, setFallbackNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const speechIntervalRef = useRef<number | null>(null);
  const playbackSessionRef = useRef<number>(0);
  const previousScriptIdRef = useRef<string>(script.id);
  const isPlayingRef = useRef<boolean>(false);

  useEffect(() => {
    isPlayingRef.current = isPlaying;
  }, [isPlaying]);

  const clearSpeechTimer = useCallback(() => {
    if (speechIntervalRef.current !== null) {
      window.clearInterval(speechIntervalRef.current);
      speechIntervalRef.current = null;
    }
  }, []);

  const stopPlayback = useCallback(
    (resetProgress = false) => {
      playbackSessionRef.current += 1;
      clearSpeechTimer();

      if (audioRef.current) {
        audioRef.current.onended = null;
        audioRef.current.onerror = null;
        audioRef.current.ontimeupdate = null;
        audioRef.current.onloadedmetadata = null;
        audioRef.current.pause();
        audioRef.current = null;
      }

      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // ignore
        }
      }

      setIsLoading(false);
      setIsPlaying(false);
      if (resetProgress) {
        setProgressPct(0);
        setElapsedSeconds(0);
      }
    },
    [clearSpeechTimer]
  );

  const fetchFemaleTtsAudio = useCallback(
    async (target: TabAudioTutorialScript): Promise<string | null> => {
      const cached = tabAudioUrlCache.get(target.id);
      if (cached) return cached;

      const inflight = tabAudioPendingCache.get(target.id);
      if (inflight) return inflight;

      const promise = (async () => {
        try {
          const res = await fetch('/api/gemini/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              text: target.narration,
              style: CACILDA_FEMALE_VOICE_STYLE,
              voiceName: 'Kore',
            }),
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok || data?.fallbackWebSpeech || !data?.base64Audio) {
            if (data?.creditsDepleted) {
              setFallbackNotice('Créditos da API Gemini esgotados no projeto — usando voz local do navegador.');
            } else if (data?.rateLimited) {
              setFallbackNotice('Limite temporário da API Gemini — usando voz local do navegador.');
            } else if (data?.message) {
              setFallbackNotice(data.message);
            }
            return null;
          }

          setFallbackNotice(null);
          const mimeType = data.mimeType || 'audio/wav';
          const dataUrl = `data:${mimeType};base64,${data.base64Audio}`;
          tabAudioUrlCache.set(target.id, dataUrl);
          return dataUrl;
        } catch {
          return null;
        } finally {
          tabAudioPendingCache.delete(target.id);
        }
      })();

      tabAudioPendingCache.set(target.id, promise);
      return promise;
    },
    []
  );

  const speakFemaleWebSpeech = useCallback(
    (target: TabAudioTutorialScript, sessionId: number) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
        setIsLoading(false);
        setIsPlaying(false);
        return;
      }

      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(target.narration);
        utterance.lang = 'pt-BR';
        utterance.rate = Math.max(0.85, Math.min(1.45, playbackSpeed));
        utterance.pitch = 1.0;

        const voices = window.speechSynthesis.getVoices();
        const ptVoices = voices.filter(
          (v) =>
            v.lang.toLowerCase() === 'pt-br' || v.lang.toLowerCase().startsWith('pt')
        );
        // Prefer Natural/Neural or Google pt-BR female voices first so fallback sounds as natural as possible
        const femaleVoice =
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

        if (femaleVoice) {
          utterance.voice = femaleVoice;
        }

        setVoiceModeLabel('Voz Local (Navegador)');
        const estDuration = Math.max(8, target.estimatedSeconds);
        setDurationSeconds(estDuration);
        const startedAt = Date.now();

        utterance.onstart = () => {
          if (playbackSessionRef.current !== sessionId) return;
          setIsLoading(false);
          setIsPlaying(true);
          clearSpeechTimer();
          speechIntervalRef.current = window.setInterval(() => {
            if (playbackSessionRef.current !== sessionId) {
              clearSpeechTimer();
              return;
            }
            const elapsed = ((Date.now() - startedAt) / 1000) * playbackSpeed;
            const pct = Math.min(97, (elapsed / estDuration) * 100);
            setElapsedSeconds(Math.min(estDuration, elapsed));
            setProgressPct(pct);
          }, 250);
        };

        utterance.onend = () => {
          if (playbackSessionRef.current !== sessionId) return;
          clearSpeechTimer();
          setIsPlaying(false);
          setProgressPct(100);
          setElapsedSeconds(estDuration);
        };

        utterance.onerror = () => {
          if (playbackSessionRef.current !== sessionId) return;
          clearSpeechTimer();
          setIsLoading(false);
          setIsPlaying(false);
        };

        window.speechSynthesis.speak(utterance);
      } catch {
        setIsLoading(false);
        setIsPlaying(false);
      }
    },
    [clearSpeechTimer, playbackSpeed]
  );

  const startNarration = useCallback(
    async (target: TabAudioTutorialScript) => {
      stopPlayback(true);
      const sessionId = playbackSessionRef.current;

      // Pause OfficeTutorialVideoBanner audio if active
      window.dispatchEvent(new CustomEvent('guiaponto-tab-audio-start'));

      setIsLoading(true);
      setDurationSeconds(target.estimatedSeconds);

      const audioUrl = await fetchFemaleTtsAudio(target);
      if (playbackSessionRef.current !== sessionId) return;

      if (!audioUrl) {
        speakFemaleWebSpeech(target, sessionId);
        return;
      }

      try {
        const audio = new Audio(audioUrl);
        audio.playbackRate = playbackSpeed;
        audioRef.current = audio;
        setVoiceModeLabel('IA Feminina (Neural)');
        setFallbackNotice(null);

        audio.onloadedmetadata = () => {
          if (playbackSessionRef.current !== sessionId) return;
          if (Number.isFinite(audio.duration) && audio.duration > 0) {
            setDurationSeconds(Math.round(audio.duration));
          }
        };

        audio.ontimeupdate = () => {
          if (playbackSessionRef.current !== sessionId) return;
          const total =
            Number.isFinite(audio.duration) && audio.duration > 0
              ? audio.duration
              : target.estimatedSeconds;
          setElapsedSeconds(audio.currentTime);
          setProgressPct(Math.min(100, (audio.currentTime / total) * 100));
        };

        audio.onended = () => {
          if (playbackSessionRef.current !== sessionId) return;
          setIsPlaying(false);
          setProgressPct(100);
          setElapsedSeconds(
            Number.isFinite(audio.duration) && audio.duration > 0
              ? Math.round(audio.duration)
              : target.estimatedSeconds
          );
        };

        audio.onerror = () => {
          if (playbackSessionRef.current !== sessionId) return;
          speakFemaleWebSpeech(target, sessionId);
        };

        await audio.play();
        if (playbackSessionRef.current !== sessionId) {
          audio.pause();
          return;
        }
        setIsLoading(false);
        setIsPlaying(true);
      } catch (playErr: any) {
        if (playbackSessionRef.current !== sessionId) return;
        // If browser blocked autoplay without direct audio click, fallback silently to ready state
        if (playErr?.name === 'NotAllowedError') {
          setIsLoading(false);
          setIsPlaying(false);
          return;
        }
        speakFemaleWebSpeech(target, sessionId);
      }
    },
    [fetchFemaleTtsAudio, playbackSpeed, speakFemaleWebSpeech, stopPlayback]
  );

  const handleTogglePlay = () => {
    if (isLoading) {
      stopPlayback(false);
      return;
    }

    if (isPlaying) {
      if (audioRef.current) {
        audioRef.current.pause();
        setIsPlaying(false);
        return;
      }
      // Web speech does not reliably resume across browsers; stop cleanly
      stopPlayback(false);
      return;
    }

    // Resume existing paused HTMLAudioElement if still on same track and not finished
    if (
      audioRef.current &&
      audioRef.current.currentTime > 0 &&
      !audioRef.current.ended
    ) {
      window.dispatchEvent(new CustomEvent('guiaponto-tab-audio-start'));
      audioRef.current.playbackRate = playbackSpeed;
      audioRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => {
          startNarration(script);
        });
      return;
    }

    startNarration(script);
  };

  const handleReplay = () => {
    startNarration(script);
  };

  const handleCycleSpeed = () => {
    const next: 1 | 1.25 | 1.5 =
      playbackSpeed === 1 ? 1.25 : playbackSpeed === 1.25 ? 1.5 : 1;
    setPlaybackSpeed(next);
    if (audioRef.current) {
      audioRef.current.playbackRate = next;
    }
  };

  const handleToggleAutoNarrate = () => {
    const next = !autoNarrateOnSwitch;
    setAutoNarrateOnSwitch(next);
    try {
      window.localStorage.setItem(AUTO_NARRATE_STORAGE_KEY, String(next));
    } catch {
      // ignore
    }
  };

  // Stop if OfficeTutorialVideoBanner starts speaking
  useEffect(() => {
    const onBannerStart = () => {
      stopPlayback(false);
    };
    window.addEventListener('guiaponto-banner-audio-start', onBannerStart);
    return () => {
      window.removeEventListener('guiaponto-banner-audio-start', onBannerStart);
    };
  }, [stopPlayback]);

  // Handle switching between tabs: auto-explain only when explicitly enabled by the user
  useEffect(() => {
    if (previousScriptIdRef.current === script.id) return;
    previousScriptIdRef.current = script.id;

    setDurationSeconds(script.estimatedSeconds);
    setProgressPct(0);
    setElapsedSeconds(0);

    if (autoNarrateOnSwitch) {
      startNarration(script);
    } else {
      stopPlayback(true);
    }
  }, [script, autoNarrateOnSwitch, startNarration, stopPlayback]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopPlayback(true);
    };
  }, [stopPlayback]);

  const containerTheme = isDarkMode
    ? 'bg-slate-900/95 border-slate-800 text-slate-100'
    : 'bg-white border-slate-200/90 text-slate-900 shadow-sm';

  const subtleText = isDarkMode ? 'text-slate-400' : 'text-slate-600';
  const pillTheme = isDarkMode
    ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border-slate-700'
    : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border-slate-200';

  return (
    <div
      className={`rounded-2xl border overflow-hidden transition-colors ${containerTheme}`}
      role="region"
      aria-label={`Tutorial em áudio da aba ${script.tabTitle}`}
    >
      <div
        className={`${
          compact ? 'px-3.5 py-3' : 'px-4 py-3.5 sm:px-5 sm:py-4'
        } flex flex-col lg:flex-row lg:items-center justify-between gap-3`}
      >
        {/* Left: Female Guide Identity & Tab Explanation Summary */}
        <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
          <div className="relative shrink-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center font-black text-white shadow-md transition-all ${
                isPlaying
                  ? 'bg-gradient-to-br from-[#FE3A18] to-amber-500 ring-2 ring-[#FE3A18]/30'
                  : 'bg-slate-900 dark:bg-[#FE3A18]'
              }`}
            >
              {isLoading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <Volume2 className="w-4 h-4 animate-pulse" />
              ) : (
                <Headphones className="w-4 h-4" />
              )}
            </div>
            {isPlaying && (
              <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-white" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md bg-[#FE3A18]/10 text-[#FE3A18]">
                <Sparkles className="w-3 h-3 shrink-0" />
                Tutorial em Áudio · Cacilda (Voz Feminina)
              </span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                  isDarkMode
                    ? 'bg-slate-800 border-slate-700 text-emerald-300'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                }`}
              >
                {voiceModeLabel}
              </span>
            </div>

            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-1">
              <span className="text-xs sm:text-sm font-extrabold truncate">
                {script.tabTitle}
              </span>
              <span className={`text-xs truncate ${subtleText}`}>
                — {script.subtitle}
              </span>
            </div>
          </div>
        </div>

        {/* Right: Audio Playback Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            className={`px-3.5 py-2 rounded-xl font-extrabold text-xs flex items-center gap-1.5 transition-all cursor-pointer shadow-sm ${
              isPlaying
                ? 'bg-slate-900 hover:bg-slate-800 text-white border border-slate-700'
                : 'bg-[#FE3A18] hover:bg-[#e33315] text-white shadow-[#FE3A18]/25'
            }`}
          >
            {isLoading ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span>Carregando voz...</span>
              </>
            ) : isPlaying ? (
              <>
                <Pause className="w-3.5 h-3.5 shrink-0" />
                <span>Pausar Áudio</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 shrink-0 fill-current" />
                <span>Ouvir Explicação</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleReplay}
            title="Ouvir explicação desta aba desde o início"
            aria-label="Reiniciar áudio da aba"
            className={`p-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer ${pillTheme}`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={handleCycleSpeed}
            title="Alterar velocidade de reprodução"
            className={`px-2.5 py-2 rounded-xl border text-xs font-mono font-bold transition-colors cursor-pointer ${pillTheme}`}
          >
            {playbackSpeed}x
          </button>

          <button
            type="button"
            onClick={handleToggleAutoNarrate}
            title={
              autoNarrateOnSwitch
                ? 'Narração automática ao trocar de aba está ativada (clique para desativar)'
                : 'Narração automática ao trocar de aba está desativada (clique para ativar)'
            }
            className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 transition-colors cursor-pointer ${
              autoNarrateOnSwitch
                ? isDarkMode
                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : pillTheme
            }`}
          >
            {autoNarrateOnSwitch ? (
              <Volume2 className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="hidden sm:inline">
              {autoNarrateOnSwitch ? 'Auto ao trocar: ON' : 'Auto ao trocar: OFF'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setShowTranscript((prev) => !prev)}
            aria-expanded={showTranscript}
            className={`px-2.5 py-2 rounded-xl border text-[11px] font-bold flex items-center gap-1 transition-colors cursor-pointer ${
              showTranscript
                ? 'bg-indigo-600 border-indigo-600 text-white'
                : pillTheme
            }`}
          >
            <FileText className="w-3.5 h-3.5 shrink-0" />
            <span>Roteiro</span>
          </button>

          <span
            className={`text-[11px] font-mono tabular-nums pl-1 ${subtleText}`}
          >
            {formatTimeSeconds(elapsedSeconds)} / {formatTimeSeconds(durationSeconds)}
          </span>
        </div>
      </div>

      {/* Expandable Transcript & Key Takeaway */}
      {(showTranscript || fallbackNotice) && (
        <div
          className={`px-4 py-3 sm:px-5 border-t text-xs space-y-1.5 ${
            isDarkMode
              ? 'bg-slate-950/60 border-slate-800 text-slate-300'
              : 'bg-slate-50 border-slate-200/80 text-slate-700'
          }`}
        >
          {fallbackNotice && (
            <p className="text-[11px] font-semibold text-amber-600 dark:text-amber-400">
              Aviso de voz: {fallbackNotice}
            </p>
          )}
          {showTranscript && (
            <>
              <p className="leading-relaxed">“{script.narration}”</p>
              <p className="text-[11px] font-bold text-[#FE3A18]">
                Dica prática: {script.keyTakeaway}
              </p>
            </>
          )}
        </div>
      )}

      {/* Slim Progress Indicator */}
      <div
        className={`h-1 w-full ${
          isDarkMode ? 'bg-slate-800' : 'bg-slate-100'
        }`}
      >
        <div
          className="h-full bg-gradient-to-r from-[#FE3A18] to-amber-500 transition-all duration-200"
          style={{ width: `${Math.min(100, Math.max(0, progressPct))}%` }}
        />
      </div>
    </div>
  );
}
