import { useCallback, useEffect, useReducer, useRef } from 'react';
import { TranslationPipeline } from '../services/pipeline';
import {
  LiveProxyVoiceCloneProvider,
  MockVoiceCloneProvider,
} from '../services/voiceClone';
import type {
  ConversationMessage,
  ConversationState,
  FaultSimulation,
  LanguageCode,
  MicPermissionState,
  PipelineError,
  PipelinePhase,
  ProviderMode,
  SessionSettings,
  SpeakerId,
  VoiceOutputMode,
  VoiceProfile,
} from '../types/conversation';

const HISTORY_STORAGE_KEY = 'duovoice_history_v1';

function createEmptyVoiceProfile(speaker: SpeakerId): VoiceProfile {
  return {
    speaker,
    status: 'none',
    consentAccepted: false,
    sampleUrl: null,
    durationSec: 0,
    remoteVoiceId: null,
    updatedAt: null,
  };
}

const DEFAULT_SETTINGS: SessionSettings = {
  languageA: 'ml',
  languageB: 'en',
  autoDetect: true,
  rotateTopPanel: true,
  saveLocalHistory: false, // Privacy-first: OFF by default
  globalMuted: false,
  providerMode: 'mock',
  voiceOutputMode: 'device_fallback', // Speaks aloud immediately via /api/tts; switches to exact cloned voice once proxy URL is synced
  useRealMicInDemo: true, // Always record REAL microphone voice by default — never fake canned text!
  nextFault: 'none',
  proxyBaseUrl: '',
};

const INITIAL_STATE: ConversationState = {
  messages: [],
  phase: 'idle',
  activeSpeaker: null,
  activePlaybackMessageId: null,
  audioSessionMode: 'idle',
  micPermission:
    typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices?.getUserMedia)
      ? 'prompt'
      : 'unavailable',
  bargeInCount: 0,
  lastError: null,
  settings: DEFAULT_SETTINGS,
  voiceProfiles: {
    A: createEmptyVoiceProfile('A'),
    B: createEmptyVoiceProfile('B'),
  },
  partialTranscript: '',
  recordingSeconds: 0,
  lastTransitionNote: 'Ready · Live mic',
};

type Action =
  | { type: 'SET_PHASE'; phase: PipelinePhase; speaker: SpeakerId | null }
  | { type: 'SET_RECORDING_SECONDS'; seconds: number }
  | { type: 'SET_AUDIO_SESSION'; mode: 'idle' | 'record' | 'playAudio'; note: string }
  | { type: 'SET_MIC_PERMISSION'; permission: MicPermissionState }
  | { type: 'SET_PARTIAL'; text: string }
  | { type: 'INCREMENT_BARGE_IN' }
  | { type: 'ADD_MESSAGE'; message: ConversationMessage }
  | {
      type: 'SET_MESSAGE_TARGET_TRANSLATING';
      messageId: string;
      targetLanguage: LanguageCode;
    }
  | {
      type: 'UPDATE_TRANSLATION';
      messageId: string;
      targetLanguage?: LanguageCode;
      translatedText: string;
      latencyMs: number;
    }
  | { type: 'SET_PLAYBACK'; messageId: string | null }
  | { type: 'TOGGLE_MESSAGE_MUTE'; messageId: string }
  | { type: 'SET_ERROR'; error: PipelineError | null; messageId?: string }
  | { type: 'UPDATE_SETTINGS'; patch: Partial<SessionSettings> }
  | { type: 'UPDATE_VOICE_PROFILE'; speaker: SpeakerId; patch: Partial<VoiceProfile> }
  | { type: 'RESET_VOICE_PROFILE'; speaker: SpeakerId }
  | { type: 'SWAP_LANGUAGES' }
  | { type: 'CLEAR_CHAT' }
  | { type: 'HYDRATE_MESSAGES'; messages: ConversationMessage[] };

function reducer(state: ConversationState, action: Action): ConversationState {
  switch (action.type) {
    case 'SET_PHASE':
      return {
        ...state,
        phase: action.phase,
        activeSpeaker: action.speaker,
        partialTranscript: action.phase === 'listening' ? state.partialTranscript : '',
        recordingSeconds: action.phase === 'listening' ? state.recordingSeconds : 0,
      };

    case 'SET_RECORDING_SECONDS':
      return { ...state, recordingSeconds: action.seconds };

    case 'SET_AUDIO_SESSION':
      return {
        ...state,
        audioSessionMode: action.mode,
        lastTransitionNote: action.note,
      };

    case 'SET_MIC_PERMISSION':
      return { ...state, micPermission: action.permission };

    case 'SET_PARTIAL':
      return { ...state, partialTranscript: action.text };

    case 'INCREMENT_BARGE_IN':
      return { ...state, bargeInCount: state.bargeInCount + 1 };

    case 'ADD_MESSAGE':
      return {
        ...state,
        lastError: null,
        messages: [...state.messages, action.message],
      };

    case 'SET_MESSAGE_TARGET_TRANSLATING':
      return {
        ...state,
        messages: state.messages.map((msg) =>
          msg.id === action.messageId
            ? {
                ...msg,
                targetLanguage: action.targetLanguage,
                status: 'translating',
                errorText: undefined,
              }
            : msg
        ),
      };

    case 'UPDATE_TRANSLATION':
      return {
        ...state,
        messages: state.messages.map((msg) => {
          if (msg.id !== action.messageId) return msg;
          const nextTarget = action.targetLanguage ?? msg.targetLanguage;
          return {
            ...msg,
            targetLanguage: nextTarget,
            translatedText: action.translatedText,
            translationsCache: {
              ...msg.translationsCache,
              [msg.detectedLanguage]: msg.originalText,
              [nextTarget]: action.translatedText,
            },
            latencyMs: action.latencyMs,
            status: 'ready',
            errorText: undefined,
          };
        }),
      };

    case 'SET_PLAYBACK':
      return {
        ...state,
        activePlaybackMessageId: action.messageId,
        messages: state.messages.map((msg) => {
          if (action.messageId && msg.id === action.messageId) {
            return { ...msg, status: 'speaking' };
          }
          if (msg.status === 'speaking') {
            return { ...msg, status: 'ready' };
          }
          return msg;
        }),
      };

    case 'TOGGLE_MESSAGE_MUTE':
      return {
        ...state,
        messages: state.messages.map((msg) =>
          msg.id === action.messageId ? { ...msg, muted: !msg.muted } : msg
        ),
      };

    case 'SET_ERROR':
      return {
        ...state,
        lastError: action.error,
        messages: action.messageId
          ? state.messages.map((msg) =>
              msg.id === action.messageId
                ? { ...msg, status: 'error', errorText: action.error?.message }
                : msg
            )
          : state.messages,
      };

    case 'UPDATE_SETTINGS':
      return {
        ...state,
        settings: { ...state.settings, ...action.patch },
      };

    case 'UPDATE_VOICE_PROFILE':
      return {
        ...state,
        voiceProfiles: {
          ...state.voiceProfiles,
          [action.speaker]: {
            ...state.voiceProfiles[action.speaker],
            ...action.patch,
          },
        },
      };

    case 'RESET_VOICE_PROFILE':
      return {
        ...state,
        voiceProfiles: {
          ...state.voiceProfiles,
          [action.speaker]: createEmptyVoiceProfile(action.speaker),
        },
      };

    case 'SWAP_LANGUAGES':
      return {
        ...state,
        settings: {
          ...state.settings,
          languageA: state.settings.languageB,
          languageB: state.settings.languageA,
        },
      };

    case 'CLEAR_CHAT':
      return {
        ...state,
        messages: [],
        phase: 'idle',
        activeSpeaker: null,
        activePlaybackMessageId: null,
        partialTranscript: '',
        lastError: null,
        bargeInCount: 0,
      };

    case 'HYDRATE_MESSAGES':
      return { ...state, messages: action.messages };

    default:
      return state;
  }
}

export function useConversation() {
  const [state, dispatch] = useReducer(reducer, INITIAL_STATE);
  const pipelineRef = useRef<TranslationPipeline | null>(null);
  const stateRef = useRef(state);
  const voiceBlobsRef = useRef<Partial<Record<SpeakerId, Blob>>>({});
  stateRef.current = state;

  useEffect(() => {
    const pipeline = new TranslationPipeline({
      onPhaseChange: (phase, speaker) => {
        dispatch({ type: 'SET_PHASE', phase, speaker });
      },
      onRecordingTick: (seconds) => {
        dispatch({ type: 'SET_RECORDING_SECONDS', seconds });
      },
      onBargeIn: () => {
        dispatch({ type: 'INCREMENT_BARGE_IN' });
      },
      onAudioSessionChange: (mode, note) => {
        dispatch({ type: 'SET_AUDIO_SESSION', mode, note });
      },
      onPartialTranscript: (_speaker, text) => {
        dispatch({ type: 'SET_PARTIAL', text });
      },
      onFinalTranscript: ({
        messageId,
        speaker,
        originalText,
        detectedLanguage,
        targetLanguage,
        detectedByAuto,
        usedOwnVoice,
      }) => {
        dispatch({
          type: 'ADD_MESSAGE',
          message: {
            id: messageId,
            speaker,
            sourceLanguage: detectedLanguage,
            targetLanguage,
            detectedLanguage,
            detectedByAuto,
            originalText,
            translatedText: '',
            status: 'translating',
            createdAt: Date.now(),
            muted: false,
            usedOwnVoice,
          },
        });
      },
      onTranslationReady: (messageId, translatedText, latencyMs) => {
        dispatch({ type: 'UPDATE_TRANSLATION', messageId, translatedText, latencyMs });
      },
      onPlaybackStart: (messageId) => {
        dispatch({ type: 'SET_PLAYBACK', messageId });
      },
      onPlaybackEnd: (messageId) => {
        if (stateRef.current.activePlaybackMessageId === messageId) {
          dispatch({ type: 'SET_PLAYBACK', messageId: null });
        }
      },
      onError: (error, messageId) => {
        dispatch({ type: 'SET_ERROR', error, messageId });
        if (error.code === 'MIC_DENIED') {
          dispatch({ type: 'SET_MIC_PERMISSION', permission: 'denied' });
        } else if (error.code === 'MIC_UNAVAILABLE') {
          dispatch({ type: 'SET_MIC_PERMISSION', permission: 'unavailable' });
        }
      },
    });

    pipelineRef.current = pipeline;
    return () => {
      pipeline.dispose();
      pipelineRef.current = null;
      // Revoke any recorded local voice sample object URLs on unmount
      (['A', 'B'] as SpeakerId[]).forEach((speaker) => {
        const url = stateRef.current.voiceProfiles[speaker].sampleUrl;
        if (url) URL.revokeObjectURL(url);
      });
    };
  }, []);

  useEffect(() => {
    try {
      if (state.settings.saveLocalHistory) {
        const serializable = state.messages.filter((m) => m.status !== 'streaming');
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(serializable));
      } else {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
      }
    } catch {
      // Ignore storage quota / privacy mode failures
    }
  }, [state.messages, state.settings.saveLocalHistory]);

  const startSpeaking = useCallback(async (speaker: SpeakerId) => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    const { settings, voiceProfiles } = stateRef.current;
    const sourceLanguage = speaker === 'A' ? settings.languageA : settings.languageB;
    const targetLanguage = speaker === 'A' ? settings.languageB : settings.languageA;
    const speakerVoiceId = voiceProfiles[speaker].remoteVoiceId;

    const currentFault = settings.nextFault;
    if (currentFault !== 'none') {
      dispatch({ type: 'UPDATE_SETTINGS', patch: { nextFault: 'none' } });
    }

    await pipeline.startTurn({
      speaker,
      sourceLanguage,
      targetLanguage,
      autoDetect: settings.autoDetect,
      providerMode: settings.providerMode,
      voiceOutputMode: settings.voiceOutputMode,
      speakerVoiceId,
      useRealMicInDemo: settings.useRealMicInDemo,
      proxyBaseUrl: settings.proxyBaseUrl,
      fault: currentFault,
      globalMuted: settings.globalMuted,
    });
  }, []);

  const stopSpeaking = useCallback(() => {
    pipelineRef.current?.stopListening();
  }, []);

  const cancelSpeaking = useCallback(() => {
    pipelineRef.current?.cancelRecording();
  }, []);

  const submitTyped = useCallback(async (speaker: SpeakerId, text: string) => {
    const pipeline = pipelineRef.current;
    if (!pipeline) return;
    const { settings, voiceProfiles } = stateRef.current;
    await pipeline.submitTypedText({
      speaker,
      text,
      sourceLanguage: speaker === 'A' ? settings.languageA : settings.languageB,
      targetLanguage: speaker === 'A' ? settings.languageB : settings.languageA,
      autoDetect: settings.autoDetect,
      providerMode: settings.providerMode,
      voiceOutputMode: settings.voiceOutputMode,
      speakerVoiceId: voiceProfiles[speaker].remoteVoiceId,
      proxyBaseUrl: settings.proxyBaseUrl,
      globalMuted: settings.globalMuted,
    });
  }, []);

  const replayMessage = useCallback(async (message: ConversationMessage) => {
    if (!message.translatedText || message.muted) return;
    const { settings, voiceProfiles } = stateRef.current;
    await pipelineRef.current?.replayMessage({
      messageId: message.id,
      speaker: message.speaker,
      text: message.translatedText,
      language: message.targetLanguage,
      providerMode: settings.providerMode,
      voiceOutputMode: settings.voiceOutputMode,
      speakerVoiceId: voiceProfiles[message.speaker].remoteVoiceId,
      proxyBaseUrl: settings.proxyBaseUrl,
    });
  }, []);

  const stopPlayback = useCallback(() => {
    pipelineRef.current?.stopPlayback();
    dispatch({ type: 'SET_PLAYBACK', messageId: null });
  }, []);

  const toggleMessageMute = useCallback((messageId: string) => {
    const target = stateRef.current.messages.find((m) => m.id === messageId);
    if (target && !target.muted && stateRef.current.activePlaybackMessageId === messageId) {
      pipelineRef.current?.stopPlayback();
      dispatch({ type: 'SET_PLAYBACK', messageId: null });
    }
    dispatch({ type: 'TOGGLE_MESSAGE_MUTE', messageId });
  }, []);

  const setLanguage = useCallback((speaker: SpeakerId, code: LanguageCode) => {
    const current = stateRef.current;
    const prevLang = speaker === 'A' ? current.settings.languageA : current.settings.languageB;
    dispatch({
      type: 'UPDATE_SETTINGS',
      patch: speaker === 'A' ? { languageA: code } : { languageB: code },
    });

    // Dynamically re-translate & speak the latest message from the other speaker when switching languages!
    if (code === prevLang || current.phase === 'listening') return;
    const latestFromPartner = [...current.messages]
      .reverse()
      .find((m) => m.speaker !== speaker && m.originalText.trim().length > 0);
    if (!latestFromPartner) return;

    const cachedText = latestFromPartner.translationsCache?.[code];
    void pipelineRef.current?.retranslateAndSpeak({
      messageId: latestFromPartner.id,
      speaker: latestFromPartner.speaker,
      originalText: latestFromPartner.originalText,
      sourceLanguage: latestFromPartner.detectedLanguage,
      newTargetLanguage: code,
      cachedText,
      providerMode: current.settings.providerMode,
      voiceOutputMode: current.settings.voiceOutputMode,
      speakerVoiceId: current.voiceProfiles[latestFromPartner.speaker].remoteVoiceId,
      proxyBaseUrl: current.settings.proxyBaseUrl,
      globalMuted: current.settings.globalMuted,
      messageMuted: latestFromPartner.muted,
      onStartTranslating: (targetLanguage) => {
        dispatch({
          type: 'SET_MESSAGE_TARGET_TRANSLATING',
          messageId: latestFromPartner.id,
          targetLanguage,
        });
      },
      onUpdateMessage: (targetLanguage, translatedText, latencyMs) => {
        dispatch({
          type: 'UPDATE_TRANSLATION',
          messageId: latestFromPartner.id,
          targetLanguage,
          translatedText,
          latencyMs,
        });
      },
    });
  }, []);

  const swapLanguages = useCallback(() => {
    dispatch({ type: 'SWAP_LANGUAGES' });
  }, []);

  const toggleAutoDetect = useCallback(() => {
    dispatch({
      type: 'UPDATE_SETTINGS',
      patch: { autoDetect: !stateRef.current.settings.autoDetect },
    });
  }, []);

  const toggleRotateTop = useCallback(() => {
    dispatch({
      type: 'UPDATE_SETTINGS',
      patch: { rotateTopPanel: !stateRef.current.settings.rotateTopPanel },
    });
  }, []);

  const toggleGlobalMute = useCallback(() => {
    const nextMuted = !stateRef.current.settings.globalMuted;
    pipelineRef.current?.setMuted(nextMuted);
    if (nextMuted) {
      dispatch({ type: 'SET_PLAYBACK', messageId: null });
    }
    dispatch({ type: 'UPDATE_SETTINGS', patch: { globalMuted: nextMuted } });
  }, []);

  const toggleSaveLocalHistory = useCallback(() => {
    const nextSave = !stateRef.current.settings.saveLocalHistory;
    dispatch({ type: 'UPDATE_SETTINGS', patch: { saveLocalHistory: nextSave } });
    if (!nextSave) {
      try {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
      } catch {
        // Ignore
      }
    }
  }, []);

  const setProviderMode = useCallback((mode: ProviderMode) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch: { providerMode: mode } });
  }, []);

  const setVoiceOutputMode = useCallback((mode: VoiceOutputMode) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch: { voiceOutputMode: mode } });
  }, []);

  const setUseRealMic = useCallback(async (enabled: boolean) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch: { useRealMicInDemo: enabled } });
    if (enabled && pipelineRef.current) {
      const permission = await pipelineRef.current.requestMicPermission();
      dispatch({ type: 'SET_MIC_PERMISSION', permission });
    }
  }, []);

  const requestMicPermission = useCallback(async () => {
    if (!pipelineRef.current) return;
    const permission = await pipelineRef.current.requestMicPermission();
    dispatch({ type: 'SET_MIC_PERMISSION', permission });
  }, []);

  const setVoiceConsent = useCallback((speaker: SpeakerId, accepted: boolean) => {
    dispatch({
      type: 'UPDATE_VOICE_PROFILE',
      speaker,
      patch: { consentAccepted: accepted },
    });
  }, []);

  const saveVoiceSample = useCallback(
    async (speaker: SpeakerId, audioBlob: Blob, durationSec: number) => {
      const prevUrl = stateRef.current.voiceProfiles[speaker].sampleUrl;
      if (prevUrl) URL.revokeObjectURL(prevUrl);

      const sampleUrl = URL.createObjectURL(audioBlob);
      voiceBlobsRef.current[speaker] = audioBlob;

      const { consentAccepted } = stateRef.current.voiceProfiles[speaker];
      const { providerMode, proxyBaseUrl } = stateRef.current.settings;

      dispatch({
        type: 'UPDATE_VOICE_PROFILE',
        speaker,
        patch: {
          sampleUrl,
          durationSec,
          status: providerMode === 'live' && proxyBaseUrl ? 'syncing' : 'ready',
          errorText: undefined,
          updatedAt: Date.now(),
        },
      });

      try {
        const provider =
          providerMode === 'live' && proxyBaseUrl
            ? new LiveProxyVoiceCloneProvider(proxyBaseUrl)
            : new MockVoiceCloneProvider();

        const result = await provider.registerVoiceSample({
          speaker,
          audioBlob,
          durationSec,
          consentAccepted,
        });

        dispatch({
          type: 'UPDATE_VOICE_PROFILE',
          speaker,
          patch: {
            remoteVoiceId: result.synced ? result.remoteVoiceId : null,
            status: result.synced ? 'synced' : 'ready',
            errorText: undefined,
          },
        });
      } catch (err) {
        dispatch({
          type: 'UPDATE_VOICE_PROFILE',
          speaker,
          patch: {
            status: 'error',
            errorText: err instanceof Error ? err.message : 'Could not save voice profile.',
          },
        });
      }
    },
    []
  );

  const syncVoiceProfileToProxy = useCallback(async (speaker: SpeakerId) => {
    const profile = stateRef.current.voiceProfiles[speaker];
    const blob = voiceBlobsRef.current[speaker];
    const { proxyBaseUrl } = stateRef.current.settings;

    if (!blob || !profile.consentAccepted) return;

    dispatch({
      type: 'UPDATE_VOICE_PROFILE',
      speaker,
      patch: { status: 'syncing', errorText: undefined },
    });

    try {
      const provider = new LiveProxyVoiceCloneProvider(proxyBaseUrl);
      const result = await provider.registerVoiceSample({
        speaker,
        audioBlob: blob,
        durationSec: profile.durationSec,
        consentAccepted: profile.consentAccepted,
      });

      dispatch({
        type: 'UPDATE_VOICE_PROFILE',
        speaker,
        patch: {
          remoteVoiceId: result.remoteVoiceId,
          status: 'synced',
          errorText: undefined,
          updatedAt: Date.now(),
        },
      });
    } catch (err) {
      dispatch({
        type: 'UPDATE_VOICE_PROFILE',
        speaker,
        patch: {
          status: 'error',
          errorText: err instanceof Error ? err.message : 'Failed to sync voice sample.',
        },
      });
    }
  }, []);

  const deleteVoiceProfile = useCallback(async (speaker: SpeakerId) => {
    const profile = stateRef.current.voiceProfiles[speaker];
    if (profile.sampleUrl) {
      URL.revokeObjectURL(profile.sampleUrl);
    }
    delete voiceBlobsRef.current[speaker];

    const { proxyBaseUrl } = stateRef.current.settings;
    if (profile.remoteVoiceId && !profile.remoteVoiceId.startsWith('local_voice_')) {
      try {
        const provider = new LiveProxyVoiceCloneProvider(proxyBaseUrl);
        await provider.deleteVoiceProfile(profile.remoteVoiceId);
      } catch {
        // Always wipe local profile regardless of remote cleanup result
      }
    }

    dispatch({ type: 'RESET_VOICE_PROFILE', speaker });
  }, []);

  const setNextFault = useCallback((fault: FaultSimulation) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch: { nextFault: fault } });
  }, []);

  const setProxyBaseUrl = useCallback((url: string) => {
    dispatch({ type: 'UPDATE_SETTINGS', patch: { proxyBaseUrl: url } });
  }, []);

  const dismissError = useCallback(() => {
    dispatch({ type: 'SET_ERROR', error: null });
    if (stateRef.current.phase === 'error') {
      dispatch({ type: 'SET_PHASE', phase: 'idle', speaker: null });
    }
  }, []);

  const clearChat = useCallback(() => {
    void pipelineRef.current?.bargeIn();
    void pipelineRef.current?.audioSession.release('clear_chat');
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
    } catch {
      // Ignore
    }
    dispatch({ type: 'CLEAR_CHAT' });
  }, []);

  return {
    state,
    actions: {
      startSpeaking,
      stopSpeaking,
      cancelSpeaking,
      submitTyped,
      replayMessage,
      stopPlayback,
      toggleMessageMute,
      setLanguage,
      swapLanguages,
      toggleAutoDetect,
      toggleRotateTop,
      toggleGlobalMute,
      toggleSaveLocalHistory,
      setProviderMode,
      setVoiceOutputMode,
      setUseRealMic,
      requestMicPermission,
      setVoiceConsent,
      saveVoiceSample,
      syncVoiceProfileToProxy,
      deleteVoiceProfile,
      setNextFault,
      setProxyBaseUrl,
      dismissError,
      clearChat,
    },
  };
}
