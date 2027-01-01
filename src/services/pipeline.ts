import type {
  FaultSimulation,
  LanguageCode,
  MicPermissionState,
  PipelineError,
  ProviderMode,
  SpeakerId,
  VoiceOutputMode,
} from '../types/conversation';
import { AudioSessionManager } from './audioSession';
import { RealAudioTurnRecorder } from './realAudioSTT';
import { LiveProxySTTProvider, MockSTTProvider, type STTProvider } from './stt';
import {
  LiveProxyTranslationProvider,
  MockTranslationProvider,
  type TranslationProvider,
} from './translate';
import {
  DeviceTTSProvider,
  LiveProxyTTSProvider,
  unlockBrowserAudioPlayback,
  type TTSProvider,
} from './tts';

export interface PipelineCallbacks {
  onPhaseChange: (
    phase: 'idle' | 'listening' | 'transcribing' | 'translating' | 'speaking' | 'error',
    speaker: SpeakerId | null
  ) => void;
  onRecordingTick: (seconds: number) => void;
  onBargeIn: () => void;
  onAudioSessionChange: (mode: 'idle' | 'record' | 'playAudio', note: string) => void;
  onPartialTranscript: (speaker: SpeakerId, text: string, detectedLanguage: LanguageCode) => void;
  onFinalTranscript: (params: {
    messageId: string;
    speaker: SpeakerId;
    originalText: string;
    detectedLanguage: LanguageCode;
    targetLanguage: LanguageCode;
    detectedByAuto: boolean;
    usedOwnVoice: boolean;
  }) => void;
  onTranslationReady: (messageId: string, translatedText: string, latencyMs: number) => void;
  onPlaybackStart: (messageId: string) => void;
  onPlaybackEnd: (messageId: string) => void;
  onError: (error: PipelineError, messageId?: string) => void;
}

export interface StartTurnParams {
  speaker: SpeakerId;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  autoDetect: boolean;
  providerMode: ProviderMode;
  voiceOutputMode: VoiceOutputMode;
  speakerVoiceId: string | null;
  useRealMicInDemo: boolean;
  proxyBaseUrl: string;
  fault: FaultSimulation;
  globalMuted: boolean;
}

/**
 * Orchestrates Real Microphone Voice -> /api/translate-audio (default!)
 * or optional Demo Phrasebook / Live Proxy WebSocket -> Translation -> Own-Voice TTS.
 */
export class TranslationPipeline {
  readonly audioSession = new AudioSessionManager();
  private realRecorder = new RealAudioTurnRecorder();
  private mockSTT = new MockSTTProvider();
  private mockTranslate = new MockTranslationProvider();
  private deviceTTS = new DeviceTTSProvider();
  private liveTTS = new LiveProxyTTSProvider();

  private activeSTT: STTProvider | null = null;
  private usingRealRecorder = false;
  private stopRequestedBeforeStart = false;
  private activeTTS: TTSProvider = this.deviceTTS;
  private abortController: AbortController | null = null;
  private turnToken = 0;
  private callbacks: PipelineCallbacks;
  private unsubscribeSession: () => void;

  constructor(callbacks: PipelineCallbacks) {
    this.callbacks = callbacks;
    this.unsubscribeSession = this.audioSession.subscribe((mode, note) => {
      this.callbacks.onAudioSessionChange(mode, note);
    });
  }

  async requestMicPermission(): Promise<MicPermissionState> {
    return this.realRecorder.requestPermission();
  }

  async bargeIn(): Promise<boolean> {
    this.turnToken += 1;
    this.stopRequestedBeforeStart = false;
    const interruptedPlayback =
      this.activeTTS.isSpeaking() || this.audioSession.getMode() === 'playAudio';
    this.abortController?.abort();
    this.abortController = null;
    if (this.usingRealRecorder) {
      this.realRecorder.cancel();
      this.usingRealRecorder = false;
    }
    this.activeSTT?.cancel();
    this.activeSTT = null;
    this.activeTTS.stop();
    if (interruptedPlayback) {
      this.callbacks.onBargeIn();
    }
    return interruptedPlayback;
  }

  async startTurn(params: StartTurnParams): Promise<void> {
    // Unlock HTMLAudioElement inside the user's tap gesture so mobile Chrome plays translated audio automatically
    unlockBrowserAudioPlayback();
    await this.bargeIn();
    const token = this.turnToken;

    await this.audioSession.switchToRecord(`speaker_${params.speaker}`);
    if (token !== this.turnToken) return;
    this.callbacks.onPhaseChange('listening', params.speaker);
    this.callbacks.onRecordingTick(0);

    const preferOwnVoice = params.voiceOutputMode === 'own_voice';
    const hasLiveOwnVoice = Boolean(params.speakerVoiceId && !params.speakerVoiceId.startsWith('local_voice_'));
    const tts: TTSProvider = this.liveTTS;
    tts.setMuted(params.globalMuted);
    this.activeTTS = tts;

    // DEFAULT: Record REAL user voice and translate on server (/api/translate-audio)
    if (params.providerMode === 'mock' && params.useRealMicInDemo && params.fault === 'none') {
      this.usingRealRecorder = true;
      if (this.stopRequestedBeforeStart) {
        this.stopRequestedBeforeStart = false;
        this.usingRealRecorder = false;
        void this.audioSession.release('released_early');
        this.callbacks.onPhaseChange('idle', null);
        return;
      }
      await this.realRecorder.start({
        speaker: params.speaker,
        sourceLanguage: params.sourceLanguage,
        targetLanguage: params.targetLanguage,
        autoDetect: params.autoDetect,
        onRecordingTick: (sec) => {
          if (token !== this.turnToken) return;
          this.callbacks.onRecordingTick(sec);
        },
        onProcessing: () => {
          if (token !== this.turnToken) return;
          this.usingRealRecorder = false;
          this.callbacks.onPhaseChange('translating', params.speaker);
        },
        onTranscribed: ({ originalText, detectedLanguage, translatedText, latencyMs }) => {
          if (token !== this.turnToken) return;
          this.usingRealRecorder = false;
          const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

          this.callbacks.onFinalTranscript({
            messageId,
            speaker: params.speaker,
            originalText,
            detectedLanguage,
            targetLanguage: params.targetLanguage,
            detectedByAuto: params.autoDetect,
            usedOwnVoice: hasLiveOwnVoice,
          });
          this.callbacks.onTranslationReady(messageId, translatedText, latencyMs);

          void this.maybeSpeakResult({
            token,
            messageId,
            speaker: params.speaker,
            translatedText,
            targetLanguage: params.targetLanguage,
            tts,
            globalMuted: params.globalMuted,
            preferOwnVoice,
            hasLiveOwnVoice,
            speakerVoiceId: params.speakerVoiceId,
            proxyBaseUrl: params.proxyBaseUrl,
          });
        },
        onError: (code, message) => {
          if (token !== this.turnToken) return;
          this.usingRealRecorder = false;
          void this.audioSession.release(`real_stt_error_${code}`);
          this.callbacks.onPhaseChange('error', params.speaker);
          this.callbacks.onError({
            code,
            speaker: params.speaker,
            message,
            recoverable: true,
            timestamp: Date.now(),
          });
        },
      });
      return;
    }

    // Explicit Demo Phrasebook or Live Custom Proxy WS or Fault Simulation
    this.usingRealRecorder = false;
    const stt: STTProvider =
      params.providerMode === 'live'
        ? new LiveProxySTTProvider(params.proxyBaseUrl)
        : this.mockSTT;
    this.activeSTT = stt;

    const translator: TranslationProvider =
      params.providerMode === 'live'
        ? new LiveProxyTranslationProvider(params.proxyBaseUrl)
        : this.mockTranslate;

    await stt.startStreaming({
      speaker: params.speaker,
      expectedLanguage: params.sourceLanguage,
      autoDetect: params.autoDetect,
      fault: params.providerMode === 'mock' ? params.fault : 'none',
      onPartial: (text, detectedLang) => {
        if (token !== this.turnToken) return;
        this.callbacks.onPartialTranscript(params.speaker, text, detectedLang);
      },
      onFinal: (text, detectedLang, detectedByAuto) => {
        if (token !== this.turnToken) return;
        this.activeSTT = null;
        void this.handleFinalTranscript({
          token,
          speaker: params.speaker,
          originalText: text,
          detectedLanguage: detectedLang,
          targetLanguage: params.targetLanguage,
          detectedByAuto,
          translator,
          tts,
          globalMuted: params.globalMuted,
          voiceOutputMode: params.voiceOutputMode,
          speakerVoiceId: params.speakerVoiceId,
          proxyBaseUrl: params.proxyBaseUrl,
        });
      },
      onError: (code, message) => {
        if (token !== this.turnToken) return;
        this.activeSTT = null;
        void this.audioSession.release(`stt_error_${code}`);
        this.callbacks.onPhaseChange('error', params.speaker);
        this.callbacks.onError({
          code,
          speaker: params.speaker,
          message,
          recoverable: true,
          timestamp: Date.now(),
        });
      },
    });
  }

  stopListening(): void {
    if (this.usingRealRecorder) {
      this.realRecorder.stop();
      return;
    }
    if (this.activeSTT) {
      this.activeSTT.stop();
      return;
    }
    this.stopRequestedBeforeStart = true;
    this.realRecorder.stop();
  }

  cancelRecording(): void {
    this.turnToken += 1;
    this.stopRequestedBeforeStart = false;
    this.abortController?.abort();
    this.abortController = null;
    if (this.usingRealRecorder) {
      this.realRecorder.cancel();
      this.usingRealRecorder = false;
    }
    this.activeSTT?.cancel();
    this.activeSTT = null;
    void this.audioSession.release('cancelled_by_user');
    this.callbacks.onPhaseChange('idle', null);
  }

  async submitTypedText(params: {
    speaker: SpeakerId;
    text: string;
    sourceLanguage: LanguageCode;
    targetLanguage: LanguageCode;
    autoDetect: boolean;
    providerMode: ProviderMode;
    voiceOutputMode: VoiceOutputMode;
    speakerVoiceId: string | null;
    proxyBaseUrl: string;
    globalMuted: boolean;
  }): Promise<void> {
    unlockBrowserAudioPlayback();
    const cleaned = params.text.trim();
    if (!cleaned) return;
    await this.bargeIn();
    const token = this.turnToken;

    const preferOwnVoice = params.voiceOutputMode === 'own_voice';
    const hasLiveOwnVoice = Boolean(params.speakerVoiceId && !params.speakerVoiceId.startsWith('local_voice_'));
    const tts: TTSProvider = this.liveTTS;
    tts.setMuted(params.globalMuted);
    this.activeTTS = tts;

    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.callbacks.onFinalTranscript({
      messageId,
      speaker: params.speaker,
      originalText: cleaned,
      detectedLanguage: params.sourceLanguage,
      targetLanguage: params.targetLanguage,
      detectedByAuto: false,
      usedOwnVoice: hasLiveOwnVoice,
    });
    this.callbacks.onPhaseChange('translating', params.speaker);

    const controller = new AbortController();
    this.abortController = controller;

    try {
      const endpoint =
        params.providerMode === 'live' && params.proxyBaseUrl
          ? `${params.proxyBaseUrl.replace(/\/$/, '')}/api/translate`
          : '/api/translate';

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          text: cleaned,
          sourceLanguage: params.sourceLanguage,
          targetLanguage: params.targetLanguage,
          autoDetect: params.autoDetect,
        }),
      });

      const data = (await res.json().catch(() => ({}))) as {
        translatedText?: string;
        latencyMs?: number;
        error?: string;
      };

      if (token !== this.turnToken) return;
      this.abortController = null;

      if (!res.ok) {
        throw new Error(data.error || `Translation failed (${res.status}).`);
      }

      const translatedText = (data.translatedText ?? '').trim();
      this.callbacks.onTranslationReady(messageId, translatedText, data.latencyMs ?? 0);

      await this.maybeSpeakResult({
        token,
        messageId,
        speaker: params.speaker,
        translatedText,
        targetLanguage: params.targetLanguage,
        tts,
        globalMuted: params.globalMuted,
        preferOwnVoice,
        hasLiveOwnVoice,
        speakerVoiceId: params.speakerVoiceId,
        proxyBaseUrl: params.proxyBaseUrl,
      });
    } catch (err) {
      if (token !== this.turnToken) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await this.audioSession.release('translate_error');
      this.callbacks.onPhaseChange('error', params.speaker);
      this.callbacks.onError(
        {
          code: 'NETWORK_DROP',
          speaker: params.speaker,
          message: err instanceof Error ? err.message : 'Translation request failed.',
          recoverable: true,
          timestamp: Date.now(),
        },
        messageId
      );
    }
  }

  async replayMessage(params: {
    messageId: string;
    speaker?: SpeakerId;
    text: string;
    language: LanguageCode;
    providerMode: ProviderMode;
    voiceOutputMode: VoiceOutputMode;
    speakerVoiceId: string | null;
    proxyBaseUrl: string;
  }): Promise<void> {
    await this.bargeIn();
    const token = this.turnToken;

    const preferOwnVoice = params.voiceOutputMode === 'own_voice';
    const hasLiveOwnVoice = Boolean(params.speakerVoiceId && !params.speakerVoiceId.startsWith('local_voice_'));

    if (preferOwnVoice && !hasLiveOwnVoice) {
      this.callbacks.onPhaseChange('idle', null);
      this.callbacks.onError({
        code: 'PROVIDER_ERROR',
        speaker: params.speaker ?? 'A',
        message:
          'Own-voice audio playback needs a voice-cloning proxy URL. Generic AI voice is off.',
        recoverable: true,
        timestamp: Date.now(),
      });
      return;
    }

    unlockBrowserAudioPlayback();
    const tts: TTSProvider = this.liveTTS;
    tts.setMuted(false);
    this.activeTTS = tts;

    await this.audioSession.switchToPlayback('replay');
    this.callbacks.onPhaseChange('speaking', null);
    this.callbacks.onPlaybackStart(params.messageId);

    await tts.speak({
      text: params.text,
      language: params.language,
      speaker: params.speaker,
      voiceId: params.speakerVoiceId,
      preferOwnVoice,
      proxyBaseUrl: params.proxyBaseUrl,
      onEnd: () => {
        if (token !== this.turnToken) return;
        this.callbacks.onPlaybackEnd(params.messageId);
        void this.audioSession.release('replay_done');
        this.callbacks.onPhaseChange('idle', null);
      },
      onError: (err) => {
        if (token !== this.turnToken) return;
        this.callbacks.onError({
          code: 'PROVIDER_ERROR',
          speaker: params.speaker ?? 'A',
          message: err.message,
          recoverable: true,
          timestamp: Date.now(),
        });
      },
    });
  }

  /**
   * Immediately re-translates a previously spoken message into a newly selected
   * language (using cached result if available) and speaks it aloud right away.
   */
  async retranslateAndSpeak(params: {
    messageId: string;
    speaker: SpeakerId;
    originalText: string;
    sourceLanguage: LanguageCode;
    newTargetLanguage: LanguageCode;
    cachedText?: string;
    providerMode: ProviderMode;
    voiceOutputMode: VoiceOutputMode;
    speakerVoiceId: string | null;
    proxyBaseUrl: string;
    globalMuted: boolean;
    messageMuted: boolean;
    onUpdateMessage: (targetLanguage: LanguageCode, translatedText: string, latencyMs: number) => void;
    onStartTranslating: (targetLanguage: LanguageCode) => void;
  }): Promise<void> {
    unlockBrowserAudioPlayback();
    await this.bargeIn();
    const token = this.turnToken;

    const preferOwnVoice = params.voiceOutputMode === 'own_voice';
    const hasLiveOwnVoice = Boolean(params.speakerVoiceId && !params.speakerVoiceId.startsWith('local_voice_'));
    const tts: TTSProvider = this.liveTTS;
    tts.setMuted(params.globalMuted || params.messageMuted);
    this.activeTTS = tts;

    let translatedText = params.cachedText;
    let latencyMs = 0;

    if (translatedText === undefined) {
      if (params.sourceLanguage === params.newTargetLanguage) {
        translatedText = params.originalText;
      } else {
        params.onStartTranslating(params.newTargetLanguage);
        this.callbacks.onPhaseChange('translating', params.speaker);
        const controller = new AbortController();
        this.abortController = controller;

        try {
          const endpoint =
            params.providerMode === 'live' && params.proxyBaseUrl
              ? `${params.proxyBaseUrl.replace(/\/$/, '')}/api/translate`
              : '/api/translate';

          const res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
            body: JSON.stringify({
              text: params.originalText,
              sourceLanguage: params.sourceLanguage,
              targetLanguage: params.newTargetLanguage,
              autoDetect: false,
            }),
          });

          const data = (await res.json().catch(() => ({}))) as {
            translatedText?: string;
            latencyMs?: number;
            error?: string;
          };

          if (token !== this.turnToken) return;
          this.abortController = null;

          if (!res.ok) {
            throw new Error(data.error || `Translation failed (${res.status}).`);
          }

          translatedText = (data.translatedText ?? '').trim();
          latencyMs = data.latencyMs ?? 0;
        } catch (err) {
          if (token !== this.turnToken) return;
          if (err instanceof DOMException && err.name === 'AbortError') return;
          await this.audioSession.release('retranslate_error');
          this.callbacks.onPhaseChange('error', params.speaker);
          this.callbacks.onError(
            {
              code: 'NETWORK_DROP',
              speaker: params.speaker,
              message: err instanceof Error ? err.message : 'Translation switch failed.',
              recoverable: true,
              timestamp: Date.now(),
            },
            params.messageId
          );
          return;
        }
      }
    }

    if (token !== this.turnToken) return;
    params.onUpdateMessage(params.newTargetLanguage, translatedText, latencyMs);

    await this.maybeSpeakResult({
      token,
      messageId: params.messageId,
      speaker: params.speaker,
      translatedText,
      targetLanguage: params.newTargetLanguage,
      tts,
      globalMuted: params.globalMuted || params.messageMuted,
      preferOwnVoice,
      hasLiveOwnVoice,
      speakerVoiceId: params.speakerVoiceId,
      proxyBaseUrl: params.proxyBaseUrl,
    });
  }

  stopPlayback(): void {
    this.activeTTS.stop();
    void this.audioSession.release('playback_stopped');
    this.callbacks.onPhaseChange('idle', null);
  }

  setMuted(muted: boolean): void {
    this.deviceTTS.setMuted(muted);
    this.liveTTS.setMuted(muted);
  }

  dispose(): void {
    this.turnToken += 1;
    this.abortController?.abort();
    this.realRecorder.cancel();
    this.mockSTT.dispose();
    this.deviceTTS.stop();
    this.liveTTS.stop();
    this.unsubscribeSession();
  }

  private async maybeSpeakResult(args: {
    token: number;
    messageId: string;
    speaker: SpeakerId;
    translatedText: string;
    targetLanguage: LanguageCode;
    tts: TTSProvider;
    globalMuted: boolean;
    preferOwnVoice: boolean;
    hasLiveOwnVoice: boolean;
    speakerVoiceId: string | null;
    proxyBaseUrl: string;
  }): Promise<void> {
    if (args.globalMuted || !args.translatedText) {
      await this.audioSession.release('muted_or_empty');
      this.callbacks.onPhaseChange('idle', null);
      return;
    }

    if (args.preferOwnVoice && !args.hasLiveOwnVoice) {
      await this.audioSession.release('own_voice_proxy_required');
      this.callbacks.onPhaseChange('idle', null);
      return;
    }

    await this.audioSession.switchToPlayback(`reply_to_${args.speaker === 'A' ? 'B' : 'A'}`);
    this.callbacks.onPhaseChange('speaking', args.speaker);
    this.callbacks.onPlaybackStart(args.messageId);

    await args.tts.speak({
      text: args.translatedText,
      language: args.targetLanguage,
      speaker: args.speaker,
      voiceId: args.speakerVoiceId,
      preferOwnVoice: args.preferOwnVoice,
      proxyBaseUrl: args.proxyBaseUrl,
      onEnd: () => {
        if (args.token !== this.turnToken) return;
        this.callbacks.onPlaybackEnd(args.messageId);
        void this.audioSession.release('tts_done');
        this.callbacks.onPhaseChange('idle', null);
      },
      onError: (err) => {
        if (args.token !== this.turnToken) return;
        this.callbacks.onError({
          code: 'PROVIDER_ERROR',
          speaker: args.speaker,
          message: err.message,
          recoverable: true,
          timestamp: Date.now(),
        });
      },
    });
  }

  private async handleFinalTranscript(args: {
    token: number;
    speaker: SpeakerId;
    originalText: string;
    detectedLanguage: LanguageCode;
    targetLanguage: LanguageCode;
    detectedByAuto: boolean;
    translator: TranslationProvider;
    tts: TTSProvider;
    globalMuted: boolean;
    voiceOutputMode: VoiceOutputMode;
    speakerVoiceId: string | null;
    proxyBaseUrl: string;
  }): Promise<void> {
    const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const hasLiveOwnVoice = Boolean(
      args.speakerVoiceId && !args.speakerVoiceId.startsWith('local_voice_')
    );
    const preferOwnVoice = args.voiceOutputMode === 'own_voice';

    this.callbacks.onFinalTranscript({
      messageId,
      speaker: args.speaker,
      originalText: args.originalText,
      detectedLanguage: args.detectedLanguage,
      targetLanguage: args.targetLanguage,
      detectedByAuto: args.detectedByAuto,
      usedOwnVoice: hasLiveOwnVoice,
    });

    this.callbacks.onPhaseChange('translating', args.speaker);
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const result = await args.translator.translate({
        text: args.originalText,
        sourceLanguage: args.detectedLanguage,
        targetLanguage: args.targetLanguage,
        signal: controller.signal,
      });

      if (args.token !== this.turnToken) return;
      this.abortController = null;
      this.callbacks.onTranslationReady(messageId, result.translatedText, result.latencyMs);

      await this.maybeSpeakResult({
        token: args.token,
        messageId,
        speaker: args.speaker,
        translatedText: result.translatedText,
        targetLanguage: args.targetLanguage,
        tts: args.tts,
        globalMuted: args.globalMuted,
        preferOwnVoice,
        hasLiveOwnVoice,
        speakerVoiceId: args.speakerVoiceId,
        proxyBaseUrl: args.proxyBaseUrl,
      });
    } catch (err) {
      if (args.token !== this.turnToken) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      await this.audioSession.release('translate_error');
      this.callbacks.onPhaseChange('error', args.speaker);
      this.callbacks.onError(
        {
          code: 'NETWORK_DROP',
          speaker: args.speaker,
          message: err instanceof Error ? err.message : 'Translation request failed.',
          recoverable: true,
          timestamp: Date.now(),
        },
        messageId
      );
    }
  }
}
