import { DEMO_PHRASEBOOK, getLanguage } from '../data/languages';
import type { LanguageCode } from '../types/conversation';
import { isSafeProxyUrl } from '../utils/security';

export interface TranslationRequest {
  text: string;
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  signal?: AbortSignal;
}

export interface TranslationResult {
  translatedText: string;
  latencyMs: number;
}

export interface TranslationProvider {
  readonly id: string;
  translate(request: TranslationRequest): Promise<TranslationResult>;
}

const COMMON_TERMS: Record<string, Partial<Record<LanguageCode, string>>> = {
  hello: { ml: 'നമസ്കാരം', ar: 'مرحباً', hi: 'नमस्ते', ta: 'வணக்கம்', es: 'Hola', en: 'Hello' },
  hi: { ml: 'ഹായ്', ar: 'أهلاً', hi: 'हाय', ta: 'ஹாய்', es: 'Hola', en: 'Hi' },
  thanks: { ml: 'നന്ദി', ar: 'شكراً', hi: 'धन्यवाद', ta: 'நன்றி', es: 'Gracias', en: 'Thank you' },
  'thank you': { ml: 'നന്ദി', ar: 'شكراً لك', hi: 'धन्यवाद', ta: 'நன்றி', es: 'Gracias', en: 'Thank you' },
  yes: { ml: 'അതെ', ar: 'نعم', hi: 'हाँ', ta: 'ஆம்', es: 'Sí', en: 'Yes' },
  no: { ml: 'ഇല്ല', ar: 'لا', hi: 'नहीं', ta: 'இல்லை', es: 'No', en: 'No' },
  water: { ml: 'വെള്ളം', ar: 'ماء', hi: 'पानी', ta: 'தண்ணீர்', es: 'Agua', en: 'Water' },
  help: { ml: 'സഹായം', ar: 'مساعدة', hi: 'मदद', ta: 'உதவி', es: 'Ayuda', en: 'Help' },
};

/**
 * Instant zero-key translation provider backed by the bidirectional multilingual phrasebook.
 */
export class MockTranslationProvider implements TranslationProvider {
  readonly id = 'mock-translate';

  async translate(request: TranslationRequest): Promise<TranslationResult> {
    const start = performance.now();
    const cleaned = request.text.trim();
    if (!cleaned) {
      return { translatedText: '', latencyMs: 0 };
    }

    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(resolve, 260);
      request.signal?.addEventListener(
        'abort',
        () => {
          window.clearTimeout(timer);
          reject(new DOMException('Translation aborted', 'AbortError'));
        },
        { once: true }
      );
    });

    if (request.sourceLanguage === request.targetLanguage) {
      return {
        translatedText: cleaned,
        latencyMs: Math.round(performance.now() - start),
      };
    }

    const lowered = cleaned.toLowerCase();

    // 1. Exact phrasebook match across any language pair
    const exactMatch = DEMO_PHRASEBOOK.find((entry) =>
      Object.values(entry.text).some((val) => val.toLowerCase() === lowered)
    );
    if (exactMatch) {
      return {
        translatedText: exactMatch.text[request.targetLanguage],
        latencyMs: Math.round(performance.now() - start),
      };
    }

    // 2. Common short-word dictionary match
    const termMatch = COMMON_TERMS[lowered]?.[request.targetLanguage];
    if (termMatch) {
      return {
        translatedText: termMatch,
        latencyMs: Math.round(performance.now() - start),
      };
    }

    // 3. Free-form fallback labeled clearly as demo preview
    const targetName = getLanguage(request.targetLanguage).name;
    return {
      translatedText: `[${targetName} demo] ${cleaned}`,
      latencyMs: Math.round(performance.now() - start),
    };
  }
}

/**
 * Live proxy translation client. Sends requests to your server-side endpoint
 * (never directly to a paid provider with keys inside client code).
 */
export class LiveProxyTranslationProvider implements TranslationProvider {
  readonly id = 'live-proxy-translate';
  private proxyBaseUrl: string;

  constructor(proxyBaseUrl = '') {
    this.proxyBaseUrl = proxyBaseUrl;
  }

  async translate(request: TranslationRequest): Promise<TranslationResult> {
    if (!this.proxyBaseUrl) {
      throw new Error('Live proxy URL is not configured.');
    }
    if (!isSafeProxyUrl(this.proxyBaseUrl)) {
      throw new Error('Proxy URL must use HTTPS (or localhost for local testing).');
    }
    const start = performance.now();
    const res = await fetch(`${this.proxyBaseUrl.replace(/\/$/, '')}/api/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: request.signal,
      body: JSON.stringify({
        text: request.text,
        sourceLanguage: request.sourceLanguage,
        targetLanguage: request.targetLanguage,
      }),
    });

    if (!res.ok) {
      throw new Error(`Translation proxy failed (${res.status})`);
    }
    const data = (await res.json()) as { translatedText: string };
    return {
      translatedText: data.translatedText,
      latencyMs: Math.round(performance.now() - start),
    };
  }
}
