import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, Download, Loader2, Search, Upload, X } from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import { SiteStatus } from '../types';
import {
  computeIntelCounts,
  filterIntelDomains,
  IntelStatusFilter,
  resolveIntelStatus,
} from '../utils/domainState';
import { CollapsibleCard } from '../components/CollapsibleCard';
import {
  ResponsibleGamblingFooter,
  statusColorClass,
  statusDotClass,
} from '../components/SharedComponents';
import { SupervisorPanel } from '../components/SupervisorPanel';

interface DomainIntelScreenProps {
  store: VaultStore;
  onBackToList: () => void;
}

export function DomainIntelScreen({ store, onBackToList }: DomainIntelScreenProps) {
  const [addInput, setAddInput] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allDomains = useMemo(() => store.allSites.map((s) => s.domain), [store.allSites]);

  const counts = useMemo(
    () => computeIntelCounts(allDomains, store.intelChecks, store.siteStatuses),
    [allDomains, store.intelChecks, store.siteStatuses]
  );

  const shownDomains = useMemo(
    () =>
      filterIntelDomains({
        domains: allDomains,
        query: store.intelFilter,
        statusFilter: store.intelStatusFilter,
        intelChecks: store.intelChecks,
        siteStatuses: store.siteStatuses,
      }),
    [allDomains, store.intelFilter, store.intelStatusFilter, store.intelChecks, store.siteStatuses]
  );

  const toggleStatusFilter = (target: Exclude<IntelStatusFilter, null>) => {
    store.setIntelStatusFilter(store.intelStatusFilter === target ? null : target);
  };

  const activeStatusLabel =
    store.intelStatusFilter === SiteStatus.LIVE
      ? 'up'
      : store.intelStatusFilter === SiteStatus.SLOW
        ? 'slow'
        : store.intelStatusFilter === SiteStatus.REDIRECT
          ? 'redirect'
          : store.intelStatusFilter === SiteStatus.DEAD
            ? 'down'
            : '';

  const selectedSet = useMemo(
    () => new Set(store.selectedIntelDomains),
    [store.selectedIntelDomains]
  );
  const allSelected =
    shownDomains.length > 0 && shownDomains.every((d) => selectedSet.has(d));

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const err = store.addSingleDomainIntel(addInput);
    if (!err) setAddInput('');
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      store.addBulkDomainsIntel(text, file.name);
    } catch {
      store.addBulkDomainsIntel('', file.name);
    }
    e.target.value = '';
  };

  const controlsSummary = `${counts.total} domains · ${store.selectedIntelDomains.length} selected${
    store.isIntelChecking ? ` · ${store.intelProgressDone}/${store.intelProgressTotal}` : ''
  }`;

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
        Domain Intel
      </h1>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        This is the same list as the main page and the fetcher. Add domains one at a time or import
        a text file, then run a live up or down check.
      </p>

      {/* Clickable Status Filter Blocks */}
      <div
        role="group"
        aria-label="Filter domains by status"
        className="mt-4 flex flex-wrap items-center gap-2"
      >
        <CounterChip
          label={`${counts.total} total`}
          tone="text-[var(--fg)]"
          active={store.intelStatusFilter === null}
          isTotal
          onClick={() => store.setIntelStatusFilter(null)}
        />
        <CounterChip
          label={`${counts.up} up`}
          tone="text-[var(--live)]"
          active={store.intelStatusFilter === SiteStatus.LIVE}
          onClick={() => toggleStatusFilter(SiteStatus.LIVE)}
        />
        <CounterChip
          label={`${counts.slow} slow`}
          tone="text-[var(--slow)]"
          active={store.intelStatusFilter === SiteStatus.SLOW}
          onClick={() => toggleStatusFilter(SiteStatus.SLOW)}
        />
        <CounterChip
          label={`${counts.redirect} redirect`}
          tone="text-[var(--cyan)]"
          active={store.intelStatusFilter === SiteStatus.REDIRECT}
          onClick={() => toggleStatusFilter(SiteStatus.REDIRECT)}
        />
        <CounterChip
          label={`${counts.down} down`}
          tone="text-[var(--dead)]"
          active={store.intelStatusFilter === SiteStatus.DEAD}
          onClick={() => toggleStatusFilter(SiteStatus.DEAD)}
        />
      </div>

      {/* Fetch Supervisor Collapsible Panel (Networking above controls, collapsed by default) */}
      <div className="mt-4">
        <SupervisorPanel store={store} contextLabel="Intel" />
      </div>

      {/* Unified Collapsible Control Box */}
      <div className="mt-4">
        <CollapsibleCard
          ariaLabel="Domain list controls"
          title="Domain controls"
          summary={controlsSummary}
          defaultOpen
          bodyClassName="px-4 py-3.5"
        >
          <form onSubmit={handleAdd} className="flex gap-2">
            <label htmlFor="intel-add-domain" className="sr-only">
              Add domain URL
            </label>
            <input
              id="intel-add-domain"
              type="text"
              value={addInput}
              onChange={(e) => setAddInput(e.target.value)}
              placeholder="yeah96.com or https://yeah96.com"
              className="vault-input flex-1 rounded-xl px-3.5 py-2.5 text-sm"
            />
            <button
              type="submit"
              disabled={!addInput.trim()}
              className="vault-gradient-bg cursor-pointer rounded-xl px-5 py-2.5 text-sm font-bold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Add
            </button>
          </form>

          {/* Filter input */}
          <div className="relative mt-3">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]"
              aria-hidden="true"
            />
            <label htmlFor="intel-filter" className="sr-only">
              Find a domain
            </label>
            <input
              id="intel-filter"
              type="text"
              value={store.intelFilter}
              onChange={(e) => store.setIntelFilter(e.target.value)}
              placeholder="Find a domain"
              className="vault-input w-full rounded-xl py-2.5 pl-10 pr-9 text-sm"
            />
            {store.intelFilter && (
              <button
                type="button"
                onClick={() => store.setIntelFilter('')}
                aria-label="Clear domain filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer rounded-md p-1 text-[var(--muted)] hover:text-[var(--fg)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Action buttons */}
          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.csv,text/plain,text/csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50"
            >
              <Upload className="h-3.5 w-3.5 text-[var(--cyan)]" aria-hidden="true" />
              Import text file
            </button>

            <button
              type="button"
              disabled={store.isLoadingLatestList}
              onClick={() => void store.importLatestDomainList()}
              className="flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-55"
            >
              {store.isLoadingLatestList ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--cyan)]" aria-hidden="true" />
              ) : (
                <Download className="h-3.5 w-3.5 text-[var(--cyan)]" aria-hidden="true" />
              )}
              Add latest list
            </button>

            <button
              type="button"
              disabled={store.isIntelChecking || allDomains.length === 0}
              onClick={store.runIntelCheck}
              className="vault-gradient-bg flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-55"
            >
              {store.isIntelChecking ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  <span>
                    {store.intelProgressDone}/{store.intelProgressTotal}
                  </span>
                </>
              ) : store.selectedIntelDomains.length > 0 ? (
                `Check ${store.selectedIntelDomains.length}`
              ) : (
                'Check status'
              )}
            </button>

            {store.isIntelChecking ? (
              <button
                type="button"
                onClick={store.stopIntelCheck}
                className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--dead)]"
              >
                Stop
              </button>
            ) : (
              <button
                type="button"
                disabled={store.selectedIntelDomains.length === 0}
                onClick={store.removeSelectedIntelDomains}
                className={`min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
                  store.selectedIntelDomains.length > 0 ? 'text-[var(--dead)]' : 'text-[var(--muted)]'
                }`}
              >
                Remove
                {store.selectedIntelDomains.length > 0
                  ? ` (${store.selectedIntelDomains.length})`
                  : ''}
              </button>
            )}
          </div>

          <p className="mt-2.5 text-[11px] text-[var(--faint)]">
            Add one domain, paste a list, import a .txt file, or pull the latest list.
          </p>

          {store.intelError && (
            <p role="alert" className="mt-2 text-xs text-[var(--dead)]">
              {store.intelError}
            </p>
          )}
          {store.intelNote && (
            <p role="status" aria-live="polite" className="mt-2 text-xs text-[var(--cyan)]">
              {store.intelNote}
            </p>
          )}
        </CollapsibleCard>
      </div>

      {/* Select all */}
      {shownDomains.length > 0 && (
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2.5 px-1 text-xs font-semibold text-[var(--fg)]">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={() => store.toggleAllIntelDomains(shownDomains)}
            className="h-4 w-4 accent-[var(--cyan)]"
          />
          <span>
            {store.intelStatusFilter !== null || store.intelFilter.trim()
              ? `Select ${shownDomains.length} ${activeStatusLabel || 'shown'}`
              : 'Select all'}
          </span>
        </label>
      )}

      {/* Domain rows */}
      <div className="mt-2.5 flex flex-col gap-1.5">
        {shownDomains.length === 0 ? (
          <div className="vault-surface rounded-2xl px-4 py-10 text-center text-xs text-[var(--muted)]">
            {allDomains.length > 0 ? (
              <div className="flex flex-col items-center gap-2.5">
                <p>No domains match the current filter.</p>
                {(store.intelStatusFilter !== null || store.intelFilter.trim() !== '') && (
                  <button
                    type="button"
                    onClick={() => {
                      store.setIntelStatusFilter(null);
                      store.setIntelFilter('');
                    }}
                    className="cursor-pointer rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-3.5 py-2 text-xs font-semibold text-[var(--cyan)] hover:bg-[var(--cyan)]/25"
                  >
                    Show all domains
                  </button>
                )}
              </div>
            ) : (
              'No domains yet. Add one above or import a file.'
            )}
          </div>
        ) : (
          shownDomains.map((domain) => {
            const checked = selectedSet.has(domain);
            const check = store.intelChecks[domain];
            const status = resolveIntelStatus(domain, store.intelChecks, store.siteStatuses);
            const label =
              status === SiteStatus.LIVE
                ? 'Up'
                : status === SiteStatus.SLOW
                  ? 'Slow'
                  : status === SiteStatus.REDIRECT
                    ? 'Redirect'
                    : status === SiteStatus.DEAD
                      ? 'Down'
                      : status === SiteStatus.CHECKING
                        ? 'Checking'
                        : 'Not checked';
            const latency = check && check.ms > 0 ? ` · ${check.ms} ms` : '';

            return (
              <label
                key={domain}
                className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 transition-colors ${
                  checked
                    ? 'border-[var(--cyan)]/60 bg-[var(--panel2)]'
                    : 'border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--panel2)]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => store.toggleIntelDomain(domain)}
                    className="h-4 w-4 accent-[var(--cyan)]"
                  />
                  <span className="truncate text-sm font-semibold text-[var(--fg)]">{domain}</span>
                </span>

                <span className="flex shrink-0 items-center gap-1.5 text-xs font-medium">
                  <span
                    className={`h-2 w-2 rounded-full ${statusDotClass(status)}`}
                    aria-hidden="true"
                  />
                  <span className={statusColorClass(status)}>
                    {label}
                    {latency}
                  </span>
                </span>
              </label>
            );
          })
        )}
      </div>

      <ResponsibleGamblingFooter savedCount={store.vaultState.mine.length} />
    </div>
  );
}

function CounterChip({
  label,
  tone,
  active,
  isTotal = false,
  onClick,
}: {
  label: string;
  tone: string;
  active: boolean;
  isTotal?: boolean;
  onClick: () => void;
}) {
  const activeStyle = isTotal
    ? 'border-[var(--cyan)]/70 bg-[var(--cyan)]/15 text-[var(--fg)]'
    : `border-current bg-current/15 ring-1 ring-current/45 ${tone}`;
  const inactiveStyle = isTotal
    ? 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:border-[var(--fg)]/40 hover:text-[var(--fg)]'
    : `border-[var(--border)] bg-[var(--panel)] hover:border-current/50 hover:bg-[var(--panel2)] ${tone}`;

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-[38px] cursor-pointer rounded-xl border px-3.5 py-1.5 text-xs font-bold transition-colors ${
        active ? activeStyle : inactiveStyle
      }`}
    >
      {label}
    </button>
  );
}
