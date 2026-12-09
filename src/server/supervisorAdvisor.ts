import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  AdvisorStatus,
  FetchTransportMode,
  SupervisorActionParams,
  SupervisorActionType,
  SupervisorDecision,
} from '../types';
import {
  clampNumber,
  SUPERVISOR_CEILINGS,
  validateAndClampDecision,
} from '../utils/supervisorPolicy';
import { normalizeDomain } from '../utils/vaultLogic';

export const SUPERVISOR_ADVISOR_MODEL = 'gemini-4-neon';

// Conservative per-million token USD estimates used strictly for $1.50/run budget tracking.
const INPUT_USD_PER_1M_TOKENS = 1.25;
const OUTPUT_USD_PER_1M_TOKENS = 5.0;

export interface ServerHostRuntimePolicy {
  pacingFloorMs: number;
  backoffCurve: number;
  retryBudget: number;
  quarantinedEndpoints: Set<string>;
}

export class ServerSupervisorPolicyStore {
  private globalPacingFloorMs = 350;
  private globalBackoffCurve = 2;
  private globalRetryBudget = 2;
  private serverConcurrency = 2;
  private hosts = new Map<string, ServerHostRuntimePolicy>();

  getHostPolicy(rawHost: string): {
    pacingFloorMs: number;
    backoffCurve: number;
    retryBudget: number;
    quarantinedEndpoints: string[];
  } {
    const key = normalizeDomain(rawHost);
    const ov = key ? this.hosts.get(key) : undefined;
    return {
      pacingFloorMs: ov?.pacingFloorMs ?? this.globalPacingFloorMs,
      backoffCurve: ov?.backoffCurve ?? this.globalBackoffCurve,
      retryBudget: ov?.retryBudget ?? this.globalRetryBudget,
      quarantinedEndpoints: ov ? Array.from(ov.quarantinedEndpoints) : [],
    };
  }

  isEndpointQuarantined(rawHost: string, endpoint: string): boolean {
    const key = normalizeDomain(rawHost);
    if (!key) return false;
    return Boolean(this.hosts.get(key)?.quarantinedEndpoints.has(endpoint));
  }

  getServerConcurrency(): number {
    return this.serverConcurrency;
  }

  resetToBaseline(baseline?: {
    pacingFloorMs?: number;
    backoffCurve?: number;
    retryBudget?: number;
    serverConcurrency?: number;
  }): void {
    this.hosts.clear();
    if (baseline?.pacingFloorMs !== undefined) {
      this.globalPacingFloorMs = clampNumber(
        Math.round(baseline.pacingFloorMs),
        SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
        SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
      );
    } else {
      this.globalPacingFloorMs = 350;
    }
    if (baseline?.backoffCurve !== undefined) {
      this.globalBackoffCurve = clampNumber(
        baseline.backoffCurve,
        SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
        SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
      );
    } else {
      this.globalBackoffCurve = 2;
    }
    if (baseline?.retryBudget !== undefined) {
      this.globalRetryBudget = clampNumber(
        Math.round(baseline.retryBudget),
        SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
        SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET
      );
    } else {
      this.globalRetryBudget = 2;
    }
    if (baseline?.serverConcurrency !== undefined) {
      this.serverConcurrency = clampNumber(
        Math.round(baseline.serverConcurrency),
        SUPERVISOR_CEILINGS.MIN_SERVER_CONCURRENCY,
        SUPERVISOR_CEILINGS.MAX_SERVER_CONCURRENCY
      );
    } else {
      this.serverConcurrency = 2;
    }
  }

  applyCommand(
    cmd: {
      host: string;
      action: SupervisorActionType;
      params?: SupervisorActionParams;
      resetAll?: boolean;
      baselinePolicy?: {
        pacingFloorMs?: number;
        backoffCurve?: number;
        retryBudget?: number;
      };
    },
    onResetHostCookieJar?: (host: string) => void
  ): { applied: boolean; reason?: string } {
    if (cmd.resetAll) {
      this.resetToBaseline(cmd.baselinePolicy);
      return { applied: true };
    }

    const host = cmd.host === '*' ? '*' : normalizeDomain(cmd.host);
    const params = cmd.params ?? {};

    const ensureHost = (key: string): ServerHostRuntimePolicy => {
      let existing = this.hosts.get(key);
      if (!existing) {
        existing = {
          pacingFloorMs: this.globalPacingFloorMs,
          backoffCurve: this.globalBackoffCurve,
          retryBudget: this.globalRetryBudget,
          quarantinedEndpoints: new Set<string>(),
        };
        this.hosts.set(key, existing);
      }
      return existing;
    };

    switch (cmd.action) {
      case 'set_pacing_floor_ms': {
        const val = clampNumber(
          Math.round(Number(params.pacingFloorMs ?? this.globalPacingFloorMs)),
          SUPERVISOR_CEILINGS.MIN_PACING_FLOOR_MS,
          SUPERVISOR_CEILINGS.MAX_PACING_FLOOR_MS
        );
        if (host === '*') {
          this.globalPacingFloorMs = val;
        } else if (host) {
          ensureHost(host).pacingFloorMs = val;
        }
        return { applied: true };
      }
      case 'set_server_concurrency': {
        this.serverConcurrency = clampNumber(
          Math.round(Number(params.serverConcurrency ?? this.serverConcurrency)),
          SUPERVISOR_CEILINGS.MIN_SERVER_CONCURRENCY,
          SUPERVISOR_CEILINGS.MAX_SERVER_CONCURRENCY
        );
        return { applied: true };
      }
      case 'set_backoff_curve': {
        const val = clampNumber(
          Number(params.backoffCurve ?? this.globalBackoffCurve),
          SUPERVISOR_CEILINGS.MIN_BACKOFF_CURVE,
          SUPERVISOR_CEILINGS.MAX_BACKOFF_CURVE
        );
        if (host === '*') {
          this.globalBackoffCurve = val;
        } else if (host) {
          ensureHost(host).backoffCurve = val;
        }
        return { applied: true };
      }
      case 'set_retry_budget': {
        const val = clampNumber(
          Math.round(Number(params.retryBudget ?? this.globalRetryBudget)),
          SUPERVISOR_CEILINGS.MIN_RETRY_BUDGET,
          SUPERVISOR_CEILINGS.MAX_RETRY_BUDGET
        );
        if (host === '*') {
          this.globalRetryBudget = val;
        } else if (host) {
          ensureHost(host).retryBudget = val;
        }
        return { applied: true };
      }
      case 'reset_host_cookie_jar': {
        if (host && host !== '*' && onResetHostCookieJar) {
          onResetHostCookieJar(host);
          return { applied: true };
        }
        return { applied: false, reason: 'No host specified for cookie-jar reset' };
      }
      case 'quarantine_endpoint': {
        const ep = String(params.endpoint ?? '').trim();
        if (host && host !== '*' && ep.startsWith('/')) {
          ensureHost(host).quarantinedEndpoints.add(ep.slice(0, 120));
          return { applied: true };
        }
        return { applied: false, reason: 'Invalid host or endpoint' };
      }
      default:
        return { applied: false, reason: `Action ${cmd.action} is client-managed` };
    }
  }
}

export interface AdvisorRunBudgetState {
  lastCallAt: number;
  spentUsd: number;
  calls: number;
}

export interface AdvisorRequestBody {
  runId: string;
  transport: FetchTransportMode;
  windowId: string;
  thinkingLevel?: 'MEDIUM' | 'HIGH';
  remainingBudgetUsd?: number;
  metrics?: Record<string, unknown>;
  policy?: Record<string, unknown>;
  hosts?: unknown[];
}

export interface AdvisorResult {
  ok: boolean;
  status: AdvisorStatus;
  reason?: string;
  decision?: SupervisorDecision;
  rejectedCount?: number;
  costUsd: number;
  totalRunCostUsd: number;
  thinkingLevel: 'MEDIUM' | 'HIGH';
}

export const SUPERVISOR_DECISION_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    windowId: { type: Type.STRING },
    verdict: {
      type: Type.STRING,
      enum: ['nominal', 'backing_off', 'paused', 'aborted'],
    },
    hosts: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          host: { type: Type.STRING },
          action: {
            type: Type.STRING,
            enum: [
              'set_worker_count',
              'set_host_cooldown_multiplier',
              'reorder_queue_defer_host',
              'suspend_host',
              'set_pacing_floor_ms',
              'set_server_concurrency',
              'set_backoff_curve',
              'set_retry_budget',
              'reset_host_cookie_jar',
              'quarantine_endpoint',
              'pause_window',
              'abort_run',
            ],
          },
          params: {
            type: Type.OBJECT,
            properties: {
              workerCount: { type: Type.NUMBER },
              cooldownMultiplier: { type: Type.NUMBER },
              pacingFloorMs: { type: Type.NUMBER },
              serverConcurrency: { type: Type.NUMBER },
              backoffCurve: { type: Type.NUMBER },
              retryBudget: { type: Type.NUMBER },
              ttlWindows: { type: Type.NUMBER },
              reprobeAfterMs: { type: Type.NUMBER },
              endpoint: { type: Type.STRING },
            },
          },
          expectedEffect: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: ['host', 'action', 'params', 'expectedEffect', 'rationale'],
      },
    },
  },
  required: ['windowId', 'verdict', 'hosts'],
};

export function estimateUsageCostUsd(usage?: {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}): number {
  const inputTokens = Math.max(0, Number(usage?.promptTokenCount ?? 0));
  const outputTokens =
    Math.max(0, Number(usage?.candidatesTokenCount ?? 0)) +
    Math.max(0, Number(usage?.thoughtsTokenCount ?? 0));
  const cost =
    (inputTokens / 1_000_000) * INPUT_USD_PER_1M_TOKENS +
    (outputTokens / 1_000_000) * OUTPUT_USD_PER_1M_TOKENS;
  return Number(cost.toFixed(6));
}

export interface AdvisorClientLike {
  models: {
    generateContent: (args: Record<string, unknown>) => Promise<{
      text?: string;
      usageMetadata?: {
        promptTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    }>;
  };
}

export class ServerSupervisorAdvisor {
  private runLedger = new Map<string, AdvisorRunBudgetState>();
  private nowFn: () => number;
  private clientFactory: (apiKey: string) => AdvisorClientLike;

  constructor(options?: {
    nowFn?: () => number;
    clientFactory?: (apiKey: string) => AdvisorClientLike;
  }) {
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.clientFactory =
      options?.clientFactory ??
      ((apiKey: string) =>
        new GoogleGenAI({
          apiKey,
          httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
        }) as unknown as AdvisorClientLike);
  }

  getRunState(runId: string): AdvisorRunBudgetState {
    return (
      this.runLedger.get(runId) ?? {
        lastCallAt: 0,
        spentUsd: 0,
        calls: 0,
      }
    );
  }

  async advise(
    body: AdvisorRequestBody,
    apiKey = process.env.GEMINI_API_KEY
  ): Promise<AdvisorResult> {
    const now = this.nowFn();
    const runId = String(body.runId ?? '').trim();
    const transport: FetchTransportMode = body.transport === 'server' ? 'server' : 'direct';
    const thinkingLevel: 'MEDIUM' | 'HIGH' = body.thinkingLevel === 'HIGH' ? 'HIGH' : 'MEDIUM';

    if (!runId) {
      return {
        ok: false,
        status: 'offline',
        reason: 'missing_run_id',
        costUsd: 0,
        totalRunCostUsd: 0,
        thinkingLevel,
      };
    }

    const ledger = this.runLedger.get(runId) ?? { lastCallAt: 0, spentUsd: 0, calls: 0 };

    if (ledger.spentUsd >= SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD) {
      return {
        ok: false,
        status: 'budget_exhausted',
        reason: 'run_budget_exhausted',
        costUsd: 0,
        totalRunCostUsd: ledger.spentUsd,
        thinkingLevel,
      };
    }

    if (
      ledger.lastCallAt > 0 &&
      now - ledger.lastCallAt < SUPERVISOR_CEILINGS.ADVISOR_CADENCE_FLOOR_MS
    ) {
      return {
        ok: false,
        status: 'ready',
        reason: 'cadence_floor_active',
        costUsd: 0,
        totalRunCostUsd: ledger.spentUsd,
        thinkingLevel,
      };
    }

    const trimmedKey = String(apiKey ?? '').trim();
    if (!trimmedKey) {
      return {
        ok: false,
        status: 'offline',
        reason: 'missing_api_key',
        costUsd: 0,
        totalRunCostUsd: ledger.spentUsd,
        thinkingLevel,
      };
    }

    ledger.lastCallAt = now;
    this.runLedger.set(runId, ledger);

    try {
      const ai = this.clientFactory(trimmedKey);
      const prompt = [
        'You are the Pokies Vault Fetch Supervisor advisor.',
        'Optimize strictly in priority order: (1) near-zero 429/503 and WAF exposure, (2) max successful syncs, (3) max success per request, (4) minimum wall-clock.',
        `Transport mode is "${transport}". Never propose server-only actions in direct mode.`,
        `Hard ceilings: workerCount 1..4, pacingFloorMs 60..2000, cooldownMultiplier 1..6, retryBudget 1..3, backoffCurve 1..4, ttlWindows 1..4.`,
        'Never increase concurrency while any host is challenged.',
        'Return compact JSON matching the schema with only high-signal parameter proposals.',
        `Telemetry snapshot: ${JSON.stringify(body)}`,
      ].join('\n');

      const response = await ai.models.generateContent({
        model: SUPERVISOR_ADVISOR_MODEL,
        contents: prompt,
        config: {
          thinkingConfig: {
            thinkingLevel:
              thinkingLevel === 'HIGH' ? ThinkingLevel.HIGH : ThinkingLevel.MEDIUM,
          },
          responseMimeType: 'application/json',
          responseSchema: SUPERVISOR_DECISION_RESPONSE_SCHEMA,
        },
      });

      const costUsd = estimateUsageCostUsd(response.usageMetadata);
      ledger.spentUsd = Number((ledger.spentUsd + costUsd).toFixed(6));
      ledger.calls += 1;
      this.runLedger.set(runId, ledger);

      const rawText = String(response.text ?? '').trim();
      if (!rawText) {
        return {
          ok: false,
          status:
            ledger.spentUsd >= SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD
              ? 'budget_exhausted'
              : 'offline',
          reason: 'empty_advisor_response',
          costUsd,
          totalRunCostUsd: ledger.spentUsd,
          thinkingLevel,
        };
      }

      const parsed = JSON.parse(rawText) as unknown;
      const anyChallenged = Array.isArray(body.hosts)
        ? body.hosts.some((h) => (h as Record<string, unknown>)?.state === 'challenged')
        : false;
      const currentWorkerCount = Number(
        (body.policy as Record<string, unknown> | undefined)?.workerCount ?? 2
      );

      const validated = validateAndClampDecision(parsed, transport, {
        strictRejectOutOfCeiling: true,
        anyHostChallenged: anyChallenged,
        currentWorkerCount,
      });

      return {
        ok: true,
        status:
          ledger.spentUsd >= SUPERVISOR_CEILINGS.ADVISOR_BUDGET_CAP_USD
            ? 'budget_exhausted'
            : 'ready',
        decision: validated.decision,
        rejectedCount: validated.rejected.length,
        costUsd,
        totalRunCostUsd: ledger.spentUsd,
        thinkingLevel,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'advisor_error';
      return {
        ok: false,
        status: 'offline',
        reason: msg.slice(0, 140),
        costUsd: 0,
        totalRunCostUsd: ledger.spentUsd,
        thinkingLevel,
      };
    }
  }
}
