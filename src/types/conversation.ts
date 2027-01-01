export type LanguageCode = 'ml' | 'en' | 'ar' | 'hi' | 'ta' | 'es';

export type SpeakerId = 'A' | 'B';

export type PipelinePhase =
  | 'idle'
  | 'listening'
  | 'transcribing'
  | 'translating'
  | 'speaking'
  | 'error';

export type AudioSessionMode = 'idle' | 'record' | 'playAudio';

export type MicPermissionState = 'prompt' | 'granted' | 'denied' | 'unavailable';

export type ProviderMode = 'mock' | 'live';

export type VoiceOutputMode = 'own_voice' | 'device_fallback';

export type VoiceCloneStatus =
  | 'none'
  | 'recording'
  | 'ready'
  | 'syncing'
  | 'synced'
  | 'error';

export interface VoiceProfile {
  speaker: SpeakerId;
  status: VoiceCloneStatus;
  consentAccepted: boolean;
  sampleUrl: string | null;
  durationSec: number;
  remoteVoiceId: string | null;
  errorText?: string;
  updatedAt: number | null;
}

export type MessageStatus =
  | 'streaming'
  | 'translating'
  | 'ready'
  | 'speaking'
  | 'error';

export type FaultSimulation = 'none' | 'network_drop' | 'empty_transcript';

export interface LanguageOption {
  code: LanguageCode;
  name: string;
  nativeName: string;
  locale: string;
  dir: 'ltr' | 'rtl';
  autoDetectSupported: boolean;
}

export interface PipelineError {
  code:
    | 'NETWORK_DROP'
    | 'EMPTY_TRANSCRIPT'
    | 'MIC_DENIED'
    | 'MIC_UNAVAILABLE'
    | 'PROVIDER_ERROR';
  speaker: SpeakerId;
  message: string;
  recoverable: boolean;
  timestamp: number;
}

export interface ConversationMessage {
  id: string;
  speaker: SpeakerId;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  detectedLanguage: LanguageCode;
  detectedByAuto: boolean;
  originalText: string;
  translatedText: string;
  translationsCache?: Partial<Record<LanguageCode, string>>;
  status: MessageStatus;
  createdAt: number;
  latencyMs?: number;
  muted: boolean;
  usedOwnVoice?: boolean;
  errorText?: string;
}

export interface SessionSettings {
  languageA: LanguageCode;
  languageB: LanguageCode;
  autoDetect: boolean;
  rotateTopPanel: boolean;
  saveLocalHistory: boolean;
  globalMuted: boolean;
  providerMode: ProviderMode;
  voiceOutputMode: VoiceOutputMode;
  useRealMicInDemo: boolean;
  nextFault: FaultSimulation;
  proxyBaseUrl: string;
}

export interface ConversationState {
  messages: ConversationMessage[];
  phase: PipelinePhase;
  activeSpeaker: SpeakerId | null;
  activePlaybackMessageId: string | null;
  audioSessionMode: AudioSessionMode;
  micPermission: MicPermissionState;
  bargeInCount: number;
  lastError: PipelineError | null;
  settings: SessionSettings;
  voiceProfiles: Record<SpeakerId, VoiceProfile>;
  partialTranscript: string;
  recordingSeconds: number;
  lastTransitionNote: string;
}
