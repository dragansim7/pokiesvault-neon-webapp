import { describe, expect, it } from 'vitest';
import { ThinkingLevel } from '@google/genai';
import { FetchSupervisor } from './fetchSupervisor';
import { createDefaultRingBuffer, SUPERVISOR_CEILINGS } from './supervisorPolicy';
import {
  AdvisorClientLike,
  ServerSupervisorAdvisor,
} from '../server/supervisorAdvisor';

describe('Advisor cadence floor, thinking escalation, budget cap, and offline fallback', () => {
  it('enforces 60s cadence floor and escalates thinking level to HIGH on challenge or 3+ soft blocks', () => {
    let clock = 1_700_000_000_000;
    const buf = createDefaultRingBuffer(clock);
    buf.mode = 'active';
    const sup = new FetchSupervisor({ initialBuffer: buf, nowFn: () => clock });

    // Between runs: never eligible
    expect(sup.getAdvisorEligibility().eligible).toBe(false);

    sup.startRun({ runKind: 'bonuses', transport: 'direct', totalHosts: 10, initialWorkerCount: 2 });

    // Before 60s elapsed: cadence floor blocks call
    clock += 30_000;
    expect(sup.getAdvisorEligibility().eligible).toBe(false);
    expect(sup.getAdvisorEligibility().thinkingLevel).toBe('MEDIUM');

    // At 60s: eligible at MEDIUM
    clock += 31_000;
    expect(sup.getAdvisorEligibility().eligible).toBe(true);
    expect(sup.getAdvisorEligibility().thinkingLevel).toBe('MEDIUM');

    // Mark call started -> immediately blocked for next 60s
    sup.markAdvisorCallStarted();
    clock += 10_000;
    expect(sup.getAdvisorEligibility().eligible).toBe(false);

    // Trigger 3 distinct soft-blocked hosts in same window -> escalates to HIGH
    for (let i = 1; i <= 3; i++) {
      clock += 1000;
      sup.observeResult({
        ts: clock,
        host: `soft${i}.com`,
        endpoint: '/merchants/getPublicInfo',
        ok: false,
        statusClass: '2xx',
        latencyMs: 250,
        payloadValid: false,
        completenessRatio: 0,
        errorCode: 'empty_response',
        isThrottleLike: false,
        isSoftBlock: true,
        isChallenge: false,
      });
    }
    clock += 60_000;
    expect(sup.getAdvisorEligibility().thinkingLevel).toBe('HIGH');
  });

  it('passes ThinkingLevel enum to gemini-4-neon, enforces $1.50/run cap, and falls back to offline/heuristics without key', async () => {
    let clock = 1_700_000_000_000;
    const capturedCalls: Array<Record<string, unknown>> = [];

    const mockClient: AdvisorClientLike = {
      models: {
        generateContent: async (args) => {
          capturedCalls.push(args);
          return {
            text: JSON.stringify({
              windowId: 'w-1',
              verdict: 'backing_off',
              hosts: [
                {
                  host: '*',
                  action: 'set_worker_count',
                  params: { workerCount: 1, ttlWindows: 1 },
                  expectedEffect: 'reduce load',
                  rationale: 'keep 429 at zero',
                },
              ],
            }),
            // Simulated high token cost ($0.85 per call -> exhausts $1.50 after 2 calls)
            usageMetadata: {
              promptTokenCount: 200_000,
              candidatesTokenCount: 120_000,
              thoughtsTokenCount: 0,
            },
          };
        },
      },
    };

    const advisor = new ServerSupervisorAdvisor({
      nowFn: () => clock,
      clientFactory: () => mockClient,
    });

    // Missing API key -> clean offline status, zero crash
    const offline = await advisor.advise(
      { runId: 'run-offline', transport: 'direct', windowId: 'w-0', thinkingLevel: 'MEDIUM' },
      ''
    );
    expect(offline.ok).toBe(false);
    expect(offline.status).toBe('offline');
    expect(offline.reason).toBe('missing_api_key');

    // Call 1 succeeds with MEDIUM ThinkingLevel enum
    const r1 = await advisor.advise(
      { runId: 'run-budget', transport: 'direct', windowId: 'w-1', thinkingLevel: 'MEDIUM' },
      'fake-test-key'
    );
    expect(r1.ok).toBe(true);
    expect(r1.costUsd).toBeGreaterThan(0.8);
    expect((capturedCalls[0].config as { thinkingConfig: { thinkingLevel: unknown } }).thinkingConfig.thinkingLevel).toBe(
      ThinkingLevel.MEDIUM
    );

    // Immediate retry within 60s -> blocked by server-side cadence floor
    clock += 10_000;
    const tooSoon = await advisor.advise(
      { runId: 'run-budget', transport: 'direct', windowId: 'w-1', thinkingLevel: 'HIGH' },
      'fake-test-key'
    );
    expect(tooSoon.ok).toBe(false);
    expect(tooSoon.reason).toBe('cadence_floor_active');

    // Call 2 after 60s with HIGH ThinkingLevel -> crosses $1.50 budget
    clock += SUPERVISOR_CEILINGS.ADVISOR_CADENCE_FLOOR_MS + 1000;
    const r2 = await advisor.advise(
      { runId: 'run-budget', transport: 'direct', windowId: 'w-2', thinkingLevel: 'HIGH' },
      'fake-test-key'
    );
    expect(r2.ok).toBe(true);
    expect(r2.status).toBe('budget_exhausted');
    expect((capturedCalls[1].config as { thinkingConfig: { thinkingLevel: unknown } }).thinkingConfig.thinkingLevel).toBe(
      ThinkingLevel.HIGH
    );

    // Call 3 after another 60s -> rejected as budget_exhausted; heuristics continue cleanly
    clock += SUPERVISOR_CEILINGS.ADVISOR_CADENCE_FLOOR_MS + 1000;
    const r3 = await advisor.advise(
      { runId: 'run-budget', transport: 'direct', windowId: 'w-3', thinkingLevel: 'MEDIUM' },
      'fake-test-key'
    );
    expect(r3.ok).toBe(false);
    expect(r3.status).toBe('budget_exhausted');
    expect(capturedCalls).toHaveLength(2);
  });
});
