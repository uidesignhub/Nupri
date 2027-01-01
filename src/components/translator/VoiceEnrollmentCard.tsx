import { useEffect, useRef, useState } from 'react';
import { Mic, Play, Square, Trash2, UploadCloud } from 'lucide-react';
import type { SpeakerId, VoiceProfile } from '../../types/conversation';
import { WaveformBars } from './WaveformBars';

interface VoiceEnrollmentCardProps {
  profile: VoiceProfile;
  speaker: SpeakerId;
  canSyncLive: boolean;
  onConsentChange: (accepted: boolean) => void;
  onSaveSample: (blob: Blob, durationSec: number) => void;
  onSyncLive: () => void;
  onDelete: () => void;
}

const MAX_SAMPLE_SECONDS = 12;

export function VoiceEnrollmentCard({
  profile,
  speaker,
  canSyncLive,
  onConsentChange,
  onSaveSample,
  onSyncLive,
  onDelete,
}: VoiceEnrollmentCardProps) {
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<number | null>(null);
  const startMsRef = useRef<number>(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isA = speaker === 'A';
  const accentText = isA
    ? 'text-[#0B9B67] dark:text-[#10E89A]'
    : 'text-[#B45309] dark:text-[#F5A524]';
  const accentButton = isA
    ? 'bg-[#10E89A] hover:bg-[#0CD38B] text-[#07140F]'
    : 'bg-[#F5A524] hover:bg-[#E09112] text-[#140D02]';

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearInterval(timerRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      audioRef.current?.pause();
    };
  }, []);

  const stopRecording = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      recorder.stop();
    }
    setRecording(false);
  };

  const startRecording = async () => {
    setLocalError(null);
    if (!profile.consentAccepted) {
      setLocalError('Confirm consent first before recording your voice sample.');
      return;
    }
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setLocalError('Microphone recording is not supported in this browser.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];

      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = () => {
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - startMsRef.current) / 1000)
        );
        stream.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
        recorderRef.current = null;

        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        chunksRef.current = [];
        if (blob.size > 0) {
          onSaveSample(blob, durationSec);
        }
      };

      recorderRef.current = recorder;
      startMsRef.current = Date.now();
      setElapsedSec(0);
      setRecording(true);
      recorder.start();

      timerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - startMsRef.current) / 1000);
        setElapsedSec(sec);
        if (sec >= MAX_SAMPLE_SECONDS) {
          stopRecording();
        }
      }, 250);
    } catch {
      setLocalError('Microphone permission denied. Allow mic access to record your voice.');
    }
  };

  const togglePlayback = () => {
    if (!profile.sampleUrl) return;
    if (playing && audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
      setPlaying(false);
      return;
    }

    const audio = new Audio(profile.sampleUrl);
    audioRef.current = audio;
    setPlaying(true);
    audio.onended = () => {
      audioRef.current = null;
      setPlaying(false);
    };
    audio.onerror = () => {
      audioRef.current = null;
      setPlaying(false);
      setLocalError('Could not play back this sample.');
    };
    void audio.play().catch(() => {
      audioRef.current = null;
      setPlaying(false);
    });
  };

  const statusText =
    profile.status === 'synced'
      ? 'Cloned voice synced'
      : profile.status === 'syncing'
        ? 'Syncing to proxy…'
        : profile.status === 'ready'
          ? `Sample saved locally (${profile.durationSec}s)`
          : profile.status === 'error'
            ? profile.errorText ?? 'Error'
            : 'No voice sample yet';

  return (
    <div className="rounded-2xl p-3.5 bg-black/[0.03] dark:bg-[#191F1D] border border-black/[0.08] dark:border-white/[0.07] space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs min-w-0">
          <span className={`font-semibold whitespace-nowrap ${accentText}`}>
            Speaker {speaker}
          </span>
          <span className="text-[#7D8A85]" aria-hidden="true">·</span>
          <span className="text-[#4C5954] dark:text-[#B5C1BC] truncate">{statusText}</span>
        </div>

        {profile.sampleUrl && (
          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              setPlaying(false);
              onDelete();
            }}
            className="min-w-[30px] min-h-[30px] inline-flex items-center justify-center rounded-lg text-[#7D8A85] hover:text-red-500 hover:bg-red-500/10 cursor-pointer shrink-0"
            aria-label={`Delete Speaker ${speaker} voice sample`}
            title="Delete voice sample"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Consent checkbox required before recording */}
      <label className="flex items-start gap-2 text-xs text-[#4C5954] dark:text-[#A3B0AB] cursor-pointer select-none leading-snug">
        <input
          type="checkbox"
          checked={profile.consentAccepted}
          onChange={(e) => {
            setLocalError(null);
            onConsentChange(e.target.checked);
          }}
          className="mt-0.5 h-4 w-4 accent-[#10E89A] rounded cursor-pointer shrink-0"
        />
        <span>This is my own voice. Use it only to speak my translations.</span>
      </label>

      <div className="flex items-center gap-2">
        {recording ? (
          <button
            type="button"
            onClick={stopRecording}
            className="flex-1 min-h-[40px] px-3 rounded-xl inline-flex items-center justify-center gap-2 text-xs font-semibold bg-slate-900 text-white dark:bg-white dark:text-slate-900 cursor-pointer"
          >
            <WaveformBars active tone="light" size="sm" />
            <span className="tabular-nums">
              Stop · {elapsedSec}s / {MAX_SAMPLE_SECONDS}s
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startRecording()}
            className={`flex-1 min-h-[40px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-semibold cursor-pointer ${
              profile.consentAccepted
                ? accentButton
                : 'bg-slate-200 text-slate-500 dark:bg-white/10 dark:text-slate-400'
            }`}
          >
            <Mic className="w-3.5 h-3.5" />
            <span>{profile.sampleUrl ? 'Re-record sample' : 'Record 10s sample'}</span>
          </button>
        )}

        {profile.sampleUrl && !recording && (
          <button
            type="button"
            onClick={togglePlayback}
            className="min-h-[40px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-white dark:bg-white/10 text-slate-800 dark:text-slate-100 border border-slate-900/10 dark:border-white/10 cursor-pointer shrink-0"
            aria-label={playing ? 'Stop voice preview' : 'Play voice preview'}
          >
            {playing ? <Square className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Stop' : 'Play'}</span>
          </button>
        )}
      </div>

      {profile.sampleUrl && profile.status === 'ready' && canSyncLive && (
        <button
          type="button"
          onClick={onSyncLive}
          className="w-full min-h-[38px] px-3 rounded-xl inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 cursor-pointer"
        >
          <UploadCloud className="w-3.5 h-3.5" />
          <span>Sync voice clone to Live Proxy</span>
        </button>
      )}

      {localError && (
        <p className="text-xs text-red-700 dark:text-red-300 leading-snug">{localError}</p>
      )}
    </div>
  );
}
