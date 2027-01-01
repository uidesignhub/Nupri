import { useState } from 'react';
import { Check } from 'lucide-react';
import { SUPPORTED_LANGUAGES } from '../../data/languages';
import type { LanguageCode } from '../../types/conversation';

interface LanguagePickerModalProps {
  title: string;
  selected: LanguageCode;
  onSelect: (code: LanguageCode) => void;
  onClose: () => void;
}

const REGION_META: Record<LanguageCode, { badge: string; region: string; highlight: 'india' | 'gulf' | 'europe' | 'americas' }> = {
  en: { badge: 'EN', region: 'Global · UK / US', highlight: 'americas' },
  ml: { badge: 'ML', region: 'Kerala · India', highlight: 'india' },
  ar: { badge: 'AR', region: 'Middle East', highlight: 'gulf' },
  hi: { badge: 'HI', region: 'India', highlight: 'india' },
  ta: { badge: 'TA', region: 'Tamil Nadu · India', highlight: 'india' },
  es: { badge: 'ES', region: 'Spain · Americas', highlight: 'europe' },
};

function WorldRegionMap({ active }: { active: 'india' | 'gulf' | 'europe' | 'americas' }) {
  const baseFill = '#3A4A44';
  const activeFill = '#10E89A';
  return (
    <svg
      viewBox="0 0 360 156"
      className="w-full max-w-[330px] h-auto mx-auto select-none"
      aria-hidden="true"
    >
      {/* Americas */}
      <path
        d="M28 32c14-12 40-16 62-10 12 3 16 14 10 24-5 9-16 14-24 22-4 4-4 11-12 12-10 1-16-12-26-18-9-5-17-19-10-30Z"
        fill={active === 'americas' ? activeFill : baseFill}
        fillOpacity={active === 'americas' ? 0.92 : 0.72}
        className="transition-colors duration-300"
      />
      <path
        d="M78 86c10-2 22 4 28 14 7 12 4 28-6 40-6 7-12 11-18 6-6-5-7-17-10-28-3-10-4-30 6-32Z"
        fill={active === 'americas' ? activeFill : baseFill}
        fillOpacity={active === 'americas' ? 0.55 : 0.65}
        className="transition-colors duration-300"
      />

      {/* Europe & Spain */}
      <path
        d="M158 26c14-6 36-8 48 0 6 4 6 12-2 16-8 4-14 6-22 10-8 4-20 4-26-2-6-6-6-19 2-24Z"
        fill={active === 'europe' ? activeFill : baseFill}
        fillOpacity={active === 'europe' ? 0.92 : 0.72}
        className="transition-colors duration-300"
      />

      {/* Africa */}
      <path
        d="M162 60c16-4 34 2 44 14 7 8 10 22 4 36-5 12-14 26-24 28-10 2-14-12-18-22-4-10-12-22-12-34 0-10 0-20 6-22Z"
        fill={baseFill}
        fillOpacity="0.65"
      />

      {/* Middle East / Gulf (Arabic) */}
      <path
        d="M204 56c10-6 22-4 28 4 6 7 6 18-2 24-7 5-18 2-24-4-6-6-8-18-2-24Z"
        fill={active === 'gulf' ? activeFill : baseFill}
        fillOpacity={active === 'gulf' ? 0.96 : 0.72}
        className="transition-colors duration-300"
      />

      {/* Asia Mainland */}
      <path
        d="M214 22c28-8 76-4 102 10 14 8 14 24 0 36-10 8-22 10-34 12-10 2-18 6-28 2-14-6-26-14-34-26-8-12-20-29-6-34Z"
        fill={baseFill}
        fillOpacity="0.7"
      />

      {/* India Subcontinent (Malayalam / Hindi / Tamil) */}
      <path
        d="M244 62c8-2 16 2 20 10 4 8 2 20-5 30-5 7-10 10-13 5-3-5-6-16-8-26-2-9-1-17 6-19Z"
        fill={active === 'india' ? activeFill : baseFill}
        fillOpacity={active === 'india' ? 1 : 0.72}
        className="transition-colors duration-300"
      />

      {/* Southeast Asia & Australia */}
      <path
        d="M286 78c10-2 18 4 20 12 2 7-4 14-12 12-8-2-14-10-12-16 1-4 1-7 4-8Z"
        fill={baseFill}
        fillOpacity="0.62"
      />
      <path
        d="M294 108c16-4 32 4 36 16 3 10-6 20-20 20-12 0-22-8-24-18-1-8 0-16 8-18Z"
        fill={baseFill}
        fillOpacity="0.68"
      />
    </svg>
  );
}

export function LanguagePickerModal({
  title,
  selected,
  onSelect,
  onClose,
}: LanguagePickerModalProps) {
  const [pending, setPending] = useState<LanguageCode>(selected);
  const activeRegion = REGION_META[pending].highlight;

  const handleConfirm = () => {
    onSelect(pending);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[65] bg-[#0E1110] text-[#F2F7F5] flex flex-col pt-safe pb-safe"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Top Bar */}
      <div className="shrink-0 flex items-center justify-between px-5 pt-5 pb-3">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] px-3 rounded-xl text-sm font-medium text-[#8A9691] hover:text-white cursor-pointer"
        >
          Cancel
        </button>
      </div>

      {/* Subtle World Map Region Visualizer */}
      <div className="shrink-0 px-6 pt-2 pb-4">
        <WorldRegionMap active={activeRegion} />
      </div>

      {/* Centered Vertical Language List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 py-2 flex flex-col justify-center">
        <div className="w-full max-w-sm mx-auto space-y-1.5">
          {SUPPORTED_LANGUAGES.map((lang) => {
            const isSelected = lang.code === pending;
            const meta = REGION_META[lang.code];
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => setPending(lang.code)}
                aria-pressed={isSelected}
                className={`w-full min-h-[54px] px-4 rounded-2xl flex items-center justify-between gap-3 transition-all cursor-pointer ${
                  isSelected
                    ? 'bg-[#1A221F] border border-[#10E89A]/45 text-white scale-[1.02]'
                    : 'bg-transparent border border-transparent text-[#8A9691] hover:text-[#D1DBD7] hover:bg-white/[0.04]'
                }`}
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span
                    className={`w-9 h-9 rounded-full text-xs font-bold inline-flex items-center justify-center shrink-0 transition-colors ${
                      isSelected
                        ? 'bg-[#10E89A] text-[#07140F]'
                        : 'bg-white/[0.07] text-[#9BA8A3]'
                    }`}
                  >
                    {meta.badge}
                  </span>
                  <div className="text-left min-w-0">
                    <div
                      className={`leading-tight truncate ${
                        isSelected ? 'text-lg font-bold text-white' : 'text-base font-medium'
                      }`}
                    >
                      {lang.name}
                    </div>
                    <div className="text-xs text-[#7D8A85] truncate">
                      {lang.nativeName} · {meta.region}
                    </div>
                  </div>
                </div>

                {isSelected && <Check className="w-5 h-5 text-[#10E89A] shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>

      {/* Bottom Full-Width Mint-Emerald Select Button */}
      <div className="shrink-0 px-5 pt-3 pb-5">
        <button
          type="button"
          onClick={handleConfirm}
          className="w-full max-w-sm mx-auto block min-h-[52px] rounded-full bg-[#10E89A] hover:bg-[#0CD38B] text-[#07140F] text-sm font-bold tracking-tight active:scale-[0.985] transition-all cursor-pointer"
        >
          Select {SUPPORTED_LANGUAGES.find((l) => l.code === pending)?.name}
        </button>
      </div>
    </div>
  );
}
