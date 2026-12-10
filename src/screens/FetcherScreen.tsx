import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Cpu,
  ExternalLink,
  Eye,
  EyeOff,
  Loader2,
  Play,
  RefreshCw,
  RotateCcw,
  Shield,
  ShieldAlert,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import {
  AccountResultErr,
  AccountResultOk,
  EgressIpInfo,
  FetchTransportMode,
  WorkerBatchTelemetry,
  WorkerPhase,
  WorkerStatus,
} from '../types';
import { formatMoney, isPublicDomain, normalizeDomain } from '../utils/vaultLogic';
import { ResponsibleGamblingFooter, ResultCard } from '../components/SharedComponents';
import { SupervisorPanel } from '../components/SupervisorPanel';

interface FetcherScreenProps {
  store: VaultStore;
  onBackToList: () => void;
}

export function FetcherScreen({ store, onBackToList }: FetcherScreenProps) {
  const { vaultState, allSites, currentFetchRows } = store;
  const [showPassword, setShowPassword] = useState(false);
  const [showFallbacks, setShowFallbacks] = useState(false);
  const [singleDomainInput, setSingleDomainInput] = useState('');
  const [accountsOpen, setAccountsOpen] = useState(true);
  const [emptyAccountsOpen, setEmptyAccountsOpen] = useState(true);
  const [manualCheckOpen, setManualCheckOpen] = useState(true);

  const validAccounts = useMemo(
    () =>
      currentFetchRows.filter(
        (r): r is AccountResultOk => r.ok && r.hasData
      ),
    [currentFetchRows]
  );

  const emptyAccounts = useMemo(
    () =>
      currentFetchRows.filter(
        (r): r is AccountResultOk => r.ok && !r.hasData
      ),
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

  const mineTargets = useMemo(() => {
    const activeSet = new Set(allSites.map((s) => s.domain));
    const activeMine = vaultState.mine.filter((d) => activeSet.has(d));
    if (activeMine.length > 0) return activeMine;
    const visitedSet = new Set(vaultState.visited);
    return allSites.filter((s) => visitedSet.has(s.domain)).map((s) => s.domain);
  }, [vaultState.mine, vaultState.visited, allSites]);

  const manualCheckEntries = useMemo(
    () =>
      Object.entries(store.manualCheckDomains).sort(([a], [b]) =>
        a.localeCompare(b)
      ),
    [store.manualCheckDomains]
  );

  const dueManualDomains = useMemo(() => {
    const now = Date.now();
    return manualCheckEntries
      .filter(([, flag]) => Boolean(flag.nextProbeAt && flag.nextProbeAt <= now))
      .map(([domain]) => domain);
  }, [manualCheckEntries]);

  const handleCheckSingle = () => {
    const normalized = normalizeDomain(singleDomainInput);
    if (isPublicDomain(normalized)) {
      store.startFetch([normalized], { bypassManualSkip: true });
    }
  };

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

      {/* Outgoing Egress IP & Route Mode Card */}
      <div className="mt-4">
        <OutgoingIpCard
          info={store.egressIpInfo}
          transportMode={store.transportMode}
          merchantCacheCount={store.merchantCacheCount}
          disabled={store.isFetching}
          onChangeTransportMode={store.setTransportMode}
          onRefresh={store.refreshEgressIp}
          onClearCache={store.clearMerchantCache}
        />
      </div>

      {/* Fetch Supervisor Collapsible Panel */}
      <div className="mt-4">
        <SupervisorPanel store={store} contextLabel="Fetcher" />
      </div>

      {/* Credentials & Fetch Controls */}
      <section className="vault-surface mt-4 rounded-2xl p-4 sm:p-5">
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
        <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <button
            type="button"
            disabled={store.isFetching}
            onClick={() => store.startFetch(mineTargets)}
            className="vault-gradient-bg flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold text-[var(--ink)] disabled:cursor-not-allowed disabled:opacity-55"
          >
            {store.isFetching && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            <span>Fetch my accounts ({mineTargets.length})</span>
          </button>

          <button
            type="button"
            disabled={!store.isFetching}
            onClick={store.stopFetch}
            className={`min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-45 ${
              store.isFetching ? 'text-[var(--dead)]' : 'text-[var(--muted)]'
            }`}
          >
            Stop
          </button>

          <button
            type="button"
            disabled={store.isFetching || !vaultState.lastFetch}
            onClick={store.viewLastFetch}
            className="min-h-[44px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-4 py-2.5 text-sm font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-45"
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

        {/* Full catalog scan */}
        <button
          type="button"
          disabled={store.isFetching || allSites.length === 0}
          onClick={() => store.setIsConfirmScanOpen(true)}
          className="mt-3 min-h-[44px] w-full cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] py-2.5 text-xs font-semibold text-[var(--fg)] transition-colors hover:border-[var(--violet)] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Scan the full list to find my accounts ({allSites.length})
        </button>

        <p role="status" aria-live="polite" className="mt-3 text-xs text-[var(--cyan)]">
          {store.fetchStatusMessage}
        </p>
      </section>

      {/* Live Worker Telemetry Card */}
      <div className="mt-4">
        <WorkerTelemetryCard telemetry={store.workerTelemetry} isFetching={store.isFetching} />
      </div>

      {/* Balance Change Diffs */}
      {store.fetchDiffs.length > 0 && (
        <section className="vault-surface mt-4 rounded-2xl p-4">
          <h2 className="text-xs font-bold text-[var(--live)]">
            Changes since the previous fetch
          </h2>
          <ul className="mt-2 space-y-1 text-xs text-[var(--fg)]">
            {store.fetchDiffs.map((diff) => (
              <li key={diff}>• {diff}</li>
            ))}
          </ul>
        </section>
      )}

      {/* Results: Valid Accounts (Collapsible) */}
      <section aria-label="Your accounts" className="vault-surface mt-5 rounded-2xl">
        <button
          type="button"
          onClick={() => setAccountsOpen((v) => !v)}
          aria-expanded={accountsOpen}
          className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <h2 className="text-sm font-bold tracking-wide text-[var(--cyan)] uppercase">
              Your accounts · {validAccounts.length}
            </h2>
            {validAccounts.length > 0 && (
              <span className="font-mono-code text-xs font-bold text-[var(--live)] tabular-nums">
                · {formatMoney(totalCash)} cash
              </span>
            )}
          </div>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
            {accountsOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>
        {accountsOpen && (
          <div className="border-t border-[var(--border)] px-4 py-3">
            {validAccounts.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">Nothing with a balance or bonus yet.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {validAccounts.map((row) => (
                  <ResultCard key={row.domain} row={row} />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Results: Empty Accounts (Collapsible) */}
      <section aria-label="Signed in, nothing waiting" className="vault-surface mt-4 rounded-2xl">
        <button
          type="button"
          onClick={() => setEmptyAccountsOpen((v) => !v)}
          aria-expanded={emptyAccountsOpen}
          className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <h2 className="text-sm font-bold text-[var(--muted)]">
            Signed in, nothing waiting · {emptyAccounts.length}
          </h2>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
            {emptyAccountsOpen ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>
        {emptyAccountsOpen && (
          <div className="border-t border-[var(--border)] px-4 py-3">
            {emptyAccounts.length === 0 ? (
              <p className="text-xs text-[var(--faint)]">None.</p>
            ) : (
              <div className="flex flex-col gap-3">
                {emptyAccounts.map((row) => (
                  <ResultCard key={row.domain} row={row} />
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Needs Manual Check (CAPTCHA / Cloudflare / WAF auto-skip list — Collapsible) */}
      {manualCheckEntries.length > 0 && (
        <section
          aria-label="Sites needing manual browser check"
          className="vault-surface mt-4 rounded-2xl border-[var(--slow)]/35"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
            <button
              type="button"
              onClick={() => setManualCheckOpen((v) => !v)}
              aria-expanded={manualCheckOpen}
              className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
            >
              <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--slow)]" aria-hidden="true" />
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="text-sm font-bold text-[var(--slow)]">
                  Needs manual check · {manualCheckEntries.length}
                </h2>
                {dueManualDomains.length > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--cyan)] tabular-nums">
                    · {dueManualDomains.length} probe due
                  </span>
                )}
              </div>
              <span className="ml-auto flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
                {manualCheckOpen ? (
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                )}
              </span>
            </button>

            <div className="flex flex-wrap items-center gap-1.5">
              {dueManualDomains.length > 0 && (
                <button
                  type="button"
                  disabled={store.isFetching}
                  onClick={() =>
                    store.startFetch(dueManualDomains, { bypassManualSkip: true })
                  }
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
          </div>

          {manualCheckOpen && (
            <div className="border-t border-[var(--border)] px-4 py-3">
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
            </div>
          )}
        </section>
      )}

      {/* Results: Rejected Accounts (Collapsible) */}
      <section aria-label="Not your account or unreachable" className="vault-surface mt-4 rounded-2xl">
        <button
          type="button"
          onClick={() => store.setShowRejectedSites(!store.showRejectedSites)}
          aria-expanded={store.showRejectedSites}
          className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-2">
            <h2 className="text-sm font-bold text-[var(--dead)]">
              Not your account or unreachable · {rejectedAccounts.length}
            </h2>
            {rejectedAccounts.length === 0 && (
              <span className="text-xs font-normal text-[var(--faint)]">
                · Rejected sites are not saved
              </span>
            )}
          </div>
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
            {store.showRejectedSites ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>
        {store.showRejectedSites && (
          <div className="border-t border-[var(--border)] px-4 py-3">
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
          </div>
        )}
      </section>

      <ResponsibleGamblingFooter savedCount={vaultState.mine.length} />
    </div>
  );
}

function OutgoingIpCard({
  info,
  transportMode,
  merchantCacheCount,
  disabled,
  onChangeTransportMode,
  onRefresh,
  onClearCache,
}: {
  info: EgressIpInfo;
  transportMode: FetchTransportMode;
  merchantCacheCount: number;
  disabled: boolean;
  onChangeTransportMode: (mode: FetchTransportMode) => void;
  onRefresh: () => void;
  onClearCache: () => void;
}) {
  const isDirect = transportMode === 'direct';

  const statusColor = info.isLoading
    ? 'text-[var(--cyan)]'
    : info.error
      ? 'text-[var(--dead)]'
      : isDirect && !info.isCloudOrHosting
        ? 'text-[var(--live)]'
        : info.isCloudOrHosting
          ? 'text-[var(--slow)]'
          : 'text-[var(--live)]';

  const dotColor = info.isLoading
    ? 'bg-[var(--cyan)]'
    : info.error
      ? 'bg-[var(--dead)]'
      : isDirect && !info.isCloudOrHosting
        ? 'bg-[var(--live)]'
        : info.isCloudOrHosting
          ? 'bg-[var(--slow)]'
          : 'bg-[var(--live)]';

  const badgeLabel = info.isLoading
    ? 'RESOLVING…'
    : info.error
      ? 'OFFLINE'
      : isDirect
        ? 'DIRECT · THIS DEVICE'
        : info.isCloudOrHosting
          ? 'SERVER · CLOUD IP'
          : 'SERVER · PROXY';

  const geoLine = info.isLoading
    ? isDirect
      ? 'Detecting this device’s Wi-Fi / mobile data IP…'
      : 'Querying server egress IP…'
    : [info.isp || (isDirect ? 'Local Device Network' : 'Direct Network'), info.asn, [info.city, info.countryCode].filter(Boolean).join(', ')]
        .filter(Boolean)
        .join(' · ');

  return (
    <section
      aria-label="Outgoing network info"
      className="vault-surface rounded-2xl p-3.5"
    >
      {/* Route Mode Toggle */}
      <div
        role="group"
        aria-label="Network route mode"
        className="mb-3 grid grid-cols-2 gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-1"
      >
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isDirect}
          onClick={() => onChangeTransportMode('direct')}
          className={`min-h-[38px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            isDirect
              ? 'bg-[var(--cyan)]/20 text-[var(--cyan)] ring-1 ring-[var(--cyan)]/50'
              : 'text-[var(--muted)] hover:text-[var(--fg)]'
          }`}
        >
          This device (Direct)
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!isDirect}
          onClick={() => onChangeTransportMode('server')}
          className={`min-h-[38px] cursor-pointer rounded-lg px-3 py-1.5 text-xs font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
            !isDirect
              ? 'bg-[var(--violet)]/25 text-[var(--fg)] ring-1 ring-[var(--violet)]/50'
              : 'text-[var(--muted)] hover:text-[var(--fg)]'
          }`}
        >
          Server proxy
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${dotColor}`} aria-hidden="true" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code text-sm font-extrabold text-[var(--fg)]">
                {info.isLoading ? 'Resolving IP…' : info.ip}
              </span>
              {!info.isLoading && info.pingMs > 0 && (
                <span className="font-mono-code rounded-md border border-[var(--border)] bg-[var(--panel2)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--cyan)]">
                  {info.pingMs} ms
                </span>
              )}
              <span
                className={`rounded-md border border-current/40 bg-current/10 px-1.5 py-0.5 text-[9px] font-extrabold ${statusColor}`}
              >
                {badgeLabel}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{geoLine}</p>
          </div>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={info.isLoading}
          aria-label="Refresh public IP"
          className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel2)] text-[var(--cyan)] hover:border-[var(--cyan)] disabled:opacity-50"
        >
          <RefreshCw className={`h-4 w-4 ${info.isLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
        </button>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[11px] text-[var(--fg)]">
          <Shield className="h-3.5 w-3.5 shrink-0 text-[var(--cyan)]" aria-hidden="true" />
          <span className="truncate font-semibold">
            {isDirect ? 'Uses your Wi-Fi / mobile data IP directly' : `Mask: ${info.activeMask}`}
          </span>
        </div>

        <button
          type="button"
          onClick={onClearCache}
          className="font-mono-code inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--cyan)] hover:border-[var(--cyan)]"
        >
          <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          IDs: {merchantCacheCount} · Clear
        </button>
      </div>
    </section>
  );
}

function WorkerTelemetryCard({
  telemetry,
  isFetching,
}: {
  telemetry: WorkerBatchTelemetry;
  isFetching: boolean;
}) {
  const [expanded, setExpanded] = useState(true);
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
        className="flex min-h-[48px] w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left"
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
        <div className="border-t border-[var(--border)] px-3.5 pb-3.5 pt-2.5">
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
