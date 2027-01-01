import type {
  LanguageCode,
  MicPermissionState,
  SpeakerId,
} from '../types/conversation';

export interface RealAudioTurnCallbacks {
  speaker: SpeakerId;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  autoDetect: boolean;
  onRecordingTick: (elapsedSec: number) => void;
  onTranscribed: (params: {
    originalText: string;
    detectedLanguage: LanguageCode;
    translatedText: string;
    latencyMs: number;
  }) => void;
  onProcessing: () => void;
  onError: (
    code:
      | 'NETWORK_DROP'
      | 'EMPTY_TRANSCRIPT'
      | 'MIC_DENIED'
      | 'MIC_UNAVAILABLE'
      | 'PROVIDER_ERROR',
    message: string
  ) => void;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read recorded audio.'));
    reader.readAsDataURL(blob);
  });
}

function pickSupportedAudioMime(): string {
  if (typeof MediaRecorder === 'undefined') return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((mime) => MediaRecorder.isTypeSupported(mime)) ?? '';
}

/**
 * Records the speaker's REAL microphone audio via MediaRecorder, automatically
 * detects speech followed by a 1.5s pause to auto-send, and sends directly to
 * /api/translate-audio (server-side Gemini transcribe + translate).
 */
export class RealAudioTurnRecorder {
  private recorder: MediaRecorder | null = null;
  private stream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private vadIntervalId: number | null = null;
  private chunks: BlobPart[] = [];
  private timerId: number | null = null;
  private startMs = 0;
  private cancelled = false;
  private stopRequested = false;
  private abortController: AbortController | null = null;
  private activeCallbacks: RealAudioTurnCallbacks | null = null;

  async requestPermission(): Promise<MicPermissionState> {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      return 'unavailable';
    }
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((t) => t.stop());
      return 'granted';
    } catch {
      return 'denied';
    }
  }

  async start(callbacks: RealAudioTurnCallbacks): Promise<void> {
    this.cancel();
    this.cancelled = false;
    this.stopRequested = false;
    this.activeCallbacks = callbacks;

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      callbacks.onError(
        'MIC_UNAVAILABLE',
        'Live audio recording is unavailable in this browser. Try Chrome or Safari on HTTPS.'
      );
      return;
    }

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
    } catch {
      if (!this.cancelled) {
        callbacks.onError(
          'MIC_DENIED',
          'Microphone permission denied. Allow microphone access in Chrome settings and tap again.'
        );
      }
      return;
    }

    if (this.cancelled) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }

    if (this.stopRequested) {
      stream.getTracks().forEach((t) => t.stop());
      this.activeCallbacks = null;
      callbacks.onError(
        'EMPTY_TRANSCRIPT',
        'Hold the mic slightly longer while speaking, then release to send.'
      );
      return;
    }

    this.stream = stream;
    this.chunks = [];

    const mimeType = pickSupportedAudioMime();
    const recorderOptions: MediaRecorderOptions = mimeType
      ? { mimeType, audioBitsPerSecond: 32000 }
      : { audioBitsPerSecond: 32000 };
    const recorder = new MediaRecorder(stream, recorderOptions);

    recorder.ondataavailable = (ev) => {
      if (ev.data.size > 0) {
        this.chunks.push(ev.data);
      }
    };

    recorder.onstop = () => {
      this.clearTimers();
      this.closeAudioContext();
      this.releaseStream();
      this.recorder = null;

      if (this.cancelled) return;
      const cb = this.activeCallbacks;
      this.activeCallbacks = null;
      if (!cb) return;

      const recordedMime = recorder.mimeType || mimeType || 'audio/webm';
      const blob = new Blob(this.chunks, { type: recordedMime });
      this.chunks = [];

      if (blob.size < 200) {
        cb.onError(
          'EMPTY_TRANSCRIPT',
          'Recording was too short. Speak your sentence and pause or tap Send.'
        );
        return;
      }

      void this.uploadAndTranslate(blob, recordedMime, cb);
    };

    this.recorder = recorder;
    this.startMs = Date.now();
    callbacks.onRecordingTick(0);
    // 100ms timeslice flushes chunks immediately when speaking stops
    recorder.start(100);

    // Start elapsed timer
    this.timerId = window.setInterval(() => {
      const sec = Math.floor((Date.now() - this.startMs) / 1000);
      callbacks.onRecordingTick(sec);
      if (sec >= 30) {
        this.stop();
      }
    }, 250);

    // Adaptive silence detector: auto-sends ~850ms after speech finishes
    this.startSilenceAutoSend(stream);
  }

  stop(): void {
    this.stopRequested = true;
    this.clearTimers();
    this.closeAudioContext();
    const rec = this.recorder;
    if (rec && rec.state !== 'inactive') {
      try {
        if (rec.state === 'recording' && typeof rec.requestData === 'function') {
          rec.requestData();
        }
        rec.stop();
      } catch {
        // Ignore stop errors
      }
    }
  }

  cancel(): void {
    this.cancelled = true;
    this.stopRequested = true;
    this.activeCallbacks = null;
    this.clearTimers();
    this.closeAudioContext();
    this.abortController?.abort();
    this.abortController = null;
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.recorder = null;
    this.releaseStream();
    this.chunks = [];
  }

  private startSilenceAutoSend(stream: MediaStream): void {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return;

      const ctx = new AudioCtx();
      this.audioCtx = ctx;
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);

      const data = new Uint8Array(analyser.fftSize);
      let heardSpeech = false;
      let speechMs = 0;
      let lastSpeechAt = 0;
      let noiseSamples = 0;
      let noiseSum = 0;
      let noiseFloor = 0.012;
      const SILENCE_AUTO_SEND_MS = 850;
      const CHECK_INTERVAL_MS = 80;

      this.vadIntervalId = window.setInterval(() => {
        if (this.cancelled || this.stopRequested || !this.recorder) return;

        analyser.getByteTimeDomainData(data);
        let sumSquares = 0;
        for (let i = 0; i < data.length; i += 1) {
          const centered = (data[i] - 128) / 128;
          sumSquares += centered * centered;
        }
        const rms = Math.sqrt(sumSquares / data.length);
        const now = Date.now();

        // Adapt to ambient noise during first ~240ms before speech starts
        if (!heardSpeech && noiseSamples < 3 && rms < 0.05) {
          noiseSamples += 1;
          noiseSum += rms;
          noiseFloor = Math.max(0.008, noiseSum / noiseSamples);
        }

        const speechThreshold = Math.max(0.024, Math.min(0.075, noiseFloor * 2.2));

        if (rms >= speechThreshold) {
          speechMs += CHECK_INTERVAL_MS;
          if (speechMs >= 160) {
            heardSpeech = true;
          }
          lastSpeechAt = now;
        } else if (heardSpeech && now - lastSpeechAt >= SILENCE_AUTO_SEND_MS) {
          this.stop();
        }
      }, CHECK_INTERVAL_MS);
    } catch {
      // Silence detection is optional; manual Send and hold-release always work
    }
  }

  private async uploadAndTranslate(
    blob: Blob,
    mimeType: string,
    cb: RealAudioTurnCallbacks
  ): Promise<void> {
    cb.onProcessing();
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const audioBase64 = await blobToBase64(blob);
      const res = await fetch('/api/translate-audio', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          audioBase64,
          mimeType,
          sourceLanguage: cb.sourceLanguage,
          targetLanguage: cb.targetLanguage,
          autoDetect: cb.autoDetect,
        }),
      });

      if (this.cancelled) return;

      const data = (await res.json().catch(() => ({}))) as {
        empty?: boolean;
        originalText?: string;
        detectedLanguage?: LanguageCode;
        translatedText?: string;
        latencyMs?: number;
        error?: string;
      };

      if (!res.ok) {
        cb.onError(
          res.status >= 500 || res.status === 429 ? 'NETWORK_DROP' : 'PROVIDER_ERROR',
          data.error || `Translation failed (${res.status}).`
        );
        return;
      }

      if (data.empty || !data.originalText?.trim()) {
        cb.onError(
          'EMPTY_TRANSCRIPT',
          'No speech heard in your recording. Speak a bit closer to the mic and try again.'
        );
        return;
      }

      cb.onTranscribed({
        originalText: data.originalText.trim(),
        detectedLanguage: data.detectedLanguage ?? cb.sourceLanguage,
        translatedText: (data.translatedText ?? '').trim(),
        latencyMs: data.latencyMs ?? 0,
      });
    } catch (err) {
      if (this.cancelled) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      cb.onError(
        'NETWORK_DROP',
        err instanceof Error ? err.message : 'Network error while translating voice.'
      );
    } finally {
      if (this.abortController === controller) {
        this.abortController = null;
      }
    }
  }

  private clearTimers(): void {
    if (this.timerId !== null) {
      window.clearInterval(this.timerId);
      this.timerId = null;
    }
    if (this.vadIntervalId !== null) {
      window.clearInterval(this.vadIntervalId);
      this.vadIntervalId = null;
    }
  }

  private closeAudioContext(): void {
    if (this.audioCtx) {
      void this.audioCtx.close().catch(() => {});
      this.audioCtx = null;
    }
  }

  private releaseStream(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
  }
}
