import { useMemo, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  History,
  Power,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import { HostVerdictState, SupervisorMode, WindowVerdictState } from '../types';

interface SupervisorPanelProps {
  store: VaultStore;
  contextLabel: 'Fetcher' | 'Bonuses' | 'Intel';
}

function windowVerdictTone(verdict: WindowVerdictState): string {
  switch (verdict) {
    case 'aborted':
      return 'text-[var(--dead)]';
    case 'paused':
    case 'backing_off':
      return 'text-[var(--slow)]';
    case 'nominal':
    default:
      return 'text-[var(--live)]';
  }
}

function hostVerdictTone(state: HostVerdictState): string {
  switch (state) {
    case 'challenged':
      return 'text-[var(--dead)]';
    case 'benched':
    case 'throttled':
    case 'soft_blocked':
      return 'text-[var(--slow)]';
    case 'degraded':
      return 'text-[var(--muted)]';
    case 'healthy':
    default:
      return 'text-[var(--live)]';
  }
}

function formatAdvisorLabel(status: string): string {
  switch (status) {
    case 'budget_exhausted':
      return 'advisor: budget exhausted';
    case 'offline':
      return 'advisor: offline';
    case 'advising':
      return 'advisor: advising';
    case 'ready':
      return 'advisor: ready';
    default:
      return 'advisor: standby';
  }
}

function formatProbeCountdown(nextProbeAt: number | null): string {
  if (!nextProbeAt) return '';
  const diffMs = nextProbeAt - Date.now();
  if (diffMs <= 0) return 'probe due';
  const mins = Math.ceil(diffMs / 60_000);
  if (mins < 60) return `probe in ${mins}m`;
  const hrs = Math.round(mins / 60);
  return `probe in ${hrs}h`;
}

export function SupervisorPanel({ store, contextLabel }: SupervisorPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string>('');

  const snap = store.supervisorSnapshot;
  const runs = store.supervisorRuns;
  const latestReport = snap.latestReport;

  const effectiveRunId = useMemo(() => {
    if (selectedRunId && runs.some((r) => r.runId === selectedRunId)) {
      return selectedRunId;
    }
    return runs.length > 0 ? runs[runs.length - 1].runId : '';
  }, [selectedRunId, runs]);

  const modeSummary =
    snap.mode === 'shadow'
      ? `Shadow (${snap.shadowRunsCompleted}/${snap.shadowRunsTarget})`
      : snap.mode === 'dry_run'
        ? 'Dry-run'
        : 'Active';

  const advisorText = formatAdvisorLabel(snap.advisorStatus);
  const successPct = Math.round(snap.successRate * 100);

  return (
    <section
      aria-label={`Fetch Supervisor (${contextLabel})`}
      className={`vault-surface rounded-2xl border ${
        snap.killSwitch
          ? 'border-[var(--dead)]/60'
          : snap.active
            ? 'border-[var(--cyan)]/55'
            : 'border-[var(--border)]'
      }`}
    >
      {/* Collapsible Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          className="flex min-h-[44px] min-w-0 flex-1 cursor-pointer items-center gap-2.5 text-left"
        >
          <Activity
            className={`h-4 w-4 shrink-0 ${
              snap.killSwitch
                ? 'text-[var(--dead)]'
                : snap.active
                  ? 'text-[var(--cyan)]'
                  : 'text-[var(--muted)]'
            }`}
            aria-hidden="true"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-xs font-extrabold tracking-wide text-[var(--fg)] uppercase">
                Fetch Supervisor
              </span>
              <span className="font-mono-code text-[11px] font-semibold text-[var(--muted)]">
                {modeSummary} · v{snap.policyVersion}
              </span>
              <span
                className={`font-mono-code text-[11px] font-bold uppercase ${windowVerdictTone(
                  snap.windowVerdict
                )}`}
              >
                · {snap.windowVerdict}
              </span>
              {snap.killSwitch && (
                <span className="font-mono-code text-[11px] font-extrabold text-[var(--dead)] uppercase">
                  · KILL SWITCH PINNED
                </span>
              )}
            </div>
            <div className="font-mono-code mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--muted)] tabular-nums">
              <span>{snap.transport}</span>
              <span>· {snap.workerCount}/4 workers</span>
              <span>· {snap.pacingFloorMs}ms floor</span>
              <span>· {advisorText}</span>
              <span>
                · ${snap.advisorCostUsd.toFixed(2)}/${snap.advisorBudgetCapUsd.toFixed(2)}
              </span>
            </div>
          </div>
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel2)] text-[var(--muted)]">
            {expanded ? (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>

        {/* Quick Kill Switch right in header for immediate emergency access */}
        <button
          type="button"
          onClick={store.toggleSupervisorKillSwitch}
          aria-pressed={snap.killSwitch}
          className={`inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
            snap.killSwitch
              ? 'border-[var(--dead)] bg-[var(--dead)]/15 text-[var(--dead)]'
              : 'border-[var(--border)] bg-[var(--panel2)] text-[var(--fg)] hover:border-[var(--dead)]/60 hover:text-[var(--dead)]'
          }`}
        >
          <Power className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{snap.killSwitch ? 'Kill switch ON' : 'Kill switch'}</span>
        </button>
      </div>

      {/* Expanded Control Plane */}
      {expanded && (
        <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
          {/* 1. Mode Switcher & Policy Versioning */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                Mode
              </span>
              <div
                role="group"
                aria-label="Supervisor operating mode"
                className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-0.5"
              >
                {(
                  [
                    { id: 'dry_run', label: 'Dry-run' },
                    { id: 'shadow', label: `Shadow (${snap.shadowRunsCompleted}/${snap.shadowRunsTarget})` },
                    { id: 'active', label: 'Active' },
                  ] as Array<{ id: SupervisorMode; label: string }>
                ).map((item) => {
                  const isCurrent = snap.mode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={isCurrent}
                      onClick={() => store.setSupervisorMode(item.id)}
                      className={`min-h-[36px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors ${
                        isCurrent
                          ? 'bg-[var(--cyan)]/20 text-[var(--cyan)]'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code text-[11px] text-[var(--muted)] tabular-nums">
                Policy v{snap.policyVersion} · Retry {snap.retryBudget} · Curve {snap.backoffCurve}×
              </span>
              <button
                type="button"
                disabled={!snap.canRollback}
                onClick={store.rollbackSupervisorPolicy}
                className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Rollback</span>
              </button>
            </div>
          </div>

          {/* 2. Live Run Telemetry Metrics */}
          <div className="grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-5">
            <div>
              <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                Sync Progress
              </div>
              <div className="font-mono-code mt-0.5 text-sm font-extrabold text-[var(--fg)] tabular-nums">
                {snap.totalSuccesses}/{snap.totalRequests}
                <span className="ml-1.5 text-[11px] font-semibold text-[var(--muted)]">
                  ({successPct}%)
                </span>
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                Queue · Speed
              </div>
              <div className="font-mono-code mt-0.5 text-sm font-extrabold text-[var(--cyan)] tabular-nums">
                {snap.queueDepth} · {snap.throughputPerSec.toFixed(1)}/s
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                Workers · Floor
              </div>
              <div className="font-mono-code mt-0.5 text-sm font-extrabold text-[var(--fg)] tabular-nums">
                {snap.workerCount}/4 · {snap.pacingFloorMs}ms
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                Throttle Streak
              </div>
              <div
                className={`font-mono-code mt-0.5 text-sm font-extrabold tabular-nums ${
                  snap.consecutiveThrottles > 0 ? 'text-[var(--slow)]' : 'text-[var(--live)]'
                }`}
              >
                {snap.consecutiveThrottles}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-bold tracking-wider text-[var(--faint)] uppercase">
                Advisor Spend
              </div>
              <div className="font-mono-code mt-0.5 text-sm font-extrabold text-[var(--fg)] tabular-nums">
                ${snap.advisorCostUsd.toFixed(2)}
                <span className="ml-1 text-[11px] font-semibold text-[var(--muted)]">
                  ({snap.advisorCalls} calls)
                </span>
              </div>
            </div>
          </div>

          {/* 3. Live Host Verdict Band */}
          <div className="px-4 py-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                Host Verdict Band ({snap.hosts.length})
              </h3>
              <span className="font-mono-code text-[11px] text-[var(--faint)]">
                Window {snap.windowId} · Ceilings: ≤4w · ≥60ms · ≤6×
              </span>
            </div>

            {snap.hosts.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--faint)]">
                No host telemetry yet in this session. Start a fetch, bonus load, or intel check to
                observe live host verdicts.
              </p>
            ) : (
              <div className="mt-2 max-h-44 divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel2)]">
                {snap.hosts.map((h) => {
                  const probeText = formatProbeCountdown(h.nextProbeAt);
                  return (
                    <div
                      key={h.host}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span
                          className={`font-mono-code text-[10px] font-extrabold uppercase ${hostVerdictTone(
                            h.state
                          )}`}
                        >
                          {h.state}
                        </span>
                        <span className="font-mono-code truncate font-semibold text-[var(--fg)]">
                          {h.host}
                        </span>
                      </div>
                      <div className="font-mono-code flex shrink-0 items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                        <span>
                          {h.totalSuccesses}/{h.totalRequests} ok
                        </span>
                        <span>· {h.cooldownMultiplier}×</span>
                        <span>· {h.avgLatencyMs}ms</span>
                        {probeText && <span className="text-[var(--slow)]">· {probeText}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 4. Action & Rationale Log */}
          <div className="px-4 py-3">
            <h3 className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
              Actions &amp; Rationale ({snap.recentDecisions.length})
            </h3>
            {snap.recentDecisions.length === 0 ? (
              <p className="mt-2 text-xs text-[var(--faint)]">
                No supervisor actions recorded yet. Every applied, shadowed, or auto-reverted action
                writes a rationale row here.
              </p>
            ) : (
              <div className="mt-2 max-h-48 divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel2)]">
                {snap.recentDecisions.map((d) => (
                  <div key={d.id} className="px-3 py-2 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-mono-code flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span className="font-bold text-[var(--cyan)]">{d.action}</span>
                        <span className="text-[var(--muted)]">on {d.host}</span>
                        <span className="text-[var(--faint)]">
                          · {d.source} · {d.outcome ?? (d.applied ? 'applied' : 'logged')}
                        </span>
                      </div>
                      <span className="font-mono-code text-[10px] text-[var(--faint)] tabular-nums">
                        {d.windowId}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--fg)]">
                      {d.rationale}
                    </p>
                    {d.shadowDiff && (
                      <p className="font-mono-code mt-0.5 text-[10px] text-[var(--slow)]">
                        Shadow diff: {d.shadowDiff}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. Post-Run Report & Buffer Replay */}
          <div className="grid gap-4 px-4 py-3 md:grid-cols-2">
            {/* Post-Run Report */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Last Post-Run Report
                </h3>
                {latestReport && (
                  <span className="font-mono-code text-[11px] text-[var(--muted)] tabular-nums">
                    {latestReport.runKind} · {Math.round(latestReport.successRate * 100)}% ok · $
                    {latestReport.advisorCostUsd.toFixed(2)} ({latestReport.advisorCalls} calls)
                  </span>
                )}
              </div>

              {!latestReport ? (
                <p className="mt-2 text-xs text-[var(--faint)]">
                  Complete a sync run to generate the top 3 tuning wins and recommended next-run
                  baseline.
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--panel2)]">
                    {latestReport.topWins.map((win, idx) => (
                      <div key={idx} className="px-3 py-2 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-[var(--fg)]">{win.title}</span>
                          <span className="font-mono-code text-[11px] font-bold text-[var(--live)]">
                            {win.impact}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--muted)]">{win.detail}</p>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-2">
                    <div className="font-mono-code text-[11px] text-[var(--fg)] tabular-nums">
                      Baseline: {latestReport.recommendedBaseline.workerCount}w ·{' '}
                      {latestReport.recommendedBaseline.pacingFloorMs}ms floor ·{' '}
                      {latestReport.recommendedBaseline.retryBudget} retries
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        store.applySupervisorBaseline(latestReport.recommendedBaseline)
                      }
                      className="min-h-[36px] cursor-pointer rounded-lg border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-3 py-1 text-xs font-bold text-[var(--cyan)] hover:bg-[var(--cyan)]/25"
                    >
                      Apply baseline
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Ring Buffer Replay */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <h3 className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  <History className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Ring Buffer Replay ({runs.length}/20 runs)</span>
                </h3>
              </div>

              {runs.length === 0 ? (
                <p className="mt-2 text-xs text-[var(--faint)]">
                  Ring buffer under <code className="font-mono-code">pokies_vault_supervisor_v1</code>{' '}
                  stores the last 20 runs for offline replay.
                </p>
              ) : (
                <div className="mt-2 space-y-2">
                  <div className="flex gap-2">
                    <label htmlFor={`supervisor-replay-${contextLabel}`} className="sr-only">
                      Select recorded run to replay
                    </label>
                    <select
                      id={`supervisor-replay-${contextLabel}`}
                      value={effectiveRunId}
                      onChange={(e) => setSelectedRunId(e.target.value)}
                      className="vault-input min-h-[40px] flex-1 rounded-xl px-2.5 py-1.5 text-xs"
                    >
                      {[...runs].reverse().map((r) => (
                        <option key={r.runId} value={r.runId}>
                          {r.runKind} · {r.transport} · {r.events.length} events · {r.finalVerdict}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!effectiveRunId}
                      onClick={() => store.replaySupervisorRun(effectiveRunId)}
                      className="min-h-[40px] shrink-0 cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-1.5 text-xs font-bold text-[var(--fg)] hover:border-[var(--cyan)]/50 disabled:opacity-45"
                    >
                      Replay
                    </button>
                  </div>

                  {store.supervisorReplay && (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-[var(--fg)]">
                          {store.supervisorReplay.matchedVerdict &&
                          store.supervisorReplay.matchedHostStates ? (
                            <ShieldCheck
                              className="h-4 w-4 text-[var(--live)]"
                              aria-hidden="true"
                            />
                          ) : (
                            <ShieldAlert
                              className="h-4 w-4 text-[var(--slow)]"
                              aria-hidden="true"
                            />
                          )}
                          <span>
                            Replay verified ({store.supervisorReplay.eventCount} events)
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={store.clearSupervisorReplay}
                          className="cursor-pointer text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--fg)]"
                        >
                          Dismiss
                        </button>
                      </div>
                      <p className="font-mono-code mt-1 text-[11px] text-[var(--muted)] tabular-nums">
                        Verdict: {store.supervisorReplay.replayedVerdict} (recorded:{' '}
                        {store.supervisorReplay.recordedVerdict}) · Decisions:{' '}
                        {store.supervisorReplay.replayedDecisionsCount}
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
