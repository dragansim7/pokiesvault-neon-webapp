import {
  AdvisorStatus,
  FetchTransportMode,
  HostVerdictState,
  ManualCheckFlag,
  SupervisorActionParams,
  SupervisorActionType,
  SupervisorDecision,
  SupervisorMode,
  SupervisorProposedHostAction,
  SupervisorRunKind,
  WindowVerdictState,
} from '../types';
import { recordManualCheckFlag } from './fetchReliability';
import {
  appendRunToRingBuffer,
  clampNumber,
  clonePolicy,
  createDefaultHostOverride,
  createDefaultRingBuffer,
  HostPolicyOverride,
  isActionAllowedForTransport,
  pushPolicyVersion,
  rollbackPolicyVersion,
  SUPERVISOR_CEILINGS,
  SupervisorDecisionLogEntry,
  SupervisorObservationEvent,
  SupervisorPolicy,
  SupervisorPostRunReport,
  SupervisorRingBuffer,
  SupervisorRunRecord,
  SupervisorTuningWin,
  SupervisorWindowSummary,
  validateAndClampDecision,
} from './supervisorPolicy';
import { normalizeDomain } from './vaultLogic';

export interface SupervisorHostMetrics {
  host: string;
  state: HostVerdictState;
  requestTimestamps: number[];
  lastGapActualMs: number | null;
  lastGapFloorMs: number;
  lastStatusClass: SupervisorObservationEvent['statusClass'] | null;
  lastRetryAfterMs: number | null;
  avgLatencyMs: number;
  lastCompletenessRatio: number;
  lastPayloadValid: boolean;
  totalRequests: number;
  totalSuccesses: number;
  consecutiveFailures: number;
  consecutiveSoftFailures: number;
  consecutiveThrottles: number;
  throttleRung: number; // 0 = clean, 1 = x2, 2 = x4, 3 = suspended
  softBlockCount: number;
  lastSuccessAt: number | null;
  flaggedCount: number;
  lastProbeAt: number | null;
  nextProbeAt: number | null;
  cooldownMultiplier: number;
  pacingFloorMs: number;
  suspendedForRun: boolean;
  deferredCount: number;
  quarantinedEndpoints: string[];
  changeTimestamps: number[];
}

export interface PendingActionVerification {
  decisionId: string;
  host: string;
  action: SupervisorActionType;
  expiresAtWindowIndex: number;
  previousValue: {
    workerCount?: number;
    cooldownMultiplier?: number;
    pacingFloorMs?: number;
    serverConcurrency?: number;
    backoffCurve?: number;
    retryBudget?: number;
  };
  baselineMetrics: {
    throttleRate: number;
    softBlockRate: number;
    successPerRequest: number;
  };
}

export interface ServerPolicySyncCommand {
  host: string;
  action: SupervisorActionType;
  params: SupervisorActionParams;
  resetAll?: boolean;
  baselinePolicy?: {
    pacingFloorMs: number;
    backoffCurve: number;
    retryBudget: number;
  };
}

export interface ObservationDirective {
  hostState: HostVerdictState;
  windowVerdict: WindowVerdictState;
  cooldownMultiplier: number;
  shouldSuspendHost: boolean;
  shouldDeferHost: boolean;
  manualCheckFlag?: ManualCheckFlag;
  clearManualCheck?: boolean;
  serverSyncCommands: ServerPolicySyncCommand[];
  appliedDecisions: SupervisorDecisionLogEntry[];
}

export interface SupervisorLiveSnapshot {
  active: boolean;
  runId: string | null;
  runKind: SupervisorRunKind | null;
  transport: FetchTransportMode;
  mode: SupervisorMode;
  shadowRunsCompleted: number;
  shadowRunsTarget: number;
  killSwitch: boolean;
  windowId: string;
  windowIndex: number;
  windowVerdict: WindowVerdictState;
  policyVersion: number;
  canRollback: boolean;
  workerCount: number;
  pacingFloorMs: number;
  backoffCurve: number;
  retryBudget: number;
  advisorStatus: AdvisorStatus;
  advisorCostUsd: number;
  advisorBudgetCapUsd: number;
  advisorCalls: number;
  queueDepth: number;
  totalRequests: number;
  totalSuccesses: number;
  successRate: number;
  successPerRequest: number;
  throughputPerSec: number;
  consecutiveThrottles: number;
  totalThrottles: number;
  totalSoftBlocks: number;
  totalChallenges: number;
  newChallengedHosts: string[];
  pushbackDetected: boolean;
  phaseDwellMs: Record<string, number>;
  hosts: SupervisorHostMetrics[];
  recentDecisions: SupervisorDecisionLogEntry[];
  latestReport: SupervisorPostRunReport | null;
  historyCount: number;
}

export interface AdvisorEligibility {
  eligible: boolean;
  reason?: string;
  thinkingLevel: 'MEDIUM' | 'HIGH';
  remainingBudgetUsd: number;
}

export interface ReplayVerificationResult {
  runId: string;
  eventCount: number;
  replayedVerdict: WindowVerdictState;
  recordedVerdict: WindowVerdictState;
  replayedHostStates: Record<string, HostVerdictState>;
  recordedHostStates: Record<string, HostVerdictState>;
  replayedDecisionsCount: number;
  matchedVerdict: boolean;
  matchedHostStates: boolean;
}

export class FetchSupervisor {
  private buffer: SupervisorRingBuffer;
  private nowFn: () => number;

  private activeRun: SupervisorRunRecord | null = null;
  private hostMap = new Map<string, SupervisorHostMetrics>();
  private pendingVerifications: PendingActionVerification[] = [];
  private activeWindowIndex = 0;
  private activeWindowStartTs = 0;
  private activeWindowStats = {
    requests: 0,
    successes: 0,
    throttles: 0,
    softBlocks: 0,
    challenges: 0,
    errors: 0,
    latencySumMs: 0,
    changesApplied: 0,
    softBlockedHosts: new Set<string>(),
    challengedInWindow: false,
  };

  private queueDepth = 0;
  private totalRequests = 0;
  private totalSuccesses = 0;
  private totalThrottles = 0;
  private totalSoftBlocks = 0;
  private totalChallenges = 0;
  private consecutiveThrottles = 0;
  private phaseDwellMs: Record<string, number> = {};
  private windowVerdict: WindowVerdictState = 'nominal';
  private activeProbeHost: string | null = null;
  private softBlockHalvedConcurrency = false;

  private advisorStatus: AdvisorStatus = 'idle';
  private lastAdvisorCallAt = 0;
  private advisorCalls = 0;
  private advisorCostUsd = 0;
  private decisionSeq = 0;
  private onPersist?: (buffer: SupervisorRingBuffer) => void;

  constructor(options?: {
    initialBuffer?: SupervisorRingBuffer;
    nowFn?: () => number;
    onPersist?: (buffer: SupervisorRingBuffer) => void;
  }) {
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.buffer = options?.initialBuffer ?? createDefaultRingBuffer(this.nowFn());
    this.onPersist = options?.onPersist;
  }

  getBuffer(): SupervisorRingBuffer {
    return this.buffer;
  }

  getPolicy(): SupervisorPolicy {
    return this.buffer.killSwitch ? this.buffer.pinnedGoodPolicy : this.buffer.currentPolicy;
  }

  getMode(): SupervisorMode {
    return this.buffer.mode;
  }

  isKillSwitchActive(): boolean {
    return this.buffer.killSwitch;
  }

  setMode(mode: SupervisorMode): void {
    this.buffer = { ...this.buffer, mode };
    if (this.activeRun) {
      this.activeRun.mode = mode;
    }
    this.persist();
  }

  setAdvisorStatus(status: AdvisorStatus): void {
    this.advisorStatus = status;
  }

  toggleKillSwitch(active?: boolean): ServerPolicySyncCommand[] {
    const next = active ?? !this.buffer.killSwitch;
    const now = this.nowFn();
    this.buffer = {
      ...this.buffer,
      killSwitch: next,
    };
    const commands: ServerPolicySyncCommand[] = [];

    if (next) {
      const pinned = clonePolicy(this.buffer.pinnedGoodPolicy);
      this.buffer.currentPolicy = clonePolicy(pinned);
      this.pendingVerifications = [];
      for (const h of this.hostMap.values()) {
        h.cooldownMultiplier = 1;
        h.pacingFloorMs = pinned.pacingFloorMs;
        h.suspendedForRun = false;
      }
      if (this.activeRun) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: '*',
          action: 'set_worker_count',
          proposedParams: { workerCount: pinned.workerCount },
          appliedParams: { workerCount: pinned.workerCount },
          applied: true,
          expectedEffect: 'Pin last-known-good baseline policy',
          rationale: `Kill switch engaged — pinned policy v${pinned.version} (${pinned.workerCount} workers, ${pinned.pacingFloorMs}ms floor)`,
          outcome: 'improved',
        });
      }
      commands.push({
        host: '*',
        action: 'set_pacing_floor_ms',
        params: { pacingFloorMs: pinned.pacingFloorMs },
        resetAll: true,
        baselinePolicy: {
          pacingFloorMs: pinned.pacingFloorMs,
          backoffCurve: pinned.backoffCurve,
          retryBudget: pinned.retryBudget,
        },
      });
    } else if (this.activeRun) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: '*',
        action: 'set_worker_count',
        proposedParams: { workerCount: this.buffer.currentPolicy.workerCount },
        appliedParams: { workerCount: this.buffer.currentPolicy.workerCount },
        applied: true,
        expectedEffect: 'Resume adaptive steering',
        rationale: 'Kill switch released — supervisor steering resumed',
        outcome: 'improved',
      });
    }
    this.persist();
    return commands;
  }

  rollbackPolicy(targetVersion?: number): boolean {
    const rolled = rollbackPolicyVersion(this.buffer, targetVersion, this.nowFn());
    if (!rolled) return false;
    this.buffer = {
      ...this.buffer,
      currentPolicy: clonePolicy(rolled),
      pinnedGoodPolicy: clonePolicy(rolled),
    };
    this.pendingVerifications = [];
    for (const h of this.hostMap.values()) {
      h.pacingFloorMs = rolled.pacingFloorMs;
    }
    if (this.activeRun) {
      this.recordDecision({
        ts: this.nowFn(),
        source: 'guardrail',
        host: '*',
        action: 'set_pacing_floor_ms',
        proposedParams: { pacingFloorMs: rolled.pacingFloorMs },
        appliedParams: { pacingFloorMs: rolled.pacingFloorMs },
        applied: true,
        expectedEffect: `Restore policy v${rolled.version}`,
        rationale: `Rolled back to policy v${rolled.version} (${rolled.workerCount}w · ${rolled.pacingFloorMs}ms floor · retry ${rolled.retryBudget} · curve ${rolled.backoffCurve}×)`,
        outcome: 'reverted',
      });
    }
    this.persist();
    return true;
  }

  setPacingFloorMs(
    nextFloorMs: number,
    reason?: string
  ): { applied: boolean; blockedByKillSwitch?: boolean; commands: ServerPolicySyncCommand[] } {
    const now = this.nowFn();
    const clamped = clampNumber(
      Math.round(nextFloorMs),
      SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
      SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
    );

    if (this.buffer.killSwitch) {
      if (this.activeRun) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: '*',
          action: 'set_pacing_floor_ms',
          proposedParams: { pacingFloorMs: clamped },
          appliedParams: null,
          applied: false,
          expectedEffect: `Adjust pacing floor to ${clamped}ms`,
          rationale: `Blocked pacing floor change (${clamped}ms): kill switch pins policy v${this.buffer.pinnedGoodPolicy.version}`,
          outcome: 'blocked',
        });
      }
      return { applied: false, blockedByKillSwitch: true, commands: [] };
    }

    const prevFloorMs = this.buffer.currentPolicy.pacingFloorMs;
    if (clamped === prevFloorMs) {
      return { applied: false, commands: [] };
    }

    const next = clonePolicy(this.buffer.currentPolicy);
    next.pacingFloorMs = clamped;
    next.baseCooldownMs = clamped;
    const label =
      reason ||
      (clamped < prevFloorMs
        ? `Manual speedup tuning: pacing floor ${prevFloorMs}ms → ${clamped}ms`
        : `Manual conservative tuning: pacing floor ${prevFloorMs}ms → ${clamped}ms`);

    pushPolicyVersion(this.buffer, next, label, now);

    for (const h of this.hostMap.values()) {
      if (h.state === 'throttled' || h.state === 'soft_blocked') {
        h.pacingFloorMs = Math.max(h.pacingFloorMs, clamped);
      } else {
        h.pacingFloorMs = clamped;
      }
    }

    if (this.activeRun) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: '*',
        action: 'set_pacing_floor_ms',
        proposedParams: { pacingFloorMs: clamped },
        appliedParams: { pacingFloorMs: clamped },
        applied: true,
        expectedEffect:
          clamped < prevFloorMs
            ? 'Careful monitored speedup (reversible via Rollback)'
            : 'Restore safer conservative pacing floor',
        rationale: label,
        outcome: 'pending',
      });
    }

    this.persist();
    return {
      applied: true,
      commands: [
        {
          host: '*',
          action: 'set_pacing_floor_ms',
          params: { pacingFloorMs: clamped },
        },
      ],
    };
  }

  setWorkerCount(
    nextWorkers: number,
    reason?: string
  ): { applied: boolean; blockedByKillSwitch?: boolean; blockedByChallenge?: boolean } {
    const now = this.nowFn();
    const clamped = clampNumber(
      Math.round(nextWorkers),
      SUPERVISOR_CEILINGS.MIN_WORKERS,
      SUPERVISOR_CEILINGS.MAX_WORKERS
    );

    if (this.buffer.killSwitch) {
      if (this.activeRun) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: '*',
          action: 'set_worker_count',
          proposedParams: { workerCount: clamped },
          appliedParams: null,
          applied: false,
          expectedEffect: `Set active workers to ${clamped}`,
          rationale: `Blocked worker count change (${clamped}w): kill switch pins policy v${this.buffer.pinnedGoodPolicy.version}`,
          outcome: 'blocked',
        });
      }
      return { applied: false, blockedByKillSwitch: true };
    }

    const prevWorkers = this.buffer.currentPolicy.workerCount;
    if (clamped === prevWorkers) {
      return { applied: false };
    }

    if (clamped > prevWorkers && this.anyHostChallenged()) {
      if (this.activeRun) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: '*',
          action: 'set_worker_count',
          proposedParams: { workerCount: clamped },
          appliedParams: null,
          applied: false,
          expectedEffect: `Increase active workers to ${clamped}`,
          rationale: `Blocked worker increase (${prevWorkers}w → ${clamped}w) while a host is in challenged state`,
          outcome: 'blocked',
        });
      }
      return { applied: false, blockedByChallenge: true };
    }

    const next = clonePolicy(this.buffer.currentPolicy);
    next.workerCount = clamped;
    const label =
      reason || `Manual worker dial: ${prevWorkers} → ${clamped} active worker${clamped === 1 ? '' : 's'}`;

    pushPolicyVersion(this.buffer, next, label, now);

    if (this.activeRun) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: '*',
        action: 'set_worker_count',
        proposedParams: { workerCount: clamped },
        appliedParams: { workerCount: clamped },
        applied: true,
        expectedEffect:
          clamped > prevWorkers
            ? `Enable W#${clamped} (${clamped}/4 active workers)`
            : `Gate workers down to ${clamped}/4`,
        rationale: label,
        outcome: 'pending',
      });
    }

    this.persist();
    return { applied: true };
  }

  applyRecommendedBaseline(baseline: {
    workerCount: number;
    pacingFloorMs: number;
    backoffCurve: number;
    retryBudget: number;
  }): ServerPolicySyncCommand[] {
    const next = clonePolicy(this.buffer.currentPolicy);
    next.workerCount = clampNumber(
      Math.round(baseline.workerCount),
      SUPERVISOR_CEILINGS.MIN_WORKERS,
      SUPERVISOR_CEILINGS.MAX_WORKERS
    );
    next.pacingFloorMs = clampNumber(
      Math.round(baseline.pacingFloorMs),
      SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
      SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
    );
    next.baseCooldownMs = next.pacingFloorMs;
    next.backoffCurve = clampNumber(
      baseline.backoffCurve,
      SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
      SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
    );
    next.retryBudget = clampNumber(
      Math.round(baseline.retryBudget),
      SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
      SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET
    );
    next.hostOverrides = {};
    const stamped = pushPolicyVersion(this.buffer, next, 'Applied post-run recommended baseline', this.nowFn());
    this.buffer.pinnedGoodPolicy = clonePolicy(stamped);
    for (const h of this.hostMap.values()) {
      h.pacingFloorMs = stamped.pacingFloorMs;
    }
    this.persist();
    return [
      {
        host: '*',
        action: 'set_pacing_floor_ms',
        params: { pacingFloorMs: stamped.pacingFloorMs },
        resetAll: true,
        baselinePolicy: {
          pacingFloorMs: stamped.pacingFloorMs,
          backoffCurve: stamped.backoffCurve,
          retryBudget: stamped.retryBudget,
        },
      },
    ];
  }

  startRun(params: {
    runKind: SupervisorRunKind;
    transport: FetchTransportMode;
    totalHosts: number;
    initialWorkerCount?: number;
    manualCheckDomains?: Record<string, ManualCheckFlag>;
  }): string {
    const now = this.nowFn();
    const runId = `run-${params.runKind}-${now}-${Math.floor(Math.random() * 1000)}`;

    this.hostMap.clear();
    this.pendingVerifications = [];
    this.activeWindowIndex = 0;
    this.activeWindowStartTs = now;
    this.resetWindowStats();
    this.queueDepth = params.totalHosts;
    this.totalRequests = 0;
    this.totalSuccesses = 0;
    this.totalThrottles = 0;
    this.totalSoftBlocks = 0;
    this.totalChallenges = 0;
    this.consecutiveThrottles = 0;
    this.phaseDwellMs = {};
    this.windowVerdict = 'nominal';
    this.activeProbeHost = null;
    this.softBlockHalvedConcurrency = false;
    this.advisorCalls = 0;
    this.advisorCostUsd = 0;
    this.lastAdvisorCallAt = 0;
    this.advisorStatus = 'ready';

    const basePolicy = clonePolicy(this.getPolicy());
    basePolicy.hostOverrides = {};
    if (
      !this.buffer.killSwitch &&
      typeof params.initialWorkerCount === 'number' &&
      this.buffer.policyHistory.length <= 1
    ) {
      basePolicy.workerCount = clampNumber(
        params.initialWorkerCount,
        SUPERVISOR_CEILINGS.MIN_WORKERS,
        SUPERVISOR_CEILINGS.MAX_WORKERS
      );
      this.buffer.currentPolicy = clonePolicy(basePolicy);
    }

    if (params.manualCheckDomains) {
      for (const [rawHost, flag] of Object.entries(params.manualCheckDomains)) {
        const host = normalizeDomain(rawHost);
        if (!host) continue;
        const m = this.ensureHost(host);
        m.state = 'benched';
        m.flaggedCount = flag.flaggedCount;
        m.lastProbeAt = flag.lastProbeAt;
        m.nextProbeAt = flag.nextProbeAt;
      }
    }

    this.activeRun = {
      runId,
      runKind: params.runKind,
      transport: params.transport,
      mode: this.buffer.mode,
      startedAt: now,
      endedAt: null,
      finalVerdict: 'nominal',
      initialPolicy: clonePolicy(basePolicy),
      finalPolicy: clonePolicy(basePolicy),
      windows: [],
      decisions: [],
      events: [],
      hostStates: {},
      advisorCalls: 0,
      advisorCostUsd: 0,
    };

    return runId;
  }

  getTargetWorkerCount(fallback = 3): number {
    if (!this.activeRun) {
      return clampNumber(
        this.getPolicy().workerCount,
        SUPERVISOR_CEILINGS.MIN_WORKERS,
        SUPERVISOR_CEILINGS.MAX_WORKERS
      );
    }
    if (this.windowVerdict === 'aborted') return 0;
    if (this.windowVerdict === 'paused') return 1;
    if (this.buffer.mode === 'dry_run' || this.buffer.mode === 'shadow') {
      if (this.buffer.policyHistory.length > 1) {
        return clampNumber(
          this.getPolicy().workerCount,
          SUPERVISOR_CEILINGS.MIN_WORKERS,
          SUPERVISOR_CEILINGS.MAX_WORKERS
        );
      }
      return clampNumber(fallback, SUPERVISOR_CEILINGS.MIN_WORKERS, SUPERVISOR_CEILINGS.MAX_WORKERS);
    }
    return clampNumber(
      this.getPolicy().workerCount,
      SUPERVISOR_CEILINGS.MIN_WORKERS,
      SUPERVISOR_CEILINGS.MAX_WORKERS
    );
  }

  getHostCooldownMultiplier(rawHost: string): number {
    const host = normalizeDomain(rawHost);
    if (!host) return 1;
    if (this.buffer.killSwitch || this.buffer.mode !== 'active') return 1;
    const ov = this.buffer.currentPolicy.hostOverrides[host];
    return clampNumber(
      ov?.cooldownMultiplier ?? 1,
      SUPERVISOR_CEILINGS.MIN_COOLDOWN_MULT,
      SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT
    );
  }

  isHostSuspended(rawHost: string): boolean {
    const host = normalizeDomain(rawHost);
    if (!host || this.buffer.killSwitch || this.buffer.mode !== 'active') return false;
    return Boolean(this.buffer.currentPolicy.hostOverrides[host]?.suspendedForRun);
  }

  getWindowVerdict(): WindowVerdictState {
    return this.windowVerdict;
  }

  anyHostChallenged(): boolean {
    for (const h of this.hostMap.values()) {
      if (h.state === 'challenged') return true;
    }
    return false;
  }

  getHostState(rawHost: string): SupervisorHostMetrics | undefined {
    return this.hostMap.get(normalizeDomain(rawHost));
  }

  /**
   * Computes recommended queue reordering when a host gets throttled:
   * pushes throttled hosts to the back while keeping one probe host in flight.
   */
  shouldDeferHostToBack(rawHost: string): boolean {
    const host = normalizeDomain(rawHost);
    if (!host) return false;
    const h = this.hostMap.get(host);
    if (!h) return false;
    if (h.state !== 'throttled') return false;
    if (!this.activeProbeHost || this.activeProbeHost === host) {
      this.activeProbeHost = host;
      return false; // keep one probe in flight
    }
    return true;
  }

  observeResult(
    event: SupervisorObservationEvent,
    existingManualFlag?: ManualCheckFlag
  ): ObservationDirective {
    const now = event.ts || this.nowFn();
    const host = normalizeDomain(event.host);
    const serverSyncCommands: ServerPolicySyncCommand[] = [];
    const appliedDecisions: SupervisorDecisionLogEntry[] = [];

    if (!this.activeRun) {
      return {
        hostState: 'healthy',
        windowVerdict: this.windowVerdict,
        cooldownMultiplier: 1,
        shouldSuspendHost: false,
        shouldDeferHost: false,
        serverSyncCommands,
        appliedDecisions,
      };
    }

    this.maybeRolloverWindow(now, serverSyncCommands, appliedDecisions);

    const h = this.ensureHost(host);
    const prevTs = h.requestTimestamps.length > 0 ? h.requestTimestamps[h.requestTimestamps.length - 1] : null;
    h.lastGapActualMs = prevTs !== null ? Math.max(0, now - prevTs) : null;
    h.lastGapFloorMs = h.pacingFloorMs;
    h.requestTimestamps = [...h.requestTimestamps.slice(-19), now];
    h.lastStatusClass = event.statusClass;
    h.lastRetryAfterMs = event.retryAfterMs ?? null;
    h.lastCompletenessRatio = event.completenessRatio;
    h.lastPayloadValid = event.payloadValid;
    h.totalRequests += 1;
    h.avgLatencyMs =
      h.totalRequests === 1
        ? event.latencyMs
        : Math.round((h.avgLatencyMs * (h.totalRequests - 1) + event.latencyMs) / h.totalRequests);

    if (typeof event.queueDepth === 'number') {
      this.queueDepth = Math.max(0, event.queueDepth);
    }
    if (event.phase && typeof event.phaseDwellMs === 'number' && event.phaseDwellMs > 0) {
      this.phaseDwellMs[event.phase] = (this.phaseDwellMs[event.phase] ?? 0) + event.phaseDwellMs;
    }

    this.totalRequests += 1;
    this.activeWindowStats.requests += 1;
    this.activeWindowStats.latencySumMs += Math.max(0, event.latencyMs);

    if (this.activeRun.events.length < SUPERVISOR_CEILINGS.MAX_EVENTS_PER_RUN) {
      this.activeRun.events.push({ ...event, host, ts: now });
    }

    let manualCheckFlag: ManualCheckFlag | undefined;
    let clearManualCheck = false;
    let shouldDeferHost = false;

    if (event.ok && event.payloadValid) {
      h.totalSuccesses += 1;
      h.consecutiveFailures = 0;
      h.consecutiveSoftFailures = 0;
      h.consecutiveThrottles = 0;
      h.throttleRung = 0;
      h.lastSuccessAt = now;
      h.state = 'healthy';
      if (this.activeProbeHost === host) this.activeProbeHost = null;

      this.totalSuccesses += 1;
      this.activeWindowStats.successes += 1;
      this.consecutiveThrottles = 0;
      if (this.windowVerdict === 'backing_off' && this.activeWindowStats.throttles === 0) {
        this.windowVerdict = 'nominal';
      }
      if (existingManualFlag || h.flaggedCount > 0) {
        h.flaggedCount = 0;
        h.nextProbeAt = null;
        clearManualCheck = true;
      }
    } else if (event.isChallenge) {
      // Challenge ladder: suspend immediately, write manualCheckDomains, never increase concurrency
      h.consecutiveFailures += 1;
      h.state = 'challenged';
      this.totalChallenges += 1;
      this.activeWindowStats.challenges += 1;
      this.activeWindowStats.challengedInWindow = true;
      this.windowVerdict = 'backing_off';

      const flag = recordManualCheckFlag(
        existingManualFlag,
        event.errorCode === 'cloudflare'
          ? 'Cloudflare / WAF challenge interstitial'
          : 'CAPTCHA or WAF challenge detected',
        now
      );
      h.flaggedCount = flag.flaggedCount;
      h.lastProbeAt = flag.lastProbeAt;
      h.nextProbeAt = flag.nextProbeAt;
      manualCheckFlag = flag;

      this.proposeAndApply(
        {
          host,
          action: 'suspend_host',
          params: { reprobeAfterMs: Math.max(SUPERVISOR_CEILINGS.MIN_REPROBE_MS, flag.nextProbeAt - now), ttlWindows: 2 },
          expectedEffect: 'Eliminate WAF challenge exposure on host',
          rationale: `Challenge detected on ${host}; suspending host for run and scheduling re-probe (#${flag.flaggedCount})`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );

      if (this.activeRun.transport === 'server') {
        this.proposeAndApply(
          {
            host,
            action: 'reset_host_cookie_jar',
            params: { ttlWindows: 1 },
            expectedEffect: 'Clear tainted WAF session cookies',
            rationale: `Resetting server cookie jar for challenged host ${host}`,
          },
          'heuristic',
          now,
          serverSyncCommands,
          appliedDecisions
        );
      }
    } else if (event.isThrottleLike || event.statusClass === '429' || event.httpStatus === 503) {
      this.handleThrottleLadder(host, h, now, event, existingManualFlag, serverSyncCommands, appliedDecisions);
      if (h.state === 'throttled') {
        shouldDeferHost = this.shouldDeferHostToBack(host);
        if (shouldDeferHost) {
          h.deferredCount += 1;
          this.proposeAndApply(
            {
              host,
              action: 'reorder_queue_defer_host',
              params: { ttlWindows: 1 },
              expectedEffect: 'Spread host load while keeping one probe active',
              rationale: `Deferring throttled host ${host} to queue tail while probe stays in flight`,
            },
            'heuristic',
            now,
            serverSyncCommands,
            appliedDecisions
          );
        }
      }
      if (h.suspendedForRun) {
        const flag = recordManualCheckFlag(
          existingManualFlag,
          'Repeated 429/503 throttling — auto re-probe at 5m',
          now
        );
        flag.nextProbeAt = now + SUPERVISOR_CEILINGS.MIN_REPROBE_MS;
        h.flaggedCount = flag.flaggedCount;
        h.nextProbeAt = flag.nextProbeAt;
        manualCheckFlag = flag;
      }
    } else if (event.isSoftBlock) {
      // Soft block ladder: cooldown x1.5, halve concurrency once, then treat as throttle if it repeats on same host
      h.consecutiveFailures += 1;
      h.consecutiveSoftFailures += 1;
      h.softBlockCount += 1;
      this.totalSoftBlocks += 1;
      this.activeWindowStats.softBlocks += 1;
      this.activeWindowStats.softBlockedHosts.add(host);
      h.state = 'soft_blocked';
      this.windowVerdict = 'backing_off';

      if (h.softBlockCount === 1) {
        const nextMult = clampNumber(
          Number((h.cooldownMultiplier * 1.5).toFixed(2)),
          SUPERVISOR_CEILINGS.MIN_COOLDOWN_MULT,
          SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT
        );
        this.proposeAndApply(
          {
            host,
            action: 'set_host_cooldown_multiplier',
            params: { cooldownMultiplier: nextMult, ttlWindows: 1 },
            expectedEffect: 'Reduce soft-block empty/truncated responses',
            rationale: `First soft block on ${host} (${event.errorCode ?? 'soft_block'}); raising cooldown to ${nextMult}×`,
          },
          'heuristic',
          now,
          serverSyncCommands,
          appliedDecisions
        );

        if (!this.softBlockHalvedConcurrency) {
          this.softBlockHalvedConcurrency = true;
          const halved = Math.max(
            SUPERVISOR_CEILINGS.MIN_WORKERS,
            Math.floor(this.getPolicy().workerCount / 2)
          );
          if (halved < this.getPolicy().workerCount) {
            this.proposeAndApply(
              {
                host: '*',
                action: 'set_worker_count',
                params: { workerCount: halved, ttlWindows: 1 },
                expectedEffect: 'Halve concurrency once after soft block',
                rationale: `Soft block observed on ${host}; halving active workers to ${halved}`,
              },
              'heuristic',
              now,
              serverSyncCommands,
              appliedDecisions
            );
          }
        }
      } else {
        // Repeats on same host -> escalate to throttle ladder
        this.handleThrottleLadder(host, h, now, event, existingManualFlag, serverSyncCommands, appliedDecisions);
        if (h.suspendedForRun) {
          const flag = recordManualCheckFlag(
            existingManualFlag,
            'Repeated soft-block empty/invalid bodies — auto re-probe at 5m',
            now
          );
          flag.nextProbeAt = now + SUPERVISOR_CEILINGS.MIN_REPROBE_MS;
          h.flaggedCount = flag.flaggedCount;
          h.nextProbeAt = flag.nextProbeAt;
          manualCheckFlag = flag;
        }
      }
    } else {
      h.consecutiveFailures += 1;
      h.consecutiveSoftFailures += 1;
      this.activeWindowStats.errors += 1;
      if (h.consecutiveSoftFailures >= 2) {
        h.state = 'degraded';
      }
    }

    this.activeRun.hostStates[host] = h.state;
    this.activeRun.finalVerdict = this.windowVerdict;
    this.activeRun.finalPolicy = clonePolicy(this.getPolicy());

    return {
      hostState: h.state,
      windowVerdict: this.windowVerdict,
      cooldownMultiplier: this.getHostCooldownMultiplier(host),
      shouldSuspendHost: this.isHostSuspended(host),
      shouldDeferHost,
      manualCheckFlag,
      clearManualCheck,
      serverSyncCommands,
      appliedDecisions,
    };
  }

  private handleThrottleLadder(
    host: string,
    h: SupervisorHostMetrics,
    now: number,
    event: SupervisorObservationEvent,
    _existingFlag: ManualCheckFlag | undefined,
    serverSyncCommands: ServerPolicySyncCommand[],
    appliedDecisions: SupervisorDecisionLogEntry[]
  ): void {
    h.consecutiveFailures += 1;
    h.consecutiveSoftFailures += 1;
    h.consecutiveThrottles += 1;
    this.totalThrottles += 1;
    this.activeWindowStats.throttles += 1;
    this.consecutiveThrottles += 1;
    h.state = 'throttled';
    const prevVerdict = this.windowVerdict;
    this.windowVerdict = 'backing_off';

    // Throttle ladder: x2 -> x4 -> suspend host for run -> re-probe at 5m
    h.throttleRung = Math.min(3, h.throttleRung + 1);

    if (h.throttleRung === 1) {
      const targetMult = Math.min(SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT, Math.max(2, h.cooldownMultiplier * 2));
      this.proposeAndApply(
        {
          host,
          action: 'set_host_cooldown_multiplier',
          params: { cooldownMultiplier: targetMult, ttlWindows: 1 },
          expectedEffect: 'Absorb first throttle spike with 2× cooldown',
          rationale: `Throttle rung 1 on ${host} (${event.statusClass}); stepping cooldown to ${targetMult}×`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );

      // Step down global concurrency if above 1 to prevent 429 amplification
      if (this.getPolicy().workerCount > SUPERVISOR_CEILINGS.MIN_WORKERS) {
        const nextWorkers = Math.max(SUPERVISOR_CEILINGS.MIN_WORKERS, this.getPolicy().workerCount - 1);
        this.proposeAndApply(
          {
            host: '*',
            action: 'set_worker_count',
            params: { workerCount: nextWorkers, ttlWindows: 1 },
            expectedEffect: 'Eliminate concurrent 429 pressure across workers',
            rationale: `Throttle detected on ${host}; stepping active workers down to ${nextWorkers}`,
          },
          'heuristic',
          now,
          serverSyncCommands,
          appliedDecisions
        );
      }

      if (this.activeRun?.transport === 'server') {
        const nextFloor = clampNumber(
          Math.max(
            h.pacingFloorMs * 2,
            event.retryAfterMs ? Math.min(event.retryAfterMs, SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS) : 700
          ),
          SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
          SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
        );
        this.proposeAndApply(
          {
            host,
            action: 'set_pacing_floor_ms',
            params: { pacingFloorMs: nextFloor, ttlWindows: 1 },
            expectedEffect: 'Enforce wider server-side inter-request floor',
            rationale: `Server-mode throttle rung 1 on ${host}; raising paceHost floor to ${nextFloor}ms`,
          },
          'heuristic',
          now,
          serverSyncCommands,
          appliedDecisions
        );
      }
    } else if (h.throttleRung === 2) {
      const targetMult = Math.min(SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT, 4);
      this.proposeAndApply(
        {
          host,
          action: 'set_host_cooldown_multiplier',
          params: { cooldownMultiplier: targetMult, ttlWindows: 1 },
          expectedEffect: 'Back off persistently throttled host to 4× cooldown',
          rationale: `Throttle rung 2 on ${host}; escalating cooldown to ${targetMult}×`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );

      if (this.activeRun?.transport === 'server') {
        const nextFloor = clampNumber(
          Math.max(h.pacingFloorMs * 2, 1200),
          SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
          SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
        );
        this.proposeAndApply(
          {
            host,
            action: 'set_pacing_floor_ms',
            params: { pacingFloorMs: nextFloor, ttlWindows: 1 },
            expectedEffect: 'Widen server-side pacing floor for rung 2 throttle',
            rationale: `Server-mode throttle rung 2 on ${host}; raising paceHost floor to ${nextFloor}ms`,
          },
          'heuristic',
          now,
          serverSyncCommands,
          appliedDecisions
        );
      }
    } else {
      // Rung 3: suspend host for the run & schedule 5m re-probe
      h.state = 'benched';
      this.proposeAndApply(
        {
          host,
          action: 'suspend_host',
          params: { reprobeAfterMs: SUPERVISOR_CEILINGS.MIN_REPROBE_MS, ttlWindows: 2 },
          expectedEffect: 'Stop wasting requests on saturated host and re-probe at 5m',
          rationale: `Throttle rung 3 on ${host}; suspending host for remainder of run (re-probe at 5m)`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );
    }

    // Hard abort ONLY as the final rung when sustained global throttling persists across the run
    if (this.consecutiveThrottles >= 18) {
      this.windowVerdict = 'aborted';
      this.proposeAndApply(
        {
          host: '*',
          action: 'abort_run',
          params: { ttlWindows: 1 },
          expectedEffect: 'Halt run on last-rung sustained global rate limit',
          rationale: `Last-rung hard abort triggered after ${this.consecutiveThrottles} consecutive throttle responses despite backoff ladder`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );
    } else if (this.consecutiveThrottles >= 10 && prevVerdict !== 'paused') {
      this.windowVerdict = 'paused';
      this.proposeAndApply(
        {
          host: '*',
          action: 'pause_window',
          params: { ttlWindows: 1 },
          expectedEffect: 'Cool off egress IP before last-rung abort',
          rationale: `Sustained throttling (${this.consecutiveThrottles} consecutive); pausing window before hard abort`,
        },
        'heuristic',
        now,
        serverSyncCommands,
        appliedDecisions
      );
    }
  }

  /**
   * Checks whether an LLM advisor call is permitted right now:
   * - Run must be active
   * - Cadence floor >= 60s since previous call (never per request, never between runs)
   * - Budget < $1.50/run
   * - Thinking level defaults to MEDIUM; escalates to HIGH ONLY when any host reached
   *   `challenged` or 3+ hosts reached `soft_blocked` in the current window.
   */
  getAdvisorEligibility(): AdvisorEligibility {
    const remainingBudgetUsd = Math.max(
      0,
      Number((SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD - this.advisorCostUsd).toFixed(4))
    );
    const thinkingLevel: 'MEDIUM' | 'HIGH' =
      this.activeWindowStats.challengedInWindow ||
      this.anyHostChallenged() ||
      this.activeWindowStats.softBlockedHosts.size >= 3
        ? 'HIGH'
        : 'MEDIUM';

    if (!this.activeRun) {
      return { eligible: false, reason: 'No active run', thinkingLevel, remainingBudgetUsd };
    }
    if (this.buffer.killSwitch) {
      return { eligible: false, reason: 'Kill switch engaged', thinkingLevel, remainingBudgetUsd };
    }
    if (remainingBudgetUsd <= 0) {
      this.advisorStatus = 'budget_exhausted';
      return {
        eligible: false,
        reason: 'Advisor run budget ($1.50) exhausted',
        thinkingLevel,
        remainingBudgetUsd: 0,
      };
    }

    const now = this.nowFn();
    const elapsedSinceRunStart = now - this.activeRun.startedAt;
    const elapsedSinceLastCall = this.lastAdvisorCallAt > 0 ? now - this.lastAdvisorCallAt : elapsedSinceRunStart;
    if (elapsedSinceLastCall < SUPERVISOR_CEILINGS.ADVISOR_CADENCE_FLOOR_MS) {
      return {
        eligible: false,
        reason: '60s advisor cadence floor active',
        thinkingLevel,
        remainingBudgetUsd,
      };
    }

    return {
      eligible: true,
      thinkingLevel,
      remainingBudgetUsd,
    };
  }

  markAdvisorCallStarted(): void {
    this.lastAdvisorCallAt = this.nowFn();
    this.advisorStatus = 'advising';
  }

  recordAdvisorFailure(status: 'offline' | 'budget_exhausted'): void {
    this.advisorStatus = status;
  }

  /**
   * Applies a model-proposed Decision after strict schema validation, ceiling checks,
   * transport gating, rate-limit budgets, and budget tracking.
   */
  applyAdvisorDecision(
    rawDecision: unknown,
    costUsd = 0
  ): {
    accepted: number;
    rejected: number;
    serverSyncCommands: ServerPolicySyncCommand[];
    appliedDecisions: SupervisorDecisionLogEntry[];
  } {
    const now = this.nowFn();
    const serverSyncCommands: ServerPolicySyncCommand[] = [];
    const appliedDecisions: SupervisorDecisionLogEntry[] = [];

    this.advisorCalls += 1;
    this.advisorCostUsd = Number((this.advisorCostUsd + Math.max(0, costUsd)).toFixed(6));
    if (this.activeRun) {
      this.activeRun.advisorCalls = this.advisorCalls;
      this.activeRun.advisorCostUsd = this.advisorCostUsd;
    }

    if (this.advisorCostUsd >= SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD) {
      this.advisorStatus = 'budget_exhausted';
    } else {
      this.advisorStatus = 'ready';
    }

    if (!this.activeRun) {
      return { accepted: 0, rejected: 0, serverSyncCommands, appliedDecisions };
    }

    const validated = validateAndClampDecision(rawDecision, this.activeRun.transport, {
      strictRejectOutOfCeiling: true,
      anyHostChallenged: this.anyHostChallenged(),
      currentWorkerCount: this.getPolicy().workerCount,
    });

    let accepted = 0;
    for (const proposal of validated.decision.hosts) {
      const ok = this.proposeAndApply(
        proposal,
        'advisor',
        now,
        serverSyncCommands,
        appliedDecisions
      );
      if (ok) accepted += 1;
    }

    for (const rej of validated.rejected) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: '*',
        action: 'set_worker_count',
        proposedParams: {},
        appliedParams: null,
        applied: false,
        expectedEffect: 'Reject out-of-ceiling or invalid advisor proposal',
        rationale: `Rejected advisor proposal: ${rej.reasons.join('; ')}`,
        outcome: 'blocked',
      });
    }

    return {
      accepted,
      rejected: validated.rejected.length,
      serverSyncCommands,
      appliedDecisions,
    };
  }

  /**
   * Forces a window boundary check (also invoked automatically during observeResult
   * and finishRun). Evaluates pending TTL verifications and auto-reverts any action
   * whose target metric did not improve inside one window.
   */
  advanceWindowIfDue(
    nowOverride?: number
  ): { serverSyncCommands: ServerPolicySyncCommand[]; revertedDecisions: SupervisorDecisionLogEntry[] } {
    const now = nowOverride ?? this.nowFn();
    const serverSyncCommands: ServerPolicySyncCommand[] = [];
    const revertedDecisions: SupervisorDecisionLogEntry[] = [];
    this.maybeRolloverWindow(now, serverSyncCommands, revertedDecisions);
    return { serverSyncCommands, revertedDecisions };
  }

  finishRun(reason?: string): SupervisorPostRunReport | null {
    if (!this.activeRun) return null;
    const now = this.nowFn();
    const serverSyncCommands: ServerPolicySyncCommand[] = [];
    const revertedDecisions: SupervisorDecisionLogEntry[] = [];
    this.closeCurrentWindow(now, serverSyncCommands, revertedDecisions);

    this.activeRun.endedAt = now;
    this.activeRun.finalVerdict = this.windowVerdict;
    this.activeRun.finalPolicy = clonePolicy(this.getPolicy());
    this.activeRun.advisorCalls = this.advisorCalls;
    this.activeRun.advisorCostUsd = this.advisorCostUsd;

    const report = this.buildPostRunReport(this.activeRun, reason);
    this.activeRun.report = report;

    // Shadow mode auto-cutover after 5 completed runs
    if (this.buffer.mode === 'shadow' && !this.buffer.killSwitch) {
      const nextShadowCount = this.buffer.shadowRunsCompleted + 1;
      this.buffer.shadowRunsCompleted = nextShadowCount;
      if (nextShadowCount >= SUPERVISOR_CEILINGS.SHADOW_RUNS_BEFORE_CUTOVER) {
        this.buffer.mode = 'active';
      }
    }

    // If the run finished cleanly with strong success rate and zero challenges, pin policy as good
    if (
      !this.buffer.killSwitch &&
      this.buffer.mode === 'active' &&
      report.totalRequests > 0 &&
      report.successRate >= 0.8 &&
      report.challengeCount === 0
    ) {
      this.buffer.pinnedGoodPolicy = clonePolicy(this.buffer.currentPolicy);
    }

    this.buffer = appendRunToRingBuffer(this.buffer, this.activeRun);
    this.activeRun = null;
    this.advisorStatus = 'idle';
    this.persist();
    return report;
  }

  /**
   * Replays a recorded run purely from its ring-buffer event stream without any network I/O.
   */
  static replayRunFromBuffer(run: SupervisorRunRecord): ReplayVerificationResult {
    let clock = run.startedAt;
    const simBuffer = createDefaultRingBuffer(run.startedAt);
    simBuffer.mode = run.mode;
    simBuffer.currentPolicy = clonePolicy(run.initialPolicy);
    simBuffer.pinnedGoodPolicy = clonePolicy(run.initialPolicy);

    const sim = new FetchSupervisor({
      initialBuffer: simBuffer,
      nowFn: () => clock,
    });

    sim.startRun({
      runKind: run.runKind,
      transport: run.transport,
      totalHosts: Object.keys(run.hostStates).length || run.events.length,
      initialWorkerCount: run.initialPolicy.workerCount,
    });

    for (const ev of run.events) {
      clock = Math.max(clock, ev.ts);
      sim.observeResult(ev);
    }

    clock = Math.max(clock, run.endedAt ?? clock + 1000);
    sim.finishRun('Replay complete');

    const replayedRun = sim.getBuffer().runs[sim.getBuffer().runs.length - 1];
    const replayedHostStates = replayedRun?.hostStates ?? {};
    const matchedHostStates = Object.entries(run.hostStates).every(
      ([host, st]) => replayedHostStates[host] === st
    );

    return {
      runId: run.runId,
      eventCount: run.events.length,
      replayedVerdict: replayedRun?.finalVerdict ?? 'nominal',
      recordedVerdict: run.finalVerdict,
      replayedHostStates,
      recordedHostStates: run.hostStates,
      replayedDecisionsCount: replayedRun?.decisions.length ?? 0,
      matchedVerdict: (replayedRun?.finalVerdict ?? 'nominal') === run.finalVerdict,
      matchedHostStates,
    };
  }

  getLiveSnapshot(): SupervisorLiveSnapshot {
    const policy = this.getPolicy();
    const now = this.nowFn();
    const elapsedSec = this.activeRun ? Math.max(0.001, (now - this.activeRun.startedAt) / 1000) : 1;
    const latestRun = this.buffer.runs.length > 0 ? this.buffer.runs[this.buffer.runs.length - 1] : null;

    const sortedHosts = Array.from(this.hostMap.values())
      .sort((a, b) => this.hostSeverityRank(b.state) - this.hostSeverityRank(a.state));
    const newChallengedHosts = sortedHosts
      .filter((h) => h.state === 'challenged')
      .map((h) => h.host);
    const pushbackDetected =
      this.consecutiveThrottles > 0 ||
      this.totalThrottles > 0 ||
      this.totalSoftBlocks > 0 ||
      this.totalChallenges > 0 ||
      newChallengedHosts.length > 0;

    return {
      active: Boolean(this.activeRun),
      runId: this.activeRun?.runId ?? null,
      runKind: this.activeRun?.runKind ?? null,
      transport: this.activeRun?.transport ?? latestRun?.transport ?? 'direct',
      mode: this.buffer.mode,
      shadowRunsCompleted: this.buffer.shadowRunsCompleted,
      shadowRunsTarget: SUPERVISOR_CEILINGS.SHADOW_RUNS_BEFORE_CUTOVER,
      killSwitch: this.buffer.killSwitch,
      windowId: `w-${this.activeWindowIndex}`,
      windowIndex: this.activeWindowIndex,
      windowVerdict: this.windowVerdict,
      policyVersion: policy.version,
      canRollback: this.buffer.policyHistory.length > 1,
      workerCount: this.getTargetWorkerCount(policy.workerCount),
      pacingFloorMs: policy.pacingFloorMs,
      backoffCurve: policy.backoffCurve,
      retryBudget: policy.retryBudget,
      advisorStatus: this.advisorStatus,
      advisorCostUsd: this.advisorCostUsd,
      advisorBudgetCapUsd: SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD,
      advisorCalls: this.advisorCalls,
      queueDepth: this.queueDepth,
      totalRequests: this.totalRequests,
      totalSuccesses: this.totalSuccesses,
      successRate: this.totalRequests > 0 ? this.totalSuccesses / this.totalRequests : 1,
      successPerRequest: this.totalRequests > 0 ? this.totalSuccesses / this.totalRequests : 1,
      throughputPerSec: this.activeRun ? Number((this.totalRequests / elapsedSec).toFixed(2)) : 0,
      consecutiveThrottles: this.consecutiveThrottles,
      totalThrottles: this.totalThrottles,
      totalSoftBlocks: this.totalSoftBlocks,
      totalChallenges: this.totalChallenges,
      newChallengedHosts,
      pushbackDetected,
      phaseDwellMs: { ...this.phaseDwellMs },
      hosts: sortedHosts.slice(0, 40),
      recentDecisions: (this.activeRun?.decisions ?? latestRun?.decisions ?? []).slice(-30).reverse(),
      latestReport: latestRun?.report ?? null,
      historyCount: this.buffer.runs.length,
    };
  }

  buildAdvisorRequestPayload(): Record<string, unknown> {
    const snap = this.getLiveSnapshot();
    const eligibility = this.getAdvisorEligibility();
    return {
      runId: snap.runId,
      runKind: snap.runKind,
      transport: snap.transport,
      windowId: snap.windowId,
      windowVerdict: snap.windowVerdict,
      thinkingLevel: eligibility.thinkingLevel,
      remainingBudgetUsd: eligibility.remainingBudgetUsd,
      policy: {
        workerCount: snap.workerCount,
        pacingFloorMs: snap.pacingFloorMs,
        backoffCurve: snap.backoffCurve,
        retryBudget: snap.retryBudget,
      },
      ceilings: {
        maxWorkers: SUPERVISOR_CEILINGS.MAX_WORKERS,
        minPacingFloorMs: SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
        maxPacingFloorMs: SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS,
        maxCooldownMultiplier: SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT,
      },
      metrics: {
        queueDepth: snap.queueDepth,
        totalRequests: snap.totalRequests,
        totalSuccesses: snap.totalSuccesses,
        successRate: Number(snap.successRate.toFixed(3)),
        throughputPerSec: snap.throughputPerSec,
        consecutiveThrottles: snap.consecutiveThrottles,
        windowThrottles: this.activeWindowStats.throttles,
        windowSoftBlocks: this.activeWindowStats.softBlocks,
        windowChallenges: this.activeWindowStats.challenges,
      },
      hosts: snap.hosts.slice(0, 15).map((h) => ({
        host: h.host,
        state: h.state,
        totalRequests: h.totalRequests,
        totalSuccesses: h.totalSuccesses,
        consecutiveFailures: h.consecutiveFailures,
        cooldownMultiplier: h.cooldownMultiplier,
        pacingFloorMs: h.pacingFloorMs,
        avgLatencyMs: h.avgLatencyMs,
        lastStatusClass: h.lastStatusClass,
        lastRetryAfterMs: h.lastRetryAfterMs,
        lastCompletenessRatio: h.lastCompletenessRatio,
      })),
    };
  }

  private proposeAndApply(
    proposal: SupervisorProposedHostAction,
    source: 'heuristic' | 'advisor',
    now: number,
    serverSyncCommands: ServerPolicySyncCommand[],
    appliedDecisions: SupervisorDecisionLogEntry[]
  ): boolean {
    if (!this.activeRun) return false;
    const transport = this.activeRun.transport;

    if (!isActionAllowedForTransport(proposal.action, transport)) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: proposal.host,
        action: proposal.action,
        proposedParams: proposal.params,
        appliedParams: null,
        applied: false,
        expectedEffect: proposal.expectedEffect,
        rationale: `Blocked ${proposal.action}: not supported in ${transport} transport`,
        outcome: 'blocked',
      });
      return false;
    }

    if (this.buffer.killSwitch) {
      this.recordDecision({
        ts: now,
        source: 'guardrail',
        host: proposal.host,
        action: proposal.action,
        proposedParams: proposal.params,
        appliedParams: null,
        applied: false,
        expectedEffect: proposal.expectedEffect,
        rationale: `Blocked ${proposal.action}: kill switch pins policy v${this.buffer.pinnedGoodPolicy.version}`,
        outcome: 'blocked',
      });
      return false;
    }

    // Never increase concurrency while any host is challenged
    if (
      (proposal.action === 'set_worker_count' &&
        (proposal.params.workerCount ?? 0) > this.getPolicy().workerCount) ||
      (proposal.action === 'set_server_concurrency' &&
        (proposal.params.serverConcurrency ?? 0) > this.getPolicy().serverConcurrency)
    ) {
      if (this.anyHostChallenged()) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: proposal.host,
          action: proposal.action,
          proposedParams: proposal.params,
          appliedParams: null,
          applied: false,
          expectedEffect: proposal.expectedEffect,
          rationale: 'Blocked concurrency increase while a host is in challenged state',
          outcome: 'blocked',
        });
        return false;
      }
    }

    // Rate-limit guardrails: max 6 changes per run window, max 2 changes per host per 30s
    const isEmergency = proposal.action === 'abort_run' || proposal.action === 'suspend_host';
    if (!isEmergency) {
      if (this.activeWindowStats.changesApplied >= SUPERVISOR_CEILINGS.MAX_CHANGES_PER_WINDOW) {
        this.recordDecision({
          ts: now,
          source: 'guardrail',
          host: proposal.host,
          action: proposal.action,
          proposedParams: proposal.params,
          appliedParams: null,
          applied: false,
          expectedEffect: proposal.expectedEffect,
          rationale: `Rate-limited: window cap (${SUPERVISOR_CEILINGS.MAX_CHANGES_PER_WINDOW} changes/window) reached`,
          outcome: 'blocked',
        });
        return false;
      }
      if (proposal.host !== '*') {
        const hm = this.ensureHost(proposal.host);
        hm.changeTimestamps = hm.changeTimestamps.filter(
          (t) => now - t < SUPERVISOR_CEILINGS.HOST_CHANGE_WINDOW_MS
        );
        if (hm.changeTimestamps.length >= SUPERVISOR_CEILINGS.MAX_HOST_CHANGES_PER_30S) {
          this.recordDecision({
            ts: now,
            source: 'guardrail',
            host: proposal.host,
            action: proposal.action,
            proposedParams: proposal.params,
            appliedParams: null,
            applied: false,
            expectedEffect: proposal.expectedEffect,
            rationale: `Rate-limited: host cap (${SUPERVISOR_CEILINGS.MAX_HOST_CHANGES_PER_30S} changes/30s) reached for ${proposal.host}`,
            outcome: 'blocked',
          });
          return false;
        }
      }
    }

    // Dry-run and shadow modes log without mutating live execution policy
    if (this.buffer.mode === 'dry_run' || this.buffer.mode === 'shadow') {
      const shadowDiff =
        this.buffer.mode === 'shadow'
          ? `Proposed ${proposal.action}(${JSON.stringify(proposal.params)}) vs applied baseline (no mutation — shadow run ${this.buffer.shadowRunsCompleted + 1}/${SUPERVISOR_CEILINGS.SHADOW_RUNS_BEFORE_CUTOVER})`
          : undefined;
      const entry = this.recordDecision({
        ts: now,
        source,
        host: proposal.host,
        action: proposal.action,
        proposedParams: proposal.params,
        appliedParams: null,
        applied: false,
        shadowDiff,
        expectedEffect: proposal.expectedEffect,
        rationale: proposal.rationale,
        outcome: this.buffer.mode === 'shadow' ? 'shadow_only' : 'dry_run',
      });
      appliedDecisions.push(entry);
      return true;
    }

    // Active mode: mutate policy & queue TTL verification
    const prevPolicy = clonePolicy(this.buffer.currentPolicy);
    const nextPolicy = clonePolicy(prevPolicy);
    const previousValue: PendingActionVerification['previousValue'] = {};
    let mutated = false;

    const getOrCreateHostOverride = (hName: string): HostPolicyOverride => {
      if (!nextPolicy.hostOverrides[hName]) {
        nextPolicy.hostOverrides[hName] = createDefaultHostOverride(nextPolicy);
      }
      return nextPolicy.hostOverrides[hName];
    };

    switch (proposal.action) {
      case 'set_worker_count': {
        const nextVal = clampNumber(
          Math.round(proposal.params.workerCount ?? nextPolicy.workerCount),
          SUPERVISOR_CEILINGS.MIN_WORKERS,
          SUPERVISOR_CEILINGS.MAX_WORKERS
        );
        if (nextVal !== nextPolicy.workerCount) {
          previousValue.workerCount = nextPolicy.workerCount;
          nextPolicy.workerCount = nextVal;
          mutated = true;
        }
        break;
      }
      case 'set_host_cooldown_multiplier': {
        const targetHost = proposal.host === '*' ? '*' : normalizeDomain(proposal.host);
        const ov = getOrCreateHostOverride(targetHost);
        const nextVal = clampNumber(
          proposal.params.cooldownMultiplier ?? ov.cooldownMultiplier,
          SUPERVISOR_CEILINGS.MIN_COOLDOWN_MULT,
          SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT
        );
        if (nextVal !== ov.cooldownMultiplier) {
          previousValue.cooldownMultiplier = ov.cooldownMultiplier;
          ov.cooldownMultiplier = nextVal;
          if (targetHost !== '*') {
            this.ensureHost(targetHost).cooldownMultiplier = nextVal;
          }
          mutated = true;
        }
        break;
      }
      case 'reorder_queue_defer_host': {
        mutated = true;
        break;
      }
      case 'suspend_host': {
        const targetHost = normalizeDomain(proposal.host);
        if (targetHost) {
          const ov = getOrCreateHostOverride(targetHost);
          ov.suspendedForRun = true;
          this.ensureHost(targetHost).suspendedForRun = true;
          mutated = true;
        }
        break;
      }
      case 'set_pacing_floor_ms': {
        const nextVal = clampNumber(
          Math.round(proposal.params.pacingFloorMs ?? nextPolicy.pacingFloorMs),
          SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
          SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
        );
        if (proposal.host === '*') {
          previousValue.pacingFloorMs = nextPolicy.pacingFloorMs;
          nextPolicy.pacingFloorMs = nextVal;
        } else {
          const ov = getOrCreateHostOverride(proposal.host);
          previousValue.pacingFloorMs = ov.pacingFloorMs;
          ov.pacingFloorMs = nextVal;
          this.ensureHost(proposal.host).pacingFloorMs = nextVal;
        }
        serverSyncCommands.push({
          host: proposal.host,
          action: 'set_pacing_floor_ms',
          params: { pacingFloorMs: nextVal },
        });
        mutated = true;
        break;
      }
      case 'set_server_concurrency': {
        const nextVal = clampNumber(
          Math.round(proposal.params.serverConcurrency ?? nextPolicy.serverConcurrency),
          SUPERVISOR_CEILINGS.MIN_SERVER_CONCURRENCY,
          SUPERVISOR_CEILINGS.MAX_SERVER_CONCURRENCY
        );
        previousValue.serverConcurrency = nextPolicy.serverConcurrency;
        nextPolicy.serverConcurrency = nextVal;
        serverSyncCommands.push({
          host: '*',
          action: 'set_server_concurrency',
          params: { serverConcurrency: nextVal },
        });
        mutated = true;
        break;
      }
      case 'set_backoff_curve': {
        const nextVal = clampNumber(
          proposal.params.backoffCurve ?? nextPolicy.backoffCurve,
          SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
          SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
        );
        previousValue.backoffCurve = nextPolicy.backoffCurve;
        nextPolicy.backoffCurve = nextVal;
        serverSyncCommands.push({
          host: proposal.host,
          action: 'set_backoff_curve',
          params: { backoffCurve: nextVal },
        });
        mutated = true;
        break;
      }
      case 'set_retry_budget': {
        const nextVal = clampNumber(
          Math.round(proposal.params.retryBudget ?? nextPolicy.retryBudget),
          SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
          SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET
        );
        previousValue.retryBudget = nextPolicy.retryBudget;
        nextPolicy.retryBudget = nextVal;
        serverSyncCommands.push({
          host: proposal.host,
          action: 'set_retry_budget',
          params: { retryBudget: nextVal },
        });
        mutated = true;
        break;
      }
      case 'reset_host_cookie_jar': {
        serverSyncCommands.push({
          host: proposal.host,
          action: 'reset_host_cookie_jar',
          params: {},
        });
        mutated = true;
        break;
      }
      case 'quarantine_endpoint': {
        const ep = proposal.params.endpoint;
        if (ep && proposal.host !== '*') {
          const ov = getOrCreateHostOverride(proposal.host);
          if (!ov.quarantinedEndpoints.includes(ep)) {
            ov.quarantinedEndpoints.push(ep);
          }
          const hm = this.ensureHost(proposal.host);
          if (!hm.quarantinedEndpoints.includes(ep)) {
            hm.quarantinedEndpoints.push(ep);
          }
          serverSyncCommands.push({
            host: proposal.host,
            action: 'quarantine_endpoint',
            params: { endpoint: ep },
          });
          mutated = true;
        }
        break;
      }
      case 'pause_window': {
        this.windowVerdict = 'paused';
        mutated = true;
        break;
      }
      case 'abort_run': {
        this.windowVerdict = 'aborted';
        mutated = true;
        break;
      }
    }

    if (!mutated) return false;

    pushPolicyVersion(this.buffer, nextPolicy, proposal.rationale, now);
    this.activeWindowStats.changesApplied += 1;
    if (proposal.host !== '*') {
      this.ensureHost(proposal.host).changeTimestamps.push(now);
    }

    const entry = this.recordDecision({
      ts: now,
      source,
      host: proposal.host,
      action: proposal.action,
      proposedParams: proposal.params,
      appliedParams: proposal.params,
      applied: true,
      expectedEffect: proposal.expectedEffect,
      rationale: proposal.rationale,
      outcome: 'pending',
    });
    appliedDecisions.push(entry);

    // Track reversible policy mutations with TTL = 1..4 windows
    const isReversible = Object.keys(previousValue).length > 0;
    if (isReversible) {
      const ttl = clampNumber(
        Math.round(proposal.params.ttlWindows ?? 1),
        SUPERVISOR_CEILINGS.MIN_TTL_WINDOWS,
        SUPERVISOR_CEILINGS.MAX_TTL_WINDOWS
      );
      const reqs = Math.max(1, this.activeWindowStats.requests);
      this.pendingVerifications.push({
        decisionId: entry.id,
        host: proposal.host,
        action: proposal.action,
        expiresAtWindowIndex: this.activeWindowIndex + ttl,
        previousValue,
        baselineMetrics: {
          throttleRate: this.activeWindowStats.throttles / reqs,
          softBlockRate: this.activeWindowStats.softBlocks / reqs,
          successPerRequest: this.activeWindowStats.successes / reqs,
        },
      });
    }

    return true;
  }

  private maybeRolloverWindow(
    now: number,
    serverSyncCommands: ServerPolicySyncCommand[],
    revertedDecisions: SupervisorDecisionLogEntry[]
  ): void {
    if (!this.activeRun) return;
    if (now - this.activeWindowStartTs < SUPERVISOR_CEILINGS.RUN_WINDOW_MS) return;
    this.closeCurrentWindow(now, serverSyncCommands, revertedDecisions);
    this.activeWindowIndex += 1;
    this.activeWindowStartTs = now;
    this.resetWindowStats();
  }

  private closeCurrentWindow(
    now: number,
    serverSyncCommands: ServerPolicySyncCommand[],
    revertedDecisions: SupervisorDecisionLogEntry[]
  ): void {
    if (!this.activeRun) return;
    const reqs = this.activeWindowStats.requests;
    const denom = Math.max(1, reqs);
    const summary: SupervisorWindowSummary = {
      windowId: `w-${this.activeWindowIndex}`,
      index: this.activeWindowIndex,
      startedAt: this.activeWindowStartTs,
      endedAt: now,
      verdict: this.windowVerdict,
      requests: reqs,
      successes: this.activeWindowStats.successes,
      throttles: this.activeWindowStats.throttles,
      softBlocks: this.activeWindowStats.softBlocks,
      challenges: this.activeWindowStats.challenges,
      errors: this.activeWindowStats.errors,
      avgLatencyMs: reqs > 0 ? Math.round(this.activeWindowStats.latencySumMs / reqs) : 0,
      successRate: reqs > 0 ? Number((this.activeWindowStats.successes / reqs).toFixed(3)) : 1,
      successPerRequest: reqs > 0 ? Number((this.activeWindowStats.successes / reqs).toFixed(3)) : 1,
      workerCount: this.getPolicy().workerCount,
      pacingFloorMs: this.getPolicy().pacingFloorMs,
      changesApplied: this.activeWindowStats.changesApplied,
    };

    if (reqs > 0 || this.activeRun.windows.length === 0) {
      this.activeRun.windows.push(summary);
    }

    // Evaluate pending TTL verifications expiring on or before next window
    const currentThrottleRate = this.activeWindowStats.throttles / denom;
    const currentSoftBlockRate = this.activeWindowStats.softBlocks / denom;
    const currentSpr = this.activeWindowStats.successes / denom;

    const remaining: PendingActionVerification[] = [];
    for (const pending of this.pendingVerifications) {
      if (this.activeWindowIndex + 1 < pending.expiresAtWindowIndex) {
        remaining.push(pending);
        continue;
      }

      const improved =
        reqs > 0 &&
        (currentThrottleRate < pending.baselineMetrics.throttleRate ||
          currentSoftBlockRate < pending.baselineMetrics.softBlockRate ||
          currentSpr > pending.baselineMetrics.successPerRequest + 0.02);

      const decisionRow = this.activeRun.decisions.find((d) => d.id === pending.decisionId);
      if (improved) {
        if (decisionRow) decisionRow.outcome = 'improved';
      } else if (!this.buffer.killSwitch && this.buffer.mode === 'active') {
        // Metric did not improve (or regressed) inside TTL window -> auto-revert
        const nextPolicy = clonePolicy(this.buffer.currentPolicy);
        const pv = pending.previousValue;
        const revertParams: SupervisorActionParams = {};

        if (pv.workerCount !== undefined) {
          nextPolicy.workerCount = pv.workerCount;
          revertParams.workerCount = pv.workerCount;
        }
        if (pv.cooldownMultiplier !== undefined) {
          const ov = nextPolicy.hostOverrides[pending.host] ?? createDefaultHostOverride(nextPolicy);
          ov.cooldownMultiplier = pv.cooldownMultiplier;
          nextPolicy.hostOverrides[pending.host] = ov;
          if (pending.host !== '*') {
            this.ensureHost(pending.host).cooldownMultiplier = pv.cooldownMultiplier;
          }
          revertParams.cooldownMultiplier = pv.cooldownMultiplier;
        }
        if (pv.pacingFloorMs !== undefined) {
          if (pending.host === '*') {
            nextPolicy.pacingFloorMs = pv.pacingFloorMs;
          } else {
            const ov = nextPolicy.hostOverrides[pending.host] ?? createDefaultHostOverride(nextPolicy);
            ov.pacingFloorMs = pv.pacingFloorMs;
            nextPolicy.hostOverrides[pending.host] = ov;
            this.ensureHost(pending.host).pacingFloorMs = pv.pacingFloorMs;
          }
          revertParams.pacingFloorMs = pv.pacingFloorMs;
          if (this.activeRun.transport === 'server') {
            serverSyncCommands.push({
              host: pending.host,
              action: 'set_pacing_floor_ms',
              params: { pacingFloorMs: pv.pacingFloorMs },
            });
          }
        }
        if (pv.serverConcurrency !== undefined) {
          nextPolicy.serverConcurrency = pv.serverConcurrency;
          revertParams.serverConcurrency = pv.serverConcurrency;
        }
        if (pv.backoffCurve !== undefined) {
          nextPolicy.backoffCurve = pv.backoffCurve;
          revertParams.backoffCurve = pv.backoffCurve;
        }
        if (pv.retryBudget !== undefined) {
          nextPolicy.retryBudget = pv.retryBudget;
          revertParams.retryBudget = pv.retryBudget;
        }

        pushPolicyVersion(
          this.buffer,
          nextPolicy,
          `Auto-reverted ${pending.action} on ${pending.host} after metric regression`,
          now
        );

        if (decisionRow) {
          decisionRow.outcome = 'reverted';
          decisionRow.revertedAt = now;
        }
        const revEntry = this.recordDecision({
          ts: now,
          source: 'revert',
          host: pending.host,
          action: pending.action,
          proposedParams: revertParams,
          appliedParams: revertParams,
          applied: true,
          expectedEffect: 'Restore prior parameter after non-improving window',
          rationale: `Auto-reverted ${pending.action} for ${pending.host} (target metric did not improve inside window w-${this.activeWindowIndex})`,
          outcome: 'reverted',
        });
        revertedDecisions.push(revEntry);
      }
    }
    this.pendingVerifications = remaining;
  }

  private buildPostRunReport(
    run: SupervisorRunRecord,
    _reason?: string
  ): SupervisorPostRunReport {
    const durationMs = Math.max(1, (run.endedAt ?? this.nowFn()) - run.startedAt);
    const totalRequests = this.totalRequests;
    const totalSuccesses = this.totalSuccesses;
    const successRate = totalRequests > 0 ? Number((totalSuccesses / totalRequests).toFixed(3)) : 1;
    const actionsApplied = run.decisions.filter((d) => d.applied && d.source !== 'revert').length;
    const actionsReverted = run.decisions.filter((d) => d.source === 'revert').length;

    const wins: SupervisorTuningWin[] = [];
    const suspendedCount = Array.from(this.hostMap.values()).filter((h) => h.suspendedForRun).length;
    if (this.totalChallenges > 0 || suspendedCount > 0) {
      wins.push({
        title: 'WAF & throttle isolation',
        impact: `${suspendedCount} host${suspendedCount === 1 ? '' : 's'} benched`,
        detail: `Isolated ${suspendedCount} high-friction hosts onto automatic scheduled re-probes (5m→15m→1h→6h→daily) without aborting healthy domains.`,
      });
    }
    if (this.totalThrottles === 0 && totalRequests > 0) {
      wins.push({
        title: 'Zero 429/503 throttle exposure',
        impact: `${Math.round(successRate * 100)}% success`,
        detail: `Completed ${totalRequests} requests at ${run.finalPolicy.workerCount} workers with zero rate-limit rejections.`,
      });
    } else if (this.totalThrottles > 0) {
      wins.push({
        title: 'Adaptive throttle damping',
        impact: `${this.totalThrottles} throttles contained`,
        detail: `Applied staged cooldown backoff (×2→×4) and worker gating (${run.initialPolicy.workerCount}→${run.finalPolicy.workerCount}) instead of blanket aborts.`,
      });
    }
    if (this.totalSoftBlocks > 0) {
      wins.push({
        title: 'Soft-block LIVE protection',
        impact: `${this.totalSoftBlocks} soft blocks caught`,
        detail: 'Classified empty/invalid responses as soft blocks and prevented first-strike downgrades on LIVE domains.',
      });
    }
    if (actionsReverted > 0) {
      wins.push({
        title: 'Automatic metric-regression rollback',
        impact: `${actionsReverted} auto-revert${actionsReverted === 1 ? '' : 's'}`,
        detail: 'Reverted policy adjustments that failed to improve success/request inside one 30s window.',
      });
    }
    while (wins.length < 3) {
      if (wins.length === 0) {
        wins.push({
          title: 'Clean baseline verification',
          impact: `${totalRequests} requests observed`,
          detail: 'Run telemetry recorded cleanly into the local 20-run ring buffer for replay and tuning.',
        });
      } else if (wins.length === 1) {
        wins.push({
          title: 'Transport-aware ceiling guardrails',
          impact: `${run.transport} mode`,
          detail: `Enforced hard ceilings (≤4 workers, ≥60ms floor, ≤6× cooldown) across ${run.windows.length || 1} window(s).`,
        });
      } else {
        wins.push({
          title: 'Deterministic ring-buffer replay ready',
          impact: `${run.events.length} events captured`,
          detail: 'Full run state and decisions can be replayed offline from localStorage with zero network traffic.',
        });
      }
    }

    const recommendedWorkers =
      this.totalChallenges > 0 || this.totalThrottles >= 3
        ? Math.max(SUPERVISOR_CEILINGS.MIN_WORKERS, Math.min(2, run.finalPolicy.workerCount))
        : this.totalThrottles === 0 && successRate >= 0.92 && totalRequests >= 10
          ? Math.min(SUPERVISOR_CEILINGS.MAX_WORKERS, Math.max(3, run.finalPolicy.workerCount))
          : run.finalPolicy.workerCount;

    const recommendedFloor =
      this.totalThrottles > 0
        ? clampNumber(
            Math.max(run.finalPolicy.pacingFloorMs, 600),
            SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
            SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
          )
        : clampNumber(
            run.finalPolicy.pacingFloorMs,
            SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
            SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
          );

    return {
      runId: run.runId,
      runKind: run.runKind,
      transport: run.transport,
      mode: run.mode,
      startedAt: run.startedAt,
      endedAt: run.endedAt ?? this.nowFn(),
      durationMs,
      totalRequests,
      totalSuccesses,
      throttleCount: this.totalThrottles,
      softBlockCount: this.totalSoftBlocks,
      challengeCount: this.totalChallenges,
      successRate,
      successPerRequest: successRate,
      topWins: wins.slice(0, 3),
      recommendedBaseline: {
        workerCount: recommendedWorkers,
        pacingFloorMs: recommendedFloor,
        backoffCurve: run.finalPolicy.backoffCurve,
        retryBudget: run.finalPolicy.retryBudget,
      },
      advisorCalls: run.advisorCalls,
      advisorCostUsd: run.advisorCostUsd,
      actionsApplied,
      actionsReverted,
    };
  }

  private ensureHost(rawHost: string): SupervisorHostMetrics {
    const host = normalizeDomain(rawHost) || rawHost;
    let existing = this.hostMap.get(host);
    if (!existing) {
      const baseFloor = this.getPolicy().pacingFloorMs;
      existing = {
        host,
        state: 'healthy',
        requestTimestamps: [],
        lastGapActualMs: null,
        lastGapFloorMs: baseFloor,
        lastStatusClass: null,
        lastRetryAfterMs: null,
        avgLatencyMs: 0,
        lastCompletenessRatio: 1,
        lastPayloadValid: true,
        totalRequests: 0,
        totalSuccesses: 0,
        consecutiveFailures: 0,
        consecutiveSoftFailures: 0,
        consecutiveThrottles: 0,
        throttleRung: 0,
        softBlockCount: 0,
        lastSuccessAt: null,
        flaggedCount: 0,
        lastProbeAt: null,
        nextProbeAt: null,
        cooldownMultiplier: 1,
        pacingFloorMs: baseFloor,
        suspendedForRun: false,
        deferredCount: 0,
        quarantinedEndpoints: [],
        changeTimestamps: [],
      };
      this.hostMap.set(host, existing);
    }
    return existing;
  }

  private resetWindowStats(): void {
    this.activeWindowStats = {
      requests: 0,
      successes: 0,
      throttles: 0,
      softBlocks: 0,
      challenges: 0,
      errors: 0,
      latencySumMs: 0,
      changesApplied: 0,
      softBlockedHosts: new Set<string>(),
      challengedInWindow: false,
    };
  }

  private recordDecision(
    input: Omit<SupervisorDecisionLogEntry, 'id' | 'windowId' | 'mode' | 'transport'>
  ): SupervisorDecisionLogEntry {
    this.decisionSeq += 1;
    const entry: SupervisorDecisionLogEntry = {
      id: `dec-${this.activeWindowIndex}-${this.decisionSeq}`,
      windowId: `w-${this.activeWindowIndex}`,
      mode: this.buffer.mode,
      transport: this.activeRun?.transport ?? 'direct',
      ...input,
    };
    if (this.activeRun) {
      this.activeRun.decisions.push(entry);
      if (this.activeRun.decisions.length > SUPERVISOR_CEILINGS.MAX_DECISIONS_PER_RUN) {
        this.activeRun.decisions = this.activeRun.decisions.slice(
          -SUPERVISOR_CEILINGS.MAX_DECISIONS_PER_RUN
        );
      }
    }
    return entry;
  }

  private hostSeverityRank(state: HostVerdictState): number {
    switch (state) {
      case 'challenged':
        return 5;
      case 'benched':
        return 4;
      case 'throttled':
        return 3;
      case 'soft_blocked':
        return 2;
      case 'degraded':
        return 1;
      case 'healthy':
      default:
        return 0;
    }
  }

  private persist(): void {
    if (this.onPersist) {
      this.onPersist(this.buffer);
    }
  }
}
