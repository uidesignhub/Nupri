export interface PinLockConfig {
  saltHex: string;
  hashHex: string;
  autoLockOnHide: boolean;
  clearOnLock: boolean;
}

const PIN_STORAGE_KEY = 'duovoice.security.pin.v1';

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex: string): Uint8Array {
  const clean = hex.replace(/[^0-9a-f]/gi, '');
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function hashPin(pin: string, saltHex?: string): Promise<{ saltHex: string; hashHex: string }> {
  const salt = saltHex ? hexToBytes(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const encodedPin = new TextEncoder().encode(pin);
  const combined = new Uint8Array(salt.length + encodedPin.length);
  combined.set(salt, 0);
  combined.set(encodedPin, salt.length);
  const digest = await crypto.subtle.digest('SHA-256', combined);
  return {
    saltHex: bytesToHex(salt),
    hashHex: bytesToHex(new Uint8Array(digest)),
  };
}

export async function verifyPin(pin: string, config: PinLockConfig): Promise<boolean> {
  if (!/^\d{4,6}$/.test(pin)) return false;
  const computed = await hashPin(pin, config.saltHex);
  if (computed.hashHex.length !== config.hashHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computed.hashHex.length; i += 1) {
    diff |= computed.hashHex.charCodeAt(i) ^ config.hashHex.charCodeAt(i);
  }
  return diff === 0;
}

export function loadPinConfig(): PinLockConfig | null {
  try {
    const raw = localStorage.getItem(PIN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PinLockConfig>;
    if (
      typeof parsed.saltHex === 'string' &&
      typeof parsed.hashHex === 'string' &&
      parsed.saltHex.length >= 16 &&
      parsed.hashHex.length === 64
    ) {
      return {
        saltHex: parsed.saltHex,
        hashHex: parsed.hashHex,
        autoLockOnHide: Boolean(parsed.autoLockOnHide),
        clearOnLock: Boolean(parsed.clearOnLock),
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function savePinConfig(config: PinLockConfig): void {
  try {
    localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota / private mode failures
  }
}

export function clearPinConfig(): void {
  try {
    localStorage.removeItem(PIN_STORAGE_KEY);
  } catch {
    // Ignore storage failures
  }
}

/**
 * Only allow HTTPS proxy URLs (or localhost HTTP for local dev proxies).
 * Blocks javascript:, data:, file:, and insecure remote http:// URLs.
 */
export function isSafeProxyUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
