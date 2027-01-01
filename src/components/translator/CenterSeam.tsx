import {
  ArrowUpDown,
  Languages,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';

interface CenterSeamProps {
  rotateTopPanel: boolean;
  autoDetect: boolean;
  globalMuted: boolean;
  hasMessages: boolean;
  onSwap: () => void;
  onToggleRotate: () => void;
  onToggleAutoDetect: () => void;
  onToggleGlobalMute: () => void;
  onClearChat: () => void;
  onOpenSheet: () => void;
}

export function CenterSeam({
  rotateTopPanel,
  autoDetect,
  globalMuted,
  hasMessages,
  onSwap,
  onToggleRotate,
  onToggleAutoDetect,
  onToggleGlobalMute,
  onClearChat,
  onOpenSheet,
}: CenterSeamProps) {
  return (
    <div className="shrink-0 z-10 flex items-center justify-between gap-2 px-3 py-1 bg-[#E4EAE7] dark:bg-[#0A0D0C] border-y border-black/[0.08] dark:border-white/[0.08]">
      {/* Left group: Orientation & Swap */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onSwap}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-xs font-medium text-[#1A2420] dark:text-[#D5E0DC] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Swap Speaker A and Speaker B languages"
          aria-label="Swap languages"
        >
          <ArrowUpDown className="w-4 h-4" />
          <span className="hidden sm:inline">Swap</span>
        </button>

        <button
          type="button"
          onClick={onToggleRotate}
          className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-2.5 rounded-xl text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            rotateTopPanel
              ? 'bg-[#10E89A] text-[#07140F]'
              : 'text-[#4C5954] dark:text-[#9BA8A3] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
          }`}
          title="Rotate top panel 180° for face-to-face mode"
          aria-pressed={rotateTopPanel}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>180°</span>
        </button>
      </div>

      {/* Center: Auto-detect */}
      <button
        type="button"
        onClick={onToggleAutoDetect}
        className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
          autoDetect
            ? 'bg-[#10E89A]/15 text-[#0B6F4B] dark:text-[#10E89A]'
            : 'text-[#5A6762] dark:text-[#8A9691] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
        }`}
        aria-pressed={autoDetect}
        title="Automatically detect spoken language where supported"
      >
        <Languages className="w-3.5 h-3.5" />
        <span>Auto {autoDetect ? 'on' : 'off'}</span>
      </button>

      {/* Right group: Mute, Clear, Settings */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={onToggleGlobalMute}
          className={`min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
            globalMuted
              ? 'bg-amber-500/20 text-amber-600 dark:text-amber-400'
              : 'text-[#3A4641] dark:text-[#B9C5C0] hover:bg-black/[0.06] dark:hover:bg-white/[0.08]'
          }`}
          aria-pressed={globalMuted}
          aria-label={globalMuted ? 'Unmute speech output' : 'Mute speech output'}
          title={globalMuted ? 'Unmute speech output' : 'Mute speech output'}
        >
          {globalMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>

        <button
          type="button"
          onClick={onClearChat}
          disabled={!hasMessages}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#3A4641] dark:text-[#B9C5C0] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] disabled:opacity-30 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          aria-label="Clear conversation"
          title="Clear conversation"
        >
          <Trash2 className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={onOpenSheet}
          className="lg:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl text-[#1A2420] dark:text-[#D5E0DC] hover:bg-black/[0.06] dark:hover:bg-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          aria-label="Open controls"
          title="Settings & Security"
        >
          <SlidersHorizontal className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
