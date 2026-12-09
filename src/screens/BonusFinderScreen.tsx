import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RotateCcw,
  Search,
  ShieldAlert,
  Sparkles,
  X,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import {
  BONUS_KIND_LABELS,
  BONUS_SLOT_LABELS,
  BONUS_SLOT_SHORT_LABELS,
  BONUS_SORT_LABELS,
  BonusFinderFilters,
  BonusKind,
  BonusLoadFailure,
  BonusSlot,
  BonusSort,
  PublicBonus,
} from '../types';
import {
  bonusMatchesSearch,
  countSlotOffers,
  effectivePublicTurnover,
  filterAndSortBonusDomains,
  formatMoneyCompact,
  formatMultiplier,
  getRepresentativeOffer,
  isBonusFilterActive,
  pickBestSlotOffer,
  PRIMARY_BONUS_SLOTS,
  sortExpandedBonuses,
} from '../utils/vaultLogic';
import { formatRelativeAge } from '../utils/cacheUtils';
import { formatBonusFailureShort, summarizeBonusFailures } from '../utils/bonusReliability';
import { ResponsibleGamblingFooter, SiteAvatar } from '../components/SharedComponents';
import { SupervisorPanel } from '../components/SupervisorPanel';

interface BonusFinderScreenProps {
  store: VaultStore;
  onBackToList: () => void;
}

const PAGE_SIZE = 20;

export function BonusFinderScreen({ store, onBackToList }: BonusFinderScreenProps) {
  const allDomains = useMemo(() => store.allSites.map((s) => s.domain), [store.allSites]);

  const slotCounts = useMemo(
    () => countSlotOffers(allDomains, store.bonusCache, store.bonusFilters.sort),
    [allDomains, store.bonusCache, store.bonusFilters.sort]
  );

  const filteredDomains = useMemo(
    () =>
      filterAndSortBonusDomains({
        allDomains,
        query: store.bonusQuery,
        filters: store.bonusFilters,
        cache: store.bonusCache,
      }),
    [allDomains, store.bonusQuery, store.bonusFilters, store.bonusCache]
  );

  const pageCount = Math.max(1, Math.ceil(filteredDomains.length / PAGE_SIZE));
  const currentPage = Math.max(0, Math.min(store.bonusPage, pageCount - 1));
  const pageSlice = useMemo(() => {
    const start = currentPage * PAGE_SIZE;
    return filteredDomains.slice(start, start + PAGE_SIZE);
  }, [filteredDomains, currentPage]);

  const loadedCount = useMemo(
    () => filteredDomains.filter((d) => store.bonusCache[d] !== undefined).length,
    [filteredDomains, store.bonusCache]
  );

  const filteredDomainSet = useMemo(() => new Set(filteredDomains), [filteredDomains]);

  const failureSummary = useMemo(
    () => summarizeBonusFailures(store.bonusFailures, filteredDomainSet),
    [store.bonusFailures, filteredDomainSet]
  );

  const failedDomainList = useMemo(
    () => filteredDomains.filter((d) => store.bonusFailures[d] !== undefined),
    [filteredDomains, store.bonusFailures]
  );

  const progressPct =
    store.bonusProgressTotal > 0
      ? Math.min(100, Math.round((store.bonusProgressDone / store.bonusProgressTotal) * 100))
      : 0;

  const hasActiveFilters =
    store.bonusQuery.trim() !== '' || isBonusFilterActive(store.bonusFilters);

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-8 pt-4">
      <button
        type="button"
        onClick={onBackToList}
        className="inline-flex min-h-[44px] cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--cyan)] hover:underline"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to the list
      </button>

      <h1 className="mt-2.5 text-2xl font-extrabold text-[var(--cyan)] sm:text-3xl">
        Bonus Finder
      </h1>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        Public promotions across the catalogue: signup deposit, signup free, invite/share, daily
        free, and birthday offers. No account login required.
      </p>

      {/* Fetch Supervisor Collapsible Panel */}
      <div className="mt-4">
        <SupervisorPanel store={store} contextLabel="Bonuses" />
      </div>

      {/* Control Panel */}
      <section className="vault-surface mt-4 rounded-2xl p-4">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
            aria-hidden="true"
          />
          <label htmlFor="bonus-search" className="sr-only">
            Search domains or promotion titles
          </label>
          <input
            id="bonus-search"
            type="text"
            value={store.bonusQuery}
            onChange={(e) => store.setBonusQuery(e.target.value)}
            placeholder="Search domains or bonus titles"
            className="vault-input w-full rounded-xl py-2.5 pl-10 pr-9 text-sm"
          />
          {store.bonusQuery && (
            <button
              type="button"
              onClick={() => store.setBonusQuery('')}
              aria-label="Clear bonus search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-[var(--muted)] hover:text-[var(--fg)]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* 5 Slot Filter Chips with Counts */}
        <div
          role="group"
          aria-label="Filter by bonus slot"
          className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {PRIMARY_BONUS_SLOTS.map((slot) => {
            const active = store.bonusFilters.slots.includes(slot);
            const count = slotCounts[slot];
            return (
              <button
                key={slot}
                type="button"
                aria-pressed={active}
                onClick={() => store.toggleBonusSlotFilter(slot)}
                className={`flex min-h-[44px] cursor-pointer items-center justify-between gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-[var(--cyan)] bg-[var(--cyan)]/20 text-[var(--cyan)]'
                    : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)] hover:border-[var(--cyan)]/50'
                }`}
              >
                <span className="truncate">{BONUS_SLOT_LABELS[slot]}</span>
                <span
                  className={`font-mono-code shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                    active
                      ? 'bg-[var(--cyan)]/25 text-[var(--cyan)]'
                      : 'bg-[var(--panel)] text-[var(--muted)]'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Focus, Sort & Amount Type */}
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="bonus-focus" className="block text-xs font-semibold text-[var(--muted)]">
              Focus slot
            </label>
            <select
              id="bonus-focus"
              value={store.bonusFilters.focusSlot ?? ''}
              onChange={(e) => {
                const val = e.target.value;
                store.updateBonusFilters((prev) => ({
                  ...prev,
                  focusSlot: val ? (val as BonusSlot) : null,
                }));
              }}
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              <option value="">All slots</option>
              {PRIMARY_BONUS_SLOTS.map((slot) => (
                <option key={slot} value={slot}>
                  {BONUS_SLOT_LABELS[slot]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bonus-sort" className="block text-xs font-semibold text-[var(--muted)]">
              Sort
            </label>
            <select
              id="bonus-sort"
              value={store.bonusFilters.sort}
              onChange={(e) =>
                store.updateBonusFilters((prev) => ({
                  ...prev,
                  sort: e.target.value as BonusSort,
                }))
              }
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              {Object.values(BonusSort).map((s) => (
                <option key={s} value={s}>
                  {BONUS_SORT_LABELS[s]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="bonus-kind" className="block text-xs font-semibold text-[var(--muted)]">
              Amount type
            </label>
            <select
              id="bonus-kind"
              value={store.bonusFilters.kind}
              onChange={(e) =>
                store.updateBonusFilters((prev) => ({
                  ...prev,
                  kind: e.target.value as BonusKind,
                }))
              }
              className="vault-input mt-1 w-full rounded-xl px-3 py-2 text-xs"
            >
              {[BonusKind.ANY, BonusKind.FIXED, BonusKind.PERCENT, BonusKind.RANDOM].map((k) => (
                <option key={k} value={k}>
                  {BONUS_KIND_LABELS[k]}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Numeric Range Filters */}
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-6">
          <RangeInput
            id="bonus-amount-min"
            label="Amount from"
            value={store.bonusFilters.amountMin}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, amountMin: v }))}
          />
          <RangeInput
            id="bonus-amount-max"
            label="Amount to"
            value={store.bonusFilters.amountMax}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, amountMax: v }))}
          />
          <RangeInput
            id="bonus-roll-min"
            label="Turnover from"
            value={store.bonusFilters.rollMin}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, rollMin: v }))}
          />
          <RangeInput
            id="bonus-roll-max"
            label="Turnover to"
            value={store.bonusFilters.rollMax}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, rollMax: v }))}
          />
          <RangeInput
            id="bonus-max-min"
            label="Max cashout from"
            value={store.bonusFilters.maxMin}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, maxMin: v }))}
          />
          <RangeInput
            id="bonus-max-max"
            label="Max cashout to"
            value={store.bonusFilters.maxMax}
            onChange={(v) => store.updateBonusFilters((p) => ({ ...p, maxMax: v }))}
          />
        </div>

        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[11px] text-[var(--faint)]">
            Amount is dollars for a fixed bonus and the percent number for a percent bonus. Tap a
            card tile to toggle its slot filter.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={store.resetBonusFilters}
              className="cursor-pointer text-[11px] font-semibold text-[var(--cyan)] hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Route Mode Switcher */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-2">
          <span className="text-[11px] font-semibold text-[var(--muted)]">
            {store.transportMode === 'direct'
              ? 'Route: This device (Wi-Fi / mobile data IP directly)'
              : 'Route: Server proxy (shared cloud IP)'}
          </span>
          <div role="group" aria-label="Bonus Finder network route" className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={store.isBonusLoading}
              aria-pressed={store.transportMode === 'direct'}
              onClick={() => store.setTransportMode('direct')}
              className={`min-h-[32px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                store.transportMode === 'direct'
                  ? 'bg-[var(--cyan)]/20 text-[var(--cyan)] ring-1 ring-[var(--cyan)]/50'
                  : 'text-[var(--muted)] hover:text-[var(--fg)]'
              }`}
            >
              This device (Direct)
            </button>
            <button
              type="button"
              disabled={store.isBonusLoading}
              aria-pressed={store.transportMode === 'server'}
              onClick={() => store.setTransportMode('server')}
              className={`min-h-[32px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors disabled:opacity-50 ${
                store.transportMode === 'server'
                  ? 'bg-[var(--violet)]/25 text-[var(--fg)] ring-1 ring-[var(--violet)]/50'
                  : 'text-[var(--muted)] hover:text-[var(--fg)]'
              }`}
            >
              Server proxy
            </button>
          </div>
        </div>

        {/* Action buttons */}
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          <button
            type="button"
            disabled={store.isBonusLoading || pageSlice.length === 0}
            onClick={() => store.loadBonuses(pageSlice)}
            className="vault-gradient-bg min-h-[44px] cursor-pointer rounded-xl px-4 py-2.5 text-xs font-bold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Load this page
          </button>
          <button
            type="button"
            disabled={store.isBonusLoading || pageSlice.length === 0}
            onClick={() => store.loadBonuses(pageSlice, { force: true })}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Force refresh page
          </button>
          <button
            type="button"
            disabled={store.isBonusLoading || filteredDomains.length === 0}
            onClick={() => store.loadBonuses(filteredDomains)}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Load all ({filteredDomains.length})
          </button>
          <button
            type="button"
            disabled={!store.isBonusLoading}
            onClick={store.stopBonusLoad}
            className={`min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
              store.isBonusLoading ? 'text-[var(--dead)]' : 'text-[var(--muted)]'
            }`}
          >
            Stop
          </button>
        </div>

        <p role="status" aria-live="polite" className="mt-3 text-xs text-[var(--cyan)]">
          {store.bonusStatusMessage} {filteredDomains.length} domains · {loadedCount} loaded
          {store.isBonusLoading
            ? ` · ${store.bonusProgressDone} / ${store.bonusProgressTotal}`
            : ''}
        </p>

        {store.isBonusLoading && store.bonusProgressTotal > 0 && (
          <progress
            value={progressPct}
            max={100}
            aria-label={`Bonus loading progress ${progressPct}%`}
            className="vault-progress mt-2"
          />
        )}

        {(store.bonusPausedByCooldown || failureSummary.total > 0) && (
          <div
            role="region"
            aria-label="Bonus load diagnostics"
            className="mt-3 rounded-xl border border-[var(--slow)]/45 bg-[var(--panel2)] p-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="flex min-w-0 items-start gap-2">
                <ShieldAlert
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--slow)]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[var(--slow)]">
                    {store.bonusPausedByCooldown
                      ? 'Auto-paused — upstream IP cooldown detected'
                      : `${failureSummary.total} domain${failureSummary.total === 1 ? '' : 's'} failed to load`}
                  </p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--muted)]">
                    {[
                      failureSummary.throttled > 0
                        ? `Throttled / empty: ${failureSummary.throttled}`
                        : null,
                      failureSummary.dead > 0
                        ? `Unreachable / timeout: ${failureSummary.dead}`
                        : null,
                      failureSummary.unsupported > 0
                        ? `No bonus feed: ${failureSummary.unsupported}`
                        : null,
                      failureSummary.other > 0 ? `Other: ${failureSummary.other}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {(store.bonusPausedByCooldown || failureSummary.throttled > 0) && (
                    <p className="mt-1 text-[11px] leading-relaxed text-[var(--faint)]">
                      {store.transportMode === 'direct'
                        ? 'Requests are sent straight from your device’s Wi-Fi or mobile data IP. Wait a few minutes or load one page at a time before retrying.'
                        : 'Server proxy uses a shared cloud IP. Switch to “This device (Direct)” above to use your own Wi-Fi or mobile data IP instead.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {failedDomainList.length > 0 && (
                  <button
                    type="button"
                    disabled={store.isBonusLoading}
                    onClick={() => store.loadBonuses(failedDomainList, { force: true })}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--cyan)]/45 bg-[var(--cyan)]/10 px-3 py-1.5 text-xs font-bold text-[var(--cyan)] hover:bg-[var(--cyan)]/20 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Retry failed ({failedDomainList.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={store.clearBonusFailures}
                  className="min-h-[36px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--fg)]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Cards */}
      <div className="mt-4 flex flex-col gap-3">
        {allDomains.length === 0 ? (
          <div className="vault-surface rounded-2xl px-4 py-10 text-center">
            <p className="text-sm font-semibold text-[var(--fg)]">No domains in your list yet.</p>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Add or import domains in Domain Intel to load their public promotions here.
            </p>
          </div>
        ) : filteredDomains.length === 0 ? (
          <div className="vault-surface rounded-2xl px-4 py-10 text-center">
            <p className="text-xs text-[var(--muted)]">
              No domains match the current search or filters.
            </p>
            <button
              type="button"
              onClick={store.resetBonusFilters}
              className="mt-3 inline-flex min-h-[40px] cursor-pointer items-center justify-center rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-4 py-2 text-xs font-semibold text-[var(--cyan)] hover:bg-[var(--cyan)]/25"
            >
              Clear search &amp; filters
            </button>
          </div>
        ) : (
          pageSlice.map((domain, index) => (
            <DomainBonusCard
              key={domain}
              domain={domain}
              rank={currentPage * PAGE_SIZE + index + 1}
              bonuses={store.bonusCache[domain]}
              fetchedAt={store.bonusMeta[domain]}
              failure={store.bonusFailures[domain]}
              filters={store.bonusFilters}
              query={store.bonusQuery}
              onToggleSlot={store.toggleBonusSlotFilter}
            />
          ))
        )}
      </div>

      {/* Pagination */}
      {pageCount > 1 && (
        <nav
          aria-label="Bonus pages"
          className="mt-5 flex items-center justify-between gap-3"
        >
          <button
            type="button"
            disabled={currentPage === 0}
            onClick={() => store.setBonusPage(currentPage - 1)}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2 text-xs font-semibold text-[var(--fg)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Previous
          </button>
          <span className="text-xs font-semibold text-[var(--fg)]">
            Page {currentPage + 1} / {pageCount}
          </span>
          <button
            type="button"
            disabled={currentPage >= pageCount - 1}
            onClick={() => store.setBonusPage(currentPage + 1)}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2 text-xs font-semibold text-[var(--fg)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Next
          </button>
        </nav>
      )}

      <ResponsibleGamblingFooter savedCount={store.vaultState.mine.length} />
    </div>
  );
}

function RangeInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (val: string) => void;
}) {
  return (
    <div>
      <label htmlFor={id} className="block truncate text-[11px] font-medium text-[var(--muted)]">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="vault-input mt-1 w-full rounded-xl px-2.5 py-2 text-xs"
      />
    </div>
  );
}

function computeTopHighlight(
  bonuses: PublicBonus[] | undefined,
  filters: BonusFinderFilters
): { primary: string; secondary?: string } | null {
  if (bonuses === undefined) return null;
  const published = bonuses.length;
  if (published === 0) return { primary: '0 offers' };

  if (filters.sort === BonusSort.OFFERS) {
    return { primary: `${published} offer${published === 1 ? '' : 's'}` };
  }

  const rep = getRepresentativeOffer(bonuses, filters);

  if (filters.sort === BonusSort.ROLLOVER) {
    if (rep) {
      const turnover = effectivePublicTurnover(rep);
      if (turnover !== undefined && turnover > 0) {
        return {
          primary: formatMultiplier(turnover),
          secondary: `${BONUS_SLOT_LABELS[rep.slot]} · ${rep.amountDisplay}`,
        };
      }
    }
    return { primary: '—', secondary: 'No turnover' };
  }

  if (filters.sort === BonusSort.CASHOUT) {
    if (rep && rep.maxWithdraw !== undefined && rep.maxWithdraw > 0) {
      return {
        primary: formatMoneyCompact(rep.maxWithdraw),
        secondary: `${BONUS_SLOT_LABELS[rep.slot]} max`,
      };
    }
    return { primary: '—', secondary: 'No max limit' };
  }

  if (filters.sort === BonusSort.AMOUNT || filters.sort === BonusSort.DEPOSIT_PCT) {
    if (rep) {
      return {
        primary: rep.amountDisplay,
        secondary: BONUS_SLOT_LABELS[rep.slot],
      };
    }
    return { primary: '—' };
  }

  if (filters.focusSlot) {
    const focused = pickBestSlotOffer(bonuses, filters.focusSlot, filters.sort);
    if (focused) {
      return {
        primary: focused.amountDisplay,
        secondary: BONUS_SLOT_LABELS[filters.focusSlot],
      };
    }
    return { primary: '—', secondary: BONUS_SLOT_LABELS[filters.focusSlot] };
  }

  return { primary: `${published} offer${published === 1 ? '' : 's'}` };
}

function DomainBonusCard({
  domain,
  rank,
  bonuses,
  fetchedAt,
  failure,
  filters,
  query,
  onToggleSlot,
}: {
  domain: string;
  rank: number;
  bonuses?: PublicBonus[];
  fetchedAt?: number;
  failure?: BonusLoadFailure;
  filters: BonusFinderFilters;
  query: string;
  onToggleSlot: (slot: BonusSlot) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const baseStatus =
    bonuses === undefined
      ? failure
        ? `Failed · ${formatBonusFailureShort(failure.code)}`
        : 'Not loaded'
      : bonuses.length === 0
        ? '0 published'
        : `${bonuses.length} published`;
  const ageLabel = bonuses !== undefined ? formatRelativeAge(fetchedAt) : '';
  const statusText = ageLabel ? `${baseStatus} · ${ageLabel}` : baseStatus;

  const highlight = useMemo(() => computeTopHighlight(bonuses, filters), [bonuses, filters]);

  const slotOffers = useMemo(
    () =>
      PRIMARY_BONUS_SLOTS.map((slot) => ({
        slot,
        offer: pickBestSlotOffer(bonuses, slot, filters.sort),
      })),
    [bonuses, filters.sort]
  );

  const sortedBonuses = useMemo(() => {
    if (!bonuses || bonuses.length === 0) return [];
    return sortExpandedBonuses(bonuses, filters);
  }, [bonuses, filters]);

  const isRowHighlighted = (bonus: PublicBonus): boolean => {
    if (filters.focusSlot && bonus.slot === filters.focusSlot) return true;
    if (filters.slots.includes(bonus.slot)) return true;
    if (query.trim() && bonusMatchesSearch(bonus, query)) return true;
    return false;
  };

  return (
    <article className="vault-surface rounded-2xl p-4">
      {/* Header row */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <SiteAvatar domain={domain} compact />
          <div className="min-w-0">
            <h2 className="flex items-center gap-1.5 text-sm font-bold text-[var(--fg)]">
              <span className="font-mono-code shrink-0 text-xs text-[var(--faint)]">{rank}.</span>
              <a
                href={`https://${domain}/`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-w-0 items-center gap-1 truncate hover:text-[var(--cyan)]"
              >
                <span className="truncate">{domain}</span>
                <ExternalLink className="h-3 w-3 shrink-0 text-[var(--cyan)]" aria-hidden="true" />
              </a>
            </h2>
            <p
              className={`text-[11px] ${
                bonuses === undefined && failure ? 'text-[var(--slow)]' : 'text-[var(--muted)]'
              }`}
            >
              {statusText}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {highlight && (
            <div className="text-right">
              <div className="font-mono-code text-xs font-extrabold text-[var(--cyan)] sm:text-sm">
                {highlight.primary}
              </div>
              {highlight.secondary && (
                <div className="max-w-[130px] truncate text-[10px] text-[var(--muted)]">
                  {highlight.secondary}
                </div>
              )}
            </div>
          )}

          {bonuses && bonuses.length > 0 && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              aria-label={
                expanded
                  ? `Hide all ${bonuses.length} promotions for ${domain}`
                  : `Show all ${bonuses.length} promotions for ${domain}`
              }
              className="flex min-h-[38px] min-w-[38px] cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)] transition-colors hover:border-[var(--cyan)]/50 hover:text-[var(--fg)]"
            >
              {expanded ? (
                <ChevronUp className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}
        </div>
      </div>

      {/* 5 Tiles in One Row — Always, including empties */}
      <div className="mt-3 grid grid-cols-5 gap-1.5">
        {slotOffers.map(({ slot, offer }) => {
          const isSelected = filters.slots.includes(slot);
          const isFocused = filters.focusSlot === slot;
          const isDeposit = slot === BonusSlot.DEPOSIT;
          const turnover = offer ? effectivePublicTurnover(offer) : undefined;

          const subline1 = offer
            ? isDeposit
              ? offer.minDeposit !== undefined
                ? `Dep ${formatMoneyCompact(offer.minDeposit)}`
                : null
              : offer.minWithdraw !== undefined
                ? `↓ ${formatMoneyCompact(offer.minWithdraw)}`
                : null
            : null;

          const subline2 =
            offer && offer.maxWithdraw !== undefined
              ? `↑ ${formatMoneyCompact(offer.maxWithdraw)}`
              : null;

          return (
            <button
              key={slot}
              type="button"
              aria-pressed={isSelected}
              onClick={() => onToggleSlot(slot)}
              title={`${BONUS_SLOT_LABELS[slot]} — tap to toggle filter`}
              className={`flex min-w-0 cursor-pointer flex-col items-center justify-start rounded-xl border px-1.5 py-2 text-center transition-colors ${
                isFocused
                  ? 'border-[var(--cyan)] bg-[var(--cyan)]/15 ring-1 ring-[var(--cyan)]/40'
                  : isSelected
                    ? 'border-[var(--cyan)]/75 bg-[var(--cyan)]/10'
                    : offer
                      ? 'border-[var(--border)] bg-[var(--panel2)] hover:border-[var(--cyan)]/45'
                      : 'border-[var(--border)]/70 bg-[var(--panel2)]/55 hover:border-[var(--border)]'
              }`}
            >
              <div className="flex w-full items-center justify-center gap-1">
                <span
                  className={`truncate text-[9px] font-extrabold tracking-wider uppercase ${
                    isFocused || isSelected ? 'text-[var(--cyan)]' : 'text-[var(--faint)]'
                  }`}
                >
                  {BONUS_SLOT_SHORT_LABELS[slot]}
                </span>
                {turnover !== undefined && turnover > 0 && (
                  <span className="font-mono-code shrink-0 rounded bg-[var(--panel)] px-1 py-0.5 text-[9px] font-bold text-[var(--slow)]">
                    {formatMultiplier(turnover)}
                  </span>
                )}
              </div>

              <div
                className={`font-mono-code mt-1 w-full truncate text-xs font-extrabold sm:text-[13px] ${
                  offer ? 'text-[var(--live)]' : 'text-[var(--faint)]'
                }`}
              >
                {offer ? offer.amountDisplay : '—'}
              </div>

              {(subline1 || subline2) && (
                <div className="mt-1 flex w-full flex-col gap-0.5 text-[9px] leading-tight text-[var(--muted)]">
                  {subline1 && <span className="truncate">{subline1}</span>}
                  {subline2 && <span className="truncate">{subline2}</span>}
                </div>
              )}
            </button>
          );
        })}
      </div>

      {/* Expanded Full Promotions List */}
      {expanded && sortedBonuses.length > 0 && (
        <div className="mt-3 rounded-xl border border-[var(--border)] bg-[var(--panel2)]/80 p-2.5">
          <div className="divide-y divide-[var(--border)]">
            {sortedBonuses.map((bonus, idx) => {
              const turnover = effectivePublicTurnover(bonus);
              const matched = isRowHighlighted(bonus);
              const metaParts = [
                BONUS_SLOT_LABELS[bonus.slot],
                BONUS_KIND_LABELS[bonus.kind],
                turnover !== undefined && turnover > 0
                  ? `Rollover ${formatMultiplier(turnover)}`
                  : null,
                bonus.minDeposit !== undefined
                  ? `Deposit ${formatMoneyCompact(bonus.minDeposit)}`
                  : null,
                bonus.minWithdraw !== undefined
                  ? `Min ${formatMoneyCompact(bonus.minWithdraw)}`
                  : null,
                bonus.maxWithdraw !== undefined
                  ? `Max ${formatMoneyCompact(bonus.maxWithdraw)}`
                  : null,
              ].filter(Boolean);

              return (
                <div
                  key={`${bonus.id}-${bonus.name}-${idx}`}
                  className="py-2 first:pt-0.5 last:pb-0.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      {matched && (
                        <Sparkles
                          className="h-3.5 w-3.5 shrink-0 text-[var(--cyan)]"
                          aria-label="Matches active filter"
                        />
                      )}
                      <span className="truncate text-xs font-semibold text-[var(--fg)]">
                        {bonus.name}
                      </span>
                    </div>
                    <span
                      className={`font-mono-code shrink-0 text-xs font-bold ${
                        bonus.amountDisplay === '—' ? 'text-[var(--faint)]' : 'text-[var(--live)]'
                      }`}
                    >
                      {bonus.amountDisplay}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-[var(--muted)]">
                    {metaParts.join(' · ')}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </article>
  );
}
