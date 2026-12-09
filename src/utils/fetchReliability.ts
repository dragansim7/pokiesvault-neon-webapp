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

export const PROBE_SCHEDULE_MS = [
  5 * 60 * 1000, // 5m
  15 * 60 * 1000, // 15m
  60 * 60 * 1000, // 1h
  6 * 60 * 60 * 1000, // 6h
  24 * 60 * 60 * 1000, // daily
] as const;

/**
 * Computes the next scheduled re-probe timestamp using the ladder:
 * 5m -> 15m -> 1h -> 6h -> daily (24h).
 */
export function computeNextProbeAt(flaggedCount: number, nowMs = Date.now()): number {
  const idx = Math.max(0, Math.min(PROBE_SCHEDULE_MS.length - 1, Math.floor(flaggedCount) - 1));
  return nowMs + PROBE_SCHEDULE_MS[idx];
}

/**
 * Normalizes a persisted ManualCheckFlag (including legacy records missing
 * flaggedCount / lastProbeAt / nextProbeAt) into the full schema.
 */
export function normalizeManualCheckFlag(
  raw: Partial<ManualCheckFlag> | undefined,
  nowMs = Date.now()
): ManualCheckFlag {
  const flaggedAt =
    typeof raw?.flaggedAt === 'number' && Number.isFinite(raw.flaggedAt) && raw.flaggedAt > 0
      ? raw.flaggedAt
      : nowMs;
  const flaggedCount =
    typeof raw?.flaggedCount === 'number' && Number.isFinite(raw.flaggedCount) && raw.flaggedCount >= 1
      ? Math.floor(raw.flaggedCount)
      : 1;
  const lastProbeAt =
    typeof raw?.lastProbeAt === 'number' && Number.isFinite(raw.lastProbeAt)
      ? raw.lastProbeAt
      : null;
  const baseTs = lastProbeAt ?? flaggedAt;
  const nextProbeAt =
    typeof raw?.nextProbeAt === 'number' && Number.isFinite(raw.nextProbeAt) && raw.nextProbeAt > 0
      ? raw.nextProbeAt
      : computeNextProbeAt(flaggedCount, baseTs);
  return {
    reason: typeof raw?.reason === 'string' && raw.reason.trim() ? raw.reason : 'Requires manual verification',
    flaggedAt,
    flaggedCount,
    lastProbeAt,
    nextProbeAt,
  };
}

/**
 * Normalizes an entire manualCheckDomains map from storage.
 */
export function normalizeManualCheckMap(
  raw: Record<string, Partial<ManualCheckFlag>> | undefined,
  nowMs = Date.now()
): Record<string, ManualCheckFlag> {
  const out: Record<string, ManualCheckFlag> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    const key = normalizeDomain(k);
    if (!key) continue;
    out[key] = normalizeManualCheckFlag(v, nowMs);
  }
  return out;
}

/**
 * Records a new or repeated challenge/bench event on a host, advancing
 * flaggedCount and scheduling the next automatic re-probe.
 */
export function recordManualCheckFlag(
  existing: Partial<ManualCheckFlag> | undefined,
  reason: string,
  nowMs = Date.now()
): ManualCheckFlag {
  const prev = existing ? normalizeManualCheckFlag(existing, nowMs) : null;
  const flaggedCount = prev ? prev.flaggedCount + 1 : 1;
  return {
    reason: reason.trim() || prev?.reason || 'Requires manual verification',
    flaggedAt: prev ? prev.flaggedAt : nowMs,
    flaggedCount,
    lastProbeAt: prev ? nowMs : null,
    nextProbeAt: computeNextProbeAt(flaggedCount, nowMs),
  };
}

export interface PartitionManualCheckOptions {
  bypassSkip?: boolean;
  dueOnly?: boolean;
  nowMs?: number;
}

/**
 * Partitions requested batch domains into automated fetch targets vs. domains
 * flagged as requiring manual sign-in (CAPTCHA / Cloudflare / WAF).
 *
 * When `dueOnly: true`, flagged hosts whose `nextProbeAt <= nowMs` re-enter
 * `toFetch` (and are also listed in `dueProbes`) for automatic re-probing.
 */
export function partitionManualCheckDomains(
  domains: string[],
  manualCheckDomains: Record<string, ManualCheckFlag>,
  bypassOrOptions: boolean | PartitionManualCheckOptions = false
): { toFetch: string[]; skippedManual: string[]; dueProbes: string[] } {
  const opts: PartitionManualCheckOptions =
    typeof bypassOrOptions === 'boolean'
      ? { bypassSkip: bypassOrOptions, dueOnly: false }
      : bypassOrOptions;

  const bypassSkip = Boolean(opts.bypassSkip);
  const dueOnly = Boolean(opts.dueOnly);
  const nowMs = opts.nowMs ?? Date.now();

  if (bypassSkip) {
    return { toFetch: [...domains], skippedManual: [], dueProbes: [] };
  }

  const toFetch: string[] = [];
  const skippedManual: string[] = [];
  const dueProbes: string[] = [];

  for (const raw of domains) {
    const d = normalizeDomain(raw);
    if (!d) continue;
    const flag = manualCheckDomains[d];
    if (flag) {
      const normalized = normalizeManualCheckFlag(flag, nowMs);
      if (dueOnly && normalized.nextProbeAt <= nowMs) {
        toFetch.push(d);
        dueProbes.push(d);
      } else {
        skippedManual.push(d);
      }
    } else {
      toFetch.push(d);
    }
  }

  return { toFetch, skippedManual, dueProbes };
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
