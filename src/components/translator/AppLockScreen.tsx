import { useEffect, useState } from 'react';
import { Delete, ShieldCheck } from 'lucide-react';
import { verifyPin, type PinLockConfig } from '../../utils/security';

interface AppLockScreenProps {
  config: PinLockConfig;
  onUnlock: () => void;
}

const KEYPAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'] as const;

export function AppLockScreen({ config, onUnlock }: AppLockScreenProps) {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  const [remainingSec, setRemainingSec] = useState(0);

  useEffect(() => {
    if (lockedUntil <= Date.now()) {
      setRemainingSec(0);
      return;
    }
    const timer = window.setInterval(() => {
      const rem = Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
      setRemainingSec(rem);
      if (rem === 0) {
        setLockedUntil(0);
        setError(null);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [lockedUntil]);

  const handleDigit = async (val: string) => {
    if (remainingSec > 0) return;
    setError(null);
    if (val === 'del') {
      setDigits((prev) => prev.slice(0, -1));
      return;
    }
    if (!val || digits.length >= 4) return;
    const next = digits + val;
    setDigits(next);

    if (next.length === 4) {
      const ok = await verifyPin(next, config);
      if (ok) {
        setAttempts(0);
        setDigits('');
        onUnlock();
      } else {
        const nextAttempts = attempts + 1;
        setAttempts(nextAttempts);
        setDigits('');
        if (nextAttempts >= 5) {
          const until = Date.now() + 30_000;
          setLockedUntil(until);
          setRemainingSec(30);
          setError('Too many wrong attempts. Try again in 30s.');
        } else {
          setError(`Incorrect PIN (${5 - nextAttempts} tries left)`);
        }
      }
    }
  };

  return (
    <div className="fixed inset-0 z-[100] bg-[#0E1110] text-[#F2F7F5] flex flex-col items-center justify-center px-6 pt-safe pb-safe select-none">
      <div className="w-full max-w-xs flex flex-col items-center text-center space-y-6">
        <div className="w-16 h-16 rounded-3xl bg-[#10E89A]/15 border border-[#10E89A]/30 flex items-center justify-center text-[#10E89A]">
          <ShieldCheck className="w-8 h-8" />
        </div>

        <div className="space-y-1">
          <h1 className="text-xl font-semibold tracking-tight">Duovoice Locked</h1>
          <p className="text-sm text-[#8A9691]">
            Enter your 4-digit privacy PIN to continue
          </p>
        </div>

        {/* 4-dot PIN indicator */}
        <div className="flex items-center gap-4 py-2" aria-label={`${digits.length} of 4 digits entered`}>
          {[0, 1, 2, 3].map((i) => {
            const filled = i < digits.length;
            return (
              <span
                key={i}
                className={`w-3.5 h-3.5 rounded-full transition-all duration-150 ${
                  filled
                    ? 'bg-[#10E89A] scale-110'
                    : 'bg-white/15 border border-white/20'
                }`}
              />
            );
          })}
        </div>

        <div className="min-h-[20px] text-xs font-medium text-red-400">
          {remainingSec > 0 ? `Locked for ${remainingSec}s` : error}
        </div>

        {/* Tactile 3x4 keypad */}
        <div className="grid grid-cols-3 gap-3.5 w-full max-w-[264px]">
          {KEYPAD.map((key, idx) => {
            if (key === '') {
              return <div key={`empty-${idx}`} />;
            }
            if (key === 'del') {
              return (
                <button
                  key="del"
                  type="button"
                  onClick={() => void handleDigit('del')}
                  className="h-16 rounded-full flex items-center justify-center text-[#8A9691] hover:text-white hover:bg-white/[0.06] active:scale-95 transition cursor-pointer"
                  aria-label="Delete digit"
                >
                  <Delete className="w-5 h-5" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                disabled={remainingSec > 0}
                onClick={() => void handleDigit(key)}
                className="h-16 rounded-full bg-[#191F1D] border border-white/[0.07] text-xl font-semibold text-[#F2F7F5] hover:bg-[#232B28] active:bg-[#10E89A] active:text-[#07140F] active:scale-95 transition disabled:opacity-40 tabular-nums cursor-pointer"
              >
                {key}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
