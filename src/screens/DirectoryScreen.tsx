import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import {
  AccountResult,
  AccountResultOk,
  BonusMode,
  SITE_GROUP_LABELS,
  SiteGroup,
  SiteStatus,
} from '../types';
import {
  countDirectorySlotSites,
  DEFAULT_FETCHER_FILTERS,
  FETCHER_AMOUNT_KIND_LABELS,
  FETCHER_FOCUS_LABELS,
  FETCHER_FOCUS_ORDER,
  FETCHER_SORT_LABELS,
  FetcherAccountFilters,
  FetcherAmountKind,
  FetcherFocusSlot,
  FetcherSort,
  filterAndSortDirectorySites,
  isFetcherFilterActive,
} from '../utils/fetcherFilter';
import { CollapsibleCard } from '../components/CollapsibleCard';
import {
  HowAccountsWorkBanner,
  ResponsibleGamblingFooter,
  SiteCard,
  StorySection,
} from '../components/SharedComponents';

interface DirectoryScreenProps {
  store: VaultStore;
  onOpenIntel: () => void;
}

const GROUP_ORDER: SiteGroup[] = [
  SiteGroup.NEW,
  SiteGroup.BEST,
  SiteGroup.UNVERIFIED,
  SiteGroup.SHARE,
  SiteGroup.CUSTOM,
  SiteGroup.LATEST,
];

const INITIAL_VISIBLE_SITES = 60;
const VISIBLE_SITES_STEP = 60;

function focusSlotToBonusMode(slot: FetcherFocusSlot): BonusMode {
  switch (slot) {
    case FetcherFocusSlot.COMMISSION:
      return BonusMode.COMMISSION;
    case FetcherFocusSlot.SHARE:
      return BonusMode.SHARE;
    case FetcherFocusSlot.REFERRAL:
      return BonusMode.REFERRAL;
    case FetcherFocusSlot.NEW_MEMBER:
      return BonusMode.NEW;
    case FetcherFocusSlot.REBATE:
      return BonusMode.REBATE;
    default:
      return BonusMode.NONE;
  }
}

function getFocusedBonusText(
  acc: AccountResultOk | undefined,
  slot: FetcherFocusSlot
): string | null {
  if (!acc) return null;
  const formatBox = (box?: {
    name: string;
    amountDisplay: string;
    hasClaimAmount?: boolean;
    inWindow?: boolean;
  }) => {
    if (!box || box.hasClaimAmount === false || box.inWindow === false) return null;
    return `${box.name} · ${box.amountDisplay}`;
  };
  switch (slot) {
    case FetcherFocusSlot.COMMISSION:
      return formatBox(acc.commission);
    case FetcherFocusSlot.SHARE:
      return formatBox(acc.share);
    case FetcherFocusSlot.REFERRAL:
      return formatBox(acc.referral);
    case FetcherFocusSlot.NEW_MEMBER:
      return formatBox(acc.newMember);
    case FetcherFocusSlot.REBATE:
      return formatBox(acc.rebate);
    default:
      return null;
  }
}

export function DirectoryScreen({ store, onOpenIntel }: DirectoryScreenProps) {
  const { vaultState, allSites, searchQuery, siteStatuses, currentFetchRows } = store;
  const [filters, setFilters] = useState<FetcherAccountFilters>(DEFAULT_FETCHER_FILTERS);
  const [visibleLimit, setVisibleLimit] = useState(INITIAL_VISIBLE_SITES);

  const mineSet = useMemo(() => new Set(vaultState.mine), [vaultState.mine]);
  const activeMineCount = useMemo(
    () => allSites.filter((s) => mineSet.has(s.domain)).length,
    [allSites, mineSet]
  );
  const visitedSet = useMemo(() => new Set(vaultState.visited), [vaultState.visited]);

  const fetchMap = useMemo(() => {
    const map = new Map<string, AccountResult>();
    for (const row of currentFetchRows) {
      map.set(row.domain, row);
    }
    return map;
  }, [currentFetchRows]);

  const slotCounts = useMemo(
    () => countDirectorySlotSites(allSites, fetchMap),
    [allSites, fetchMap]
  );

  const filteredSites = useMemo(
    () =>
      filterAndSortDirectorySites({
        sites: allSites,
        fetchMap,
        query: searchQuery,
        filters,
        mineSet,
        mineOnly: vaultState.mineOnly,
      }),
    [allSites, fetchMap, searchQuery, filters, mineSet, vaultState.mineOnly]
  );

  useEffect(() => {
    setVisibleLimit(INITIAL_VISIBLE_SITES);
  }, [searchQuery, filters, vaultState.mineOnly]);

  const hasActiveFilters =
    isFetcherFilterActive(filters, searchQuery) || vaultState.mineOnly;

  const isGroupedView = !hasActiveFilters;

  const visibleSites = useMemo(
    () => filteredSites.slice(0, visibleLimit),
    [filteredSites, visibleLimit]
  );
  const remainingCount = Math.max(0, filteredSites.length - visibleSites.length);

  const visitedCount = useMemo(
    () => filteredSites.filter((s) => visitedSet.has(s.domain)).length,
    [filteredSites, visitedSet]
  );

  const activeBonusMode = focusSlotToBonusMode(filters.focusSlot);

  const resetAllFilters = () => {
    store.setSearchQuery('');
    setFilters(DEFAULT_FETCHER_FILTERS);
    if (vaultState.mineOnly) {
      store.toggleMineOnly();
    }
  };

  const filterSummary = hasActiveFilters
    ? `${FETCHER_FOCUS_LABELS[filters.focusSlot]} · ${FETCHER_SORT_LABELS[filters.sort]} · ${filteredSites.length} shown`
    : `${allSites.length} sites · ${activeMineCount} accounts`;

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-4">
      <h1 className="sr-only">Pokies Vault Casino Directory</h1>

      {/* Filter & Sort Panel (Unified with Fetcher / Bonus Finder) */}
      <CollapsibleCard
        ariaLabel="Filter and sort directory"
        title="Filter & sort accounts"
        summary={filterSummary}
        defaultOpen
        bodyClassName="px-4 py-3.5"
      >
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <label htmlFor="directory-search" className="sr-only">
            Search domains or bonus titles
          </label>
          <input
            id="directory-search"
            type="search"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => store.setSearchQuery(e.target.value)}
            placeholder="Search domains or bonus titles"
            className="vault-input min-h-[44px] w-full rounded-xl py-2.5 pl-10 pr-11 text-sm"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => store.setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-1 top-1/2 flex h-10 w-10 -translate-y-1/2 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--fg)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label
              htmlFor="directory-focus-slot"
              className="block text-xs font-semibold text-[var(--muted)]"
            >
              Focus slot
            </label>
            <select
              id="directory-focus-slot"
              value={filters.focusSlot}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  focusSlot: e.target.value as FetcherFocusSlot,
                }))
              }
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              {FETCHER_FOCUS_ORDER.map((slot) => (
                <option key={slot} value={slot}>
                  {FETCHER_FOCUS_LABELS[slot]} ({slotCounts[slot]})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="directory-sort"
              className="block text-xs font-semibold text-[var(--muted)]"
            >
              Sort
            </label>
            <select
              id="directory-sort"
              value={filters.sort}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  sort: e.target.value as FetcherSort,
                }))
              }
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              {Object.values(FetcherSort).map((s) => (
                <option key={s} value={s}>
                  {FETCHER_SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="directory-amount-kind"
              className="block text-xs font-semibold text-[var(--muted)]"
            >
              Amount type
            </label>
            <select
              id="directory-amount-kind"
              value={filters.kind}
              onChange={(e) =>
                setFilters((prev) => ({
                  ...prev,
                  kind: e.target.value as FetcherAmountKind,
                }))
              }
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              {Object.values(FetcherAmountKind).map((k) => (
                <option key={k} value={k}>
                  {FETCHER_AMOUNT_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="text-[var(--muted)]">
              Sites{' '}
              <strong className="font-mono-code font-bold text-[var(--fg)] tabular-nums">
                {filteredSites.length}
              </strong>
            </span>
            <span className="text-[var(--muted)]">
              Visited{' '}
              <strong className="font-mono-code font-bold text-[var(--fg)] tabular-nums">
                {visitedCount}
              </strong>
            </span>
            <span className="text-[var(--muted)]">
              My accounts{' '}
              <strong className="font-mono-code font-bold text-[var(--cyan)] tabular-nums">
                {activeMineCount}
              </strong>
            </span>
          </div>

          <div className="flex items-center gap-2.5">
            {vaultState.mineOnly && (
              <button
                type="button"
                onClick={store.toggleMineOnly}
                className="cursor-pointer rounded-lg border border-[var(--cyan)]/45 bg-[var(--cyan)]/10 px-2 py-0.5 text-[11px] font-semibold text-[var(--cyan)] hover:bg-[var(--cyan)]/20"
              >
                My accounts only ×
              </button>
            )}
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="cursor-pointer text-[11px] font-semibold text-[var(--cyan)] hover:underline"
              >
                Reset filters
              </button>
            )}
          </div>
        </div>
      </CollapsibleCard>

      <div className="mt-4">
        <HowAccountsWorkBanner />
      </div>

      {/* Main list / groups */}
      <div className="mt-5">
        {allSites.length === 0 ? (
          <div className="vault-surface rounded-2xl px-4 py-12 text-center">
            <p className="text-sm font-semibold text-[var(--fg)]">No domains added yet.</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Add domains one by one or import a text file in Domain Intel to populate your list.
            </p>
            <button
              type="button"
              onClick={onOpenIntel}
              className="vault-gradient-bg mt-4 inline-flex min-h-[44px] cursor-pointer items-center justify-center rounded-xl px-5 py-2.5 text-xs font-bold text-[var(--ink)]"
            >
              Open Domain Intel
            </button>
          </div>
        ) : filteredSites.length === 0 ? (
          <div className="vault-surface rounded-2xl px-4 py-10 text-center">
            <p className="text-xs text-[var(--muted)]">
              No sites match the current search or filters.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="mt-3 inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-4 py-2 text-xs font-semibold text-[var(--cyan)] hover:bg-[var(--cyan)]/25"
            >
              Reset filters
            </button>
          </div>
        ) : isGroupedView ? (
          <div className="flex flex-col gap-6">
            {GROUP_ORDER.map((group) => {
              const groupSites = visibleSites.filter((s) => s.group === group);
              if (groupSites.length === 0) return null;
              const totalInGroup = filteredSites.filter((s) => s.group === group).length;
              return (
                <section
                  key={group}
                  className="rounded-2xl border border-[var(--cyan)]/25 bg-[var(--panel)]/45 p-3.5"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <h2 className="text-xs font-extrabold tracking-widest text-[var(--cyan)] uppercase">
                      {SITE_GROUP_LABELS[group]} · {totalInGroup}
                    </h2>
                  </div>
                  <div className="flex flex-col gap-2.5">
                    {groupSites.map((site, idx) => {
                      const rawRes = fetchMap.get(site.domain);
                      const acc = rawRes && rawRes.ok ? rawRes : undefined;
                      return (
                        <SiteCard
                          key={site.domain}
                          index={idx + 1}
                          site={site}
                          status={siteStatuses[site.domain] ?? SiteStatus.UNKNOWN}
                          isBookmarked={mineSet.has(site.domain)}
                          isVisited={visitedSet.has(site.domain)}
                          showWallets={Boolean(acc && acc.hasData)}
                          bonusMode={activeBonusMode}
                          account={acc}
                          bonusText={getFocusedBonusText(acc, filters.focusSlot)}
                          onVisit={store.markVisited}
                          onBookmarkToggle={store.toggleMine}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {visibleSites.map((site, idx) => {
              const rawRes = fetchMap.get(site.domain);
              const acc = rawRes && rawRes.ok ? rawRes : undefined;
              return (
                <SiteCard
                  key={site.domain}
                  index={idx + 1}
                  site={site}
                  status={siteStatuses[site.domain] ?? SiteStatus.UNKNOWN}
                  isBookmarked={mineSet.has(site.domain)}
                  isVisited={visitedSet.has(site.domain)}
                  showWallets={Boolean(acc && acc.hasData)}
                  bonusMode={activeBonusMode}
                  account={acc}
                  bonusText={getFocusedBonusText(acc, filters.focusSlot)}
                  onVisit={store.markVisited}
                  onBookmarkToggle={store.toggleMine}
                />
              );
            })}
          </div>
        )}

        {remainingCount > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setVisibleLimit((prev) => prev + VISIBLE_SITES_STEP)}
              className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/60"
            >
              Show {Math.min(VISIBLE_SITES_STEP, remainingCount)} more ({remainingCount} remaining)
            </button>
            <button
              type="button"
              onClick={() => setVisibleLimit(filteredSites.length)}
              className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel)] px-4 py-2 text-xs font-semibold text-[var(--muted)] hover:border-[var(--cyan)]/50 hover:text-[var(--fg)]"
            >
              Show all ({filteredSites.length})
            </button>
          </div>
        )}
      </div>

      <StorySection />
      <ResponsibleGamblingFooter savedCount={vaultState.mine.length} />
    </div>
  );
}
