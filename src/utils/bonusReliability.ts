import { BonusLoadErrorCode, BonusLoadFailure, DomainCheck, SiteStatus } from '../types';
import { BONUS_FRESH_TTL_MS, partitionStaleBonusDomains } from './cacheUtils';
import { resolveIntelStatus } from './domainState';

export const BONUS_WORKER_COUNT = 2;
export const BONUS_WORKER_COOLDOWN_MIN_MS = 500;
export const BONUS_WORKER_COOLDOWN_JITTER_MS = 300;
export const BONUS_CIRCUIT_BREAKER_THRESHOLD = 6;
export const PUBLIC_BONUS_CACHE_MAX_ENTRIES = 2500;

/**
 * Extracts a numeric merchantId from HTML across common JS and JSON patterns
 * (e.g. MERCHANTID = '123', "merchantId":"123", merchant_id: 123).
 */
export function extractMerchantId(html: string): string {
  const match = html.match(/['"]?MERCHANT_?ID['"]?\s*[:=]\s*['"]?(\d+)['"]?/i);
  return match?.[1] ?? '';
}

/**
 * Returns true if the failure code indicates upstream throttling, IP cooldown,
 * or WAF/Cloudflare blocking rather than an isolated dead or unsupported domain.
 */
export function isThrottleLikeBonusError(code?: BonusLoadErrorCode): boolean {
  return code === 'rate_limited' || code === 'empty_response' || code === 'cloudflare';
}

/**
 * Partitions domains for Bonus Finder loading:
 * - Skips domains already freshly loaded within ttlMs (unless force=true)
 * - Optionally skips domains already confirmed DEAD in Domain Intel / status feed (unless force=true)
 */
export function partitionBonusLoadDomains(params: {
  domains: string[];
  bonusMeta: Record<string, number>;
  bonusCache: Record<string, unknown[]>;
  intelChecks: Record<string, DomainCheck>;
  siteStatuses: Record<string, SiteStatus>;
  force?: boolean;
  skipKnownDead?: boolean;
  nowMs?: number;
  ttlMs?: number;
}): { toFetch: string[]; skippedFresh: string[]; skippedDead: string[] } {
  const {
    domains,
    bonusMeta,
    bonusCache,
    intelChecks,
    siteStatuses,
    force = false,
    skipKnownDead = true,
    nowMs = Date.now(),
    ttlMs = BONUS_FRESH_TTL_MS,
  } = params;

  if (force) {
    return { toFetch: [...domains], skippedFresh: [], skippedDead: [] };
  }

  const { toFetch: staleCandidates, skipped: skippedFresh } = partitionStaleBonusDomains(
    domains,
    bonusMeta,
    bonusCache,
    nowMs,
    ttlMs
  );

  if (!skipKnownDead) {
    return { toFetch: staleCandidates, skippedFresh, skippedDead: [] };
  }

  const toFetch: string[] = [];
  const skippedDead: string[] = [];

  for (const domain of staleCandidates) {
    const status = resolveIntelStatus(domain, intelChecks, siteStatuses);
    if (status === SiteStatus.DEAD) {
      skippedDead.push(domain);
    } else {
      toFetch.push(domain);
    }
  }

  return { toFetch, skippedFresh, skippedDead };
}

/**
 * Summarizes failure counts by user-actionable category for Bonus Finder.
 */
export function summarizeBonusFailures(
  failures: Record<string, BonusLoadFailure>,
  allowedDomains?: Set<string>
): {
  total: number;
  throttled: number;
  dead: number;
  unsupported: number;
  other: number;
} {
  let total = 0;
  let throttled = 0;
  let dead = 0;
  let unsupported = 0;
  let other = 0;

  for (const [domain, info] of Object.entries(failures)) {
    if (allowedDomains && !allowedDomains.has(domain)) continue;
    total += 1;
    if (isThrottleLikeBonusError(info.code)) {
      throttled += 1;
    } else if (info.code === 'dns_unreachable' || info.code === 'timeout') {
      dead += 1;
    } else if (info.code === 'unsupported') {
      unsupported += 1;
    } else {
      other += 1;
    }
  }

  return { total, throttled, dead, unsupported, other };
}

export function formatBonusFailureShort(code: BonusLoadErrorCode): string {
  switch (code) {
    case 'empty_response':
      return 'Empty response (possible IP cooldown)';
    case 'rate_limited':
      return 'Rate limited (HTTP 429)';
    case 'cloudflare':
      return 'Blocked by Cloudflare / WAF';
    case 'dns_unreachable':
      return 'Domain unreachable / DNS failed';
    case 'timeout':
      return 'Timed out';
    case 'unsupported':
      return 'No public bonus feed found';
    default:
      return 'Load failed';
  }
}
