interface WaveformBarsProps {
  active: boolean;
  tone?: 'a' | 'b' | 'light' | 'dark';
  size?: 'sm' | 'md';
}

export function WaveformBars({
  active,
  tone = 'a',
  size = 'sm',
}: WaveformBarsProps) {
  const heightClass = size === 'sm' ? 'h-3.5' : 'h-4.5';
  const barColor =
    tone === 'light'
      ? 'bg-white'
      : tone === 'dark'
        ? 'bg-[#07140F]'
        : tone === 'b'
          ? 'bg-[#D97706] dark:bg-[#F5A524]'
          : 'bg-[#0B9B67] dark:bg-[#10E89A]';

  return (
    <span
      className={`inline-flex items-center gap-[3px] ${heightClass}`}
      aria-hidden="true"
    >
      <span
        className={`w-[2.5px] h-full rounded-full ${barColor} ${
          active ? 'animate-wave-1' : 'scale-y-[0.3] opacity-45'
        }`}
      />
      <span
        className={`w-[2.5px] h-full rounded-full ${barColor} ${
          active ? 'animate-wave-2' : 'scale-y-[0.45] opacity-45'
        }`}
      />
      <span
        className={`w-[2.5px] h-full rounded-full ${barColor} ${
          active ? 'animate-wave-3' : 'scale-y-[0.3] opacity-45'
        }`}
      />
      <span
        className={`w-[2.5px] h-full rounded-full ${barColor} ${
          active ? 'animate-wave-4' : 'scale-y-[0.4] opacity-45'
        }`}
      />
    </span>
  );
}

/* Signature 28-bar symmetrical mint-emerald acoustic equalizer matching the voice hero view */
const HERO_BAR_HEIGHTS = [
  16, 26, 40, 22, 50, 32, 62, 46, 76, 54, 92, 66, 82, 58,
  96, 62, 86, 48, 72, 42, 60, 34, 48, 28, 42, 24, 30, 18,
];

interface HeroEqualizerProps {
  mode: 'idle' | 'listening' | 'translating' | 'speaking';
  tone?: 'a' | 'b';
}

export function HeroEqualizer({ mode, tone = 'a' }: HeroEqualizerProps) {
  const isAnimated = mode === 'listening' || mode === 'speaking' || mode === 'translating';
  const activeColor =
    tone === 'b'
      ? 'bg-[#D97706] dark:bg-[#F5A524]'
      : 'bg-[#0B9B67] dark:bg-[#10E89A]';

  return (
    <div
      className="flex items-center justify-center gap-[4px] sm:gap-[5px] h-24 sm:h-28 w-full max-w-md mx-auto select-none"
      aria-hidden="true"
    >
      {HERO_BAR_HEIGHTS.map((pct, i) => {
        const delayMs = (i % 7) * 95;
        const durationMs = mode === 'listening' ? 620 : mode === 'speaking' ? 760 : 1200;
        const barHeight = mode === 'idle' ? Math.max(12, Math.round(pct * 0.56)) : pct;
        const isPeak = pct >= 70;

        return (
          <span
            key={i}
            className={`w-[3px] sm:w-[3.5px] rounded-full transition-opacity duration-300 ${activeColor} ${
              mode === 'idle' ? (isPeak ? 'opacity-70' : 'opacity-35') : 'opacity-95'
            }`}
            style={{
              height: `${barHeight}%`,
              transformOrigin: 'center',
              animation: isAnimated
                ? `dv-wave-bar ${durationMs}ms cubic-bezier(0.4, 0, 0.2, 1) ${delayMs}ms infinite`
                : undefined,
            }}
          />
        );
      })}
    </div>
  );
}
