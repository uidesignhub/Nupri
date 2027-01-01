import type { LanguageCode, SpeakerId } from '../types/conversation';
import { isSafeProxyUrl } from '../utils/security';

export interface RegisterVoiceSampleRequest {
  speaker: SpeakerId;
  audioBlob: Blob;
  durationSec: number;
  consentAccepted: boolean;
}

export interface RegisterVoiceSampleResult {
  remoteVoiceId: string;
  synced: boolean;
}

export interface ClonedSynthesisRequest {
  text: string;
  targetLanguage: LanguageCode;
  voiceId: string;
}

export interface VoiceCloneProvider {
  readonly id: string;
  registerVoiceSample(request: RegisterVoiceSampleRequest): Promise<RegisterVoiceSampleResult>;
  deleteVoiceProfile(voiceId: string): Promise<void>;
  synthesizeSpeechUrl(request: ClonedSynthesisRequest): Promise<string | null>;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = String(reader.result ?? '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Could not read voice sample.'));
    reader.readAsDataURL(blob);
  });
}

/**
 * In-memory local voice profile handler used when cloning isn't configured on server yet.
 */
export class MockVoiceCloneProvider implements VoiceCloneProvider {
  readonly id = 'mock-voice-clone';

  async registerVoiceSample(request: RegisterVoiceSampleRequest): Promise<RegisterVoiceSampleResult> {
    if (!request.consentAccepted) {
      throw new Error('Explicit voice consent is required before saving a voice sample.');
    }
    return {
      remoteVoiceId: `local_voice_${request.speaker.toLowerCase()}_${Date.now()}`,
      synced: false,
    };
  }

  async deleteVoiceProfile(): Promise<void> {
    // Local object URLs are revoked inside the store hook.
  }

  async synthesizeSpeechUrl(): Promise<string | null> {
    return null;
  }
}

/**
 * Own-Voice Cloning client talking strictly to the backend proxy (same-origin
 * built-in /api/voice/* routes by default, or an optional custom HTTPS proxy URL).
 * API keys NEVER enter browser/client code.
 */
export class LiveProxyVoiceCloneProvider implements VoiceCloneProvider {
  readonly id = 'live-proxy-voice-clone';
  private proxyBaseUrl: string;

  constructor(proxyBaseUrl = '') {
    this.proxyBaseUrl = proxyBaseUrl.trim();
  }

  private resolveUrl(path: string): string {
    if (!this.proxyBaseUrl) {
      return path; // Built-in same-origin Express proxy (/api/voice/*, /api/tts/clone)
    }
    if (!isSafeProxyUrl(this.proxyBaseUrl)) {
      throw new Error('Proxy URL must use HTTPS (or localhost for local testing).');
    }
    return `${this.proxyBaseUrl.replace(/\/$/, '')}${path}`;
  }

  async registerVoiceSample(request: RegisterVoiceSampleRequest): Promise<RegisterVoiceSampleResult> {
    if (!request.consentAccepted) {
      throw new Error('Explicit voice consent is required before uploading a voice sample.');
    }

    const audioBase64 = await blobToBase64(request.audioBlob);
    const mimeType = (request.audioBlob.type || 'audio/webm').split(';')[0].trim().toLowerCase();

    const res = await fetch(this.resolveUrl('/api/voice/clone'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        speaker: request.speaker,
        consentAccepted: request.consentAccepted,
        durationSec: request.durationSec,
        audioBase64,
        mimeType,
      }),
    });

    const data = (await res.json().catch(() => ({}))) as { voiceId?: string; error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Voice enrollment failed (${res.status}).`);
    }
    if (!data.voiceId) {
      throw new Error('No voice ID returned by cloning server.');
    }

    return {
      remoteVoiceId: data.voiceId,
      synced: true,
    };
  }

  async deleteVoiceProfile(voiceId: string): Promise<void> {
    if (!voiceId || voiceId.startsWith('local_voice_')) return;
    await fetch(this.resolveUrl(`/api/voice/${encodeURIComponent(voiceId)}`), {
      method: 'DELETE',
    });
  }

  async synthesizeSpeechUrl(request: ClonedSynthesisRequest): Promise<string | null> {
    if (!request.voiceId || request.voiceId.startsWith('local_voice_')) return null;
    const res = await fetch(this.resolveUrl('/api/tts/clone'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: request.text,
        targetLanguage: request.targetLanguage,
        voiceId: request.voiceId,
      }),
    });

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || `Own-voice synthesis failed (${res.status}).`);
    }

    const blob = await res.blob();
    return URL.createObjectURL(blob);
  }
}
