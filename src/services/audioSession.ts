import type { AudioSessionMode } from '../types/conversation';

type SessionListener = (mode: AudioSessionMode, note: string) => void;

/**
 * Manages mutual exclusion between audio recording and TTS playback.
 *
 * React Native (Expo) mapping:
 * - 'record':    Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true })
 * - 'playAudio': Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true, staysActiveInBackground: false })
 * - 'idle':      Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true })
 */
export class AudioSessionManager {
  private mode: AudioSessionMode = 'idle';
  private listeners = new Set<SessionListener>();

  getMode(): AudioSessionMode {
    return this.mode;
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async switchToRecord(reason = 'mic_activated'): Promise<boolean> {
    const wasPlaying = this.mode === 'playAudio';
    this.mode = 'record';
    this.emit(wasPlaying ? `Interrupted playback -> record (${reason})` : `Session -> record (${reason})`);
    return wasPlaying;
  }

  async switchToPlayback(reason = 'tts_started'): Promise<void> {
    this.mode = 'playAudio';
    this.emit(`Session -> playAudio (${reason})`);
  }

  async release(reason = 'complete'): Promise<void> {
    if (this.mode === 'idle') return;
    this.mode = 'idle';
    this.emit(`Session -> idle (${reason})`);
  }

  private emit(note: string): void {
    this.listeners.forEach((fn) => fn(this.mode, note));
  }
}
