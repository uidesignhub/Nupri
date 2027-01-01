import { useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Copy,
  Send,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import { DEMO_PHRASEBOOK, getLanguage } from '../../data/languages';
import type { ConversationMessage, LanguageCode } from '../../types/conversation';

interface TextTranslateViewProps {
  sourceLanguage: LanguageCode;
  targetLanguage: LanguageCode;
  messages: ConversationMessage[];
  activePlaybackMessageId: string | null;
  globalMuted: boolean;
  isTranslating: boolean;
  onOpenPicker: (which: 'A' | 'B') => void;
  onSwapLanguages: () => void;
  onSubmitText: (text: string) => void;
  onReplay: (message: ConversationMessage) => void;
  onStopPlayback: () => void;
}

export function TextTranslateView({
  sourceLanguage,
  targetLanguage,
  messages,
  activePlaybackMessageId,
  globalMuted,
  isTranslating,
  onOpenPicker,
  onSwapLanguages,
  onSubmitText,
  onReplay,
  onStopPlayback,
}: TextTranslateViewProps) {
  const [draft, setDraft] = useState('');
  const [copiedSlot, setCopiedSlot] = useState<'src' | 'tgt' | null>(null);

  const srcLang = getLanguage(sourceLanguage);
  const tgtLang = getLanguage(targetLanguage);
  const latest = [...messages].reverse().find((m) => m.originalText.trim().length > 0) ?? null;
  const isPlayingLatest = Boolean(latest && activePlaybackMessageId === latest.id);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSubmitText(trimmed);
    setDraft('');
  };

  const handleCopy = (slot: 'src' | 'tgt', text: string) => {
    if (!text) return;
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedSlot(slot);
      window.setTimeout(() => setCopiedSlot(null), 1500);
    });
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#F4F6F5] dark:bg-[#0E1110] px-4 sm:px-6 pt-3 pb-4 space-y-4">
      {/* Header */}
      <h1 className="text-lg sm:text-xl font-semibold tracking-tight text-[#0E1110] dark:text-[#F2F7F5]">
        Text Translation
      </h1>

      {/* Language Pair Selector */}
      <div className="flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={() => onOpenPicker('A')}
          className="flex-1 max-w-[172px] min-h-[44px] px-3.5 rounded-full bg-white dark:bg-[#191F1D] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 text-sm font-medium text-[#0E1110] dark:text-[#F2F7F5] hover:border-[#10E89A]/50 transition-colors cursor-pointer"
        >
          <span className="truncate">{srcLang.name}</span>
          <ChevronDown className="w-4 h-4 text-[#7D8A85] shrink-0" />
        </button>

        <button
          type="button"
          onClick={onSwapLanguages}
          className="w-10 h-10 rounded-full inline-flex items-center justify-center text-[#5B6863] dark:text-[#9BA8A3] hover:text-[#10E89A] hover:bg-black/[0.05] dark:hover:bg-white/[0.07] transition-colors shrink-0 cursor-pointer"
          aria-label="Swap languages"
        >
          <ArrowLeftRight className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onOpenPicker('B')}
          className="flex-1 max-w-[172px] min-h-[44px] px-3.5 rounded-full bg-white dark:bg-[#191F1D] border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-between gap-2 text-sm font-medium text-[#0E1110] dark:text-[#F2F7F5] hover:border-[#10E89A]/50 transition-colors cursor-pointer"
        >
          <span className="truncate">{tgtLang.name}</span>
          <ChevronDown className="w-4 h-4 text-[#7D8A85] shrink-0" />
        </button>
      </div>

      {/* Stacked Source & Target Cards (matching template right screen) */}
      <div className="space-y-3 max-w-2xl mx-auto">
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl bg-white dark:bg-[#191F1D] border border-black/[0.07] dark:border-white/[0.07] p-4 space-y-3"
        >
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            rows={3}
            dir={srcLang.dir}
            placeholder={
              latest
                ? latest.originalText
                : `Type in ${srcLang.name} (${srcLang.nativeName})…`
            }
            className="w-full resize-none bg-transparent text-base text-[#0E1110] dark:text-[#F2F7F5] placeholder:text-[#7D8A85] focus:outline-none leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#7D8A85]">{srcLang.name}</span>
            <div className="flex items-center gap-1">
              {(draft || latest?.originalText) && (
                <button
                  type="button"
                  onClick={() => handleCopy('src', draft || latest?.originalText || '')}
                  className="min-w-[36px] min-h-[36px] rounded-xl inline-flex items-center justify-center text-[#7D8A85] hover:text-[#0E1110] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  aria-label="Copy source text"
                >
                  {copiedSlot === 'src' ? (
                    <Check className="w-4 h-4 text-[#10E89A]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
              )}
              {draft && (
                <button
                  type="button"
                  onClick={() => setDraft('')}
                  className="min-w-[36px] min-h-[36px] rounded-xl inline-flex items-center justify-center text-[#7D8A85] hover:text-white cursor-pointer"
                  aria-label="Clear text"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={!draft.trim() || isTranslating}
                className="min-h-[38px] px-4 rounded-full inline-flex items-center gap-1.5 bg-[#10E89A] text-[#07140F] text-xs font-bold hover:bg-[#0CD38B] disabled:opacity-40 cursor-pointer transition-opacity"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Translate</span>
              </button>
            </div>
          </div>
        </form>

        {/* Translated Result Card */}
        <div className="rounded-3xl bg-white dark:bg-[#191F1D] border border-black/[0.07] dark:border-white/[0.07] p-4 min-h-[124px] flex flex-col justify-between gap-3">
          <p
            dir={tgtLang.dir}
            className="text-base sm:text-lg font-medium text-[#0E1110] dark:text-[#F2F7F5] leading-relaxed"
          >
            {isTranslating
              ? `Translating to ${tgtLang.name}…`
              : latest?.translatedText || (
                  <span className="text-[#7D8A85] font-normal">
                    Translation in {tgtLang.nativeName} appears here
                  </span>
                )}
          </p>

          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-[#0B9B67] dark:text-[#10E89A] font-medium">
              {tgtLang.name}
            </span>
            {latest?.translatedText && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => handleCopy('tgt', latest.translatedText)}
                  className="min-w-[36px] min-h-[36px] rounded-xl inline-flex items-center justify-center text-[#7D8A85] hover:text-[#0E1110] dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                  aria-label="Copy translation"
                >
                  {copiedSlot === 'tgt' ? (
                    <Check className="w-4 h-4 text-[#10E89A]" />
                  ) : (
                    <Copy className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => (isPlayingLatest ? onStopPlayback() : onReplay(latest))}
                  disabled={latest.muted || globalMuted}
                  className="min-w-[36px] min-h-[36px] rounded-xl inline-flex items-center justify-center text-[#0B9B67] dark:text-[#10E89A] hover:bg-[#10E89A]/15 disabled:opacity-35 cursor-pointer"
                  aria-label={isPlayingLatest ? 'Stop speech' : 'Speak translation'}
                >
                  {isPlayingLatest ? (
                    <Square className="w-4 h-4 fill-current" />
                  ) : (
                    <Volume2 className="w-4 h-4" />
                  )}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Suggestions Quick-Phrase Horizontal Carousel (from DEMO_PHRASEBOOK) */}
      <div className="max-w-2xl mx-auto space-y-2.5 pt-1">
        <h2 className="text-sm font-semibold text-[#0E1110] dark:text-[#F2F7F5]">
          Suggestions
        </h2>
        <div className="flex items-stretch gap-2.5 overflow-x-auto no-scrollbar pb-1">
          {DEMO_PHRASEBOOK.map((phrase) => (
            <button
              key={phrase.id}
              type="button"
              onClick={() => onSubmitText(phrase.text[sourceLanguage])}
              className="shrink-0 w-[235px] text-left rounded-2xl bg-white dark:bg-[#191F1D] border border-black/[0.07] dark:border-white/[0.07] hover:border-[#10E89A]/45 p-3.5 space-y-1.5 transition-colors cursor-pointer"
            >
              <p
                dir={srcLang.dir}
                className="text-xs font-medium text-[#0E1110] dark:text-[#F2F7F5] line-clamp-2 leading-snug"
              >
                {phrase.text[sourceLanguage]}
              </p>
              <p
                dir={tgtLang.dir}
                className="text-xs text-[#0B9B67] dark:text-[#10E89A] line-clamp-2 leading-snug"
              >
                {phrase.text[targetLanguage]}
              </p>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
