import {
  FetchTransportMode,
  HostVerdictState,
  SupervisorActionParams,
  SupervisorActionType,
  SupervisorDecision,
  SupervisorMode,
  SupervisorProposedHostAction,
  SupervisorRunKind,
  WindowVerdictState,
} from '../types';
import { normalizeDomain } from './vaultLogic';

export const STORAGE_KEY_SUPERVISOR = 'pokies_vault_supervisor_v1';

/**
 * Immutable hard safety ceilings. The model advisor and heuristics can never
 * exceed these bounds; every proposal is validated and clamped against them.
 */
export const SUPERVISOR_CEILINGS = {
  MIN_WORKERS: 1,
  MAX_WORKERS: 4,
  MIN_PACING_FLOOR_MS: 60,
  MAX_PACING_FLOOR_MS: 2000,
  MIN_COOLDOWN_MULT: 1,
  MAX_COOLDOWN_MULT: 6,
  MIN_SERVER_CONCURRENCY: 1,
  MAX_SERVER_CONCURRENCY: 4,
  MIN_BACKOFF_CURVE: 1,
  MAX_BACKOFF_CURVE: 4,
  MIN_RETRY_BUDGET: 1,
  MAX_RETRY_BUDGET: 3,
  MIN_TTL_WINDOWS: 1,
  MAX_TTL_WINDOWS: 4,
  MAX_HOST_CHANGES_PER_30S: 2,
  MAX_CHANGES_PER_WINDOW: 6,
  HOST_CHANGE_WINDOW_MS: 30_000,
  RUN_WINDOW_MS: 30_000,
  ADVISOR_CADENCE_FLOOR_MS: 60_000,
  ADVISOR_BUDGET_CAP_USD: 1.5,
  SHADOW_RUNS_BEFORE_CUTOVER: 5,
  RING_BUFFER_MAX_RUNS: 20,
  MAX_WINDOWS_PER_RUN: 40,
  MAX_DECISIONS_PER_RUN: 120,
  MAX_EVENTS_PER_RUN: 300,
  MIN_REPROBE_MS: 5 * 60 * 1000,
  MAX_REPROBE_MS: 24 * 60 * 60 * 1000,
} as const;

export const DIRECT_ALLOWED_ACTIONS: ReadonlySet<SupervisorActionType> = new Set([
  'set_worker_count',
  'set_host_cooldown_multiplier',
  'reorder_queue_defer_host',
  'suspend_host',
  'pause_window',
  'abort_run',
]);

export const SERVER_ONLY_ACTIONS: ReadonlySet<SupervisorActionType> = new Set([
  'set_pacing_floor_ms',
  'set_server_concurrency',
  'set_backoff_curve',
  'set_retry_budget',
  'reset_host_cookie_jar',
  'quarantine_endpoint',
]);

export const ALL_SUPERVISOR_ACTIONS: ReadonlySet<SupervisorActionType> = new Set([
  ...DIRECT_ALLOWED_ACTIONS,
  ...SERVER_ONLY_ACTIONS,
]);

export const VALID_WINDOW_VERDICTS: ReadonlySet<WindowVerdictState> = new Set([
  'nominal',
  'backing_off',
  'paused',
  'aborted',
]);

export interface HostPolicyOverride {
  cooldownMultiplier: number;
  pacingFloorMs: number;
  backoffCurve: number;
  retryBudget: number;
  suspendedForRun: boolean;
  quarantinedEndpoints: string[];
}

export interface SupervisorPolicy {
  version: number;
  updatedAt: number;
  workerCount: number;
  baseCooldownMs: number;
  pacingFloorMs: number;
  serverConcurrency: number;
  backoffCurve: number;
  retryBudget: number;
  hostOverrides: Record<string, HostPolicyOverride>;
}

export interface SupervisorPolicyVersion {
  version: number;
  createdAt: number;
  reason: string;
  policy: SupervisorPolicy;
}

export interface SupervisorDecisionLogEntry {
  id: string;
  ts: number;
  windowId: string;
  source: 'heuristic' | 'advisor' | 'revert' | 'guardrail';
  mode: SupervisorMode;
  transport: FetchTransportMode;
  host: string;
  action: SupervisorActionType;
  proposedParams: SupervisorActionParams;
  appliedParams: SupervisorActionParams | null;
  applied: boolean;
  shadowDiff?: string;
  expectedEffect: string;
  rationale: string;
  outcome?: 'pending' | 'improved' | 'reverted' | 'shadow_only' | 'dry_run' | 'blocked';
  revertedAt?: number;
}

export interface SupervisorWindowSummary {
  windowId: string;
  index: number;
  startedAt: number;
  endedAt: number;
  verdict: WindowVerdictState;
  requests: number;
  successes: number;
  throttles: number;
  softBlocks: number;
  challenges: number;
  errors: number;
  avgLatencyMs: number;
  successRate: number;
  successPerRequest: number;
  workerCount: number;
  pacingFloorMs: number;
  changesApplied: number;
}

export interface SupervisorObservationEvent {
  ts: number;
  host: string;
  endpoint: string;
  ok: boolean;
  statusClass: '2xx' | '3xx' | '4xx' | '429' | '5xx' | 'network';
  httpStatus?: number;
  latencyMs: number;
  retryAfterMs?: number | null;
  payloadValid: boolean;
  completenessRatio: number;
  errorCode?: string;
  isThrottleLike: boolean;
  isSoftBlock: boolean;
  isChallenge: boolean;
  cached?: boolean;
  workerId?: number;
  phase?: string;
  phaseDwellMs?: number;
  queueDepth?: number;
}

export interface SupervisorTuningWin {
  title: string;
  impact: string;
  detail: string;
}

export interface SupervisorPostRunReport {
  runId: string;
  runKind: SupervisorRunKind;
  transport: FetchTransportMode;
  mode: SupervisorMode;
  startedAt: number;
  endedAt: number;
  durationMs: number;
  totalRequests: number;
  totalSuccesses: number;
  throttleCount: number;
  softBlockCount: number;
  challengeCount: number;
  successRate: number;
  successPerRequest: number;
  topWins: SupervisorTuningWin[];
  recommendedBaseline: {
    workerCount: number;
    pacingFloorMs: number;
    backoffCurve: number;
    retryBudget: number;
  };
  advisorCalls: number;
  advisorCostUsd: number;
  actionsApplied: number;
  actionsReverted: number;
}

export interface SupervisorRunRecord {
  runId: string;
  runKind: SupervisorRunKind;
  transport: FetchTransportMode;
  mode: SupervisorMode;
  startedAt: number;
  endedAt: number | null;
  finalVerdict: WindowVerdictState;
  initialPolicy: SupervisorPolicy;
  finalPolicy: SupervisorPolicy;
  windows: SupervisorWindowSummary[];
  decisions: SupervisorDecisionLogEntry[];
  events: SupervisorObservationEvent[];
  hostStates: Record<string, HostVerdictState>;
  advisorCalls: number;
  advisorCostUsd: number;
  report?: SupervisorPostRunReport;
}

export interface SupervisorRingBuffer {
  schemaVersion: 1;
  mode: SupervisorMode;
  shadowRunsCompleted: number;
  killSwitch: boolean;
  pinnedGoodPolicy: SupervisorPolicy;
  currentPolicy: SupervisorPolicy;
  policyHistory: SupervisorPolicyVersion[];
  runs: SupervisorRunRecord[];
}

export const DEFAULT_BASELINE_POLICY = {
  workerCount: 3,
  pacingFloorMs: 600,
  backoffCurve: 2,
  retryBudget: 2,
} as const;

export const PACING_FLOOR_PRESETS_MS = [600, 500, 450] as const;

export function createDefaultHostOverride(basePolicy?: Partial<SupervisorPolicy>): HostPolicyOverride {
  return {
    cooldownMultiplier: 1,
    pacingFloorMs: basePolicy?.pacingFloorMs ?? DEFAULT_BASELINE_POLICY.pacingFloorMs,
    backoffCurve: basePolicy?.backoffCurve ?? DEFAULT_BASELINE_POLICY.backoffCurve,
    retryBudget: basePolicy?.retryBudget ?? DEFAULT_BASELINE_POLICY.retryBudget,
    suspendedForRun: false,
    quarantinedEndpoints: [],
  };
}

export function createDefaultPolicy(
  overrides?: Partial<SupervisorPolicy>,
  nowMs = Date.now()
): SupervisorPolicy {
  return {
    version: overrides?.version ?? 1,
    updatedAt: overrides?.updatedAt ?? nowMs,
    workerCount: clampNumber(
      overrides?.workerCount ?? DEFAULT_BASELINE_POLICY.workerCount,
      SUPERVISOR_CEILINGS.MIN_WORKERS,
      SUPERVISOR_CEILINGS.MAX_WORKERS
    ),
    baseCooldownMs: Math.max(150, Math.min(2500, Math.round(overrides?.baseCooldownMs ?? 600))),
    pacingFloorMs: clampNumber(
      overrides?.pacingFloorMs ?? DEFAULT_BASELINE_POLICY.pacingFloorMs,
      SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
      SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
    ),
    serverConcurrency: clampNumber(
      overrides?.serverConcurrency ?? 2,
      SUPERVISOR_CEILINGS.MIN_SERVER_CONCURRENCY,
      SUPERVISOR_CEILINGS.MAX_SERVER_CONCURRENCY
    ),
    backoffCurve: clampNumber(
      overrides?.backoffCurve ?? DEFAULT_BASELINE_POLICY.backoffCurve,
      SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
      SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
    ),
    retryBudget: clampNumber(
      overrides?.retryBudget ?? 2,
      SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
      SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET
    ),
    hostOverrides: cloneHostOverrides(overrides?.hostOverrides ?? {}),
  };
}

export function cloneHostOverrides(
  src: Record<string, HostPolicyOverride>
): Record<string, HostPolicyOverride> {
  const out: Record<string, HostPolicyOverride> = {};
  for (const [host, ov] of Object.entries(src)) {
    out[host] = {
      ...ov,
      quarantinedEndpoints: [...(ov.quarantinedEndpoints ?? [])],
    };
  }
  return out;
}

export function clonePolicy(policy: SupervisorPolicy): SupervisorPolicy {
  return {
    ...policy,
    hostOverrides: cloneHostOverrides(policy.hostOverrides),
  };
}

export function createDefaultRingBuffer(nowMs = Date.now()): SupervisorRingBuffer {
  const baseline = createDefaultPolicy({ version: 1, updatedAt: nowMs }, nowMs);
  return {
    schemaVersion: 1,
    mode: 'shadow',
    shadowRunsCompleted: 0,
    killSwitch: false,
    pinnedGoodPolicy: clonePolicy(baseline),
    currentPolicy: clonePolicy(baseline),
    policyHistory: [
      {
        version: 1,
        createdAt: nowMs,
        reason: 'Initial baseline policy',
        policy: clonePolicy(baseline),
      },
    ],
    runs: [],
  };
}

export function clampNumber(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

export function isActionAllowedForTransport(
  action: SupervisorActionType,
  transport: FetchTransportMode
): boolean {
  if (!ALL_SUPERVISOR_ACTIONS.has(action)) return false;
  if (transport === 'direct') {
    return DIRECT_ALLOWED_ACTIONS.has(action);
  }
  return true;
}

export interface ValidatedActionResult {
  valid: boolean;
  clamped: boolean;
  rejectedReasons: string[];
  action?: SupervisorProposedHostAction;
}

export interface ValidatedDecisionResult {
  valid: boolean;
  decision: SupervisorDecision;
  rejected: Array<{ raw: unknown; reasons: string[] }>;
  clampedCount: number;
}

/**
 * Strictly validates and clamps a single proposed action against hard ceilings
 * and transport capability rules. Out-of-ceiling numeric parameters are either
 * rejected (when strictRejectOutOfCeiling is true) or clamped safely.
 */
export function validateProposedAction(
  raw: unknown,
  transport: FetchTransportMode,
  options?: { strictRejectOutOfCeiling?: boolean; anyHostChallenged?: boolean; currentWorkerCount?: number }
): ValidatedActionResult {
  const reasons: string[] = [];
  if (!raw || typeof raw !== 'object') {
    return { valid: false, clamped: false, rejectedReasons: ['Action must be an object'] };
  }
  const rec = raw as Record<string, unknown>;
  const action = String(rec.action ?? '') as SupervisorActionType;
  if (!ALL_SUPERVISOR_ACTIONS.has(action)) {
    return { valid: false, clamped: false, rejectedReasons: [`Unknown action: ${action}`] };
  }

  if (!isActionAllowedForTransport(action, transport)) {
    return {
      valid: false,
      clamped: false,
      rejectedReasons: [`Action ${action} is server-only and not permitted in direct transport`],
    };
  }

  const rawHost = String(rec.host ?? '*').trim();
  const host = rawHost === '*' || rawHost === 'global' ? '*' : normalizeDomain(rawHost) || '*';
  const rawParams =
    rec.params && typeof rec.params === 'object' ? (rec.params as Record<string, unknown>) : {};
  const params: SupervisorActionParams = {};
  let clamped = false;
  const strict = Boolean(options?.strictRejectOutOfCeiling);

  const checkRange = (
    key: keyof SupervisorActionParams,
    val: unknown,
    min: number,
    max: number,
    roundInt = false
  ): void => {
    if (val === undefined || val === null) return;
    const num = Number(val);
    if (!Number.isFinite(num)) {
      reasons.push(`Non-numeric ${key}`);
      return;
    }
    if (num < min || num > max) {
      if (strict) {
        reasons.push(`${key}=${num} exceeds hard ceiling [${min}, ${max}]`);
        return;
      }
      clamped = true;
    }
    const c = clampNumber(num, min, max);
    (params as Record<string, number>)[key] = roundInt ? Math.round(c) : Number(c.toFixed(2));
  };

  if (action === 'set_worker_count') {
    if (rawParams.workerCount === undefined) {
      reasons.push('Missing workerCount');
    } else {
      checkRange(
        'workerCount',
        rawParams.workerCount,
        SUPERVISOR_CEILINGS.MIN_WORKERS,
        SUPERVISOR_CEILINGS.MAX_WORKERS,
        true
      );
      if (
        options?.anyHostChallenged &&
        params.workerCount !== undefined &&
        options.currentWorkerCount !== undefined &&
        params.workerCount > options.currentWorkerCount
      ) {
        reasons.push('Concurrency cannot increase while any host is challenged');
      }
    }
  } else if (action === 'set_host_cooldown_multiplier') {
    if (rawParams.cooldownMultiplier === undefined) {
      reasons.push('Missing cooldownMultiplier');
    } else {
      checkRange(
        'cooldownMultiplier',
        rawParams.cooldownMultiplier,
        SUPERVISOR_CEILINGS.MIN_COOLDOWN_MULT,
        SUPERVISOR_CEILINGS.MAX_COOLDOWN_MULT
      );
    }
  } else if (action === 'set_pacing_floor_ms') {
    if (rawParams.pacingFloorMs === undefined) {
      reasons.push('Missing pacingFloorMs');
    } else {
      checkRange(
        'pacingFloorMs',
        rawParams.pacingFloorMs,
        SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
        SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS,
        true
      );
    }
  } else if (action === 'set_server_concurrency') {
    if (rawParams.serverConcurrency === undefined) {
      reasons.push('Missing serverConcurrency');
    } else {
      checkRange(
        'serverConcurrency',
        rawParams.serverConcurrency,
        SUPERVISOR_CEILINGS.MIN_SERVER_CONCURRENCY,
        SUPERVISOR_CEILINGS.MAX_SERVER_CONCURRENCY,
        true
      );
      if (
        options?.anyHostChallenged &&
        params.serverConcurrency !== undefined &&
        options.currentWorkerCount !== undefined &&
        params.serverConcurrency > options.currentWorkerCount
      ) {
        reasons.push('Server concurrency cannot increase while any host is challenged');
      }
    }
  } else if (action === 'set_backoff_curve') {
    if (rawParams.backoffCurve === undefined) {
      reasons.push('Missing backoffCurve');
    } else {
      checkRange(
        'backoffCurve',
        rawParams.backoffCurve,
        SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
        SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
      );
    }
  } else if (action === 'set_retry_budget') {
    if (rawParams.retryBudget === undefined) {
      reasons.push('Missing retryBudget');
    } else {
      checkRange(
        'retryBudget',
        rawParams.retryBudget,
        SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
        SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET,
        true
      );
    }
  } else if (action === 'quarantine_endpoint') {
    const ep = String(rawParams.endpoint ?? '').trim();
    if (!ep || !ep.startsWith('/')) {
      reasons.push('Invalid endpoint for quarantine');
    } else {
      params.endpoint = ep.slice(0, 120);
    }
  } else if (action === 'suspend_host') {
    if (rawParams.reprobeAfterMs !== undefined) {
      checkRange(
        'reprobeAfterMs',
        rawParams.reprobeAfterMs,
        SUPERVISOR_CEILINGS.MIN_REPROBE_MS,
        SUPERVISOR_CEILINGS.MAX_REPROBE_MS,
        true
      );
    } else {
      params.reprobeAfterMs = SUPERVISOR_CEILINGS.MIN_REPROBE_MS;
    }
  }

  if (rawParams.ttlWindows !== undefined) {
    checkRange(
      'ttlWindows',
      rawParams.ttlWindows,
      SUPERVISOR_CEILINGS.MIN_TTL_WINDOWS,
      SUPERVISOR_CEILINGS.MAX_TTL_WINDOWS,
      true
    );
  } else {
    params.ttlWindows = 1;
  }

  if (reasons.length > 0) {
    return { valid: false, clamped, rejectedReasons: reasons };
  }

  return {
    valid: true,
    clamped,
    rejectedReasons: [],
    action: {
      host,
      action,
      params,
      expectedEffect: String(rec.expectedEffect ?? 'Stabilize host throughput').slice(0, 220),
      rationale: String(rec.rationale ?? 'Supervisor policy adjustment').slice(0, 320),
    },
  };
}

/**
 * Validates and clamps a full Decision returned by the advisor or a test fixture.
 * Out-of-ceiling actions are rejected when strictRejectOutOfCeiling=true (default true
 * for advisor proposals so ceiling violations are caught and audited explicitly).
 */
export function validateAndClampDecision(
  raw: unknown,
  transport: FetchTransportMode,
  options?: { strictRejectOutOfCeiling?: boolean; anyHostChallenged?: boolean; currentWorkerCount?: number }
): ValidatedDecisionResult {
  const strict = options?.strictRejectOutOfCeiling ?? true;
  const rejected: Array<{ raw: unknown; reasons: string[] }> = [];
  let clampedCount = 0;

  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      decision: { windowId: 'invalid', verdict: 'nominal', hosts: [] },
      rejected: [{ raw, reasons: ['Decision payload must be an object'] }],
      clampedCount: 0,
    };
  }

  const rec = raw as Record<string, unknown>;
  const windowId = typeof rec.windowId === 'string' && rec.windowId.trim() ? rec.windowId.trim() : 'w-0';
  const rawVerdict = String(rec.verdict ?? 'nominal') as WindowVerdictState;
  const verdict: WindowVerdictState = VALID_WINDOW_VERDICTS.has(rawVerdict) ? rawVerdict : 'nominal';
  if (!VALID_WINDOW_VERDICTS.has(rawVerdict)) {
    rejected.push({ raw: rec.verdict, reasons: [`Invalid verdict: ${rawVerdict}`] });
  }

  const rawHosts = Array.isArray(rec.hosts) ? rec.hosts : [];
  const validHosts: SupervisorProposedHostAction[] = [];

  for (const item of rawHosts) {
    const res = validateProposedAction(item, transport, {
      strictRejectOutOfCeiling: strict,
      anyHostChallenged: options?.anyHostChallenged,
      currentWorkerCount: options?.currentWorkerCount,
    });
    if (res.valid && res.action) {
      validHosts.push(res.action);
      if (res.clamped) clampedCount += 1;
    } else {
      rejected.push({ raw: item, reasons: res.rejectedReasons });
    }
  }

  return {
    valid: rejected.length === 0,
    decision: {
      windowId,
      verdict,
      hosts: validHosts,
    },
    rejected,
    clampedCount,
  };
}

export function pushPolicyVersion(
  buffer: SupervisorRingBuffer,
  nextPolicy: SupervisorPolicy,
  reason: string,
  nowMs = Date.now()
): SupervisorPolicy {
  const version = (buffer.currentPolicy.version || 1) + 1;
  const stamped: SupervisorPolicy = {
    ...clonePolicy(nextPolicy),
    version,
    updatedAt: nowMs,
  };
  buffer.currentPolicy = stamped;
  buffer.policyHistory = [
    ...buffer.policyHistory.slice(-19),
    {
      version,
      createdAt: nowMs,
      reason,
      policy: clonePolicy(stamped),
    },
  ];
  return stamped;
}

export function rollbackPolicyVersion(
  buffer: SupervisorRingBuffer,
  targetVersion?: number,
  nowMs = Date.now()
): SupervisorPolicy | null {
  if (buffer.policyHistory.length <= 1) return null;
  let target: SupervisorPolicyVersion | undefined;
  if (typeof targetVersion === 'number') {
    target = buffer.policyHistory.find((v) => v.version === targetVersion);
  } else {
    target = buffer.policyHistory[buffer.policyHistory.length - 2];
  }
  if (!target) return null;
  const restored = clonePolicy(target.policy);
  return pushPolicyVersion(buffer, restored, `Rollback to policy v${target.version}`, nowMs);
}

export function trimRunRecord(run: SupervisorRunRecord): SupervisorRunRecord {
  return {
    ...run,
    windows: run.windows.slice(-SUPERVISOR_CEILINGS.MAX_WINDOWS_PER_RUN),
    decisions: run.decisions.slice(-SUPERVISOR_CEILINGS.MAX_DECISIONS_PER_RUN),
    events: run.events.slice(-SUPERVISOR_CEILINGS.MAX_EVENTS_PER_RUN),
  };
}

export function appendRunToRingBuffer(
  buffer: SupervisorRingBuffer,
  run: SupervisorRunRecord
): SupervisorRingBuffer {
  const trimmed = trimRunRecord(run);
  const existingIdx = buffer.runs.findIndex((r) => r.runId === trimmed.runId);
  const nextRuns =
    existingIdx >= 0
      ? buffer.runs.map((r, i) => (i === existingIdx ? trimmed : r))
      : [...buffer.runs, trimmed];
  return {
    ...buffer,
    runs: nextRuns.slice(-SUPERVISOR_CEILINGS.RING_BUFFER_MAX_RUNS),
  };
}

export function serializeSupervisorBuffer(buffer: SupervisorRingBuffer): string {
  const sanitized: SupervisorRingBuffer = {
    ...buffer,
    runs: buffer.runs.slice(-SUPERVISOR_CEILINGS.RING_BUFFER_MAX_RUNS).map(trimRunRecord),
    policyHistory: buffer.policyHistory.slice(-20),
  };
  return JSON.stringify(sanitized);
}

export function deserializeSupervisorBuffer(
  raw: string | null | undefined,
  nowMs = Date.now()
): SupervisorRingBuffer {
  if (!raw || typeof raw !== 'string') {
    return createDefaultRingBuffer(nowMs);
  }
  try {
    const parsed = JSON.parse(raw) as Partial<SupervisorRingBuffer>;
    if (!parsed || typeof parsed !== 'object') {
      return createDefaultRingBuffer(nowMs);
    }
    const mode: SupervisorMode =
      parsed.mode === 'dry_run' || parsed.mode === 'shadow' || parsed.mode === 'active'
        ? parsed.mode
        : 'shadow';
    const currentPolicy = createDefaultPolicy(parsed.currentPolicy, nowMs);
    const pinnedGoodPolicy = createDefaultPolicy(parsed.pinnedGoodPolicy ?? currentPolicy, nowMs);
    const policyHistory = Array.isArray(parsed.policyHistory) && parsed.policyHistory.length > 0
      ? parsed.policyHistory.slice(-20).map((item, idx) => ({
          version: Number(item?.version) || idx + 1,
          createdAt: Number(item?.createdAt) || nowMs,
          reason: typeof item?.reason === 'string' ? item.reason : 'Policy snapshot',
          policy: createDefaultPolicy(item?.policy, nowMs),
        }))
      : [
          {
            version: currentPolicy.version,
            createdAt: currentPolicy.updatedAt,
            reason: 'Restored baseline',
            policy: clonePolicy(currentPolicy),
          },
        ];

    const runs: SupervisorRunRecord[] = Array.isArray(parsed.runs)
      ? parsed.runs.slice(-SUPERVISOR_CEILINGS.RING_BUFFER_MAX_RUNS)
      : [];

    return {
      schemaVersion: 1,
      mode,
      shadowRunsCompleted: Math.max(0, Math.floor(Number(parsed.shadowRunsCompleted) || 0)),
      killSwitch: Boolean(parsed.killSwitch),
      pinnedGoodPolicy,
      currentPolicy,
      policyHistory,
      runs,
    };
  } catch {
    return createDefaultRingBuffer(nowMs);
  }
}

export function loadSupervisorBufferFromStorage(nowMs = Date.now()): SupervisorRingBuffer {
  try {
    if (typeof localStorage === 'undefined') return createDefaultRingBuffer(nowMs);
    return deserializeSupervisorBuffer(localStorage.getItem(STORAGE_KEY_SUPERVISOR), nowMs);
  } catch {
    return createDefaultRingBuffer(nowMs);
  }
}

export function saveSupervisorBufferToStorage(buffer: SupervisorRingBuffer): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(STORAGE_KEY_SUPERVISOR, serializeSupervisorBuffer(buffer));
  } catch {
    // ignore storage quota errors
  }
}
