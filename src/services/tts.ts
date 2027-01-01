import { getLanguage } from '../data/languages';
import type { LanguageCode, SpeakerId } from '../types/conversation';
import { LiveProxyVoiceCloneProvider } from './voiceClone';

export interface TTSSpeakOptions {
  text: string;
  language: LanguageCode;
  speaker?: SpeakerId;
  rate?: number;
  voiceId?: string | null;
  preferOwnVoice?: boolean;
  proxyBaseUrl?: string;
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (error: Error) => void;
}

export interface TTSProvider {
  readonly id: string;
  speak(options: TTSSpeakOptions): Promise<void>;
  stop(): void;
  isSpeaking(): boolean;
  setMuted(muted: boolean): void;
  unlockAudio?(): void;
}

// Shared Audio element + Web Audio unlock so Android Chrome / iOS Safari allow
// automatic playback of translated speech even seconds after the user's mic tap.
let sharedAudioEl: HTMLAudioElement | null = null;
let audioUnlocked = false;

const SILENT_UNLOCK_WAV =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

function getSharedAudio(): HTMLAudioElement | null {
  if (typeof window === 'undefined') return null;
  if (!sharedAudioEl) {
    sharedAudioEl = new Audio();
    sharedAudioEl.preload = 'auto';
    sharedAudioEl.volume = 1;
    sharedAudioEl.setAttribute('playsinline', 'true');
  }
  return sharedAudioEl;
}

export function unlockBrowserAudioPlayback(): void {
  if (audioUnlocked || typeof window === 'undefined') return;
  try {
    const el = getSharedAudio();
    if (el && !el.src) {
      // Tiny silent WAV frame unlocks HTMLAudioElement for subsequent async plays
      el.src = SILENT_UNLOCK_WAV;
      const playPromise = el.play();
      if (playPromise) {
        void playPromise
          .then(() => {
            // Only pause if the element is still holding the silent unlock clip
            if (el.src === SILENT_UNLOCK_WAV) {
              el.pause();
              el.currentTime = 0;
            }
            audioUnlocked = true;
          })
          .catch(() => {
            // Will retry on next user gesture
          });
      }
    }
  } catch {
    // Ignore
  }
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = window.atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/wav' });
  return URL.createObjectURL(blob);
}

/**
 * Device TTS fallback using Web SpeechSynthesis.
 */
export class DeviceTTSProvider implements TTSProvider {
  readonly id = 'device-tts';
  private speaking = false;
  private muted = false;
  private fallbackTimer: number | null = null;
  private resolveActive: (() => void) | null = null;

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted && this.speaking) {
      this.stop();
    }
  }

  isSpeaking(): boolean {
    return this.speaking;
  }

  unlockAudio(): void {
    unlockBrowserAudioPlayback();
  }

  speak(options: TTSSpeakOptions): Promise<void> {
    this.stop();

    const text = options.text.trim();
    if (!text || this.muted) {
      options.onEnd?.();
      return Promise.resolve();
    }

    const locale = getLanguage(options.language).locale;

    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return this.runTimedSilentPlayback(text, options);
    }

    return new Promise<void>((resolve) => {
      this.speaking = true;
      this.resolveActive = resolve;
      let started = false;
      let finished = false;

      const finish = () => {
        if (finished) return;
        finished = true;
        this.clearFallbackTimer();
        this.speaking = false;
        this.resolveActive = null;
        options.onEnd?.();
        resolve();
      };

      try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = locale;
        utterance.rate = options.rate ?? 0.98;

        const voices = window.speechSynthesis.getVoices();
        const langPrefix = locale.split('-')[0].toLowerCase();
        const matched =
          voices.find((v) => v.lang.toLowerCase() === locale.toLowerCase()) ??
          voices.find((v) => v.lang.toLowerCase().startsWith(langPrefix));
        if (matched) {
          utterance.voice = matched;
        }

        utterance.onstart = () => {
          started = true;
          options.onStart?.();
        };
        utterance.onend = () => finish();
        utterance.onerror = () => finish();

        const maxDurationMs = Math.min(Math.max(text.length * 140, 5000), 18000);
        this.fallbackTimer = window.setTimeout(() => {
          if (!started && !finished) {
            options.onStart?.();
            this.fallbackTimer = window.setTimeout(finish, Math.min(maxDurationMs, 3500));
          } else {
            finish();
          }
        }, maxDurationMs);

        const synth = window.speechSynthesis;
        const doSpeak = () => {
          if (finished) return;
          try {
            if (synth.paused) synth.resume();
            synth.speak(utterance);
          } catch {
            finish();
          }
        };

        // Calling cancel() + speak() in the same tick silently drops utterances on Android Chrome.
        if (synth.speaking || synth.pending) {
          synth.cancel();
          window.setTimeout(doSpeak, 40);
        } else {
          doSpeak();
        }
      } catch (err) {
        this.speaking = false;
        this.resolveActive = null;
        options.onError?.(err instanceof Error ? err : new Error('TTS playback failed'));
        resolve();
      }
    });
  }

  stop(): void {
    this.clearFallbackTimer();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    this.speaking = false;
    const resolver = this.resolveActive;
    this.resolveActive = null;
    resolver?.();
  }

  private runTimedSilentPlayback(text: string, options: TTSSpeakOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      this.speaking = true;
      this.resolveActive = resolve;
      options.onStart?.();
      const durationMs = Math.min(Math.max(text.length * 55, 1200), 4200);
      this.fallbackTimer = window.setTimeout(() => {
        this.speaking = false;
        this.resolveActive = null;
        options.onEnd?.();
        resolve();
      }, durationMs);
    });
  }

  private clearFallbackTimer(): void {
    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }
  }
}

/**
 * Primary audible TTS provider:
 * 1. If speaker has a synced Own-Voice clone proxy (ElevenLabs/XTTS/Cartesia), plays in their exact cloned voice.
 * 2. Otherwise, calls built-in POST /api/tts (gemini-3.8-flash-lite-tts) for natural multilingual audio playback.
 * 3. Falls back to device SpeechSynthesis if network/TTS endpoint is unreachable.
 */
export class LiveProxyTTSProvider implements TTSProvider {
  readonly id = 'live-proxy-tts';
  private static audioCache = new Map<string, { audioBase64: string; mimeType: string }>();
  private static serverTtsCooldownUntil = 0;
  private fallback = new DeviceTTSProvider();
  private activeObjectUrl: string | null = null;
  private abortController: AbortController | null = null;
  private muted = false;
  private speaking = false;
  private resolveActive: (() => void) | null = null;

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.fallback.setMuted(muted);
    if (muted && this.speaking) {
      this.stop();
    }
  }

  isSpeaking(): boolean {
    return this.speaking || this.fallback.isSpeaking();
  }

  unlockAudio(): void {
    unlockBrowserAudioPlayback();
  }

  async speak(options: TTSSpeakOptions): Promise<void> {
    this.stop();
    const text = options.text.trim();
    if (!text || this.muted) {
      options.onEnd?.();
      return;
    }

    // 1. Synced Own-Voice cloning (built-in ElevenLabs routes OR custom HTTPS proxy URL)
    if (options.voiceId && !options.voiceId.startsWith('local_voice_')) {
      try {
        const cloneClient = new LiveProxyVoiceCloneProvider(options.proxyBaseUrl ?? '');
        const audioUrl = await cloneClient.synthesizeSpeechUrl({
          text,
          targetLanguage: options.language,
          voiceId: options.voiceId,
        });
        if (audioUrl) {
          await this.playAudioUrl(audioUrl, options);
          return;
        }
      } catch (err) {
        if (options.preferOwnVoice) {
          options.onError?.(
            err instanceof Error ? err : new Error('Own-voice synthesis failed on proxy.')
          );
          options.onEnd?.();
          return;
        }
      }
    }

    // Respect strict Own-Voice-Only toggle ONLY if user explicitly opted out of built-in speech
    if (options.preferOwnVoice) {
      options.onEnd?.();
      return;
    }

    // 2. Client-side TTS cache (instant 0ms replay & spares free-tier TTS quota when toggling Arabic <-> English)
    const cacheKey = `${options.language}:${options.speaker ?? 'A'}:${text}`;
    const cached = LiveProxyTTSProvider.audioCache.get(cacheKey);
    if (cached) {
      try {
        const blobUrl = base64ToBlobUrl(cached.audioBase64, cached.mimeType);
        await this.playAudioUrl(blobUrl, options);
        return;
      } catch {
        LiveProxyTTSProvider.audioCache.delete(cacheKey);
      }
    }

    // 3. Built-in server multilingual TTS (/api/tts with automatic model failover)
    if (Date.now() < LiveProxyTTSProvider.serverTtsCooldownUntil) {
      return this.fallback.speak(options);
    }

    const controller = new AbortController();
    this.abortController = controller;
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          text,
          language: options.language,
          speaker: options.speaker ?? 'A',
        }),
      });

      if (!res.ok) {
        if (res.status === 429) {
          LiveProxyTTSProvider.serverTtsCooldownUntil = Date.now() + 60_000;
        }
        throw new Error(`Server TTS failed (${res.status})`);
      }

      const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
      if (!data.audioBase64) {
        throw new Error('Empty audio payload');
      }

      const mimeType = data.mimeType || 'audio/wav';
      if (LiveProxyTTSProvider.audioCache.size >= 40) {
        const oldest = LiveProxyTTSProvider.audioCache.keys().next().value;
        if (oldest) LiveProxyTTSProvider.audioCache.delete(oldest);
      }
      LiveProxyTTSProvider.audioCache.set(cacheKey, {
        audioBase64: data.audioBase64,
        mimeType,
      });

      const blobUrl = base64ToBlobUrl(data.audioBase64, mimeType);
      this.abortController = null;
      await this.playAudioUrl(blobUrl, options);
      return;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        options.onEnd?.();
        return;
      }
      this.abortController = null;
      // 4. Fallback to device SpeechSynthesis so the listener still hears the translation even on 429 quota limit
      return this.fallback.speak(options);
    }
  }

  stop(): void {
    this.abortController?.abort();
    this.abortController = null;
    this.fallback.stop();
    const audio = getSharedAudio();
    if (audio) {
      audio.onplay = null;
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
    }
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    this.speaking = false;
    const resolver = this.resolveActive;
    this.resolveActive = null;
    resolver?.();
  }

  private playAudioUrl(url: string, options: TTSSpeakOptions): Promise<void> {
    return new Promise<void>((resolve) => {
      const audio = getSharedAudio();
      if (!audio) {
        URL.revokeObjectURL(url);
        options.onEnd?.();
        resolve();
        return;
      }

      this.activeObjectUrl = url;
      this.speaking = true;
      this.resolveActive = resolve;

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        audio.onplay = null;
        audio.onended = null;
        audio.onerror = null;
        if (this.activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          this.activeObjectUrl = null;
        }
        this.speaking = false;
        this.resolveActive = null;
        options.onEnd?.();
        resolve();
      };

      audio.src = url;
      audio.volume = 1;
      audio.currentTime = 0;
      audio.onplay = () => {
        audioUnlocked = true;
        options.onStart?.();
      };
      audio.onended = finish;
      audio.onerror = () => {
        if (done) return;
        done = true;
        audio.onplay = null;
        audio.onended = null;
        audio.onerror = null;
        if (this.activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          this.activeObjectUrl = null;
        }
        this.speaking = false;
        this.resolveActive = null;
        void this.fallback.speak(options).finally(resolve);
      };

      void audio.play().catch(() => {
        if (done) return;
        done = true;
        audio.onplay = null;
        audio.onended = null;
        audio.onerror = null;
        if (this.activeObjectUrl === url) {
          URL.revokeObjectURL(url);
          this.activeObjectUrl = null;
        }
        this.speaking = false;
        this.resolveActive = null;
        void this.fallback.speak(options).finally(resolve);
      });
    });
  }
}
