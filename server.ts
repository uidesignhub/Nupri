import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  ml: 'Malayalam',
  ar: 'Arabic',
  hi: 'Hindi',
  ta: 'Tamil',
  es: 'Spanish',
};

const VALID_CODES = new Set(Object.keys(LANGUAGE_NAMES));

function normalizeLanguageCode(input: unknown, fallback: string): string {
  const code = String(input ?? '').trim().toLowerCase();
  if (VALID_CODES.has(code)) return code;
  const entry = Object.entries(LANGUAGE_NAMES).find(
    ([, name]) => name.toLowerCase() === code
  );
  return entry ? entry[0] : fallback;
}

function getApiKey(): string {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Check Settings > Secrets in AI Studio.'
    );
  }
  return key;
}

let sharedAi: GoogleGenAI | null = null;
let sharedAudioAi: GoogleGenAI | null = null;

function getAiClients() {
  const apiKey = getApiKey();
  if (!sharedAi) {
    sharedAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  if (!sharedAudioAi) {
    sharedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return { ai: sharedAi, audioAi: sharedAudioAi };
}

function cleanMimeType(raw: unknown): string {
  const val = String(raw ?? 'audio/webm').split(';')[0].trim().toLowerCase();
  if (
    val === 'audio/webm' ||
    val === 'audio/mp4' ||
    val === 'audio/mpeg' ||
    val === 'audio/mp3' ||
    val === 'audio/wav' ||
    val === 'audio/ogg' ||
    val === 'audio/aac'
  ) {
    return val;
  }
  return 'audio/webm';
}

const MAX_TEXT_LENGTH = 1200;
const MAX_AUDIO_BASE64_LENGTH = 12_000_000;
const BASE64_PATTERN = /^[A-Za-z0-9+/=]+$/;

function sanitizeText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim();
}

function getClientIp(req: express.Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function createRateLimiter(maxRequests: number, windowMs: number) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const now = Date.now();
    const key = `${req.path}:${getClientIp(req)}`;
    const existing = buckets.get(key);
    if (!existing || now >= existing.resetAt) {
      buckets.set(key, { count: 1, resetAt: now + windowMs });
      if (buckets.size > 2000) {
        for (const [k, v] of buckets) {
          if (now >= v.resetAt) buckets.delete(k);
        }
      }
      next();
      return;
    }
    if (existing.count >= maxRequests) {
      const retryAfter = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfter));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfter}s and try again.`,
      });
      return;
    }
    existing.count += 1;
    next();
  };
}

function extractGeminiError(err: unknown): { status: number; message: string } {
  const rawMessage = err instanceof Error ? err.message : String(err);
  if (rawMessage.includes('PERMISSION_DENIED') || rawMessage.includes('API_KEY_INVALID')) {
    return {
      status: 403,
      message: 'API configuration error. Please check server credentials.',
    };
  }
  if (rawMessage.includes('RESOURCE_EXHAUSTED') || rawMessage.includes('429')) {
    return {
      status: 429,
      message: 'Rate limit reached. Please wait a moment and try again.',
    };
  }
  if (rawMessage.includes('GEMINI_API_KEY is not configured')) {
    return { status: 503, message: 'Live voice service is not configured yet.' };
  }
  return { status: 500, message: 'Translation request failed. Please try again.' };
}

async function translateTextWithGemini(params: {
  text: string;
  sourceLanguage: string;
  targetLanguage: string;
  autoDetect: boolean;
}): Promise<{ detectedLanguage: string; translatedText: string }> {
  const { ai } = getAiClients();
  const targetName = LANGUAGE_NAMES[params.targetLanguage] ?? 'English';
  const sourceName = LANGUAGE_NAMES[params.sourceLanguage] ?? 'Malayalam';

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    system_instruction:
      'You are a precise, natural face-to-face voice interpreter. Translate only the spoken utterance naturally into the target language, preserving tone and meaning. Never add commentary, greetings, or explanations.',
    input: params.autoDetect
      ? `Detect the spoken language (choose one code from: en, ml, ar, hi, ta, es; default ${params.sourceLanguage} if mixed/unclear) and translate this utterance into ${targetName} (${params.targetLanguage}):\n\n"${params.text}"`
      : `Source language: ${sourceName} (${params.sourceLanguage}). Translate this utterance accurately into ${targetName} (${params.targetLanguage}):\n\n"${params.text}"`,
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          detectedLanguage: {
            type: 'string',
            description: 'One of en, ml, ar, hi, ta, es',
          },
          translatedText: {
            type: 'string',
            description: 'Natural translation in target language only',
          },
        },
        required: ['detectedLanguage', 'translatedText'],
      },
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim() ?? '{}';
  try {
    const parsed = JSON.parse(rawJson) as {
      detectedLanguage?: string;
      translatedText?: string;
    };
    return {
      detectedLanguage: normalizeLanguageCode(
        parsed.detectedLanguage,
        params.sourceLanguage
      ),
      translatedText: String(parsed.translatedText ?? '').trim(),
    };
  } catch {
    return {
      detectedLanguage: params.sourceLanguage,
      translatedText: rawJson.trim(),
    };
  }
}

async function translateAudioSingleCall(params: {
  audioBase64: string;
  mimeType: string;
  sourceLanguage: string;
  targetLanguage: string;
  autoDetect: boolean;
}): Promise<{ empty: boolean; originalText: string; detectedLanguage: string; translatedText: string }> {
  const { ai } = getAiClients();
  const sourceName = LANGUAGE_NAMES[params.sourceLanguage] ?? 'Malayalam';
  const targetName = LANGUAGE_NAMES[params.targetLanguage] ?? 'English';

  const languageInstruction = params.autoDetect
    ? `Likely language: ${sourceName} (${params.sourceLanguage}). Only choose a different code (en, ml, ar, hi, ta, es) if you are completely certain the speaker spoke that other language.`
    : `The speaker is speaking ${sourceName} (${params.sourceLanguage}). Transcribe in ${sourceName} script.`;

  const interaction = await ai.interactions.create({
    model: 'gemini-3.5-flash-lite',
    system_instruction:
      'You are a strict verbatim speech transcriber and accurate face-to-face interpreter. Listen closely to every syllable actually spoken in the audio. NEVER guess, autocomplete, or substitute common phrases (such as tea, coffee, food clichés, or greetings) unless those exact words were literally spoken. If the audio is silent, noise-only, or unintelligible, return empty strings for originalText and translatedText. Otherwise, transcribe the exact spoken words first, then translate those exact words accurately and naturally into the target language without adding commentary.',
    input: [
      {
        type: 'audio',
        mime_type: params.mimeType,
        data: params.audioBase64,
      },
      {
        type: 'text',
        text: `${languageInstruction} Transcribe verbatim into originalText, set detectedLanguage (one of en, ml, ar, hi, ta, es), and translate the exact meaning into ${targetName} (${params.targetLanguage}) as translatedText. Return JSON only.`,
      },
    ],
    generation_config: { thinking_level: 'minimal' },
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          originalText: {
            type: 'string',
            description: 'Exact verbatim transcript in the spoken language script, or empty string if silent',
          },
          detectedLanguage: {
            type: 'string',
            description: 'One of en, ml, ar, hi, ta, es',
          },
          translatedText: {
            type: 'string',
            description: 'Accurate translation of originalText into the target language, or empty string if silent',
          },
        },
        required: ['originalText', 'detectedLanguage', 'translatedText'],
      },
    },
    store: false,
  });

  const rawJson = interaction.output_text?.trim() ?? '{}';
  const parsed = JSON.parse(rawJson) as {
    originalText?: string;
    detectedLanguage?: string;
    translatedText?: string;
  };
  const originalText = sanitizeText(parsed.originalText ?? '').slice(0, MAX_TEXT_LENGTH);
  const translatedText = sanitizeText(parsed.translatedText ?? '').slice(0, MAX_TEXT_LENGTH);
  const detectedLanguage = normalizeLanguageCode(parsed.detectedLanguage, params.sourceLanguage);

  return {
    empty: !originalText,
    originalText,
    detectedLanguage,
    translatedText,
  };
}

// Bounded in-memory TTS cache to avoid redundant API calls / free-tier 429 limits when switching languages
const TTS_CACHE_MAX = 60;
const ttsCache = new Map<string, { audioBase64: string; mimeType: string; voice: string }>();

function getCachedTts(key: string) {
  const hit = ttsCache.get(key);
  if (!hit) return null;
  // Refresh LRU position
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, value: { audioBase64: string; mimeType: string; voice: string }) {
  if (ttsCache.size >= TTS_CACHE_MAX) {
    const oldest = ttsCache.keys().next().value;
    if (oldest) ttsCache.delete(oldest);
  }
  ttsCache.set(key, value);
}

async function startServer() {
  const app = express();
  const isProd = process.env.NODE_ENV === 'production';

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers (preserving iframe preview compatibility — no X-Frame-Options)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'microphone=(self), camera=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    if (isProd) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  });

  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.use(express.json({ limit: '16mb' }));

  const audioLimiter = createRateLimiter(24, 60_000);
  const textLimiter = createRateLimiter(60, 60_000);

  app.get('/api/health', (_req, res) => {
    const hasKey = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'
    );
    res.json({ ok: true, liveVoiceReady: hasKey });
  });

  // Fast single-call real audio verbatim transcription + translation route
  app.post('/api/translate-audio', audioLimiter, async (req, res) => {
    const start = Date.now();
    try {
      const {
        audioBase64,
        mimeType,
        sourceLanguage: rawSource,
        targetLanguage: rawTarget,
        autoDetect = true,
      } = req.body ?? {};

      const cleanAudio = typeof audioBase64 === 'string' ? audioBase64.replace(/\s+/g, '') : '';
      if (cleanAudio.length < 80) {
        res.status(400).json({ error: 'Audio recording is empty. Please speak clearly and try again.' });
        return;
      }
      if (cleanAudio.length > MAX_AUDIO_BASE64_LENGTH || !BASE64_PATTERN.test(cleanAudio)) {
        res.status(400).json({ error: 'Invalid or oversized audio payload.' });
        return;
      }

      const sourceLanguage = normalizeLanguageCode(rawSource, 'ml');
      const targetLanguage = normalizeLanguageCode(rawTarget, 'en');
      const sourceName = LANGUAGE_NAMES[sourceLanguage];
      const safeMime = cleanMimeType(mimeType);

      // Fast path: 1 multimodal call (~1s, verbatim anti-hallucination prompt)
      try {
        const result = await translateAudioSingleCall({
          audioBase64: cleanAudio,
          mimeType: safeMime,
          sourceLanguage,
          targetLanguage,
          autoDetect: Boolean(autoDetect),
        });

        res.json({
          empty: result.empty,
          originalText: result.originalText,
          detectedLanguage: result.detectedLanguage,
          translatedText: result.translatedText,
          latencyMs: Date.now() - start,
        });
        return;
      } catch {
        // Fallback: 2-step gemini-3.5-transcribe + translateTextWithGemini
      }

      const { audioAi } = getAiClients();
      const transcribePrompt = autoDetect
        ? `Transcribe verbatim ONLY the words actually spoken in this audio. Never substitute common greetings or tea/food clichés. Likely language: ${sourceName}. Return empty string if silent.`
        : `The speaker is speaking ${sourceName}. Transcribe verbatim ONLY the words actually spoken in ${sourceName} script. Never substitute common phrases. Return empty string if silent.`;

      const sttInteraction = await audioAi.interactions.create({
        model: 'gemini-3.5-transcribe',
        input: [
          {
            type: 'audio',
            mime_type: safeMime,
            data: cleanAudio,
          },
          {
            type: 'text',
            text: transcribePrompt,
          },
        ],
        store: false,
      });

      const originalText = sanitizeText(sttInteraction.output_text ?? '');
      if (!originalText) {
        res.json({
          empty: true,
          originalText: '',
          detectedLanguage: sourceLanguage,
          translatedText: '',
          latencyMs: Date.now() - start,
        });
        return;
      }

      const translated = await translateTextWithGemini({
        text: originalText.slice(0, MAX_TEXT_LENGTH),
        sourceLanguage,
        targetLanguage,
        autoDetect: Boolean(autoDetect),
      });

      res.json({
        empty: false,
        originalText,
        detectedLanguage: translated.detectedLanguage,
        translatedText: translated.translatedText,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Real text translation route (used for typed messages, quick suggestions, or language switches)
  app.post('/api/translate', textLimiter, async (req, res) => {
    const start = Date.now();
    try {
      const {
        text,
        sourceLanguage: rawSource,
        targetLanguage: rawTarget,
        autoDetect = true,
      } = req.body ?? {};

      const cleaned = sanitizeText(text);
      if (!cleaned) {
        res.status(400).json({ error: 'Text is empty.' });
        return;
      }
      if (cleaned.length > MAX_TEXT_LENGTH) {
        res.status(400).json({ error: `Text must be under ${MAX_TEXT_LENGTH} characters.` });
        return;
      }

      const sourceLanguage = normalizeLanguageCode(rawSource, 'ml');
      const targetLanguage = normalizeLanguageCode(rawTarget, 'en');

      if (sourceLanguage === targetLanguage && !autoDetect) {
        res.json({
          detectedLanguage: sourceLanguage,
          translatedText: cleaned,
          latencyMs: Date.now() - start,
        });
        return;
      }

      const result = await translateTextWithGemini({
        text: cleaned,
        sourceLanguage,
        targetLanguage,
        autoDetect: Boolean(autoDetect),
      });

      res.json({
        detectedLanguage: result.detectedLanguage,
        translatedText: result.translatedText,
        latencyMs: Date.now() - start,
      });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // Real spoken audio output (failover between gemini-3.8-flash-tts & gemini-3.8-flash-lite-tts)
  const LANGUAGE_LOCALES: Record<string, string> = {
    en: 'en-US',
    ml: 'ml-IN',
    ar: 'ar-SA',
    hi: 'hi-IN',
    ta: 'ta-IN',
    es: 'es-ES',
  };

  const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'] as const;
  const ttsModelCooldownUntil = new Map<string, number>();

  function parseRetryCooldownMs(errMsg: string): number {
    const match = errMsg.match(/retry in\s+(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?/i);
    if (match) {
      const h = Number(match[1] || 0);
      const m = Number(match[2] || 0);
      const s = Number(match[3] || 0);
      const totalMs = (h * 3600 + m * 60 + s) * 1000;
      if (totalMs > 0) return Math.min(totalMs, 60 * 60_000); // cap at 1h per check
    }
    return 10 * 60_000; // default 10 min cooldown on 429
  }

  app.post('/api/tts', textLimiter, async (req, res) => {
    try {
      const { text, language: rawLang, speaker = 'A' } = req.body ?? {};
      const cleaned = sanitizeText(text);
      if (!cleaned) {
        res.status(400).json({ error: 'Text is empty.' });
        return;
      }
      if (cleaned.length > MAX_TEXT_LENGTH) {
        res.status(400).json({ error: `Text must be under ${MAX_TEXT_LENGTH} characters.` });
        return;
      }

      const langCode = normalizeLanguageCode(rawLang, 'en');
      const locale = LANGUAGE_LOCALES[langCode] ?? 'en-US';
      const voice = speaker === 'B' ? 'Kore' : 'Charon';

      const cacheKey = `${langCode}:${voice}:${cleaned}`;
      const cached = getCachedTts(cacheKey);
      if (cached) {
        res.json(cached);
        return;
      }

      const { audioAi } = getAiClients();
      const now = Date.now();
      let lastErr: unknown = null;

      for (const model of TTS_MODELS) {
        const blockedUntil = ttsModelCooldownUntil.get(model) ?? 0;
        if (now < blockedUntil) {
          continue;
        }
        try {
          const ttsInteraction = await audioAi.interactions.create(
            {
              model,
              input: [{ type: 'text', text: cleaned }],
              response_format: { type: 'audio' },
              generation_config: {
                speech_config: [{ language: locale, voice }],
              },
              store: false,
            },
            { maxRetries: 0, timeout: 10_000 }
          );

          const audio = ttsInteraction.output_audio;
          if (!audio?.data) {
            lastErr = new Error('No audio returned by TTS model.');
            continue;
          }

          const payload = {
            audioBase64: audio.data,
            mimeType: audio.mime_type || 'audio/wav',
            voice,
          };
          setCachedTts(cacheKey, payload);
          res.json(payload);
          return;
        } catch (err) {
          lastErr = err;
          const msg = err instanceof Error ? err.message : String(err);
          if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED') || msg.includes('Rate limit')) {
            ttsModelCooldownUntil.set(model, Date.now() + parseRetryCooldownMs(msg));
          }
        }
      }

      if (lastErr) {
        const info = extractGeminiError(lastErr);
        res.status(info.status).json({ error: info.message });
        return;
      }

      res.setHeader('Retry-After', '60');
      res.status(429).json({
        error: 'TTS quota limit reached on all models. Using device voice fallback.',
      });
    } catch (err) {
      const info = extractGeminiError(err);
      res.status(info.status).json({ error: info.message });
    }
  });

  // ---------------------------------------------------------------------------
  // Built-in ElevenLabs Own-Voice Cloning Proxy (server-side secret ONLY)
  // Configure ELEVENLABS_API_KEY in AI Studio Settings > Secrets.
  // ---------------------------------------------------------------------------
  const ELEVENLABS_BASE = 'https://api.elevenlabs.io';
  const VOICE_ID_PATTERN = /^[A-Za-z0-9_-]{4,80}$/;

  function getElevenLabsKey(): string | null {
    const key = process.env.ELEVENLABS_API_KEY?.trim();
    if (!key || key === 'MY_ELEVENLABS_API_KEY') return null;
    return key;
  }

  function mimeToExt(mime: string): string {
    if (mime === 'audio/mp4' || mime === 'audio/aac') return 'm4a';
    if (mime === 'audio/mpeg' || mime === 'audio/mp3') return 'mp3';
    if (mime === 'audio/wav') return 'wav';
    if (mime === 'audio/ogg') return 'ogg';
    return 'webm';
  }

  const cloneLimiter = createRateLimiter(12, 60_000);
  const cloneTtsCache = new Map<string, Buffer>();

  app.get('/api/voice/status', (_req, res) => {
    res.json({
      ok: true,
      cloneProvider: 'elevenlabs',
      cloneConfigured: Boolean(getElevenLabsKey()),
    });
  });

  app.post('/api/voice/clone', cloneLimiter, async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        error:
          'Own-voice cloning is ready, but ELEVENLABS_API_KEY is not set yet. Add it in AI Studio Settings > Secrets.',
      });
      return;
    }

    try {
      const { speaker, consentAccepted, audioBase64, mimeType } = req.body ?? {};
      if (consentAccepted !== true) {
        res.status(400).json({ error: 'Explicit voice consent is required.' });
        return;
      }

      const safeSpeaker = speaker === 'B' ? 'B' : 'A';
      const cleanAudio = typeof audioBase64 === 'string' ? audioBase64.replace(/\s+/g, '') : '';
      if (cleanAudio.length < 80) {
        res.status(400).json({ error: 'Voice sample is empty.' });
        return;
      }
      if (cleanAudio.length > MAX_AUDIO_BASE64_LENGTH || !BASE64_PATTERN.test(cleanAudio)) {
        res.status(400).json({ error: 'Invalid or oversized voice sample.' });
        return;
      }

      const safeMime = cleanMimeType(mimeType);
      const audioBytes = Buffer.from(cleanAudio, 'base64');
      const form = new FormData();
      form.append('name', `Duovoice Speaker ${safeSpeaker} (${Date.now().toString(36)})`);
      form.append('description', 'User-consented voice profile for real-time translation');
      form.append(
        'files',
        new Blob([audioBytes], { type: safeMime }),
        `speaker_${safeSpeaker}.${mimeToExt(safeMime)}`
      );

      const upstream = await fetch(`${ELEVENLABS_BASE}/v1/voices/add`, {
        method: 'POST',
        headers: { 'xi-api-key': apiKey },
        body: form,
      });

      if (!upstream.ok) {
        if (upstream.status === 401 || upstream.status === 403) {
          res.status(502).json({ error: 'Voice cloning key was rejected. Check ELEVENLABS_API_KEY in Secrets.' });
          return;
        }
        if (upstream.status === 429) {
          res.status(429).json({ error: 'Voice cloning rate limit reached. Please wait a moment.' });
          return;
        }
        res.status(502).json({ error: `Voice enrollment failed (${upstream.status}). Ensure your sample is clear speech.` });
        return;
      }

      const data = (await upstream.json()) as { voice_id?: string };
      if (!data.voice_id || !VOICE_ID_PATTERN.test(data.voice_id)) {
        res.status(502).json({ error: 'Invalid voice ID returned by cloning provider.' });
        return;
      }

      res.json({ voiceId: data.voice_id, provider: 'elevenlabs' });
    } catch {
      res.status(500).json({ error: 'Could not enroll voice sample right now.' });
    }
  });

  app.post('/api/tts/clone', textLimiter, async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({
        error: 'ELEVENLABS_API_KEY is not set in AI Studio Settings > Secrets.',
      });
      return;
    }

    try {
      const { text, targetLanguage: rawLang, voiceId } = req.body ?? {};
      const cleaned = sanitizeText(text);
      if (!cleaned) {
        res.status(400).json({ error: 'Text is empty.' });
        return;
      }
      if (cleaned.length > MAX_TEXT_LENGTH) {
        res.status(400).json({ error: `Text must be under ${MAX_TEXT_LENGTH} characters.` });
        return;
      }
      if (typeof voiceId !== 'string' || !VOICE_ID_PATTERN.test(voiceId)) {
        res.status(400).json({ error: 'Invalid voiceId format.' });
        return;
      }

      const langCode = normalizeLanguageCode(rawLang, 'en');
      const cacheKey = `${voiceId}:${langCode}:${cleaned}`;
      const hit = cloneTtsCache.get(cacheKey);
      if (hit) {
        cloneTtsCache.delete(cacheKey);
        cloneTtsCache.set(cacheKey, hit);
        res.setHeader('Content-Type', 'audio/mpeg');
        res.send(hit);
        return;
      }

      const upstream = await fetch(
        `${ELEVENLABS_BASE}/v1/text-to-speech/${encodeURIComponent(voiceId)}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({
            text: cleaned,
            model_id: 'eleven_multilingual_v2',
            voice_settings: {
              stability: 0.45,
              similarity_boost: 0.85,
              style: 0.15,
              use_speaker_boost: true,
            },
          }),
        }
      );

      if (!upstream.ok) {
        if (upstream.status === 401 || upstream.status === 403) {
          res.status(502).json({ error: 'Voice cloning key was rejected.' });
          return;
        }
        if (upstream.status === 429) {
          res.status(429).json({ error: 'Voice cloning quota limit reached.' });
          return;
        }
        res.status(502).json({ error: `Own-voice synthesis failed (${upstream.status}).` });
        return;
      }

      const audioBuffer = Buffer.from(await upstream.arrayBuffer());
      if (cloneTtsCache.size >= 50) {
        const oldest = cloneTtsCache.keys().next().value;
        if (oldest) cloneTtsCache.delete(oldest);
      }
      cloneTtsCache.set(cacheKey, audioBuffer);

      res.setHeader('Content-Type', 'audio/mpeg');
      res.send(audioBuffer);
    } catch {
      res.status(500).json({ error: 'Own-voice synthesis failed. Please try again.' });
    }
  });

  app.delete('/api/voice/:voiceId', cloneLimiter, async (req, res) => {
    const apiKey = getElevenLabsKey();
    if (!apiKey) {
      res.status(503).json({ error: 'ELEVENLABS_API_KEY is not configured.' });
      return;
    }

    const voiceId = String(req.params.voiceId ?? '');
    if (!VOICE_ID_PATTERN.test(voiceId)) {
      res.status(400).json({ error: 'Invalid voiceId format.' });
      return;
    }

    try {
      const upstream = await fetch(`${ELEVENLABS_BASE}/v1/voices/${encodeURIComponent(voiceId)}`, {
        method: 'DELETE',
        headers: { 'xi-api-key': apiKey },
      });
      if (!upstream.ok && upstream.status !== 404) {
        res.status(502).json({ error: `Could not delete remote voice (${upstream.status}).` });
        return;
      }
      for (const k of cloneTtsCache.keys()) {
        if (k.startsWith(`${voiceId}:`)) cloneTtsCache.delete(k);
      }
      res.json({ deleted: true });
    } catch {
      res.status(500).json({ error: 'Failed to delete remote voice profile.' });
    }
  });

  // Catch malformed JSON bodies without exposing stack traces
  app.use((err: Error & { status?: number }, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err && err.status === 400) {
      res.status(400).json({ error: 'Invalid JSON request payload.' });
      return;
    }
    next(err);
  });

  if (!isProd) {
    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output missing. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Duovoice server running at http://0.0.0.0:${PORT}`);
  });
}

void startServer();
