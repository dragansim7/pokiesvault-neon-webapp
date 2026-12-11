import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RotateCcw,
  ShieldAlert,
  Shuffle,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import {
  AccountResultErr,
  AccountResultOk,
  WorkerBatchTelemetry,
  WorkerPhase,
  WorkerStatus,
} from '../types';
import { formatMoney, isPublicDomain, normalizeDomain } from '../utils/vaultLogic';
import { sampleRandomDomains } from '../utils/fetcherFilter';
import { CollapsibleCard, OutgoingIpCard } from '../components/CollapsibleCard';
import { ResponsibleGamblingFooter, ResultCard } from '../components/SharedComponents';
import { SupervisorPanel } from '../components/SupervisorPanel';

interface FetcherScreenProps {
  store: VaultStore;
  onBackToList: () => void;
}

const RANDOM_SCAN_LIMIT = 50;

export function FetcherScreen({ store, onBackToList }: FetcherScreenProps) {
  const { vaultState, allSites, currentFetchRows } = store;
  const [showPassword, setShowPassword] = useState(false);
  const [showFallbacks, setShowFallbacks] = useState(false);
  const [singleDomainInput, setSingleDomainInput] = useState('');

  const validAccounts = useMemo(
    () => currentFetchRows.filter((r): r is AccountResultOk => r.ok && r.hasData),
    [currentFetchRows]
  );

  const emptyAccounts = useMemo(
    () => currentFetchRows.filter((r): r is AccountResultOk => r.ok && !r.hasData),
    [currentFetchRows]
  );

  const rejectedAccounts = useMemo(
    () => currentFetchRows.filter((r): r is AccountResultErr => !r.ok),
    [currentFetchRows]
  );

  const totalCash = useMemo(
    () => validAccounts.reduce((acc, r) => acc + r.cash, 0),
    [validAccounts]
  );

  const manualCheckEntries = useMemo(
    () => Object.entries(store.manualCheckDomains).sort(([a], [b]) => a.localeCompare(b)),
    [store.manualCheckDomains]
  );

  const dueManualDomains = useMemo(() => {
    const now = Date.now();
    return manualCheckEntries
      .filter(([, flag]) => Boolean(flag.nextProbeAt && flag.nextProbeAt <= now))
      .map(([domain]) => domain);
  }, [manualCheckEntries]);

  const randomSampleSize =
    allSites.length > 0 ? Math.min(RANDOM_SCAN_LIMIT, allSites.length) : RANDOM_SCAN_LIMIT;

  const handleFetchAllDomains = () => {
    if (allSites.length === 0) return;
    if (allSites.length > RANDOM_SCAN_LIMIT) {
      store.setIsConfirmScanOpen(true);
    } else {
      store.startFetch(allSites.map((s) => s.domain));
    }
  };

  const handleScanRandom = () => {
    const sample = sampleRandomDomains(
      allSites.map((s) => s.domain),
      RANDOM_SCAN_LIMIT
    );
    if (sample.length > 0) {
      store.startFetch(sample);
    }
  };

  const handleCheckSingle = () => {
    const normalized = normalizeDomain(singleDomainInput);
    if (isPublicDomain(normalized)) {
      store.startFetch([normalized], { bypassManualSkip: true });
    }
  };

  const credentialsSummary = [
    vaultState.phone.trim() ? 'Login ready' : 'No login entered',
    `${allSites.length} domains`,
    store.isFetching ? 'Fetching…' : null,
  ]
    .filter(Boolean)
    .join(' · ');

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
        Fetch bonus data
      </h1>
      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
        Uses the same phone and password across sites that share this login. It signs in, reads
        your wallet and bonuses, and drops everything else. No fetch limit.
      </p>

      {/* Networking Stack — all collapsed by default, placed above Fetch controls */}
      <div className="mt-4 flex flex-col gap-3">
        <OutgoingIpCard
          info={store.egressIpInfo}
          transportMode={store.transportMode}
          merchantCacheCount={store.merchantCacheCount}
          disabled={store.isFetching}
          onChangeTransportMode={store.setTransportMode}
          onRefresh={store.refreshEgressIp}
          onClearCache={store.clearMerchantCache}
          defaultOpen={false}
        />

        <SupervisorPanel store={store} contextLabel="Fetcher" />

        <WorkerTelemetryCard telemetry={store.workerTelemetry} isFetching={store.isFetching} />
      </div>

      {/* Credentials & Fetch Actions (Collapsible, open by default) */}
      <div className="mt-4">
        <CollapsibleCard
          ariaLabel="Account credentials and fetch actions"
          title="Credentials & fetch actions"
          summary={credentialsSummary}
          defaultOpen
          bodyClassName="px-4 py-4 sm:px-5"
        >
          <div>
            <label htmlFor="fetcher-phone" className="block text-xs font-semibold text-[var(--fg)]">
              Phone number
            </label>
            <input
              id="fetcher-phone"
              type="tel"
              value={vaultState.phone}
              onChange={(e) => store.updateCredentials(e.target.value, vaultState.password)}
              placeholder="04…"
              className="vault-input mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm"
            />
          </div>

          <div className="mt-3.5">
            <label
              htmlFor="fetcher-password"
              className="block text-xs font-semibold text-[var(--fg)]"
            >
              Password
            </label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="fetcher-password"
                type={showPassword ? 'text' : 'password'}
                value={vaultState.password}
                onChange={(e) => store.updateCredentials(vaultState.phone, e.target.value)}
                placeholder="Enter account password"
                className="vault-input flex-1 rounded-xl px-3.5 py-2.5 text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="flex w-11 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--fg)]"
              >
                {showPassword ? (
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Eye className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowFallbacks((v) => !v)}
            aria-expanded={showFallbacks}
            className="mt-3 w-full cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] py-2 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--cyan)]/50"
          >
            {showFallbacks ? 'Hide fallback logins' : 'Fallback logins'}
          </button>

          {showFallbacks && (
            <div className="mt-3 grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel2)]/60 p-3 sm:grid-cols-3">
              {vaultState.fallbacks.map((fb, idx) => (
                <div key={idx} className="space-y-1.5">
                  <div className="text-[11px] font-semibold text-[var(--muted)]">
                    Fallback {idx + 2}
                  </div>
                  <input
                    type="tel"
                    aria-label={`Fallback ${idx + 2} phone`}
                    value={fb.phone}
                    onChange={(e) => store.updateFallback(idx, e.target.value, fb.password)}
                    placeholder="04…"
                    className="vault-input w-full rounded-lg px-2.5 py-2 text-xs"
                  />
                  <input
                    type="password"
                    aria-label={`Fallback ${idx + 2} password`}
                    value={fb.password}
                    onChange={(e) => store.updateFallback(idx, fb.phone, e.target.value)}
                    placeholder="Password"
                    className="vault-input w-full rounded-lg px-2.5 py-2 text-xs"
                  />
                </div>
              ))}
            </div>
          )}

          <p className="mt-2.5 text-[11px] text-[var(--faint)]">
            {store.transportMode === 'direct'
              ? 'Direct mode: sign-ins run straight from this device over your Wi-Fi or mobile data IP. Passwords never leave this browser.'
              : 'Server proxy mode: saved only in this browser. The server uses them to sign in and does not keep them.'}
          </p>

          {/* Primary Action Buttons */}
          <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            <button
              type="button"
              disabled={store.isFetching || allSites.length === 0}
              onClick={handleFetchAllDomains}
              className="vault-gradient-bg flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-55 sm:text-sm"
            >
              {store.isFetching && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              <span>Fetch my accounts ({allSites.length})</span>
            </button>

            <button
              type="button"
              disabled={store.isFetching || allSites.length === 0}
              onClick={handleScanRandom}
              className="flex min-h-[44px] cursor-pointer items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--cyan)]/60 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
            >
              <Shuffle className="h-3.5 w-3.5 text-[var(--cyan)]" aria-hidden="true" />
              <span>Scan random {randomSampleSize}</span>
            </button>

            <button
              type="button"
              disabled={!store.isFetching}
              onClick={store.stopFetch}
              className={`min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm ${
                store.isFetching ? 'text-[var(--dead)]' : 'text-[var(--muted)]'
              }`}
            >
              Stop
            </button>

            <button
              type="button"
              disabled={store.isFetching || !vaultState.lastFetch}
              onClick={store.viewLastFetch}
              className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-45 sm:text-sm"
            >
              View last fetch
            </button>
          </div>

          {/* Check single domain */}
          <div className="mt-3 flex gap-2">
            <label htmlFor="single-domain-check" className="sr-only">
              Check one site domain
            </label>
            <input
              id="single-domain-check"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              value={singleDomainInput}
              onChange={(e) => setSingleDomainInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !store.isFetching && singleDomainInput.trim()) {
                  handleCheckSingle();
                }
              }}
              placeholder="Check one site, e.g. 9au.com"
              className="vault-input min-h-[44px] flex-1 rounded-xl px-3.5 py-2.5 text-sm"
            />
            <button
              type="button"
              disabled={store.isFetching || !singleDomainInput.trim()}
              onClick={handleCheckSingle}
              className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-sm font-bold text-[var(--fg)] hover:border-[var(--cyan)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              Check
            </button>
          </div>

          <p role="status" aria-live="polite" className="mt-3 text-xs text-[var(--cyan)]">
            {store.fetchStatusMessage}
          </p>
        </CollapsibleCard>
      </div>

      {/* Balance Change Diffs (Collapsible) */}
      {store.fetchDiffs.length > 0 && (
        <div className="mt-4">
          <CollapsibleCard
            ariaLabel="Changes since previous fetch"
            title={`Changes since previous fetch · ${store.fetchDiffs.length}`}
            titleClassName="text-xs font-bold tracking-wide text-[var(--live)] uppercase"
            defaultOpen
          >
            <ul className="space-y-1 text-xs text-[var(--fg)]">
              {store.fetchDiffs.map((diff) => (
                <li key={diff}>• {diff}</li>
              ))}
            </ul>
          </CollapsibleCard>
        </div>
      )}

      {/* Results: Valid Accounts (Collapsible) */}
      <div className="mt-4">
        <CollapsibleCard
          ariaLabel="Your accounts"
          defaultOpen
          title={
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm font-bold tracking-wide text-[var(--cyan)] uppercase">
                Your accounts · {validAccounts.length}
              </span>
              {validAccounts.length > 0 && (
                <span className="font-mono-code text-xs font-bold text-[var(--live)] tabular-nums">
                  · {formatMoney(totalCash)} cash
                </span>
              )}
            </div>
          }
          titleClassName=""
          summary={`${validAccounts.length} found · ${formatMoney(totalCash)} cash`}
        >
          {validAccounts.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">Nothing with a balance or bonus yet.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {validAccounts.map((row) => (
                <ResultCard key={row.domain} row={row} />
              ))}
            </div>
          )}
        </CollapsibleCard>
      </div>

      {/* Results: Empty Accounts (Collapsible) */}
      <div className="mt-4">
        <CollapsibleCard
          ariaLabel="Signed in, nothing waiting"
          title={`Signed in, nothing waiting · ${emptyAccounts.length}`}
          titleClassName="text-sm font-bold text-[var(--muted)]"
          summary={`${emptyAccounts.length} site${emptyAccounts.length === 1 ? '' : 's'}`}
          defaultOpen
        >
          {emptyAccounts.length === 0 ? (
            <p className="text-xs text-[var(--faint)]">None.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {emptyAccounts.map((row) => (
                <ResultCard key={row.domain} row={row} />
              ))}
            </div>
          )}
        </CollapsibleCard>
      </div>

      {/* Needs Manual Check (CAPTCHA / Cloudflare / WAF auto-skip list — Collapsible) */}
      {manualCheckEntries.length > 0 && (
        <div className="mt-4">
          <CollapsibleCard
            ariaLabel="Sites needing manual browser check"
            cardClassName="border-[var(--slow)]/35"
            defaultOpen
            leading={
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--slow)]" aria-hidden="true" />
            }
            title={
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-sm font-bold text-[var(--slow)]">
                  Needs manual check · {manualCheckEntries.length}
                </span>
                {dueManualDomains.length > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--cyan)] tabular-nums">
                    · {dueManualDomains.length} probe due
                  </span>
                )}
              </div>
            }
            titleClassName=""
            summary={`${manualCheckEntries.length} flagged · ${dueManualDomains.length} probe due`}
          >
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {dueManualDomains.length > 0 && (
                <button
                  type="button"
                  disabled={store.isFetching}
                  onClick={() => store.startFetch(dueManualDomains, { bypassManualSkip: true })}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-3 py-1.5 text-xs font-bold text-[var(--cyan)] hover:bg-[var(--cyan)]/25 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>Re-check due ({dueManualDomains.length})</span>
                </button>
              )}
              <button
                type="button"
                disabled={store.isFetching}
                onClick={() =>
                  store.startFetch(
                    manualCheckEntries.map(([d]) => d),
                    { bypassManualSkip: true }
                  )
                }
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--slow)]/50 bg-[var(--panel2)] px-3 py-1.5 text-xs font-bold text-[var(--slow)] hover:bg-[var(--slow)]/10 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Play className="h-3 w-3" aria-hidden="true" />
                <span>Re-check all ({manualCheckEntries.length})</span>
              </button>
              <button
                type="button"
                onClick={store.clearAllManualCheckDomains}
                className="min-h-[36px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--slow)]/60"
              >
                Clear all
              </button>
            </div>

            <p className="text-xs leading-relaxed text-[var(--muted)]">
              These sites asked for a CAPTCHA or Cloudflare check and are auto-skipped on full
              batch fetches until their probe timer is due. Use Re-check due/all to run a targeted
              subset without sweeping the full catalog.
            </p>

            <div className="mt-3 flex flex-col gap-2">
              {manualCheckEntries.map(([domain, flag]) => {
                const isDue = Boolean(flag.nextProbeAt && flag.nextProbeAt <= Date.now());
                return (
                  <div
                    key={domain}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-[var(--fg)]">{domain}</div>
                      <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                        {flag.reason}
                        {flag.nextProbeAt
                          ? ` · #${flag.flaggedCount || 1} · auto re-probe ${
                              isDue
                                ? 'due now'
                                : `in ${Math.max(1, Math.ceil((flag.nextProbeAt - Date.now()) / 60000))}m`
                            }`
                          : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={store.isFetching}
                        onClick={() => store.startFetch([domain], { bypassManualSkip: true })}
                        aria-label={`Re-check ${domain} now`}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--cyan)]/45 bg-[var(--cyan)]/10 px-3 py-1.5 text-xs font-bold text-[var(--cyan)] hover:bg-[var(--cyan)]/20 disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Play className="h-3 w-3" aria-hidden="true" />
                        <span>Check now</span>
                      </button>
                      <a
                        href={`https://${domain}/`}
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label={`Open ${domain} in browser`}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50"
                      >
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Open</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => store.clearManualCheckDomain(domain)}
                        aria-label={`Re-enable ${domain} for auto-fetch`}
                        className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--slow)]/60"
                      >
                        <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Re-enable</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </CollapsibleCard>
        </div>
      )}

      {/* Results: Rejected Accounts (Collapsible) */}
      <div className="mt-4">
        <CollapsibleCard
          ariaLabel="Not your account or unreachable"
          open={store.showRejectedSites}
          onToggle={(next) => store.setShowRejectedSites(next)}
          title={`Not your account or unreachable · ${rejectedAccounts.length}`}
          titleClassName="text-sm font-bold text-[var(--dead)]"
          summary={
            rejectedAccounts.length === 0
              ? 'Rejected sites are not saved'
              : `${rejectedAccounts.length} rejected or unreachable`
          }
        >
          {rejectedAccounts.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              {rejectedAccounts.map((err) => (
                <div
                  key={err.domain}
                  className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3.5 py-2.5 text-xs"
                >
                  <span className="font-semibold text-[var(--fg)]">{err.domain}</span>
                  <span className="text-[var(--muted)]">{err.message}</span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--faint)]">Rejected sites are not saved.</p>
          )}
        </CollapsibleCard>
      </div>

      <ResponsibleGamblingFooter savedCount={vaultState.mine.length} />
    </div>
  );
}

function WorkerTelemetryCard({
  telemetry,
  isFetching,
}: {
  telemetry: WorkerBatchTelemetry;
  isFetching: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const progressPct =
    telemetry.totalCount > 0
      ? Math.min(100, Math.round((telemetry.doneCount / telemetry.totalCount) * 100))
      : 0;
  const elapsedText = `${(telemetry.elapsedMs / 1000).toFixed(1)}s`;
  const speedText = `${telemetry.speedHostsPerSec.toFixed(1)}/s`;
  const avgPingText = telemetry.avgPingMs > 0 ? `${telemetry.avgPingMs} ms` : '— ms';
  const activeWorkersCount = telemetry.workers.filter(
    (w) => w.currentHost !== 'Gated (standby)'
  ).length;

  return (
    <section
      aria-label="Worker batch telemetry"
      className={`vault-surface rounded-2xl ${isFetching ? 'border-[var(--cyan)]/60' : ''}`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                isFetching ? 'animate-pulse bg-[var(--cyan)]' : 'bg-[var(--muted)]'
              }`}
              aria-hidden="true"
            />
            <h2
              className={`text-[11px] font-extrabold tracking-wider ${
                isFetching ? 'text-[var(--cyan)]' : 'text-[var(--fg)]'
              }`}
            >
              {isFetching
                ? `LIVE WORKER TELEMETRY (${activeWorkersCount}/${telemetry.workers.length} WORKERS)`
                : `WORKER TELEMETRY (${telemetry.workers.length} WORKERS)`}
            </h2>
          </div>
          {!expanded && (
            <div className="font-mono-code mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--muted)] tabular-nums">
              <span>
                DONE {telemetry.doneCount}/{telemetry.totalCount}
              </span>
              <span>· Q {telemetry.queueCount}</span>
              <span>· {avgPingText}</span>
              <span>· {speedText}</span>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="font-mono-code rounded-md border border-[var(--border)] bg-[var(--panel2)] px-2 py-0.5 text-[11px] font-bold text-[var(--cyan)] tabular-nums">
            {elapsedText}
          </span>
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
            {expanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </div>
      </button>

      {expanded && (
        <div className="border-t border-[var(--border)] px-4 pb-3.5 pt-2.5">
          {/* Progress Bar */}
          <progress
            value={progressPct}
            max={100}
            aria-label={`Fetch progress ${progressPct}%`}
            className="vault-progress"
          />

          {/* 4 Stat Tiles */}
          <div className="mt-3 grid grid-cols-4 gap-2">
            <StatTile label="DONE" value={`${telemetry.doneCount}/${telemetry.totalCount}`} />
            <StatTile
              label="QUEUE"
              value={`${telemetry.queueCount}`}
              accent={telemetry.queueCount > 0 ? 'text-[var(--cyan)]' : 'text-[var(--muted)]'}
            />
            <StatTile label="AVG PING" value={avgPingText} accent="text-[var(--live)]" />
            <StatTile label="SPEED" value={speedText} accent="text-[var(--violet)]" />
          </div>

          {/* Worker Rows */}
          <div className="mt-3 flex flex-col gap-1.5">
            {telemetry.workers.map((worker) => (
              <WorkerRow key={worker.workerId} worker={worker} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

function StatTile({
  label,
  value,
  accent = 'text-[var(--fg)]',
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-2">
      <div className="text-[9px] font-bold tracking-wider text-[var(--faint)]">{label}</div>
      <div className={`font-mono-code mt-0.5 truncate text-xs font-extrabold ${accent}`}>
        {value}
      </div>
    </div>
  );
}

function WorkerRow({ worker }: { worker: WorkerStatus }) {
  const phaseTone =
    worker.phase === WorkerPhase.RESOLVING
      ? 'text-[var(--cyan)]'
      : worker.phase === WorkerPhase.AUTHENTICATING
        ? 'text-[var(--violet)]'
        : worker.phase === WorkerPhase.SYNCING || worker.phase === WorkerPhase.DONE
          ? 'text-[var(--live)]'
          : worker.phase === WorkerPhase.BACKOFF
            ? 'text-[var(--slow)]'
            : 'text-[var(--muted)]';

  const timerText =
    worker.phase === WorkerPhase.IDLE && worker.hostElapsedMs === 0
      ? worker.lastHostPingMs > 0
        ? `${worker.lastHostPingMs}ms`
        : '0.0s'
      : `${(worker.hostElapsedMs / 1000).toFixed(1)}s`;

  return (
    <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-xs">
      <div className="flex min-w-0 items-center gap-2">
        <span className="font-mono-code text-[10px] font-bold text-[var(--muted)]">
          W#{worker.workerId}
        </span>
        <span
          className={`font-mono-code rounded border border-current/40 bg-current/10 px-1.5 py-0.5 text-[9px] font-extrabold ${phaseTone}`}
        >
          {worker.phase}
        </span>
        <span className="font-mono-code truncate text-[11px] text-[var(--fg)]">
          {worker.currentHost || 'Standing by'}
        </span>
      </div>
      <span className="font-mono-code shrink-0 text-[11px] font-bold text-[var(--muted)]">
        {timerText}
      </span>
    </div>
  );
}
