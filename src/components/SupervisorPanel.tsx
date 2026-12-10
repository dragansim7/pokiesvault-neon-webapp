import { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Gauge,
  History,
  Play,
  Power,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { VaultStore } from '../hooks/useVaultStore';
import { HostVerdictState, SupervisorMode, WindowVerdictState } from '../types';
import {
  DEFAULT_BASELINE_POLICY,
  PACING_FLOOR_PRESETS_MS,
  SUPERVISOR_CEILINGS,
  SupervisorDecisionLogEntry,
} from '../utils/supervisorPolicy';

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

function hostRowAccent(state: HostVerdictState): string {
  switch (state) {
    case 'challenged':
      return 'border-l-2 border-l-[var(--dead)] bg-[var(--dead)]/8';
    case 'throttled':
    case 'soft_blocked':
    case 'benched':
      return 'border-l-2 border-l-[var(--slow)] bg-[var(--slow)]/8';
    default:
      return '';
  }
}

function isPushbackDecision(d: SupervisorDecisionLogEntry): boolean {
  const text = `${d.action} ${d.rationale} ${d.outcome ?? ''}`.toLowerCase();
  return (
    d.outcome === 'reverted' ||
    d.outcome === 'blocked' ||
    d.source === 'revert' ||
    text.includes('429') ||
    text.includes('503') ||
    text.includes('throttle') ||
    text.includes('soft block') ||
    text.includes('soft-block') ||
    text.includes('challenge') ||
    text.includes('waf') ||
    text.includes('captcha') ||
    text.includes('suspend')
  );
}

function decisionRowAccent(d: SupervisorDecisionLogEntry): string {
  const text = `${d.rationale} ${d.outcome ?? ''}`.toLowerCase();
  if (d.outcome === 'blocked' || text.includes('challenge') || text.includes('waf') || text.includes('captcha')) {
    return 'border-l-2 border-l-[var(--dead)] bg-[var(--dead)]/8';
  }
  if (isPushbackDecision(d)) {
    return 'border-l-2 border-l-[var(--slow)] bg-[var(--slow)]/8';
  }
  if (d.action === 'set_pacing_floor_ms') {
    return 'border-l-2 border-l-[var(--cyan)] bg-[var(--cyan)]/5';
  }
  return '';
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

const PRESET_LABELS: Record<number, string> = {
  600: 'Baseline',
  500: 'Monitored',
  450: 'Fast',
};

export function SupervisorPanel({ store, contextLabel }: SupervisorPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [hostBandOpen, setHostBandOpen] = useState(true);
  const [actionsOpen, setActionsOpen] = useState(true);
  const [reportOpen, setReportOpen] = useState(true);
  const [replayOpen, setReplayOpen] = useState(false);
  const [selectedRunId, setSelectedRunId] = useState<string>('');

  const snap = store.supervisorSnapshot;
  const runs = store.supervisorRuns;
  const latestReport = snap.latestReport;
  const isRunBusy = store.isFetching || store.isBonusLoading || store.isIntelChecking;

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

  // Host verdict summary counts for compact collapsed headers
  const hostCounts = useMemo(() => {
    let healthy = 0;
    let throttledOrSoft = 0;
    let challenged = 0;
    let benched = 0;
    for (const h of snap.hosts) {
      if (h.state === 'healthy') healthy += 1;
      else if (h.state === 'challenged') challenged += 1;
      else if (h.state === 'benched') benched += 1;
      else if (h.state === 'throttled' || h.state === 'soft_blocked') throttledOrSoft += 1;
    }
    return { healthy, throttledOrSoft, challenged, benched };
  }, [snap.hosts]);

  const decisionCounts = useMemo(() => {
    let applied = 0;
    let pushbackOrReverts = 0;
    for (const d of snap.recentDecisions) {
      if (d.applied) applied += 1;
      if (isPushbackDecision(d)) pushbackOrReverts += 1;
    }
    return { applied, pushbackOrReverts };
  }, [snap.recentDecisions]);

  // Targeted re-check subsets (due probes & challenged/manual-check hosts)
  const { dueProbeHosts, flaggedHosts } = useMemo(() => {
    const now = Date.now();
    const due: string[] = [];
    const flaggedSet = new Set<string>();
    for (const [domain, flag] of Object.entries(store.manualCheckDomains)) {
      flaggedSet.add(domain);
      if (flag.nextProbeAt && flag.nextProbeAt <= now) {
        due.push(domain);
      }
    }
    for (const h of snap.hosts) {
      if (h.state === 'challenged' || h.state === 'benched') {
        flaggedSet.add(h.host);
        if (h.nextProbeAt && h.nextProbeAt <= now && !due.includes(h.host)) {
          due.push(h.host);
        }
      }
    }
    return {
      dueProbeHosts: due.sort((a, b) => a.localeCompare(b)),
      flaggedHosts: Array.from(flaggedSet).sort((a, b) => a.localeCompare(b)),
    };
  }, [store.manualCheckDomains, snap.hosts]);

  const runTargetedRecheck = (targets: string[]) => {
    if (targets.length === 0 || isRunBusy) return;
    if (contextLabel === 'Fetcher') {
      store.startFetch(targets, { bypassManualSkip: true });
    } else if (contextLabel === 'Bonuses') {
      store.loadBonuses(targets, { force: true });
    } else {
      store.runIntelCheck(targets);
    }
  };

  const floorPostureLabel =
    snap.pacingFloorMs === DEFAULT_BASELINE_POLICY.pacingFloorMs
      ? 'Baseline'
      : snap.pacingFloorMs < DEFAULT_BASELINE_POLICY.pacingFloorMs
        ? 'Monitored speedup'
        : 'Conservative';

  const latestRunSummary =
    runs.length > 0
      ? `${runs[runs.length - 1].runKind} · ${runs[runs.length - 1].finalVerdict}`
      : 'Empty';

  return (
    <section
      aria-label={`Fetch Supervisor (${contextLabel})`}
      className={`vault-surface rounded-2xl border ${
        snap.killSwitch
          ? 'border-[var(--dead)]/60'
          : snap.pushbackDetected
            ? 'border-[var(--slow)]/65'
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
                : snap.pushbackDetected
                  ? 'text-[var(--slow)]'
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
              {snap.pushbackDetected && (
                <span className="font-mono-code text-[11px] font-extrabold text-[var(--slow)] uppercase">
                  · PUSHBACK ({snap.totalThrottles} 429/503 · {snap.totalSoftBlocks} soft ·{' '}
                  {snap.totalChallenges} chal)
                </span>
              )}
              {snap.killSwitch && (
                <span className="font-mono-code text-[11px] font-extrabold text-[var(--dead)] uppercase">
                  · KILL SWITCH PINNED
                </span>
              )}
            </div>
            <div className="font-mono-code mt-0.5 flex flex-wrap items-center gap-x-2 text-[11px] text-[var(--muted)] tabular-nums">
              <span>{snap.transport}</span>
              <span>· {snap.workerCount}/4 workers</span>
              <span
                className={
                  snap.pacingFloorMs < DEFAULT_BASELINE_POLICY.pacingFloorMs
                    ? 'font-bold text-[var(--cyan)]'
                    : ''
                }
              >
                · {snap.pacingFloorMs}ms floor
              </span>
              <span>· {advisorText}</span>
              <span>
                · ${snap.advisorCostUsd.toFixed(2)}/${snap.advisorBudgetCapUsd.toFixed(2)}
              </span>
              {flaggedHosts.length > 0 && (
                <span className="text-[var(--slow)]">
                  · {dueProbeHosts.length} due / {flaggedHosts.length} flagged
                </span>
              )}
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

          {/* 1b. Active Workers & Conservative Reversible Pacing Floor Tuning */}
          <div className="space-y-3 px-4 py-3">
            {/* Active Workers Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Activity className="h-3.5 w-3.5 shrink-0 text-[var(--cyan)]" aria-hidden="true" />
                <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Active Workers
                </span>
                <span className="font-mono-code text-xs font-extrabold text-[var(--fg)] tabular-nums">
                  {snap.workerCount}/4
                </span>
                <span className="font-mono-code text-[11px] font-semibold text-[var(--cyan)]">
                  · W#1{snap.workerCount > 1 ? `–W#${snap.workerCount}` : ''} enabled
                </span>
              </div>

              <div
                role="group"
                aria-label="Active worker count"
                className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-0.5"
              >
                {[1, 2, 3, 4].map((count) => {
                  const isActive = snap.workerCount === count;
                  const blockedByChallenge =
                    count > snap.workerCount && snap.newChallengedHosts.length > 0;
                  return (
                    <button
                      key={count}
                      type="button"
                      disabled={snap.killSwitch || blockedByChallenge}
                      aria-pressed={isActive}
                      onClick={() =>
                        store.setSupervisorWorkerCount(
                          count,
                          `Manual worker dial: set ${count}/4 active workers (W#1${count > 1 ? `–W#${count}` : ''})`
                        )
                      }
                      className={`font-mono-code min-h-[36px] cursor-pointer rounded-lg px-3 py-1 text-[11px] font-bold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                        isActive
                          ? 'bg-[var(--cyan)]/20 text-[var(--cyan)]'
                          : 'text-[var(--muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {count}w{count === DEFAULT_BASELINE_POLICY.workerCount ? ' · Default' : ''}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Pacing Floor Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <Gauge className="h-3.5 w-3.5 shrink-0 text-[var(--cyan)]" aria-hidden="true" />
                <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Pacing Floor
                </span>
                <span className="font-mono-code text-xs font-extrabold text-[var(--fg)] tabular-nums">
                  {snap.pacingFloorMs} ms
                </span>
                <span
                  className={`font-mono-code text-[11px] font-semibold ${
                    snap.pacingFloorMs < DEFAULT_BASELINE_POLICY.pacingFloorMs
                      ? 'text-[var(--cyan)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  · {floorPostureLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <div
                  role="group"
                  aria-label="Pacing floor presets"
                  className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--panel2)] p-0.5"
                >
                  {PACING_FLOOR_PRESETS_MS.map((presetMs) => {
                    const isActive = snap.pacingFloorMs === presetMs;
                    return (
                      <button
                        key={presetMs}
                        type="button"
                        disabled={snap.killSwitch}
                        aria-pressed={isActive}
                        onClick={() =>
                          store.setSupervisorPacingFloor(
                            presetMs,
                            `Selected ${presetMs}ms (${PRESET_LABELS[presetMs]}) pacing floor preset`
                          )
                        }
                        className={`font-mono-code min-h-[36px] cursor-pointer rounded-lg px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                          isActive
                            ? 'bg-[var(--cyan)]/20 text-[var(--cyan)]'
                            : 'text-[var(--muted)] hover:text-[var(--fg)]'
                        }`}
                      >
                        {presetMs} ms · {PRESET_LABELS[presetMs]}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={
                    snap.killSwitch ||
                    snap.pacingFloorMs <= SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS
                  }
                  onClick={() =>
                    store.setSupervisorPacingFloor(
                      Math.max(
                        SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
                        snap.pacingFloorMs - 50
                      ),
                      `Stepped pacing floor down by 50ms (${snap.pacingFloorMs}ms → ${Math.max(
                        SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
                        snap.pacingFloorMs - 50
                      )}ms)`
                    )
                  }
                  aria-label="Decrease pacing floor by 50 ms"
                  className="font-mono-code min-h-[36px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1 text-[11px] font-bold text-[var(--fg)] tabular-nums hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  −50 ms
                </button>
                <button
                  type="button"
                  disabled={
                    snap.killSwitch ||
                    snap.pacingFloorMs >= SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
                  }
                  onClick={() =>
                    store.setSupervisorPacingFloor(
                      Math.min(
                        SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS,
                        snap.pacingFloorMs + 50
                      ),
                      `Stepped pacing floor up by 50ms (${snap.pacingFloorMs}ms → ${Math.min(
                        SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS,
                        snap.pacingFloorMs + 50
                      )}ms)`
                    )
                  }
                  aria-label="Increase pacing floor by 50 ms"
                  className="font-mono-code min-h-[36px] cursor-pointer rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-2.5 py-1 text-[11px] font-bold text-[var(--fg)] tabular-nums hover:border-[var(--cyan)]/50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  +50 ms
                </button>
              </div>
            </div>

            <p className="text-[11px] text-[var(--faint)]">
              {snap.killSwitch
                ? 'Kill switch engaged: workers, pacing floor, and host policies are pinned until released.'
                : 'Default baseline: 3 workers (W#1–W#3 active) · 600 ms floor · Retry 2 · Curve 2×. All worker & floor changes are versioned for one-click Rollback (≤4w, ≥60 ms ceiling).'}
            </p>
          </div>

          {/* 1c. Pushback Detection Alert Banner */}
          {snap.pushbackDetected && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 bg-[var(--slow)]/10 px-4 py-2.5"
            >
              <div className="flex min-w-0 items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[var(--slow)]"
                  aria-hidden="true"
                />
                <div className="min-w-0">
                  <div className="font-mono-code text-xs font-extrabold text-[var(--slow)] tabular-nums">
                    Pushback detected · Streak {snap.consecutiveThrottles} · 429/503:{' '}
                    {snap.totalThrottles} · Soft blocks: {snap.totalSoftBlocks} · Challenged:{' '}
                    {snap.totalChallenges}
                  </div>
                  {snap.newChallengedHosts.length > 0 && (
                    <div className="font-mono-code mt-0.5 truncate text-[11px] text-[var(--dead)]">
                      Challenged hosts: {snap.newChallengedHosts.slice(0, 6).join(', ')}
                      {snap.newChallengedHosts.length > 6
                        ? ` +${snap.newChallengedHosts.length - 6} more`
                        : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {snap.pacingFloorMs < DEFAULT_BASELINE_POLICY.pacingFloorMs && !snap.killSwitch && (
                  <button
                    type="button"
                    onClick={() =>
                      store.setSupervisorPacingFloor(
                        DEFAULT_BASELINE_POLICY.pacingFloorMs,
                        'Restored 600ms baseline after pushback detected'
                      )
                    }
                    className="min-h-[36px] cursor-pointer rounded-xl border border-[var(--slow)]/60 bg-[var(--panel2)] px-3 py-1.5 text-xs font-bold text-[var(--slow)] hover:bg-[var(--slow)]/15"
                  >
                    Restore 600 ms
                  </button>
                )}
                {snap.canRollback && (
                  <button
                    type="button"
                    onClick={store.rollbackSupervisorPolicy}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel2)] px-3 py-1.5 text-xs font-semibold text-[var(--fg)] hover:border-[var(--cyan)]/50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Rollback</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 1d. Targeted Re-Check Strip (Due Probes & Challenged / Skipped Hosts) */}
          {flaggedHosts.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
              <div className="min-w-0">
                <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Targeted Re-Check ({contextLabel})
                </span>
                <span className="font-mono-code ml-2 text-[11px] text-[var(--slow)] tabular-nums">
                  {dueProbeHosts.length} probe due · {flaggedHosts.length} challenged / skipped
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {dueProbeHosts.length > 0 && (
                  <button
                    type="button"
                    disabled={isRunBusy}
                    onClick={() => runTargetedRecheck(dueProbeHosts)}
                    className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--cyan)]/50 bg-[var(--cyan)]/15 px-3 py-1.5 text-xs font-bold text-[var(--cyan)] hover:bg-[var(--cyan)]/25 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Play className="h-3 w-3" aria-hidden="true" />
                    <span>Re-check due probes ({dueProbeHosts.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={isRunBusy}
                  onClick={() => runTargetedRecheck(flaggedHosts)}
                  className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--slow)]/50 bg-[var(--panel2)] px-3 py-1.5 text-xs font-bold text-[var(--slow)] hover:bg-[var(--slow)]/10 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  <span>Re-check challenged / skipped ({flaggedHosts.length})</span>
                </button>
              </div>
            </div>
          )}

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
                  snap.consecutiveThrottles >= 2 || snap.totalChallenges > 0
                    ? 'text-[var(--dead)]'
                    : snap.consecutiveThrottles > 0 ||
                        snap.totalThrottles > 0 ||
                        snap.totalSoftBlocks > 0
                      ? 'text-[var(--slow)]'
                      : 'text-[var(--live)]'
                }`}
              >
                {snap.consecutiveThrottles}
                {snap.pushbackDetected && (
                  <span className="ml-1.5 text-[10px] font-semibold">
                    ({snap.totalThrottles}t/{snap.totalSoftBlocks}s/{snap.totalChallenges}c)
                  </span>
                )}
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

          {/* 3. Collapsible Live Host Verdict Band */}
          <div className="px-4 py-2.5">
            <button
              type="button"
              onClick={() => setHostBandOpen((v) => !v)}
              aria-expanded={hostBandOpen}
              className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 text-left"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Host Verdict Band ({snap.hosts.length})
                </span>
                <span className="font-mono-code text-[11px] text-[var(--faint)] tabular-nums">
                  · {hostCounts.healthy} healthy
                </span>
                {hostCounts.throttledOrSoft > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--slow)] tabular-nums">
                    · {hostCounts.throttledOrSoft} throttled/soft
                  </span>
                )}
                {hostCounts.challenged > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--dead)] tabular-nums">
                    · {hostCounts.challenged} challenged
                  </span>
                )}
                {hostCounts.benched > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--slow)] tabular-nums">
                    · {hostCounts.benched} benched
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="font-mono-code hidden text-[11px] text-[var(--faint)] sm:inline">
                  Window {snap.windowId} · ≤4w · ≥60ms · ≤6×
                </span>
                {hostBandOpen ? (
                  <ChevronUp className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                )}
              </div>
            </button>

            {hostBandOpen && (
              snap.hosts.length === 0 ? (
                <p className="mt-2 pb-1 text-xs text-[var(--faint)]">
                  No host telemetry yet in this session. Start a fetch, bonus load, or intel check to
                  observe live host verdicts.
                </p>
              ) : (
                <div className="mt-2 mb-1 max-h-48 divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel2)]">
                  {snap.hosts.map((h) => {
                    const probeText = formatProbeCountdown(h.nextProbeAt);
                    const canSingleProbe =
                      h.state === 'challenged' ||
                      h.state === 'benched' ||
                      h.state === 'throttled' ||
                      h.state === 'soft_blocked';
                    return (
                      <div
                        key={h.host}
                        className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 text-xs ${hostRowAccent(
                          h.state
                        )}`}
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
                          {h.lastStatusClass === '429' || h.lastStatusClass === '5xx' ? (
                            <span className="font-mono-code text-[10px] font-extrabold text-[var(--dead)]">
                              HTTP {h.lastStatusClass}
                            </span>
                          ) : null}
                        </div>
                        <div className="font-mono-code flex shrink-0 items-center gap-2 text-[11px] text-[var(--muted)] tabular-nums">
                          <span>
                            {h.totalSuccesses}/{h.totalRequests} ok
                          </span>
                          <span>· {h.cooldownMultiplier}×</span>
                          <span>· {h.avgLatencyMs}ms</span>
                          {probeText && (
                            <span
                              className={
                                probeText === 'probe due'
                                  ? 'font-bold text-[var(--cyan)]'
                                  : 'text-[var(--slow)]'
                              }
                            >
                              · {probeText}
                            </span>
                          )}
                          {canSingleProbe && (
                            <button
                              type="button"
                              disabled={isRunBusy}
                              onClick={() => runTargetedRecheck([h.host])}
                              aria-label={`Re-check ${h.host}`}
                              className="ml-1 cursor-pointer rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10px] font-bold text-[var(--cyan)] hover:border-[var(--cyan)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              Probe
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            )}
          </div>

          {/* 4. Collapsible Action & Rationale Log */}
          <div className="px-4 py-2.5">
            <button
              type="button"
              onClick={() => setActionsOpen((v) => !v)}
              aria-expanded={actionsOpen}
              className="flex min-h-[40px] w-full cursor-pointer items-center justify-between gap-2 text-left"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                  Actions &amp; Rationale ({snap.recentDecisions.length})
                </span>
                <span className="font-mono-code text-[11px] text-[var(--faint)] tabular-nums">
                  · {decisionCounts.applied} applied
                </span>
                {decisionCounts.pushbackOrReverts > 0 && (
                  <span className="font-mono-code text-[11px] font-bold text-[var(--slow)] tabular-nums">
                    · {decisionCounts.pushbackOrReverts} pushback/guardrail
                  </span>
                )}
              </div>
              {actionsOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
              )}
            </button>

            {actionsOpen && (
              snap.recentDecisions.length === 0 ? (
                <p className="mt-2 pb-1 text-xs text-[var(--faint)]">
                  No supervisor actions recorded yet. Every applied, shadowed, or auto-reverted action
                  writes a rationale row here.
                </p>
              ) : (
                <div className="mt-2 mb-1 max-h-48 divide-y divide-[var(--border)] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--panel2)]">
                  {snap.recentDecisions.map((d) => (
                    <div key={d.id} className={`px-3 py-2 text-xs ${decisionRowAccent(d)}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono-code flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span
                            className={`font-bold ${
                              isPushbackDecision(d) ? 'text-[var(--slow)]' : 'text-[var(--cyan)]'
                            }`}
                          >
                            {d.action}
                          </span>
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
              )
            )}
          </div>

          {/* 5. Collapsible Post-Run Report & Collapsible Ring Buffer Replay */}
          <div className="grid gap-4 px-4 py-3 md:grid-cols-2">
            {/* Post-Run Report */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)]/40 px-3 py-2">
              <button
                type="button"
                onClick={() => setReportOpen((v) => !v)}
                aria-expanded={reportOpen}
                className="flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                    Last Post-Run Report
                  </div>
                  <div className="font-mono-code mt-0.5 truncate text-[11px] text-[var(--faint)] tabular-nums">
                    {latestReport
                      ? `${latestReport.runKind} · ${Math.round(latestReport.successRate * 100)}% ok · ${latestReport.recommendedBaseline.workerCount}w / ${latestReport.recommendedBaseline.pacingFloorMs}ms`
                      : 'No completed run yet'}
                  </div>
                </div>
                {reportOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                )}
              </button>

              {reportOpen && (
                !latestReport ? (
                  <p className="mt-2 pb-1 text-xs text-[var(--faint)]">
                    Complete a sync run to generate the top 3 tuning wins and recommended next-run
                    baseline.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2 pb-1">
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
                )
              )}
            </div>

            {/* Ring Buffer Replay */}
            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel2)]/40 px-3 py-2">
              <button
                type="button"
                onClick={() => setReplayOpen((v) => !v)}
                aria-expanded={replayOpen}
                className="flex min-h-[38px] w-full cursor-pointer items-center justify-between gap-2 text-left"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold tracking-wider text-[var(--muted)] uppercase">
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Ring Buffer Replay ({runs.length}/20 runs)</span>
                  </div>
                  <div className="font-mono-code mt-0.5 truncate text-[11px] text-[var(--faint)] tabular-nums">
                    Latest: {latestRunSummary}
                  </div>
                </div>
                {replayOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                )}
              </button>

              {replayOpen && (
                runs.length === 0 ? (
                  <p className="mt-2 pb-1 text-xs text-[var(--faint)]">
                    Ring buffer under <code className="font-mono-code">pokies_vault_supervisor_v1</code>{' '}
                    stores the last 20 runs for offline replay.
                  </p>
                ) : (
                  <div className="mt-2 space-y-2 pb-1">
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
                )
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
