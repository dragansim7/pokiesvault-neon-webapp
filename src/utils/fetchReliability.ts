import { DomainLoginHint, ManualCheckFlag, PhoneFormatHint } from '../types';
import { normalizeDomain } from './vaultLogic';

export const DEFAULT_HOST_PACING_MS = 350;
export const MAX_RETRY_AFTER_MS = 5000;
export const DEFAULT_WORKER_COOLDOWN_MIN_MS = 450;
export const DEFAULT_WORKER_COOLDOWN_JITTER_MS = 250;

/**
 * Classifies a phone string into its normalized format family so the server
 * can try the working format first on subsequent visits.
 */
export function classifyPhoneFormat(mobile: string): PhoneFormatHint {
  const digits = String(mobile ?? '').replace(/[^0-9]/g, '');
  if (digits.startsWith('04') && digits.length === 10) return 'local_04';
  if (digits.startsWith('61') && digits.length >= 11) return 'intl_61';
  return 'raw';
}

/**
 * Reorders phone format candidates so a previously successful format is tried first,
 * keeping all remaining candidates intact as fallbacks.
 */
export function orderPhoneCandidates(
  candidates: string[],
  preferredFormat?: PhoneFormatHint
): string[] {
  if (!preferredFormat || candidates.length <= 1) return [...candidates];
  const preferred: string[] = [];
  const rest: string[] = [];
  for (const c of candidates) {
    if (classifyPhoneFormat(c) === preferredFormat) {
      preferred.push(c);
    } else {
      rest.push(c);
    }
  }
  return [...preferred, ...rest];
}

/**
 * Reorders credential slots so the slot that previously succeeded on this domain
 * is attempted first, preserving all fallback slots behind it.
 */
export function orderCredentialSlots<T extends { slot: number }>(
  creds: T[],
  preferredSlot?: number
): T[] {
  if (typeof preferredSlot !== 'number' || creds.length <= 1) return [...creds];
  const preferred: T[] = [];
  const rest: T[] = [];
  for (const c of creds) {
    if (c.slot === preferredSlot) {
      preferred.push(c);
    } else {
      rest.push(c);
    }
  }
  return [...preferred, ...rest];
}

/**
 * Parses an HTTP Retry-After header (delta-seconds or HTTP-date) into milliseconds,
 * capped safely to prevent indefinite hangs.
 */
export function parseRetryAfterMs(
  headerValue: string | null | undefined,
  nowMs = Date.now(),
  maxCapMs = MAX_RETRY_AFTER_MS
): number | null {
  if (!headerValue) return null;
  const trimmed = headerValue.trim();
  if (!trimmed) return null;

  if (/^\d+(\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs) || secs < 0) return null;
    return Math.min(maxCapMs, Math.max(250, Math.round(secs * 1000)));
  }

  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) return null;
  const deltaMs = parsedDate - nowMs;
  if (deltaMs <= 0) return 250;
  return Math.min(maxCapMs, deltaMs);
}

/**
 * Partitions requested batch domains into automated fetch targets vs. domains
 * flagged as requiring manual sign-in (CAPTCHA / Cloudflare / WAF).
 */
export function partitionManualCheckDomains(
  domains: string[],
  manualCheckDomains: Record<string, ManualCheckFlag>,
  bypassSkip = false
): { toFetch: string[]; skippedManual: string[] } {
  if (bypassSkip) {
    return { toFetch: [...domains], skippedManual: [] };
  }

  const toFetch: string[] = [];
  const skippedManual: string[] = [];

  for (const raw of domains) {
    const d = normalizeDomain(raw);
    if (d && manualCheckDomains[d]) {
      skippedManual.push(d);
    } else if (d) {
      toFetch.push(d);
    }
  }

  return { toFetch, skippedManual };
}

/**
 * Looks up a saved per-domain login hint safely by normalized domain.
 */
export function getDomainLoginHint(
  domain: string,
  hints: Record<string, DomainLoginHint>
): DomainLoginHint | undefined {
  const key = normalizeDomain(domain);
  return key ? hints[key] : undefined;
}
