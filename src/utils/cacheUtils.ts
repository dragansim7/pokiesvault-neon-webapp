import { AccountResult } from '../types';
import { normalizeDomain } from './vaultLogic';

export const BONUS_FRESH_TTL_MS = 30 * 60 * 1000; // 30 minutes
export const STATUS_FEED_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const EGRESS_IP_TTL_MS = 5 * 60 * 1000; // 5 minutes

interface CacheEntry<T> {
  value: T;
  fetchedAt: number;
  expiresAt: number;
}

export interface CacheReadResult<T> {
  value: T;
  fetchedAt: number;
  fresh: boolean;
}

/**
 * Bounded in-memory TTL cache with stale fallback and in-flight request coalescing.
 */
export class TtlCache<T> {
  private readonly store = new Map<string, CacheEntry<T>>();
  private readonly inflight = new Map<string, Promise<T>>();
  private readonly defaultTtlMs: number;
  private readonly maxEntries: number;

  constructor(options: { defaultTtlMs: number; maxEntries?: number }) {
    this.defaultTtlMs = Math.max(1, options.defaultTtlMs);
    this.maxEntries = Math.max(1, options.maxEntries ?? 500);
  }

  get size(): number {
    return this.store.size;
  }

  get(key: string, nowMs = Date.now()): CacheReadResult<T> | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    if (nowMs >= entry.expiresAt) return undefined;
    return {
      value: entry.value,
      fetchedAt: entry.fetchedAt,
      fresh: true,
    };
  }

  getStale(key: string, nowMs = Date.now()): CacheReadResult<T> | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;
    return {
      value: entry.value,
      fetchedAt: entry.fetchedAt,
      fresh: nowMs < entry.expiresAt,
    };
  }

  set(key: string, value: T, nowMs = Date.now(), ttlMs = this.defaultTtlMs): number {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
      }
    }
    this.store.set(key, {
      value,
      fetchedAt: nowMs,
      expiresAt: nowMs + Math.max(1, ttlMs),
    });
    return nowMs;
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  /**
   * Deduplicates concurrent requests for the same key so only one upstream call runs.
   */
  coalesce(key: string, loader: () => Promise<T>): Promise<T> {
    const existing = this.inflight.get(key);
    if (existing) return existing;
    const promise = loader().finally(() => {
      if (this.inflight.get(key) === promise) {
        this.inflight.delete(key);
      }
    });
    this.inflight.set(key, promise);
    return promise;
  }
}

/**
 * Partitions requested domains into stale/unloaded domains to fetch vs. fresh domains to skip.
 */
export function partitionStaleBonusDomains(
  domains: string[],
  bonusMeta: Record<string, number>,
  bonusCache: Record<string, unknown[]>,
  nowMs = Date.now(),
  ttlMs = BONUS_FRESH_TTL_MS
): { toFetch: string[]; skipped: string[] } {
  const toFetch: string[] = [];
  const skipped: string[] = [];

  for (const domain of domains) {
    const fetchedAt = bonusMeta[domain];
    const hasEntry = bonusCache[domain] !== undefined;
    if (hasEntry && typeof fetchedAt === 'number' && fetchedAt > 0 && nowMs - fetchedAt < ttlMs) {
      skipped.push(domain);
    } else {
      toFetch.push(domain);
    }
  }

  return { toFetch, skipped };
}

/**
 * Merges incoming account fetch results into previously cached rows by normalized domain,
 * updating checked domains while preserving untouched accounts.
 */
export function mergeAccountResults(
  previousRows: AccountResult[],
  incomingRows: AccountResult[]
): AccountResult[] {
  const byDomain = new Map<string, AccountResult>();

  for (const row of previousRows) {
    const key = normalizeDomain(row.domain);
    if (key) {
      byDomain.set(key, row);
    }
  }

  for (const row of incomingRows) {
    const key = normalizeDomain(row.domain);
    if (key) {
      byDomain.set(key, row);
    }
  }

  return Array.from(byDomain.values()).sort((a, b) => a.domain.localeCompare(b.domain));
}

/**
 * Formats a compact human-readable relative age label (e.g. "just now", "12m ago", "2h ago").
 */
export function formatRelativeAge(timestampMs?: number, nowMs = Date.now()): string {
  if (typeof timestampMs !== 'number' || !Number.isFinite(timestampMs) || timestampMs <= 0) {
    return '';
  }
  const diffMs = Math.max(0, nowMs - timestampMs);
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
