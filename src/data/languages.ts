import type { LanguageCode, LanguageOption } from '../types/conversation';

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: 'en',
    name: 'English',
    nativeName: 'English',
    locale: 'en-US',
    dir: 'ltr',
    autoDetectSupported: true,
  },
  {
    code: 'ml',
    name: 'Malayalam',
    nativeName: 'മലയാളം',
    locale: 'ml-IN',
    dir: 'ltr',
    autoDetectSupported: true,
  },
  {
    code: 'ar',
    name: 'Arabic',
    nativeName: 'العربية',
    locale: 'ar-SA',
    dir: 'rtl',
    autoDetectSupported: true,
  },
  {
    code: 'hi',
    name: 'Hindi',
    nativeName: 'हिन्दी',
    locale: 'hi-IN',
    dir: 'ltr',
    autoDetectSupported: true,
  },
  {
    code: 'ta',
    name: 'Tamil',
    nativeName: 'தமிழ்',
    locale: 'ta-IN',
    dir: 'ltr',
    autoDetectSupported: true,
  },
  {
    code: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    locale: 'es-ES',
    dir: 'ltr',
    autoDetectSupported: true,
  },
];

export const LANGUAGE_MAP: Record<LanguageCode, LanguageOption> =
  SUPPORTED_LANGUAGES.reduce(
    (acc, item) => {
      acc[item.code] = item;
      return acc;
    },
    {} as Record<LanguageCode, LanguageOption>
  );

export function getLanguage(code: LanguageCode): LanguageOption {
  return LANGUAGE_MAP[code] ?? SUPPORTED_LANGUAGES[0];
}

export interface PhraseEntry {
  id: string;
  text: Record<LanguageCode, string>;
}

/**
 * Natural face-to-face conversational phrases used in Mock/Demo mode so every
 * language pair translates cleanly in both directions without requiring API keys.
 */
export const DEMO_PHRASEBOOK: PhraseEntry[] = [
  {
    id: 'greeting',
    text: {
      en: 'Hello, nice to meet you. How can I help you today?',
      ml: 'നമസ്കാരം, കണ്ടതിൽ സന്തോഷം. ഇന്ന് ഞാൻ എങ്ങനെ സഹായിക്കണം?',
      ar: 'مرحباً، سعيد بلقائك. كيف يمكنني مساعدتك اليوم؟',
      hi: 'नमस्ते, आपसे मिलकर खुशी हुई। आज मैं आपकी क्या मदद कर सकता हूँ?',
      ta: 'வணக்கம், உங்களை சந்தித்ததில் மகிழ்ச்சி. இன்று நான் எப்படி உதவலாம்?',
      es: 'Hola, mucho gusto. ¿Cómo puedo ayudarte hoy?',
    },
  },
  {
    id: 'directions',
    text: {
      en: 'Excuse me, where is the nearest pharmacy or clinic?',
      ml: 'ക്ഷമിക്കണം, ഏറ്റവും അടുത്തുള്ള ഫാർമസിയോ ക്ലിനിക്കോ എവിടെയാണ്?',
      ar: 'عذراً، أين تقع أقرب صيدلية أو عيادة؟',
      hi: 'माफ़ कीजिए, सबसे नज़दीकी फ़ार्मेसी या क्लिनिक कहाँ है?',
      ta: 'மன்னிக்கவும், அருகிலுள்ள மருந்தகம் அல்லது கிளினிக் எங்கே உள்ளது?',
      es: 'Disculpe, ¿dónde está la farmacia o clínica más cercana?',
    },
  },
  {
    id: 'directions_reply',
    text: {
      en: 'Walk straight for two minutes, then turn right at the traffic light.',
      ml: 'രണ്ട് മിനിറ്റ് നേരെ നടക്കുക, എന്നിട്ട് സിഗ്നലിന്റെ അടുത്ത് വലത്തോട്ട് തിരിയുക.',
      ar: 'امشِ للأمام دقيقتين ثم انعطف يميناً عند إشارة المرور.',
      hi: 'दो मिनट सीधे चलें, फिर ट्रैफ़िक लाइट पर दाईं ओर मुड़ें।',
      ta: 'இரண்டு நிமிடங்கள் நேராக நடந்து, சிக்னலில் வலதுபுறம் திரும்பவும்.',
      es: 'Camina derecho dos minutos y luego gira a la derecha en el semáforo.',
    },
  },
  {
    id: 'price',
    text: {
      en: 'How much does this cost, and can I pay by card?',
      ml: 'ഇതിന് എത്ര വിലയാണ്, കാർഡ് ഉപയോഗിച്ച് പണമടയ്ക്കാമോ?',
      ar: 'كم سعر هذا، وهل يمكنني الدفع بالبطاقة؟',
      hi: 'इसकी कीमत कितनी है, और क्या मैं कार्ड से भुगतान कर सकता हूँ?',
      ta: 'இதன் விலை என்ன, கார்டு மூலம் பணம் செலுத்த முடியுமா?',
      es: '¿Cuánto cuesta esto y puedo pagar con tarjeta?',
    },
  },
  {
    id: 'allergy',
    text: {
      en: 'I have a peanut allergy. Does this dish contain any nuts?',
      ml: 'എനിക്ക് നിലക്കടല അലർജിയുണ്ട്. ഈ ഭക്ഷണത്തിൽ നട്സ് അടങ്ങിയിട്ടുണ്ടോ?',
      ar: 'لدي حساسية من الفول السوداني. هل يحتوي هذا الطبق على مكسرات؟',
      hi: 'मुझे मूंगफली से एलर्जी है। क्या इस डिश में कोई नट्स हैं?',
      ta: 'எனக்கு வேர்க்கடலை அலர்ஜி உள்ளது. இந்த உணவில் கொட்டைகள் உள்ளதா?',
      es: 'Tengo alergia al maní. ¿Este plato contiene frutos secos?',
    },
  },
  {
    id: 'wait',
    text: {
      en: 'One moment please, I am checking the schedule for you.',
      ml: 'ഒരു നിമിഷം ദയവായി, ഞാൻ നിങ്ങളുടെ സമയം പരിശോധിക്കുകയാണ്.',
      ar: 'لحظة واحدة من فضلك، أتحقق من الجدول لك الآن.',
      hi: 'कृपया एक क्षण रुकें, मैं आपके लिए समय देख रहा हूँ।',
      ta: 'ஒரு நிமிடம் தயவுசெய்து, நான் உங்களுக்காக நேரத்தைப் பார்க்கிறேன்.',
      es: 'Un momento por favor, estoy revisando el horario para usted.',
    },
  },
  {
    id: 'thanks',
    text: {
      en: 'Thank you so much for your patience and clear explanation.',
      ml: 'നിങ്ങളുടെ ക്ഷമയ്ക്കും വ്യക്തമായ വിശദീകരണത്തിനും വളരെ നന്ദി.',
      ar: 'شكراً جزيلاً على صبرك وشرحك الواضح.',
      hi: 'आपके धैर्य और स्पष्ट जानकारी के लिए बहुत-बहुत धन्यवाद।',
      ta: 'உங்கள் பொறுமைக்கும் தெளிவான விளக்கத்திற்கும் மிக்க நன்றி.',
      es: 'Muchas gracias por su paciencia y clara explicación.',
    },
  },
];

export function detectLanguageFromScript(text: string, fallback: LanguageCode): LanguageCode {
  if (/[\u0D00-\u0D7F]/.test(text)) return 'ml';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta';
  if (/[áéíóúñü¿¡]/i.test(text) || /\b(hola|gracias|por favor|donde|cuanto|disculpe|momento)\b/i.test(text)) {
    return 'es';
  }
  return fallback;
}
