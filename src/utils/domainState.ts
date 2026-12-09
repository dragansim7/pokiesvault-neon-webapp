import {
  AccountResult,
  DomainCheck,
  DomainLoginHint,
  ManualCheckFlag,
  PublicBonus,
  SiteStatus,
  VaultState,
} from '../types';
import { normalizeDomain } from './vaultLogic';

export type IntelStatusFilter = SiteStatus.LIVE | SiteStatus.SLOW | SiteStatus.REDIRECT | SiteStatus.DEAD | null;

/**
 * Resolves the effective status of a domain for Domain Intel counters and filtering.
 */
export function resolveIntelStatus(
  domain: string,
  intelChecks: Record<string, DomainCheck>,
  siteStatuses: Record<string, SiteStatus>
): SiteStatus {
  return intelChecks[domain]?.status ?? siteStatuses[domain] ?? SiteStatus.UNKNOWN;
}

/**
 * Computes top-row counter totals for Domain Intel.
 */
export function computeIntelCounts(
  domains: string[],
  intelChecks: Record<string, DomainCheck>,
  siteStatuses: Record<string, SiteStatus>
): { total: number; up: number; slow: number; redirect: number; down: number } {
  let up = 0;
  let slow = 0;
  let redirect = 0;
  let down = 0;
  for (const d of domains) {
    const status = resolveIntelStatus(d, intelChecks, siteStatuses);
    if (status === SiteStatus.LIVE) up += 1;
    else if (status === SiteStatus.SLOW) slow += 1;
    else if (status === SiteStatus.REDIRECT) redirect += 1;
    else if (status === SiteStatus.DEAD) down += 1;
  }
  return { total: domains.length, up, slow, redirect, down };
}

/**
 * Filters domains by optional status block selection and search query.
 */
export function filterIntelDomains(params: {
  domains: string[];
  query: string;
  statusFilter: IntelStatusFilter;
  intelChecks: Record<string, DomainCheck>;
  siteStatuses: Record<string, SiteStatus>;
}): string[] {
  const { domains, query, statusFilter, intelChecks, siteStatuses } = params;
  const q = query.trim().toLowerCase();

  return domains.filter((domain) => {
    if (statusFilter !== null) {
      const status = resolveIntelStatus(domain, intelChecks, siteStatuses);
      if (status !== statusFilter) return false;
    }
    if (q && !domain.toLowerCase().includes(q)) return false;
    return true;
  });
}

/**
 * Purges a set of domains (normalized) cleanly from every client state slice so no stale entries remain.
 */
export function purgeDomainsFromVault(params: {
  domainsToRemove: string[];
  vaultState: VaultState;
  currentFetchRows: AccountResult[];
  intelChecks: Record<string, DomainCheck>;
  siteStatuses: Record<string, SiteStatus>;
  bonusCache: Record<string, PublicBonus[]>;
  bonusMeta: Record<string, number>;
  loginHints?: Record<string, DomainLoginHint>;
  manualCheckDomains?: Record<string, ManualCheckFlag>;
}): {
  vaultState: VaultState;
  currentFetchRows: AccountResult[];
  intelChecks: Record<string, DomainCheck>;
  siteStatuses: Record<string, SiteStatus>;
  bonusCache: Record<string, PublicBonus[]>;
  bonusMeta: Record<string, number>;
  loginHints: Record<string, DomainLoginHint>;
  manualCheckDomains: Record<string, ManualCheckFlag>;
} {
  const dropSet = new Set(
    params.domainsToRemove.map(normalizeDomain).filter(Boolean)
  );
  const keepDomain = (d: string) => !dropSet.has(normalizeDomain(d));

  const omitKeys = <T>(record: Record<string, T>): Record<string, T> => {
    const next: Record<string, T> = {};
    for (const [k, v] of Object.entries(record)) {
      if (keepDomain(k)) {
        next[k] = v;
      }
    }
    return next;
  };

  const nextLastFetch = params.vaultState.lastFetch
    ? {
        ...params.vaultState.lastFetch,
        rows: params.vaultState.lastFetch.rows.filter((r) => keepDomain(r.domain)),
      }
    : null;

  return {
    vaultState: {
      ...params.vaultState,
      custom: params.vaultState.custom.filter((s) => keepDomain(s.domain)),
      mine: params.vaultState.mine.filter(keepDomain),
      visited: params.vaultState.visited.filter(keepDomain),
      lastFetch: nextLastFetch,
    },
    currentFetchRows: params.currentFetchRows.filter((r) => keepDomain(r.domain)),
    intelChecks: omitKeys(params.intelChecks),
    siteStatuses: omitKeys(params.siteStatuses),
    bonusCache: omitKeys(params.bonusCache),
    bonusMeta: omitKeys(params.bonusMeta),
    loginHints: omitKeys(params.loginHints ?? {}),
    manualCheckDomains: omitKeys(params.manualCheckDomains ?? {}),
  };
}
