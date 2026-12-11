import { AccountResult, AccountResultOk, BonusView, CatalogSite } from '../types';

export enum FetcherFocusSlot {
  ALL = 'ALL',
  CASH = 'CASH',
  COMMISSION = 'COMMISSION',
  SHARE = 'SHARE',
  REFERRAL = 'REFERRAL',
  NEW_MEMBER = 'NEW_MEMBER',
  REBATE = 'REBATE',
  OTHER = 'OTHER',
}

export const FETCHER_FOCUS_ORDER: FetcherFocusSlot[] = [
  FetcherFocusSlot.ALL,
  FetcherFocusSlot.CASH,
  FetcherFocusSlot.COMMISSION,
  FetcherFocusSlot.SHARE,
  FetcherFocusSlot.REFERRAL,
  FetcherFocusSlot.NEW_MEMBER,
  FetcherFocusSlot.REBATE,
  FetcherFocusSlot.OTHER,
];

export const FETCHER_FOCUS_LABELS: Record<FetcherFocusSlot, string> = {
  [FetcherFocusSlot.ALL]: 'All slots',
  [FetcherFocusSlot.CASH]: 'Cash balance',
  [FetcherFocusSlot.COMMISSION]: 'Commission',
  [FetcherFocusSlot.SHARE]: 'Share',
  [FetcherFocusSlot.REFERRAL]: 'Referral',
  [FetcherFocusSlot.NEW_MEMBER]: 'Welcome',
  [FetcherFocusSlot.REBATE]: 'Rebate',
  [FetcherFocusSlot.OTHER]: 'Other bonuses',
};

export enum FetcherSort {
  LIST = 'LIST',
  AZ = 'AZ',
  ZA = 'ZA',
  AMOUNT = 'AMOUNT',
  CASHOUT = 'CASHOUT',
  ROLLOVER = 'ROLLOVER',
  OFFERS = 'OFFERS',
}

export const FETCHER_SORT_LABELS: Record<FetcherSort, string> = {
  [FetcherSort.LIST]: 'List order',
  [FetcherSort.AZ]: 'Domain A–Z',
  [FetcherSort.ZA]: 'Domain Z–A',
  [FetcherSort.AMOUNT]: 'Highest amount',
  [FetcherSort.CASHOUT]: 'Highest max cashout',
  [FetcherSort.ROLLOVER]: 'Lowest turnover',
  [FetcherSort.OFFERS]: 'Most bonuses',
};

export enum FetcherAmountKind {
  ANY = 'ANY',
  FIXED = 'FIXED',
  PERCENT = 'PERCENT',
}

export const FETCHER_AMOUNT_KIND_LABELS: Record<FetcherAmountKind, string> = {
  [FetcherAmountKind.ANY]: 'Any',
  [FetcherAmountKind.FIXED]: 'Fixed amount',
  [FetcherAmountKind.PERCENT]: 'Percent',
};

export interface FetcherAccountFilters {
  focusSlot: FetcherFocusSlot;
  sort: FetcherSort;
  kind: FetcherAmountKind;
}

export const DEFAULT_FETCHER_FILTERS: FetcherAccountFilters = {
  focusSlot: FetcherFocusSlot.ALL,
  sort: FetcherSort.LIST,
  kind: FetcherAmountKind.ANY,
};

export function isFetcherFilterActive(filters: FetcherAccountFilters, query: string): boolean {
  return (
    query.trim() !== '' ||
    filters.focusSlot !== FetcherFocusSlot.ALL ||
    filters.sort !== FetcherSort.LIST ||
    filters.kind !== FetcherAmountKind.ANY
  );
}

/**
 * Unbiased Fisher-Yates sample of up to `limit` unique domains without mutating the source array.
 */
export function sampleRandomDomains(
  domains: readonly string[],
  limit = 50,
  rng: () => number = Math.random
): string[] {
  const capped = Math.max(0, Math.floor(limit));
  if (capped === 0 || domains.length === 0) return [];

  const unique: string[] = [];
  const seen = new Set<string>();
  for (const raw of domains) {
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
  }

  for (let i = unique.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = unique[i];
    unique[i] = unique[j];
    unique[j] = tmp;
  }

  return unique.slice(0, Math.min(capped, unique.length));
}

function isActiveBonus(bonus: BonusView | undefined): bonus is BonusView {
  return Boolean(bonus && bonus.hasClaimAmount !== false && bonus.inWindow !== false);
}

function effectiveBonusTurnover(bonus: BonusView): number | undefined {
  const ratio = bonus.turnoverRatio ?? bonus.rollover;
  if (typeof ratio === 'number' && Number.isFinite(ratio) && ratio > 0) return ratio;
  return undefined;
}

function getOtherBonuses(row: AccountResultOk): BonusView[] {
  return row.availableBonuses.filter((b) => isActiveBonus(b) && !b.slot);
}

function getAllActiveBonuses(row: AccountResultOk): BonusView[] {
  const list: BonusView[] = [];
  const seen = new Set<BonusView>();
  const push = (b?: BonusView) => {
    if (isActiveBonus(b) && !seen.has(b)) {
      seen.add(b);
      list.push(b);
    }
  };
  push(row.commission);
  push(row.share);
  push(row.referral);
  push(row.newMember);
  push(row.rebate);
  for (const b of row.availableBonuses) push(b);
  return list;
}

function getBonusesForSlot(row: AccountResultOk, slot: FetcherFocusSlot): BonusView[] {
  switch (slot) {
    case FetcherFocusSlot.COMMISSION:
      return isActiveBonus(row.commission) ? [row.commission] : [];
    case FetcherFocusSlot.SHARE:
      return isActiveBonus(row.share) ? [row.share] : [];
    case FetcherFocusSlot.REFERRAL:
      return isActiveBonus(row.referral) ? [row.referral] : [];
    case FetcherFocusSlot.NEW_MEMBER:
      return isActiveBonus(row.newMember) ? [row.newMember] : [];
    case FetcherFocusSlot.REBATE:
      return isActiveBonus(row.rebate) ? [row.rebate] : [];
    case FetcherFocusSlot.OTHER:
      return getOtherBonuses(row);
    case FetcherFocusSlot.CASH:
      return [];
    case FetcherFocusSlot.ALL:
    default:
      return getAllActiveBonuses(row);
  }
}

function matchesAmountKind(bonus: BonusView, kind: FetcherAmountKind): boolean {
  if (kind === FetcherAmountKind.ANY) return true;
  if (kind === FetcherAmountKind.PERCENT) return bonus.isPercent === true;
  return bonus.isPercent !== true;
}

function normalizeSearchToken(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/\/+$/, '')
    .replace(/[^a-z0-9.]+/g, ' ')
    .trim();
}

function rowMatchesQuery(row: AccountResultOk, query: string): boolean {
  const norm = normalizeSearchToken(query);
  if (!norm) return true;
  const tokens = norm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;

  const haystackParts = [
    row.domain.toLowerCase(),
    row.cashWalletName.toLowerCase(),
    ...getAllActiveBonuses(row).map((b) => `${b.name} ${b.detail ?? ''}`.toLowerCase()),
  ];
  const haystack = haystackParts.join(' ');
  return tokens.every((t) => haystack.includes(t));
}

export function countFetcherSlotAccounts(
  rows: readonly AccountResultOk[]
): Record<FetcherFocusSlot, number> {
  const counts: Record<FetcherFocusSlot, number> = {
    [FetcherFocusSlot.ALL]: rows.length,
    [FetcherFocusSlot.CASH]: 0,
    [FetcherFocusSlot.COMMISSION]: 0,
    [FetcherFocusSlot.SHARE]: 0,
    [FetcherFocusSlot.REFERRAL]: 0,
    [FetcherFocusSlot.NEW_MEMBER]: 0,
    [FetcherFocusSlot.REBATE]: 0,
    [FetcherFocusSlot.OTHER]: 0,
  };

  for (const row of rows) {
    if (row.cash > 0) counts[FetcherFocusSlot.CASH] += 1;
    if (isActiveBonus(row.commission)) counts[FetcherFocusSlot.COMMISSION] += 1;
    if (isActiveBonus(row.share)) counts[FetcherFocusSlot.SHARE] += 1;
    if (isActiveBonus(row.referral)) counts[FetcherFocusSlot.REFERRAL] += 1;
    if (isActiveBonus(row.newMember)) counts[FetcherFocusSlot.NEW_MEMBER] += 1;
    if (isActiveBonus(row.rebate)) counts[FetcherFocusSlot.REBATE] += 1;
    if (getOtherBonuses(row).length > 0) counts[FetcherFocusSlot.OTHER] += 1;
  }

  return counts;
}

function getScopedBonuses(row: AccountResultOk, filters: FetcherAccountFilters): BonusView[] {
  return getBonusesForSlot(row, filters.focusSlot).filter((b) =>
    matchesAmountKind(b, filters.kind)
  );
}

function computeRowMetric(row: AccountResultOk, filters: FetcherAccountFilters): number | null {
  const bonuses = getScopedBonuses(row, filters);
  const cashCounts =
    (filters.focusSlot === FetcherFocusSlot.CASH || filters.focusSlot === FetcherFocusSlot.ALL) &&
    filters.kind !== FetcherAmountKind.PERCENT &&
    row.cash > 0;

  switch (filters.sort) {
    case FetcherSort.AMOUNT: {
      let best: number | null = cashCounts ? row.cash : null;
      for (const b of bonuses) {
        if (typeof b.amount === 'number' && Number.isFinite(b.amount) && b.amount > 0) {
          best = best === null ? b.amount : Math.max(best, b.amount);
        }
      }
      return best;
    }
    case FetcherSort.CASHOUT: {
      let best: number | null =
        cashCounts &&
        typeof row.cashMaxWithdrawal === 'number' &&
        Number.isFinite(row.cashMaxWithdrawal) &&
        row.cashMaxWithdrawal > 0
          ? row.cashMaxWithdrawal
          : null;
      for (const b of bonuses) {
        if (
          typeof b.maxWithdrawal === 'number' &&
          Number.isFinite(b.maxWithdrawal) &&
          b.maxWithdrawal > 0
        ) {
          best = best === null ? b.maxWithdrawal : Math.max(best, b.maxWithdrawal);
        }
      }
      return best;
    }
    case FetcherSort.ROLLOVER: {
      let lowest: number | null = null;
      for (const b of bonuses) {
        const t = effectiveBonusTurnover(b);
        if (t !== undefined) {
          lowest = lowest === null ? t : Math.min(lowest, t);
        }
      }
      return lowest;
    }
    case FetcherSort.OFFERS: {
      const count = bonuses.length + (cashCounts ? 1 : 0);
      return count > 0 ? count : null;
    }
    default:
      return null;
  }
}

export function filterAndSortFetcherAccounts({
  rows,
  query,
  filters,
}: {
  rows: readonly AccountResultOk[];
  query: string;
  filters: FetcherAccountFilters;
}): AccountResultOk[] {
  const filtered = rows.filter((row) => {
    if (!rowMatchesQuery(row, query)) return false;

    if (filters.focusSlot === FetcherFocusSlot.CASH) {
      if (filters.kind === FetcherAmountKind.PERCENT) return false;
      return row.cash > 0;
    }

    if (filters.focusSlot !== FetcherFocusSlot.ALL) {
      const slotBonuses = getScopedBonuses(row, filters);
      return slotBonuses.length > 0;
    }

    // focusSlot === ALL
    if (filters.kind === FetcherAmountKind.ANY) return true;
    if (filters.kind === FetcherAmountKind.FIXED) {
      return row.cash > 0 || getScopedBonuses(row, filters).length > 0;
    }
    // PERCENT
    return getScopedBonuses(row, filters).length > 0;
  });

  if (filters.sort === FetcherSort.LIST) return filtered;

  if (filters.sort === FetcherSort.AZ) {
    return [...filtered].sort((a, b) =>
      a.domain.localeCompare(b.domain, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  if (filters.sort === FetcherSort.ZA) {
    return [...filtered].sort((a, b) =>
      b.domain.localeCompare(a.domain, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  const ascending = filters.sort === FetcherSort.ROLLOVER;
  return [...filtered].sort((a, b) => {
    const ma = computeRowMetric(a, filters);
    const mb = computeRowMetric(b, filters);
    if (ma !== null && mb !== null && ma !== mb) {
      return ascending ? ma - mb : mb - ma;
    }
    if (ma !== null && mb === null) return -1;
    if (ma === null && mb !== null) return 1;
    return a.domain.localeCompare(b.domain, undefined, { numeric: true, sensitivity: 'base' });
  });
}

export function countDirectorySlotSites(
  sites: readonly CatalogSite[],
  fetchMap: ReadonlyMap<string, AccountResult>
): Record<FetcherFocusSlot, number> {
  const counts: Record<FetcherFocusSlot, number> = {
    [FetcherFocusSlot.ALL]: sites.length,
    [FetcherFocusSlot.CASH]: 0,
    [FetcherFocusSlot.COMMISSION]: 0,
    [FetcherFocusSlot.SHARE]: 0,
    [FetcherFocusSlot.REFERRAL]: 0,
    [FetcherFocusSlot.NEW_MEMBER]: 0,
    [FetcherFocusSlot.REBATE]: 0,
    [FetcherFocusSlot.OTHER]: 0,
  };

  for (const site of sites) {
    const raw = fetchMap.get(site.domain);
    if (!raw || !raw.ok || !raw.hasData) continue;
    if (raw.cash > 0) counts[FetcherFocusSlot.CASH] += 1;
    if (isActiveBonus(raw.commission)) counts[FetcherFocusSlot.COMMISSION] += 1;
    if (isActiveBonus(raw.share)) counts[FetcherFocusSlot.SHARE] += 1;
    if (isActiveBonus(raw.referral)) counts[FetcherFocusSlot.REFERRAL] += 1;
    if (isActiveBonus(raw.newMember)) counts[FetcherFocusSlot.NEW_MEMBER] += 1;
    if (isActiveBonus(raw.rebate)) counts[FetcherFocusSlot.REBATE] += 1;
    if (getOtherBonuses(raw).length > 0) counts[FetcherFocusSlot.OTHER] += 1;
  }

  return counts;
}

function siteMatchesQuery(
  site: CatalogSite,
  acc: AccountResultOk | undefined,
  query: string
): boolean {
  const norm = normalizeSearchToken(query);
  if (!norm) return true;
  if (acc) return rowMatchesQuery(acc, query);
  const tokens = norm.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return true;
  const domainLower = site.domain.toLowerCase();
  return tokens.every((t) => domainLower.includes(t));
}

export function filterAndSortDirectorySites({
  sites,
  fetchMap,
  query,
  filters,
  mineSet,
  mineOnly = false,
}: {
  sites: readonly CatalogSite[];
  fetchMap: ReadonlyMap<string, AccountResult>;
  query: string;
  filters: FetcherAccountFilters;
  mineSet?: ReadonlySet<string>;
  mineOnly?: boolean;
}): CatalogSite[] {
  const getOk = (domain: string): AccountResultOk | undefined => {
    const raw = fetchMap.get(domain);
    return raw && raw.ok && raw.hasData ? raw : undefined;
  };

  const filtered = sites.filter((site) => {
    if (mineOnly && mineSet && !mineSet.has(site.domain)) return false;

    const acc = getOk(site.domain);
    if (!siteMatchesQuery(site, acc, query)) return false;

    if (filters.focusSlot === FetcherFocusSlot.CASH) {
      if (!acc || filters.kind === FetcherAmountKind.PERCENT) return false;
      return acc.cash > 0;
    }

    if (filters.focusSlot !== FetcherFocusSlot.ALL) {
      if (!acc) return false;
      return getScopedBonuses(acc, filters).length > 0;
    }

    // focusSlot === ALL
    if (filters.kind === FetcherAmountKind.ANY) return true;
    if (!acc) return false;
    if (filters.kind === FetcherAmountKind.FIXED) {
      return acc.cash > 0 || getScopedBonuses(acc, filters).length > 0;
    }
    return getScopedBonuses(acc, filters).length > 0;
  });

  if (filters.sort === FetcherSort.LIST) return filtered;

  if (filters.sort === FetcherSort.AZ) {
    return [...filtered].sort((a, b) =>
      a.domain.localeCompare(b.domain, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  if (filters.sort === FetcherSort.ZA) {
    return [...filtered].sort((a, b) =>
      b.domain.localeCompare(a.domain, undefined, { numeric: true, sensitivity: 'base' })
    );
  }

  const ascending = filters.sort === FetcherSort.ROLLOVER;
  return [...filtered].sort((a, b) => {
    const accA = getOk(a.domain);
    const accB = getOk(b.domain);
    const ma = accA ? computeRowMetric(accA, filters) : null;
    const mb = accB ? computeRowMetric(accB, filters) : null;

    if (ma !== null && mb !== null && ma !== mb) {
      return ascending ? ma - mb : mb - ma;
    }
    if (ma !== null && mb === null) return -1;
    if (ma === null && mb !== null) return 1;

    // Fetched accounts without a specific metric rank above unfetched sites
    if (accA && !accB) return -1;
    if (!accA && accB) return 1;

    return a.domain.localeCompare(b.domain, undefined, { numeric: true, sensitivity: 'base' });
  });
}
