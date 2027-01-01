import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Lock,
  RotateCw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { getLanguage, SUPPORTED_LANGUAGES } from '../../data/languages';
import type {
  ConversationMessage,
  LanguageCode,
  MicPermissionState,
  PipelineError,
  PipelinePhase,
  VoiceOutputMode,
} from '../../types/conversation';
import { PWAInstallButton } from './PWAInstallButton';
import { HeroEqualizer } from './WaveformBars';

interface VoiceHeroViewProps {
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  messages: ConversationMessage[];
  phase: PipelinePhase;
  activePlaybackMessageId: string | null;
  partialTranscript: string;
  recordingSeconds: number;
  useRealMic: boolean;
  micPermission: MicPermissionState;
  lastError: PipelineError | null;
  globalMuted: boolean;
  voiceOutputMode: VoiceOutputMode;
  hasPinLock: boolean;
  onOpenPicker: (which: 'A' | 'B') => void;
  onSwapLanguages: () => void;
  onQuickSwitchTarget: (code: LanguageCode) => void;
  onReplay: (message: ConversationMessage) => void;
  onStopPlayback: () => void;
  onToggleMessageMute: (messageId: string) => void;
  onDismissError: () => void;
  onRequestMic: () => void;
  onLockNow: () => void;
}

export function VoiceHeroView({
  sourceLanguage,
  targetLanguage,
  messages,
  phase,
  activePlaybackMessageId,
  partialTranscript,
  recordingSeconds,
  useRealMic,
  micPermission,
  lastError,
  globalMuted,
  voiceOutputMode,
  hasPinLock,
  onOpenPicker,
  onSwapLanguages,
  onQuickSwitchTarget,
  onReplay,
  onStopPlayback,
  onToggleMessageMute,
  onDismissError,
  onRequestMic,
  onLockNow,
}: VoiceHeroViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const srcLang = getLanguage(sourceLanguage);
  const tgtLang = getLanguage(targetLanguage);
  const scrollHintRef = useRef<HTMLDivElement | null>(null);

  const latestMessage = [...messages].reverse().find((m) => m.originalText.trim().length > 0) ?? null;
  const isPlayingLatest = Boolean(latestMessage && activePlaybackMessageId === latestMessage.id);

  const eqMode: 'idle' | 'listening' | 'translating' | 'speaking' =
    phase === 'listening'
      ? 'listening'
      : phase === 'translating'
        ? 'translating'
        : phase === 'speaking'
          ? 'speaking'
          : 'idle';

  useEffect(() => {
    scrollHintRef.current?.scrollTo({ left: 0 });
  }, [targetLanguage]);

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1500);
    });
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col justify-between bg-[#F4F6F5] dark:bg-[#0E1110] px-4 sm:px-6 pt-3 pb-2 overflow-y-auto">
      {/* Top Header */}
      <div className="shrink-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#0E1110] dark:text-[#F2F7F5] whitespace-nowrap">
            Voice Translation
          </h1>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton variant="compact" />
            {hasPinLock && (
              <button
                type="button"
                onClick={onLockNow}
                className="min-w-[36px] min-h-[36px] rounded-full inline-flex items-center justify-center bg-black/[0.06] dark:bg-white/[0.07] text-[#3A4641] dark:text-[#B9C5C0] hover:text-[#10E89A] cursor-pointer"
                aria-label="Lock app now"
                title="Lock app"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Source ⇄ Target Language Pill Pair (matching template) */}
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => onOpenPicker('A')}
            className="flex-1 max-w-[168px] min-h-[44px] px-3.5 rounded-full bg-white dark:bg-[#191F1D] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 text-sm font-medium text-[#0E1110] dark:text-[#F2F7F5] hover:border-[#10E89A]/50 transition-colors cursor-pointer"
          >
            <span className="truncate">{srcLang.name}</span>
            <ChevronDown className="w-4 h-4 text-[#7D8A85] shrink-0" />
          </button>

          <button
            type="button"
            onClick={onSwapLanguages}
            className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#5B6863] dark:text-[#9BA8A3] hover:text-[#0B9B67] dark:hover:text-[#10E89A] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors shrink-0 cursor-pointer"
            aria-label="Swap languages"
            title="Swap source and target languages"
          >
            <ArrowLeftRight className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenPicker('B')}
            className="flex-1 max-w-[168px] min-h-[44px] px-3.5 rounded-full bg-white dark:bg-[#191F1D] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 text-sm font-medium text-[#0E1110] dark:text-[#F2F7F5] hover:border-[#10E89A]/50 transition-colors cursor-pointer"
          >
            <span className="truncate">{tgtLang.name}</span>
            <ChevronDown className="w-4 h-4 text-[#7D8A85] shrink-0" />
          </button>
        </div>

        {/* Instant Target Language Quick Switch Row (re-translates & speaks immediately!) */}
        <div
          ref={scrollHintRef}
          className="flex items-center justify-start sm:justify-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          role="group"
          aria-label="Instant target language switch"
        >
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === targetLanguage;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onQuickSwitchTarget(lang.code)}
                aria-pressed={active}
                className={`min-h-[34px] px-3 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#10E89A] text-[#07140F] font-semibold'
                    : 'bg-black/[0.05] text-[#4C5954] hover:bg-black/[0.1] dark:bg-white/[0.06] dark:text-[#A3B0AB] dark:hover:bg-white/[0.11]'
                }`}
              >
                {lang.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Center Bold Live Transcript & Translation Display */}
      <div className="my-auto py-4 flex flex-col items-center text-center max-w-lg mx-auto w-full space-y-4">
        {phase === 'listening' ? (
          <>
            <p className="text-xs font-medium text-[#0B9B67] dark:text-[#10E89A] tabular-nums">
              {useRealMic
                ? `Listening in ${srcLang.name} · ${Math.floor(recordingSeconds / 60)}:${String(recordingSeconds % 60).padStart(2, '0')}`
                : `Listening (${srcLang.name})…`}
            </p>
            <p
              dir={srcLang.dir}
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0E1110] dark:text-[#F2F7F5] leading-snug"
            >
              {partialTranscript || 'Speak naturally now…'}
            </p>
            <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
              Pause to auto-send, or tap Send below
            </p>
          </>
        ) : phase === 'translating' ? (
          <>
            <p className="text-xs font-medium text-[#0B9B67] dark:text-[#10E89A]">
              Translating to {tgtLang.name}…
            </p>
            {latestMessage && (
              <p
                dir={getLanguage(latestMessage.detectedLanguage).dir}
                className="text-xl sm:text-2xl font-semibold text-[#0E1110] dark:text-[#F2F7F5] leading-snug"
              >
                {latestMessage.originalText}
              </p>
            )}
          </>
        ) : latestMessage ? (
          <>
            <p
              dir={getLanguage(latestMessage.detectedLanguage).dir}
              className="text-base sm:text-lg font-medium text-[#5A6762] dark:text-[#9AA8A2] leading-snug"
            >
              {latestMessage.originalText}
            </p>
            <p
              dir={getLanguage(latestMessage.targetLanguage).dir}
              className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0E1110] dark:text-[#F2F7F5] leading-snug"
            >
              {latestMessage.status === 'error'
                ? latestMessage.errorText ?? 'Translation failed'
                : latestMessage.translatedText || 'Translating…'}
            </p>

            {/* Unboxed action controls for the latest spoken translation */}
            {latestMessage.translatedText && (
              <div className="flex items-center justify-center gap-1 pt-1">
                <button
                  type="button"
                  onClick={() => (isPlayingLatest ? onStopPlayback() : onReplay(latestMessage))}
                  disabled={latestMessage.muted || globalMuted}
                  className="min-h-[38px] px-3.5 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold bg-[#10E89A]/15 text-[#0B6F4B] dark:text-[#10E89A] hover:bg-[#10E89A]/25 disabled:opacity-40 cursor-pointer transition-colors"
                >
                  {isPlayingLatest ? (
                    <>
                      <Square className="w-3.5 h-3.5 fill-current" />
                      <span>Stop</span>
                    </>
                  ) : (
                    <>
                      <RotateCw className="w-3.5 h-3.5" />
                      <span>Speak again</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleMessageMute(latestMessage.id)}
                  className="min-w-[38px] min-h-[38px] rounded-full inline-flex items-center justify-center text-[#5A6762] dark:text-[#9BA8A3] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
                  aria-label={latestMessage.muted ? 'Unmute message' : 'Mute message'}
                  title={latestMessage.muted ? 'Unmute' : 'Mute'}
                >
                  {latestMessage.muted ? <VolumeX className="w-4 h-4 text-amber-500" /> : <Volume2 className="w-4 h-4" />}
                </button>

                <button
                  type="button"
                  onClick={() => handleCopy(latestMessage.id, latestMessage.translatedText)}
                  className="min-w-[38px] min-h-[38px] rounded-full inline-flex items-center justify-center text-[#5A6762] dark:text-[#9BA8A3] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] cursor-pointer"
                  aria-label="Copy translation"
                  title="Copy translation"
                >
                  {copiedId === latestMessage.id ? (
                    <Check className="w-4 h-4 text-[#10E89A]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
            <p className="text-[11px] text-[#7D8A85]">
              {latestMessage.usedOwnVoice
                ? 'Cloned own voice'
                : 'Built-in voice · connect cloning proxy in Settings for own voice'}
            </p>
          </>
        ) : (
          <div className="space-y-2.5">
            <p className="text-2xl sm:text-3xl font-bold tracking-tight text-[#0E1110] dark:text-[#F2F7F5] leading-snug">
              Speak in {srcLang.nativeName}
            </p>
            <p className="text-sm text-[#6B7873] dark:text-[#8A9691] max-w-xs mx-auto leading-relaxed">
              {voiceOutputMode === 'own_voice'
                ? 'Clone Proxy Only is on. Connect your voice proxy in Settings to hear playback.'
                : `Tap or hold the green mic below. Your words translate to ${tgtLang.name} and play aloud right away.`}
            </p>
            {micPermission === 'denied' && (
              <button
                type="button"
                onClick={onRequestMic}
                className="text-xs font-semibold text-[#10E89A] underline cursor-pointer"
              >
                Allow microphone access
              </button>
            )}
          </div>
        )}

        {/* Inline Error Notice */}
        {lastError && (
          <div
            role="alert"
            className="w-full rounded-2xl px-3.5 py-2.5 bg-red-500/12 border border-red-500/25 flex items-center justify-between gap-2 text-left text-xs text-red-700 dark:text-red-300"
          >
            <span>{lastError.message}</span>
            <button
              type="button"
              onClick={onDismissError}
              className="min-w-[28px] min-h-[28px] rounded-lg inline-flex items-center justify-center hover:bg-red-500/15 cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Signature 28-bar Emerald Acoustic Equalizer */}
      <div className="shrink-0 pb-3 pt-1">
        <HeroEqualizer mode={eqMode} />
      </div>
    </div>
  );
}
