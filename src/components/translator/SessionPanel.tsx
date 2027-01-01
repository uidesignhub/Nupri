import { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Lock,
  Mic,
  Moon,
  ShieldCheck,
  Smartphone,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ConversationState,
  FaultSimulation,
  ProviderMode,
  SpeakerId,
  VoiceOutputMode,
} from '../../types/conversation';
import { isSafeProxyUrl, type PinLockConfig } from '../../utils/security';
import { PWAInstallButton } from './PWAInstallButton';
import { VoiceEnrollmentCard } from './VoiceEnrollmentCard';

interface SessionPanelProps {
  state: ConversationState;
  darkMode: boolean;
  pinConfig: PinLockConfig | null;
  onToggleTheme: () => void;
  onToggleSaveHistory: () => void;
  onToggleGlobalMute: () => void;
  onSetProviderMode: (mode: ProviderMode) => void;
  onSetVoiceOutputMode: (mode: VoiceOutputMode) => void;
  onSetUseRealMic: (enabled: boolean) => void;
  onRequestMic: () => void;
  onSetVoiceConsent: (speaker: SpeakerId, accepted: boolean) => void;
  onSaveVoiceSample: (speaker: SpeakerId, blob: Blob, durationSec: number) => void;
  onSyncVoiceProfile: (speaker: SpeakerId) => void;
  onDeleteVoiceProfile: (speaker: SpeakerId) => void;
  onSetNextFault: (fault: FaultSimulation) => void;
  onSetProxyUrl: (url: string) => void;
  onClearChat: () => void;
  onSetPin: (pin: string, autoLockOnHide: boolean, clearOnLock: boolean) => Promise<void>;
  onUpdatePinOptions: (patch: { autoLockOnHide?: boolean; clearOnLock?: boolean }) => void;
  onRemovePin: () => void;
  onLockNow: () => void;
  initialTab?: 'voice' | 'session' | 'wiring';
  onClose?: () => void;
}

const FOLDER_TREE = `app/
  index.tsx                 # Split-screen face-to-face screen
types/
  conversation.ts           # State + VoiceProfile contracts
store/
  useConversation.ts        # Reducer hook + opt-in history
services/
  audioSession.ts           # record <-> playAudio lock
  stt.ts                    # Mock / Device / WS proxy STT
  translate.ts              # Mock / Live proxy translator
  voiceClone.ts             # Own-voice sample clone client
  tts.ts                    # Own-voice audio / fallback TTS
  pipeline.ts               # Orchestrator + Barge-In rule`;

const ENV_PROXY_SNIPPET = `# .env (Server proxy ONLY — never in Expo client)
STT_PROVIDER_KEY=your_deepgram_or_google_key
TRANSLATE_PROVIDER_KEY=your_translation_key
VOICE_CLONE_API_KEY=your_elevenlabs_or_cartesia_key
# Or self-hosted XTTS-v2 / Fish Audio endpoint:
XTTS_SERVER_URL=https://xtts.internal.your-domain.com

# Expo public client config (safe HTTPS URL only)
EXPO_PUBLIC_PROXY_URL=https://api.your-domain.com`;

const PROXY_WS_SNIPPET = `// Backend proxy endpoints for Own-Voice translation
POST   /api/voice/clone
       multipart: { speaker, consentAccepted, sample }
       -> calls ElevenLabs IVC / XTTS-v2 / Cartesia
       -> returns { voiceId } (opaque ID, no key leaked)

WS     /ws/stt?lang=ml&auto=1
       -> streams { type: "partial" | "final", text, detectedLanguage }

POST   /api/translate
       body: { text, sourceLanguage, targetLanguage }
       -> returns { translatedText, latencyMs }

POST   /api/tts/clone
       body: { text, targetLanguage, voiceId }
       -> returns audio/mpeg or streamed chunks in speaker's OWN voice

DELETE /api/voice/:voiceId
       -> permanently deletes cloned voice profile on user request`;

const EXPO_AUDIO_SNIPPET = `// expo-av / expo-audio session switching
// 1. Entering 'record' (Barge-In stops audio first)
await activeSound?.stopAsync();
await Audio.setAudioModeAsync({
  allowsRecordingIOS: true,
  playsInSilentModeIOS: true,
});

// 2. Playing translated speech in speaker's OWN voice
await Audio.setAudioModeAsync({
  allowsRecordingIOS: false,
  playsInSilentModeIOS: true,
});
const { sound } = await Audio.Sound.createAsync({ uri: proxyTtsAudioUrl });
await sound.playAsync();`;

function CopyableCodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    void navigator.clipboard?.writeText(code).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    });
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-[#3A4641] dark:text-[#C5D1CC]">
          {label}
        </span>
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 text-xs text-[#6B7873] hover:text-[#0E1110] dark:text-[#8A9691] dark:hover:text-white cursor-pointer"
        >
          {copied ? <Check className="w-3.5 h-3.5 text-[#10E89A]" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="p-3 rounded-2xl bg-[#0A0D0C] text-[#E6F0EC] text-xs font-mono-code overflow-x-auto leading-relaxed border border-white/[0.07]">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export function SessionPanel({
  state,
  darkMode,
  pinConfig,
  onToggleTheme,
  onToggleSaveHistory,
  onToggleGlobalMute,
  onSetProviderMode,
  onSetVoiceOutputMode,
  onSetUseRealMic,
  onRequestMic,
  onSetVoiceConsent,
  onSaveVoiceSample,
  onSyncVoiceProfile,
  onDeleteVoiceProfile,
  onSetNextFault,
  onSetProxyUrl,
  onClearChat,
  onSetPin,
  onUpdatePinOptions,
  onRemovePin,
  onLockNow,
  initialTab = 'voice',
  onClose,
}: SessionPanelProps) {
  const [tab, setTab] = useState<'voice' | 'session' | 'wiring'>(initialTab);
  const [cloneConfigured, setCloneConfigured] = useState<boolean | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirm, setPinConfirm] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);
  const [pinSaving, setPinSaving] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch('/api/voice/status')
      .then((r) => r.json())
      .then((data: { cloneConfigured?: boolean }) => {
        if (active) setCloneConfigured(Boolean(data.cloneConfigured));
      })
      .catch(() => {
        if (active) setCloneConfigured(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const proxyUrlSafe = isSafeProxyUrl(state.settings.proxyBaseUrl);
  const canSyncLive = Boolean(
    cloneConfigured || (state.settings.proxyBaseUrl.trim() && proxyUrlSafe)
  );

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinError(null);
    if (!/^\d{4}$/.test(pinDraft)) {
      setPinError('Enter exactly 4 digits.');
      return;
    }
    if (pinDraft !== pinConfirm) {
      setPinError('PINs do not match.');
      return;
    }
    setPinSaving(true);
    try {
      await onSetPin(pinDraft, true, false);
      setPinDraft('');
      setPinConfirm('');
    } finally {
      setPinSaving(false);
    }
  };

  return (
    <aside className="flex flex-col h-full min-h-0 bg-white dark:bg-[#141917] text-[#0E1110] dark:text-[#F2F7F5]">
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 border-b border-black/[0.08] dark:border-white/[0.07]">
        <div>
          <h2 className="text-sm font-semibold">Settings &amp; Security</h2>
          <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
            Install, PIN lock, own voice &amp; proxy
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onToggleTheme}
            className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#3A4641] dark:text-[#C5D1CC] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            title={darkMode ? 'Light mode' : 'Dark mode'}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center rounded-xl text-[#3A4641] dark:text-[#C5D1CC] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
              aria-label="Close panel"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Tabs */}
      <div className="shrink-0 px-4 pt-3 pb-2">
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-black/[0.05] dark:bg-white/[0.06]">
          {(
            [
              ['voice', 'My Voice'],
              ['session', 'Security'],
              ['wiring', 'Live Proxy'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[36px] rounded-xl text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                tab === id
                  ? 'bg-[#10E89A] text-[#07140F]'
                  : 'text-[#5A6762] hover:text-[#0E1110] dark:text-[#9BA8A3] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-5">
        {tab === 'voice' && (
          <>
            {/* Voice Output Policy */}
            <div className="space-y-2 pb-4 border-b border-black/[0.07] dark:border-white/[0.07]">
              <h3 className="text-xs font-semibold">Output voice policy</h3>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onSetVoiceOutputMode('device_fallback')}
                  aria-pressed={state.settings.voiceOutputMode === 'device_fallback'}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    state.settings.voiceOutputMode === 'device_fallback'
                      ? 'bg-[#10E89A] text-[#07140F]'
                      : 'bg-black/[0.05] text-[#4C5954] dark:bg-[#191F1D] dark:text-[#A3B0AB]'
                  }`}
                >
                  Auto Speak (Live)
                </button>
                <button
                  type="button"
                  onClick={() => onSetVoiceOutputMode('own_voice')}
                  aria-pressed={state.settings.voiceOutputMode === 'own_voice'}
                  className={`min-h-[40px] px-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    state.settings.voiceOutputMode === 'own_voice'
                      ? 'bg-[#10E89A] text-[#07140F]'
                      : 'bg-black/[0.05] text-[#4C5954] dark:bg-[#191F1D] dark:text-[#A3B0AB]'
                  }`}
                >
                  Clone Proxy Only
                </button>
              </div>
              <p className="text-xs text-[#6B7873] dark:text-[#8A9691] leading-relaxed">
                {state.settings.voiceOutputMode === 'device_fallback'
                  ? 'Speaks every translation aloud automatically using crisp built-in voices. Connect a voice-cloning proxy URL below to switch to your exact cloned voice.'
                  : 'Silent until you connect an external voice-cloning proxy (ElevenLabs IVC, Cartesia, or XTTS-v2) in Live Proxy.'}
              </p>
            </div>

            {/* Built-in ElevenLabs Connection Status */}
            <div
              className={`rounded-2xl p-3.5 text-xs leading-relaxed border ${
                cloneConfigured
                  ? 'bg-[#10E89A]/10 border-[#10E89A]/30 text-[#0B6F4B] dark:text-[#10E89A]'
                  : 'bg-black/[0.04] dark:bg-[#191F1D] border-black/[0.08] dark:border-white/[0.08] text-[#4C5954] dark:text-[#B5C1BC]'
              }`}
            >
              {cloneConfigured === null ? (
                <span>Checking own-voice server connection…</span>
              ) : cloneConfigured ? (
                <span>
                  <strong>Own-voice cloning connected.</strong> Record a clear 10s sample below and tap <strong>Sync voice clone</strong> to speak all translations in your own voice.
                </span>
              ) : (
                <span>
                  Built-in ElevenLabs routes (<code>/api/voice/clone</code> &amp; <code>/api/tts/clone</code>) are ready. Add <strong>ELEVENLABS_API_KEY</strong> in AI Studio <strong>Settings → Secrets</strong>, then record and sync your 10s voice sample below.
                </span>
              )}
            </div>

            {/* Speaker A & B Voice Sample Recorders */}
            <div className="space-y-3">
              <div className="space-y-0.5">
                <h3 className="text-xs font-semibold">Enroll your voice sample</h3>
                <p className="text-xs text-[#6B7873] dark:text-[#8A9691] leading-relaxed">
                  Record 5–12 seconds clearly. Your sample stays in local memory until you press Sync.
                </p>
              </div>

              <VoiceEnrollmentCard
                speaker="A"
                profile={state.voiceProfiles.A}
                canSyncLive={canSyncLive}
                onConsentChange={(accepted) => onSetVoiceConsent('A', accepted)}
                onSaveSample={(blob, sec) => onSaveVoiceSample('A', blob, sec)}
                onSyncLive={() => onSyncVoiceProfile('A')}
                onDelete={() => onDeleteVoiceProfile('A')}
              />

              <VoiceEnrollmentCard
                speaker="B"
                profile={state.voiceProfiles.B}
                canSyncLive={canSyncLive}
                onConsentChange={(accepted) => onSetVoiceConsent('B', accepted)}
                onSaveSample={(blob, sec) => onSaveVoiceSample('B', blob, sec)}
                onSyncLive={() => onSyncVoiceProfile('B')}
                onDelete={() => onDeleteVoiceProfile('B')}
              />
            </div>

            {/* Proxy Quick Field with HTTPS Validation */}
            <div className="pt-3 border-t border-black/[0.07] dark:border-white/[0.07] space-y-1.5">
              <label
                htmlFor="voice-proxy-url-input"
                className="block text-xs font-medium text-[#3A4641] dark:text-[#C5D1CC]"
              >
                Voice-cloning backend proxy URL (HTTPS)
              </label>
              <input
                id="voice-proxy-url-input"
                type="url"
                value={state.settings.proxyBaseUrl}
                onChange={(e) => onSetProxyUrl(e.target.value)}
                placeholder="https://api.your-domain.com"
                className={`w-full min-h-[42px] px-3 rounded-xl text-xs bg-black/[0.05] dark:bg-[#191F1D] text-[#0E1110] dark:text-[#F2F7F5] placeholder:text-[#7D8A85] border ${
                  proxyUrlSafe ? 'border-transparent' : 'border-red-500'
                }`}
              />
              {!proxyUrlSafe ? (
                <p className="text-xs text-red-500 font-medium">
                  Use HTTPS (or localhost) only to keep voice traffic encrypted.
                </p>
              ) : (
                <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
                  Open <button type="button" onClick={() => setTab('wiring')} className="underline font-medium cursor-pointer text-[#0B9B67] dark:text-[#10E89A]">Live Proxy</button> for backend endpoints.
                </p>
              )}
            </div>
          </>
        )}

        {tab === 'session' && (
          <>
            {/* Install App on Phone (PWA) */}
            <div className="space-y-2.5 pb-4 border-b border-black/[0.07] dark:border-white/[0.07]">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Smartphone className="w-4 h-4 text-[#0B9B67] dark:text-[#10E89A]" />
                <span>Install on Phone</span>
              </div>
              <p className="text-xs text-[#6B7873] dark:text-[#8A9691] leading-relaxed">
                Install Duovoice to your home screen for full-screen voice translation without browser bars.
              </p>
              <PWAInstallButton variant="full" />
            </div>

            {/* App Privacy PIN Lock */}
            <div className="space-y-3 pb-4 border-b border-black/[0.07] dark:border-white/[0.07]">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Lock className="w-4 h-4 text-[#0B9B67] dark:text-[#10E89A]" />
                <span>Privacy PIN Lock</span>
              </div>

              {pinConfig ? (
                <div className="rounded-2xl p-3.5 bg-black/[0.03] dark:bg-[#191F1D] border border-[#10E89A]/25 space-y-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#0B9B67] dark:text-[#10E89A]">
                      4-digit PIN enabled
                    </span>
                    <button
                      type="button"
                      onClick={onLockNow}
                      className="px-3 py-1.5 rounded-full bg-[#10E89A] text-[#07140F] font-semibold cursor-pointer"
                    >
                      Lock now
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#4C5954] dark:text-[#B5C1BC]">
                      Auto-lock when switching apps
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pinConfig.autoLockOnHide}
                      onClick={() => onUpdatePinOptions({ autoLockOnHide: !pinConfig.autoLockOnHide })}
                      className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                        pinConfig.autoLockOnHide ? 'bg-[#10E89A]' : 'bg-black/20 dark:bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          pinConfig.autoLockOnHide ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs text-[#4C5954] dark:text-[#B5C1BC]">
                      Clear chat when locked
                    </span>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={pinConfig.clearOnLock}
                      onClick={() => onUpdatePinOptions({ clearOnLock: !pinConfig.clearOnLock })}
                      className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                        pinConfig.clearOnLock ? 'bg-[#10E89A]' : 'bg-black/20 dark:bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          pinConfig.clearOnLock ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={onRemovePin}
                    className="text-xs font-medium text-red-500 hover:underline cursor-pointer"
                  >
                    Remove PIN lock
                  </button>
                </div>
              ) : (
                <form onSubmit={(e) => void handleSavePin(e)} className="space-y-2">
                  <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
                    Stored securely as a salted SHA-256 hash — your plain PIN is never saved.
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinDraft}
                      onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="4-digit PIN"
                      className="min-h-[40px] px-3 rounded-xl text-xs bg-black/[0.05] dark:bg-[#191F1D] text-[#0E1110] dark:text-white placeholder:text-[#7D8A85]"
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={4}
                      value={pinConfirm}
                      onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                      placeholder="Confirm PIN"
                      className="min-h-[40px] px-3 rounded-xl text-xs bg-black/[0.05] dark:bg-[#191F1D] text-[#0E1110] dark:text-white placeholder:text-[#7D8A85]"
                    />
                  </div>
                  {pinError && <p className="text-xs text-red-500">{pinError}</p>}
                  <button
                    type="submit"
                    disabled={pinSaving || pinDraft.length < 4}
                    className="w-full min-h-[40px] rounded-xl text-xs font-semibold bg-[#191F1D] dark:bg-white/[0.1] text-white hover:bg-[#232B28] dark:hover:bg-white/[0.16] disabled:opacity-40 cursor-pointer"
                  >
                    {pinSaving ? 'Saving…' : 'Enable PIN Lock'}
                  </button>
                </form>
              )}
            </div>

            {/* Verified Security Safeguards */}
            <div className="space-y-2 pb-4 border-b border-black/[0.07] dark:border-white/[0.07]">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <ShieldCheck className="w-4 h-4 text-[#0B9B67] dark:text-[#10E89A]" />
                <span>Data &amp; privacy protection</span>
              </div>
              <ul className="space-y-1.5 text-xs text-[#6B7873] dark:text-[#9BA8A3]">
                <li>· API keys stay strictly on the server — never inside your phone app</li>
                <li>· Local conversation history is OFF by default (memory only)</li>
                <li>· Server rate limiting, input validation &amp; hardened HTTP headers enabled</li>
              </ul>
            </div>

            {/* Provider & Microphone Settings */}
            <div className="space-y-3 pb-4 border-b border-black/[0.07] dark:border-white/[0.07]">
              <h3 className="text-xs font-semibold">Provider &amp; microphone</h3>
              <div className="grid grid-cols-2 gap-1.5">
                {(['mock', 'live'] as ProviderMode[]).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onSetProviderMode(mode)}
                    aria-pressed={state.settings.providerMode === mode}
                    className={`min-h-[38px] rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                      state.settings.providerMode === mode
                        ? 'bg-[#10E89A] text-[#07140F]'
                        : 'bg-black/[0.05] text-[#4C5954] dark:bg-[#191F1D] dark:text-[#A3B0AB]'
                    }`}
                  >
                    {mode === 'mock' ? 'Built-in Live' : 'Custom Proxy (WS)'}
                  </button>
                ))}
              </div>

              {state.settings.providerMode === 'mock' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium">Live microphone (real voice)</p>
                      <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
                        Permission: {state.micPermission}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={state.settings.useRealMicInDemo}
                      onClick={() => onSetUseRealMic(!state.settings.useRealMicInDemo)}
                      className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                        state.settings.useRealMicInDemo ? 'bg-[#10E89A]' : 'bg-black/20 dark:bg-white/20'
                      }`}
                    >
                      <span
                        className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                          state.settings.useRealMicInDemo ? 'translate-x-5' : 'translate-x-0'
                        }`}
                      />
                    </button>
                  </div>

                  {state.micPermission !== 'granted' && (
                    <button
                      type="button"
                      onClick={onRequestMic}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0B9B67] dark:text-[#10E89A] hover:underline cursor-pointer"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      Allow microphone access
                    </button>
                  )}
                </div>
              )}

              {state.settings.providerMode === 'mock' && (
                <div className="space-y-1.5 pt-1">
                  <p className="text-xs font-medium text-[#5A6762] dark:text-[#9BA8A3]">
                    Test error handling
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        ['none', 'Normal'],
                        ['network_drop', 'Net drop'],
                        ['empty_transcript', 'Empty STT'],
                      ] as const
                    ).map(([key, label]) => (
                      <button
                        key={key}
                        type="button"
                        onClick={() => onSetNextFault(key)}
                        aria-pressed={state.settings.nextFault === key}
                        className={`min-h-[34px] px-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                          state.settings.nextFault === key
                            ? 'bg-[#10E89A]/20 text-[#0B6F4B] dark:text-[#10E89A] border border-[#10E89A]/40'
                            : 'bg-black/[0.05] text-[#5A6762] dark:bg-[#191F1D] dark:text-[#8A9691]'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* History & Mute Controls */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium">Save local history</p>
                  <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
                    Off by default. Transcripts stay in memory only.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.settings.saveLocalHistory}
                  onClick={onToggleSaveHistory}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                    state.settings.saveLocalHistory ? 'bg-[#10E89A]' : 'bg-black/20 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                      state.settings.saveLocalHistory ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-medium">Mute all spoken output</p>
                  <p className="text-xs text-[#6B7873] dark:text-[#8A9691]">
                    Show translated text only with zero playback.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={state.settings.globalMuted}
                  onClick={onToggleGlobalMute}
                  className={`shrink-0 w-11 h-6 rounded-full p-0.5 transition-colors cursor-pointer ${
                    state.settings.globalMuted ? 'bg-[#F5A524]' : 'bg-black/20 dark:bg-white/20'
                  }`}
                >
                  <span
                    className={`block w-5 h-5 rounded-full bg-white shadow-sm transition-transform ${
                      state.settings.globalMuted ? 'translate-x-5' : 'translate-x-0'
                    }`}
                  />
                </button>
              </div>

              <button
                type="button"
                onClick={onClearChat}
                disabled={state.messages.length === 0}
                className="w-full min-h-[42px] rounded-2xl inline-flex items-center justify-center gap-2 text-xs font-semibold bg-black/[0.06] dark:bg-[#191F1D] text-[#1A2420] dark:text-[#E5EEEC] hover:bg-red-500/15 hover:text-red-500 disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear conversation &amp; memory
              </button>
            </div>
          </>
        )}

        {tab === 'wiring' && (
          <div className="space-y-4">
            <p className="text-xs text-[#5A6762] dark:text-[#9BA8A3] leading-relaxed">
              True cross-lingual <strong className="text-[#0E1110] dark:text-white">Own-Voice translation</strong> runs a
              voice-cloning model server-side behind your HTTPS proxy (for example{' '}
              <strong className="text-[#0E1110] dark:text-white">ElevenLabs Instant Voice Cloning</strong>,{' '}
              <strong className="text-[#0E1110] dark:text-white">Cartesia</strong>, or self-hosted{' '}
              <strong className="text-[#0E1110] dark:text-white">XTTS-v2</strong>) so API keys never enter client code.
            </p>

            <CopyableCodeBlock label="Folder structure" code={FOLDER_TREE} />
            <CopyableCodeBlock label="Environment separation" code={ENV_PROXY_SNIPPET} />
            <CopyableCodeBlock label="Own-voice proxy endpoints" code={PROXY_WS_SNIPPET} />
            <CopyableCodeBlock label="iOS / Android audio session" code={EXPO_AUDIO_SNIPPET} />
          </div>
        )}
      </div>
    </aside>
  );
}
