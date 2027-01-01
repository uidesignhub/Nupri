import { useState } from 'react';
import { Check, Download, Share, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'compact' | 'full';
}

export function PWAInstallButton({ variant = 'compact' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'compact') return null;
    return (
      <div className="rounded-2xl p-3.5 bg-[#10E89A]/10 border border-[#10E89A]/25 flex items-center gap-2.5 text-xs text-[#0B6F4B] dark:text-[#10E89A]">
        <Check className="w-4 h-4 shrink-0" />
        <span className="font-medium">Installed on this device</span>
      </div>
    );
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      {variant === 'full' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="w-full min-h-[46px] px-4 rounded-2xl inline-flex items-center justify-center gap-2 text-sm font-semibold bg-[#10E89A] hover:bg-[#0CD38B] text-[#07140F] active:scale-[0.98] transition-all cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>{isInstallable ? 'Install App on Phone' : isIOS ? 'Install on iPhone / iPad' : 'Install App Guide'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="min-h-[36px] px-3 rounded-full inline-flex items-center gap-1.5 text-xs font-semibold bg-[#10E89A]/15 text-[#0B6F4B] dark:text-[#10E89A] hover:bg-[#10E89A]/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Install Duovoice on your phone"
          aria-label="Install Duovoice app"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Install</span>
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Install Duovoice on your phone"
        >
          <div className="w-full max-w-sm rounded-3xl bg-[#161B19] text-[#F2F7F5] border border-white/10 p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-2xl bg-[#10E89A]/15 text-[#10E89A] inline-flex items-center justify-center shrink-0">
                  <Smartphone className="w-5 h-5" />
                </span>
                <div>
                  <h3 className="text-base font-semibold">Install Duovoice</h3>
                  <p className="text-xs text-[#8A9691]">Add to your phone home screen</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-w-[36px] min-h-[36px] rounded-xl inline-flex items-center justify-center text-[#8A9691] hover:text-white hover:bg-white/10 cursor-pointer"
                aria-label="Close install instructions"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-[#D1DBD7] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">1</span>
                  <span>Tap the <Share className="inline w-4 h-4 text-[#10E89A] -mt-0.5" /> <strong>Share</strong> icon in Safari.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">2</span>
                  <span>Scroll down and tap <strong>Add to Home Screen</strong>.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">3</span>
                  <span>Tap <strong>Add</strong> — Duovoice opens full screen like a native app.</span>
                </li>
              </ol>
            ) : (
              <ol className="space-y-2.5 text-sm text-[#D1DBD7] leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">1</span>
                  <span>Open this app link directly in <strong>Chrome</strong> on your phone.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">2</span>
                  <span>Tap the <strong>⋮ menu</strong> at top-right of Chrome.</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-white/10 text-xs font-semibold inline-flex items-center justify-center shrink-0 mt-0.5">3</span>
                  <span>Tap <strong>Install app</strong> or <strong>Add to Home screen</strong>.</span>
                </li>
              </ol>
            )}

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="w-full min-h-[44px] rounded-2xl bg-[#10E89A] text-[#07140F] text-sm font-semibold hover:bg-[#0CD38B] cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
