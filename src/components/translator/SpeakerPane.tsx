import { useEffect, useRef, useState } from 'react';
import {
  Keyboard,
  Mic,
  MicOff,
  RotateCw,
  Send,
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
  SpeakerId,
  VoiceOutputMode,
  VoiceProfile,
} from '../../types/conversation';
import { WaveformBars } from './WaveformBars';

interface SpeakerPaneProps {
  speaker: SpeakerId;
  rotated: boolean;
  selectedLanguage: LanguageCode;
  otherLanguage: LanguageCode;
  messages: ConversationMessage[];
  phase: PipelinePhase;
  activeSpeaker: SpeakerId | null;
  activePlaybackMessageId: string | null;
  partialTranscript: string;
  recordingSeconds: number;
  useRealMic: boolean;
  micPermission: MicPermissionState;
  lastError: PipelineError | null;
  globalMuted: boolean;
  voiceProfile: VoiceProfile;
  voiceOutputMode: VoiceOutputMode;
  onSelectLanguage: (code: LanguageCode) => void;
  onStartSpeaking: () => void;
  onStopSpeaking: () => void;
  onCancelSpeaking: () => void;
  onSubmitTyped: (text: string) => void;
  onReplay: (message: ConversationMessage) => void;
  onStopPlayback: () => void;
  onToggleMessageMute: (messageId: string) => void;
  onDismissError: () => void;
  onRequestMic: () => void;
  onOpenVoiceSetup: () => void;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function SpeakerPane({
  speaker,
  rotated,
  selectedLanguage,
  otherLanguage,
  messages,
  phase,
  activeSpeaker,
  activePlaybackMessageId,
  partialTranscript,
  recordingSeconds,
  useRealMic,
  micPermission,
  lastError,
  globalMuted,
  voiceProfile,
  voiceOutputMode,
  onSelectLanguage,
  onStartSpeaking,
  onStopSpeaking,
  onCancelSpeaking,
  onSubmitTyped,
  onReplay,
  onStopPlayback,
  onToggleMessageMute,
  onDismissError,
  onRequestMic,
  onOpenVoiceSetup,
}: SpeakerPaneProps) {
  const [typingOpen, setTypingOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const feedRef = useRef<HTMLDivElement | null>(null);
  const holdStartedAtRef = useRef<number | null>(null);

  const isA = speaker === 'A';
  const myLang = getLanguage(selectedLanguage);
  const partnerLang = getLanguage(otherLanguage);
  const isListeningHere = phase === 'listening' && activeSpeaker === speaker;
  const isTranslatingHere = phase === 'translating' && activeSpeaker === speaker;
  const isSpeakingToHere =
    phase === 'speaking' &&
    activePlaybackMessageId !== null &&
    messages.some((m) => m.id === activePlaybackMessageId && m.speaker !== speaker);
  const localError = lastError?.speaker === speaker ? lastError : null;

  useEffect(() => {
    const el = feedRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, partialTranscript, isListeningHere, isTranslatingHere]);

  // Global release guard so button DOM swap during recording never drops a hold-and-release gesture
  useEffect(() => {
    const onGlobalRelease = () => {
      if (holdStartedAtRef.current === null) return;
      const heldMs = Date.now() - holdStartedAtRef.current;
      holdStartedAtRef.current = null;
      if (heldMs >= 220) {
        onStopSpeaking();
      }
    };
    window.addEventListener('pointerup', onGlobalRelease, true);
    window.addEventListener('pointercancel', onGlobalRelease, true);
    window.addEventListener('touchend', onGlobalRelease, true);
    window.addEventListener('touchcancel', onGlobalRelease, true);
    return () => {
      window.removeEventListener('pointerup', onGlobalRelease, true);
      window.removeEventListener('pointercancel', onGlobalRelease, true);
      window.removeEventListener('touchend', onGlobalRelease, true);
      window.removeEventListener('touchcancel', onGlobalRelease, true);
    };
  }, [onStopSpeaking]);

  const handleMicPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore pointer capture errors on older browsers
    }

    if (isListeningHere) {
      holdStartedAtRef.current = null;
      onStopSpeaking();
      return;
    }

    holdStartedAtRef.current = Date.now();
    onStartSpeaking();
  };

  const finishHoldRelease = (e: React.PointerEvent<HTMLButtonElement>) => {
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore release errors
    }

    if (holdStartedAtRef.current === null) return;
    const heldMs = Date.now() - holdStartedAtRef.current;
    holdStartedAtRef.current = null;

    // Hold (>=220ms) and release ALWAYS auto-stops & auto-sends immediately.
    // Quick tap (<220ms) keeps mic open (auto-sends on pause, or tap Send).
    if (heldMs >= 220) {
      onStopSpeaking();
    }
  };

  const handleTouchReleaseFallback = () => {
    if (holdStartedAtRef.current === null) return;
    const heldMs = Date.now() - holdStartedAtRef.current;
    holdStartedAtRef.current = null;
    if (heldMs >= 220) {
      onStopSpeaking();
    }
  };

  const handleSubmitDraft = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSubmitTyped(trimmed);
    setDraft('');
    setTypingOpen(false);
  };

  const accentBg = isA
    ? 'bg-[#10E89A] hover:bg-[#0CD38B] text-[#07140F]'
    : 'bg-[#F5A524] hover:bg-[#E09112] text-[#140D02]';

  const surfaceClass = isA
    ? 'bg-white dark:bg-[#141917]'
    : 'bg-[#EAEEEC] dark:bg-[#101413]';

  const activePillClass = isA
    ? 'bg-[#10E89A] text-[#07140F] font-semibold'
    : 'bg-[#F5A524] text-[#140D02] font-semibold';

  const speakerToneClass = isA
    ? 'text-[#0B9B67] dark:text-[#10E89A]'
    : 'text-[#B45309] dark:text-[#F5A524]';

  const voiceLabel =
    voiceProfile.status === 'synced'
      ? 'My voice ready'
      : voiceProfile.status === 'ready'
        ? 'Sample saved'
        : 'Set my voice';

  return (
    <section
      aria-label={`Speaker ${speaker} translation panel`}
      className={`flex-1 min-h-0 flex flex-col ${surfaceClass} transition-transform duration-300 ease-out ${
        rotated ? 'rotate-180' : ''
      }`}
    >
      {/* Compact Header & Language Pills */}
      <div className="shrink-0 px-3 pt-1.5 pb-1.5 sm:px-3.5 sm:pt-2.5 sm:pb-2 border-b border-slate-900/[0.07] dark:border-white/[0.08]">
        <div className="flex items-center justify-between gap-2 mb-1 sm:mb-2">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <span className={`font-semibold whitespace-nowrap ${speakerToneClass}`}>
              Speaker {speaker}
            </span>
            <span className="text-slate-400 dark:text-slate-500" aria-hidden="true">
              ·
            </span>
            <span className="text-slate-600 dark:text-slate-300 truncate">
              {myLang.name} to {partnerLang.name}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0 text-xs">
            {isListeningHere ? (
              <span className={`inline-flex items-center gap-1.5 font-medium ${speakerToneClass}`}>
                <WaveformBars active tone={isA ? 'a' : 'b'} size="sm" />
                Listening
              </span>
            ) : isTranslatingHere ? (
              <span className="text-slate-600 dark:text-slate-300 font-medium">
                Translating…
              </span>
            ) : isSpeakingToHere ? (
              <button
                type="button"
                onClick={onStopPlayback}
                className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-100 font-medium cursor-pointer hover:opacity-80"
                title="Stop audio playback"
              >
                <WaveformBars active tone={isA ? 'a' : 'b'} size="sm" />
                <span>Speaking · Stop</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onOpenVoiceSetup}
                className={`text-xs font-medium hover:underline whitespace-nowrap cursor-pointer ${
                  voiceProfile.status === 'synced'
                    ? speakerToneClass
                    : 'text-slate-500 dark:text-slate-400'
                }`}
                title="Configure voice output or own-voice clone"
              >
                {voiceProfile.status === 'synced'
                  ? 'My voice ready'
                  : voiceOutputMode === 'own_voice'
                    ? voiceLabel
                    : 'Auto speak'}
              </button>
            )}
          </div>
        </div>

        {/* Interactive language selector strip */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
          role="group"
          aria-label={`Language for Speaker ${speaker}`}
        >
          {SUPPORTED_LANGUAGES.map((lang) => {
            const active = lang.code === selectedLanguage;
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => onSelectLanguage(lang.code)}
                aria-pressed={active}
                className={`min-h-[30px] sm:min-h-[34px] px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? activePillClass
                    : 'bg-slate-900/[0.06] text-slate-700 hover:bg-slate-900/[0.11] dark:bg-white/[0.07] dark:text-slate-300 dark:hover:bg-white/[0.13]'
                }`}
              >
                {lang.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Conversation Feed oriented for this speaker */}
      <div
        ref={feedRef}
        className="flex-1 min-h-0 overflow-y-auto px-3 py-2 sm:px-3.5 sm:py-2.5 space-y-2"
      >
        {messages.length === 0 && !isListeningHere && !localError && (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Speak in {myLang.nativeName}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-[270px]">
              {voiceOutputMode === 'own_voice'
                ? 'Clone Proxy Only is on. Connect a voice-cloning proxy in My Voice to hear translated speech.'
                : 'Tap or hold Speak below. When you finish, your translation plays aloud automatically for the other person.'}
            </p>
          </div>
        )}

        {messages.map((msg) => {
          const isMine = msg.speaker === speaker;
          const srcLang = getLanguage(msg.detectedLanguage);
          const tgtLang = getLanguage(msg.targetLanguage);
          const isPlayingThis = activePlaybackMessageId === msg.id;

          return (
            <article
              key={`${speaker}-${msg.id}`}
              className={`rounded-2xl px-3.5 py-2.5 transition-colors ${
                isMine
                  ? 'ml-8 bg-black/[0.04] dark:bg-white/[0.05]'
                  : isA
                    ? 'mr-8 bg-[#10E89A]/[0.12] dark:bg-[#10E89A]/[0.12] border border-[#10E89A]/20'
                    : 'mr-8 bg-[#F5A524]/[0.14] dark:bg-[#F5A524]/[0.14] border border-[#F5A524]/25'
              }`}
            >
              {/* Clean unboxed inline metadata — no pill capsules */}
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 min-w-0">
                  <span className="font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {isMine ? 'You' : `Speaker ${msg.speaker}`}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate">
                    {msg.detectedByAuto ? `Detected ${srcLang.name}` : srcLang.name}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums shrink-0">{formatTime(msg.createdAt)}</span>
                  {msg.usedOwnVoice && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="shrink-0">Own voice</span>
                    </>
                  )}
                </div>

                {msg.translatedText && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => (isPlayingThis ? onStopPlayback() : onReplay(msg))}
                      disabled={msg.muted || globalMuted}
                      className="min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-900/10 dark:hover:bg-white/10 disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
                      aria-label={isPlayingThis ? 'Stop playback' : 'Replay translation'}
                      title={isPlayingThis ? 'Stop playback' : 'Replay translation'}
                    >
                      {isPlayingThis ? (
                        <Square className="w-3.5 h-3.5 fill-current" />
                      ) : (
                        <RotateCw className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleMessageMute(msg.id)}
                      className={`min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-lg hover:bg-slate-900/10 dark:hover:bg-white/10 cursor-pointer ${
                        msg.muted
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                      aria-pressed={msg.muted}
                      aria-label={msg.muted ? 'Unmute message' : 'Mute message'}
                      title={msg.muted ? 'Unmute message' : 'Mute message'}
                    >
                      {msg.muted ? (
                        <VolumeX className="w-3.5 h-3.5" />
                      ) : (
                        <Volume2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </div>

              {/* Primary line oriented for the reader: partner's message leads with translation */}
              {isMine ? (
                <>
                  <p
                    dir={srcLang.dir}
                    className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug"
                  >
                    {msg.originalText}
                  </p>
                  <p
                    dir={tgtLang.dir}
                    className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-snug"
                  >
                    {msg.status === 'translating'
                      ? 'Translating…'
                      : msg.status === 'error'
                        ? msg.errorText ?? 'Translation failed'
                        : msg.translatedText}
                  </p>
                </>
              ) : (
                <>
                  <p
                    dir={tgtLang.dir}
                    className="text-[15px] font-semibold text-slate-900 dark:text-slate-50 leading-snug"
                  >
                    {msg.status === 'translating'
                      ? 'Translating…'
                      : msg.status === 'error'
                        ? msg.errorText ?? 'Translation failed'
                        : msg.translatedText}
                  </p>
                  <p
                    dir={srcLang.dir}
                    className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-snug"
                  >
                    {msg.originalText}
                  </p>
                </>
              )}
            </article>
          );
        })}

        {/* Live recording / partial transcript bubble */}
        {isListeningHere && (
          <div className="ml-6 rounded-2xl px-3 py-2 bg-slate-900/[0.04] dark:bg-white/[0.05] border border-dashed border-slate-900/15 dark:border-white/20">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-2">
                <WaveformBars active tone={isA ? 'a' : 'b'} size="sm" />
                <span>
                  {useRealMic
                    ? `Listening (${myLang.name}) · pause to auto-send`
                    : `Simulated phrase (${myLang.name})…`}
                </span>
              </span>
              {useRealMic && (
                <span className="font-mono-code tabular-nums shrink-0">
                  {Math.floor(recordingSeconds / 60)}:
                  {String(recordingSeconds % 60).padStart(2, '0')}
                </span>
              )}
            </div>
            {partialTranscript && (
              <p
                dir={myLang.dir}
                className="text-sm text-slate-800 dark:text-slate-100 leading-snug mt-1"
              >
                {partialTranscript}
              </p>
            )}
          </div>
        )}

        {/* Active sending / translating feedback bubble */}
        {isTranslatingHere && (
          <div className="ml-6 rounded-2xl px-3 py-2 bg-slate-900/[0.05] dark:bg-white/[0.06] flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
            <WaveformBars active tone={isA ? 'a' : 'b'} size="sm" />
            <span>
              Sending &amp; translating {myLang.name} to {partnerLang.name}…
            </span>
          </div>
        )}

        {/* Inline recoverable error notice (empty transcript / network drop / mic denied) */}
        {localError && (
          <div
            role="alert"
            className="rounded-xl px-3.5 py-2.5 bg-red-50 dark:bg-red-950/40 border border-red-200/80 dark:border-red-900/70 flex items-start justify-between gap-2"
          >
            <div className="text-xs text-red-800 dark:text-red-200 leading-relaxed">
              <span className="font-semibold">
                {localError.code === 'NETWORK_DROP'
                  ? 'Network interrupted'
                  : localError.code === 'EMPTY_TRANSCRIPT'
                    ? 'Nothing heard'
                    : localError.code === 'MIC_DENIED'
                      ? 'Mic blocked'
                      : 'Audio notice'}
                :{' '}
              </span>
              {localError.message}
              {localError.code === 'MIC_DENIED' && (
                <button
                  type="button"
                  onClick={onRequestMic}
                  className="ml-2 underline font-semibold cursor-pointer"
                >
                  Retry permission
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={onDismissError}
              className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-md text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 cursor-pointer shrink-0"
              aria-label="Dismiss alert"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Bottom Push-to-Talk Action Zone */}
      <div className="shrink-0 px-3 pb-2 pt-1.5 sm:px-3.5 sm:pb-3 sm:pt-2 border-t border-slate-900/[0.06] dark:border-white/[0.07]">
        {typingOpen ? (
          <form onSubmit={handleSubmitDraft} className="flex items-center gap-2">
            <input
              type="text"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={`Type in ${myLang.name}…`}
              dir={myLang.dir}
              autoFocus
              className="flex-1 min-h-[44px] px-3.5 rounded-xl text-sm bg-slate-900/[0.05] dark:bg-white/[0.08] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className={`min-h-[44px] min-w-[44px] rounded-xl inline-flex items-center justify-center disabled:opacity-40 cursor-pointer transition-opacity ${accentBg}`}
              aria-label="Send typed text"
            >
              <Send className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setTypingOpen(false)}
              className="min-h-[44px] min-w-[40px] rounded-xl inline-flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-900/[0.07] dark:hover:bg-white/[0.08] cursor-pointer"
              aria-label="Close keyboard input"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        ) : isListeningHere ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancelSpeaking}
              className="min-h-[46px] min-w-[46px] sm:min-h-[52px] sm:min-w-[50px] rounded-2xl inline-flex items-center justify-center bg-slate-900/[0.08] text-slate-700 hover:bg-red-50 hover:text-red-700 dark:bg-white/[0.09] dark:text-slate-200 dark:hover:bg-red-950/50 dark:hover:text-red-300 transition-colors cursor-pointer shrink-0"
              aria-label="Cancel recording"
              title="Cancel recording"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="relative flex-1">
              <span
                aria-hidden="true"
                className={`absolute inset-0 rounded-2xl animate-mic-ring pointer-events-none ${
                  isA ? 'bg-[#10E89A]/35' : 'bg-[#F5A524]/35'
                }`}
              />
              <button
                type="button"
                onClick={onStopSpeaking}
                onPointerUp={finishHoldRelease}
                onPointerCancel={finishHoldRelease}
                onTouchEnd={handleTouchReleaseFallback}
                onTouchCancel={handleTouchReleaseFallback}
                onContextMenu={(e) => e.preventDefault()}
                className={`relative w-full min-h-[46px] sm:min-h-[52px] px-4 rounded-2xl flex items-center justify-center gap-2.5 text-sm font-bold active:scale-[0.985] transition-transform cursor-pointer select-none touch-none ${accentBg}`}
                aria-label="Send voice for translation"
              >
                <WaveformBars active tone="dark" size="sm" />
                <span className="tabular-nums">
                  Send · {Math.floor(recordingSeconds / 60)}:
                  {String(recordingSeconds % 60).padStart(2, '0')}
                </span>
                <Send className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <button
                type="button"
                disabled={isTranslatingHere}
                onPointerDown={handleMicPointerDown}
                onPointerUp={finishHoldRelease}
                onPointerCancel={finishHoldRelease}
                onTouchEnd={handleTouchReleaseFallback}
                onTouchCancel={handleTouchReleaseFallback}
                onContextMenu={(e) => e.preventDefault()}
                className={`relative w-full min-h-[46px] sm:min-h-[52px] px-4 rounded-2xl flex items-center justify-center gap-2 text-sm font-semibold active:scale-[0.985] transition-transform disabled:opacity-60 cursor-pointer select-none touch-none ${accentBg}`}
                aria-pressed={isListeningHere}
              >
                {isTranslatingHere ? (
                  <>
                    <WaveformBars active tone="dark" size="sm" />
                    <span>Translating…</span>
                  </>
                ) : micPermission === 'denied' ? (
                  <>
                    <MicOff className="w-4 h-4" />
                    <span>Tap to speak ({myLang.name})</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-4 h-4" />
                    <span>
                      Speak · {myLang.nativeName}
                    </span>
                  </>
                )}
              </button>
            </div>

            <button
              type="button"
              onClick={() => setTypingOpen(true)}
              className="min-h-[46px] min-w-[46px] sm:min-h-[52px] sm:min-w-[48px] rounded-2xl inline-flex items-center justify-center bg-slate-900/[0.06] text-slate-700 hover:bg-slate-900/[0.11] dark:bg-white/[0.08] dark:text-slate-200 dark:hover:bg-white/[0.14] transition-colors cursor-pointer shrink-0"
              aria-label={`Type message in ${myLang.name}`}
              title={`Type instead of speaking (${myLang.name})`}
            >
              <Keyboard className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
