import { useMemo } from 'react';
import {
  ArrowUpDown,
  Eye,
  LayoutGrid,
  Search,
  Wallet,
  X,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import {
  AccountResult,
  AccountResultOk,
  BonusMode,
  SITE_GROUP_LABELS,
  SiteGroup,
  SiteStatus,
  SortMode,
  ViewMode,
} from '../types';
import { filterAndSortSites } from '../utils/vaultLogic';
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

export function DirectoryScreen({ store, onOpenIntel }: DirectoryScreenProps) {
  const { vaultState, allSites, searchQuery, siteStatuses, currentFetchRows } = store;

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

  const filteredSites = useMemo(
    () =>
      filterAndSortSites({
        allSites,
        searchQuery,
        mine: mineSet,
        visited: visitedSet,
        mineOnly: vaultState.mineOnly,
        notVisited: vaultState.notVisited,
        sortMode: vaultState.sortMode,
        fetchMap,
      }),
    [
      allSites,
      searchQuery,
      mineSet,
      visitedSet,
      vaultState.mineOnly,
      vaultState.notVisited,
      vaultState.sortMode,
      fetchMap,
    ]
  );

  const isGroupedView =
    vaultState.viewMode === ViewMode.GROUPS &&
    searchQuery.trim() === '' &&
    !vaultState.mineOnly &&
    !vaultState.notVisited &&
    vaultState.sortMode === SortMode.DEFAULT;

  const visitedCount = useMemo(
    () => filteredSites.filter((s) => visitedSet.has(s.domain)).length,
    [filteredSites, visitedSet]
  );

  const viewModeLabel =
    vaultState.viewMode === ViewMode.GROUPS
      ? 'View: Groups'
      : vaultState.viewMode === ViewMode.ONE
        ? 'View: One'
        : 'View: Two';

  const getBonusText = (acc?: AccountResultOk): string | null => {
    if (!acc) return null;
    const formatBox = (box?: { name: string; amountDisplay: string; hasClaimAmount?: boolean; inWindow?: boolean }) => {
      if (!box || box.hasClaimAmount === false || box.inWindow === false) return null;
      return `${box.name} · ${box.amountDisplay}`;
    };
    switch (vaultState.bonusMode) {
      case BonusMode.NEW:
        return formatBox(acc.newMember);
      case BonusMode.SHARE:
        return formatBox(acc.share);
      case BonusMode.COMMISSION:
        return formatBox(acc.commission);
      case BonusMode.REFERRAL:
        return formatBox(acc.referral);
      case BonusMode.REBATE:
        return formatBox(acc.rebate);
      default:
        return null;
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-4">
      <h1 className="sr-only">Pokies Vault Casino Directory</h1>
      {/* Toolbar */}
      <section aria-label="Directory controls" className="vault-surface rounded-2xl p-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <ToolbarButton
            active={vaultState.notVisited}
            onClick={store.toggleNotVisited}
            icon={<Eye className="h-3.5 w-3.5" aria-hidden="true" />}
            label={vaultState.notVisited ? 'Not visited: On' : 'Not visited: Off'}
          />
          <ToolbarButton
            active={false}
            onClick={store.cycleViewMode}
            icon={<LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />}
            label={viewModeLabel}
          />
          <ToolbarButton
            active={vaultState.wallets}
            onClick={store.toggleWallets}
            icon={<Wallet className="h-3.5 w-3.5" aria-hidden="true" />}
            label={vaultState.wallets ? 'Wallets: On' : 'Wallets: Off'}
          />
          <ToolbarButton
            active={vaultState.sortMode !== SortMode.DEFAULT || vaultState.mineOnly}
            onClick={() => store.setIsSortFilterOpen(true)}
            icon={<ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />}
            label="Sort / filter"
          />
        </div>

        <div className="relative mt-2.5">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <label htmlFor="directory-search" className="sr-only">
            Search casinos or domains
          </label>
          <input
            id="directory-search"
            type="search"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => store.setSearchQuery(e.target.value)}
            placeholder="Search casinos or domains"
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

        <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 px-1 text-xs">
          <span className="text-[var(--muted)]">
            Sites <strong className="font-bold text-[var(--fg)]">{filteredSites.length}</strong>
          </span>
          <span className="text-[var(--muted)]">
            Visited <strong className="font-bold text-[var(--fg)]">{visitedCount}</strong>
          </span>
          <span className="text-[var(--muted)]">
            My accounts{' '}
            <strong className="font-bold text-[var(--cyan)]">{activeMineCount}</strong>
          </span>
        </div>
      </section>

      <div className="mt-4">
        <HowAccountsWorkBanner />
      </div>

      {/* Main list / groups / two-column grid */}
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
          <div className="vault-surface rounded-2xl py-12 text-center text-sm text-[var(--muted)]">
            No matching sites found.
          </div>
        ) : isGroupedView ? (
          <div className="flex flex-col gap-6">
            {GROUP_ORDER.map((group) => {
              const groupSites = filteredSites.filter((s) => s.group === group);
              if (groupSites.length === 0) return null;
              return (
                <section
                  key={group}
                  className="rounded-2xl border border-[var(--cyan)]/25 bg-[var(--panel)]/45 p-3.5"
                >
                  <div className="mb-3 flex items-center justify-between px-1">
                    <h2 className="text-xs font-extrabold tracking-widest text-[var(--cyan)] uppercase">
                      {SITE_GROUP_LABELS[group]} · {groupSites.length}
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
                          showWallets={vaultState.wallets}
                          bonusMode={vaultState.bonusMode}
                          account={acc}
                          bonusText={getBonusText(acc)}
                          onVisit={() => store.markVisited(site.domain)}
                          onBookmarkToggle={() => store.toggleMine(site.domain)}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        ) : vaultState.viewMode === ViewMode.TWO ? (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            {filteredSites.map((site, idx) => {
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
                  showWallets={vaultState.wallets}
                  bonusMode={vaultState.bonusMode}
                  account={acc}
                  bonusText={getBonusText(acc)}
                  onVisit={() => store.markVisited(site.domain)}
                  onBookmarkToggle={() => store.toggleMine(site.domain)}
                />
              );
            })}
          </div>
        ) : (
          <div className="flex flex-col gap-2.5">
            {filteredSites.map((site, idx) => {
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
                  showWallets={vaultState.wallets}
                  bonusMode={vaultState.bonusMode}
                  account={acc}
                  bonusText={getBonusText(acc)}
                  onVisit={() => store.markVisited(site.domain)}
                  onBookmarkToggle={() => store.toggleMine(site.domain)}
                />
              );
            })}
          </div>
        )}
      </div>

      <StorySection />
      <ResponsibleGamblingFooter savedCount={vaultState.mine.length} />
    </div>
  );
}

function ToolbarButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
        active
          ? 'border-[var(--cyan)] bg-[var(--cyan)]/15 text-[var(--cyan)]'
          : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)] hover:border-[var(--cyan)]/50'
      }`}
    >
      <span className={active ? 'text-[var(--cyan)]' : 'text-[var(--muted)]'}>{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
