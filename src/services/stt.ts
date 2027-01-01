import {
  DEMO_PHRASEBOOK,
  detectLanguageFromScript,
  getLanguage,
} from '../data/languages';
import type {
  FaultSimulation,
  LanguageCode,
  MicPermissionState,
  SpeakerId,
} from '../types/conversation';

export interface STTStartOptions {
  speaker: SpeakerId;
  expectedLanguage: LanguageCode;
  autoDetect: boolean;
  fault?: FaultSimulation;
  onPartial: (text: string, detectedLanguage: LanguageCode) => void;
  onFinal: (text: string, detectedLanguage: LanguageCode, detectedByAuto: boolean) => void;
  onError: (code: 'NETWORK_DROP' | 'EMPTY_TRANSCRIPT' | 'MIC_DENIED' | 'MIC_UNAVAILABLE' | 'PROVIDER_ERROR', message: string) => void;
}

export interface STTProvider {
  readonly id: string;
  requestPermission(): Promise<MicPermissionState>;
  startStreaming(options: STTStartOptions): Promise<void>;
  stop(): void;
  cancel(): void;
  dispose(): void;
}

/**
 * Simulated streaming STT provider so the app works immediately without API keys.
 * Streams natural multilingual words in real time and supports deterministic fault tests.
 */
export class MockSTTProvider implements STTProvider {
  readonly id = 'mock-stt';
  private timers: number[] = [];
  private active = false;
  private phraseCursor = 0;
  private latestOptions: STTStartOptions | null = null;
  private latestText = '';
  private latestLang: LanguageCode = 'en';

  async requestPermission(): Promise<MicPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  async startStreaming(options: STTStartOptions): Promise<void> {
    this.cancel();
    this.active = true;
    this.latestOptions = options;
    this.latestText = '';

    const lang = options.expectedLanguage;
    this.latestLang = lang;

    if (options.fault === 'network_drop') {
      const dropTimer = window.setTimeout(() => {
        if (!this.active) return;
        this.active = false;
        options.onError(
          'NETWORK_DROP',
          'Connection interrupted while streaming audio. Check your network and try again.'
        );
      }, 650);
      this.timers.push(dropTimer);
      return;
    }

    if (options.fault === 'empty_transcript') {
      const emptyTimer = window.setTimeout(() => {
        if (!this.active) return;
        this.active = false;
        options.onError(
          'EMPTY_TRANSCRIPT',
          'No speech detected. Hold closer to the microphone and try again.'
        );
      }, 750);
      this.timers.push(emptyTimer);
      return;
    }

    const entry = DEMO_PHRASEBOOK[this.phraseCursor % DEMO_PHRASEBOOK.length];
    this.phraseCursor += 1;

    const fullText = entry.text[lang];
    const tokens = fullText.split(/\s+/);
    const detected = options.autoDetect
      ? detectLanguageFromScript(fullText, lang)
      : lang;

    tokens.forEach((_, idx) => {
      const timer = window.setTimeout(() => {
        if (!this.active) return;
        const partial = tokens.slice(0, idx + 1).join(' ');
        this.latestText = partial;
        this.latestLang = detected;
        options.onPartial(partial, detected);
      }, 210 * (idx + 1));
      this.timers.push(timer);
    });

    const finalizeTimer = window.setTimeout(() => {
      if (!this.active) return;
      this.finish();
    }, 210 * tokens.length + 340);
    this.timers.push(finalizeTimer);
  }

  stop(): void {
    if (!this.active) return;
    this.finish();
  }

  cancel(): void {
    this.active = false;
    this.clearTimers();
    this.latestOptions = null;
    this.latestText = '';
  }

  dispose(): void {
    this.cancel();
  }

  private finish(): void {
    if (!this.active || !this.latestOptions) return;
    const opts = this.latestOptions;
    const text = this.latestText.trim();
    const detected = this.latestLang;
    this.active = false;
    this.clearTimers();
    this.latestOptions = null;

    if (!text) {
      opts.onError(
        'EMPTY_TRANSCRIPT',
        'No speech detected. Try holding the button a bit longer while speaking.'
      );
      return;
    }

    opts.onFinal(text, detected, opts.autoDetect);
  }

  private clearTimers(): void {
    this.timers.forEach((id) => window.clearTimeout(id));
    this.timers = [];
  }
}

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

function getBrowserSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isBrowserSpeechRecognitionSupported(): boolean {
  return getBrowserSpeechRecognitionCtor() !== null;
}

/**
 * Optional browser Web Speech API STT provider for real microphone testing
 * in Chrome/Safari/Edge preview without backend keys.
 */
export class BrowserSpeechSTTProvider implements STTProvider {
  readonly id = 'browser-speech-stt';
  private recognition: SpeechRecognitionLike | null = null;
  private finalTranscript = '';
  private interimTranscript = '';
  private latestOptions: STTStartOptions | null = null;
  private resolved = false;

  async requestPermission(): Promise<MicPermissionState> {
    if (!isBrowserSpeechRecognitionSupported()) return 'unavailable';
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'prompt';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  async startStreaming(options: STTStartOptions): Promise<void> {
    this.cancel();
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      options.onError(
        'MIC_UNAVAILABLE',
        'Live browser speech recognition is unavailable here. Turn off Live Mic to use simulated voice streaming.'
      );
      return;
    }

    this.latestOptions = options;
    this.finalTranscript = '';
    this.interimTranscript = '';
    this.resolved = false;

    const recognition = new Ctor();
    recognition.lang = getLanguage(options.expectedLanguage).locale;
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = '';
      let finalChunk = this.finalTranscript;
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const text = res[0]?.transcript ?? '';
        if (res.isFinal) {
          finalChunk += `${text} `;
        } else {
          interim += text;
        }
      }
      this.finalTranscript = finalChunk.trim();
      this.interimTranscript = interim.trim();
      const combined = `${this.finalTranscript} ${this.interimTranscript}`.trim();
      if (combined) {
        const detected = options.autoDetect
          ? detectLanguageFromScript(combined, options.expectedLanguage)
          : options.expectedLanguage;
        options.onPartial(combined, detected);
      }
    };

    recognition.onerror = (event) => {
      if (this.resolved) return;
      this.resolved = true;
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        options.onError('MIC_DENIED', 'Microphone permission was denied. Enable mic access in browser settings.');
      } else if (event.error === 'network') {
        options.onError('NETWORK_DROP', 'Speech service lost connection. Please try again.');
      } else if (event.error === 'no-speech') {
        options.onError('EMPTY_TRANSCRIPT', 'No speech detected. Hold and speak clearly into the mic.');
      } else {
        options.onError('PROVIDER_ERROR', `Microphone error (${event.error}).`);
      }
    };

    recognition.onend = () => {
      if (this.resolved || !this.latestOptions) return;
      this.resolved = true;
      const opts = this.latestOptions;
      const text = `${this.finalTranscript} ${this.interimTranscript}`.trim();
      if (!text) {
        opts.onError('EMPTY_TRANSCRIPT', 'No speech detected. Try again.');
      } else {
        const detected = opts.autoDetect
          ? detectLanguageFromScript(text, opts.expectedLanguage)
          : opts.expectedLanguage;
        opts.onFinal(text, detected, opts.autoDetect);
      }
      this.recognition = null;
      this.latestOptions = null;
    };

    this.recognition = recognition;
    try {
      recognition.start();
    } catch {
      this.resolved = true;
      options.onError('PROVIDER_ERROR', 'Could not start microphone capture.');
    }
  }

  stop(): void {
    try {
      this.recognition?.stop();
    } catch {
      // Ignore double-stop
    }
  }

  cancel(): void {
    this.resolved = true;
    try {
      this.recognition?.abort();
    } catch {
      // Ignore abort errors
    }
    this.recognition = null;
    this.latestOptions = null;
  }

  dispose(): void {
    this.cancel();
  }
}

/**
 * Production streaming STT provider contract.
 * Connects over WebSocket to a backend proxy (e.g. wss://your-proxy/ws/stt).
 * Never store provider API keys in client code.
 */
export class LiveProxySTTProvider implements STTProvider {
  readonly id = 'live-proxy-stt';
  private socket: WebSocket | null = null;
  private proxyBaseUrl: string;

  constructor(proxyBaseUrl = '') {
    this.proxyBaseUrl = proxyBaseUrl;
  }

  async requestPermission(): Promise<MicPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unavailable';
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  async startStreaming(options: STTStartOptions): Promise<void> {
    if (!this.proxyBaseUrl) {
      options.onError(
        'PROVIDER_ERROR',
        'Live proxy URL is not configured yet. Switch to Demo mode or configure VITE_PROXY_URL / your Expo proxy.'
      );
      return;
    }
    if (!/^https:\/\//i.test(this.proxyBaseUrl.trim()) && !/^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(this.proxyBaseUrl.trim())) {
      options.onError(
        'PROVIDER_ERROR',
        'Live proxy URL must use HTTPS (WSS) to protect your voice stream.'
      );
      return;
    }

    try {
      const wsUrl = `${this.proxyBaseUrl.replace(/^http/, 'ws').replace(/\/$/, '')}/ws/stt?lang=${options.expectedLanguage}&auto=${options.autoDetect ? '1' : '0'}`;
      this.socket = new WebSocket(wsUrl);
      this.socket.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as {
            type: 'partial' | 'final' | 'error';
            text?: string;
            detectedLanguage?: LanguageCode;
            message?: string;
          };
          if (payload.type === 'partial' && payload.text) {
            options.onPartial(payload.text, payload.detectedLanguage ?? options.expectedLanguage);
          } else if (payload.type === 'final' && payload.text) {
            options.onFinal(
              payload.text,
              payload.detectedLanguage ?? options.expectedLanguage,
              options.autoDetect
            );
          } else if (payload.type === 'error') {
            options.onError('NETWORK_DROP', payload.message ?? 'Streaming STT proxy error.');
          }
        } catch {
          options.onError('PROVIDER_ERROR', 'Malformed response from STT proxy.');
        }
      };
      this.socket.onerror = () => {
        options.onError('NETWORK_DROP', 'Unable to connect to live STT WebSocket proxy.');
      };
    } catch {
      options.onError('NETWORK_DROP', 'Live STT WebSocket initialization failed.');
    }
  }

  stop(): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: 'end_utterance' }));
    }
  }

  cancel(): void {
    this.socket?.close();
    this.socket = null;
  }

  dispose(): void {
    this.cancel();
  }
}
